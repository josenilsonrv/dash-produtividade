# ⚙️ [INÍCIO: DOMÍNIO - CATEGORIZATION]
"""Categorizacao persistente por CONTRAPARTE (§45).

A legenda do provedor muda ("UBER *TRIP 123" hoje, "Uber do Brasil" amanha), entao a regra
nao casa texto exato: casa por `kind` + `matchKey`/`aliases` (normalizados) + similaridade,
e por `counterpartyId` quando o provedor entrega uma identidade (CNPJ/documento/id).

O fator `kind` vem do campo ESTRUTURAL do provedor (ver `naming.py`): nao existe
classificador de texto. Se nada estruturado vier, o fator e `unknown` e a persistencia
continua possivel — so sinalizada, para a UI avisar.

Precedencia: `merchant` (estabelecimento) > `person` (pessoa) > `institution` (banco, usado
em transferencia entre contas proprias) > `unknown`. A regra aponta para `categoryId`,
nunca para o nome da categoria.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Category, CategoryRule, Transaction
from .naming import (
    LIMITE_DA_DESCRICAO,
    categoria_por_palavra_chave,
    normalizar,
    palavras_chave,
    primeira_do_tipo,
    similaridade,
    texto_limpo,
)
from .provenance import INTERNAL_SOURCES, is_imported

FONTE_MERCADOPAGO = "mercadopago"
FONTE_OPENFINANCE = "openfinance"

# Ordem de preferencia do fator: o estabelecimento e o mais especifico; a instituicao e o
# ultimo recurso (usada quando o nome da pessoa e o proprio titular, que nao discrimina).
PESO_POR_KIND = {"merchant": 0, "person": 1, "institution": 2, "unknown": 3, "": 4}

SIMILARIDADE_MINIMA = 0.6
LIMITE_DE_ALIASES = 20
# Containment so vale para nomes com tamanho util: "ita" dentro de "itaú" casaria besteira.
TAMANHO_MINIMO_PARA_CONTER = 4


# ⚙️ [INÍCIO: DOMÍNIO - CATEGORIZATION - CHAVE]
def chave(nome: Any) -> str:
    """Forma canonica do nome de uma contraparte (usada em `matchKey` e `aliases`)."""
    return normalizar(nome)


# Teto da PALAVRA da regra (§45). E o mesmo teto da legenda que o provedor entrega
# (`naming.LIMITE_DA_DESCRICAO`): uma chave maior que isso nunca casaria por igualdade com o
# nome registrado na importacao — o banco de dados aceitaria (a coluna tem 255), mas o
# resultado seria "nao pega nada". O limite existe para a INTERFACE dizer isso na hora.
LIMITE_DA_CHAVE = LIMITE_DA_DESCRICAO
# ⚙️ [FIM: DOMÍNIO - CATEGORIZATION - CHAVE]


# ⚙️ [INÍCIO: DOMÍNIO - CATEGORIZATION - TEXTO DA CHAVE]
def texto_da_chave(valor: Any) -> str:
    """Palavra da regra como o usuario digitou, so limpa (uma linha, sem espacos repetidos).

    NAO trunca: a palavra e a chave que o usuario escolheu e corta-la em silencio mudaria a
    escolha dele. O tamanho e cobrado por `validar_chave`.
    """
    return " ".join(str(valor or "").split())
# ⚙️ [FIM: DOMÍNIO - CATEGORIZATION - TEXTO DA CHAVE]


# ⚙️ [INÍCIO: DOMÍNIO - CATEGORIZATION - VALIDAR CHAVE]
def validar_chave(valor: Any) -> str:
    """Palavra da regra pronta para gravar. Levanta `ValueError` quando nao serve.

    Aceita qualquer texto — palavra simples ou frase. O que se cobra e o teto de caracteres,
    que e o do proprio dado comparado (a legenda do provedor).
    """
    texto = texto_da_chave(valor)
    if not texto:
        raise ValueError("Informe a palavra da regra.")
    if len(texto) > LIMITE_DA_CHAVE:
        raise ValueError(
            f"A palavra da regra pode ter no maximo {LIMITE_DA_CHAVE} caracteres "
            "(o mesmo teto da legenda que o provedor envia)."
        )
    return texto
# ⚙️ [FIM: DOMÍNIO - CATEGORIZATION - VALIDAR CHAVE]


# ⚙️ [INÍCIO: DOMÍNIO - CATEGORIZATION - CONTRAPARTE]
def contraparte(
    kind: str,
    nome: Any,
    *,
    id: Any = None,
    source: str = "",
    confidence: str = "high",
) -> dict[str, Any] | None:
    """Monta um fator de contraparte no contrato canonico (ou `None` se nao ha nome)."""
    texto = texto_limpo(nome)
    if not texto:
        return None
    item: dict[str, Any] = {"kind": kind, "name": texto, "source": source, "confidence": confidence}
    if id not in (None, ""):
        item["id"] = str(id)
    return item
# ⚙️ [FIM: DOMÍNIO - CATEGORIZATION - CONTRAPARTE]


# ⚙️ [INÍCIO: DOMÍNIO - CATEGORIZATION - CONTRAPARTES UNICAS]
def contrapartes_unicas(itens: list[dict[str, Any] | None]) -> list[dict[str, Any]]:
    """Remove fatores repetidos (mesmo `kind` e mesma forma canonica)."""
    vistos: set[tuple[str, str]] = set()
    saida: list[dict[str, Any]] = []
    for item in itens:
        if not item:
            continue
        marca = (str(item.get("kind") or ""), chave(item.get("name")))
        if marca in vistos:
            continue
        vistos.add(marca)
        saida.append(item)
    return saida
# ⚙️ [FIM: DOMÍNIO - CATEGORIZATION - CONTRAPARTES UNICAS]


# ⚙️ [INÍCIO: DOMÍNIO - CATEGORIZATION - CASA]
def _casa(regra: dict[str, Any], fator: dict[str, Any]) -> bool:
    alvo_id = str(regra.get("counterpartyId") or "")
    if alvo_id and str(fator.get("id") or "") == alvo_id:
        return True

    alvo = str(regra.get("matchKey") or "") or chave(regra.get("pattern"))
    atual = chave(fator.get("name"))
    if not alvo or not atual:
        return False
    if alvo == atual:
        return True

    for candidato in [alvo, *[str(a) for a in (regra.get("aliases") or [])]]:
        if len(candidato) >= TAMANHO_MINIMO_PARA_CONTER and (
            candidato in atual or atual in candidato
        ):
            return True
    return similaridade(alvo, atual) >= SIMILARIDADE_MINIMA
# ⚙️ [FIM: DOMÍNIO - CATEGORIZATION - CASA]


# ⚙️ [INÍCIO: DOMÍNIO - CATEGORIZATION - SEMANTICA DA REGRA]
def semantica_da_regra(regra: dict[str, Any]) -> str | None:
    """Semantica de investimento/pote ensinada na regra (§45): `resgate`, `aplicacao` ou nada.

    Fica na REGRA (coluna `transferKind`) para a proxima importacao do mesmo nome ja nascer com a
    etiqueta — e, quando as duas pontas sao a MESMA conta, nascer NEUTRA (nem receita nem saldo).
    """
    valor = str(regra.get("transferKind") or "").strip()
    return valor if valor in ("resgate", "aplicacao") else None


def aplicar_semantica_da_transferencia(
    candidate: dict[str, Any], regra: dict[str, Any]
) -> None:
    """Grava a etiqueta ensinada (`resgate`/`aplicacao`) em `tags`, preservando as demais.

    Troca a semantica anterior: a regra e' a decisao mais recente do usuario. Sem semantica na
    regra, nao mexe em nada (as tags que ja existiam continuam).
    """
    kind = semantica_da_regra(regra)
    if kind is None:
        return
    tags = [str(tag) for tag in (candidate.get("tags") or []) if tag]
    candidate["tags"] = [tag for tag in tags if tag not in ("resgate", "aplicacao")] + [kind]
# ⚙️ [FIM: DOMÍNIO - CATEGORIZATION - SEMANTICA DA REGRA]


# ⚙️ [INÍCIO: DOMÍNIO - CATEGORIZATION - CONCLUIDO PELA REGRA]
def marcar_concluido_pela_regra(candidate: dict[str, Any], *, de_fora: bool) -> bool:
    """A REGRA resolveu o lancamento por completo? Entao ele nasce CONCLUIDO na Conciliacao (§44).

    E o que faz a permanencia valer de verdade para as proximas importacoes: o item entra ja com o
    tipo, as pontas (ou a categoria) e NAO volta para a Triagem. Regras parciais continuam caindo
    na fila normalmente — so conclui quando nao falta nada:

    - TRANSFERENCIA (inclui resgate/aplicacao): precisa das DUAS pontas;
    - RECEITA/DESPESA: a CATEGORIA veio da regra e a CONTA veio do extrato;
    - origem INTERNA (manual/folha/estoque/lucros): nunca — nao e lancamento a conciliar.
    """
    if not de_fora:
        return False
    tipo = str(candidate.get("type") or "")
    if tipo == "transfer":
        completo = bool(candidate.get("accountId")) and bool(candidate.get("toAccountId"))
    else:
        completo = bool(candidate.get("categoryId")) and bool(candidate.get("accountId"))
    if not completo:
        return False
    candidate["conciliationStage"] = "concluido"
    candidate["reconciled"] = True
    return True
# ⚙️ [FIM: DOMÍNIO - CATEGORIZATION - CONCLUIDO PELA REGRA]


# ⚙️ [INÍCIO: DOMÍNIO - CATEGORIZATION - REGRAS ORDENADAS]
def regras_ordenadas(regras: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Regras ativas, da mais especifica para a mais generica (matchKey maior desempata)."""
    ativas = [
        regra
        for regra in regras
        if regra.get("active", True) and str(regra.get("categoryId") or "")
    ]
    return sorted(
        ativas,
        key=lambda regra: (
            PESO_POR_KIND.get(str(regra.get("kind") or ""), 9),
            -len(str(regra.get("matchKey") or "")),
        ),
    )
# ⚙️ [FIM: DOMÍNIO - CATEGORIZATION - REGRAS ORDENADAS]


# ⚙️ [INÍCIO: DOMÍNIO - CATEGORIZATION - COMPATIVEL]
def _compativel(regra: dict[str, Any], tipo: str, source: str) -> bool:
    regra_tipo = str(regra.get("type") or "both")
    # Regra de TRANSFERENCIA (§47) casa QUALQUER direcao: a direcao de uma ponta unica importada e
    # leitura nossa, nao fato do extrato — a regra existe justamente para corrigir essa leitura
    # (entra como receita/despesa e passa a valer como transferencia para a conta de destino).
    if regra_tipo != "transfer" and regra_tipo not in (tipo, "both"):
        return False
    origem = str(regra.get("source") or "")
    return not origem or not source or origem == source
# ⚙️ [FIM: DOMÍNIO - CATEGORIZATION - COMPATIVEL]


# ⚙️ [INÍCIO: DOMÍNIO - CATEGORIZATION - ORIENTAR PAR ENSINADO]
def orientar_par_ensinado(
    origem: str | None,
    destino: str | None,
    direcao: str,
    conta_da_linha: str | None = None,
    *,
    trocar_quando_desconhecida: bool = True,
) -> tuple[str | None, str | None]:
    """O PAR ensinado e' SIMETRICO: a DIRECAO do lancamento decide quem e' ORIGEM e quem e' DESTINO.

    O provedor le a direcao SOBRE A CONTA DELE (a do import): `income` = o dinheiro ENTROU nela
    (ela e' o DESTINO); `expense` = o dinheiro SAIU dela (ela e' a ORIGEM). Ensinar o par
    ("Economias" / "Mercado Pago") passa a valer nos DOIS sentidos: uma carga do cofrinho para a
    carteira e um resgate da carteira para o cofrinho caem cada um no seu lado — e o valor aparece
    na conta em que ele REALMENTE entrou —, sem reensinar a regra.

    `conta_da_linha` e' a conta do PROPRIO lancamento: quando ela esta' no par ensinado, a outra
    ponta e' a contraparte e a direcao diz de que lado a conta cai. Sem ela (ou quando ela nao esta'
    no par — o usuario ENSINOU outra origem/destino de proposito), vale a regra historica: expense
    troca o par, income mantem.

    Com UMA ponta so' nada muda (a ponta ensinada continua literal), e origem = destino segue o
    credito sem contrapartida (§47: uma ponta so', creditada) — ou, com a semantica de Resgate/
    Aplicacao, a movimentacao NEUTRA. `transfer` (ja' convertido) tambem devolve o par literal: e' o
    caso de REaplicar a regra ao historico.
    """
    if not origem or not destino or origem == destino:
        return origem, destino
    conta = str(conta_da_linha or "").strip()
    if conta and conta in (str(origem), str(destino)):
        outra = destino if conta == str(origem) else origem
        if str(direcao or "") == "expense":
            return conta, outra
        if str(direcao or "") == "income":
            return outra, conta
    if str(direcao or "") == "expense":
        return (destino, origem) if trocar_quando_desconhecida else (origem, destino)
    return origem, destino
# ⚙️ [FIM: DOMÍNIO - CATEGORIZATION - ORIENTAR PAR ENSINADO]


# ⚙️ [INÍCIO: DOMÍNIO - CATEGORIZATION - APLICAR REGRA DE TRANSFERENCIA]
def aplicar_regra_de_transferencia(candidate: dict[str, Any], regra: dict[str, Any]) -> None:
    """Regra de transferencia (§47): alem da categoria, entrega o TIPO, a ORIGEM e o DESTINO.

    A regra de categoria normal so decide `categoryId`; esta tambem transforma o lancamento em
    `transfer` e aponta a conta de origem (`accountId`) e de destino (`toAccountId`), para a
    proxima importacao do mesmo nome ja entrar com o par rastreado (sem reensinar). Origem e
    destino sao opcionais — sem eles, so o tipo e ajustado.

    E o PONTO UNICO dessa decisao: os fluxos de provedor (Mercado Pago e Open Finance) chegam com
    `categoryId` ja resolvido, entao `categorizar` nao roda para eles — quem os converte e esta
    funcao, chamada junto do casamento da regra (o mesmo par que o arquivo recebe aqui).
    """
    if str(regra.get("type") or "") != "transfer":
        return
    # A conta da PROPRIA linha (antes de virar `transfer`) e' o que permite orientar o par sem
    # ambiguidade quando a regra ensina as duas pontas (ver `orientar_par_ensinado`).
    conta_da_linha = str(candidate.get("accountId") or "").strip() or None
    # A direcao ORIGINAL do candidato (a leitura do provedor sobre a conta DELE) decide qual ponta
    # do par e' a origem — por isso ela e' lida ANTES de o candidato virar `transfer`.
    direcao = str(candidate.get("type") or "")
    candidate["type"] = "transfer"
    origem, destino = orientar_par_ensinado(
        str(regra.get("accountId") or "").strip() or None,
        str(regra.get("toAccountId") or "").strip() or None,
        direcao,
        conta_da_linha,
    )
    if origem:
        candidate["accountId"] = origem
    if destino:
        candidate["toAccountId"] = destino
    # §45: a SEMANTICA ensinada (Resgate/Aplicação) acompanha o par — e' ela que, com as duas pontas
    # na MESMA conta, faz o lancamento nascer NEUTRO (nem receita, nem saldo).
    aplicar_semantica_da_transferencia(candidate, regra)
# ⚙️ [FIM: DOMÍNIO - CATEGORIZATION - APLICAR REGRA DE TRANSFERENCIA]


# ⚙️ [INÍCIO: DOMÍNIO - CATEGORIZATION - CATEGORIA POR REGRA]
def categoria_por_regra(
    regras: list[dict[str, Any]],
    contrapartes: list[dict[str, Any]],
    tipo: str,
    source: str = "",
) -> tuple[str, dict[str, Any] | None]:
    """Melhor regra para os fatores do lancamento: `(categoryId, regra)` ou `("", None)`."""
    for regra in regras_ordenadas(regras):
        if not _compativel(regra, tipo, source):
            continue
        kind = str(regra.get("kind") or "")
        for fator in contrapartes:
            kind_fator = str(fator.get("kind") or "")
            # A regra casa o proprio fator OU um fator `unknown`: quando o provedor omite o
            # campo estruturado, o nome ainda vem na legenda — e a regra do estabelecimento/
            # pessoa continua valendo (por isso ela e resistente a mudanca da legenda).
            if kind and kind != kind_fator and kind_fator != "unknown":
                continue
            if _casa(regra, fator):
                return str(regra["categoryId"]), regra
    return "", None
# ⚙️ [FIM: DOMÍNIO - CATEGORIZATION - CATEGORIA POR REGRA]


# ⚙️ [INÍCIO: DOMÍNIO - CATEGORIZATION - APRENDER ALIAS]
def aprender_alias(regra: dict[str, Any], nomes: list[Any]) -> list[str]:
    """Variantes normalizadas ja vistas para a regra (limitado) — o "aprendizado" do match."""
    aliases = [str(a) for a in (regra.get("aliases") or []) if a]
    for nome in nomes:
        valor = chave(nome)
        if valor and valor not in aliases and valor != str(regra.get("matchKey") or ""):
            aliases.append(valor)
    return aliases[:LIMITE_DE_ALIASES]
# ⚙️ [FIM: DOMÍNIO - CATEGORIZATION - APRENDER ALIAS]


# ⚙️ [INÍCIO: DOMÍNIO - CATEGORIZATION - REGISTRAR ALIASES]
def registrar_aliases(
    db: Session, regra: dict[str, Any], contrapartes: list[dict[str, Any]]
) -> bool:
    """Persiste as variantes de nome vistas para a regra (§45). Devolve `True` se mudou.

    E o que faz o casamento MELHORAR com o tempo: a legenda muda, a variante fica guardada
    em `aliases` e a proxima vez casa sem depender da similaridade. So considera os fatores
    do MESMO tipo da regra (ou `unknown`) — assim o nome da instituicao nao entra no alias de
    uma regra de estabelecimento.
    """
    kind = str(regra.get("kind") or "")
    nomes = [
        str(fator.get("name") or "")
        for fator in contrapartes
        if not kind
        or kind == str(fator.get("kind") or "")
        or str(fator.get("kind") or "") == "unknown"
    ]

    atuais = [str(a) for a in (regra.get("aliases") or []) if a]
    novos = aprender_alias(regra, nomes)
    if novos == atuais:
        return False

    linha = db.get(CategoryRule, str(regra.get("id") or ""))
    if linha is None:
        return False
    linha.aliases = novos
    # Mantem a lista em memoria coerente para os proximos pagamentos do mesmo lote.
    regra["aliases"] = novos
    return True
# ⚙️ [FIM: DOMÍNIO - CATEGORIZATION - REGISTRAR ALIASES]


# ⚙️ [INÍCIO: DOMÍNIO - CATEGORIZATION - REGRAS DO USUARIO]
def regras_do_usuario(db: Session, user_id: str | None) -> list[dict[str, Any]]:
    """Regras do usuario (base da categorizacao automatica na sincronizacao)."""
    consulta = select(CategoryRule)
    if user_id is not None:
        consulta = consulta.where(CategoryRule.userId == user_id)
    return [linha.to_dict() for linha in db.execute(consulta).scalars().all()]


# ============ CADEIA ÚNICA DE CATEGORIZAÇÃO (§M9) ============
#
# A MESMA função para TODA origem: o importado (provedor/arquivo) e o DIGITADO (manual,
# recorrência, folha, estoque, recebíveis, lucros). O que muda é o INPUT (contrapartes do
# provedor × descrição do lançamento); a função não.

SIMBOLO_SISTEMA = "system"
# ⚙️ [FIM: DOMÍNIO - CATEGORIZATION - REGRAS DO USUARIO]


# ⚙️ [INÍCIO: DOMÍNIO - CATEGORIZATION - DECISAO NAO SOBRESCRIVIVEL]
def decisao_nao_sobrescrivivel(category_source: Any) -> bool:
    """A categoria foi decidida pelo USUARIO (`manual`) ou por uma ACAO DE SISTEMA (`system`)?

    Nenhuma das duas pode ser sobrescrita por regra/reprocessamento/restauracao (§M9/D4). Fora
    daqui, quem decide de novo sao `rule`/`provider`/`learned`/`keyword`/`fallback`.
    """
    return str(category_source or "") in ("manual", SIMBOLO_SISTEMA)
# ⚙️ [FIM: DOMÍNIO - CATEGORIZATION - DECISAO NAO SOBRESCRIVIVEL]


# ⚙️ [INÍCIO: DOMÍNIO - CATEGORIZATION - CATEGORIAS DO USUARIO]
def categorias_do_usuario(db: Session, user_id: str | None) -> list[dict[str, Any]]:
    """Categorias do usuário (base de `learned`/`keyword`/`fallback`)."""
    consulta = select(Category)
    if user_id is not None:
        consulta = consulta.where(Category.userId == user_id)
    return [linha.to_dict() for linha in db.execute(consulta).scalars().all()]
# ⚙️ [FIM: DOMÍNIO - CATEGORIZATION - CATEGORIAS DO USUARIO]


# ⚙️ [INÍCIO: DOMÍNIO - CATEGORIZATION - CHAVE DE APRENDIZADO]
def chave_de_aprendizado(descricao: Any) -> str | None:
    """Chave do APRENDIZADO: a DESCRIÇÃO normalizada (o estabelecimento/nome).

    NAO inclui o tipo. O tipo e organizacao do usuario — e ele passou a poder ajustar o tipo de um
    lancamento importado (§50). Se a memoria dependesse do tipo, reclassificar um lancamento antigo
    apagaria a categoria aprendida daquele estabelecimento: o proximo extrato com o MESMO nome
    perderia a decisao. A preferencia por tipo continua existindo onde ela e declarada pelo usuario:
    nas REGRAS (`categoria_por_regra` -> `_compativel`), que vencem o `learned`.
    """
    texto = normalizar(descricao)
    if not texto:
        return None
    return texto
# ⚙️ [FIM: DOMÍNIO - CATEGORIZATION - CHAVE DE APRENDIZADO]


# ⚙️ [INÍCIO: DOMÍNIO - CATEGORIZATION - HISTORICO DE CATEGORIAS]
def historico_de_categorias(db: Session, workspace_id: str | None) -> dict[str, str]:
    """Descrição (estabelecimento/nome) -> categoria já usada no workspace (base do `learned`).

    Uma leitura POR LOTE. Quando a mesma descrição aparece mais de uma vez, vence a mais
    RECENTE — é a decisão mais atual do usuário sobre aquele nome.
    """
    if not workspace_id:
        return {}
    consulta = select(Transaction).where(Transaction.workspaceId == workspace_id)
    recentes: dict[str, tuple[str, str]] = {}
    for row in db.execute(consulta).scalars().all():
        dados = row.to_dict()
        chave_do_aprendizado = chave_de_aprendizado(dados.get("description"))
        categoria = str(dados.get("categoryId") or "")
        if chave_do_aprendizado is None or not categoria:
            continue
        data = str(dados.get("date") or "")
        anterior = recentes.get(chave_do_aprendizado)
        if anterior is None or data >= anterior[0]:
            recentes[chave_do_aprendizado] = (data, categoria)
    return {chave_do_aprendizado: categoria for chave_do_aprendizado, (_, categoria) in recentes.items()}
# ⚙️ [FIM: DOMÍNIO - CATEGORIZATION - HISTORICO DE CATEGORIAS]


# ⚙️ [INÍCIO: DOMÍNIO - CATEGORIZATION - LEMBRAR]
def _lembrar(historico: dict[str, str], candidate: dict[str, Any]) -> None:
    """Guarda a decisão para os PRÓXIMOS do mesmo lote (aprendizado imediato)."""
    chave_do_aprendizado = chave_de_aprendizado(candidate.get("description"))
    categoria = str(candidate.get("categoryId") or "")
    if chave_do_aprendizado is not None and categoria:
        historico[chave_do_aprendizado] = categoria


@dataclass
# ⚙️ [FIM: DOMÍNIO - CATEGORIZATION - LEMBRAR]
# ⚙️ [INÍCIO: DOMÍNIO - CATEGORIZATION - CATEGORIA CONTEXTO]
class CategoriaContexto:
    """O que a cadeia precisa — lido UMA vez por lote (ou uma vez por lançamento)."""

    regras: list[dict[str, Any]] = field(default_factory=list)
    categorias: list[dict[str, Any]] = field(default_factory=list)
    palavras: list[dict[str, Any]] = field(default_factory=list)
    historico: dict[str, str] = field(default_factory=dict)
# ⚙️ [FIM: DOMÍNIO - CATEGORIZATION - CATEGORIA CONTEXTO]


# ⚙️ [INÍCIO: DOMÍNIO - CATEGORIZATION - CARREGAR CONTEXTO]
def carregar_contexto(
    db: Session, *, user_id: str | None, workspace_id: str | None
) -> CategoriaContexto:
    """Lê regras/categorias/dicionário/histórico do usuário e do workspace."""
    return CategoriaContexto(
        regras=regras_do_usuario(db, user_id),
        categorias=categorias_do_usuario(db, user_id),
        palavras=palavras_chave(db),
        historico=historico_de_categorias(db, workspace_id),
    )
# ⚙️ [FIM: DOMÍNIO - CATEGORIZATION - CARREGAR CONTEXTO]


# ⚙️ [INÍCIO: DOMÍNIO - CATEGORIZATION - CATEGORIZAR]
def categorizar(db: Session, candidate: dict[str, Any], *, contexto: CategoriaContexto) -> None:
    """Ordem ÚNICA de categorização (§M9):

    `manual` > **sistema** > `rule` > `provider` > `learned` > `keyword` > `fallback`.

    Muta o `candidate` no lugar. Quem já tem decisão — `manual` (usuário) ou `system` (ação de
    sistema: Folha/Estoque/Lucros/Recebíveis) — NÃO é reclassificado por regra/palavra-chave.
    """
    # 0) Decisão já tomada: preserva `manual`/`system` e aprende com ela para o restante do lote.
    if str(candidate.get("categoryId") or "") and str(candidate.get("categorySource") or ""):
        _lembrar(contexto.historico, candidate)
        return

    contrapartes = candidate.get("counterparties") or []
    tipo = str(candidate.get("type") or "")
    source = str(candidate.get("source") or "")
    # §64: origem de FORA (importado/sincronizado). Para ela o CHUTE FINAL nao cria categoria.
    de_fora = bool(source) and source not in INTERNAL_SOURCES

    # 1) Regra persistida por contraparte (vale para toda origem).
    regra_id, regra = categoria_por_regra(contexto.regras, contrapartes, tipo, source)
    if regra_id:
        candidate["categoryId"] = regra_id
        candidate["categorySource"] = "rule"
        if regra is not None:
            # §47: regra de transferencia tambem entrega o tipo e a conta de destino.
            aplicar_regra_de_transferencia(candidate, regra)
            registrar_aliases(db, regra, contrapartes)
            # §44/§45: com tudo definido pela regra, o item nasce CONCLUIDO (nao volta a Triagem).
            marcar_concluido_pela_regra(candidate, de_fora=de_fora)
        _lembrar(contexto.historico, candidate)
        return

    # 2) Categoria que o PROVEDOR mandou (o adaptador já resolveu o nome para id).
    hint = str(candidate.get("categoryHint") or "")
    if hint:
        candidate["categoryId"] = hint
        candidate["categorySource"] = "provider"
        _lembrar(contexto.historico, candidate)
        return

    # 3) APRENDIDO: reaproveita a categoria de um lançamento com o MESMO estabelecimento/nome.
    chave_do_aprendizado = chave_de_aprendizado(candidate.get("description"))
    aprendida = (
        contexto.historico.get(chave_do_aprendizado) if chave_do_aprendizado is not None else None
    )
    if aprendida and any(str(item.get("id")) == aprendida for item in contexto.categorias):
        candidate["categoryId"] = aprendida
        candidate["categorySource"] = "learned"
        _lembrar(contexto.historico, candidate)
        return

    # 4) Palavra-chave do dicionário semeado; 5) sem casar, a primeira categoria do tipo.
    palavra = categoria_por_palavra_chave(
        contexto.palavras, candidate.get("description"), tipo, contexto.categorias
    )
    if palavra:
        candidate["categoryId"] = palavra
        candidate["categorySource"] = "keyword"
    elif de_fora:
        # §64: o CHUTE FINAL ("primeira do tipo") NAO categoriza lancamento de FORA. Sem
        # regra/palavra-chave, a linha entra SEM CATEGORIA — e' o que a deixa visivel no filtro
        # "Nao categorizadas" da tela de Transacoes para o usuario ensinar uma REGRA PERMANENTE (§45).
        candidate["categoryId"] = ""
        candidate["categorySource"] = ""
    else:
        candidate["categoryId"] = primeira_do_tipo(tipo, contexto.categorias)
        candidate["categorySource"] = "fallback"
    _lembrar(contexto.historico, candidate)
# ⚙️ [FIM: DOMÍNIO - CATEGORIZATION - CATEGORIZAR]


# ⚙️ [INÍCIO: DOMÍNIO - CATEGORIZATION - REBAIXAR FALLBACK IMPORTADO]
def rebaixar_fallback_importado(
    db: Session, *, workspace_ids: list[str] | None = None
) -> int:
    """§64: devolve para SEM CATEGORIA os lancamentos de FORA que entraram no chute final.

    Historico de antes da §64: o "primeira do tipo" (`categorySource == "fallback"`) marcava como
    categorizado o que o app apenas CHUTOU — e o chute escondia o lancamento da vista. Aqui os
    IMPORTADOS/SINCRONIZADOS voltam a ficar sem categoria (`categoryId=""`, `categorySource=""`),
    visiveis no filtro "Nao categorizadas" da tela de Transacoes para o usuario ensinar uma REGRA
    PERMANENTE (§45).

    NUNCA toca decisao do usuario/sistema (`manual`/`system`) nem o que ele editou (`userEdited`) —
    a escolha dele vence. Nao mexe em saldo (categoria nao entra em saldo nem em resultado).
    Devolve quantos foram rebaixados. Sem `workspace_ids`, considera todos.
    """
    consulta = select(Transaction).where(Transaction.categorySource == "fallback")
    if workspace_ids is not None:
        ids = [str(identificador) for identificador in workspace_ids if identificador]
        if not ids:
            return 0
        consulta = consulta.where(Transaction.workspaceId.in_(ids))

    rebaixados = 0
    for linha in db.execute(consulta).scalars().all():
        if not is_imported(linha) or linha.userEdited:
            continue
        linha.categoryId = ""
        linha.categorySource = ""
        rebaixados += 1
    return rebaixados
# ⚙️ [FIM: DOMÍNIO - CATEGORIZATION - REBAIXAR FALLBACK IMPORTADO]


# ⚙️ [INÍCIO: DOMÍNIO - CATEGORIZATION - ALCANCE DA REGRA]
def _fator_preferencial(counterparties: Any) -> dict[str, Any] | None:
    """Fator de contraparte preferido (espelho de `fatorPreferencial`) — merchant > person > ..."""
    lista = [
        fator
        for fator in (counterparties or [])
        if isinstance(fator, dict) and str(fator.get("name") or "").strip()
    ]
    for kind in ("merchant", "person", "institution", "unknown"):
        achado = next((fator for fator in lista if fator.get("kind") == kind), None)
        if achado:
            return achado
    return lista[0] if lista else None


def _chave_casa(alvo: str, texto: str) -> bool:
    """Espelho de `src/lib/categorizer.ts::chaveCasa` (sem aliases)."""
    if not alvo or not texto:
        return False
    if alvo == texto:
        return True
    if len(alvo) >= TAMANHO_MINIMO_PARA_CONTER and (alvo in texto or texto in alvo):
        return True
    return similaridade(alvo, texto) >= SIMILARIDADE_MINIMA


# ⚙️ [INÍCIO: DOMÍNIO - CATEGORIZATION - NOMENCLATURA]
def _campo(linha: Any, nome: str, default: Any = None) -> Any:
    """Le o mesmo campo de um dict (payload da tela) ou de uma linha ORM."""
    return linha.get(nome, default) if isinstance(linha, dict) else getattr(linha, nome, default)


def nome_do_lancamento(linha: Any) -> str:
    """O NOME pelo qual a NOMENCLATURA e' comparada: a contraparte preferencial ou a DESCRICAO.

    E a mesma regua de `alcance_da_regra` e do espelho `src/lib/categorizer.ts::fatorPreferencial`
    — a Conciliacao usa esta funcao para replicar uma decisao nos lancamentos de mesmo nome (§44).
    """
    fator = _fator_preferencial(_campo(linha, "counterparties"))
    return str((fator or {}).get("name") or _campo(linha, "description") or "")


def nomenclatura_casa(
    valor: Any,
    linha: Any,
    *,
    kind: str = "",
    counterparty_id: str = "",
    tipo: str = "both",
) -> bool:
    """O lancamento casa com a NOMENCLATURA ensinada (`kind` + palavra) pela regua da regra (§45)?

    - `counterparty_id` (quando o provedor entrega uma identidade) vence: e' o casamento mais forte;
    - `kind` segue `categoria_por_regra`: a regra do estabelecimento casa o proprio fator OU um
      `unknown` (o provedor omitiu o campo estruturado e o nome veio na legenda);
    - `tipo` so' filtra quando NAO e' `both`/`transfer`: a nomenclatura e' o NOME, e uma regra de
      transferencia alcanca qualquer direcao (§47).
    """
    if tipo not in ("both", "transfer") and str(_campo(linha, "type") or "") != tipo:
        return False
    fatores = _campo(linha, "counterparties") or []
    fator = _fator_preferencial(fatores)
    if counterparty_id and any(
        isinstance(item, dict) and str(item.get("id") or "") == counterparty_id
        for item in fatores
    ):
        return True
    if fator and kind and str(fator.get("kind") or "") not in (kind, "unknown"):
        return False
    alvo = normalizar(texto_da_chave(valor))
    atual = normalizar((fator or {}).get("name") or _campo(linha, "description") or "")
    return _chave_casa(alvo, atual)
# ⚙️ [FIM: DOMÍNIO - CATEGORIZATION - NOMENCLATURA]


def alcance_da_regra(
    transactions: list[dict[str, Any]],
    valor: Any,
    tipo: str = "both",
) -> dict[str, Any]:
    """Quantos lancamentos JA existentes a palavra alcancaria (§45) — PREVIA, nao aplica nada.

    Espelho de `src/lib/categorizer.ts::alcanceDaRegra`: usa o MESMO casamento (`chaveCasa`) sobre o
    texto que a regra compara (fator de contraparte, com a descricao como reserva). Regra de
    TRANSFERENCIA (§47) alcanca QUALQUER tipo.
    """
    alvo = normalizar(texto_da_chave(valor))
    alcance: dict[str, Any] = {
        "total": 0,
        "despesas": 0,
        "receitas": 0,
        "transferencias": 0,
        "nomes": [],
    }
    if not alvo:
        return alcance

    sem_filtro_de_tipo = tipo in ("both", "transfer")
    for item in transactions:
        if not sem_filtro_de_tipo and item.get("type") != tipo:
            continue
        nome = normalizar(nome_do_lancamento(item))
        if not _chave_casa(alvo, nome):
            continue
        alcance["total"] += 1
        item_tipo = item.get("type")
        if item_tipo == "expense":
            alcance["despesas"] += 1
        elif item_tipo == "income":
            alcance["receitas"] += 1
        else:
            alcance["transferencias"] += 1
        if len(alcance["nomes"]) < 5:
            alcance["nomes"].append(item.get("description"))
    return alcance
# ⚙️ [FIM: DOMÍNIO - CATEGORIZATION - ALCANCE DA REGRA]
# ⚙️ [FIM: DOMÍNIO - CATEGORIZATION]

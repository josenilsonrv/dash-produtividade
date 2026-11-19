# 🔄 [INÍCIO: ROTA - CATEGORY RULES]
"""Regras de categorizacao persistente por contraparte (§45).

A leitura (`GET /api/categoryRules`) fica no CRUD generico; a ESCRITA vem para ca porque
criar uma regra pode reclassificar lancamentos existentes (`applyNow`) e excluir nao pode
passar pelo CRUD cru.

A regra aponta para `categoryId` (nunca para o nome da categoria): renomear a categoria
nao quebra a regra e nao deixa nome antigo persistido; excluir a categoria roda a cascata
em `routers/categories.py`.
"""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..domain.balances import apply_effect
from ..domain.categorization import (
    LIMITE_DA_CHAVE,
    alcance_da_regra,
    aplicar_semantica_da_transferencia,
    categoria_por_regra,
    chave,
    decisao_nao_sobrescrivivel,
    orientar_par_ensinado,
    semantica_da_regra,
    texto_da_chave,
    validar_chave,
)
from ..domain.lancamentos import categoria_de_transferencia
from ..models import Account, Category, CategoryRule, Transaction
from ..security import get_current_user_id, owned_workspace_ids

router = APIRouter(prefix="/api/categoryRules", tags=["categoryRules"])

# Teto da reclassificacao retroativa: evita varrer o historico inteiro numa requisicao.
LIMITE_DE_REAPLICACAO = 2000


# 🔄 [INÍCIO: ROTA - CATEGORY RULES - AGORA]
def _agora() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")
# 🔄 [FIM: ROTA - CATEGORY RULES - AGORA]


# 🔄 [INÍCIO: ROTA - CATEGORY RULES - CATEGORIA DO USUARIO]
def _categoria_do_usuario(db: Session, category_id: str, user_id: str | None) -> Category:
    if not category_id:
        raise HTTPException(422, "Informe a categoria da regra.")
    categoria = db.get(Category, category_id)
    if categoria is None:
        raise HTTPException(422, "Categoria nao encontrada.")
    if user_id is not None and categoria.userId not in (None, user_id):
        raise HTTPException(403, "Categoria nao pertence ao usuario.")
    return categoria
# 🔄 [FIM: ROTA - CATEGORY RULES - CATEGORIA DO USUARIO]


# 🔄 [INÍCIO: ROTA - CATEGORY RULES - CONTA DO USUARIO]
def _conta_do_usuario(
    db: Session, account_id: str, user_id: str | None, papel: str = "conta de destino"
) -> Account:
    """Conta de ORIGEM/DESTINO de uma regra de transferencia (§47): existe e e' do usuario."""
    if not account_id:
        raise HTTPException(422, f"Informe a {papel}.")
    conta = db.get(Account, account_id)
    if conta is None:
        raise HTTPException(422, f"{papel.capitalize()} nao encontrada.")
    if user_id is not None and conta.workspaceId not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, f"{papel.capitalize()} nao pertence ao usuario.")
    return conta
# 🔄 [FIM: ROTA - CATEGORY RULES - CONTA DO USUARIO]


# 🔄 [INÍCIO: ROTA - CATEGORY RULES - DO USUARIO]
def _do_usuario(regra: CategoryRule, user_id: str | None) -> None:
    if user_id is not None and regra.userId not in (None, user_id):
        raise HTTPException(403, "Acesso negado.")
# 🔄 [FIM: ROTA - CATEGORY RULES - DO USUARIO]


# 🔄 [INÍCIO: ROTA - CATEGORY RULES - AVISO DO PAR]
def _aviso_do_par(regra: dict[str, Any]) -> str | None:
    """ORIGEM = DESTINO numa regra de TRANSFERENCIA: o aviso depende da SEMANTICA (§47/§45).

    - RESGATE/APLICACAO: o par identico e' NEUTRO (o dinheiro so mudou de pote dentro do mesmo lugar
      rastreado) — nada entra no Saldo e nada vira receita;
    - TRANSFERENCIA COMUM: e' um CREDITO SEM CONTRAPARTIDA — o valor ENTRA na conta e conta como
      RECEITA (somando no Saldo). E o formato legitimo do dinheiro que veio de FORA do app; para
      NEUTRALIZAR, o destino tem de ser OUTRA conta.
    """
    if str(regra.get("type") or "") != "transfer":
        return None
    origem = str(regra.get("accountId") or "").strip()
    destino = str(regra.get("toAccountId") or "").strip()
    if not origem or origem != destino:
        return None
    if semantica_da_regra(regra) is not None:
        return (
            "Resgate/Aplicação com a MESMA conta nas duas pontas: cada lançamento fica NEUTRO — "
            "não soma no Saldo e não entra em Receitas/Despesas."
        )
    return (
        "A conta de destino e a MESMA de origem: cada lancamento vira credito sem contrapartida "
        "(§47) — conta como RECEITA e soma no Saldo. Para neutralizar, escolha outra conta de destino."
    )
# 🔄 [FIM: ROTA - CATEGORY RULES - AVISO DO PAR]


# 🔄 [INÍCIO: ROTA - CATEGORY RULES - REAPLICAR]
def _converter_para_transferencia(
    db: Session,
    linha: Transaction,
    category_id: str,
    destino: str | None,
    origem: str | None = None,
    regra: CategoryRule | None = None,
) -> None:
    """Converte um lancamento EXISTENTE em transferencia e ACERTA O SALDO (§47).

    Reverte o efeito do que ele era (receita/despesa) e aplica o da transferencia — debito na
    ORIGEM e credito no DESTINO. Quando a regra ENSINA a conta de origem, ela tambem passa a ser
    essa: como o efeito antigo e' revertido ANTES, o dinheiro sai da conta antiga e entra na nova (o
    saldo acompanha dos dois lados). Sem esse par o numero da conta continuaria contando a leitura
    antiga: o usuario veria a transacao convertida na tela com o saldo errado.

    A SEMANTICA ensinada (`transferKind`) vai para `tags`: e' ela que, com o par identico, faz o
    lancamento ficar NEUTRO (§45) em vez de virar credito sem contrapartida.

    Contas cujo saldo vem da INSTITUICAO (Open Finance) nao sao tocadas — `apply_effect` ja' as
    ignora (§48).
    """
    apply_effect(db, linha.to_dict(), -1)
    linha.type = "transfer"
    if origem:
        linha.accountId = origem
    linha.toAccountId = destino
    linha.categoryId = category_id
    linha.categorySource = "rule"
    if regra is not None:
        dados = linha.to_dict()
        aplicar_semantica_da_transferencia(dados, regra.to_dict())
        linha.tags = dados.get("tags") or []
    db.flush()
    apply_effect(db, linha.to_dict(), 1)


def _reaplicar(db: Session, regra: CategoryRule, user_id: str | None) -> tuple[int, int]:
    """Aplica a regra aos lancamentos que JA existem. Devolve `(alterados, ignorados)`.

    E o que faz "ensinar uma vez" valer tambem para o historico. Para regra de CATEGORIA, NUNCA
    sobrescreve:

    - `manual` (escolha do usuario) e `system` (acao de sistema) — §M9/D4;
    - `userEdited` (§50): o que o usuario ASSUMIU (titulo/categoria/tipo/destino...) vence a regra,
      igual ao "Reprocessar". `None`/`False` = nunca assumido, continua elegivel.

    Regra de CATEGORIA troca so a categoria. Regra de **TRANSFERENCIA** (§47) troca tambem o TIPO e
    a CONTA DE DESTINO e, com eles, o **EFEITO NO SALDO** (`_converter_para_transferencia`): o
    dinheiro deixa de ser receita/despesa e passa a ser movimentacao entre contas — as contas
    precisam refletir isso, senao o Saldo seguiria contando a leitura antiga. Por isso a conversao
    e' deliberada e so' acontece quando o usuario pede (`applyNow`).

    DIFERENCA no `userEdited` (§47 x §50): cravar o DESTINO e' uma DECLARACAO ("estas linhas sao
    movimentacoes para esta conta"), entao na TRANSFERENCIA a intencao explicita vence o
    `userEdited` — todas as linhas de mesma nomenclatura passam a ter o destino. A conversao so'
    troca tipo/destino/categoria: titulo, anotacoes e o vinculo com a importacao continuam
    intactos.

    `ignorados` conta apenas os que CASARAM com a regra e seriam alterados de fato — ruido de
    linhas sem relacao com a regra nao entra na conta.
    """
    regra_dict = regra.to_dict()
    transferencia = str(regra_dict.get("type") or "") == "transfer"
    destino = str(regra_dict.get("toAccountId") or "").strip() or None
    origem = str(regra_dict.get("accountId") or "").strip() or None
    semantica = semantica_da_regra(regra_dict)

    consulta = select(Transaction)
    if user_id is not None:
        consulta = consulta.where(
            Transaction.workspaceId.in_(owned_workspace_ids(db, user_id))
        )

    alterados = 0
    ignorados = 0
    for linha in db.execute(consulta).scalars().all():
        if decisao_nao_sobrescrivivel(linha.categorySource):
            continue
        if transferencia:
            # A linha EXISTENTE recebe o par ORIENTADO pela direcao dela: quando a conta da linha e'
            # uma das pontas ensinadas, a outra ponta e' a contraparte (o MESMO criterio dos imports).
            # Fora disso o par fica LITERAL — e' a declaracao "estas linhas passam a ter esta origem e
            # este destino" (o caso do reparo do historico).
            origem_linha, destino_linha = orientar_par_ensinado(
                origem,
                destino,
                str(linha.type),
                linha.accountId,
                trocar_quando_desconhecida=False,
            )
            # Ja' e' exatamente o que a regra ensina (mesmo tipo, mesma origem, mesmo destino e a
            # MESMA semantica): nada a fazer. O 3o termo so' entra quando a regra ENSINA a origem.
            mesma_semantica = semantica is None or semantica in (linha.tags or [])
            if (
                str(linha.type) == "transfer"
                and (linha.toAccountId or None) == destino_linha
                and (origem_linha is None or linha.accountId == origem_linha)
                and mesma_semantica
            ):
                continue
        elif linha.categoryId == regra.categoryId:
            continue
        # Regra de transferencia casa QUALQUER tipo: a direcao de uma ponta unica importada e'
        # leitura nossa, nao fato do extrato (§47) — e' ela que corrige essa leitura.
        if not transferencia and str(regra.type or "both") not in (linha.type, "both"):
            continue
        casou, _ = categoria_por_regra(
            [regra_dict], list(linha.counterparties or []), linha.type, ""
        )
        if not casou:
            continue
        # §47 x §50: CATEGORIA respeita o que o usuario assumiu; TRANSFERENCIA nao — cravar o
        # destino e' uma DECLARACAO, e a intencao explicita vence o `userEdited` (titulo, anotacoes
        # e vinculo com a importacao seguem intactos; a conversao so' troca tipo/destino/categoria).
        if linha.userEdited and not transferencia:
            ignorados += 1
            continue
        if transferencia:
            _converter_para_transferencia(
                db, linha, regra.categoryId, destino_linha, origem_linha, regra
            )
        else:
            linha.categoryId = regra.categoryId
            linha.categorySource = "rule"
        alterados += 1
        if alterados >= LIMITE_DE_REAPLICACAO:
            break
    return alterados, ignorados


@router.get("/preview")
# 🔄 [FIM: ROTA - CATEGORY RULES - REAPLICAR]
# 🔄 [INÍCIO: ROTA - CATEGORY RULES - PREVIEW]
def preview(
    key: str = Query(...),
    type: str = Query(default="both"),
    workspaceId: str | None = Query(default=None),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """PREVIA do alcance de uma palavra de regra (§45): quantos lancamentos ela pegaria HOJE.

    O calculo mora em `domain/categorization.py::alcance_da_regra` (dono unico, espelho de
    `src/lib/categorizer.ts::alcanceDaRegra` — paridade em `test_categorization_parity.py`). O router
    so monta as ENTRADAS (lancamentos autorizados) — a tela deixa de varrer a colecao inteira.
    """
    consulta = select(Transaction)
    if workspaceId:
        if user_id is not None and workspaceId not in owned_workspace_ids(db, user_id):
            raise HTTPException(403, "Workspace nao pertence ao usuario autenticado.")
        consulta = consulta.where(Transaction.workspaceId == workspaceId)
    elif user_id is not None:
        consulta = consulta.where(Transaction.workspaceId.in_(owned_workspace_ids(db, user_id)))
    transacoes = [row.to_dict() for row in db.execute(consulta).scalars().all()]
    return alcance_da_regra(transacoes, key, type)
@router.post("", status_code=201)
# 🔄 [FIM: ROTA - CATEGORY RULES - PREVIEW]
# 🔄 [INÍCIO: ROTA - CATEGORY RULES - CREATE RULE]
def create_rule(
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Cria a regra aprendida uma vez ("sempre categorizar este estabelecimento/pessoa").

    `kind` e `counterpartyId` vem do fator que o usuario escolheu na tela; `source` vazio
    faz a regra valer para TODOS os provedores (MP e Open Finance). Com `applyNow`, os
    lancamentos existentes que casam sao reclassificados.
    """
    # A palavra da regra e ESCOLHA DO USUARIO (aceita uma palavra ou uma frase): o que se cobra
    # e o teto de caracteres — acima dele a chave nunca casaria com a legenda do provedor.
    # Sem esta validacao, um texto maior que a coluna (255) virava erro 500 do banco.
    try:
        pattern = validar_chave(payload.get("pattern"))
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    kind = str(payload.get("kind") or "").strip()
    tipo = str(payload.get("type") or "both")
    to_account_id = str(payload.get("toAccountId") or "").strip() or None
    account_id = str(payload.get("accountId") or "").strip() or None
    category_id = str(payload.get("categoryId") or "").strip()
    # §45: SEMANTICA de investimento/pote (Resgate/Aplicacao). So existe em regra de transferencia;
    # e' ela que faz as proximas importacoes nascerem com a etiqueta — e neutras no par identico.
    transfer_kind = str(payload.get("transferKind") or "").strip() or None
    if transfer_kind not in (None, "resgate", "aplicacao"):
        raise HTTPException(422, "transferKind deve ser resgate ou aplicacao.")
    if transfer_kind and tipo != "transfer":
        raise HTTPException(422, "transferKind so vale para regra de transferencia.")
    if tipo == "transfer":
        # Regra de TRANSFERENCIA entre contas proprias (§47): como o dinheiro so mudou de lugar, a
        # categoria e a neutra "Transferencias" (garantida na hora quando nao vier uma). Origem e
        # destino sao OPCIONAIS — uma ponta so continua sendo transferencia; com elas, o par fica
        # rastreado e (com `applyNow`) o historico de mesma nomenclatura e' convertido junto.
        if account_id:
            _conta_do_usuario(db, account_id, user_id, "conta de origem")
        if to_account_id:
            _conta_do_usuario(db, to_account_id, user_id)
        if not category_id:
            category_id = categoria_de_transferencia(db, user_id=user_id)
    _categoria_do_usuario(db, category_id, user_id)

    match_key = chave(pattern)
    if not match_key:
        raise HTTPException(422, "O nome informado nao tem conteudo utilizavel.")

    existente = db.execute(
        select(CategoryRule).where(
            CategoryRule.matchKey == match_key, CategoryRule.kind == kind
        )
    ).scalars().first()
    if existente is not None:
        _do_usuario(existente, user_id)
        if (
            existente.categoryId != category_id
            or existente.type != tipo
            or (existente.toAccountId or None) != to_account_id
            or (existente.accountId or None) != account_id
            or (existente.transferKind or None) != transfer_kind
        ):
            existente.categoryId = category_id
            existente.type = tipo
            existente.toAccountId = to_account_id
            existente.accountId = account_id
            existente.transferKind = transfer_kind
            existente.updatedAt = _agora()
            db.flush()
        # `applyNow` vale TAMBEM quando a regra ja' existia: antes a rota retornava cedo e o
        # "Aplicar tambem aos lancamentos anteriores" era ignorado em silencio — o usuario ensinava
        # a conta de destino e nada acontecia com o historico.
        aplicados, ignorados = (
            _reaplicar(db, existente, user_id) if payload.get("applyNow") else (0, 0)
        )
        db.commit()
        db.refresh(existente)
        return {
            "rule": existente.to_dict(),
            "created": False,
            "applied": aplicados,
            "ignored": ignorados,
            # §47: origem = destino NAO neutraliza — o cliente mostra isto ao usuario.
            "warning": _aviso_do_par(existente.to_dict()),
        }

    regra = CategoryRule(
        id=str(payload.get("id") or f"rule_{uuid.uuid4().hex[:20]}"),
        userId=user_id,
        kind=kind,
        pattern=pattern,
        matchKey=match_key,
        # Aliases sao AUXILIARES (variantes ja vistas do mesmo nome): os que passam do teto sao
        # descartados — nunca truncados, porque truncar criaria uma variante que ninguem ensinou.
        aliases=[
            texto_da_chave(alias)
            for alias in (payload.get("aliases") or [])
            if alias and len(texto_da_chave(alias)) <= LIMITE_DA_CHAVE
        ],
        counterpartyId=str(payload.get("counterpartyId") or "").strip() or None,
        categoryId=category_id,
        type=tipo,
        toAccountId=to_account_id,
        accountId=account_id,
        transferKind=transfer_kind,
        source=str(payload.get("source") or ""),
        active=True,
        createdAt=_agora(),
        updatedAt=_agora(),
    )
    db.add(regra)

    aplicados, ignorados = (
        _reaplicar(db, regra, user_id) if payload.get("applyNow") else (0, 0)
    )
    db.commit()
    db.refresh(regra)
    return {
        "rule": regra.to_dict(),
        "created": True,
        "applied": aplicados,
        "ignored": ignorados,
        # §47: origem = destino NAO neutraliza — o cliente mostra isto ao usuario.
        "warning": _aviso_do_par(regra.to_dict()),
    }


@router.put("/{rule_id}")
# 🔄 [FIM: ROTA - CATEGORY RULES - CREATE RULE]
# 🔄 [INÍCIO: ROTA - CATEGORY RULES - UPDATE RULE]
def update_rule(
    rule_id: str,
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Edita uma regra: categoria, tipo, origem, estado (ativa/pausada), nome e destino."""
    regra = db.get(CategoryRule, rule_id)
    if regra is None:
        raise HTTPException(404, "Regra nao encontrada.")
    _do_usuario(regra, user_id)

    if payload.get("categoryId"):
        _categoria_do_usuario(db, str(payload["categoryId"]), user_id)
        regra.categoryId = str(payload["categoryId"])
    if "type" in payload and payload["type"]:
        novo_tipo = str(payload["type"])
        # Virou regra de TRANSFERENCIA (§47) sem categoria propria: usa a neutra "Transferencias".
        if novo_tipo == "transfer" and not regra.categoryId:
            regra.categoryId = categoria_de_transferencia(db, user_id=user_id)
        regra.type = novo_tipo
        # §45: regra que deixou de ser transferencia nao carrega semantica de resgate/aplicacao.
        if novo_tipo != "transfer":
            regra.transferKind = None
    if "toAccountId" in payload:
        # Destino e OPCIONAL: `null`/vazio limpa (a regra volta a so converter o tipo).
        novo_destino = str(payload.get("toAccountId") or "").strip() or None
        if novo_destino:
            _conta_do_usuario(db, novo_destino, user_id)
        regra.toAccountId = novo_destino
    if "accountId" in payload:
        # Origem e OPCIONAL: `null`/vazio limpa (a regra volta a nao mexer na conta de origem).
        nova_origem = str(payload.get("accountId") or "").strip() or None
        if nova_origem:
            _conta_do_usuario(db, nova_origem, user_id, "conta de origem")
        regra.accountId = nova_origem
    if "transferKind" in payload:
        # §45: `null`/vazio limpa a semantica (a regra volta a ser transferencia comum).
        nova_semantica = str(payload.get("transferKind") or "").strip() or None
        if nova_semantica not in (None, "resgate", "aplicacao"):
            raise HTTPException(422, "transferKind deve ser resgate ou aplicacao.")
        if nova_semantica and str(regra.type or "") != "transfer":
            raise HTTPException(422, "transferKind so vale para regra de transferencia.")
        regra.transferKind = nova_semantica
    if "source" in payload and payload["source"] is not None:
        regra.source = str(payload["source"])
    if "pattern" in payload and payload["pattern"]:
        try:
            novo_pattern = validar_chave(payload["pattern"])
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        regra.pattern = novo_pattern
        regra.matchKey = chave(novo_pattern)
    if "active" in payload and payload["active"] is not None:
        regra.active = bool(payload["active"])

    regra.updatedAt = _agora()
    # §47: editar a regra TAMBEM reaplica ao historico quando o cliente pede (`applyNow`). Antes
    # so' o POST reaplicava: quem editava o DESTINO numa regra ja' existente via a regra mudar e
    # NADA acontecer com os lancamentos anteriores.
    aplicados, ignorados = (
        _reaplicar(db, regra, user_id) if payload.get("applyNow") else (0, 0)
    )
    db.commit()
    db.refresh(regra)
    return {
        **regra.to_dict(),
        "applied": aplicados,
        "ignored": ignorados,
        # §47: origem = destino NAO neutraliza — o cliente mostra isto ao usuario.
        "warning": _aviso_do_par(regra.to_dict()),
    }


@router.delete("/{rule_id}")
# 🔄 [FIM: ROTA - CATEGORY RULES - UPDATE RULE]
# 🔄 [INÍCIO: ROTA - CATEGORY RULES - DELETE RULE]
def delete_rule(
    rule_id: str,
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    regra = db.get(CategoryRule, rule_id)
    if regra is None:
        raise HTTPException(404, "Regra nao encontrada.")
    _do_usuario(regra, user_id)
    db.delete(regra)
    db.commit()
    return {"ok": True}
# 🔄 [FIM: ROTA - CATEGORY RULES - DELETE RULE]
# 🔄 [FIM: ROTA - CATEGORY RULES]

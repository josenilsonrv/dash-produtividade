# ⚙️ [INÍCIO: DOMÍNIO - INGEST]
"""Molde (forma canonica) + fluxo unico de importacao (§4).

`normalizar` e o MOLDE: funcao pura que recebe o que a fonte coletou (cada uma num formato) e
devolve SEMPRE a mesma forma — nao decide, nao grava, nao toca banco. `ingerir_lote` e o FLUXO:
recebe o lote e roda, num unico caminho, deduplicacao -> categorizacao -> criacao -> saldo ->
ImportJob -> pareamento -> conciliacao.

Recolha por origem; tratamento unico (§1): nenhuma regra aqui decide pelo FORMATO — decide pelo
comportamento (`balanceSource`, "existem duas pontas?", `is_imported`).
"""
from __future__ import annotations

import logging
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import ImportJob, Transaction
from .balances import apply_effect
from .categorization import CategoriaContexto, carregar_contexto, chave_de_aprendizado
from .dates import today_iso
from .dedup import (
    acrescentar_ao_indice,
    classificar_candidatos,
    indexar_existentes,
    possiveis_entre_contas,
    resumo_por_nivel,
    summarize_levels,
)
# ATENCAO: o FLUXO de ARQUIVO (PDF/OFX/CSV/Excel) usa APENAS `chaves_nao_duplicata`
# (decisoes "nao e duplicata"). Ele **nao** consulta `external_ids_ignorados` (o `undone`):
# a trava de reimportacao (`ignoredMovements`) e' um conceito da SINCRONIZACAO do provedor
# (Mercado Pago / Open Finance) — para arquivo, quem reenvia o mesmo extrato e' o proprio
# usuario, entao reimportar tem de funcionar SEMPRE. Ver
# `backend/tests/test_reimportacao_arquivo.py`.
from .ignored import (
    chaves_nao_duplicata,
    origem_do_formato,
)
from .lancamentos import criar as criar_lancamento, limpar_lancamento
from .matching import parear_workspace
from .naming import texto_limpo

LIMITE_DA_DESCRICAO = 500
DESCRICAO_PADRAO = "Lançamento importado"

logger = logging.getLogger(__name__)

# Status do provedor que significam "ainda nao aconteceu" (nao alteram saldo).
_STATUS_PENDENTE = frozenset(
    {"PENDING", "PENDENTE", "PROCESSING", "IN_PROCESS", "AUTHORIZED", "SCHEDULED"}
)


# ⚙️ [INÍCIO: DOMÍNIO - INGEST - SO DATA]
def _so_data(valor: Any) -> str:
    """Qualquer data ISO (com hora/fuso) -> `YYYY-MM-DD` (string vazia se nao der)."""
    texto = str(valor or "").strip()
    if not texto:
        return ""
    if len(texto) >= 10 and texto[4] == "-" and texto[7] == "-":
        return texto[:10]
    try:
        return datetime.fromisoformat(texto.replace("Z", "+00:00")).date().isoformat()
    except ValueError:
        return ""
# ⚙️ [FIM: DOMÍNIO - INGEST - SO DATA]


# ⚙️ [INÍCIO: DOMÍNIO - INGEST - STATUS]
def _status(valor: Any) -> str:
    """Status do provedor/arquivo -> o nosso (`paid`/`pending`). Ausente = `paid`."""
    bruto = str(valor or "").strip().upper()
    return "pending" if bruto in _STATUS_PENDENTE else "paid"
# ⚙️ [FIM: DOMÍNIO - INGEST - STATUS]


# ⚙️ [INÍCIO: DOMÍNIO - INGEST - NORMALIZAR]
def normalizar(
    item: dict[str, Any],
    *,
    source: str,
    account_id: str | None = None,
    card_id: str | None = None,
) -> dict[str, Any]:
    """MOLDE (§4.1): item da fonte -> contrato canonico. PURA (nao grava, nao decide)."""
    data = dict(item)
    data["source"] = str(data.get("source") or source or "manual")
    if account_id and not data.get("accountId"):
        data["accountId"] = account_id
    if card_id and not data.get("cardId"):
        data["cardId"] = card_id

    data["date"] = _so_data(data.get("date"))

    # Valor SEMPRE positivo; o sinal vira `type` quando a fonte nao informou.
    amount = float(data.get("amount") or 0)
    tipo = str(data.get("type") or "").strip()
    if tipo not in ("income", "expense", "transfer"):
        tipo = "income" if amount >= 0 else "expense"
    data["type"] = tipo
    data["amount"] = abs(amount)

    descricao = texto_limpo(data.get("description"))[:LIMITE_DA_DESCRICAO]
    data["description"] = descricao or DESCRICAO_PADRAO
    original = texto_limpo(data.get("originalDescription"))[:LIMITE_DA_DESCRICAO]
    # §53: o texto da fonte NUNCA se perde.
    data["originalDescription"] = original or descricao or DESCRICAO_PADRAO

    data["status"] = _status(data.get("status"))

    # HORA da ocorrencia: preservada quando a fonte informa (Mercado Pago). O `date` continua
    # sendo o dia — este campo e so para a leitura no Historico de Importacoes.
    ocorrencia = str(data.get("occurredAt") or "").strip()[:32]
    data["occurredAt"] = ocorrencia or None

    # Contrapartes no contrato canonico (§45): quando a fonte nao manda fator estruturado, o
    # fator e `unknown` com a descricao — o mesmo caminho de MP/OF.
    data["counterparties"] = data.get("counterparties") or [
        {
            "kind": "unknown",
            "name": data["description"],
            "source": data["source"],
            "confidence": "low",
        }
    ]
    return data
# ⚙️ [FIM: DOMÍNIO - INGEST - NORMALIZAR]






# ⚙️ [INÍCIO: DOMÍNIO - INGEST - MONTAR IMPORT JOB]
def montar_import_job(
    *,
    job_id: str,
    workspace_id: str | None,
    arquivo: str,
    formato: str,
    considerados: int,
    importados: int,
    duplicados: int,
    ignorados: int,
    para_conciliar: int,
    erros: int,
    niveis: dict[str, int],
    transaction_ids: list[str],
    possible_items: list[dict[str, Any]],
) -> ImportJob:
    """Monta o RECIBO do lote com UMA definicao por campo (§2.5), valida em toda origem.

    - `found` = **candidatos considerados** (avaliados) no lote, nao "linhas do arquivo";
    - `imported` = lancamentos efetivamente criados;
    - `duplicates` = ja existiam (identidade externa / hash / similaridade);
    - `ignored` = o usuario DESFEZ e a sincronizacao pulou (nao e duplicata);
    - `possible` = precisam de decisao na Conciliacao (`possibleItems`);
    - `levels` = detalhe por nivel de duplicidade.
    """
    return ImportJob(
        id=job_id,
        workspaceId=workspace_id,
        file=arquivo,
        format=formato,
        date=today_iso(),
        found=considerados,
        imported=importados,
        duplicates=duplicados,
        ignored=ignorados,
        possible=para_conciliar,
        errors=erros,
        levels=niveis,
        transactionIds=transaction_ids,
        possibleItems=possible_items,
    )


@dataclass
# ⚙️ [FIM: DOMÍNIO - INGEST - MONTAR IMPORT JOB]
# ⚙️ [INÍCIO: DOMÍNIO - INGEST - RESULTADO INGESTAO]
class ResultadoIngestao:
    """O que o FLUXO devolve, para o adaptador montar a resposta da propria rota."""

    job: ImportJob | None
    criados: list[str] = field(default_factory=list)
    pulados: int = 0
    ignorados: int = 0
    possiveis: int = 0
    erros: int = 0
    pareados: int = 0
    # T2 (fatiamento): o resumo e os itens de conciliacao DESTA pagina, para o driver que processa
    # o lote em partes acumular tudo no MESMO recibo (`ingerir_lote_fatiado`).
    niveis: dict[str, int] = field(default_factory=dict)
    possible_items: list[dict[str, Any]] = field(default_factory=list)
# ⚙️ [FIM: DOMÍNIO - INGEST - RESULTADO INGESTAO]


# ⚙️ [INÍCIO: DOMÍNIO - INGEST - IDS EXISTENTES]
def ids_existentes(db: Session, workspace_id: str | None) -> set[str]:
    """Ids externos que JA existem no workspace — inclusive os ABSORVIDOS pelo pareamento (§52).

    A sincronizacao do provedor casa por essa identidade; sem os absorvidos, a perna que virou
    `transfer` voltaria a ser importada (o id continua no provedor).
    """
    if not workspace_id:
        return set()
    linhas = db.execute(
        select(Transaction.externalId, Transaction.absorbedExternalIds).where(
            Transaction.workspaceId == workspace_id
        )
    ).all()
    ids: set[str] = set()
    for externo, absorvidos in linhas:
        if externo:
            ids.add(str(externo))
        ids.update(str(valor) for valor in (absorvidos or []) if valor)
    return ids
# ⚙️ [FIM: DOMÍNIO - INGEST - IDS EXISTENTES]



# ⚙️ [INÍCIO: DOMÍNIO - INGEST - INGERIR CANDIDATOS]
def ingerir_candidatos(
    db: Session,
    candidatos: list[dict[str, Any]],
    *,
    workspace_id: str | None,
    arquivo: str,
    formato: str,
    source: str,
    user_id: str | None = None,
    job_id: str | None = None,
    deduplicar: bool = False,
    pulados: int = 0,
    ignorados: int = 0,
    aplicar_saldo: bool = True,
    conciliacao_cruzada_depois: bool = False,
    niveis: dict[str, int] | None = None,
    considerados: int | None = None,
    remover: list[str] | None = None,
    exigir_criados: bool = False,
    registrar_recibo: bool = True,
    job_existente: ImportJob | None = None,
    # speed/T2: o DRIVER do lote fatiado monta base/indice/contexto UMA vez e reusa em todas as
    # paginas (sem reler o banco). `None` = comportamento anterior (le do banco nesta chamada).
    base: list[dict[str, Any]] | None = None,
    indice: dict[str, Any] | None = None,
    nao_duplicatas: frozenset[str] | None = None,
    contexto: CategoriaContexto | None = None,
    # speed/T2: `False` deixa o pareamento para o DRIVER rodar UMA vez no fim do lote.
    parear: bool = True,
) -> ResultadoIngestao:
    """TRATAMENTO unico (§1): candidatos ja formalizados -> lancamentos + `ImportJob`.

    O que muda por origem e **comportamento**, nunca formato:

    - `deduplicar=True` (arquivo): roda o dedup completo (identidade -> FITID -> hash ->
      similaridade, inclusive entre contas) e SEGURA a correspondencia duvidosa;
    - `deduplicar=False` (provedor): o adaptador ja entregou os candidatos unicos e informa
      `pulados`/`ignorados` (a coleta casa por identidade externa);
    - `aplicar_saldo`: `False` quando quem manda no saldo e a instituicao (Open Finance) ou
      quando a origem recalcula o saldo (Mercado Pago);
    - `conciliacao_cruzada_depois`: o provedor compara o que criou agora com as OUTRAS contas
      depois de gravar (a Conciliação decide);
    - `registrar_recibo`: `False` na chegada em TEMPO REAL — o lancamento entra agora e a LINHA
      do Historico e criada depois, agrupada pela acao "Atualizar historico".
    """
    lista = [{**dict(item), "workspaceId": workspace_id} for item in candidatos]
    job_id = job_id or str(uuid.uuid4())

    # Formato ANTIGO de um provedor (ex.: compra parcelada como um lancamento so): remove antes.
    for tx_id in remover or []:
        antigo = db.get(Transaction, tx_id)
        if antigo is None:
            continue
        if aplicar_saldo:
            apply_effect(db, antigo.to_dict(), -1)
        db.delete(antigo)
    if remover:
        db.flush()

    possiveis: list[tuple[dict[str, Any], dict[str, str]]] = []
    unicos: list[dict[str, Any]]

    if deduplicar:
        # speed/T2: base/indice podem vir do DRIVER (montados UMA vez por lote). Sem eles, releem
        # do banco nesta chamada (comportamento anterior, usado por quem chama `ingerir_candidatos`
        # direto — provedor, tempo real, testes).
        if base is None:
            consulta = select(Transaction)
            if workspace_id:
                consulta = consulta.where(Transaction.workspaceId == workspace_id)
            base = [row.to_dict() for row in db.execute(consulta).scalars().all()]
        if indice is None:
            indice = indexar_existentes(base)
        # ARQUIVO: NAO passa `external_ids_ignorados` (o `undone`). So' as decisoes
        # "nao e duplicata" entram — a trava de reimportacao e' exclusiva da sincronizacao
        # do provedor. Assim, desfazer um lote e reimportar o MESMO extrato sempre funciona.
        ignoradas = (
            nao_duplicatas
            if nao_duplicatas is not None
            else frozenset(chaves_nao_duplicata(db, workspace_id))
        )
        unicos, duplicados = classificar_candidatos(
            lista, base, ignorados=ignoradas, indice=indice
        )
        exactos = [par for par in duplicados if par[1]["level"] != "similar"]
        possiveis = [par for par in duplicados if par[1]["level"] == "similar"]
        pulados = len(exactos)
        niveis = summarize_levels(duplicados)
        considerados = len(lista) if considerados is None else considerados
    else:
        unicos = lista
        niveis = niveis or resumo_por_nivel("externalId", pulados)
        if considerados is None:
            considerados = len(lista) + pulados + ignorados

    # Categoria/regras/dicionário/histórico: UMA leitura por lote (o fluxo recebe o contexto já
    # montado, sem reler o banco por linha). speed/T2: o DRIVER pode passar o contexto pronto —
    # reaproveitado em todas as páginas do MESMO lote (a mutação de `historico` em `_lembrar`
    # continua valendo para as linhas seguintes).
    contexto = contexto or carregar_contexto(db, user_id=user_id, workspace_id=workspace_id)

    criados: list[str] = []
    criadas_rows: list[Transaction] = []
    erros = 0
    for candidate in unicos:
        try:
            # SAVEPOINT por linha (`begin_nested`): no Postgres um INSERT invalido ABORTA a
            # transacao inteira e todas as linhas seguintes falhariam em cascata — era o "Erro
            # interno no servidor" em alguns lotes. Com o savepoint, SO a linha ruim fica fora; as
            # boas entram. No SQLite isso nao acontecia, por isso o antigo `try/except` parecia
            # suficiente.
            with db.begin_nested():
                # FLUXO ÚNICO (§M3): categorização (M9) + defaults + efeito no saldo + proveniência.
                row = criar_lancamento(
                    db,
                    candidate,
                    source=source,
                    workspace_id=workspace_id,
                    contexto=contexto,
                    import_job_id=(
                        job_existente.id
                        if job_existente is not None
                        else (job_id if registrar_recibo else None)
                    ),
                    reconciled=False,
                    aplicar_saldo=aplicar_saldo,
                )
            criados.append(row.id)
            criadas_rows.append(row)
        except Exception:  # noqa: BLE001 - conta a linha como erro, sem derrubar o lote
            logger.exception("Falha ao importar um lancamento do lote.")
            erros += 1

    # speed/T2: mantém a base/índice do LOTE em sincronia com o que esta página gravou, para a
    # próxima deduplicar sem reler o banco (a dedup continua enxergando o lote inteiro). Só roda
    # quando o DRIVER compartilhou as estruturas (`base`/`indice`). Como este lote deixa o
    # pareamento para o fim (`parear=False`), nada é removido no meio — a base só cresce.
    if base is not None and indice is not None:
        novas = [row.to_dict() for row in criadas_rows]
        base.extend(novas)
        acrescentar_ao_indice(indice, novas)
        # Aprendizado imediato também para as linhas que JÁ vinham categorizadas (o `_lembrar` só
        # roda na cadeia de `categorizar`): mantém o `historico` do lote igual ao de uma releitura.
        for dados in novas:
            chave_aprendida = chave_de_aprendizado(dados.get("description"))
            categoria = str(dados.get("categoryId") or "")
            if chave_aprendida is not None and categoria:
                contexto.historico[chave_aprendida] = categoria

    # §52: parear as duas pontas (§8). speed/T2: o DRIVER roda isto UMA vez no fim do lote
    # (`parear=False` aqui) — antes era a cada página, reindexando o workspace inteiro. BLINDADO:
    # parear/conciliar sao ACESSORIOS — um registro estranho nao pode derrubar com 500 o lote que
    # ja entrou (nem, no Postgres, abortar a transacao antes do commit).
    if parear:
        try:
            with db.begin_nested():
                pareados = parear_workspace(db, workspace_id) if workspace_id else 0
        except Exception:  # noqa: BLE001
            logger.exception("Falha ao parear as duas pontas; o lote segue gravado.")
            pareados = 0
    else:
        pareados = 0

    # Conciliação CRUZADA depois de criar (provedores): o que entrou agora e comparado com o que
    # ja existia em OUTRAS contas. No arquivo, a propria dedup ja separou as similares.
    # BLINDADO: a conciliacao e acessoria e roda depois de o lote ja estar gravado — falha aqui
    # vira log, nunca 500 (nem aborta a transacao no Postgres).
    if conciliacao_cruzada_depois and criados and workspace_id:
        try:
            with db.begin_nested():
                base = [
                    row.to_dict()
                    for row in db.execute(
                        select(Transaction).where(Transaction.workspaceId == workspace_id)
                    ).scalars().all()
                ]
                novas = [
                    row.to_dict()
                    for row in (db.get(Transaction, identificador) for identificador in criados)
                    if row is not None
                ]
                possiveis = possiveis_entre_contas(
                    novas, base, ignorados=frozenset(chaves_nao_duplicata(db, workspace_id))
                )
        except Exception:  # noqa: BLE001
            logger.exception("Falha na conciliacao cruzada; o lote segue gravado.")
            possiveis = []

    # §2.2: o item de conciliacao guarda o PAR que a dedup encontrou (`matchedTransactionId` +
    # `matchedLevel`), alem da propria linha. Sem isto a tela tinha de recomparar cada item contra a
    # BASE INTEIRA (`findDuplicateEntreContas`) so para saber qual lancamento "ja existe".
    itens_conciliacao = [
        {
            **limpar_lancamento(dict(item)),
            "matchedTransactionId": match.get("transactionId"),
            "matchedLevel": match.get("level"),
        }
        for item, match in possiveis
    ]
    resultado = ResultadoIngestao(
        job=None,
        criados=criados,
        pulados=pulados,
        ignorados=ignorados,
        possiveis=len(possiveis),
        erros=erros,
        pareados=pareados,
        niveis=(niveis or {}),
        possible_items=itens_conciliacao,
    )

    # T2 (fatiamento): o DRIVER tem o recibo em maos — ele acumula as paginas e fecha o recibo.
    # Aqui so grava as linhas DESTA pagina (todas com o `importJobId` do recibo) e o pareamento.
    if job_existente is not None:
        db.commit()
        return resultado

    # SEM RECIBO (chegada em TEMPO REAL): o lancamento entra agora e a LINHA do Historico nasce
    # depois, agrupada pela acao "Atualizar historico". Sem isto, cada aviso do webhook viraria
    # uma linha propria no Historico de Importacoes.
    if not registrar_recibo:
        db.commit()
        return resultado

    # Sem nada a registrar, nao ha recibo (a sincronizacao que nao ve nada nao polui o Historico).
    # `exigir_criados` e para a chegada em TEMPO REAL: sem lancamento novo, nao ha o que mostrar.
    if exigir_criados and not criados:
        db.commit()
        return resultado
    if not (criados or pulados or ignorados or possiveis or erros):
        db.commit()
        return resultado

    job = montar_import_job(
        job_id=job_id,
        workspace_id=workspace_id,
        arquivo=arquivo,
        formato=formato,
        considerados=considerados if considerados is not None else len(lista),
        importados=len(criados),
        duplicados=pulados,
        ignorados=ignorados,
        para_conciliar=len(possiveis),
        erros=erros,
        niveis=niveis or {},
        transaction_ids=criados,
        possible_items=itens_conciliacao,
    )
    db.add(job)
    db.commit()
    db.refresh(job)
    resultado.job = job
    return resultado
# ⚙️ [FIM: DOMÍNIO - INGEST - INGERIR CANDIDATOS]




# ⚙️ [INÍCIO: DOMÍNIO - INGEST - FATIA DE INGESTAO]
# Fatia IDEAL medida (Fase 0/§10 de `docs/plano-escala-importacao.md`): com a dedup INDEXADA (T1),
# 1.000 linhas/parte ficam <= ~5,4 s MESMO com historico de 5.000. A QUANTIDADE de fatias cresce com
# o input (5 mil = 5 partes, 10 mil = 10...). Ajustavel em `ingerir_lote_fatiado(..., fatia=...)`.
FATIA_DE_INGESTAO = 1000
# ⚙️ [FIM: DOMÍNIO - INGEST - FATIA DE INGESTAO]


# ⚙️ [INÍCIO: DOMÍNIO - INGEST - EM FATIAS]
def _em_fatias(itens: list[Any], fatia: int) -> list[list[Any]]:
    """Divide a lista em partes de `fatia` (a ultima pode ser menor). `fatia <= 0` = uma so parte."""
    tamanho = fatia if fatia and fatia > 0 else (len(itens) or 1)
    return [itens[inicio : inicio + tamanho] for inicio in range(0, len(itens), tamanho)]
# ⚙️ [FIM: DOMÍNIO - INGEST - EM FATIAS]


# ⚙️ [INÍCIO: DOMÍNIO - INGEST - SOMAR NIVEIS]
def _somar_niveis(acumulado: dict[str, int] | None, novo: dict[str, int] | None) -> dict[str, int]:
    """Soma dois resumos por nivel de duplicidade (T2: acumula uma pagina por vez)."""
    total = {nivel: int(valor or 0) for nivel, valor in (acumulado or {}).items()}
    for nivel, quantidade in (novo or {}).items():
        total[nivel] = total.get(nivel, 0) + int(quantidade or 0)
    return total
# ⚙️ [FIM: DOMÍNIO - INGEST - SOMAR NIVEIS]


# ⚙️ [INÍCIO: DOMÍNIO - INGEST - INGERIR LOTE FATIADO]
def ingerir_lote_fatiado(
    db: Session,
    lote: dict[str, Any],
    *,
    user_id: str | None = None,
    job_id: str | None = None,
    fatia: int = FATIA_DE_INGESTAO,
) -> ResultadoIngestao:
    """FLUXO unico do lote de ARQUIVO processado EM FATIAS (T2 — `docs/plano-escala-importacao.md`).

    O lote continua INTEIRO num so `POST`/job, mas o servidor o processa em paginas de `fatia` linhas
    (`FATIA_DE_INGESTAO` por padrao). Cada pagina roda o MESMO tratamento (`ingerir_candidatos`), com
    o recibo JA existente, e tem COMMIT proprio: o recibo e atualizado parte a parte, entao o
    `GET /imports/{jobId}/status` mostra o PROGRESSO. A dedup continua enxergando o que as paginas
    anteriores gravaram (mesmo workspace) — uma linha repetida entra UMA vez.

    Um unico `ImportJob` (Historico e Desfazer seguem iguais). Quando o lote cabe numa fatia, o
    resultado e IDENTICO ao caminho anterior (uma pagina).
    """
    workspace_id = lote.get("workspaceId")
    meta = lote.get("meta") or {}
    formato = str(meta.get("format") or lote.get("format") or "OFX")
    source = str(lote.get("source") or origem_do_formato(formato))
    arquivo = str(meta.get("file") or lote.get("file") or "importacao")
    items = list(lote.get("items") or [])
    if not items:
        raise ValueError("Envie `items` com os lancamentos do extrato.")

    candidatos = [
        normalizar(
            item,
            source=source,
            account_id=lote.get("accountId"),
            card_id=lote.get("cardId"),
        )
        for item in items
    ]

    job_id = job_id or str(uuid.uuid4())
    job = db.get(ImportJob, job_id)
    if job is None:
        # Recibo criado JA com status `processing`: a tela acompanha pelo `/status` desde o inicio.
        job = ImportJob(
            id=job_id,
            workspaceId=workspace_id,
            file=arquivo,
            format=formato,
            date=today_iso(),
            found=len(candidatos),
            imported=0,
            duplicates=0,
            ignored=0,
            possible=0,
            errors=0,
            levels={},
            transactionIds=[],
            possibleItems=[],
            status="processing",
            stage="writing",
            startedAt=datetime.now(timezone.utc).isoformat(),
        )
        db.add(job)
    else:
        # RETOMADA (o worker re-tenta o MESMO job): recomeca a partir do que ja esta gravado — a
        # dedup PULA o que entrou, entao nao duplica. Zera os contadores para nao somar duas vezes.
        job.found = len(candidatos)
        job.imported = 0
        job.duplicates = 0
        job.ignored = 0
        job.possible = 0
        job.errors = 0
        job.levels = {}
        job.transactionIds = []
        job.possibleItems = []
        job.status = "processing"
        job.stage = "writing"
        job.error = None
    db.commit()

    # speed/T2: as leituras O(histórico) do lote são feitas UMA vez e reusadas em TODAS as páginas.
    # Antes, cada página relia a base inteira (dedup) E o workspace inteiro (pareamento), além de
    # reler o histórico para categorizar — o custo crescia com `páginas × histórico`. O índice de
    # dedup é ATUALIZADO a cada página (`ingerir_candidatos`), então a dedup continua enxergando o
    # lote inteiro (uma linha repetida entre páginas entra UMA vez).
    base: list[dict[str, Any]] = []
    if workspace_id:
        base = [
            row.to_dict()
            for row in db.execute(
                select(Transaction).where(Transaction.workspaceId == workspace_id)
            ).scalars().all()
        ]
    indice = indexar_existentes(base)
    nao_duplicatas = frozenset(chaves_nao_duplicata(db, workspace_id))
    contexto = carregar_contexto(db, user_id=user_id, workspace_id=workspace_id)

    for pagina in _em_fatias(candidatos, fatia):
        resultado = ingerir_candidatos(
            db,
            pagina,
            workspace_id=workspace_id,
            arquivo=arquivo,
            formato=formato,
            source=source,
            user_id=user_id,
            job_id=job_id,
            # ARQUIVO: dedup completo (todos os niveis), sem "desfeitos" e efeito no saldo do app.
            deduplicar=True,
            job_existente=job,
            # speed/T2: estruturas compartilhadas do lote (a pagina NAO relê o banco).
            base=base,
            indice=indice,
            nao_duplicatas=nao_duplicatas,
            contexto=contexto,
            # O pareamento roda UMA vez, no fim do lote (abaixo).
            parear=False,
        )
        job.imported = int(job.imported or 0) + len(resultado.criados)
        job.duplicates = int(job.duplicates or 0) + resultado.pulados
        job.ignored = int(job.ignored or 0) + resultado.ignorados
        job.possible = int(job.possible or 0) + resultado.possiveis
        job.errors = int(job.errors or 0) + resultado.erros
        job.levels = _somar_niveis(job.levels, resultado.niveis)
        job.transactionIds = [*(job.transactionIds or []), *resultado.criados]
        job.possibleItems = [*(job.possibleItems or []), *resultado.possible_items]
        # Progresso VISIVEL: o recibo passa a refletir o que ja entrou (commit por pagina).
        db.commit()

    # ETAPA visivel (speed/T2): terminou de GRAVAR as paginas e entrou no PAREAMENTO das duas pontas.
    job.stage = "matching"
    db.commit()

    # §52: parear as duas pontas UMA vez, ao fim do lote (§8). Antes era a CADA página (reindexando
    # o workspace inteiro). BLINDADO: parear é acessório — falha vira log, nunca 500.
    pareados = 0
    if workspace_id:
        try:
            with db.begin_nested():
                pareados = parear_workspace(db, workspace_id)
        except Exception:  # noqa: BLE001
            logger.exception("Falha ao parear as duas pontas; o lote segue gravado.")
            pareados = 0

    # `transactionIds`: os criados no lote (inclui os ABSORVIDOS pelo pareamento, que somem da
    # tabela) + o que ainda aponta para o recibo (RETOMADA: nao perde o vinculo). `imported` e o
    # tamanho desse conjunto — o MESMO numero do recibo antigo (o pareamento funde pernas, mas as
    # duas foram "importadas"). Fecha o recibo com valores EXATOS, sem depender do acumulador.
    ids_atuais = list(
        db.execute(select(Transaction.id).where(Transaction.importJobId == job_id)).scalars().all()
    )
    job.transactionIds = list(dict.fromkeys([*(job.transactionIds or []), *ids_atuais]))
    job.imported = len(job.transactionIds)
    job.status = "completed"
    job.stage = "done"
    job.finishedAt = datetime.now(timezone.utc).isoformat()
    db.commit()
    db.refresh(job)
    return ResultadoIngestao(
        job=job,
        criados=list(job.transactionIds or []),
        pulados=int(job.duplicates or 0),
        ignorados=int(job.ignored or 0),
        possiveis=int(job.possible or 0),
        erros=int(job.errors or 0),
        pareados=pareados,
        niveis=job.levels or {},
        possible_items=list(job.possibleItems or []),
    )
# ⚙️ [FIM: DOMÍNIO - INGEST - INGERIR LOTE FATIADO]



# ⚙️ [INÍCIO: DOMÍNIO - INGEST - INGERIR LOTE]
def ingerir_lote(
    db: Session,
    lote: dict[str, Any],
    *,
    user_id: str | None = None,
    job_id: str | None = None,
) -> ResultadoIngestao:
    """FLUXO unico para o lote de ARQUIVO (§4.2): molde -> tratamento, EM FATIAS (T2).

    Mantem a assinatura historica e delega para `ingerir_lote_fatiado`. Quando o lote cabe numa
    fatia (o caso comum), o resultado e IDENTICO ao caminho de antes (uma pagina).
    """
    return ingerir_lote_fatiado(db, lote, user_id=user_id, job_id=job_id)
# ⚙️ [FIM: DOMÍNIO - INGEST - INGERIR LOTE]


# ⚙️ [FIM: DOMÍNIO - INGEST]

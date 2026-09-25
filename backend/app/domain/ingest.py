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
from datetime import datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import ImportJob, Transaction
from .balances import apply_effect
from .categorization import carregar_contexto
from .dates import today_iso
from .dedup import (
    classificar_candidatos,
    possiveis_entre_contas,
    resumo_por_nivel,
    summarize_levels,
)
from .ignored import (
    chaves_nao_duplicata,
    external_ids_ignorados,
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
        consulta = select(Transaction)
        if workspace_id:
            consulta = consulta.where(Transaction.workspaceId == workspace_id)
        base = [row.to_dict() for row in db.execute(consulta).scalars().all()]
        unicos, duplicados = classificar_candidatos(
            lista, base, ignorados=frozenset(chaves_nao_duplicata(db, workspace_id))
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
    # montado, sem reler o banco por linha).
    contexto = carregar_contexto(db, user_id=user_id, workspace_id=workspace_id)

    criados: list[str] = []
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
                    import_job_id=job_id if registrar_recibo else None,
                    reconciled=False,
                    aplicar_saldo=aplicar_saldo,
                )
            criados.append(row.id)
        except Exception:  # noqa: BLE001 - conta a linha como erro, sem derrubar o lote
            logger.exception("Falha ao importar um lancamento do lote.")
            erros += 1

    # §52: parear as duas pontas ANTES de fechar o recibo e de qualquer recalculo de saldo (§8).
    # BLINDADO: parear/conciliar sao ACESSORIOS — um registro estranho nao pode derrubar com 500
    # o lote que ja entrou (nem, no Postgres, abortar a transacao antes do commit).
    try:
        with db.begin_nested():
            pareados = parear_workspace(db, workspace_id) if workspace_id else 0
    except Exception:  # noqa: BLE001
        logger.exception("Falha ao parear as duas pontas; o lote segue gravado.")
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

    resultado = ResultadoIngestao(
        job=None,
        criados=criados,
        pulados=pulados,
        ignorados=ignorados,
        possiveis=len(possiveis),
        erros=erros,
        pareados=pareados,
    )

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
        possible_items=[limpar_lancamento(dict(item)) for item, _ in possiveis],
    )
    db.add(job)
    db.commit()
    db.refresh(job)
    resultado.job = job
    return resultado
# ⚙️ [FIM: DOMÍNIO - INGEST - INGERIR CANDIDATOS]




# ⚙️ [INÍCIO: DOMÍNIO - INGEST - INGERIR LOTE]
def ingerir_lote(
    db: Session,
    lote: dict[str, Any],
    *,
    user_id: str | None = None,
    job_id: str | None = None,
) -> ResultadoIngestao:
    """FLUXO unico para o lote de ARQUIVO (§4.2): molde -> tratamento.

    O adaptador (modal) entrega os campos JA identificados; aqui o `normalizar` (molde) garante
    a forma canonica e o `ingerir_candidatos` roda o tratamento comum a toda origem (criar,
    saldo, `ImportJob`, pareamento). O Mercado Pago e o Open Finance chamam o MESMO
    `ingerir_candidatos` — a diferenca entre as origens e comportamento, nunca formato.
    """
    workspace_id = lote.get("workspaceId")
    meta = lote.get("meta") or {}
    formato = str(meta.get("format") or lote.get("format") or "OFX")
    source = str(lote.get("source") or origem_do_formato(formato))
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
    return ingerir_candidatos(
        db,
        candidatos,
        workspace_id=workspace_id,
        arquivo=str(meta.get("file") or lote.get("file") or "importacao"),
        formato=formato,
        source=source,
        user_id=user_id,
        # id RESERVADO pelo upload assincrono: o recibo nasce com o mesmo id que a tela ja
        # conhece (F1). `None` no caminho sincrono -> o FLUXO gera um id novo.
        job_id=job_id,
        # ARQUIVO: dedup completo (todos os niveis), sem "desfeitos" (nao ha ressincronizacao) e
        # o efeito no saldo e do proprio app.
        deduplicar=True,
    )
# ⚙️ [FIM: DOMÍNIO - INGEST - INGERIR LOTE]

# ⚙️ [FIM: DOMÍNIO - INGEST]

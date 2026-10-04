# 🧪 [INÍCIO: TESTE - INGEST FATIADO PARITY]
"""speed/T2 — FATIAR NAO muda o resultado (paridade com o caminho de PAGINA UNICA).

Prova que o driver (`ingest.ingerir_lote_fatiado`) entrega o MESMO estado final com 1 pagina ou com
muitas, mesmo agora que base/indice/contexto de categorizacao sao montados UMA vez por lote e o
pareamento roda UMA vez no fim (`docs/plano-pendencias-performance.md`):

- a assinatura dos lancamentos e' identica (mesmos tipos, valores, data, descricao e pareamento);
- a dedup intra-arquivo ENTRE paginas continua valendo (linha repetida entra UMA vez);
- o pareamento entre paginas continua fundindo o par numa `transfer`.
"""
from __future__ import annotations

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.domain.ingest import ingerir_lote_fatiado
from backend.app.models import ImportJob, Transaction
from backend.tests.conftest import semear_saldo


# 🧪 [INÍCIO: TESTE - INGEST FATIADO PARITY - ACCOUNT]
def _account(client: TestClient, account_id: str, workspace_id: str) -> None:
    resposta = client.post(
        "/api/accounts",
        json={"id": account_id, "workspaceId": workspace_id, "name": account_id},
    )
    assert resposta.status_code == 201, resposta.text
    semear_saldo(account_id, 1000.0)
# 🧪 [FIM: TESTE - INGEST FATIADO PARITY - ACCOUNT]


# 🧪 [INÍCIO: TESTE - INGEST FATIADO PARITY - ASSINATURA]
def _assinatura(db_session: Session, workspace_id: str) -> list[tuple]:
    """Estado observavel dos lancamentos do workspace, ordenado — compara duas execucoes."""
    linhas = db_session.execute(
        select(Transaction).where(Transaction.workspaceId == workspace_id)
    ).scalars().all()
    return sorted(
        (
            row.externalId or "",
            row.date,
            round(float(row.amount), 2),
            row.type,
            row.description,
            row.transferGroupId or "",
            tuple(row.absorbedExternalIds or []),
        )
        for row in linhas
    )
# 🧪 [FIM: TESTE - INGEST FATIADO PARITY - ASSINATURA]


# 🧪 [INÍCIO: TESTE - INGEST FATIADO PARITY - LOTE]
def _lote(workspace_id: str, account_id: str, quantidade: int) -> dict:
    """Lote de ARQUIVO com `quantidade` linhas DISTINTAS (cada uma vira um lancamento)."""
    return {
        "workspaceId": workspace_id,
        "meta": {"file": "extrato.ofx", "format": "OFX"},
        "items": [
            {
                "type": "expense",
                "description": f"Compra {i}",
                "amount": 10.0 + i,
                "date": "2026-09-10",
                "accountId": account_id,
                "status": "paid",
                "tags": [],
                "externalId": f"ext-{i}",
            }
            for i in range(quantidade)
        ],
    }
# 🧪 [FIM: TESTE - INGEST FATIADO PARITY - LOTE]


# 🧪 [INÍCIO: TESTE - INGEST FATIADO PARITY - PARIDADE PAGINA UNICA]
def test_fatiado_paridade_com_pagina_unica(client: TestClient, db_session: Session) -> None:
    """7 linhas em 1 pagina == 7 linhas em fatias de 2 (contadores E estado final iguais)."""
    _account(client, "accU", "wU")
    _account(client, "accF", "wF")

    unico = ingerir_lote_fatiado(db_session, _lote("wU", "accU", 7), fatia=1000)
    fatiado = ingerir_lote_fatiado(db_session, _lote("wF", "accF", 7), fatia=2)

    assert unico.job is not None and fatiado.job is not None
    assert (unico.job.found, unico.job.imported, unico.job.duplicates, unico.job.ignored) == (
        fatiado.job.found,
        fatiado.job.imported,
        fatiado.job.duplicates,
        fatiado.job.ignored,
    )
    assert _assinatura(db_session, "wU") == _assinatura(db_session, "wF")
# 🧪 [FIM: TESTE - INGEST FATIADO PARITY - PARIDADE PAGINA UNICA]


# 🧪 [INÍCIO: TESTE - INGEST FATIADO PARITY - DEDUP ENTRE PAGINAS]
def test_dedup_intra_arquivo_entre_paginas(client: TestClient, db_session: Session) -> None:
    """Linha repetida em paginas DIFERENTES entra UMA vez (o indice do lote ve a pagina anterior)."""
    _account(client, "acc1", "w1")
    lote = _lote("w1", "acc1", 4)
    # A ultima linha (pagina 2, fatia=2) repete a identidade da PRIMEIRA (pagina 1).
    lote["items"][3]["externalId"] = lote["items"][0]["externalId"]
    lote["items"][3]["description"] = lote["items"][0]["description"]
    lote["items"][3]["amount"] = lote["items"][0]["amount"]

    resultado = ingerir_lote_fatiado(db_session, lote, fatia=2)

    assert resultado.job is not None
    assert resultado.job.imported == 3
    assert resultado.job.duplicates == 1
    assert len(db_session.execute(select(Transaction)).scalars().all()) == 3
# 🧪 [FIM: TESTE - INGEST FATIADO PARITY - DEDUP ENTRE PAGINAS]


# 🧪 [INÍCIO: TESTE - INGEST FATIADO PARITY - PAREAMENTO ENTRE PAGINAS]
def test_pareamento_entre_paginas(client: TestClient, db_session: Session) -> None:
    """As duas pernas de uma transferencia, cada uma numa pagina, sao fundidas (pareamento no fim)."""
    _account(client, "accA", "w1")
    _account(client, "accB", "w1")
    lote = {
        "workspaceId": "w1",
        "meta": {"file": "extrato.ofx", "format": "OFX"},
        "items": [
            {
                "type": "expense",
                "description": "PIX enviado",
                "amount": 250.0,
                "date": "2026-09-10",
                "accountId": "accA",
                "status": "paid",
                "tags": [],
                "externalId": "leg-out",
            },
            {
                "type": "income",
                "description": "PIX recebido",
                "amount": 250.0,
                "date": "2026-09-10",
                "accountId": "accB",
                "status": "paid",
                "tags": [],
                "externalId": "leg-in",
            },
        ],
    }

    resultado = ingerir_lote_fatiado(db_session, lote, fatia=1)  # cada perna em uma pagina

    assert resultado.job is not None
    linhas = db_session.execute(select(Transaction)).scalars().all()
    assert len(linhas) == 1  # as duas pernas viraram UMA `transfer`
    transfer = linhas[0]
    assert transfer.type == "transfer"
    assert transfer.transferGroupId
    assert transfer.externalId == "leg-out"
    assert list(transfer.absorbedExternalIds or []) == ["leg-in"]
# 🧪 [FIM: TESTE - INGEST FATIADO PARITY - PAREAMENTO ENTRE PAGINAS]


# 🧪 [INÍCIO: TESTE - INGEST FATIADO PARITY - RETOMADA NAO DUPLICA]
def test_retomada_nao_duplica_com_estruturas_compartilhadas(
    client: TestClient, db_session: Session
) -> None:
    """Reprocessar o MESMO `job_id` nao duplica (base compartilhada ve o lote ja gravado)."""
    _account(client, "acc1", "w1")

    primeiro = ingerir_lote_fatiado(db_session, _lote("w1", "acc1", 6), fatia=2)
    assert primeiro.job is not None
    job_id = primeiro.job.id

    segundo = ingerir_lote_fatiado(db_session, _lote("w1", "acc1", 6), job_id=job_id, fatia=2)

    assert segundo.job is not None
    assert segundo.job.id == job_id
    assert segundo.job.imported == 6
    assert len(segundo.job.transactionIds or []) == 6
    assert len(db_session.execute(select(Transaction)).scalars().all()) == 6
    assert len(db_session.execute(select(ImportJob)).scalars().all()) == 1
# 🧪 [FIM: TESTE - INGEST FATIADO PARITY - RETOMADA NAO DUPLICA]
# 🧪 [FIM: TESTE - INGEST FATIADO PARITY]

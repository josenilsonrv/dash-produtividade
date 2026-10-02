# 🧪 [INÍCIO: TESTE - INGEST FATIADO]
"""T2 — a ingestao em FATIAS (§T2 / `docs/plano-escala-importacao.md`).

Prova que `ingest.ingerir_lote_fatiado` processa um lote MAIOR que a fatia:

- fecha UM unico `ImportJob` (nao um por parte) e liga TODAS as linhas ao mesmo recibo;
- o TOTAL e identico ao de uma pagina so (fatiar nao muda o resultado);
- na RETOMADA (mesmo `job_id`, cenario do worker que re-tenta) NAO duplica — a dedup ve o que as
  fatias anteriores gravaram.
"""
from __future__ import annotations

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.domain.ingest import ingerir_lote_fatiado
from backend.app.models import ImportJob, Transaction
from backend.tests.conftest import semear_saldo


# 🧪 [INÍCIO: TESTE - INGEST FATIADO - ACCOUNT]
def _account(client: TestClient, account_id: str) -> None:
    resposta = client.post(
        "/api/accounts",
        json={"id": account_id, "workspaceId": "w1", "name": account_id},
    )
    assert resposta.status_code == 201, resposta.text
    semear_saldo(account_id, 1000.0)
# 🧪 [FIM: TESTE - INGEST FATIADO - ACCOUNT]


# 🧪 [INÍCIO: TESTE - INGEST FATIADO - LOTE]
def _lote(quantidade: int) -> dict:
    """Lote de ARQUIVO com `quantidade` linhas DISTINTAS (cada uma vira um lancamento)."""
    return {
        "workspaceId": "w1",
        "meta": {"file": "extrato.ofx", "format": "OFX"},
        "items": [
            {
                "type": "expense",
                "description": f"Compra {i}",
                "amount": 10.0 + i,
                "date": "2026-09-10",
                "accountId": "acc1",
                "status": "paid",
                "tags": [],
                "externalId": f"ext-{i}",
            }
            for i in range(quantidade)
        ],
    }
# 🧪 [FIM: TESTE - INGEST FATIADO - LOTE]


# 🧪 [INÍCIO: TESTE - INGEST FATIADO - UM RECIBO ACUMULA AS FATIAS]
def test_fatiado_um_recibo_acumula_as_fatias(client: TestClient, db_session: Session) -> None:
    """5 linhas em fatias de 2 -> UM recibo com `imported=5` e todas as linhas ligadas a ele."""
    _account(client, "acc1")

    resultado = ingerir_lote_fatiado(db_session, _lote(5), fatia=2)

    job = resultado.job
    assert job is not None
    assert job.status == "completed"
    assert job.found == 5
    assert job.imported == 5
    assert len(job.transactionIds or []) == 5

    # UM unico recibo para o lote inteiro (nao um por fatia).
    assert len(db_session.execute(select(ImportJob)).scalars().all()) == 1

    criadas = db_session.execute(select(Transaction)).scalars().all()
    assert len(criadas) == 5
    assert all(row.importJobId == job.id for row in criadas)
# 🧪 [FIM: TESTE - INGEST FATIADO - UM RECIBO ACUMULA AS FATIAS]


# 🧪 [INÍCIO: TESTE - INGEST FATIADO - MESMO RESULTADO DE UMA PAGINA]
def test_fatiado_mesmo_resultado_de_uma_pagina(client: TestClient, db_session: Session) -> None:
    """Fatiar nao muda o TOTAL: 5 linhas em fatias de 2 == 5 linhas de uma vez."""
    _account(client, "acc1")

    resultado = ingerir_lote_fatiado(db_session, _lote(5), fatia=2)
    assert resultado.job is not None
    assert (resultado.job.found, resultado.job.imported, resultado.job.duplicates) == (5, 5, 0)
# 🧪 [FIM: TESTE - INGEST FATIADO - MESMO RESULTADO DE UMA PAGINA]


# 🧪 [INÍCIO: TESTE - INGEST FATIADO - RETOMADA NAO DUPLICA]
def test_fatiado_retomada_nao_duplica(client: TestClient, db_session: Session) -> None:
    """Reprocessar o MESMO `job_id` (retomada do worker) nao duplica e mantem o vinculo do recibo."""
    _account(client, "acc1")

    primeiro = ingerir_lote_fatiado(db_session, _lote(5), fatia=2)
    assert primeiro.job is not None
    job_id = primeiro.job.id

    segundo = ingerir_lote_fatiado(db_session, _lote(5), job_id=job_id, fatia=2)

    assert segundo.job is not None
    assert segundo.job.id == job_id
    # Nada novo entrou (tudo ja existia) e o vinculo continua COMPLETO (nao perdeu os das fatias 1..n).
    assert segundo.job.imported == 5
    assert len(segundo.job.transactionIds or []) == 5
    assert len(db_session.execute(select(Transaction)).scalars().all()) == 5
# 🧪 [FIM: TESTE - INGEST FATIADO - RETOMADA NAO DUPLICA]
# 🧪 [FIM: TESTE - INGEST FATIADO]

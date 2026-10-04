# 🧪 [INÍCIO: TESTE - IMPORT STAGE]
"""speed/T2 — ETAPA e PROGRESSO do lote no `GET /imports/{jobId}/status`.

- o recibo publica a etapa (`writing` -> `matching` -> `done`) e o progresso (`total`/`processed`);
- enquanto o recibo ainda NAO existe (so a linha da fila), a etapa e' `queued`.
"""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from backend.app.domain.ingest import ingerir_lote_fatiado
from backend.app.models import ImportQueue
from backend.tests.conftest import semear_saldo


# 🧪 [INÍCIO: TESTE - IMPORT STAGE - ACCOUNT]
def _account(client: TestClient, account_id: str, workspace_id: str) -> None:
    resposta = client.post(
        "/api/accounts",
        json={"id": account_id, "workspaceId": workspace_id, "name": account_id},
    )
    assert resposta.status_code == 201, resposta.text
    semear_saldo(account_id, 1000.0)
# 🧪 [FIM: TESTE - IMPORT STAGE - ACCOUNT]


# 🧪 [INÍCIO: TESTE - IMPORT STAGE - LOTE]
def _lote(workspace_id: str, account_id: str, quantidade: int) -> dict:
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
# 🧪 [FIM: TESTE - IMPORT STAGE - LOTE]


# 🧪 [INÍCIO: TESTE - IMPORT STAGE - CONCLUIDO PUBLICA ETAPA E PROGRESSO]
def test_status_publica_etapa_e_progresso(client: TestClient, db_session: Session) -> None:
    _account(client, "acc1", "w1")
    resultado = ingerir_lote_fatiado(db_session, _lote("w1", "acc1", 5), fatia=2)
    assert resultado.job is not None

    resposta = client.get(f"/api/imports/{resultado.job.id}/status")

    assert resposta.status_code == 200, resposta.text
    corpo = resposta.json()
    assert corpo["stage"] == "done"
    assert corpo["status"] == "completed"
    assert corpo["total"] == 5
    assert corpo["processed"] == 5
# 🧪 [FIM: TESTE - IMPORT STAGE - CONCLUIDO PUBLICA ETAPA E PROGRESSO]


# 🧪 [INÍCIO: TESTE - IMPORT STAGE - NA FILA E QUEUED]
def test_status_de_lote_na_fila_e_queued(client: TestClient, db_session: Session) -> None:
    """Sem recibo (so a linha da fila), a etapa e' `queued`."""
    agora = datetime.now(timezone.utc).isoformat()
    db_session.add(
        ImportQueue(
            id="q1",
            jobId="job-fila",
            workspaceId="w1",
            status="pending",
            availableAt=agora,
            createdAt=agora,
        )
    )
    db_session.commit()

    resposta = client.get("/api/imports/job-fila/status")

    assert resposta.status_code == 200, resposta.text
    corpo = resposta.json()
    assert corpo["stage"] == "queued"
    assert corpo["status"] == "pending"
    assert corpo["total"] == 0
    assert corpo["processed"] == 0
# 🧪 [FIM: TESTE - IMPORT STAGE - NA FILA E QUEUED]
# 🧪 [FIM: TESTE - IMPORT STAGE]

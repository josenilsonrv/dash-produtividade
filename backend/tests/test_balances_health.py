# 🧪 [INÍCIO: TESTE - BALANCES HEALTH]
"""SAUDE DOS SALDOS (Fase 5): o app DENUNCIA as lacunas em vez de esconder.

`domain/lacunas.py::lacunas_do_workspace` e SOMENTE-LEITURA — acha as seis lacunas e devolve o texto
que a tela mostra. Aqui exercitamos cada uma isoladamente e a ligacao com o `dashboard/summary`.
"""
from __future__ import annotations

from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from backend.app.domain.lacunas import lacunas_do_workspace
from backend.app.domain.provenance import TAG_TRANSFERENCIA_INTERNA
from backend.app.models import Account, ImportJob, Transaction


# 🧪 [INÍCIO: TESTE - BALANCES HEALTH - SEMEAR]
def _conta(db: Session, account_id: str, tipo: str = "checking", balance: float = 0.0) -> Account:
    conta = Account(
        id=account_id,
        workspaceId="w1",
        name=account_id,
        type=tipo,
        balance=balance,
        balanceSource="app",
        currency="BRL",
    )
    db.add(conta)
    db.flush()
    return conta


def _lancamento(db: Session, tid: str, **campos: Any) -> Transaction:
    base: dict[str, Any] = {
        "workspaceId": "w1",
        "type": "expense",
        "description": f"lancamento {tid}",
        "amount": 10,
        "date": "2026-09-10",
        "accountId": "",
        "status": "paid",
        "source": "manual",
        "tags": [],
    }
    base.update(campos)
    lancamento = Transaction(id=tid, **base)
    db.add(lancamento)
    db.flush()
    return lancamento


def _kinds(lacunas: list[dict[str, Any]]) -> set[str]:
    return {str(lacuna["kind"]) for lacuna in lacunas}
# 🧪 [FIM: TESTE - BALANCES HEALTH - SEMEAR]


# 🧪 [INÍCIO: TESTE - BALANCES HEALTH - CADA LACUNA]
def test_workspace_saudavel_nao_tem_lacunas(db_session: Session) -> None:
    """Conta zerada, sem lancamento: nada a denunciar."""
    _conta(db_session, "accOk")
    assert lacunas_do_workspace(db_session, workspace_ids=["w1"]) == []


def test_saldo_negativo_e_denunciado(db_session: Session) -> None:
    """(1) Conta `app` com saldo NEGATIVO — o numero veio do nada."""
    _conta(db_session, "accPote", "investment", -55.0)
    lacunas = lacunas_do_workspace(db_session, workspace_ids=["w1"])
    assert "saldo_negativo" in _kinds(lacunas)
    assert any("accPote" in lacuna["alvos"] for lacuna in lacunas if lacuna["kind"] == "saldo_negativo")


def test_conta_inexistente_e_denunciada(db_session: Session) -> None:
    """(2) Lancamento apontando para conta que NAO existe (aqui, nem `transfer`)."""
    _conta(db_session, "accOk")
    _lancamento(db_session, "t1", accountId="accApagada")
    lacunas = lacunas_do_workspace(db_session, workspace_ids=["w1"])
    assert "conta_inexistente" in _kinds(lacunas)
    assert any("t1" in lacuna["alvos"] for lacuna in lacunas if lacuna["kind"] == "conta_inexistente")


def test_pote_fora_de_transferencia_e_denunciado(db_session: Session) -> None:
    """(3) Movimento de pote do MP que ficou como receita/despesa (§60)."""
    _conta(db_session, "accOk")
    _lancamento(
        db_session,
        "t1",
        accountId="accOk",
        source="mercadopago",
        type="income",
        externalId="mp-1",
        tags=["importado", TAG_TRANSFERENCIA_INTERNA],
    )
    lacunas = lacunas_do_workspace(db_session, workspace_ids=["w1"])
    assert "pote_sem_transferencia" in _kinds(lacunas)


def test_lote_duplicado_e_denunciado(db_session: Session) -> None:
    """(4) O MESMO arquivo importado mais de uma vez."""
    _conta(db_session, "accOk")
    for indice in (1, 2):
        db_session.add(
            ImportJob(
                id=f"job{indice}",
                workspaceId="w1",
                file="Extrato julho.pdf",
                format="PDF",
                date="2026-10-04",
            )
        )
    db_session.flush()
    lacunas = lacunas_do_workspace(db_session, workspace_ids=["w1"])
    assert "lote_duplicado" in _kinds(lacunas)


def test_saldo_que_nao_fecha_e_denunciado(db_session: Session) -> None:
    """(5) `balance` guardado diverge da soma dos lancamentos."""
    _conta(db_session, "accOk", balance=100.0)
    lacunas = lacunas_do_workspace(db_session, workspace_ids=["w1"])
    assert "saldo_nao_fecha" in _kinds(lacunas)


def test_sem_external_id_e_denunciado(db_session: Session) -> None:
    """(6) Importado sem `externalId` — a reimportacao nao e' barrada."""
    _conta(db_session, "accOk")
    _lancamento(db_session, "t1", accountId="accOk", source="pdf", externalId="")
    lacunas = lacunas_do_workspace(db_session, workspace_ids=["w1"])
    assert "sem_external_id" in _kinds(lacunas)
# 🧪 [FIM: TESTE - BALANCES HEALTH - CADA LACUNA]


# 🧪 [INÍCIO: TESTE - BALANCES HEALTH - NO DASHBOARD]
def test_dashboard_summary_traz_as_lacunas(client: TestClient, db_session: Session) -> None:
    """O `GET /api/dashboard/summary` publica `lacunas` para o Dashboard denunciar."""
    client.post("/api/workspaces", json={"id": "w1", "name": "Pessoal", "type": "personal"})
    _conta(db_session, "accPote", "investment", -55.0)

    resumo = client.get("/api/dashboard/summary?workspaceId=w1").json()

    assert "saldo_negativo" in _kinds(resumo["lacunas"])
# 🧪 [FIM: TESTE - BALANCES HEALTH - NO DASHBOARD]
# 🧪 [FIM: TESTE - BALANCES HEALTH]
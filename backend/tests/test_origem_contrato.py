# 🧪 [INÍCIO: TESTE - ORIGEM_CONTRATO]
"""CONTRATO POR ORIGEM (§5 do plano `historico-importacoes`).

A consulta do lote no Histórico de Importações DERIVA dos campos que TODA origem grava no
lançamento: `importJobId` (§46), `originalDescription` (§53) e `categorySource` (§45). Se uma
origem (existente ou futura) nascer sem esse rastro, o detalhe do lote fica vazio — e ninguém
descobre até o usuário abrir o Histórico.

Estes testes travam o contrato nas TRÊS origens atuais — arquivo (HTTP), Open Finance e Mercado
Pago — sem migração e sem mudar a produção. O Open Finance e o Mercado Pago entram pelo MESMO
`ingerir_candidatos` que os routers chamam (o adaptador é a única parte específica da origem).
"""
from __future__ import annotations

from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from backend.app.domain.ingest import ingerir_candidatos
from backend.app.models import ImportJob, Transaction


# 🧪 [INÍCIO: TESTE - BASE]
def _base(client: TestClient, workspace: str, account_id: str) -> None:
    """Categoria (para a categorização automática) e conta usadas pelo lote."""
    client.post("/api/categories", json={"id": "cAli", "name": "Alimentação", "type": "expense"})
    client.post(
        "/api/accounts",
        json={"id": account_id, "workspaceId": workspace, "name": "Conta", "balance": 1000},
    )
# 🧪 [FIM: TESTE - BASE]


# 🧪 [INÍCIO: TESTE - VERIFICA RASTRO]
def _verifica_rastro(db: Session, job_id: str, *, source: str) -> None:
    """Os cinco pontos do contrato (§5) para o lote que acabou de ser gravado."""
    job = db.get(ImportJob, job_id)
    assert job is not None
    ids = list(job.transactionIds or [])
    assert ids, "o lote nasceu sem `transactionIds`"

    lancamentos = db.query(Transaction).filter(Transaction.importJobId == job_id).all()
    assert {tx.id for tx in lancamentos} == set(ids)
    for tx in lancamentos:
        assert tx.importJobId == job_id
        # No nascimento o nome original é igual ao título (§53) — nunca vazio.
        assert tx.originalDescription.strip()
        assert tx.originalDescription == tx.description
        assert tx.categorySource, "lançamento nasceu sem `categorySource`"
        assert tx.source == source
# 🧪 [FIM: TESTE - VERIFICA RASTRO]


# 🧪 [INÍCIO: TESTE - CANDIDATO]
def _candidato(tx_id: str, *, account: str, source: str, description: str = "Padaria") -> dict[str, Any]:
    """Candidato como o adaptador de um provedor entrega (campos já identificados)."""
    return {
        "id": tx_id,
        "workspaceId": "wC",
        "type": "expense",
        "description": description,
        "originalDescription": description,
        "amount": 25.0,
        "date": "2026-09-10",
        "accountId": account,
        "toAccountId": None,
        "status": "paid",
        "tags": [],
        "source": source,
        "externalId": f"ext-{tx_id}",
        "categoryId": "",
        "categorySource": "",
        "counterparties": [],
    }
# 🧪 [FIM: TESTE - CANDIDATO]


# 🧪 [INÍCIO: TESTE - TEST ARQUIVO GRAVA O RASTRO DO LOTE]
def test_arquivo_grava_o_rastro_do_lote(client: TestClient, db_session: Session) -> None:
    """`POST /api/imports` (OFX/CSV/Excel/PDF): o lote nasce consultável no Histórico."""
    _base(client, "wC", "accArq")

    resposta = client.post(
        "/api/imports",
        json={
            "workspaceId": "wC",
            "items": [
                {
                    "type": "expense",
                    "description": "Padaria",
                    "amount": 25,
                    "date": "2026-09-10",
                    "accountId": "accArq",
                    "status": "paid",
                    "tags": [],
                }
            ],
            "meta": {"file": "extrato.ofx", "format": "OFX"},
        },
    )

    assert resposta.status_code == 201, resposta.text
    _verifica_rastro(db_session, resposta.json()["id"], source="ofx")
# 🧪 [FIM: TESTE - TEST ARQUIVO GRAVA O RASTRO DO LOTE]


# 🧪 [INÍCIO: TESTE - TEST OPENFINANCE GRAVA O RASTRO DO LOTE]
def test_openfinance_grava_o_rastro_do_lote(client: TestClient, db_session: Session) -> None:
    """Open Finance: o mesmo rastro, para o detalhe do lote valer também na sincronização."""
    _base(client, "wC", "accOF")

    resultado = ingerir_candidatos(
        db_session,
        [_candidato("of1", account="accOF", source="openfinance")],
        workspace_id="wC",
        arquivo="Open Finance — hoje",
        formato="Open Finance",
        source="openfinance",
        deduplicar=False,
        aplicar_saldo=False,
    )

    assert resultado.job is not None
    _verifica_rastro(db_session, resultado.job.id, source="openfinance")
# 🧪 [FIM: TESTE - TEST OPENFINANCE GRAVA O RASTRO DO LOTE]


# 🧪 [INÍCIO: TESTE - TEST MERCADOPAGO GRAVA O RASTRO DO LOTE]
def test_mercadopago_grava_o_rastro_do_lote(client: TestClient, db_session: Session) -> None:
    """Mercado Pago: idem — a tétrade de rastro não pode depender da origem."""
    _base(client, "wC", "accMP")

    resultado = ingerir_candidatos(
        db_session,
        [_candidato("mp1", account="accMP", source="mercadopago")],
        workspace_id="wC",
        arquivo="Mercado Pago — hoje",
        formato="Mercado Pago",
        source="mercadopago",
        deduplicar=False,
        aplicar_saldo=False,
    )

    assert resultado.job is not None
    _verifica_rastro(db_session, resultado.job.id, source="mercadopago")
# 🧪 [FIM: TESTE - TEST MERCADOPAGO GRAVA O RASTRO DO LOTE]
# 🧪 [FIM: TESTE - ORIGEM_CONTRATO]

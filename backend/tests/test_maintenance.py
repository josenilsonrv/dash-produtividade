# 🧪 [INÍCIO: TESTE - MAINTENANCE]
"""§R5: reprocessar lancamentos antigos (pareamento + regras retroativas) com previa.

A previa NAO grava; reprocessar duas vezes nao muda nada na segunda; o que o usuario assumiu
(`userEdited`) e o que ele categorizou a mao (`categorySource == "manual"`) ficam intocados.
"""
from __future__ import annotations

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from backend.app.models import Account, CategoryRule, Transaction


# 🧪 [INÍCIO: TESTE - PREPARAR]
def _preparar(
    db: Session,
    *,
    com_regra: bool = True,
    user_edited: bool = False,
    categoria_manual: bool = False,
) -> None:
    db.add(
        Account(
            id="acc1", workspaceId="w1", name="Banco", institution="X", type="checking",
            balance=1000, color="#000000", icon="wallet", currency="BRL",
        )
    )
    db.add(
        Account(
            id="acc2", workspaceId="w1", name="Outra", institution="Y", type="checking",
            balance=500, color="#000000", icon="wallet", currency="BRL",
        )
    )
    # Duas pernas soltas da MESMA transferencia (saida em acc1, entrada em acc2).
    db.add(
        Transaction(
            id="tExp", workspaceId="w1", type="expense", description="Pix enviado",
            originalDescription="Pix enviado", amount=100, date="2025-01-05", categoryId="cat1",
            accountId="acc1", status="paid", tags=[], isFixed=False, source="openfinance",
        )
    )
    db.add(
        Transaction(
            id="tInc", workspaceId="w1", type="income", description="Pix recebido",
            originalDescription="Pix recebido", amount=100, date="2025-01-05", categoryId="cat2",
            accountId="acc2", status="paid", tags=[], isFixed=False, source="openfinance",
        )
    )
    # Lancamento que casa com a regra "Uber do Brasil".
    db.add(
        Transaction(
            id="tRep", workspaceId="w1", type="expense", description="UBER *TRIP",
            originalDescription="UBER *TRIP", amount=25, date="2025-01-06", categoryId="cat1",
            accountId="acc1", status="paid", tags=[], isFixed=False, source="mercadopago",
            counterparties=[{"kind": "merchant", "name": "Uber do Brasil"}],
            categorySource="manual" if categoria_manual else "keyword",
            userEdited=user_edited,
        )
    )
    if com_regra:
        db.add(
            CategoryRule(
                id="rule1", userId=None, kind="merchant", pattern="Uber do Brasil",
                matchKey="uber do brasil", aliases=[], counterpartyId=None, categoryId="catX",
                type="both", source="", active=True, createdAt="", updatedAt="",
            )
        )
    db.flush()
# 🧪 [FIM: TESTE - PREPARAR]


# 🧪 [INÍCIO: TESTE - REPROCESSAR]
def _reprocessar(client: TestClient, *, preview: bool) -> dict:
    resposta = client.post(
        "/api/maintenance/reprocess", json={"workspaceId": "w1", "preview": preview}
    )
    assert resposta.status_code == 200, resposta.text
    return resposta.json()
# 🧪 [FIM: TESTE - REPROCESSAR]


# 🧪 [INÍCIO: TESTE - TEST PREVIA NAO GRAVA]
def test_previa_nao_grava(client: TestClient, db_session: Session) -> None:
    _preparar(db_session)

    corpo = _reprocessar(client, preview=True)

    assert corpo["preview"] is True
    assert corpo["pareados"] == 1
    assert corpo["recategorizados"] == 1

    db_session.expire_all()
    assert db_session.get(Transaction, "tExp").type == "expense"
    assert db_session.get(Transaction, "tInc") is not None
    assert db_session.get(Transaction, "tRep").categoryId == "cat1"
# 🧪 [FIM: TESTE - TEST PREVIA NAO GRAVA]


# 🧪 [INÍCIO: TESTE - TEST REPROCESSAR GRAVA E NAO MUDA NA SEGUNDA]
def test_reprocessar_grava_e_nao_muda_na_segunda_vez(client: TestClient, db_session: Session) -> None:
    _preparar(db_session)

    primeira = _reprocessar(client, preview=False)
    assert primeira["pareados"] == 1
    assert primeira["recategorizados"] == 1

    db_session.expire_all()
    assert db_session.get(Transaction, "tExp").type == "transfer"
    assert db_session.get(Transaction, "tInc") is None  # perna absorvida
    assert db_session.get(Transaction, "tRep").categoryId == "catX"

    segunda = _reprocessar(client, preview=False)
    assert segunda["pareados"] == 0
    assert segunda["recategorizados"] == 0
# 🧪 [FIM: TESTE - TEST REPROCESSAR GRAVA E NAO MUDA NA SEGUNDA]


# 🧪 [INÍCIO: TESTE - TEST USER EDITED E PRESERVADO]
def test_user_edited_e_preservado(client: TestClient, db_session: Session) -> None:
    """O que o usuario assumiu vence qualquer reprocesso (§50)."""
    _preparar(db_session, user_edited=True)

    corpo = _reprocessar(client, preview=False)

    assert corpo["recategorizados"] == 0
    db_session.expire_all()
    assert db_session.get(Transaction, "tRep").categoryId == "cat1"
# 🧪 [FIM: TESTE - TEST USER EDITED E PRESERVADO]


# 🧪 [INÍCIO: TESTE - TEST CATEGORIA MANUAL E PRESERVADA]
def test_categoria_manual_e_preservada(client: TestClient, db_session: Session) -> None:
    """Uma categoria escolhida a mao nao volta atras por causa de uma regra."""
    _preparar(db_session, categoria_manual=True)

    corpo = _reprocessar(client, preview=False)

    assert corpo["recategorizados"] == 0
    db_session.expire_all()
    assert db_session.get(Transaction, "tRep").categoryId == "cat1"
    assert db_session.get(Transaction, "tRep").categorySource == "manual"
# 🧪 [FIM: TESTE - TEST CATEGORIA MANUAL E PRESERVADA]


# 🧪 [INÍCIO: TESTE - TEST WORKSPACE OBRIGATORIO]
def test_workspace_obrigatorio(client: TestClient) -> None:
    resposta = client.post("/api/maintenance/reprocess", json={"preview": True})
    assert resposta.status_code == 422
# 🧪 [FIM: TESTE - TEST WORKSPACE OBRIGATORIO]
# 🧪 [FIM: TESTE - MAINTENANCE]

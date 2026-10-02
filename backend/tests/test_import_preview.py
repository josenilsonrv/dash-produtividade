# 🧪 [INÍCIO: TESTE - IMPORT PREVIEW]
"""PrevIA de duplicatas do lote (§2.6): o SERVIDOR conta; o navegador não varre a coleção."""
from __future__ import annotations

from fastapi.testclient import TestClient


def _create_account(client: TestClient) -> None:
    resposta = client.post(
        "/api/accounts",
        json={
            "id": "acc1",
            "workspaceId": "w1",
            "name": "Conta",
            "institution": "Banco",
            "type": "checking",
            "color": "#000000",
            "icon": "wallet",
            "currency": "BRL",
        },
    )
    assert resposta.status_code == 201, resposta.text


# 🧪 [INÍCIO: TESTE - DUPLICATES PREVIEW]
def test_duplicates_preview_conta_o_que_ja_existe(client: TestClient) -> None:
    """Conta as linhas do lote que JÁ existem no histórico autorizado (mesmo motor da gravação)."""
    _create_account(client)
    criada = client.post(
        "/api/transactions",
        json={
            "type": "expense",
            "description": "Mercado",
            "amount": 50,
            "date": "2026-10-02",
            "workspaceId": "w1",
            "accountId": "acc1",
            "status": "paid",
            "tags": [],
        },
    )
    assert criada.status_code == 201, criada.text

    candidatos = [
        {"date": "2026-10-02", "amount": 50, "description": "Mercado", "accountId": "acc1", "workspaceId": "w1"},
        {"date": "2026-11-02", "amount": 99, "description": "Nova compra", "accountId": "acc1", "workspaceId": "w1"},
    ]
    resposta = client.post(
        "/api/imports/duplicates-preview",
        json={"workspaceId": "w1", "candidates": candidatos},
    )
    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["duplicates"] == 1
# 🧪 [FIM: TESTE - DUPLICATES PREVIEW]
# 🧪 [FIM: TESTE - IMPORT PREVIEW]

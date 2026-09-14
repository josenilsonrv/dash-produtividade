"""Testes de integracao da API (SQLite em memoria, autenticacao desligada)."""
from __future__ import annotations

from fastapi.testclient import TestClient


def _create_account(client: TestClient, account_id: str = "acc1", balance: float = 1000, workspace: str = "w1") -> None:
    response = client.post(
        "/api/accounts",
        json={
            "id": account_id,
            "workspaceId": workspace,
            "name": "Conta Corrente",
            "institution": "Nubank",
            "type": "checking",
            "balance": balance,
            "color": "#8b5cf6",
            "icon": "wallet",
            "currency": "BRL",
        },
    )
    assert response.status_code == 201, response.text


def test_health_indica_banco_nao_configurado_no_ambiente_de_teste(client: TestClient) -> None:
    body = client.get("/api/health").json()
    assert body["status"] == "degradado"
    assert body["database"] == "nao configurado"
    assert body["resources"] == 27


def test_crud_generico_de_contas(client: TestClient) -> None:
    _create_account(client)

    listed = client.get("/api/accounts").json()
    assert [item["id"] for item in listed] == ["acc1"]
    assert listed[0]["balance"] == 1000

    updated = client.put("/api/accounts/acc1", json={"name": "Conta Poupanca", "balance": 2500})
    assert updated.status_code == 200
    assert updated.json()["name"] == "Conta Poupanca"
    assert client.get("/api/accounts/acc1").json()["balance"] == 2500

    assert client.delete("/api/accounts/acc1").json() == {"ok": True}
    assert client.get("/api/accounts/acc1").status_code == 404


def test_criar_conta_com_id_duplicado_devolve_409(client: TestClient) -> None:
    _create_account(client)
    duplicate = client.post("/api/accounts", json={"id": "acc1", "name": "Outra", "balance": 0})
    assert duplicate.status_code == 409


def test_transacao_paga_ajusta_o_saldo_e_reverte_ao_excluir(client: TestClient) -> None:
    _create_account(client, balance=1000)

    created = client.post(
        "/api/transactions",
        json={
            "id": "t1",
            "workspaceId": "w1",
            "type": "income",
            "description": "Salário",
            "amount": 500,
            "date": "2025-01-05",
            "categoryId": "cat8",
            "accountId": "acc1",
            "status": "paid",
            "tags": ["fixo"],
        },
    )
    assert created.status_code == 201, created.text
    assert client.get("/api/accounts/acc1").json()["balance"] == 1500

    # Editar reverte o efeito antigo e aplica o novo (1000 + 300).
    updated = client.put(
        "/api/transactions/t1",
        json={"amount": 300, "type": "income", "status": "paid", "accountId": "acc1"},
    )
    assert updated.status_code == 200
    assert client.get("/api/accounts/acc1").json()["balance"] == 1300

    assert client.delete("/api/transactions/t1").json() == {"ok": True}
    assert client.get("/api/accounts/acc1").json()["balance"] == 1000
    assert client.get("/api/transactions").json() == []


def test_transferencia_paga_mexe_nas_duas_contas(client: TestClient) -> None:
    _create_account(client, "acc1", 1000)
    _create_account(client, "acc2", 0)

    response = client.post(
        "/api/transactions",
        json={
            "type": "transfer",
            "description": "Para investimentos",
            "amount": 400,
            "date": "2025-01-20",
            "accountId": "acc1",
            "toAccountId": "acc2",
            "status": "paid",
            "tags": [],
        },
    )
    assert response.status_code == 201, response.text
    assert client.get("/api/accounts/acc1").json()["balance"] == 600
    assert client.get("/api/accounts/acc2").json()["balance"] == 400


def test_transacao_pendente_nao_ajusta_saldo(client: TestClient) -> None:
    _create_account(client, balance=1000)
    client.post(
        "/api/transactions",
        json={
            "type": "expense",
            "description": "Roupa",
            "amount": 200,
            "date": "2025-01-23",
            "accountId": "acc1",
            "status": "pending",
            "tags": [],
        },
    )
    assert client.get("/api/accounts/acc1").json()["balance"] == 1000


def test_filtros_e_busca_de_transacoes(client: TestClient) -> None:
    _create_account(client)
    for index, (kind, description, amount) in enumerate(
        [("income", "Salário", 100), ("expense", "Mercado", 50), ("expense", "Farmácia", 30)]
    ):
        client.post(
            "/api/transactions",
            json={
                "type": kind,
                "description": description,
                "amount": amount,
                "date": f"2025-01-{index + 5:02d}",
                "accountId": "acc1",
                "status": "paid",
                "tags": [],
            },
        )

    assert len(client.get("/api/transactions?type=expense").json()) == 2
    assert len(client.get("/api/transactions?search=mercado").json()) == 1
    assert len(client.get("/api/transactions?from=2025-01-06").json()) == 2
    assert len(client.get("/api/transactions?to=2025-01-06").json()) == 2


def test_conciliacao_de_transacao(client: TestClient) -> None:
    _create_account(client)
    client.post(
        "/api/transactions",
        json={
            "id": "t1",
            "type": "expense",
            "description": "Importado",
            "amount": 10,
            "date": "2025-01-10",
            "accountId": "acc1",
            "status": "paid",
            "tags": [],
            "reconciled": False,
        },
    )
    response = client.patch("/api/transactions/t1/reconciliation", json={"reconciled": True})
    assert response.status_code == 200
    assert response.json()["reconciled"] is True

    assert client.post("/api/transactions/reconcile/pending").json()["reconciled"] == 0

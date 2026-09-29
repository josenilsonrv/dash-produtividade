# 🧪 [INÍCIO: TESTE - API_TRANSACTIONS]
"""Testes de integracao da API (SQLite em memoria, autenticacao desligada)."""
from __future__ import annotations

from fastapi.testclient import TestClient

from backend.tests.conftest import semear_saldo


# 🧪 [INÍCIO: TESTE - CREATE ACCOUNT]
def _create_account(client: TestClient, account_id: str = "acc1", balance: float = 1000, workspace: str = "w1") -> None:
    """Cria a conta SEM saldo (o CRUD ignora `balance`) e semeia o valor no SERVIDOR (§F1)."""
    response = client.post(
        "/api/accounts",
        json={
            "id": account_id,
            "workspaceId": workspace,
            "name": "Conta Corrente",
            "institution": "Nubank",
            "type": "checking",
            "color": "#8b5cf6",
            "icon": "wallet",
            "currency": "BRL",
        },
    )
    assert response.status_code == 201, response.text
    semear_saldo(account_id, balance)
# 🧪 [FIM: TESTE - CREATE ACCOUNT]


# 🧪 [INÍCIO: TESTE - SALDO DE CONTA DO BANCO NAO E AJUSTADO ]
def test_saldo_de_conta_do_banco_nao_e_ajustado_por_lancamento(client: TestClient) -> None:
    """§48: quem manda no saldo de uma conta do Open Finance e o banco.

    O lancamento entra (aparece no extrato e nos totais), mas NAO soma/subtrai do saldo —
    senao o app ajustaria um valor que ele nao calcula e a conta divergiria ate a proxima
    sincronizacao.
    """
    _create_account(client, "accBanco", 1000)
    # O Open Finance marca a conta assim ao sincronizar.
    marcada = client.put("/api/accounts/accBanco", json={"balanceSource": "institution"})
    assert marcada.status_code == 200, marcada.text
    _create_account(client, "accApp", 1000)

    for acc in ("accBanco", "accApp"):
        resposta = client.post(
            "/api/transactions",
            json={
                "id": f"t-{acc}",
                "workspaceId": "w1",
                "type": "expense",
                "description": "Compra",
                "amount": 100,
                "date": "2026-07-01",
                "categoryId": "cat1",
                "accountId": acc,
                "status": "paid",
                "tags": [],
                "isFixed": False,
            },
        )
        assert resposta.status_code == 201, resposta.text

    saldos = {item["id"]: item["balance"] for item in client.get("/api/accounts").json()}
    assert saldos["accBanco"] == 1000.0  # o banco manda
    assert saldos["accApp"] == 900.0  # o app soma
# 🧪 [FIM: TESTE - SALDO DE CONTA DO BANCO NAO E AJUSTADO ]


# 🧪 [INÍCIO: TESTE - HEALTH INDICA BANCO NAO CONFIGURADO NO ]
def test_health_indica_banco_nao_configurado_no_ambiente_de_teste(client: TestClient) -> None:
    body = client.get("/api/health").json()
    assert body["status"] == "degradado"
    assert body["database"] == "nao configurado"
    assert body["resources"] == 30
# 🧪 [FIM: TESTE - HEALTH INDICA BANCO NAO CONFIGURADO NO ]


# 🧪 [INÍCIO: TESTE - CRUD GENERICO DE CONTAS]
def test_crud_generico_de_contas(client: TestClient) -> None:
    """O CRUD edita a CONTA; o SALDO e do servidor (§F1) e o cliente nao o escreve.

    Antes este teste provava o contrario (mandar `balance: 2500` no PUT mudava o saldo): era
    justamente o furo de dois escritores — um cliente desatualizado sobrescrevia o saldo do
    servidor. Agora o campo enviado pelo cliente e DESCARTADO, e o resto do payload e aplicado.
    """
    _create_account(client)

    listed = client.get("/api/accounts").json()
    assert [item["id"] for item in listed] == ["acc1"]
    assert listed[0]["balance"] == 1000

    updated = client.put("/api/accounts/acc1", json={"name": "Conta Poupanca", "balance": 2500})
    assert updated.status_code == 200
    assert updated.json()["name"] == "Conta Poupanca"
    # `balance` ignorado: continua o que o SERVIDOR tem (o valor semeado por `semear_saldo`).
    assert updated.json()["balance"] == 1000
    assert client.get("/api/accounts/acc1").json()["balance"] == 1000

    assert client.delete("/api/accounts/acc1").json() == {"ok": True}
    assert client.get("/api/accounts/acc1").status_code == 404
# 🧪 [FIM: TESTE - CRUD GENERICO DE CONTAS]


# 🧪 [INÍCIO: TESTE - BALANCE DO CLIENTE E DESCARTADO]
def test_criar_conta_ignora_balance_do_cliente(client: TestClient) -> None:
    """O saldo nasce ZERO: quem o mantem e o SERVIDOR (§F1).

    Antes, criar a conta com `balance: 999` gravava 999 — o cliente escrevia o saldo mais
    importante do app. O "saldo inicial" do produto e um LANCAMENTO de receita
    (`src/lib/openingBalance.ts`), nao um campo da conta.
    """
    created = client.post(
        "/api/accounts",
        json={"id": "acc1", "workspaceId": "w1", "name": "Conta", "balance": 999},
    )
    assert created.status_code == 201, created.text
    assert created.json()["balance"] == 0
    assert client.get("/api/accounts/acc1").json()["balance"] == 0


def test_replace_de_contas_ignora_balance(client: TestClient) -> None:
    """O `PUT /api/accounts` (substitui a colecao inteira) tambem descarta `balance`."""
    replaced = client.put("/api/accounts", json=[{"id": "acc1", "name": "Conta", "balance": 10}])
    assert replaced.status_code == 200
    assert replaced.json() == {"replaced": 1}
    assert client.get("/api/accounts/acc1").json()["balance"] == 0
# 🧪 [FIM: TESTE - BALANCE DO CLIENTE E DESCARTADO]


# 🧪 [INÍCIO: TESTE - CRIAR CONTA COM ID DUPLICADO DEVOLVE 40]
def test_criar_conta_com_id_duplicado_devolve_409(client: TestClient) -> None:
    _create_account(client)
    duplicate = client.post("/api/accounts", json={"id": "acc1", "name": "Outra", "balance": 0})
    assert duplicate.status_code == 409
# 🧪 [FIM: TESTE - CRIAR CONTA COM ID DUPLICADO DEVOLVE 40]


# 🧪 [INÍCIO: TESTE - TRANSACAO PAGA AJUSTA O SALDO E REVERTE]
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
# 🧪 [FIM: TESTE - TRANSACAO PAGA AJUSTA O SALDO E REVERTE]


# 🧪 [INÍCIO: TESTE - TRANSFERENCIA PAGA MEXE NAS DUAS CONTAS]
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
# 🧪 [FIM: TESTE - TRANSFERENCIA PAGA MEXE NAS DUAS CONTAS]


# 🧪 [INÍCIO: TESTE - TRANSFERENCIA PARA A MESMA CONTA E NEUTRA]
def test_transferencia_para_a_mesma_conta_e_neutra(client: TestClient) -> None:
    """Origem = destino (guardar e resgatar na conta corrente): aceita e SEM efeito no saldo.

    E o caso em que o dinheiro apenas fica guardado na conta e depois e resgatado para ela: o
    debito e o credito caem na MESMA conta, entao o saldo nao muda. O servidor nunca teve a trava
    "destino diferente da origem" (ela existia so na tela); aqui fica provado o efeito neutro.
    """
    _create_account(client, "acc1", 1000)

    response = client.post(
        "/api/transactions",
        json={
            "type": "transfer",
            "description": "Resgate para a conta corrente",
            "amount": 400,
            "date": "2025-01-20",
            "accountId": "acc1",
            "toAccountId": "acc1",
            "status": "paid",
            "tags": [],
        },
    )

    assert response.status_code == 201, response.text
    assert response.json()["toAccountId"] == "acc1"
    assert client.get("/api/accounts/acc1").json()["balance"] == 1000
# 🧪 [FIM: TESTE - TRANSFERENCIA PARA A MESMA CONTA E NEUTRA]


# 🧪 [INÍCIO: TESTE - TRANSACAO PENDENTE NAO AJUSTA SALDO]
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
# 🧪 [FIM: TESTE - TRANSACAO PENDENTE NAO AJUSTA SALDO]


# 🧪 [INÍCIO: TESTE - FILTROS E BUSCA DE TRANSACOES]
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
# 🧪 [FIM: TESTE - FILTROS E BUSCA DE TRANSACOES]


# 🧪 [INÍCIO: TESTE - CONCILIACAO DE TRANSACAO]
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
# 🧪 [FIM: TESTE - CONCILIACAO DE TRANSACAO]
# 🧪 [FIM: TESTE - API_TRANSACTIONS]

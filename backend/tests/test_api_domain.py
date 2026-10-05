# 🧪 [INÍCIO: TESTE - API_DOMAIN]
"""Testes de integracao dos fluxos de dominio (importacao, faturas, metas, estoque...)."""
from __future__ import annotations

from fastapi.testclient import TestClient

from backend.tests.conftest import semear_ponto_de_partida, semear_saldo


# 🧪 [INÍCIO: TESTE - ACCOUNT]
def _account(client: TestClient, account_id: str, balance: float, workspace: str = "w1") -> None:
    """Cria a conta SEM saldo (o CRUD ignora `balance`) e semeia o valor no SERVIDOR (§F1)."""
    response = client.post(
        "/api/accounts",
        json={"id": account_id, "workspaceId": workspace, "name": account_id},
    )
    assert response.status_code == 201, response.text
    semear_saldo(account_id, balance)
# 🧪 [FIM: TESTE - ACCOUNT]


# 🧪 [INÍCIO: TESTE - CARD]
def _card(client: TestClient, card_id: str = "card1", closing_day: int = 22, due_day: int = 5) -> None:
    response = client.post(
        "/api/cards",
        json={
            "id": card_id,
            "workspaceId": "w1",
            "name": "Nubank",
            "bank": "Nubank",
            "brand": "Mastercard",
            "limit": 15000,
            "closingDay": closing_day,
            "dueDay": due_day,
            "last4": "1234",
            "accountId": "acc1",
        },
    )
    assert response.status_code == 201, response.text
# 🧪 [FIM: TESTE - CARD]


# 🧪 [INÍCIO: TESTE - IMPORT]
def _import(client: TestClient, items: list[dict], file_name: str = "extrato.ofx") -> dict:
    response = client.post(
        "/api/imports",
        json={"workspaceId": "w1", "items": items, "meta": {"file": file_name, "format": "OFX"}},
    )
    assert response.status_code == 201, response.text
    return response.json()


# ============ IMPORTACAO / DEDUPLICACAO ============
# 🧪 [FIM: TESTE - IMPORT]


# 🧪 [INÍCIO: TESTE - IMPORTACAO DEDUPLICA O MESMO ARQUIVO]
def test_importacao_deduplica_o_mesmo_arquivo(client: TestClient) -> None:
    items = [
        {"type": "expense", "description": "Supermercado", "amount": 100, "date": "2025-01-10", "accountId": "acc1", "status": "paid", "tags": []},
        {"type": "expense", "description": "Farmácia", "amount": 30, "date": "2025-01-11", "accountId": "acc1", "status": "paid", "tags": []},
    ]

    job = _import(client, items)
    assert job["imported"] == 2
    assert job["duplicates"] == 0
    assert len(job["transactionIds"]) == 2

    # Reimportar o MESMO arquivo: tudo cai como duplicado.
    again = _import(client, items, "extrato-copia.ofx")
    assert again["imported"] == 0
    assert again["duplicates"] == 2
    assert again["levels"]["hash"] == 2

    assert len(client.get("/api/transactions?workspaceId=w1").json()) == 2
# 🧪 [FIM: TESTE - IMPORTACAO DEDUPLICA O MESMO ARQUIVO]


# 🧪 [INÍCIO: TESTE - IMPORTACAO POR FITID E POSSIVEIS CORRES]
def test_importacao_por_fitid_e_possiveis_correspondencias(client: TestClient) -> None:
    original = {"type": "expense", "description": "Supermercado Pão de Açúcar", "amount": 10, "date": "2025-01-10", "accountId": "acc1", "status": "paid", "tags": [], "fitid": "FIT-1"}
    _import(client, [original])

    # Mesmo FITID -> duplicata exata por FITID.
    mesmo_fitid = _import(client, [original], "b.ofx")
    assert mesmo_fitid["levels"]["fitid"] == 1

    # Descrição parecida (Jaccard 0.75), mesmo valor e data próxima -> "possível".
    similar = _import(
        client,
        [{"type": "expense", "description": "Supermercado Pão de Açúcar Centro", "amount": 10, "date": "2025-01-11", "accountId": "acc1", "status": "paid", "tags": []}],
        "c.ofx",
    )
    assert similar["possible"] == 1
    assert similar["imported"] == 0
    assert len(similar["possibleItems"]) == 1

    confirmed = client.post(f"/api/imports/{similar['id']}/confirm/0")
    assert confirmed.status_code == 200
    assert confirmed.json()["job"]["possible"] == 0
    assert len(client.get("/api/transactions?workspaceId=w1").json()) == 2
# 🧪 [FIM: TESTE - IMPORTACAO POR FITID E POSSIVEIS CORRES]


# 🧪 [INÍCIO: TESTE - DESCARTAR POSSIVEL CORRESPONDENCIA]
def test_descartar_possivel_correspondencia(client: TestClient) -> None:
    _import(client, [{"type": "expense", "description": "Supermercado Pão de Açúcar", "amount": 10, "date": "2025-01-10", "accountId": "acc1", "status": "paid", "tags": []}])
    similar = _import(
        client,
        [{"type": "expense", "description": "Supermercado Pão de Açúcar Centro", "amount": 10, "date": "2025-01-11", "accountId": "acc1", "status": "paid", "tags": []}],
        "d.ofx",
    )
    assert similar["possible"] == 1

    dismissed = client.post(f"/api/imports/{similar['id']}/dismiss/0")
    assert dismissed.status_code == 200
    assert dismissed.json()["possible"] == 0
    assert dismissed.json()["duplicates"] == 1
    assert len(client.get("/api/transactions?workspaceId=w1").json()) == 1
# 🧪 [FIM: TESTE - DESCARTAR POSSIVEL CORRESPONDENCIA]


# 🧪 [INÍCIO: TESTE - DESFAZER IMPORTACAO REVERTE SALDOS]
def test_desfazer_importacao_reverte_saldos(client: TestClient) -> None:
    _account(client, "acc1", 0)
    # O dinheiro que JA existia na conta entra como LANCAMENTO de "Saldo inicial" (§F1/§Saldo): o
    # Desfazer RE-BASEIA a conta `app` pela SOMA dos lancamentos — sem o ponto de partida nao
    # haveria valor a preservar depois de o lote sair.
    semear_ponto_de_partida("acc1", 1000)
    job = _import(client, [{"type": "expense", "description": "Mercado", "amount": 200, "date": "2025-01-10", "accountId": "acc1", "status": "paid", "tags": []}])
    assert client.get("/api/accounts/acc1").json()["balance"] == 800

    undone = client.post(f"/api/imports/{job['id']}/undo")
    assert undone.json()["removed"] == 1
    assert client.get("/api/accounts/acc1").json()["balance"] == 1000
    assert client.get(f"/api/importJobs/{job['id']}").status_code == 404


# ============ FATURAS ============
# 🧪 [FIM: TESTE - DESFAZER IMPORTACAO REVERTE SALDOS]


# 🧪 [INÍCIO: TESTE - PAGAR FATURA QUITA COMPRAS E DEBITA A C]
def test_pagar_fatura_quita_compras_e_debita_a_conta(client: TestClient) -> None:
    _account(client, "acc1", 1000)
    _card(client)

    for index, amount in enumerate([100, 50]):
        client.post(
            "/api/transactions",
            json={
                "type": "expense",
                "description": f"Compra {index}",
                "amount": amount,
                "date": "2025-01-10",
                "workspaceId": "w1",
                "cardId": "card1",
                "accountId": "acc1",
                "status": "pending",
                "tags": [],
            },
        )

    response = client.post(
        "/api/statements/pay",
        json={"cardId": "card1", "referenceMonth": "2025-01", "accountId": "acc1", "workspaceId": "w1"},
    )
    assert response.status_code == 201, response.text
    assert response.json()["purchasesPaid"] == 2

    # §D1=A: o pagamento NAO altera o `status` da compra (que e a situacao no provedor).
    purchases = client.get("/api/transactions?cardId=card1").json()
    assert {item["status"] for item in purchases} == {"pending"}
    # 10/01 com fechamento no dia 22 cai na fatura de 2025-01 -> debita 150.
    assert client.get("/api/accounts/acc1").json()["balance"] == 850

    # §D2: o dinheiro da fatura ganha LANCAMENTO proprio, VINCULADO ao pagamento — e por isso
    # aparece em Transacoes. `transfer` = NEUTRO (nao e despesa nova: as compras ja eram).
    pagamento = response.json()["payment"]
    todos = client.get("/api/transactions?workspaceId=w1").json()
    vinculado = next(
        item for item in todos if item.get("cardStatementPaymentId") == pagamento["id"]
    )
    assert vinculado["type"] == "transfer"
    assert vinculado["accountId"] == "acc1"
    assert vinculado["amount"] == 150
    assert vinculado["status"] == "paid"
    assert vinculado["categorySource"] == "system"
    # O lancamento NAO tem `cardId`: ele nao e uma compra no cartao (aquele nao move a conta).
    assert not vinculado.get("cardId")
    # O filtro por cartao continua vendo SO as compras do ciclo.
    assert len(purchases) == 2

    statement = client.get("/api/statements/card1?referenceMonth=2025-01").json()
    assert statement["total"] == 150
    # A quitacao vem do CardStatementPayment do ciclo, nao do status das compras.
    assert statement["paidAmount"] == 150
    assert statement["openAmount"] == 0
    assert statement["status"] == "paga"
    assert statement["referenceMonth"] == "2025-01"

    # O ciclo atual (sem o parametro) nao tem essas compras.
    assert client.get("/api/statements/card1").json()["total"] == 0


# 🧪 [INÍCIO: TESTE - DESFAZER PAGAMENTO DE FATURA]
def test_desfazer_pagamento_de_fatura_reverte_conta_e_ciclo(client: TestClient) -> None:
    """Desfazer o pagamento estorna a conta, reabre o ciclo e remove o lancamento vinculado.

    Antes nao havia caminho de desfazer: o CRUD generico bloqueia escrita em
    `cardStatementPayments` e o dominio nao tinha a rota.
    """
    _account(client, "acc1", 1000)
    _card(client)
    client.post(
        "/api/transactions",
        json={
            "type": "expense",
            "description": "Compra",
            "amount": 100,
            "date": "2025-01-10",
            "workspaceId": "w1",
            "cardId": "card1",
            "accountId": "acc1",
            "status": "pending",
            "tags": [],
        },
    )

    pago = client.post(
        "/api/statements/pay",
        json={"cardId": "card1", "referenceMonth": "2025-01", "accountId": "acc1", "workspaceId": "w1"},
    )
    assert pago.status_code == 201, pago.text
    payment_id = pago.json()["payment"]["id"]
    assert client.get("/api/accounts/acc1").json()["balance"] == 900

    desfeito = client.delete(f"/api/statements/payments/{payment_id}")

    assert desfeito.status_code == 200, desfeito.text
    # A conta volta ao que era e o ciclo reabre (o valor reaparece em aberto).
    assert client.get("/api/accounts/acc1").json()["balance"] == 1000
    statement = client.get("/api/statements/card1?referenceMonth=2025-01").json()
    assert statement["paidAmount"] == 0
    assert statement["openAmount"] == 100
    assert statement["status"] != "paga"
    # O lancamento vinculado sai junto (nao sobra rastro solto em Transacoes).
    restantes = client.get("/api/transactions?workspaceId=w1").json()
    assert all(item.get("cardStatementPaymentId") != payment_id for item in restantes)
    assert len(restantes) == 1  # so a compra do cartao

    # E o ciclo pode ser pago de novo (a idempotencia nao trava um pagamento desfeito).
    assert client.post(
        "/api/statements/pay",
        json={"cardId": "card1", "referenceMonth": "2025-01", "accountId": "acc1", "workspaceId": "w1"},
    ).status_code == 201
# 🧪 [FIM: TESTE - DESFAZER PAGAMENTO DE FATURA]


# 🧪 [INÍCIO: TESTE - PAGAMENTO SEM CONTA NAO MOVE SALDO]
def test_pagamento_sem_conta_registra_o_ciclo_sem_mover_saldo(client: TestClient) -> None:
    """Sem conta escolhida nao ha lancamento nem debito: so o registro do ciclo."""
    _account(client, "acc1", 1000)
    _card(client)
    client.post(
        "/api/transactions",
        json={
            "type": "expense",
            "description": "Compra",
            "amount": 100,
            "date": "2025-01-10",
            "workspaceId": "w1",
            "cardId": "card1",
            "accountId": "acc1",
            "status": "pending",
            "tags": [],
        },
    )

    pago = client.post(
        "/api/statements/pay",
        json={"cardId": "card1", "referenceMonth": "2025-01", "workspaceId": "w1"},
    )

    assert pago.status_code == 201, pago.text
    assert pago.json()["transaction"] is None
    assert client.get("/api/accounts/acc1").json()["balance"] == 1000
    # O ciclo continua quitado no HISTORICO (a decisao foi do usuario).
    assert client.get("/api/statements/card1?referenceMonth=2025-01").json()["status"] == "paga"
# 🧪 [FIM: TESTE - PAGAMENTO SEM CONTA NAO MOVE SALDO]


# ============ RECORRENCIAS ============
# 🧪 [FIM: TESTE - PAGAR FATURA QUITA COMPRAS E DEBITA A C]


# 🧪 [INÍCIO: TESTE - RECORRENCIAS SAO IDEMPOTENTES]
def test_recorrencias_sao_idempotentes(client: TestClient) -> None:
    rule = {
        "id": "rule1",
        "workspaceId": "w1",
        "active": True,
        "frequency": "monthly",
        "startDate": "2025-01-05",
        "dueDay": 5,
        "template": {
            "type": "expense",
            "description": "Aluguel",
            "amount": 2200,
            "categoryId": "cat1",
            "accountId": "acc1",
            "isFixed": True,
            "tags": ["fixo"],
        },
    }
    assert client.post("/api/recurrenceRules", json=rule).status_code == 201

    first = client.post("/api/recurrences/run", json={"until": "2025-03-31", "workspaceId": "w1"}).json()
    assert first["generated"] == 3

    second = client.post("/api/recurrences/run", json={"until": "2025-03-31", "workspaceId": "w1"}).json()
    assert second["generated"] == 0

    generated = client.get("/api/transactions?workspaceId=w1").json()
    assert len(generated) == 3
    assert {item["status"] for item in generated} == {"pending"}
    assert {item["description"] for item in generated} == {"Aluguel"}
    assert {item["occurrenceDate"] for item in generated} == {"2025-01-05", "2025-02-05", "2025-03-05"}

    # Ocorrências nascem pendentes, então não alteram saldo nem geram receita/despesa paga.
    assert all(item["recurrenceId"] == "rule1" for item in generated)
# 🧪 [FIM: TESTE - RECORRENCIAS SAO IDEMPOTENTES]


# 🧪 [INÍCIO: TESTE - PREVISAO DE RECORRENCIAS PENDENTES]
def test_previsao_de_recorrencias_pendentes(client: TestClient) -> None:
    client.post(
        "/api/recurrenceRules",
        json={
            "id": "rule2",
            "workspaceId": "w1",
            "active": True,
            "frequency": "weekly",
            "startDate": "2025-01-05",
            "template": {"type": "expense", "description": "Academia", "amount": 100, "categoryId": "cat6", "accountId": "acc1", "isFixed": True, "tags": []},
        },
    )
    pending = client.get("/api/recurrences/pending?until=2025-02-02").json()
    # Semanal a partir de 05/01: a ocorrência de 02/02 ainda entra (é <= until).
    assert [item["date"] for item in pending] == [
        "2025-01-05",
        "2025-01-12",
        "2025-01-19",
        "2025-01-26",
        "2025-02-02",
    ]


# ============ METAS / ESTOQUE ============
# 🧪 [FIM: TESTE - PREVISAO DE RECORRENCIAS PENDENTES]


# 🧪 [INÍCIO: TESTE - MOVIMENTACAO DE META GERA LANCAMENTO VINCULADO]
def test_movimentacao_de_meta_gera_lancamento_vinculado_sem_despesa(client: TestClient) -> None:
    """§22: a movimentacao da meta TAMBEM gera lancamento — `transfer`, nunca receita/despesa."""
    _account(client, "acc1", 1000)
    client.post(
        "/api/goals",
        json={
            "id": "g1",
            "workspaceId": "w1",
            "name": "Reserva",
            "targetAmount": 1000,
            "currentAmount": 0,
            "deadline": "2025-12-31",
            "priority": "high",
            "icon": "target",
            "color": "#22c55e",
        },
    )

    created = client.post(
        "/api/goals/movements",
        json={"goalId": "g1", "type": "deposit", "amount": 100, "accountId": "acc1", "workspaceId": "w1"},
    )
    assert created.status_code == 201, created.text
    corpo = created.json()
    movement_id = corpo["movement"]["id"]
    assert corpo["goal"]["currentAmount"] == 100
    assert client.get("/api/accounts/acc1").json()["balance"] == 900

    # O RASTRO (§22): UM lancamento vinculado pela meta. `transfer` = NEUTRO — nao entra em
    # receitas nem despesas, so mexe no saldo/patrimonio.
    lancamentos = client.get("/api/transactions?workspaceId=w1").json()
    assert len(lancamentos) == 1
    assert lancamentos[0]["type"] == "transfer"
    assert lancamentos[0]["goalId"] == "g1"
    assert lancamentos[0]["accountId"] == "acc1"
    # O historico da secao conhece o caminho de volta para o lancamento.
    assert corpo["movement"]["transactionId"] == lancamentos[0]["id"]

    assert client.delete(f"/api/goals/movements/{movement_id}").status_code == 200
    assert client.get("/api/accounts/acc1").json()["balance"] == 1000
    assert client.get("/api/goals/g1").json()["currentAmount"] == 0
    # Desfazer o movimento desfaz o lancamento (nao sobra rastro solto).
    assert client.get("/api/transactions?workspaceId=w1").json() == []
# 🧪 [FIM: TESTE - MOVIMENTACAO DE META GERA LANCAMENTO VINCULADO]


# 🧪 [INÍCIO: TESTE - MOVIMENTOS DE ESTOQUE RECALCULAM O SALD]
def test_movimentos_de_estoque_recalculam_o_saldo(client: TestClient) -> None:
    client.post(
        "/api/inventoryProducts",
        json={
            "id": "p1",
            "workspaceId": "w1",
            "name": "Caneta",
            "sku": "SKU1",
            "category": "Papelaria",
            "cost": 1,
            "price": 2,
            "quantity": 10,
            "minStock": 2,
        },
    )

    entrada = client.post(
        "/api/inventory/movements",
        json={"productId": "p1", "type": "in", "quantity": 5, "date": "2025-01-10", "workspaceId": "w1"},
    )
    assert entrada.status_code == 201, entrada.text
    assert entrada.json()["product"]["quantity"] == 15

    saida = client.post(
        "/api/inventory/movements",
        json={"productId": "p1", "type": "out", "quantity": 3, "date": "2025-01-11", "workspaceId": "w1"},
    ).json()
    assert saida["product"]["quantity"] == 12

    assert client.delete(f"/api/inventory/movements/{saida['movement']['id']}").status_code == 200
    assert client.get("/api/inventoryProducts/p1").json()["quantity"] == 15


# ============ WORKSPACES / ADMIN ============
# 🧪 [FIM: TESTE - MOVIMENTOS DE ESTOQUE RECALCULAM O SALD]


# 🧪 [INÍCIO: TESTE - REMOVER WORKSPACE APAGA OS DADOS VINCUL]
def test_remover_workspace_apaga_os_dados_vinculados(client: TestClient) -> None:
    assert client.post("/api/workspaces", json={"id": "w9", "name": "Teste", "type": "business"}).status_code == 201
    _account(client, "acc9", 0, workspace="w9")
    assert client.get("/api/accounts/acc9").status_code == 200

    removed = client.delete("/api/workspaces/w9")
    assert removed.status_code == 200
    assert removed.json()["purged"]["accounts"] == 1
    assert client.get("/api/accounts/acc9").status_code == 404
    assert client.get("/api/workspaces/w9").status_code == 404
# 🧪 [FIM: TESTE - REMOVER WORKSPACE APAGA OS DADOS VINCUL]


# 🧪 [INÍCIO: TESTE - ATUALIZAR WORKSPACE]
def test_atualizar_workspace(client: TestClient) -> None:
    client.post("/api/workspaces", json={"id": "w9", "name": "Antigo", "type": "personal"})
    updated = client.put("/api/workspaces/w9", json={"name": "Novo"})
    assert updated.status_code == 200
    assert updated.json()["name"] == "Novo"
# 🧪 [FIM: TESTE - ATUALIZAR WORKSPACE]


# 🧪 [INÍCIO: TESTE - SEED DE DEMONSTRACAO E IDEMPOTENTE]
def test_seed_de_demonstracao_e_idempotente(client: TestClient) -> None:
    inserted = client.post("/api/admin/seed", json={"demo": True}).json()
    assert inserted["transactions"] == 39
    assert inserted["accounts"] == 7

    assert len(client.get("/api/transactions?workspaceId=w1").json()) == 30
    assert len(client.get("/api/categories").json()) == 13

    # Segunda chamada não insere nada (tabelas já têm dados).
    assert client.post("/api/admin/seed", json={"demo": True}).json() == {}
# 🧪 [FIM: TESTE - SEED DE DEMONSTRACAO E IDEMPOTENTE]


# 🧪 [INÍCIO: TESTE - MIGRACAO DO LOCALSTORAGE VIA IMPORT ALL]
def test_migracao_do_localstorage_via_import_all(client: TestClient) -> None:
    payload = {
        "exportedAt": "2025-01-01T00:00:00.000Z",
        "workspaces": [{"id": "w1", "name": "Pessoal", "type": "personal"}],
        "accounts": [{"id": "acc1", "workspaceId": "w1", "name": "Conta", "balance": 123.45}],
        "transactions": [
            {"id": "t1", "workspaceId": "w1", "type": "income", "description": "X", "amount": 10, "date": "2025-01-01", "accountId": "acc1", "status": "paid", "tags": []}
        ],
        "ignorar": [{"id": "x"}],
    }
    imported = client.post("/api/admin/import-all", json=payload).json()
    assert imported == {"workspaces": 1, "accounts": 1, "transactions": 1}
    assert client.get("/api/accounts/acc1").json()["balance"] == 123.45
# 🧪 [FIM: TESTE - MIGRACAO DO LOCALSTORAGE VIA IMPORT ALL]


# 🧪 [INÍCIO: TESTE - RECURSOS SEM WORKSPACE SAO GLOBAIS]
def test_recursos_sem_workspace_sao_globais(client: TestClient) -> None:
    client.post("/api/categories", json={"id": "cat1", "name": "Moradia", "type": "expense", "subcategories": [{"id": "s1", "name": "Aluguel"}]})
    categories = client.get("/api/categories").json()
    assert categories[0]["subcategories"] == [{"id": "s1", "name": "Aluguel"}]
    assert categories[0]["workspaceId"] if "workspaceId" in categories[0] else True
# 🧪 [FIM: TESTE - RECURSOS SEM WORKSPACE SAO GLOBAIS]


# 🧪 [INÍCIO: TESTE - CATEGORIA DE SISTEMA GUARDA A CHAVE ESTAVEL]
def test_categoria_de_sistema_guarda_a_chave_estavel(client: TestClient) -> None:
    """A `categoryKey` que o app manda (categoria de SISTEMA) tem de ser PERSISTIDA (§M9/D4).

    Sem ela a categoria fica anonima no banco: `categoriaDeSistema` (`src/lib/systemCategories.ts`)
    nao a reconhece no recarregamento e o app cria uma DUPLICADA a cada uso — o "Saldo inicial"
    repetido na lista de Receitas. A chave e do APP, mas quem grava e o servidor.
    """
    criada = client.post(
        "/api/categories",
        json={
            "id": "catSaldo",
            "name": "Saldo inicial",
            "type": "income",
            "icon": "wallet",
            "categoryKey": "saldo-inicial",
        },
    )
    assert criada.status_code == 201
    assert criada.json()["categoryKey"] == "saldo-inicial"
    assert client.get("/api/categories").json()[0]["categoryKey"] == "saldo-inicial"

    atualizada = client.put("/api/categories/catSaldo", json={"categoryKey": "estoque"})
    assert atualizada.status_code == 200
    assert atualizada.json()["categoryKey"] == "estoque"
# 🧪 [FIM: TESTE - CATEGORIA DE SISTEMA GUARDA A CHAVE ESTAVEL]


# 🧪 [INÍCIO: TESTE - DASHBOARD SUMMARY]
def test_dashboard_summary(client: TestClient) -> None:
    """Paridade com `src/lib/totals.ts`: receita PAGA; despesa PAGA ou compra de CARTAO (§D7)."""
    _account(client, "acc1", 1000)
    _card(client)
    for kind, amount in (("income", 500), ("expense", 200)):
        client.post(
            "/api/transactions",
            json={
                "type": kind,
                "description": kind,
                "amount": amount,
                "date": "2025-01-10",
                "workspaceId": "w1",
                "accountId": "acc1",
                "status": "paid",
                "tags": [],
            },
        )
    # Compra de cartao PENDENTE: entra como despesa por COMPETENCIA e nao move a conta (§D2).
    client.post(
        "/api/transactions",
        json={
            "type": "expense",
            "description": "Compra no cartao",
            "amount": 300,
            "date": "2025-01-10",
            "workspaceId": "w1",
            "cardId": "card1",
            "accountId": "",
            "status": "pending",
            "tags": [],
        },
    )

    # Despesa PENDENTE sem cartao: e o previsto de CAIXA de verdade (§3) — nao entra no resultado
    # (nao foi paga) mas entra no previsto do resumo.
    client.post(
        "/api/transactions",
        json={
            "type": "expense",
            "description": "Aluguel",
            "amount": 400,
            "date": "2025-01-15",
            "workspaceId": "w1",
            "accountId": "acc1",
            "status": "pending",
            "tags": [],
        },
    )
    # ATRASADO sem cartao tambem e previsto (antes o resumo so olhava `status == "pending"`).
    client.post(
        "/api/transactions",
        json={
            "type": "expense",
            "description": "Mensalidade",
            "amount": 150,
            "date": "2025-01-20",
            "workspaceId": "w1",
            "accountId": "acc1",
            "status": "overdue",
            "tags": [],
        },
    )

    # SALDO = SO contas correntes (§Saldo): uma POUPANCA com saldo alto nao entra no resumo. Antes
    # o resumo somava TODAS as contas e divergia do card do Dashboard (que sempre usou `checking`).
    _account(client, "accPoupanca", 999999)
    client.put("/api/accounts/accPoupanca", json={"type": "savings"})

    summary = client.get("/api/dashboard/summary?workspaceId=w1").json()
    assert summary["income"] == 500
    assert summary["expense"] == 500  # 200 pago + 300 do cartao
    assert summary["result"] == 0
    # 1000 + 500 - 200 (a compra no cartao nao debita a conta) — a poupanca (999999) NAO entra.
    assert summary["balance"] == 1300
    # `pending` e o VALOR em R$ do previsto de caixa: Aluguel (400) + Mensalidade (150). A compra
    # do cartao NAO entra (o previsto dela e a FATURA) e `overdue` ENTRA.
    assert summary["pending"] == 550
    assert summary["pendingCount"] == 2
    assert {item["description"] for item in summary["pendingItems"]} == {"Aluguel", "Mensalidade"}
    # MEDIA mensal de DESPESA (§4 da fase 3): (200 pago + 300 do cartao) / 1 mes com despesa = 500.
    assert summary["expenseAverage"] == 500

    # §C3: breakdown por CATEGORIA (despesa) e FIXAS x VARIAVEIS do MESMO conjunto — a tela
    # (Tudo x Mes) usa isso para a rosca e as barras SEM baixar o historico inteiro.
    assert round(sum(summary["byCategory"].values()), 2) == 500  # 200 pago + 300 do cartao
    assert summary["fixedExpense"] == 0
    assert summary["variableExpense"] == 500

    # Paridade de PERÍODO (§5): com `month` o resumo é do mês informado — mesma janela do frontend.
    do_mes = client.get("/api/dashboard/summary?workspaceId=w1&month=2025-01").json()
    assert do_mes["income"] == 500
    assert do_mes["expense"] == 500
    assert do_mes["month"] == "2025-01"
    assert round(sum(do_mes["byCategory"].values()), 2) == 500
    assert do_mes["variableExpense"] == 500
    # A média é ALL-TIME (§4): independe do mês pedido.
    assert do_mes["expenseAverage"] == 500

    vazio = client.get("/api/dashboard/summary?workspaceId=w1&month=2024-12").json()
    assert vazio["income"] == 0
    assert vazio["expense"] == 0
    assert vazio["byCategory"] == {}
    assert vazio["fixedExpense"] == 0
    assert vazio["variableExpense"] == 0
# 🧪 [FIM: TESTE - DASHBOARD SUMMARY]


# 🧪 [INÍCIO: TESTE - DASHBOARD SUMMARY COM PATRIMONIO E FATURAS]
def test_dashboard_summary_traz_patrimonio_faturas_e_movimentacao(client: TestClient) -> None:
    """C3: os cards da tela leem UM payload, com cada número tendo dono no domínio.

    `balance` (§Saldo, só conta corrente), `patrimonyNet` (§22), `cardOpen` (§11.3) e `movement`
    (§22). Patriminônio e faturas são SNAPSHOTS: o recorte de `month` não os altera.
    """
    _account(client, "acc1", 1000)
    client.post(
        "/api/investments",
        json={
            "id": "inv1",
            "workspaceId": "w1",
            "name": "CDB",
            "type": "renda_fixa",
            "institution": "Inter",
            "amount": 2500,
            "currentValue": 3000,
            "date": "2025-01-01",
        },
    )
    client.post(
        "/api/patrimonyItems",
        json={
            "id": "i1",
            "workspaceId": "w1",
            "kind": "liability",
            "name": "Financiamento",
            "category": "financing",
            "amount": 500,
        },
    )
    _card(client)

    # Compra no CARTAO pendente: entra na fatura aberta (passivo) e NAO move a conta (§D2).
    client.post(
        "/api/transactions",
        json={
            "type": "expense",
            "description": "Compra no cartao",
            "amount": 300,
            "date": "2025-01-10",
            "workspaceId": "w1",
            "cardId": "card1",
            "accountId": "",
            "status": "pending",
            "categorySource": "manual",
            "tags": [],
        },
    )
    # MOVIMENTACAO DE PATRIMONIO: aporte (transfer com ORIGEM na conta, vinculado a uma meta).
    client.post(
        "/api/goals",
        json={"id": "g1", "workspaceId": "w1", "name": "Reserva", "targetAmount": 1000},
    )
    client.post(
        "/api/transactions",
        json={
            "type": "transfer",
            "description": "Aporte — Reserva",
            "amount": 200,
            "date": "2025-01-15",
            "workspaceId": "w1",
            "accountId": "acc1",
            "goalId": "g1",
            "status": "paid",
            "categorySource": "system",
            "tags": [],
        },
    )

    resumo = client.get("/api/dashboard/summary?workspaceId=w1&month=2025-01").json()
    assert resumo["balance"] == 800  # 1000 - 200 do aporte (a compra no cartao nao debita a conta)
    assert resumo["cardOpen"] == 300  # fatura em aberto (nada pago no ciclo)
    # Patrimonio (§22) = contas de INVESTIMENTO + bens - (itens + fatura aberta). Neste cenario nao
    # ha conta de investimento nem bens: o saldo da conta e a carteira NAO entram -> 0 - (500 + 300).
    assert resumo["patrimonyNet"] == -800
    assert resumo["movement"] == {"aportes": 200, "resgates": 0, "liquido": 200, "rendimentos": 0}

    # Snapshot nao depende do mes escolhido; a movimentacao, sim.
    sem_movimento = client.get("/api/dashboard/summary?workspaceId=w1&month=2024-12").json()
    assert sem_movimento["balance"] == 800
    assert sem_movimento["cardOpen"] == 300
    assert sem_movimento["patrimonyNet"] == -800
    assert sem_movimento["movement"] == {"aportes": 0, "resgates": 0, "liquido": 0, "rendimentos": 0}
# 🧪 [FIM: TESTE - DASHBOARD SUMMARY COM PATRIMONIO E FATURAS]


# 🧪 [INÍCIO: TESTE - DASHBOARD SUMMARY SINALIZA CONTAS SEM LASTRO]
def test_dashboard_summary_sinaliza_contas_sem_lastro(client: TestClient) -> None:
    """§61: conta `app` negativa SEM ponto de partida aparece em `contasSemLastro`.

    E' o dinheiro que ja' existia antes da janela importada (o extrato de um so' mes): o resumo
    SINALIZA (o Dashboard vira um insight). Conta positiva NAO entra; e, com o "Saldo inicial"
    lancado (lastro), a conta sai da lista.
    """
    _account(client, "acc1", 1000)  # positiva -> fora
    _account(client, "accNeg", -300)  # negativa e sem lastro -> dentro

    resumo = client.get("/api/dashboard/summary?workspaceId=w1").json()
    assert [conta["id"] for conta in resumo["contasSemLastro"]] == ["accNeg"]
    assert resumo["contasSemLastro"][0]["balance"] == -300

    # O "Saldo inicial" e' o ponto de partida: a conta deixa de ser sinalizada.
    client.post(
        "/api/categories",
        json={
            "id": "cat-saldo-inicial",
            "workspaceId": "w1",
            "name": "Saldo inicial",
            "type": "income",
            "categoryKey": "saldo-inicial",
        },
    )
    client.post(
        "/api/transactions",
        json={
            "type": "income",
            "description": "Saldo inicial",
            "amount": 300,
            "date": "2025-01-01",
            "workspaceId": "w1",
            "accountId": "accNeg",
            "categoryId": "cat-saldo-inicial",
            "categorySource": "system",
            "status": "paid",
            "tags": [],
        },
    )
    depois = client.get("/api/dashboard/summary?workspaceId=w1").json()
    assert depois["contasSemLastro"] == []
# 🧪 [FIM: TESTE - DASHBOARD SUMMARY SINALIZA CONTAS SEM LASTRO]


# 🧪 [INÍCIO: TESTE - RECURSOS GLOBAIS AGORA SAO POR USUARIO]
def test_recursos_globais_agora_sao_por_usuario(client: TestClient) -> None:
    """Categorias/notificacoes/modelos passaram a ter dono (userId)."""
    client.post("/api/categories", json={"id": "c1", "name": "Moradia"}, headers={"X-User-Id": "user-a"})
    client.post("/api/categories", json={"id": "c2", "name": "Lazer"}, headers={"X-User-Id": "user-b"})
    client.post("/api/institutions", json={"id": "i1", "name": "Banco X"}, headers={"X-User-Id": "user-a"})

    assert [c["id"] for c in client.get("/api/categories", headers={"X-User-Id": "user-a"}).json()] == ["c1"]
    assert [c["id"] for c in client.get("/api/categories", headers={"X-User-Id": "user-b"}).json()] == ["c2"]

    # Sem autenticacao a visao e global (uso single-user, que e o modo atual).
    assert len(client.get("/api/categories").json()) == 2

    # Acesso direto a registro de outro usuario e negado.
    assert client.get("/api/categories/c2", headers={"X-User-Id": "user-a"}).status_code == 403
    assert client.delete("/api/categories/c2", headers={"X-User-Id": "user-a"}).status_code == 403

    # `institutions` continua sendo dado de referencia compartilhado.
    assert client.get("/api/institutions", headers={"X-User-Id": "user-b"}).json()[0]["id"] == "i1"
# 🧪 [FIM: TESTE - RECURSOS GLOBAIS AGORA SAO POR USUARIO]


# 🧪 [INÍCIO: TESTE - RESET APAGA TODOS OS DADOS]
def test_reset_apaga_todos_os_dados(client: TestClient) -> None:
    """`POST /api/admin/reset` zera o banco (sem autenticacao = tudo)."""
    client.post("/api/admin/seed", json={"demo": True})
    assert len(client.get("/api/transactions?workspaceId=w1").json()) == 30

    removed = client.post("/api/admin/reset").json()
    assert removed["total"] > 0
    assert removed["removed"]["transactions"] == 39
    assert removed["removed"]["workspaces"] == 2
    assert removed["removed"]["institutions"] == 10

    assert client.get("/api/transactions").json() == []
    assert client.get("/api/accounts").json() == []
    assert client.get("/api/workspaces").json() == []
    assert client.get("/api/categories").json() == []
# 🧪 [FIM: TESTE - RESET APAGA TODOS OS DADOS]


# 🧪 [INÍCIO: TESTE - RESET ESCOPADO POR USUARIO PRESERVA OS ]
def test_reset_escopado_por_usuario_preserva_os_demais(client: TestClient) -> None:
    """Com autenticacao, o reset apaga so os dados do usuario — e nao os globais."""
    client.post("/api/workspaces", json={"id": "wA", "name": "A", "type": "personal"}, headers={"X-User-Id": "user-a"})
    client.post("/api/accounts", json={"id": "accA", "workspaceId": "wA", "name": "A"}, headers={"X-User-Id": "user-a"})
    client.post("/api/workspaces", json={"id": "wB", "name": "B", "type": "personal"}, headers={"X-User-Id": "user-b"})
    client.post("/api/accounts", json={"id": "accB", "workspaceId": "wB", "name": "B"}, headers={"X-User-Id": "user-b"})
    client.post("/api/institutions", json={"id": "inst1", "name": "Banco X"})

    removed = client.post("/api/admin/reset", headers={"X-User-Id": "user-a"}).json()
    assert removed["removed"]["workspaces"] == 1
    assert removed["removed"]["accounts"] == 1
    # Dado global compartilhado nao e apagado no reset escopado.
    assert "institutions" not in removed["removed"]

    assert client.get("/api/accounts", headers={"X-User-Id": "user-b"}).json()[0]["id"] == "accB"
    assert client.get("/api/accounts", headers={"X-User-Id": "user-a"}).json() == []
    assert client.get("/api/institutions").json()[0]["id"] == "inst1"
# 🧪 [FIM: TESTE - RESET ESCOPADO POR USUARIO PRESERVA OS ]


# 🧪 [INÍCIO: TESTE - CRIAR MOVIMENTACAO DE META PELO CRUD GE]
def test_criar_movimentacao_de_meta_pelo_crud_generico_e_405(client: TestClient) -> None:
    """O "Depositar" da meta falhava por escrever AQUI.

    `goalMovements` e recurso de DOMINIO: o CRUD generico so oferece leitura. A escrita tem de ir
    por `POST /api/goals/movements` (que ajusta a meta e o saldo da conta juntas). Este teste trava
    o caminho generico para o bug nao voltar pelo frontend.
    """
    resposta = client.post(
        "/api/goalMovements", json={"goalId": "g1", "type": "deposit", "amount": 10}
    )
    assert resposta.status_code == 405, resposta.text
# 🧪 [FIM: TESTE - CRIAR MOVIMENTACAO DE META PELO CRUD GE]


# 🧪 [INÍCIO: TESTE - REPLACE EM MASSA E 405 PARA RECURSOS DE]
def test_replace_em_massa_e_405_para_recursos_de_dominio(client: TestClient) -> None:
    """`PUT /api/<recurso>` responde 405 onde ha regra de negocio (comportamento do README)."""
    for resource in (
        "transactions",
        "workspaces",
        "goalMovements",
        "inventoryMovements",
        "cardStatementPayments",
    ):
        response = client.put(f"/api/{resource}", json=[])
        assert response.status_code == 405, f"{resource} devolveu {response.status_code}"

    # Recursos sem regra propria aceitam substituir a colecao inteira.
    replaced = client.put("/api/accounts", json=[{"id": "acc1", "name": "Conta", "balance": 10}])
    assert replaced.status_code == 200
    assert replaced.json() == {"replaced": 1}
    assert [item["id"] for item in client.get("/api/accounts").json()] == ["acc1"]
# 🧪 [FIM: TESTE - REPLACE EM MASSA E 405 PARA RECURSOS DE]


# 🧪 [INÍCIO: TESTE - FATURA SO E PAGA DE CONTA CORRENTE]
def test_fatura_nao_e_paga_de_conta_fora_da_corrente(client: TestClient) -> None:
    """§59/§D2: a fatura e a UNICA saida de caixa de uma compra de cartao — a conta tem de ser corrente.

    Sem isso, uma compra de cartao paga de uma conta que nao entra no Saldo sumiria do Saldo para
    sempre (a compra nao debita conta; quem debita e a fatura).
    """
    _account(client, "acc1", 1000)  # conta corrente (o modelo nasce `checking`)
    _account(client, "accPoupanca", 1000)
    assert client.put("/api/accounts/accPoupanca", json={"type": "savings"}).status_code == 200
    _card(client)

    compra = client.post(
        "/api/transactions",
        json={
            "type": "expense",
            "description": "Compra",
            "amount": 100,
            "date": "2025-01-10",
            "workspaceId": "w1",
            "cardId": "card1",
            "accountId": "acc1",
            "status": "pending",
            "tags": [],
        },
    )
    assert compra.status_code == 201, compra.text

    recusada = client.post(
        "/api/statements/pay",
        json={
            "cardId": "card1",
            "referenceMonth": "2025-01",
            "accountId": "accPoupanca",
            "workspaceId": "w1",
        },
    )
    assert recusada.status_code == 422, recusada.text
    assert "CONTA CORRENTE" in recusada.json()["detail"]
    assert client.get("/api/accounts/accPoupanca").json()["balance"] == 1000

    # Pagando da CORRENTE o ciclo fecha e debita 100 — o 201 prova que a tentativa recusada nao
    # registrou pagamento nenhum (senao o §D4 responderia 409).
    pago = client.post(
        "/api/statements/pay",
        json={"cardId": "card1", "referenceMonth": "2025-01", "accountId": "acc1", "workspaceId": "w1"},
    )
    assert pago.status_code == 201, pago.text
    assert client.get("/api/accounts/acc1").json()["balance"] == 900
# 🧪 [FIM: TESTE - FATURA SO E PAGA DE CONTA CORRENTE]
# 🧪 [FIM: TESTE - API_DOMAIN]

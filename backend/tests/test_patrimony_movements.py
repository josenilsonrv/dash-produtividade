# 🧪 [INÍCIO: TESTE - PATRIMONY MOVEMENTS]
"""§22/§Saldo: movimentacao de patrimonio = subcategoria + LANCAMENTO VINCULADO.

Aporte/resgate sao `transfer` (NEUTROS no resultado: o dinheiro so mudou de lugar) e mexem no
Saldo; o RENDIMENTO e `income` (ganho real) e nao passa pela conta. Este arquivo trava as duas
metades e o desfazer.
"""
from __future__ import annotations

from fastapi.testclient import TestClient

from backend.tests.conftest import semear_saldo


# 🧪 [INÍCIO: TESTE - PREPARAR MOVIMENTACAO]
def _conta(client: TestClient, account_id: str = "acc1", balance: float = 1000) -> None:
    """Cria a conta SEM saldo (o CRUD ignora `balance`) e semeia o valor no SERVIDOR (§F1)."""
    resposta = client.post(
        "/api/accounts",
        json={
            "id": account_id,
            "workspaceId": "w1",
            "name": "Conta Corrente",
            "institution": "Nubank",
            "type": "checking",
            "color": "#8b5cf6",
            "icon": "wallet",
            "currency": "BRL",
        },
    )
    assert resposta.status_code == 201, resposta.text
    semear_saldo(account_id, balance)


def _investimento(client: TestClient, investment_id: str = "inv1") -> dict:
    resposta = client.post(
        "/api/investments",
        json={
            "id": investment_id,
            "workspaceId": "w1",
            "name": "CDB Inter",
            "type": "Renda fixa",
            "institution": "Inter",
            "amount": 500.0,
            "currentValue": 600.0,
            "date": "2026-01-10",
        },
    )
    assert resposta.status_code == 201, resposta.text
    return resposta.json()


def _movimentar(client: TestClient, **payload) -> dict:
    resposta = client.post(
        "/api/patrimony/movements",
        json={"workspaceId": "w1", **payload},
    )
    assert resposta.status_code == 201, resposta.text
    return resposta.json()


def _saldo(client: TestClient, account_id: str = "acc1") -> float:
    return float(client.get(f"/api/accounts/{account_id}").json()["balance"])


def _investimento_atual(client: TestClient, investment_id: str = "inv1") -> dict:
    return next(
        item for item in client.get("/api/investments").json() if item["id"] == investment_id
    )
# 🧪 [FIM: TESTE - PREPARAR MOVIMENTACAO]


# 🧪 [INÍCIO: TESTE - APORTE E TRANSFER NEUTRO]
def test_aporte_cria_lancamento_neutro_e_debita_a_conta(client: TestClient) -> None:
    """Aporte: o dinheiro sai da conta, entra no investimento e NAO vira despesa."""
    _conta(client)
    _investimento(client)

    corpo = _movimentar(
        client, alvo="investment", alvoId="inv1", tipo="aporte", valor=100, accountId="acc1"
    )

    lancamento = corpo["transaction"]
    assert lancamento["type"] == "transfer"  # neutro em receitas/despesas
    assert lancamento["investmentId"] == "inv1"  # o VINCULO
    assert lancamento["amount"] == 100.0
    # Aporte: a conta e a ORIGEM (debitada) e a outra ponta e a subcategoria, nao uma conta.
    assert lancamento["accountId"] == "acc1"
    assert lancamento["toAccountId"] == ""
    # O investimento recebe: valor aplicado e valor atual sobem juntos.
    assert corpo["alvo"]["amount"] == 600.0
    assert corpo["alvo"]["currentValue"] == 700.0
    assert _saldo(client) == 900.0
# 🧪 [FIM: TESTE - APORTE E TRANSFER NEUTRO]


# 🧪 [INÍCIO: TESTE - RESGATE CREDITA A CONTA]
def test_resgate_credita_a_conta(client: TestClient) -> None:
    """Resgate: o dinheiro volta para a conta — ela e o DESTINO da transferencia."""
    _conta(client)
    _investimento(client)

    corpo = _movimentar(
        client, alvo="investment", alvoId="inv1", tipo="resgate", valor=50, accountId="acc1"
    )

    lancamento = corpo["transaction"]
    assert lancamento["type"] == "transfer"
    assert lancamento["accountId"] == ""
    assert lancamento["toAccountId"] == "acc1"
    assert corpo["alvo"]["amount"] == 450.0
    assert corpo["alvo"]["currentValue"] == 550.0
    assert _saldo(client) == 1050.0
# 🧪 [FIM: TESTE - RESGATE CREDITA A CONTA]


# 🧪 [INÍCIO: TESTE - RENDIMENTO E RECEITA]
def test_rendimento_e_receita_e_nao_passa_pela_conta(client: TestClient) -> None:
    """Rendimento: ganho real — entra em Receitas com a categoria do usuario, sem conta."""
    _conta(client)
    _investimento(client)

    # Sem categoria nao da: o rendimento e receita e receita tem categoria.
    recusado = client.post(
        "/api/patrimony/movements",
        json={
            "workspaceId": "w1",
            "alvo": "investment",
            "alvoId": "inv1",
            "tipo": "rendimento",
            "valor": 30,
        },
    )
    assert recusado.status_code == 422, recusado.text

    corpo = _movimentar(
        client, alvo="investment", alvoId="inv1", tipo="rendimento", valor=30, categoryId="catRend"
    )

    lancamento = corpo["transaction"]
    assert lancamento["type"] == "income"
    assert lancamento["categoryId"] == "catRend"
    assert lancamento["accountId"] == ""  # o dinheiro rendeu APLICADO
    # So o valor atual sobe: o principal (amount) nao muda com rendimento.
    assert corpo["alvo"]["currentValue"] == 630.0
    assert corpo["alvo"]["amount"] == 500.0
    assert _saldo(client) == 1000.0  # a conta nao se move
# 🧪 [FIM: TESTE - RENDIMENTO E RECEITA]


# 🧪 [INÍCIO: TESTE - DESFAZER MOVIMENTACAO]
def test_desfazer_recompoe_a_subcategoria_e_a_conta(client: TestClient) -> None:
    """Apagar o lancamento vinculado reverte TUDO: investimento e saldo voltam ao que eram."""
    _conta(client)
    _investimento(client)
    corpo = _movimentar(
        client, alvo="investment", alvoId="inv1", tipo="aporte", valor=100, accountId="acc1"
    )

    resposta = client.delete(f"/api/patrimony/movements/{corpo['transaction']['id']}")

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["alvo"]["currentValue"] == 600.0
    assert _investimento_atual(client)["amount"] == 500.0
    assert _saldo(client) == 1000.0
    ids = [item["id"] for item in client.get("/api/transactions").json()]
    assert corpo["transaction"]["id"] not in ids
# 🧪 [FIM: TESTE - DESFAZER MOVIMENTACAO]


# 🧪 [INÍCIO: TESTE - DESFAZER RENDIMENTO E RESGATE]
def test_desfazer_rendimento_reduz_o_valor_atual(client: TestClient) -> None:
    """Desfazer um RENDIMENTO subtrai do valor atual (não soma de novo).

    `aporte` e `rendimento` somam ao valor da subcategoria; o inverso dos dois é reduzir. Sem isso,
    apagar o lançamento de um rendimento AUMENTAVA o investimento outra vez.
    """
    _conta(client)
    _investimento(client)
    corpo = _movimentar(
        client, alvo="investment", alvoId="inv1", tipo="rendimento", valor=30, categoryId="catRend"
    )
    assert corpo["alvo"]["currentValue"] == 630.0

    resposta = client.delete(f"/api/patrimony/movements/{corpo['transaction']['id']}")

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["alvo"]["currentValue"] == 600.0
    # O principal nunca é tocado por rendimento — nem no desfazer.
    assert resposta.json()["alvo"]["amount"] == 500.0
    assert _saldo(client) == 1000.0


def test_desfazer_resgate_devolve_o_valor_ao_investimento(client: TestClient) -> None:
    """Desfazer um RESGATE devolve valor e principal ao investimento e estorna a conta."""
    _conta(client)
    _investimento(client)
    corpo = _movimentar(
        client, alvo="investment", alvoId="inv1", tipo="resgate", valor=50, accountId="acc1"
    )
    assert corpo["alvo"]["currentValue"] == 550.0
    assert _saldo(client) == 1050.0

    resposta = client.delete(f"/api/patrimony/movements/{corpo['transaction']['id']}")

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["alvo"]["currentValue"] == 600.0
    assert resposta.json()["alvo"]["amount"] == 500.0
    assert _saldo(client) == 1000.0
# 🧪 [FIM: TESTE - DESFAZER RENDIMENTO E RESGATE]


# 🧪 [INÍCIO: TESTE - MOVIMENTACAO DE ITEM DE PATRIMONIO]
def test_movimentacao_de_item_de_patrimonio(client: TestClient) -> None:
    """Item de patrimonio segue a mesma regra, vinculado por `patrimonyItemId`."""
    _conta(client)
    resposta = client.post(
        "/api/patrimonyItems",
        json={
            "id": "item1",
            "workspaceId": "w1",
            "name": "Carro",
            "kind": "asset",
            "category": "vehicle",
            "amount": 30000.0,
            "date": "2026-01-10",
        },
    )
    assert resposta.status_code == 201, resposta.text

    corpo = _movimentar(
        client, alvo="patrimonyItem", alvoId="item1", tipo="aporte", valor=5000, accountId="acc1"
    )

    assert corpo["transaction"]["patrimonyItemId"] == "item1"
    assert corpo["alvo"]["amount"] == 35000.0
    assert _saldo(client) == -4000.0  # a conta pagou o aporte
# 🧪 [FIM: TESTE - MOVIMENTACAO DE ITEM DE PATRIMONIO]
# 🧪 [FIM: TESTE - PATRIMONY MOVEMENTS]

# 🧪 [INÍCIO: TESTE - INVARIANTES]
"""Invariantes de fechamento (§6).

O saldo das contas tem de ser SEMPRE a soma dos efeitos no caixa (contrato §3) menos os
pagamentos de fatura — a prova de que nenhuma origem escreve por fora do fluxo.
"""
from __future__ import annotations

from fastapi.testclient import TestClient

from backend.app.domain.dates import today_iso
from backend.app.domain.finance_rules import efeito_no_caixa
from backend.app.domain.statements import reference_month_for_date


# 🧪 [INÍCIO: TESTE - ACCOUNT]
def _account(client: TestClient) -> None:
    """Cria a conta SEM `balance` — o campo é do SERVIDOR (§F1) e a conta nasce com 0."""
    resposta = client.post(
        "/api/accounts",
        json={
            "id": "acc1",
            "workspaceId": "w1",
            "name": "Conta",
            "institution": "Nubank",
            "type": "checking",
            "color": "#000000",
            "icon": "wallet",
            "currency": "BRL",
        },
    )
    assert resposta.status_code == 201, resposta.text
# 🧪 [FIM: TESTE - ACCOUNT]


# 🧪 [INÍCIO: TESTE - CARD]
def _card(client: TestClient) -> None:
    resposta = client.post(
        "/api/cards",
        json={
            "id": "card1",
            "workspaceId": "w1",
            "name": "Nubank",
            "bank": "Nubank",
            "brand": "Mastercard",
            "limit": 5000,
            "closingDay": 22,
            "dueDay": 1,
            "last4": "4521",
            "color": "#000000",
            "accountId": "acc1",
        },
    )
    assert resposta.status_code == 201, resposta.text
# 🧪 [FIM: TESTE - CARD]


# 🧪 [INÍCIO: TESTE - LANCAMENTO]
def _lancamento(client: TestClient, **campos: object) -> None:
    payload = {
        "workspaceId": "w1",
        "type": "expense",
        "description": "Lançamento",
        "amount": 100,
        "date": today_iso(),
        "accountId": "acc1",
        "status": "paid",
        "tags": [],
    }
    payload.update(campos)
    resposta = client.post("/api/transactions", json=payload)
    assert resposta.status_code == 201, resposta.text
# 🧪 [FIM: TESTE - LANCAMENTO]


# 🧪 [INÍCIO: TESTE - DELTA SALDO IGUAL SOMA DOS EFEITOS MAIS]
def test_delta_saldo_igual_soma_dos_efeitos_mais_pagamentos(client: TestClient) -> None:
    """`Δsaldo = Σ efeitoNoCaixa + Σ pagamentos` (§6)."""
    _account(client)
    _card(client)

    _lancamento(client, type="income", amount=1000)
    _lancamento(client, type="expense", amount=200)
    _lancamento(client, type="expense", amount=999, status="pending")  # previsto: não move
    _lancamento(client, cardId="card1", amount=300, status="pending")  # cartão: não move

    # Até aqui, a conta reflete só o que moveu de fato (1000 - 200).
    assert client.get("/api/accounts/acc1").json()["balance"] == 800

    ciclo = reference_month_for_date(today_iso(), 22)
    pago = client.post(
        "/api/statements/pay",
        json={"cardId": "card1", "referenceMonth": ciclo, "accountId": "acc1", "workspaceId": "w1"},
    )
    assert pago.status_code == 201, pago.text

    transactions = client.get("/api/transactions?workspaceId=w1").json()
    pagamentos = client.get("/api/cardStatementPayments?workspaceId=w1").json()
    saldo = float(client.get("/api/accounts/acc1").json()["balance"])

    esperado = sum(efeito_no_caixa(t) for t in transactions) - sum(
        float(p["amount"] or 0) for p in pagamentos
    )
    assert round(saldo, 2) == round(esperado, 2) == 500.0
# 🧪 [FIM: TESTE - DELTA SALDO IGUAL SOMA DOS EFEITOS MAIS]


# 🧪 [INÍCIO: TESTE - PAGAMENTO DE FATURA GERA LANCAMENTO NEUTRO]
def test_pagamento_de_fatura_gera_lancamento_neutro_sem_duplicar_despesa(
    client: TestClient,
) -> None:
    """§C5/§D2: pagar a fatura debita a conta UMA vez, gera o LANCAMENTO VINCULADO e NAO duplica
    despesa.

    O invariante que importa continua de pe: as compras do cartao JA sao as despesas (por
    competencia) — por isso o lancamento do pagamento nasce `transfer` (NEUTRO), e o total de
    DESPESAS nao muda ao pagar. O que ele acrescenta e o RASTRO: o dinheiro que sai da conta
    escolhida aparece em Transacoes, ligado ao `CardStatementPayment` do ciclo.
    """
    _account(client)
    _card(client)

    _lancamento(client, type="income", amount=1000)
    _lancamento(client, cardId="card1", amount=300, status="pending")  # compra no cartao: nao move

    antes = client.get("/api/transactions?workspaceId=w1").json()
    saldo_antes = float(client.get("/api/accounts/acc1").json()["balance"])
    ciclo = reference_month_for_date(today_iso(), 22)

    pago = client.post(
        "/api/statements/pay",
        json={"cardId": "card1", "referenceMonth": ciclo, "accountId": "acc1", "workspaceId": "w1"},
    )
    assert pago.status_code == 201, pago.text
    payment_id = pago.json()["payment"]["id"]

    depois = client.get("/api/transactions?workspaceId=w1").json()
    pagamentos = client.get("/api/cardStatementPayments?workspaceId=w1").json()

    # (a) UM lancamento novo: o pagamento, `transfer` (neutro) e VINCULADO ao ciclo.
    novos = [t for t in depois if t["id"] not in {antigo["id"] for antigo in antes}]
    assert len(novos) == 1
    pagamento = novos[0]
    assert pagamento["type"] == "transfer"
    assert pagamento["cardStatementPaymentId"] == payment_id
    assert pagamento["accountId"] == "acc1"
    assert float(pagamento["amount"]) == 300
    # Nao e compra no cartao: `cardId` vazio (senao nao moveria a conta).
    assert not pagamento.get("cardId")

    # (b) O invariante de sempre: NENHUMA despesa nova (o pagamento e neutro).
    despesas_antes = sum(float(t["amount"]) for t in antes if t["type"] == "expense")
    despesas_depois = sum(float(t["amount"]) for t in depois if t["type"] == "expense")
    assert despesas_depois == despesas_antes == 300

    # (c) a conta caiu pelo valor em aberto do ciclo (caixa real).
    assert float(client.get("/api/accounts/acc1").json()["balance"]) == saldo_antes - 300
    # (d) existe UM pagamento do ciclo, com o valor em aberto.
    do_ciclo = [p for p in pagamentos if p["referenceMonth"] == ciclo]
    assert len(do_ciclo) == 1
    assert float(do_ciclo[0]["amount"]) == 300
# 🧪 [FIM: TESTE - PAGAMENTO DE FATURA GERA LANCAMENTO NEUTRO]
# 🧪 [FIM: TESTE - INVARIANTES]

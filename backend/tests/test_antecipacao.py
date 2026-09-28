# 🧪 [INÍCIO: TESTE - ANTECIPACAO]
"""ANTECIPAÇÃO de parcelas (§9/A + Modelo 1) — ação de domínio.

Antecipar é quitação REAL: a parcela é trazida para o ciclo em que a quitação aconteceu e conta
normalmente NAQUELE ciclo. No cartão o `status` da compra não muda (§D1=A); quem quita é o
`CardStatementPayment` do ciclo (§D4: um pagamento por ciclo).
"""
from __future__ import annotations

from fastapi.testclient import TestClient

from backend.app.domain.dates import today_iso
from backend.app.domain.statements import reference_month_for_date
from backend.tests.conftest import semear_saldo


# 🧪 [INÍCIO: TESTE - ACCOUNT]
def _account(client: TestClient, balance: float = 0.0) -> None:
    """Cria a conta SEM saldo (o CRUD ignora `balance`) e semeia o valor no SERVIDOR (§F1)."""
    resposta = client.post(
        "/api/accounts",
        json={
            "id": "acc1",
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
    semear_saldo("acc1", balance)
# 🧪 [FIM: TESTE - ACCOUNT]


# 🧪 [INÍCIO: TESTE - CARD]
def _card(client: TestClient, closing_day: int = 22) -> None:
    resposta = client.post(
        "/api/cards",
        json={
            "id": "card1",
            "workspaceId": "w1",
            "name": "Nubank",
            "bank": "Nubank",
            "brand": "Mastercard",
            "limit": 5000,
            "closingDay": closing_day,
            "dueDay": 1,
            "last4": "4521",
            "color": "#6b21a8",
            "accountId": "acc1",
        },
    )
    assert resposta.status_code == 201, resposta.text
# 🧪 [FIM: TESTE - CARD]


# 🧪 [INÍCIO: TESTE - TRANSACAO]
def _transacao(client: TestClient, **campos: object) -> dict:
    payload = {
        "id": "p1",
        "workspaceId": "w1",
        "type": "expense",
        "description": "Curso - Parcela 2/3",
        "amount": 100,
        "date": "2099-05-10",
        "categoryId": "cat1",
        "accountId": "acc1",
        "status": "pending",
        "tags": [],
        "isFixed": False,
        "installmentGroup": "g1",
        "installmentNumber": 2,
        "installmentTotal": 3,
    }
    payload.update(campos)
    resposta = client.post("/api/transactions", json=payload)
    assert resposta.status_code == 201, resposta.text
    return resposta.json()
# 🧪 [FIM: TESTE - TRANSACAO]


# 🧪 [INÍCIO: TESTE - POR ID]
def _por_id(client: TestClient, identificador: str) -> dict:
    linhas = client.get("/api/transactions?workspaceId=w1").json()
    return next(linha for linha in linhas if linha["id"] == identificador)
# 🧪 [FIM: TESTE - POR ID]


# 🧪 [INÍCIO: TESTE - ANTECIPAR PARCELA SEM CARTAO REALIZA E ]
def test_antecipar_parcela_sem_cartao_realiza_e_move_a_data(client: TestClient) -> None:
    """Sem cartão, antecipar é realização real: vira PAGA e a data vai para o mês da quitação."""
    _account(client, balance=0)
    _transacao(client)
    assert client.get("/api/accounts/acc1").json()["balance"] == 0

    resposta = client.post(
        "/api/transactions/anticipate",
        json={"workspaceId": "w1", "transactionIds": ["p1"]},
    )
    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["moved"] == 1

    linha = _por_id(client, "p1")
    assert linha["status"] == "paid"
    assert linha["date"].startswith(today_iso()[:7])
    assert client.get("/api/accounts/acc1").json()["balance"] == -100
# 🧪 [FIM: TESTE - ANTECIPAR PARCELA SEM CARTAO REALIZA E ]


# 🧪 [INÍCIO: TESTE - ANTECIPAR PARCELA DE CARTAO PAGA O CICL]
def test_antecipar_parcela_de_cartao_paga_o_ciclo_sem_mexer_no_status(client: TestClient) -> None:
    """No cartão, a parcela vai para o CICLO da quitação e o ciclo é pago uma vez (§D1=A)."""
    _account(client, balance=1000)
    _card(client, closing_day=22)
    _transacao(client, id="c1", amount=300, cardId="card1", date="2099-05-10")
    # Compra de cartão NÃO move a conta (§D2).
    assert client.get("/api/accounts/acc1").json()["balance"] == 1000

    resposta = client.post(
        "/api/transactions/anticipate",
        json={"workspaceId": "w1", "transactionIds": ["c1"]},
    )
    assert resposta.status_code == 200, resposta.text
    ciclo = reference_month_for_date(today_iso(), 22)
    assert [pagamento["referenceMonth"] for pagamento in resposta.json()["payments"]] == [ciclo]

    linha = _por_id(client, "c1")
    # O `status` do provedor NÃO muda...
    assert linha["status"] == "pending"
    # ...mas a parcela agora está no ciclo da quitação.
    assert reference_month_for_date(linha["date"], 22) == ciclo
    # A fatura foi paga UMA vez, pelo total do ciclo.
    assert client.get("/api/accounts/acc1").json()["balance"] == 700
    pagamentos = client.get("/api/cardStatementPayments?workspaceId=w1").json()
    assert [item["referenceMonth"] for item in pagamentos] == [ciclo]

    # Antecipar de novo NÃO paga o ciclo duas vezes (§D4) e a parcela continua quitada.
    segunda = client.post(
        "/api/transactions/anticipate",
        json={"workspaceId": "w1", "transactionIds": ["c1"]},
    )
    assert segunda.status_code == 200, segunda.text
    assert segunda.json()["payments"] == []
    assert client.get("/api/accounts/acc1").json()["balance"] == 700
# 🧪 [FIM: TESTE - ANTECIPAR PARCELA DE CARTAO PAGA O CICL]
# 🧪 [FIM: TESTE - ANTECIPACAO]

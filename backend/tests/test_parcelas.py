# 🧪 [INÍCIO: TESTE - PARCELAS]
"""CANCELAR e EDITAR parcelas como AÇÃO DE DOMÍNIO (§9/A + Modelo 1 + §50).

`status` e `amount` de lançamento importado são FATOS: o `PUT /api/transactions` recusa com 409.
As ações de domínio são o caminho autorizado — e é o que a tela de Parcelamentos passou a usar.
"""
from __future__ import annotations

from fastapi.testclient import TestClient

from backend.app.domain.dates import today_iso
from backend.app.domain.statements import reference_month_for_date
from backend.tests.conftest import semear_saldo


# 🧪 [INÍCIO: TESTE - ACCOUNT]
def _account(client: TestClient, balance: float = 1000.0) -> None:
    """Cria a conta SEM saldo (o CRUD ignora `balance`) e semeia o valor no SERVIDOR (§F1)."""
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
            "color": "#000000",
            "accountId": "acc1",
        },
    )
    assert resposta.status_code == 201, resposta.text
# 🧪 [FIM: TESTE - CARD]


# 🧪 [INÍCIO: TESTE - PARCELA]
def _parcela(client: TestClient, **campos: object) -> dict:
    payload = {
        "id": "p1",
        "workspaceId": "w1",
        "type": "expense",
        "description": "Curso",
        "amount": 300,
        "date": f"{reference_month_for_date(today_iso(), 22)}-01",
        "categoryId": "cat1",
        "accountId": "acc1",
        "status": "pending",
        "tags": [],
        "isFixed": False,
        "installmentGroup": "g1",
        "installmentNumber": 2,
        "installmentTotal": 3,
        "source": "openfinance",
    }
    payload.update(campos)
    resposta = client.post("/api/transactions", json=payload)
    assert resposta.status_code == 201, resposta.text
    return resposta.json()
# 🧪 [FIM: TESTE - PARCELA]


# 🧪 [INÍCIO: TESTE - POR ID]
def _por_id(client: TestClient, identificador: str) -> dict:
    linhas = client.get("/api/transactions?workspaceId=w1").json()
    return next(linha for linha in linhas if linha["id"] == identificador)
# 🧪 [FIM: TESTE - POR ID]


# 🧪 [INÍCIO: TESTE - CICLO]
def _ciclo() -> str:
    return reference_month_for_date(today_iso(), 22)
# 🧪 [FIM: TESTE - CICLO]


# 🧪 [INÍCIO: TESTE - FATURA]
def _fatura(client: TestClient, referencia: str | None = None) -> dict:
    return client.get(f"/api/statements/card1?referenceMonth={referencia or _ciclo()}").json()
# 🧪 [FIM: TESTE - FATURA]


# 🧪 [INÍCIO: TESTE - CANCELAR PARCELA IMPORTADA TIRA DO CICL]
def test_cancelar_parcela_importada_tira_do_ciclo_e_nao_mexe_no_caixa(client: TestClient) -> None:
    """Cancelar parcela de cartão em aberto: sai da fatura, limite cai, conta intacta."""
    _account(client)
    _card(client)
    _parcela(client, cardId="card1")
    assert _fatura(client)["total"] == 300

    resposta = client.post(
        "/api/transactions/installments/cancel",
        json={"workspaceId": "w1", "transactionIds": ["p1"]},
    )
    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["cancelled"] == 1

    assert _por_id(client, "p1")["status"] == "cancelled"
    # Saiu do ciclo: a fatura recalculou sozinha.
    fatura = _fatura(client)
    assert fatura["total"] == 0
    assert fatura["purchases"] == []
    # Compra de cartão nunca mexe na conta (§D2).
    assert client.get("/api/accounts/acc1").json()["balance"] == 1000
# 🧪 [FIM: TESTE - CANCELAR PARCELA IMPORTADA TIRA DO CICL]


# 🧪 [INÍCIO: TESTE - PARCELA QUITADA NAO PODE SER CANCELADA ]
def test_parcela_quitada_nao_pode_ser_cancelada_nem_editada(client: TestClient) -> None:
    """Parcela paga (sem cartão) e parcela de CICLO PAGO não são alvo de cancelar/editar."""
    _account(client)
    _card(client)
    _parcela(client, id="paga", cardId=None, status="paid", accountId="acc1")
    _parcela(client, id="cartao", cardId="card1")

    # Quita o ciclo do cartão (a parcela do ciclo passa a estar quitada).
    pago = client.post(
        "/api/statements/pay",
        json={"cardId": "card1", "referenceMonth": _ciclo(), "accountId": "acc1", "workspaceId": "w1"},
    )
    assert pago.status_code == 201, pago.text

    for acao in ("cancel", "edit"):
        corpo: dict = {"workspaceId": "w1", "transactionIds": ["paga", "cartao"]}
        if acao == "edit":
            corpo["amount"] = 10
        resposta = client.post(f"/api/transactions/installments/{acao}", json=corpo)
        assert resposta.status_code == 422, f"{acao} deveria recusar: {resposta.text}"

    # Nada mudou: a fatura paga continua com a compra e os status ficaram como estavam.
    assert _por_id(client, "paga")["status"] == "paid"
    assert _por_id(client, "cartao")["status"] == "pending"
    assert _fatura(client)["total"] == 300
    assert _fatura(client)["openAmount"] == 0
# 🧪 [FIM: TESTE - PARCELA QUITADA NAO PODE SER CANCELADA ]


# 🧪 [INÍCIO: TESTE - EDITAR PARCELA IMPORTADA EM ABERTO AJUS]
def test_editar_parcela_importada_em_aberto_ajusta_texto_e_valor(client: TestClient) -> None:
    """Editar parcela em aberto: descrição composta no servidor, valor no ciclo, original (§53) fica."""
    _account(client)
    _card(client)
    _parcela(client, cardId="card1", amount=300)

    resposta = client.post(
        "/api/transactions/installments/edit",
        json={
            "workspaceId": "w1",
            "transactionIds": ["p1"],
            "descriptionBase": "Curso novo",
            "amount": 150,
        },
    )
    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["edited"] == 1

    linha = _por_id(client, "p1")
    assert linha["description"] == "Curso novo - Parcela 2/3"
    assert linha["amount"] == 150
    assert linha["originalDescription"] == "Curso"  # §53: o texto de origem não se reescreve
    assert linha["userEdited"] is True  # o usuário assumiu o título
    # O novo valor entra no ciclo.
    assert _fatura(client)["total"] == 150
# 🧪 [FIM: TESTE - EDITAR PARCELA IMPORTADA EM ABERTO AJUS]


# 🧪 [INÍCIO: TESTE - PARCELA SEM CARTAO EM ABERTO E EDITADA ]
def test_parcela_sem_cartao_em_aberto_e_editada_sem_mexer_no_caixa(client: TestClient) -> None:
    """Sem cartão, editar parcela pendente muda o previsto — e não o saldo."""
    _account(client, balance=0)
    _parcela(client, cardId=None, amount=100)

    resposta = client.post(
        "/api/transactions/installments/edit",
        json={"workspaceId": "w1", "transactionIds": ["p1"], "amount": 250},
    )
    assert resposta.status_code == 200, resposta.text

    assert _por_id(client, "p1")["amount"] == 250
    assert client.get("/api/accounts/acc1").json()["balance"] == 0
# 🧪 [FIM: TESTE - PARCELA SEM CARTAO EM ABERTO E EDITADA ]


# 🧪 [INÍCIO: TESTE - ACOES DE PARCELA VALIDAM PAYLOAD]
def test_acoes_de_parcela_validam_payload(client: TestClient) -> None:
    """Sem ids, sem campo para editar ou valor inválido → 422 (nada é gravado)."""
    _account(client, balance=0)
    _parcela(client, cardId=None)

    vazio = client.post("/api/transactions/installments/cancel", json={"workspaceId": "w1"})
    assert vazio.status_code == 422

    sem_campo = client.post(
        "/api/transactions/installments/edit",
        json={"workspaceId": "w1", "transactionIds": ["p1"]},
    )
    assert sem_campo.status_code == 422

    valor_invalido = client.post(
        "/api/transactions/installments/edit",
        json={"workspaceId": "w1", "transactionIds": ["p1"], "amount": 0},
    )
    assert valor_invalido.status_code == 422
    assert _por_id(client, "p1")["amount"] == 300
# 🧪 [FIM: TESTE - ACOES DE PARCELA VALIDAM PAYLOAD]
# 🧪 [INÍCIO: TESTE - CRIAR PARCELAMENTO A MAO]
def test_criar_parcelamento_de_cartao_usa_o_mesmo_grupo_da_fatura(client: TestClient) -> None:
    """§C/§M3: a compra parcelada A MAO tem o MESMO tratamento da fatura importada.

    Grupo deterministico (`<cartao>|<descricao>|<total>`), datas mes a mes, soma EXATA do total e
    a primeira parcela PAGA / as futuras PENDENTES. Compra de cartao nao tem conta e nao move o
    saldo (§I1/§D2).
    """
    _account(client, balance=1000)
    _card(client)

    criado = client.post(
        "/api/transactions/installments/create",
        json={
            "workspaceId": "w1",
            "type": "expense",
            "description": "TV SAMSUNG",
            "amount": 1000,
            "date": f"{_ciclo()}-01",
            "categoryId": "cat1",
            "accountId": "acc1",
            "cardId": "card1",
            "tags": [],
            "installments": 4,
        },
    )
    assert criado.status_code == 201, criado.text
    corpo = criado.json()
    assert corpo["created"] == 4
    # A MESMA chave da importacao da fatura (deterministica): cartao|descricao|total.
    assert corpo["installmentGroup"] == "card1|tv samsung|4"

    linhas = client.get("/api/transactions?workspaceId=w1").json()
    assert len(linhas) == 4
    linhas.sort(key=lambda linha: linha["installmentNumber"])
    assert [linha["installmentNumber"] for linha in linhas] == [1, 2, 3, 4]
    assert all(linha["installmentTotal"] == 4 for linha in linhas)
    assert all(linha["installmentGroup"] == "card1|tv samsung|4" for linha in linhas)
    assert round(sum(linha["amount"] for linha in linhas), 2) == 1000  # soma EXATA

    datas = [linha["date"] for linha in linhas]
    assert datas == sorted(datas)
    assert len({data[:7] for data in datas}) == 4  # uma por mes

    # A parcela do mes nasce PAGA; as futuras, PENDENTES.
    assert linhas[0]["status"] == "paid"
    assert all(linha["status"] == "pending" for linha in linhas[1:])

    # Compra de CARTAO nao tem conta e NAO move o saldo (§I1/§D2).
    assert all(not (linha.get("accountId") or "") for linha in linhas)
    assert client.get("/api/accounts/acc1").json()["balance"] == 1000
# 🧪 [FIM: TESTE - CRIAR PARCELAMENTO A MAO]


# 🧪 [INÍCIO: TESTE - CRIAR PARCELAMENTO SEM CARTAO]
def test_parcelamento_sem_cartao_movimenta_so_a_parcela_do_mes(client: TestClient) -> None:
    """Sem cartao: a parcela do mes sai do saldo e as futuras ficam PENDENTES (previsto)."""
    _account(client, balance=1000)

    criado = client.post(
        "/api/transactions/installments/create",
        json={
            "workspaceId": "w1",
            "type": "expense",
            "description": "Curso",
            "amount": 300,
            "date": f"{_ciclo()}-01",
            "categoryId": "cat1",
            "accountId": "acc1",
            "installments": 3,
        },
    )
    assert criado.status_code == 201, criado.text
    # Sem cartao o grupo comeca vazio (a chave e' `<cartao>|<descricao>|<total>`).
    assert criado.json()["installmentGroup"] == "|curso|3"

    linhas = client.get("/api/transactions?workspaceId=w1").json()
    assert len(linhas) == 3
    assert round(sum(linha["amount"] for linha in linhas), 2) == 300
    # So' a parcela com data ate' hoje saiu do saldo (100 de 1000).
    assert client.get("/api/accounts/acc1").json()["balance"] == 900
# 🧪 [FIM: TESTE - CRIAR PARCELAMENTO SEM CARTAO]


# 🧪 [INÍCIO: TESTE - CRIAR PARCELAMENTO VALIDA]
def test_criar_parcelamento_valida_quantidade_e_conta_corrente(client: TestClient) -> None:
    """Menos de 2 parcelas, acima do limite ou parcela PAGA fora da conta corrente → 422."""
    _account(client, balance=1000)
    base = {
        "workspaceId": "w1",
        "type": "expense",
        "description": "Curso",
        "amount": 300,
        "date": f"{_ciclo()}-01",
        "categoryId": "cat1",
        "accountId": "acc1",
    }

    uma = client.post("/api/transactions/installments/create", json={**base, "installments": 1})
    assert uma.status_code == 422

    demais = client.post("/api/transactions/installments/create", json={**base, "installments": 99})
    assert demais.status_code == 422

    poupanca = client.post(
        "/api/accounts",
        json={
            "id": "acc2",
            "workspaceId": "w1",
            "name": "Poupanca",
            "institution": "Banco",
            "type": "savings",
            "color": "#000000",
            "icon": "wallet",
            "currency": "BRL",
        },
    )
    assert poupanca.status_code == 201, poupanca.text

    fora_da_corrente = client.post(
        "/api/transactions/installments/create",
        json={**base, "accountId": "acc2", "installments": 3},
    )
    assert fora_da_corrente.status_code == 422  # §59

    # NADA foi gravado em nenhuma das recusas.
    assert client.get("/api/transactions?workspaceId=w1").json() == []
# 🧪 [FIM: TESTE - CRIAR PARCELAMENTO VALIDA]
# 🧪 [FIM: TESTE - PARCELAS]

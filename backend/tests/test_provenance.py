"""§50: dado importado e FATO — so o titulo e a categorizacao se alteram.

Vale no Pessoal e na Empresa: o extrato e o extrato. A trava e o que permite reprocessar
lancamentos antigos (pareamento, deduplicacao, reaplicacao de regras) sem reescrever a
historia nem desfazer a escolha do usuario.
"""
from __future__ import annotations

from types import SimpleNamespace

from fastapi.testclient import TestClient

from backend.app.domain.provenance import fact_changes, is_imported, mark_user_edited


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


def _create_transaction(
    client: TestClient,
    tx_id: str,
    *,
    source: str,
    amount: float = 100,
    account: str = "acc1",
    description: str = "Compra",
) -> dict:
    response = client.post(
        "/api/transactions",
        json={
            "id": tx_id,
            "workspaceId": "w1",
            "type": "expense",
            "description": description,
            "amount": amount,
            "date": "2026-07-01",
            "categoryId": "cat1",
            "accountId": account,
            "status": "paid",
            "tags": [],
            "isFixed": False,
            "source": source,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def test_fato_importado_nao_pode_ser_reescrito(client: TestClient) -> None:
    """Valor, data, tipo, conta e situacao de um lancamento do extrato nao se alteram."""
    _create_account(client)
    _create_transaction(client, "tx1", source="ofx")

    for mudanca in (
        {"amount": 999},
        {"date": "2026-08-02"},
        {"type": "income"},
        {"accountId": "acc2"},
        {"status": "pending"},
    ):
        resposta = client.put("/api/transactions/tx1", json=mudanca)
        assert resposta.status_code == 409, f"{mudanca} deveria ser recusado: {resposta.text}"

    atual = next(item for item in client.get("/api/transactions").json() if item["id"] == "tx1")
    assert atual["amount"] == 100.0
    assert atual["date"] == "2026-07-01"
    assert atual["type"] == "expense"
    assert atual["status"] == "paid"
    # A recusa vem ANTES de mexer no saldo: nada ficou pela metade.
    saldos = {item["id"]: item["balance"] for item in client.get("/api/accounts").json()}
    assert saldos["acc1"] == 900.0


def test_titulo_e_categoria_sao_editaveis_e_marcam_o_lancamento(client: TestClient) -> None:
    """O que e do usuario — titulo e categoria — passa, e o lancamento fica marcado."""
    _create_account(client)
    _create_transaction(client, "tx2", source="openfinance")

    resposta = client.put(
        "/api/transactions/tx2",
        json={"description": "Padaria da esquina", "categoryId": "catPadaria"},
    )
    assert resposta.status_code == 200, resposta.text
    salvo = resposta.json()
    assert salvo["description"] == "Padaria da esquina"
    assert salvo["categoryId"] == "catPadaria"
    assert salvo["categorySource"] == "manual"  # §45: a escolha do usuario prevalece
    assert salvo["userEdited"] is True  # §50: reprocesso nao sobrescreve mais


def test_lancamento_manual_continua_livre(client: TestClient) -> None:
    """A trava vale para IMPORTADO: o que o usuario digitou ele corrige quando quiser."""
    _create_account(client)
    _create_transaction(client, "tx3", source="manual")

    resposta = client.put("/api/transactions/tx3", json={"amount": 250, "date": "2026-07-15"})
    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["amount"] == 250.0
    # O saldo acompanha a correcao (conta `app`): 1000 - 250.
    saldos = {item["id"]: item["balance"] for item in client.get("/api/accounts").json()}
    assert saldos["acc1"] == 750.0


def test_origens_geradas_pelo_app_nao_sao_importacao() -> None:
    """`recurrence`, `receivable` e `profit` sao do app; o resto veio de fora."""
    for source in ("manual", "recurrence", "receivable", "profit"):
        assert is_imported(SimpleNamespace(source=source, tags=[])) is False
    for source in ("ofx", "csv", "xlsx", "pdf", "mercadopago", "openfinance"):
        assert is_imported(SimpleNamespace(source=source, tags=[])) is True
    # Compatibilidade: registro anterior a coluna `source` vinha com a tag `importado`.
    assert is_imported(SimpleNamespace(source="", tags=["importado"])) is True


def test_ausencia_de_valor_nao_e_mudanca_de_fato() -> None:
    """`None` e `""` significam a mesma coisa: a tela nao pode virar falso positivo."""
    row = SimpleNamespace(amount=100, accountId="a1", toAccountId=None, cardId="")
    assert fact_changes(row, {"amount": 100, "accountId": "a1"}) == []
    assert fact_changes(row, {"toAccountId": "", "cardId": None}) == []
    assert fact_changes(row, {"amount": 101}) == ["amount"]


def test_marcar_autoria_so_quando_mexeu_no_que_e_dele() -> None:
    """Mexer num fato nao marca autoria; mexer no titulo/categoria, sim."""
    row = SimpleNamespace(userEdited=False)
    assert mark_user_edited(row, {"amount": 10}) is False
    assert row.userEdited is False
    assert mark_user_edited(row, {"description": "Novo titulo"}) is True
    assert row.userEdited is True


def test_renomear_preserva_o_nome_original(client: TestClient) -> None:
    """§53: o titulo pode ser reescrito; o NOME ORIGINAL fica guardado para o "Restaurar"."""
    _create_account(client)
    _create_transaction(client, "tx4", source="ofx", description="COMPRA CARTAO XYZ 123")

    resposta = client.put("/api/transactions/tx4", json={"description": "Padaria da esquina"})
    assert resposta.status_code == 200, resposta.text
    salvo = resposta.json()
    assert salvo["description"] == "Padaria da esquina"
    # O texto que veio do provedor continua intacto — e por ele que a tela mostra de onde veio.
    assert salvo["originalDescription"] == "COMPRA CARTAO XYZ 123"


def test_nome_original_do_lancamento_digitado_e_o_titulo(client: TestClient) -> None:
    """No lancamento manual o "original" e o titulo digitado (nao existe provedor)."""
    _create_account(client)
    criado = _create_transaction(client, "tx5", source="manual", description="Aluguel")

    assert criado["originalDescription"] == "Aluguel"


def test_tentar_reescrever_o_nome_original_e_recusado(client: TestClient) -> None:
    """O nome original e fato: um PUT que tente troca-lo recebe 409 (§50 + §53)."""
    _create_account(client)
    _create_transaction(client, "tx6", source="openfinance", description="PIX RECEBIDO JOAO")

    resposta = client.put("/api/transactions/tx6", json={"originalDescription": "outra coisa"})
    assert resposta.status_code == 409, resposta.text
    assert "originalDescription" in resposta.text

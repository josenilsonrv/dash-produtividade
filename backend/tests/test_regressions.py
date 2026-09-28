# 🧪 [INÍCIO: TESTE - REGRESSIONS]
"""Testes de REGRESSAO dos bugs encontrados na auditoria.

Cada caso aqui corresponde a um defeito real, encontrado escrevendo um teste que tentava
prova-lo. Se algum voltar, o teste quebra.
"""
from __future__ import annotations

from fastapi.testclient import TestClient

from backend.tests.conftest import semear_saldo


# 🧪 [INÍCIO: TESTE - ACCOUNT]
def _account(client: TestClient, account_id: str = "acc1", balance: float = 1000) -> None:
    """Cria a conta SEM saldo (o CRUD ignora `balance`) e semeia o valor no SERVIDOR (§F1)."""
    response = client.post(
        "/api/accounts",
        json={"id": account_id, "workspaceId": "w1", "name": "Conta"},
    )
    assert response.status_code == 201, response.text
    semear_saldo(account_id, balance)
# 🧪 [FIM: TESTE - ACCOUNT]


# 🧪 [INÍCIO: TESTE - CRIAR TRANSACAO SEM STATUS EXPLICITO DE]
def test_criar_transacao_sem_status_explicito_deve_ajustar_o_saldo(client: TestClient) -> None:
    """SUSPEITA: sem `status` no payload a linha nasce `paid` (default da coluna), mas o
    efeito no saldo usava o payload — entao o saldo nao mudava e o registro dizia pago."""
    _account(client, "acc1", 1000)

    created = client.post(
        "/api/transactions",
        json={
            "type": "expense",
            "description": "Compra",
            "amount": 100,
            "date": "2025-01-10",
            "accountId": "acc1",
            "tags": [],
        },
    )
    assert created.status_code == 201, created.text
    assert created.json()["status"] == "paid"
    assert client.get("/api/accounts/acc1").json()["balance"] == 900
# 🧪 [FIM: TESTE - CRIAR TRANSACAO SEM STATUS EXPLICITO DE]


# 🧪 [INÍCIO: TESTE - PUT COM NULL EM COLUNA OBRIGATORIA E IG]
def test_put_com_null_em_coluna_obrigatoria_e_ignorado(client: TestClient) -> None:
    """BUG CORRIGIDO: `null` num campo OBRIGATORIO estourava no banco (resposta 500). Agora
    e tratado como "nao informado" (mantem o valor atual), e campo OPCIONAL ainda pode ser
    limpo com `null`.

    O `balance` aqui tambem nao muda — mas por um motivo ainda mais forte (§F1): ele e do
    SERVIDOR e nem entra no payload aceito.
    """
    _account(client, "acc1", 1000)

    response = client.put("/api/accounts/acc1", json={"balance": None, "name": "Apelido"})
    assert response.status_code == 200, response.text
    assert response.json()["balance"] == 1000  # nao virou null (e o campo e do servidor)
    assert response.json()["name"] == "Apelido"  # o resto do payload foi aplicado

    # `notes` e opcional: `null` continua servindo para limpar.
    created = client.post(
        "/api/transactions",
        json={
            "type": "expense",
            "description": "Compra",
            "amount": 10,
            "date": "2025-01-10",
            "accountId": "acc1",
            "status": "pending",
            "tags": [],
            "notes": "observacao",
        },
    ).json()
    assert created["notes"] == "observacao"

    limpo = client.put(f"/api/transactions/{created['id']}", json={"notes": None})
    assert limpo.status_code == 200, limpo.text
    assert limpo.json()["notes"] is None
# 🧪 [FIM: TESTE - PUT COM NULL EM COLUNA OBRIGATORIA E IG]


# 🧪 [INÍCIO: TESTE - POST COM ID NULL GERA O ID]
def test_post_com_id_null_gera_o_id(client: TestClient) -> None:
    """BUG CORRIGIDO: `id: null` passava na validacao e estourava na insercao (500)."""
    response = client.post("/api/accounts", json={"id": None, "name": "Conta"})
    assert response.status_code == 201, f"devolveu {response.status_code}: {response.text}"
    assert response.json()["id"]
# 🧪 [FIM: TESTE - POST COM ID NULL GERA O ID]


# 🧪 [INÍCIO: TESTE - PAGAR A MESMA FATURA DUAS VEZES NAO DEV]
def test_pagar_a_mesma_fatura_duas_vezes_nao_deve_debitar_de_novo(client: TestClient) -> None:
    """SUSPEITA: sem compras pendentes no ciclo, o segundo pagamento ainda debita a conta."""
    _account(client, "acc1", 1000)
    assert (
        client.post(
            "/api/cards",
            json={"id": "card1", "workspaceId": "w1", "name": "Cartao", "closingDay": 22, "dueDay": 5, "accountId": "acc1"},
        ).status_code
        == 201
    )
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

    primeiro = client.post(
        "/api/statements/pay",
        json={"cardId": "card1", "referenceMonth": "2025-01", "accountId": "acc1", "workspaceId": "w1"},
    )
    assert primeiro.status_code == 201
    assert primeiro.json()["purchasesPaid"] == 1
    assert client.get("/api/accounts/acc1").json()["balance"] == 900

    # §D4: pagar o mesmo ciclo de novo e 409 (idempotencia), com a conta intacta.
    segundo = client.post(
        "/api/statements/pay",
        json={"cardId": "card1", "referenceMonth": "2025-01", "accountId": "acc1", "workspaceId": "w1"},
    )
    assert segundo.status_code == 409
    # Nada novo a pagar -> a conta nao pode ser debitada de novo.
    assert client.get("/api/accounts/acc1").json()["balance"] == 900
# 🧪 [FIM: TESTE - PAGAR A MESMA FATURA DUAS VEZES NAO DEV]



# 🧪 [INÍCIO: TESTE - LINHA COM TAGS NULL NAO PODE QUEBRAR O ]
def test_linha_com_tags_null_nao_pode_quebrar_o_contrato(client: TestClient) -> None:
    """BUG CORRIGIDO: `tags: null` era gravado como o literal JSON `null` (o SQLAlchemy nao
    converte em NULL do SQL) e a API devolvia `tags: null` — violando o contrato
    `tags: string[]`. No caminho de importacao isso passava batido porque ele montava o
    registro sem a mesma validacao do CRUD generico."""
    items = [
        {
            "type": "expense",
            "description": "Boa",
            "amount": 10,
            "date": "2025-01-10",
            "accountId": "acc1",
            "status": "paid",
            "tags": [],
        },
        {
            "type": "expense",
            "description": "Sem tags",
            "amount": 20,
            "date": "2025-01-11",
            "accountId": "acc1",
            "status": "paid",
            "tags": None,
        },
    ]

    response = client.post(
        "/api/imports",
        json={"workspaceId": "w1", "items": items, "meta": {"file": "x.csv", "format": "CSV"}},
    )
    assert response.status_code == 201, f"devolveu {response.status_code}: {response.text}"
    assert response.json()["errors"] == 0

    transacoes = client.get("/api/transactions?workspaceId=w1").json()
    assert len(transacoes) == 2
    assert all(isinstance(t["tags"], list) for t in transacoes), [
        t["tags"] for t in transacoes
    ]

    # O caminho do CRUD generico tambem precisa normalizar.
    criada = client.post(
        "/api/accounts",
        json={"id": "acc1", "workspaceId": "w1", "name": "Conta", "balance": 0},
    )
    assert criada.status_code == 201
    categoria = client.post("/api/categories", json={"id": "c1", "name": "Geral", "subcategories": None})
    assert categoria.status_code == 201, categoria.text
    assert isinstance(categoria.json()["subcategories"], list)
# 🧪 [FIM: TESTE - LINHA COM TAGS NULL NAO PODE QUEBRAR O ]


# 🧪 [INÍCIO: TESTE - DEDUP DE IMPORTACAO NAO CRUZA WORKSPACE]
def test_dedup_de_importacao_nao_cruza_workspaces(client: TestClient) -> None:
    """Se o FITID/ID externo de OUTRO workspace contasse como duplicata, importar o mesmo
    extrato na segunda empresa descartaria tudo (perda de dados)."""
    item = {
        "type": "expense",
        "description": "Cafe",
        "amount": 10,
        "date": "2025-01-10",
        "accountId": "acc1",
        "status": "paid",
        "tags": [],
        "fitid": "FIT-1",
        "externalId": "EXT-1",
    }

    primeira = client.post(
        "/api/imports", json={"workspaceId": "w1", "items": [item], "meta": {"file": "a.ofx", "format": "OFX"}}
    ).json()
    assert primeira["imported"] == 1

    segunda = client.post(
        "/api/imports", json={"workspaceId": "w2", "items": [item], "meta": {"file": "a.ofx", "format": "OFX"}}
    ).json()
    assert segunda["imported"] == 1, "o mesmo extrato em outra empresa deve entrar"
    assert segunda["duplicates"] == 0

    terceira = client.post(
        "/api/imports", json={"workspaceId": "w1", "items": [item], "meta": {"file": "a.ofx", "format": "OFX"}}
    ).json()
    assert terceira["imported"] == 0
    assert terceira["duplicates"] == 1, "dentro do MESMO workspace continua duplicata"
# 🧪 [FIM: TESTE - DEDUP DE IMPORTACAO NAO CRUZA WORKSPACE]
# 🧪 [FIM: TESTE - REGRESSIONS]

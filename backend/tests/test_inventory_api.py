# 🧪 [INÍCIO: TESTE - INVENTORY_API]
"""§54: a acao que grava o lancamento de uma movimentacao de estoque.

Compra = custo, venda = receita, perda/ajuste = nada. E idempotente pela chave da movimentacao.
"""
from __future__ import annotations

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from backend.app.models import (
    Account,
    Category,
    InventoryMovement,
    InventoryProduct,
    Transaction,
    UserProfile,
)


# 🧪 [INÍCIO: TESTE - PREPARAR]
def _preparar(db: Session, *, tipo: str, quantity: float = 10, notes: str = "") -> None:
    db.add(
        Account(
            id="acc1",
            workspaceId="w1",
            name="Conta Corrente",
            institution="Nubank",
            type="checking",
            balance=1000,
            color="#8b5cf6",
            icon="wallet",
            currency="BRL",
        )
    )
    db.add(
        InventoryProduct(
            id="prod1",
            workspaceId="w1",
            name="Camiseta",
            sku="CAM1",
            category="Vestuario",
            cost=50,
            price=100,
            quantity=0,
            minStock=0,
        )
    )
    db.add(
        InventoryMovement(
            id="mov1",
            workspaceId="w1",
            productId="prod1",
            type=tipo,
            quantity=quantity,
            date="2026-09-10",
            notes=notes,
        )
    )
    db.flush()
# 🧪 [FIM: TESTE - PREPARAR]


# 🧪 [INÍCIO: TESTE - TEST COMPRA DE ESTOQUE VIRA CUSTO E AJUSTA O]
def test_compra_de_estoque_vira_custo_e_ajusta_o_saldo(client: TestClient, db_session: Session) -> None:
    """Entrada: saiu dinheiro para um fornecedor fora do sistema -> custo de aquisicao."""
    _preparar(db_session, tipo="in", quantity=10)

    resposta = client.post(
        "/api/transactions/from-inventory/mov1",
        json={"accountId": "acc1", "categoryId": "catEstoque"},
    )

    assert resposta.status_code == 200, resposta.text
    corpo = resposta.json()
    assert corpo["created"] is True
    assert corpo["transaction"]["type"] == "expense"
    assert corpo["transaction"]["amount"] == 500.0
    assert corpo["transaction"]["source"] == "stock"
    # O lancamento e REAL: mexe no saldo (conta `app`).
    saldos = {item["id"]: item["balance"] for item in client.get("/api/accounts").json()}
    assert saldos["acc1"] == 500.0
# 🧪 [FIM: TESTE - TEST COMPRA DE ESTOQUE VIRA CUSTO E AJUSTA O]


# 🧪 [INÍCIO: TESTE - TEST REGISTRAR DUAS VEZES NAO DUPLICA]
def test_registrar_duas_vezes_nao_duplica(client: TestClient, db_session: Session) -> None:
    """Idempotencia: a chave e a movimentacao de estoque."""
    _preparar(db_session, tipo="out", quantity=4)

    primeira = client.post(
        "/api/transactions/from-inventory/mov1",
        json={"accountId": "acc1", "categoryId": "catEstoque"},
    ).json()
    segunda = client.post(
        "/api/transactions/from-inventory/mov1",
        json={"accountId": "acc1", "categoryId": "catEstoque"},
    ).json()

    assert primeira["created"] is True
    assert primeira["transaction"]["type"] == "income"  # venda
    assert primeira["transaction"]["amount"] == 400.0
    assert segunda["created"] is False
    assert segunda["reason"] == "ja_lancado"
    assert segunda["transaction"]["id"] == primeira["transaction"]["id"]
    assert len(client.get("/api/transactions").json()) == 1
# 🧪 [FIM: TESTE - TEST REGISTRAR DUAS VEZES NAO DUPLICA]


# 🧪 [INÍCIO: TESTE - TEST MOVIMENTO SEM DINHEIRO NAO GERA LANCAME]
def test_movimento_sem_dinheiro_nao_gera_lancamento(client: TestClient, db_session: Session) -> None:
    """Perda de estoque muda a QUANTIDADE, nao o caixa: nada de lancamento fantasma."""
    _preparar(db_session, tipo="out", quantity=3, notes="perda")

    corpo = client.post(
        "/api/transactions/from-inventory/mov1",
        json={"accountId": "acc1", "categoryId": "catEstoque"},
    ).json()

    assert corpo["created"] is False
    assert corpo["reason"] == "movimento_sem_dinheiro"
    assert corpo["transaction"] is None
    assert client.get("/api/transactions").json() == []
    # E o saldo continua intocado.
    saldos = {item["id"]: item["balance"] for item in client.get("/api/accounts").json()}
    assert saldos["acc1"] == 1000.0
# 🧪 [FIM: TESTE - TEST MOVIMENTO SEM DINHEIRO NAO GERA LANCAME]


# 🧪 [INÍCIO: TESTE - TEST MOVIMENTACAO INEXISTENTE RESPONDE 404]
def test_movimentacao_inexistente_responde_404(client: TestClient) -> None:
    resposta = client.post(
        "/api/transactions/from-inventory/naoExiste",
        json={"accountId": "acc1", "categoryId": "catEstoque"},
    )
    assert resposta.status_code == 404
# 🧪 [FIM: TESTE - TEST MOVIMENTACAO INEXISTENTE RESPONDE 404]


# 🧪 [INÍCIO: TESTE - TEST MOVIMENTACAO SEM PRODUTO RESPONDE 422]
def test_movimentacao_sem_produto_responde_422(client: TestClient, db_session: Session) -> None:
    """Sem produto nao ha valor a lancar — melhor recusar do que gravar zero."""
    _preparar(db_session, tipo="in")
    db_session.query(InventoryMovement).filter(InventoryMovement.id == "mov1").update(
        {"productId": "semProduto"}
    )
    db_session.flush()

    resposta = client.post(
        "/api/transactions/from-inventory/mov1",
        json={"accountId": "acc1", "categoryId": "catEstoque"},
    )
    assert resposta.status_code == 422
# 🧪 [FIM: TESTE - TEST MOVIMENTACAO SEM PRODUTO RESPONDE 422]


# 🧪 [INÍCIO: TESTE - TEST LANCAMENTO GERADO FICA MARCADO COMO INT]
def test_lancamento_gerado_fica_marcado_como_interno(client: TestClient, db_session: Session) -> None:
    """`stock` e fonte do PROPRIO app: cai fora da trava de dado importado (§50)."""
    _preparar(db_session, tipo="in", quantity=1)
    criado = client.post(
        "/api/transactions/from-inventory/mov1",
        json={"accountId": "acc1", "categoryId": "catEstoque"},
    ).json()["transaction"]

    # Reclassificar e permitido: nao e um fato do extrato, e sim um lancamento que o app calculou.
    ajuste = client.put(
        f"/api/transactions/{criado['id']}", json={"categoryId": "catOutra"}
    )
    assert ajuste.status_code == 200, ajuste.text
    assert db_session.get(Transaction, criado["id"]).categoryId == "catOutra"
# 🧪 [FIM: TESTE - TEST LANCAMENTO GERADO FICA MARCADO COMO INT]


# 🧪 [INÍCIO: TESTE - TEST CONTA PADRAO USADA QUANDO ACCOUNT NAO V]
def test_conta_padrao_usada_quando_account_nao_vem(client: TestClient, db_session: Session) -> None:
    """§48/R2: sem `accountId`, cai na conta padrao do perfil."""
    _preparar(db_session, tipo="in", quantity=1)
    db_session.add(UserProfile(id="profile", defaultAccountId="acc1"))
    db_session.flush()

    corpo = client.post("/api/transactions/from-inventory/mov1", json={}).json()

    assert corpo["created"] is True
    assert corpo["transaction"]["accountId"] == "acc1"
# 🧪 [FIM: TESTE - TEST CONTA PADRAO USADA QUANDO ACCOUNT NAO V]


# 🧪 [INÍCIO: TESTE - TEST CATEGORIA DE SISTEMA CRIADA E USADA]
def test_categoria_de_sistema_criada_e_usada(client: TestClient, db_session: Session) -> None:
    """R2: sem `categoryId`, usa a categoria de sistema "Estoque" (criada na primeira vez)."""
    _preparar(db_session, tipo="in", quantity=1)
    db_session.add(UserProfile(id="profile", defaultAccountId="acc1"))
    db_session.flush()

    corpo = client.post("/api/transactions/from-inventory/mov1", json={}).json()

    categoria = db_session.query(Category).filter(Category.categoryKey == "estoque").one()
    assert corpo["transaction"]["categoryId"] == categoria.id
    # Idempotente: a categoria nao se multiplica.
    assert db_session.query(Category).filter(Category.categoryKey == "estoque").count() == 1
# 🧪 [FIM: TESTE - TEST CATEGORIA DE SISTEMA CRIADA E USADA]


# 🧪 [INÍCIO: TESTE - TEST SEM CONTA PADRAO RESPONDE 422]
def test_sem_conta_padrao_responde_422(client: TestClient, db_session: Session) -> None:
    """Sem conta informada e sem conta padrao, recusa com mensagem clara — nao inventa destino."""
    _preparar(db_session, tipo="in", quantity=1)

    resposta = client.post("/api/transactions/from-inventory/mov1", json={})

    assert resposta.status_code == 422
    assert "conta" in resposta.json()["detail"].lower()
# 🧪 [FIM: TESTE - TEST SEM CONTA PADRAO RESPONDE 422]


# 🧪 [INÍCIO: TESTE - TEST MOVIMENTO SEM DINHEIRO NAO CRIA CATEGOR]
def test_movimento_sem_dinheiro_nao_cria_categoria(
    client: TestClient, db_session: Session
) -> None:
    """Perda/ajuste nem cria a categoria de sistema: nao ha lancamento para receber."""
    _preparar(db_session, tipo="out", quantity=2, notes="perda")
    db_session.add(UserProfile(id="profile", defaultAccountId="acc1"))
    db_session.flush()

    corpo = client.post("/api/transactions/from-inventory/mov1", json={}).json()

    assert corpo["reason"] == "movimento_sem_dinheiro"
    assert db_session.query(Category).filter(Category.categoryKey == "estoque").count() == 0
# 🧪 [FIM: TESTE - TEST MOVIMENTO SEM DINHEIRO NAO CRIA CATEGOR]


# 🧪 [INÍCIO: TESTE - ADICIONAR MOVIMENTO]
def _adicionar_movimento(db: Session, movement_id: str, *, tipo: str, quantity: float, notes: str = "") -> None:
    db.add(
        InventoryMovement(
            id=movement_id,
            workspaceId="w1",
            productId="prod1",
            type=tipo,
            quantity=quantity,
            date="2026-09-11",
            notes=notes,
        )
    )
    db.flush()
# 🧪 [FIM: TESTE - ADICIONAR MOVIMENTO]


# 🧪 [INÍCIO: TESTE - TEST PREVIA DO LOTE NAO GRAVA]
def test_previa_do_lote_nao_grava(client: TestClient, db_session: Session) -> None:
    """R2: a previa devolve o resumo sem criar lancamento, sem tocar o saldo e sem gravar categoria."""
    _preparar(db_session, tipo="in", quantity=10)
    db_session.add(UserProfile(id="profile", defaultAccountId="acc1"))
    db_session.flush()

    corpo = client.post("/api/inventory/movements/financeiro/lote", json={"preview": True}).json()

    assert corpo["preview"] is True
    assert corpo["quantidade"] == 1
    assert corpo["totalPorNatureza"] == {"expense": 500.0}
    assert client.get("/api/transactions").json() == []
    assert db_session.query(Category).filter(Category.categoryKey == "estoque").count() == 0
    saldos = {item["id"]: item["balance"] for item in client.get("/api/accounts").json()}
    assert saldos["acc1"] == 1000.0
# 🧪 [FIM: TESTE - TEST PREVIA DO LOTE NAO GRAVA]


# 🧪 [INÍCIO: TESTE - TEST LOTE IDEMPOTENTE NAO DUPLICA]
def test_lote_idempotente_nao_duplica(client: TestClient, db_session: Session) -> None:
    """R2: gravar o lote duas vezes nao duplica (chave `estoque:<id>`)."""
    _preparar(db_session, tipo="in", quantity=10)
    _adicionar_movimento(db_session, "mov2", tipo="out", quantity=3)
    db_session.add(UserProfile(id="profile", defaultAccountId="acc1"))
    db_session.flush()

    primeira = client.post("/api/inventory/movements/financeiro/lote", json={"preview": False}).json()
    segunda = client.post("/api/inventory/movements/financeiro/lote", json={"preview": False}).json()

    assert primeira["quantidade"] == 2
    assert primeira["totalPorNatureza"] == {"expense": 500.0, "income": 300.0}
    assert segunda["quantidade"] == 0
    assert len(client.get("/api/transactions").json()) == 2
# 🧪 [FIM: TESTE - TEST LOTE IDEMPOTENTE NAO DUPLICA]


# 🧪 [INÍCIO: TESTE - TEST LOTE DEIXA PERDA DE FORA]
def test_lote_deixa_perda_de_fora(client: TestClient, db_session: Session) -> None:
    """Perda nao mexe no dinheiro: fica fora do lote (nem entra na contagem)."""
    _preparar(db_session, tipo="in", quantity=10)
    _adicionar_movimento(db_session, "mov2", tipo="out", quantity=5, notes="perda")
    db_session.add(UserProfile(id="profile", defaultAccountId="acc1"))
    db_session.flush()

    corpo = client.post("/api/inventory/movements/financeiro/lote", json={"preview": True}).json()

    assert corpo["quantidade"] == 1
    assert [item["externalId"] for item in corpo["itens"]] == ["estoque:mov1"]
# 🧪 [FIM: TESTE - TEST LOTE DEIXA PERDA DE FORA]


# 🧪 [INÍCIO: TESTE - TEST LOTE SEM CONTA PADRAO RESPONDE 422]
def test_lote_sem_conta_padrao_responde_422(client: TestClient, db_session: Session) -> None:
    """Sem conta informada e sem conta padrao, o lote recusa — nada e gravado."""
    _preparar(db_session, tipo="in", quantity=10)

    resposta = client.post("/api/inventory/movements/financeiro/lote", json={"preview": False})

    assert resposta.status_code == 422
    assert client.get("/api/transactions").json() == []
# 🧪 [FIM: TESTE - TEST LOTE SEM CONTA PADRAO RESPONDE 422]
# 🧪 [FIM: TESTE - INVENTORY_API]

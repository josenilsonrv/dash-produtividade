"""Regras de categorizacao persistente (§45): criar/reaplicar, rename e cascata.

Cobre o que a tela promete ao usuario: categorizar UMA vez e a regra valer para o
historico e para as proximas sincronizacoes — sem nunca sobrescrever a escolha manual.
"""
from __future__ import annotations

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from backend.app.domain.categorization import registrar_aliases
from backend.app.models import Budget, Category, CategoryRule, Transaction, Workspace


def _seed(db: Session, *, categoria_source: str = "keyword") -> None:
    db.add(Workspace(id="w1", name="Pessoal", type="personal", userId=None))
    for cid, nome in (("cat1", "Transporte"), ("cat2", "Alimentação")):
        db.add(
            Category(
                id=cid,
                userId=None,
                name=nome,
                icon="car",
                color="#6366f1",
                type="expense",
                subcategories=[],
            )
        )
    db.add(
        Transaction(
            id="t1",
            workspaceId="w1",
            type="expense",
            description="Uber do Brasil",
            amount=30,
            date="2026-07-01",
            categoryId="cat2",
            accountId="acc1",
            status="paid",
            tags=[],
            isFixed=False,
            categorySource=categoria_source,
            counterparties=[
                {
                    "kind": "merchant",
                    "name": "Uber do Brasil",
                    "source": "mercadopago",
                    "confidence": "high",
                }
            ],
        )
    )
    db.commit()


def _criar_regra(client: TestClient, **overrides: object) -> object:
    payload: dict[str, object] = {
        "kind": "merchant",
        "pattern": "Uber do Brasil",
        "categoryId": "cat1",
        "type": "expense",
        "source": "",
        "applyNow": True,
    }
    payload.update(overrides)
    return client.post("/api/categoryRules", json=payload)


def test_registrar_aliases_aprende_a_variante_e_persiste(db_session: Session) -> None:
    """O match melhora com o tempo: a variante vista fica guardada na regra (§45)."""
    db_session.add(
        CategoryRule(
            id="r1",
            userId=None,
            kind="merchant",
            pattern="Uber do Brasil",
            matchKey="uber do brasil",
            aliases=[],
            categoryId="cat1",
            type="expense",
            source="",
            active=True,
            createdAt="",
            updatedAt="",
        )
    )
    db_session.commit()

    regra = {"id": "r1", "kind": "merchant", "matchKey": "uber do brasil", "aliases": []}
    fator = [{"kind": "merchant", "name": "UBER *TRIP BRASIL"}]

    assert registrar_aliases(db_session, regra, fator) is True
    assert regra["aliases"] == ["uber trip brasil"]
    assert db_session.get(CategoryRule, "r1").aliases == ["uber trip brasil"]

    # Idempotente: rodar de novo com a mesma legenda nao muda nada.
    assert registrar_aliases(db_session, regra, fator) is False

    # Fator de OUTRO tipo nao entra no alias (a instituicao nao polui a regra de loja).
    assert registrar_aliases(db_session, regra, [{"kind": "institution", "name": "Nubank"}]) is False


def test_criar_regra_reclassifica_o_historico(client: TestClient, db_session: Session) -> None:
    _seed(db_session)

    resposta = _criar_regra(client)

    assert resposta.status_code == 201, resposta.text
    dados = resposta.json()
    assert dados["created"] is True
    assert dados["applied"] == 1
    assert dados["rule"]["matchKey"] == "uber do brasil"

    lancamento = client.get("/api/transactions").json()[0]
    assert lancamento["categoryId"] == "cat1"
    assert lancamento["categorySource"] == "rule"


def test_apply_now_nao_sobrescreve_categoria_manual(
    client: TestClient, db_session: Session
) -> None:
    _seed(db_session, categoria_source="manual")

    resposta = _criar_regra(client)

    assert resposta.json()["applied"] == 0
    assert client.get("/api/transactions").json()[0]["categoryId"] == "cat2"


def test_regra_repetida_apenas_aponta_para_a_nova_categoria(
    client: TestClient, db_session: Session
) -> None:
    _seed(db_session)

    _criar_regra(client)
    segunda = _criar_regra(client, categoryId="cat2")

    assert segunda.json()["created"] is False
    regras = client.get("/api/categoryRules").json()
    assert len(regras) == 1
    assert regras[0]["categoryId"] == "cat2"


def test_renomear_categoria_mantem_a_regra_no_mesmo_id(
    client: TestClient, db_session: Session
) -> None:
    """Renomear nao deixa "nome anterior" persistido: a regra aponta para o categoryId."""
    _seed(db_session)
    _criar_regra(client)

    resposta = client.put("/api/categories/cat1", json={"name": "Mobilidade"})

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["name"] == "Mobilidade"
    regra = client.get("/api/categoryRules").json()[0]
    assert regra["categoryId"] == "cat1"
    assert regra["pattern"] == "Uber do Brasil"


def test_excluir_categoria_remove_regras_e_orcamentos(
    client: TestClient, db_session: Session
) -> None:
    _seed(db_session)
    db_session.add(
        Budget(id="b1", workspaceId="w1", categoryId="cat1", amount=100, period="monthly")
    )
    db_session.commit()
    _criar_regra(client)

    resposta = client.delete("/api/categories/cat1")

    assert resposta.status_code == 200, resposta.text
    cascata = resposta.json()["cascade"]
    assert cascata["categoryRules"] == 1
    assert cascata["budgets"] == 1
    assert cascata["transactions"] == 1

    assert client.get("/api/categoryRules").json() == []
    assert client.get("/api/budgets").json() == []
    assert client.get("/api/transactions").json()[0]["categoryId"] == ""
    assert [item["id"] for item in client.get("/api/categories").json()] == ["cat2"]


def test_regra_sem_categoria_valida_e_recusada(client: TestClient, db_session: Session) -> None:
    _seed(db_session)

    resposta = _criar_regra(client, categoryId="inexistente")

    assert resposta.status_code == 422, resposta.text


def test_regra_de_outro_usuario_nao_pode_ser_excluida(
    client: TestClient, db_session: Session
) -> None:
    db_session.add(
        CategoryRule(
            id="r1",
            userId="user-a",
            kind="merchant",
            pattern="Uber",
            matchKey="uber",
            aliases=[],
            categoryId="cat1",
            type="expense",
            source="",
            active=True,
            createdAt="",
            updatedAt="",
        )
    )
    db_session.commit()

    resposta = client.delete("/api/categoryRules/r1", headers={"X-User-Id": "user-b"})

    assert resposta.status_code == 403, resposta.text

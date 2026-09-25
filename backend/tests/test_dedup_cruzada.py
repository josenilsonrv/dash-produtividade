# 🧪 [INÍCIO: TESTE - DEDUP_CRUZADA]
"""§R4: deduplicacao CRUZADA entre contas.

O comparador normal exige a mesma conta — e por isso Mercado Pago x banco x arquivo nunca se
enxergavam. Aqui: mesmo workspace + valor ±1 centavo + data ±3 dias + descricao compativel.
A decisao do usuario ("nao e duplicata") fica registrada e nao volta na proxima varredura.
"""
from __future__ import annotations

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from backend.app.domain.dedup import classificar_candidatos, find_duplicate_entre_contas
from backend.app.models import Account, IgnoredMovement, Transaction


# 🧪 [INÍCIO: TESTE - EXISTING]
def _existing(**campos: object) -> dict:
    base = {
        "id": "t1",
        "workspaceId": "w1",
        "accountId": "acc1",
        "date": "2025-01-05",
        "amount": 100.0,
        "description": "Supermercado Pão de Açúcar",
    }
    base.update(campos)
    return base
# 🧪 [FIM: TESTE - EXISTING]


# 🧪 [INÍCIO: TESTE - CANDIDATE]
def _candidate(**campos: object) -> dict:
    base = {
        "workspaceId": "w1",
        "accountId": "acc2",
        "date": "2025-01-06",
        "amount": 100.0,
        "description": "Supermercado Pão de Açúcar Centro",
    }
    base.update(campos)
    return base
# 🧪 [FIM: TESTE - CANDIDATE]


# 🧪 [INÍCIO: TESTE - TEST DETECTA DUPLICATA ENTRE CONTAS]
def test_detecta_duplicata_entre_contas() -> None:
    """Contas diferentes, mesmo valor e data vizinha com descricao compativel -> duplicata."""
    assert find_duplicate_entre_contas(_candidate(), [_existing()]) == {
        "level": "similar",
        "transactionId": "t1",
    }
# 🧪 [FIM: TESTE - TEST DETECTA DUPLICATA ENTRE CONTAS]


# 🧪 [INÍCIO: TESTE - TEST MESMA CONTA NAO E DUPLICATA CRUZADA]
def test_mesma_conta_nao_e_duplicata_cruzada() -> None:
    """Mesma conta/valor/dia NAO e duplicata CRUZADA — quem cuida e o dedup normal."""
    assert find_duplicate_entre_contas(_candidate(accountId="acc1"), [_existing()]) is None
# 🧪 [FIM: TESTE - TEST MESMA CONTA NAO E DUPLICATA CRUZADA]


# 🧪 [INÍCIO: TESTE - TEST VALOR FORA DA TOLERANCIA OU DATA DISTAN]
def test_valor_fora_da_tolerancia_ou_data_distante_nao_casa() -> None:
    assert find_duplicate_entre_contas(_candidate(amount=150.0), [_existing()]) is None
    assert find_duplicate_entre_contas(_candidate(date="2025-03-06"), [_existing()]) is None
# 🧪 [FIM: TESTE - TEST VALOR FORA DA TOLERANCIA OU DATA DISTAN]


# 🧪 [INÍCIO: TESTE - TEST DECISAO NAO DUPLICATA NAO VOLTA]
def test_decisao_nao_duplicata_nao_volta() -> None:
    """Com o `externalId` na lista de "nao e duplicata", a deteccao nao pergunta de novo."""
    candidate = _candidate(externalId="ofx-1")

    _, duplicadas = classificar_candidatos([candidate], [_existing()])
    assert len(duplicadas) == 1

    unicas, duplicadas_de_novo = classificar_candidatos(
        [candidate], [_existing()], ignorados=frozenset({"ofx-1"})
    )
    assert duplicadas_de_novo == []
    assert len(unicas) == 1
# 🧪 [FIM: TESTE - TEST DECISAO NAO DUPLICATA NAO VOLTA]


# 🧪 [INÍCIO: TESTE - PREPARAR]
def _preparar(db: Session) -> None:
    db.add(
        Account(
            id="acc1", workspaceId="w1", name="Banco", institution="X", type="checking",
            balance=1000, color="#000000", icon="wallet", currency="BRL",
        )
    )
    db.add(
        Account(
            id="acc2", workspaceId="w1", name="Carteira", institution="MP", type="checking",
            balance=0, color="#000000", icon="wallet", currency="BRL",
        )
    )
    db.add(
        Transaction(
            id="t1", workspaceId="w1", type="expense", description="Supermercado Pão de Açúcar",
            originalDescription="Supermercado Pão de Açúcar", amount=100, date="2025-01-05",
            categoryId="", accountId="acc1", status="paid", tags=[], isFixed=False,
            source="manual",
        )
    )
    db.flush()
# 🧪 [FIM: TESTE - PREPARAR]


# 🧪 [INÍCIO: TESTE - IMPORTAR]
def _importar(client: TestClient, external_id: str = "ofx-1") -> dict:
    resposta = client.post(
        "/api/imports",
        json={
            "workspaceId": "w1",
            "items": [
                {
                    "type": "expense",
                    "description": "Supermercado Pão de Açúcar Centro",
                    "amount": 100,
                    "date": "2025-01-06",
                    "accountId": "acc2",
                    "status": "paid",
                    "tags": [],
                    "externalId": external_id,
                }
            ],
            "meta": {"file": "extrato.ofx", "format": "OFX"},
        },
    )
    assert resposta.status_code == 201, resposta.text
    return resposta.json()
# 🧪 [FIM: TESTE - IMPORTAR]


# 🧪 [INÍCIO: TESTE - TEST IMPORT DE ARQUIVO DETECTA DUPLICATA COM]
def test_import_de_arquivo_detecta_duplicata_com_a_conta_conectada(
    client: TestClient, db_session: Session
) -> None:
    _preparar(db_session)

    job = _importar(client)

    assert job["imported"] == 0
    assert job["possible"] == 1
    assert len(job["possibleItems"]) == 1
# 🧪 [FIM: TESTE - TEST IMPORT DE ARQUIVO DETECTA DUPLICATA COM]


# 🧪 [INÍCIO: TESTE - TEST CONFIRMAR DUPLICATA NAO MEXE NO SALDO]
def test_confirmar_duplicata_nao_mexe_no_saldo(client: TestClient, db_session: Session) -> None:
    """Confirmar duplicata apenas DESCARTA e registra o id — nunca aplica efeito no saldo."""
    _preparar(db_session)
    job = _importar(client)
    antes = {item["id"]: item["balance"] for item in client.get("/api/accounts").json()}

    resposta = client.post(f"/api/imports/{job['id']}/dismiss/0")

    assert resposta.status_code == 200, resposta.text
    depois = {item["id"]: item["balance"] for item in client.get("/api/accounts").json()}
    assert antes == depois
    assert len(client.get("/api/transactions?workspaceId=w1").json()) == 1
    registrado = db_session.query(IgnoredMovement).filter_by(externalId="ofx-1").one()
    assert registrado.kind == "undone"
# 🧪 [FIM: TESTE - TEST CONFIRMAR DUPLICATA NAO MEXE NO SALDO]


# 🧪 [INÍCIO: TESTE - TEST CONFIRMAR NAO DUPLICATA IMPORTA E PERSI]
def test_confirmar_nao_duplicata_importa_e_persiste(client: TestClient, db_session: Session) -> None:
    """A decisao "nao e duplicata" importa a linha e fica registrada para nao perguntar de novo."""
    _preparar(db_session)
    job = _importar(client)

    resposta = client.post(f"/api/imports/{job['id']}/confirm/0")

    assert resposta.status_code == 200, resposta.text
    assert len(client.get("/api/transactions?workspaceId=w1").json()) == 2
    registrado = db_session.query(IgnoredMovement).filter_by(externalId="ofx-1").one()
    assert registrado.kind == "not_duplicate"
# 🧪 [FIM: TESTE - TEST CONFIRMAR NAO DUPLICATA IMPORTA E PERSI]


# 🧪 [INÍCIO: TESTE - TEST NAO DUPLICATA REGISTRADA NAO E REPORTAD]
def test_nao_duplicata_registrada_nao_e_reportada_de_novo(
    client: TestClient, db_session: Session
) -> None:
    _preparar(db_session)
    db_session.add(
        IgnoredMovement(
            id="ign1", workspaceId="w1", externalId="ofx-1", source="ofx",
            kind="not_duplicate", createdAt="",
        )
    )
    db_session.flush()

    job = _importar(client)

    assert job["possible"] == 0
    assert job["imported"] == 1
# 🧪 [FIM: TESTE - TEST NAO DUPLICATA REGISTRADA NAO E REPORTAD]
# 🧪 [FIM: TESTE - DEDUP_CRUZADA]

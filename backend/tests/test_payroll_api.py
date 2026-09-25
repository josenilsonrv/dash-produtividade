# 🧪 [INÍCIO: TESTE - PAYROLL_API]
"""§55/R3: a acao que gera a folha da competencia.

Previa nao grava; gerar duas vezes nao paga em dobro; o encargo vem do vinculo (CLT paga,
MEI/autonomo/PJ nao) e do perfil tributario do workspace.
"""
from __future__ import annotations

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from backend.app.models import Account, Category, Employee, TaxProfile, Transaction, UserProfile


# 🧪 [INÍCIO: TESTE - PREPARAR]
def _preparar(
    db: Session,
    *,
    colaboradores: list[dict] | None = None,
    com_perfil: bool = True,
    com_conta_padrao: bool = True,
) -> None:
    db.add(
        Account(
            id="acc1",
            workspaceId="w1",
            name="Conta Corrente",
            institution="Nubank",
            type="checking",
            balance=10000,
            color="#8b5cf6",
            icon="wallet",
            currency="BRL",
        )
    )
    if com_perfil:
        db.add(TaxProfile(id="tp1", workspaceId="w1", regime="simples", payrollBurden=0.28))
    if com_conta_padrao:
        db.add(UserProfile(id="profile", defaultAccountId="acc1"))

    lista = colaboradores if colaboradores is not None else [
        {"id": "emp1", "name": "Maria", "salary": 2000, "type": "clt"}
    ]
    for indice, dados in enumerate(lista):
        db.add(
            Employee(
                id=str(dados.get("id") or f"emp{indice}"),
                workspaceId="w1",
                name=str(dados.get("name") or "Colaborador"),
                role="Analista",
                salary=float(dados.get("salary") or 0),
                type=str(dados.get("type") or "clt"),
                startDate="2026-01-01",
                active=bool(dados.get("active", True)),
            )
        )
    db.flush()
# 🧪 [FIM: TESTE - PREPARAR]


# 🧪 [INÍCIO: TESTE - GERAR]
def _gerar(client: TestClient, **corpo: object):
    return client.post(
        "/api/payroll/2026-09/gerar",
        json={"vencimento": "2026-09-05", "workspaceId": "w1", **corpo},
    )
# 🧪 [FIM: TESTE - GERAR]


# 🧪 [INÍCIO: TESTE - TEST PREVIA NAO GRAVA]
def test_previa_nao_grava(client: TestClient, db_session: Session) -> None:
    """A previa devolve o resumo sem criar lancamento, sem tocar o saldo e sem gravar categoria."""
    _preparar(db_session)

    resposta = _gerar(client, preview=True)
    assert resposta.status_code == 200, resposta.text
    corpo = resposta.json()

    assert corpo["preview"] is True
    assert corpo["quantidade"] == 1
    assert corpo["total"] == 2560.0  # 2000 + 28%
    assert client.get("/api/transactions").json() == []
    assert db_session.query(Category).filter(Category.categoryKey == "folha").count() == 0
    saldos = {item["id"]: item["balance"] for item in client.get("/api/accounts").json()}
    assert saldos["acc1"] == 10000.0
# 🧪 [FIM: TESTE - TEST PREVIA NAO GRAVA]


# 🧪 [INÍCIO: TESTE - TEST GERA E E IDEMPOTENTE POR COMPETENCIA]
def test_gera_e_e_idempotente_por_competencia(client: TestClient, db_session: Session) -> None:
    """Gerar duas vezes nao paga em dobro: a chave e `folha:<competencia>:<colaborador>`."""
    _preparar(db_session)

    primeira = _gerar(client, preview=False).json()
    segunda = _gerar(client, preview=False).json()

    assert primeira["quantidade"] == 1
    assert primeira["itens"][0]["source"] == "payroll"
    assert primeira["itens"][0]["externalId"] == "folha:2026-09:emp1"
    assert segunda["quantidade"] == 0
    assert len(client.get("/api/transactions").json()) == 1
# 🧪 [FIM: TESTE - TEST GERA E E IDEMPOTENTE POR COMPETENCIA]


# 🧪 [INÍCIO: TESTE - TEST PJ SEM ENCARGO PAGA SO O SALARIO]
def test_pj_sem_encargo_paga_so_o_salario(client: TestClient, db_session: Session) -> None:
    """PJ (como MEI/autonomo) nao tem encargo patronal: o custo e o valor do servico."""
    _preparar(db_session, colaboradores=[{"id": "emp1", "name": "Joao", "salary": 3000, "type": "pj"}])

    corpo = _gerar(client, preview=True).json()

    assert corpo["total"] == 3000.0
# 🧪 [FIM: TESTE - TEST PJ SEM ENCARGO PAGA SO O SALARIO]


# 🧪 [INÍCIO: TESTE - TEST CLT USA O ENCARGO DO PERFIL]
def test_clt_usa_o_encargo_do_perfil(client: TestClient, db_session: Session) -> None:
    _preparar(db_session)

    corpo = _gerar(client, preview=True).json()

    assert corpo["itens"][0]["amount"] == 2560.0
    # A conta aberta vai nas observacoes, para o usuario conferir o numero.
    assert "2000.00" in corpo["itens"][0]["notes"]
    assert "560.00" in corpo["itens"][0]["notes"]
# 🧪 [FIM: TESTE - TEST CLT USA O ENCARGO DO PERFIL]


# 🧪 [INÍCIO: TESTE - TEST COLABORADOR INATIVO FICA DE FORA]
def test_colaborador_inativo_fica_de_fora(client: TestClient, db_session: Session) -> None:
    _preparar(
        db_session,
        colaboradores=[
            {"id": "emp1", "name": "Ativa", "salary": 1000, "type": "pj"},
            {"id": "emp2", "name": "Inativo", "salary": 1000, "type": "pj", "active": False},
        ],
    )

    corpo = _gerar(client, preview=True).json()

    assert corpo["quantidade"] == 1
    assert corpo["itens"][0]["externalId"] == "folha:2026-09:emp1"
# 🧪 [FIM: TESTE - TEST COLABORADOR INATIVO FICA DE FORA]


# 🧪 [INÍCIO: TESTE - TEST CATEGORIA DE SISTEMA FOLHA E CRIADA]
def test_categoria_de_sistema_folha_e_criada(client: TestClient, db_session: Session) -> None:
    _preparar(db_session)

    corpo = _gerar(client, preview=False).json()

    categoria = db_session.query(Category).filter(Category.categoryKey == "folha").one()
    assert corpo["itens"][0]["categoryId"] == categoria.id
    assert categoria.name == "Folha de pagamento"
# 🧪 [FIM: TESTE - TEST CATEGORIA DE SISTEMA FOLHA E CRIADA]


# 🧪 [INÍCIO: TESTE - TEST SEM CONTA PADRAO RESPONDE 422]
def test_sem_conta_padrao_responde_422(client: TestClient, db_session: Session) -> None:
    _preparar(db_session, com_conta_padrao=False)

    resposta = _gerar(client, preview=False)

    assert resposta.status_code == 422
    assert "conta" in resposta.json()["detail"].lower()
    assert client.get("/api/transactions").json() == []
# 🧪 [FIM: TESTE - TEST SEM CONTA PADRAO RESPONDE 422]


# 🧪 [INÍCIO: TESTE - TEST SEM VENCIMENTO RESPONDE 422]
def test_sem_vencimento_responde_422(client: TestClient, db_session: Session) -> None:
    _preparar(db_session)

    resposta = client.post("/api/payroll/2026-09/gerar", json={"workspaceId": "w1"})

    assert resposta.status_code == 422
    assert "vencimento" in resposta.json()["detail"].lower()
# 🧪 [FIM: TESTE - TEST SEM VENCIMENTO RESPONDE 422]


# 🧪 [INÍCIO: TESTE - TEST ACEITA CONTA E CATEGORIA INFORMADAS]
def test_aceita_conta_e_categoria_informadas(client: TestClient, db_session: Session) -> None:
    _preparar(db_session)
    db_session.add(
        Category(
            id="catFolha",
            userId=None,
            name="Folha",
            icon="users",
            color="#0ea5e9",
            type="expense",
            categoryKey="",
            subcategories=[],
        )
    )
    db_session.flush()

    corpo = _gerar(client, preview=False, accountId="acc1", categoryId="catFolha").json()

    assert corpo["itens"][0]["accountId"] == "acc1"
    assert corpo["itens"][0]["categoryId"] == "catFolha"
    assert db_session.get(Transaction, corpo["itens"][0]["id"]).categoryId == "catFolha"
# 🧪 [FIM: TESTE - TEST ACEITA CONTA E CATEGORIA INFORMADAS]

# 🧪 [FIM: TESTE - PAYROLL_API]

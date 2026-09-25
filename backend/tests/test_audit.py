# 🧪 [INÍCIO: TESTE - AUDIT]
"""F3 — auditoria: quem alterou o que, com que acao e resultado (decisao 11B: so metadados).

O que `docs/prompt-p3-arquitetura-lacunas.md` exige nesta fase:

- criar/editar/excluir gera UMA linha, com autor, recurso, acao e id do registro;
- ler (GET) NAO gera linha;
- a trilha NAO guarda valor/descricao (so metadados);
- falhar ao auditar NAO afeta a resposta original;
- a retencao (11b) apaga apenas o que passou do prazo.

A coleta roda no MIDDLEWARE, que abre a propria sessao: por isso o `SessionLocal` do modulo da
auditoria e apontado para a fabrica de sessoes do banco de teste (`session_factory`).
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.models import AuditLog
from backend.app.services import audit

# Tudo o que a trilha PODE ter. Campo financeiro aqui seria violacao da decisao 11B.
METADADOS = {"id", "userId", "workspaceId", "resource", "action", "targetId", "at", "source", "result"}

# O dono de tudo neste arquivo. Sem `AUTH_ENABLED`, o `X-User-Id` identifica o usuario (dev/testes).
USUARIO = {"X-User-Id": "u1"}


# 🧪 [INÍCIO: TESTE - USAR BANCO DE TESTE]
def _usar_banco_de_teste(monkeypatch: pytest.MonkeyPatch, session_factory) -> None:
    """O middleware abre a propria sessao: aponta o `SessionLocal` da auditoria para o teste."""
    monkeypatch.setattr(audit, "SessionLocal", session_factory)
# 🧪 [FIM: TESTE - USAR BANCO DE TESTE]


# 🧪 [INÍCIO: TESTE - LINHAS]
def _linhas(db: Session, recurso: str | None = None) -> list[AuditLog]:
    consulta = select(AuditLog).order_by(AuditLog.at.asc(), AuditLog.id.asc())
    if recurso:
        consulta = consulta.where(AuditLog.resource == recurso)
    return list(db.execute(consulta).scalars().all())
# 🧪 [FIM: TESTE - LINHAS]


# 🧪 [INÍCIO: TESTE - PREPARAR]
def _preparar(client: TestClient) -> None:
    """Workspace + conta do usuario `u1` (o dono). As duas escritas tambem sao auditadas."""
    workspace = client.post(
        "/api/workspaces",
        json={"id": "w1", "name": "Empresa", "type": "personal"},
        headers=USUARIO,
    )
    assert workspace.status_code == 201, workspace.text

    conta = client.post(
        "/api/accounts",
        json={"id": "acc1", "workspaceId": "w1", "name": "Conta", "balance": 1000},
        headers=USUARIO,
    )
    assert conta.status_code == 201, conta.text
# 🧪 [FIM: TESTE - PREPARAR]


# 🧪 [INÍCIO: TESTE - LANCAMENTO]
def _lancamento(client: TestClient, **extra):
    """Cria o lancamento do teste (o alvo da auditoria)."""
    return client.post(
        "/api/transactions",
        json={
            "id": "t1",
            "workspaceId": "w1",
            "type": "expense",
            "description": "Mercado",
            "amount": 120,
            "date": "2026-09-10",
            "accountId": "acc1",
            "status": "paid",
            "tags": [],
            "isFixed": False,
            **extra,
        },
        headers=USUARIO,
    )


# ============ o que entra na trilha ============
# 🧪 [FIM: TESTE - LANCAMENTO]


# 🧪 [INÍCIO: TESTE - TEST CRIAR LANCAMENTO GERA UMA LINHA COM AUT]
def test_criar_lancamento_gera_uma_linha_com_autor_recurso_acao_e_id(
    client: TestClient, db_session: Session, session_factory, monkeypatch: pytest.MonkeyPatch
) -> None:
    _usar_banco_de_teste(monkeypatch, session_factory)
    _preparar(client)

    criado = _lancamento(client)
    assert criado.status_code == 201, criado.text

    linhas = _linhas(db_session, "transactions")
    assert len(linhas) == 1
    linha = linhas[0]
    assert linha.userId == "u1"
    assert linha.resource == "transactions"
    assert linha.action == "create"
    assert linha.targetId == "t1"  # o id vem da RESPOSTA (um POST de colecao nao tem id no caminho)
    assert linha.workspaceId == "w1"  # derivado da resposta, nunca lido do payload
    assert linha.source == "POST /api/transactions"
    assert linha.result == "ok"
    assert linha.at  # ISO COM hora: a trilha precisa de ordem fina
# 🧪 [FIM: TESTE - TEST CRIAR LANCAMENTO GERA UMA LINHA COM AUT]


# 🧪 [INÍCIO: TESTE - TEST EDITAR E EXCLUIR USAM O ID DO CAMINHO]
def test_editar_e_excluir_usam_o_id_do_caminho(
    client: TestClient, db_session: Session, session_factory, monkeypatch: pytest.MonkeyPatch
) -> None:
    _usar_banco_de_teste(monkeypatch, session_factory)
    _preparar(client)
    assert _lancamento(client).status_code == 201

    editado = client.put("/api/transactions/t1", json={"amount": 200}, headers=USUARIO)
    assert editado.status_code == 200, editado.text
    excluido = client.delete("/api/transactions/t1", headers=USUARIO)
    assert excluido.status_code in (200, 204), excluido.text

    por_acao = {linha.action: linha.targetId for linha in _linhas(db_session, "transactions")}
    assert por_acao["create"] == "t1"
    assert por_acao["replace"] == "t1"
    assert por_acao["delete"] == "t1"
# 🧪 [FIM: TESTE - TEST EDITAR E EXCLUIR USAM O ID DO CAMINHO]


# 🧪 [INÍCIO: TESTE - TEST LEITURA GET NAO GERA LINHA]
def test_leitura_get_nao_gera_linha(
    client: TestClient, db_session: Session, session_factory, monkeypatch: pytest.MonkeyPatch
) -> None:
    _usar_banco_de_teste(monkeypatch, session_factory)
    _preparar(client)
    antes = len(_linhas(db_session))

    assert client.get("/api/categories", headers=USUARIO).status_code == 200
    assert client.get("/api/transactions?workspaceId=w1", headers=USUARIO).status_code == 200

    assert len(_linhas(db_session)) == antes
# 🧪 [FIM: TESTE - TEST LEITURA GET NAO GERA LINHA]


# 🧪 [INÍCIO: TESTE - TEST TRILHA GUARDA SO METADADOS]
def test_trilha_guarda_so_metadados(
    client: TestClient, db_session: Session, session_factory, monkeypatch: pytest.MonkeyPatch
) -> None:
    """11B: nada de valor nem descricao — a trilha nao e uma copia paralela dos dados."""
    _usar_banco_de_teste(monkeypatch, session_factory)
    _preparar(client)
    assert _lancamento(client).status_code == 201

    linha = _linhas(db_session, "transactions")[0].to_dict()

    assert set(linha) == METADADOS
    assert "amount" not in linha
    assert "description" not in linha
    assert "Mercado" not in str(linha)


# ============ escrita que falha ============
# 🧪 [FIM: TESTE - TEST TRILHA GUARDA SO METADADOS]


# 🧪 [INÍCIO: TESTE - TEST FALHA DE USUARIO AUTENTICADO ENTRA COMO]
def test_falha_de_usuario_autenticado_entra_como_error(
    client: TestClient, db_session: Session, session_factory, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Uma tentativa de escrita que falha (404), por um usuario identificado, deixa rastro."""
    _usar_banco_de_teste(monkeypatch, session_factory)

    resposta = client.put("/api/categories/nao-existe", json={"name": "X"}, headers=USUARIO)
    assert resposta.status_code == 404, resposta.text

    linhas = _linhas(db_session, "categories")
    assert len(linhas) == 1
    assert linhas[0].action == "replace"
    assert linhas[0].targetId == "nao-existe"
    assert linhas[0].userId == "u1"
    assert linhas[0].result == "error"
# 🧪 [FIM: TESTE - TEST FALHA DE USUARIO AUTENTICADO ENTRA COMO]


# 🧪 [INÍCIO: TESTE - TEST FALHA A N O N I M A NAO POLUI A TRILHA]
def test_falha_ANONIMA_nao_polui_a_trilha(
    client: TestClient, db_session: Session, session_factory, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Sem usuario, escrita que falha NAO entra: tentativa anonima em massa encheria a tabela."""
    _usar_banco_de_teste(monkeypatch, session_factory)

    resposta = client.put("/api/categories/nao-existe", json={"name": "X"})
    assert resposta.status_code == 404, resposta.text

    assert _linhas(db_session) == []
# 🧪 [FIM: TESTE - TEST FALHA A N O N I M A NAO POLUI A TRILHA]


# 🧪 [INÍCIO: TESTE - TEST FALHA AO G R A V A R A TRILHA NAO DERRU]
def test_falha_ao_GRAVAR_a_trilha_nao_derruba_a_requisicao(
    client: TestClient, db_session: Session, session_factory, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Auditar e acessorio: um erro na trilha nao pode virar erro para o usuario."""
    _usar_banco_de_teste(monkeypatch, session_factory)
    _preparar(client)

    def explodir(*_args, **_kwargs):
        raise RuntimeError("banco da auditoria fora do ar")

    monkeypatch.setattr(audit, "registrar", explodir)

    resposta = _lancamento(client)

    assert resposta.status_code == 201, resposta.text  # a operacao do usuario aconteceu
    assert resposta.json()["id"] == "t1"
    assert _linhas(db_session, "transactions") == []


# ============ retencao (11b) ============
# 🧪 [FIM: TESTE - TEST FALHA AO G R A V A R A TRILHA NAO DERRU]


# 🧪 [INÍCIO: TESTE - TEST RETENCAO APAGA SO O QUE PASSOU DO PRAZO]
def test_retencao_apaga_so_o_que_passou_do_prazo(db_session: Session) -> None:
    antiga = (datetime.now(timezone.utc) - timedelta(days=181)).isoformat()
    recente = datetime.now(timezone.utc).isoformat()
    db_session.add_all(
        [
            AuditLog(id="a1", resource="transactions", action="create", at=antiga, source="x"),
            AuditLog(id="a2", resource="transactions", action="create", at=recente, source="x"),
        ]
    )
    db_session.commit()

    removidas = audit.podar_antigos(db_session)

    assert removidas == 1
    assert [linha.id for linha in _linhas(db_session)] == ["a2"]


# ============ consulta ============
# 🧪 [FIM: TESTE - TEST RETENCAO APAGA SO O QUE PASSOU DO PRAZO]


# 🧪 [INÍCIO: TESTE - TEST GET API AUDIT LISTA O DONO E FILTRA POR]
def test_get_api_audit_lista_o_dono_e_filtra_por_recurso(
    client: TestClient, db_session: Session, session_factory, monkeypatch: pytest.MonkeyPatch
) -> None:
    _usar_banco_de_teste(monkeypatch, session_factory)
    _preparar(client)
    assert _lancamento(client).status_code == 201
    criada = client.post(
        "/api/categories", json={"id": "cat1", "name": "Casa", "type": "expense"}, headers=USUARIO
    )
    assert criada.status_code == 201, criada.text

    tudo = client.get("/api/audit", headers=USUARIO)
    assert tudo.status_code == 200, tudo.text
    linhas = tudo.json()
    recursos = {linha["resource"] for linha in linhas}
    assert {"transactions", "categories", "accounts", "workspaces"} <= recursos
    # Mais recentes primeiro (o `at` tem microssegundos: a ordem entre requisicoes e estavel).
    datas = [linha["at"] for linha in linhas]
    assert datas == sorted(datas, reverse=True)

    so_lancamentos = client.get("/api/audit?resource=transactions", headers=USUARIO).json()
    assert len(so_lancamentos) == 1
    assert so_lancamentos[0]["action"] == "create"
    assert so_lancamentos[0]["targetId"] == "t1"

    # A trilha e do DONO: outro usuario nao enxerga nada.
    assert client.get("/api/audit", headers={"X-User-Id": "u2"}).json() == []


# ============ regras puras ============
# 🧪 [FIM: TESTE - TEST GET API AUDIT LISTA O DONO E FILTRA POR]


# 🧪 [INÍCIO: TESTE - TEST ACAO POR METODO]
def test_acao_por_metodo() -> None:
    assert audit.acao_do_metodo("POST") == "create"
    assert audit.acao_do_metodo("PUT") == "replace"
    assert audit.acao_do_metodo("PATCH") == "update"
    assert audit.acao_do_metodo("DELETE") == "delete"
    assert audit.acao_do_metodo("GET") is None
# 🧪 [FIM: TESTE - TEST ACAO POR METODO]


# 🧪 [INÍCIO: TESTE - TEST RECURSO DO CAMINHO]
def test_recurso_do_caminho() -> None:
    assert audit.recurso_do_caminho("/api/transactions") == "transactions"
    assert audit.recurso_do_caminho("/api/categories/cat1") == "categories"
    assert audit.recurso_do_caminho("/api/ws") == ""
    assert audit.recurso_do_caminho("/health") == ""
# 🧪 [FIM: TESTE - TEST RECURSO DO CAMINHO]
# 🧪 [FIM: TESTE - AUDIT]

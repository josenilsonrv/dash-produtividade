"""Testes do bootstrap de primeiro acesso (`POST /api/bootstrap`).

Contexto: enquanto o login não existia, os dados viviam sem `userId`. Com o filtro por
dono ligado, esse acervo (incluindo os dados de demonstração) ficaria invisível e o app
abriria VAZIO no primeiro login.

O que estes testes garantem: o primeiro acesso adota o que está sem dono, **não rouba**
nada de outro usuário, é idempotente e é recusado para chamada anônima em produção.
"""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from backend.app.config import settings


def _sem_dono(client: TestClient) -> None:
    """Cria dados como o app fazia antes do login: sem `X-User-Id` (dono NULL)."""
    client.post("/api/workspaces", json={"id": "wAntigo", "name": "Antigo", "type": "personal"})
    client.post("/api/accounts", json={"id": "accAntiga", "workspaceId": "wAntigo", "name": "Conta"})
    client.post("/api/categories", json={"id": "catAntiga", "name": "Moradia", "type": "expense"})


def test_bootstrap_adota_os_dados_sem_dono(client: TestClient) -> None:
    _sem_dono(client)

    # Antes: o acervo existe, mas o usuário autenticado não enxerga nada.
    assert client.get("/api/workspaces", headers={"X-User-Id": "user-a"}).json() == []

    reivindicados = client.post("/api/bootstrap", headers={"X-User-Id": "user-a"}).json()

    assert reivindicados["workspaces"] == 1
    assert reivindicados["categories"] == 1
    # Contas herdam o dono do workspace, então não aparecem na contagem — mas ficam visíveis.
    assert client.get("/api/workspaces", headers={"X-User-Id": "user-a"}).json()[0]["id"] == "wAntigo"
    assert client.get("/api/accounts", headers={"X-User-Id": "user-a"}).json()[0]["id"] == "accAntiga"
    assert client.get("/api/categories", headers={"X-User-Id": "user-a"}).json()[0]["id"] == "catAntiga"


def test_bootstrap_nao_rouba_dados_de_outro_usuario(client: TestClient) -> None:
    client.post(
        "/api/workspaces",
        json={"id": "wB", "name": "Do B", "type": "personal"},
        headers={"X-User-Id": "user-b"},
    )
    _sem_dono(client)

    reivindicados = client.post("/api/bootstrap", headers={"X-User-Id": "user-a"}).json()

    assert reivindicados.get("workspaces") == 1  # só o sem dono
    do_b = client.get("/api/workspaces", headers={"X-User-Id": "user-b"}).json()
    assert [w["id"] for w in do_b] == ["wB"]
    meus = client.get("/api/workspaces", headers={"X-User-Id": "user-a"}).json()
    assert [w["id"] for w in meus] == ["wAntigo"]


def test_bootstrap_e_idempotente(client: TestClient) -> None:
    _sem_dono(client)

    assert client.post("/api/bootstrap", headers={"X-User-Id": "user-a"}).json() != {}

    # Segunda chamada: o usuário já tem workspace, então nada é reivindicado de novo.
    assert client.post("/api/bootstrap", headers={"X-User-Id": "user-a"}).json() == {}


def test_bootstrap_nao_mexe_em_quem_ja_tem_dados(client: TestClient) -> None:
    """Quem já tem workspace próprio não recebe o acervo sem dono (não mistura contas)."""
    client.post(
        "/api/workspaces",
        json={"id": "wMeu", "name": "Meu", "type": "personal"},
        headers={"X-User-Id": "user-a"},
    )
    _sem_dono(client)

    assert client.post("/api/bootstrap", headers={"X-User-Id": "user-a"}).json() == {}

    meus = client.get("/api/workspaces", headers={"X-User-Id": "user-a"}).json()
    assert [w["id"] for w in meus] == ["wMeu"]


def test_bootstrap_recusa_anonimo_em_producao(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "app_env", "production")
    _sem_dono(client)

    response = client.post("/api/bootstrap")

    assert response.status_code == 401, response.text
    assert client.get("/api/workspaces").json() != []  # nada foi reivindicado

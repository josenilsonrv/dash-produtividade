"""Testes do canal de tempo real (WebSocket).

O canal **nao** carrega dado financeiro: so avisa "isto mudou". Por isso os testes verificam
entrega, isolamento por usuario e limpeza — nao valores.
"""
from __future__ import annotations

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from backend.app.config import settings
from backend.app.security import user_from_token
from backend.app.services.realtime import (
    GerenciadorDeConexoes,
    gerenciador,
    recursos_do_caminho,
)


def test_publicar_entrega_o_aviso_a_quem_esta_conectado(client: TestClient) -> None:
    with client.websocket_connect("/api/ws") as websocket:
        gerenciador.publicar(None, ["transactions"], source="teste")
        evento = websocket.receive_json()

    assert evento == {
        "type": "data.changed",
        "resources": ["transactions"],
        "source": "teste",
    }


def test_canal_e_isolado_por_usuario(client: TestClient) -> None:
    """O aviso de OUTRO usuario nao pode chegar aqui (o canal e por dono)."""
    with client.websocket_connect("/api/ws") as websocket:
        gerenciador.publicar("outro-usuario", ["transactions"])
        # Publica no canal anonimo (o nosso) para encerrar a espera do teste.
        gerenciador.publicar(None, ["categories"])
        evento = websocket.receive_json()

    assert evento["resources"] == ["categories"]


def test_sem_recursos_o_aviso_e_para_tudo(client: TestClient) -> None:
    """`recursos=None` significa "recarregue tudo" — usado por reset/restauracao."""
    with client.websocket_connect("/api/ws") as websocket:
        gerenciador.publicar(None)
        evento = websocket.receive_json()

    assert evento["resources"] == ["*"]


def test_escrita_avisa_o_canal_automaticamente(client: TestClient) -> None:
    """Um ponto cobre o sistema: qualquer escrita bem-sucedida avisa os recursos afetados."""
    with client.websocket_connect("/api/ws") as websocket:
        criada = client.post(
            "/api/categories", json={"id": "catZ", "name": "Teste", "type": "expense"}
        )
        assert criada.status_code < 300, criada.text
        evento = websocket.receive_json()

    assert evento["type"] == "data.changed"
    assert evento["resources"] == ["categories"]


def test_recursos_do_caminho_mapeia_o_que_cada_escrita_afeta() -> None:
    """O mapa e o que garante que a tela recarregue a colecao certa (e nao tudo)."""
    assert recursos_do_caminho("/api/categories/abc") == ("categories",)
    # Lancamento mexe no saldo da conta alem do proprio lancamento.
    assert recursos_do_caminho("/api/transactions") == ("transactions", "accounts")
    assert recursos_do_caminho("/api/imports") == ("transactions", "accounts", "importJobs")
    assert recursos_do_caminho("/api/workspaces/w1") == ("*",)
    # O webhook publica por conta propria (nao tem usuario logado) e o canal nao e recurso.
    assert recursos_do_caminho("/api/mercadopago/webhook") == ()
    assert recursos_do_caminho("/api/ws") == ()
    assert recursos_do_caminho("/api/health") == ("health",)


def test_desconectar_limpa_a_conexao(client: TestClient) -> None:
    with client.websocket_connect("/api/ws"):
        assert gerenciador.total() == 1

    assert gerenciador.total() == 0


def test_publicar_sem_loop_nao_quebra() -> None:
    """Antes do startup (ou num teste unitario) publicar e um no-op, nunca uma excecao."""
    isolado = GerenciadorDeConexoes()
    isolado.publicar("alguem", ["transactions"])

    assert isolado.total() == 0


def test_user_from_token_exige_token() -> None:
    """O WebSocket nao tem header, entao a validacao precisa recusar token vazio."""
    with pytest.raises(HTTPException):
        user_from_token("")
    with pytest.raises(HTTPException):
        user_from_token("   ")


def test_ws_com_auth_avisa_antes_de_fechar(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Sem token valido o canal AVISA (`auth.error`) em vez de um handshake mudo.

    Isso importa para o cliente: um 403 seco nao diz se a sessao expirou ou se o canal nem
    existe — e o frontend entraria num ciclo de reconexao.
    """
    monkeypatch.setattr(settings, "auth_enabled", True)

    with client.websocket_connect("/api/ws") as websocket:
        evento = websocket.receive_json()

    assert evento["type"] == "auth.error"

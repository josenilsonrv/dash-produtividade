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
from backend.app.services.realtime import GerenciadorDeConexoes, gerenciador


def test_publicar_entrega_o_aviso_a_quem_esta_conectado(client: TestClient) -> None:
    with client.websocket_connect("/api/ws") as websocket:
        gerenciador.publicar(None, "transactions.changed", source="teste")
        evento = websocket.receive_json()

    assert evento == {"type": "transactions.changed", "source": "teste"}


def test_canal_e_isolado_por_usuario(client: TestClient) -> None:
    """O aviso de OUTRO usuario nao pode chegar aqui (o canal e por dono)."""
    with client.websocket_connect("/api/ws") as websocket:
        gerenciador.publicar("outro-usuario", "transactions.changed")
        # Publica no canal anonimo (o nosso) para encerrar a espera do teste.
        gerenciador.publicar(None, "ping")
        evento = websocket.receive_json()

    assert evento["type"] == "ping"


def test_desconectar_limpa_a_conexao(client: TestClient) -> None:
    with client.websocket_connect("/api/ws"):
        assert gerenciador.total() == 1

    assert gerenciador.total() == 0


def test_publicar_sem_loop_nao_quebra() -> None:
    """Antes do startup (ou num teste unitario) publicar e um no-op, nunca uma excecao."""
    isolado = GerenciadorDeConexoes()
    isolado.publicar("alguem", "transactions.changed")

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

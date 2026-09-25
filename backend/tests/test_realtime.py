# 🧪 [INÍCIO: TESTE - REALTIME]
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
    evento_do_caminho,
    gerenciador,
    recursos_do_caminho,
)


# 🧪 [INÍCIO: TESTE - TEST PUBLICAR ENTREGA O AVISO A QUEM ESTA CO]
def test_publicar_entrega_o_aviso_a_quem_esta_conectado(client: TestClient) -> None:
    with client.websocket_connect("/api/ws") as websocket:
        gerenciador.publicar(None, ["transactions"], source="teste")
        evento = websocket.receive_json()

    assert evento == {
        "type": "data.changed",
        "resources": ["transactions"],
        "source": "teste",
    }
# 🧪 [FIM: TESTE - TEST PUBLICAR ENTREGA O AVISO A QUEM ESTA CO]


# 🧪 [INÍCIO: TESTE - TEST CANAL E ISOLADO POR USUARIO]
def test_canal_e_isolado_por_usuario(client: TestClient) -> None:
    """O aviso de OUTRO usuario nao pode chegar aqui (o canal e por dono)."""
    with client.websocket_connect("/api/ws") as websocket:
        gerenciador.publicar("outro-usuario", ["transactions"])
        # Publica no canal anonimo (o nosso) para encerrar a espera do teste.
        gerenciador.publicar(None, ["categories"])
        evento = websocket.receive_json()

    assert evento["resources"] == ["categories"]
# 🧪 [FIM: TESTE - TEST CANAL E ISOLADO POR USUARIO]


# 🧪 [INÍCIO: TESTE - TEST SEM RECURSOS O AVISO E PARA TUDO]
def test_sem_recursos_o_aviso_e_para_tudo(client: TestClient) -> None:
    """`recursos=None` significa "recarregue tudo" — usado por reset/restauracao."""
    with client.websocket_connect("/api/ws") as websocket:
        gerenciador.publicar(None)
        evento = websocket.receive_json()

    assert evento["resources"] == ["*"]
# 🧪 [FIM: TESTE - TEST SEM RECURSOS O AVISO E PARA TUDO]


# 🧪 [INÍCIO: TESTE - TEST ESCRITA AVISA O CANAL AUTOMATICAMENTE]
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
# 🧪 [FIM: TESTE - TEST ESCRITA AVISA O CANAL AUTOMATICAMENTE]


# 🧪 [INÍCIO: TESTE - TEST RECURSOS DO CAMINHO MAPEIA O QUE CADA E]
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
# 🧪 [FIM: TESTE - TEST RECURSOS DO CAMINHO MAPEIA O QUE CADA E]


# 🧪 [INÍCIO: TESTE - TEST DESCONECTAR LIMPA A CONEXAO]
def test_desconectar_limpa_a_conexao(client: TestClient) -> None:
    with client.websocket_connect("/api/ws"):
        assert gerenciador.total() == 1

    assert gerenciador.total() == 0
# 🧪 [FIM: TESTE - TEST DESCONECTAR LIMPA A CONEXAO]


# 🧪 [INÍCIO: TESTE - TEST PUBLICAR SEM LOOP NAO QUEBRA]
def test_publicar_sem_loop_nao_quebra() -> None:
    """Antes do startup (ou num teste unitario) publicar e um no-op, nunca uma excecao."""
    isolado = GerenciadorDeConexoes()
    isolado.publicar("alguem", ["transactions"])

    assert isolado.total() == 0
# 🧪 [FIM: TESTE - TEST PUBLICAR SEM LOOP NAO QUEBRA]


# 🧪 [INÍCIO: TESTE - TEST USER FROM TOKEN EXIGE TOKEN]
def test_user_from_token_exige_token() -> None:
    """O WebSocket nao tem header, entao a validacao precisa recusar token vazio."""
    with pytest.raises(HTTPException):
        user_from_token("")
    with pytest.raises(HTTPException):
        user_from_token("   ")
# 🧪 [FIM: TESTE - TEST USER FROM TOKEN EXIGE TOKEN]


# 🧪 [INÍCIO: TESTE - TEST WS COM AUTH AVISA ANTES DE FECHAR]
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


# ============ F4 — eventos de dominio ============
# 🧪 [FIM: TESTE - TEST WS COM AUTH AVISA ANTES DE FECHAR]


# 🧪 [INÍCIO: TESTE - TEST AVISO NOMEIA O EVENTO S E M QUEBRAR O E]
def test_aviso_nomeia_o_evento_SEM_quebrar_o_envelope(client: TestClient) -> None:
    """O envelope ganha `event`/`action` e mantem `type`/`resources` — o cliente antigo nao muda."""
    with client.websocket_connect("/api/ws") as websocket:
        gerenciador.publicar(
            None,
            ["transactions", "accounts"],
            source="POST /api/transactions",
            evento="transaction.created",
            acao="create",
        )
        evento = websocket.receive_json()

    assert evento == {
        "type": "data.changed",
        "resources": ["transactions", "accounts"],
        "event": "transaction.created",
        "action": "create",
        "source": "POST /api/transactions",
    }
# 🧪 [FIM: TESTE - TEST AVISO NOMEIA O EVENTO S E M QUEBRAR O E]


# 🧪 [INÍCIO: TESTE - TEST SEM EVENTO O ENVELOPE CONTINUA IGUAL]
def test_sem_evento_o_envelope_continua_igual(client: TestClient) -> None:
    """Quem publica sem nomear evento (ou um canal que nao seja HTTP) nao ganha campo nenhum."""
    with client.websocket_connect("/api/ws") as websocket:
        gerenciador.publicar(None, ["goals"], source="teste")
        evento = websocket.receive_json()

    assert evento == {"type": "data.changed", "resources": ["goals"], "source": "teste"}
    assert "event" not in evento
    assert "action" not in evento
# 🧪 [FIM: TESTE - TEST SEM EVENTO O ENVELOPE CONTINUA IGUAL]


# 🧪 [INÍCIO: TESTE - TEST ESCRITA AVISA COM O EVENTO DE DOMINIO]
def test_escrita_avisa_com_o_evento_de_dominio(client: TestClient) -> None:
    """A derivacao acontece no middleware: uma escrita real chega com o nome do evento pronto."""
    with client.websocket_connect("/api/ws") as websocket:
        criada = client.post(
            "/api/categories", json={"id": "catEvento", "name": "Teste", "type": "expense"}
        )
        assert criada.status_code < 300, criada.text
        evento = websocket.receive_json()

    assert evento["type"] == "data.changed"
    assert evento["resources"] == ["categories"]
    assert evento["event"] == "category.created"
    assert evento["action"] == "create"
# 🧪 [FIM: TESTE - TEST ESCRITA AVISA COM O EVENTO DE DOMINIO]


# 🧪 [INÍCIO: TESTE - TEST EVENTO DO CAMINHO DERIVA O NOME DO RECU]
def test_evento_do_caminho_deriva_o_nome_do_recurso_e_do_metodo() -> None:
    """O nome do evento e um CONTRATO de leitura: os recursos reais ficam cobertos aqui."""
    assert evento_do_caminho("POST", "/api/transactions") == "transaction.created"
    assert evento_do_caminho("PUT", "/api/transactions/t1") == "transaction.updated"
    assert evento_do_caminho("PATCH", "/api/transactions/t1") == "transaction.updated"
    assert evento_do_caminho("DELETE", "/api/transactions/t1") == "transaction.deleted"

    assert evento_do_caminho("POST", "/api/categories") == "category.created"
    assert evento_do_caminho("PUT", "/api/accounts/acc1") == "account.updated"
    assert evento_do_caminho("DELETE", "/api/goals/g1") == "goal.deleted"
    assert (
        evento_do_caminho("POST", "/api/cardStatementPayments")
        == "cardStatementPayment.created"
    )
# 🧪 [FIM: TESTE - TEST EVENTO DO CAMINHO DERIVA O NOME DO RECU]


# 🧪 [INÍCIO: TESTE - TEST EVENTO DO CAMINHO TEM NOMES ESPECIFICOS]
def test_evento_do_caminho_tem_nomes_especificos_para_acoes_com_significado_proprio() -> None:
    """Pagar a fatura nao e "criar statement"; conciliar nao e um "update" qualquer."""
    assert evento_do_caminho("POST", "/api/statements/pay") == "statement.paid"
    assert (
        evento_do_caminho("PATCH", "/api/transactions/t1/reconciliation")
        == "transaction.reconciled"
    )
# 🧪 [FIM: TESTE - TEST EVENTO DO CAMINHO TEM NOMES ESPECIFICOS]


# 🧪 [INÍCIO: TESTE - TEST ROTAS DE PREVIA E LEITURA NAO TEM EVENT]
def test_rotas_de_previa_e_leitura_nao_tem_evento() -> None:
    """Previa de PDF responde 2xx mas NAO grava; leitura nao gera evento nenhum."""
    assert evento_do_caminho("POST", "/api/imports/pdf") is None
    assert evento_do_caminho("POST", "/api/imports/pdf/analisar") is None
    assert evento_do_caminho("GET", "/api/transactions") is None
    assert evento_do_caminho("POST", "/health") is None
# 🧪 [FIM: TESTE - TEST ROTAS DE PREVIA E LEITURA NAO TEM EVENT]
# 🧪 [FIM: TESTE - REALTIME]

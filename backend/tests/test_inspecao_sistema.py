# 🧪 [INÍCIO: TESTE - INSPECAO_SISTEMA]
"""Inspecao automatica do SERVIDOR: saude, avisos, tempo real e webhooks.

Reune num lugar so o que precisa continuar de pe depois de QUALQUER alteracao. Os arquivos
especificos (test_openfinance, test_mercadopago, test_realtime...) cobrem o detalhe; aqui o alvo e
a superficie: nenhuma rota de leitura pode queimar 500, o health tem de dizer a verdade, os erros
tem de vir com mensagem legivel e os webhooks publicos nunca podem criar nada a partir do corpo.
"""
from __future__ import annotations

from fastapi.testclient import TestClient

from backend.app.config import settings
from backend.app.main import app
from backend.app.registry import RESOURCES
from backend.app.services.realtime import gerenciador


# ============ saude do servidor ============


# 🧪 [INÍCIO: TESTE - TEST RAIZ APONTA PARA O HEALTH E PARA A DOCU]
def test_raiz_aponta_para_o_health_e_para_a_documentacao(client: TestClient) -> None:
    corpo = client.get("/").json()
    assert corpo["health"] == "/api/health"
    assert corpo["name"]
# 🧪 [FIM: TESTE - TEST RAIZ APONTA PARA O HEALTH E PARA A DOCU]


# 🧪 [INÍCIO: TESTE - TEST HEALTH TEM O CONTRATO COMPLETO E NAO ME]
def test_health_tem_o_contrato_completo_e_nao_mente(client: TestClient) -> None:
    """Fora de producao o health detalha; sem banco configurado ele NAO pode dizer "ok"."""
    resposta = client.get("/api/health")
    assert resposta.status_code == 200, resposta.text
    corpo = resposta.json()

    for chave in (
        "status",
        "boot",
        "database",
        "authEnabled",
        "resources",
        "schema",
        "missing",
        "envSeen",
        "realtimeConnections",
    ):
        assert chave in corpo, f"health sem a chave {chave}"

    assert corpo["resources"] == len(RESOURCES)
    # A suite roda sem Supabase (SUPABASE_DB_URL vazio): dizer "ok" aqui seria mentira.
    assert corpo["database"] == "nao configurado"
    assert corpo["status"] == "degradado"
    assert isinstance(corpo["missing"], list)
# 🧪 [FIM: TESTE - TEST HEALTH TEM O CONTRATO COMPLETO E NAO ME]


# 🧪 [INÍCIO: TESTE - TEST HEALTH EM PRODUCAO NAO VAZA CONTAGEM NE]
def test_health_em_producao_nao_vaza_contagem_nem_erro_do_banco(
    client: TestClient, monkeypatch
) -> None:
    monkeypatch.setattr(settings, "app_env", "production")
    corpo = client.get("/api/health").json()

    assert "resources" not in corpo
    assert "database" not in corpo
    assert "authEnabled" not in corpo
    assert "boot" in corpo


# ============ varredura de rotas ============
# 🧪 [FIM: TESTE - TEST HEALTH EM PRODUCAO NAO VAZA CONTAGEM NE]


# 🧪 [INÍCIO: TESTE - TEST NENHUMA ROTA ESTA REGISTRADA DUAS VEZES]
def test_nenhuma_rota_esta_registrada_duas_vezes() -> None:
    vistas: set[tuple[str, str]] = set()
    duplicadas: list[tuple[str, str]] = []
    for rota in app.routes:
        caminho = getattr(rota, "path", "")
        metodos = getattr(rota, "methods", None)
        if not caminho or not metodos:
            continue
        for metodo in metodos:
            chave = (metodo, caminho)
            if chave in vistas:
                duplicadas.append(chave)
            vistas.add(chave)
    assert duplicadas == [], f"rotas duplicadas: {duplicadas}"
# 🧪 [FIM: TESTE - TEST NENHUMA ROTA ESTA REGISTRADA DUAS VEZES]


# 🧪 [INÍCIO: TESTE - TEST NENHUMA ROTA DE LEITURA RESPONDE 500]
def test_nenhuma_rota_de_leitura_responde_500(client: TestClient) -> None:
    """Percorre a superficie GET real e exige que nada queime 500.

    Rotas com `{}` precisam de id e ficam de fora; o alvo e a leitura "global" que a tela chama no
    boot. Uma rota nova que estoure aqui aparece antes de chegar ao usuario.
    """
    problemas: list[tuple[str, int]] = []
    for rota in app.routes:
        caminho = getattr(rota, "path", "")
        metodos = getattr(rota, "methods", set()) or set()
        if "GET" not in metodos or "{" in caminho or not caminho.startswith("/api"):
            continue
        resposta = client.get(caminho)
        if resposta.status_code >= 500:
            problemas.append((caminho, resposta.status_code))
    assert problemas == [], f"rotas de leitura com 500: {problemas}"
# 🧪 [FIM: TESTE - TEST NENHUMA ROTA DE LEITURA RESPONDE 500]


# 🧪 [INÍCIO: TESTE - TEST ERRO DEVOLVIDO TEM MENSAGEM LEGIVEL]
def test_erro_devolvido_tem_mensagem_legivel(client: TestClient) -> None:
    """4xx sempre com `detail` textual (e sem stacktrace) — e isso que a tela mostra."""
    resposta = client.get("/api/transactions/nao-existe")
    assert resposta.status_code == 404
    detalhe = resposta.json().get("detail")
    assert isinstance(detalhe, str) and detalhe.strip()
    assert "Traceback" not in resposta.text


# ============ tempo real ============
# 🧪 [FIM: TESTE - TEST ERRO DEVOLVIDO TEM MENSAGEM LEGIVEL]


# 🧪 [INÍCIO: TESTE - TEST TEMPO REAL ENTREGA O ENVELOPE E LIBERA ]
def test_tempo_real_entrega_o_envelope_e_libera_a_conexao(client: TestClient) -> None:
    with client.websocket_connect("/api/ws") as websocket:
        assert gerenciador.total() == 1
        gerenciador.publicar(
            None,
            ["transactions"],
            source="inspecao",
            evento="transaction.created",
            acao="create",
        )
        envelope = websocket.receive_json()

    assert envelope["type"] == "data.changed"
    assert envelope["resources"] == ["transactions"]
    assert envelope["event"] == "transaction.created"
    assert envelope["action"] == "create"
    assert gerenciador.total() == 0


# ============ webhooks (publicos) ============
# 🧪 [FIM: TESTE - TEST TEMPO REAL ENTREGA O ENVELOPE E LIBERA ]


# 🧪 [INÍCIO: TESTE - TEST WEBHOOK OPENFINANCE IGNORA O QUE NAO E ]
def test_webhook_openfinance_ignora_o_que_nao_e_nosso(client: TestClient, monkeypatch) -> None:
    monkeypatch.setattr(settings, "pluggy_webhook_secret", "")

    sem_item = client.post("/api/openfinance/webhook", json={"event": "item/updated"})
    assert sem_item.status_code == 200
    assert sem_item.json() == {"ignored": True}

    desconhecido = client.post(
        "/api/openfinance/webhook", json={"event": "item/created", "itemId": "nao-e-nosso"}
    )
    assert desconhecido.status_code == 200
    assert desconhecido.json() == {"ignored": True}
# 🧪 [FIM: TESTE - TEST WEBHOOK OPENFINANCE IGNORA O QUE NAO E ]


# 🧪 [INÍCIO: TESTE - TEST WEBHOOK OPENFINANCE RECUSA SEGREDO ERRA]
def test_webhook_openfinance_recusa_segredo_errado(client: TestClient, monkeypatch) -> None:
    monkeypatch.setattr(settings, "pluggy_webhook_secret", "segredo")
    resposta = client.post("/api/openfinance/webhook", json={"itemId": "qualquer"})
    assert resposta.status_code == 401
# 🧪 [FIM: TESTE - TEST WEBHOOK OPENFINANCE RECUSA SEGREDO ERRA]


# 🧪 [INÍCIO: TESTE - TEST WEBHOOK MERCADOPAGO DESLIGADO RESPONDE ]
def test_webhook_mercadopago_desligado_responde_404(client: TestClient, monkeypatch) -> None:
    monkeypatch.setattr(settings, "mercadopago_enabled", False)
    monkeypatch.setattr(settings, "mercadopago_webhook_secret", "")
    resposta = client.post("/api/mercadopago/webhook", json={"data": {"id": 1}})
    assert resposta.status_code == 404
# 🧪 [FIM: TESTE - TEST WEBHOOK MERCADOPAGO DESLIGADO RESPONDE ]


# 🧪 [INÍCIO: TESTE - TEST WEBHOOK MERCADOPAGO RECUSA SEGREDO ERRA]
def test_webhook_mercadopago_recusa_segredo_errado(client: TestClient, monkeypatch) -> None:
    monkeypatch.setattr(settings, "mercadopago_enabled", True)
    monkeypatch.setattr(settings, "mercadopago_webhook_secret", "segredo")
    resposta = client.post("/api/mercadopago/webhook", json={"data": {"id": 1}})
    assert resposta.status_code == 401
# 🧪 [FIM: TESTE - TEST WEBHOOK MERCADOPAGO RECUSA SEGREDO ERRA]
# 🧪 [FIM: TESTE - INSPECAO_SISTEMA]

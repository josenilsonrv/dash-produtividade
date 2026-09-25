# 🧪 [INÍCIO: TESTE - OBSERVABILITY]
"""F5 — observabilidade: logs estruturados em JSON + Sentry condicional.

O que `docs/prompt-p3-arquitetura-lacunas.md` exige nesta fase:

- sem `SENTRY_DSN`, o boot continua normal (teste);
- um erro 500 de teste chega ao Sentry **sem** vazar credencial;
- a base de logs estruturados funciona sem dependencia externa.

O Sentry e testado com um `sentry_sdk` FALSO no `sys.modules`: o que se prova aqui e que a
integracao (captura no handler + `before_send`) age, sem depender de rede nem de um DSN real.
"""
from __future__ import annotations

import json
import logging
import sys
import types

import pytest
from fastapi.testclient import TestClient

from backend.app.config import settings
from backend.app.logs import (
    FormatadorJson,
    instalar_logs_estruturados,
    pseudonimizar,
    sem_segredo,
)
from backend.app.main import app as fastapi_app
from backend.app.services import observability

SEGREDO = "senha-super-secreta-do-teste"
URL = f"postgresql+psycopg://postgres.projeto:{SEGREDO}@db.projeto.supabase.co:5432/postgres"


@pytest.fixture(autouse=True)
# 🧪 [INÍCIO: TESTE - SENTRY DESLIGADO]
def sentry_desligado():
    """Cada teste decide o estado; ao final o processo volta a ficar com o Sentry desligado."""
    observability.desligar()
    yield
    observability.desligar()


# ============ boot sem DSN ============
# 🧪 [FIM: TESTE - SENTRY DESLIGADO]


# 🧪 [INÍCIO: TESTE - TEST SEM DSN O SENTRY FICA DESLIGADO E O BOO]
def test_sem_dsn_o_sentry_fica_desligado_e_o_boot_e_normal(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "sentry_dsn", "")

    assert observability.iniciar_sentry() is False
    assert observability.ativo() is False
    assert client.get("/api/health").status_code == 200
# 🧪 [FIM: TESTE - TEST SEM DSN O SENTRY FICA DESLIGADO E O BOO]


# 🧪 [INÍCIO: TESTE - TEST DSN PREENCHIDO SEM O PACOTE NAO DERRUBA]
def test_dsn_preenchido_sem_o_pacote_nao_derruba_o_boot(monkeypatch: pytest.MonkeyPatch) -> None:
    """Pacote ausente = segue sem Sentry (os logs JSON continuam)."""
    monkeypatch.setattr(settings, "sentry_dsn", "https://chave@exemplo.ingest.sentry.io/1")
    monkeypatch.setitem(sys.modules, "sentry_sdk", None)  # `import` levanta ImportError

    assert observability.iniciar_sentry() is False
    assert observability.ativo() is False


# ============ redacao (before_send) ============
# 🧪 [FIM: TESTE - TEST DSN PREENCHIDO SEM O PACOTE NAO DERRUBA]


# 🧪 [INÍCIO: TESTE - TEST BEFORE SEND REDIGE CREDENCIAIS EM TODO ]
def test_before_send_redige_credenciais_em_todo_o_evento() -> None:
    evento = {
        "message": f"falha em {URL}",
        "extra": {
            "url": URL,
            "token": "https://api.exemplo.com/x?token=eyJhbGciOiJIUzI1NiJ9.abc",
            "caminho": "https://api.exemplo.com/x?ok=1",
        },
        "breadcrumbs": [{"message": URL}],
    }

    limpo = observability.sem_segredos_no_evento(evento, None)
    texto = json.dumps(limpo)

    assert SEGREDO not in texto
    assert "***:***@" in texto
    assert "token=***" in texto
    # O que nao e segredo continua legivel (o log precisa diagnosticar).
    assert "db.projeto.supabase.co:5432/postgres" in texto
# 🧪 [FIM: TESTE - TEST BEFORE SEND REDIGE CREDENCIAIS EM TODO ]


# 🧪 [INÍCIO: TESTE - TEST CAPTURAR EXCECAO USA O SDK QUANDO ATIVO]
def test_capturar_excecao_usa_o_sdk_quando_ativo(monkeypatch: pytest.MonkeyPatch) -> None:
    capturadas: list[BaseException] = []
    falso = types.ModuleType("sentry_sdk")
    falso.capture_exception = lambda exc=None, **_kw: capturadas.append(exc)  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "sentry_sdk", falso)
    monkeypatch.setattr(observability, "_ativo", True)

    erro = RuntimeError("algo quebrou")

    assert observability.capturar_excecao(erro) is True
    assert capturadas == [erro]
# 🧪 [FIM: TESTE - TEST CAPTURAR EXCECAO USA O SDK QUANDO ATIVO]


# 🧪 [INÍCIO: TESTE - TEST CAPTURAR EXCECAO DESLIGADO E NO OP]
def test_capturar_excecao_desligado_e_no_op() -> None:
    observability.desligar()
    assert observability.capturar_excecao(RuntimeError("x")) is False


# ============ o 500 de teste chega (integracao) ============
# 🧪 [FIM: TESTE - TEST CAPTURAR EXCECAO DESLIGADO E NO OP]


# 🧪 [INÍCIO: TESTE - TEST ERRO 500 ACIONA A CAPTURA E O EVENTO NA]
def test_erro_500_aciona_a_captura_e_o_evento_nao_carrega_credencial(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    capturadas: list[BaseException] = []
    falso = types.ModuleType("sentry_sdk")
    falso.capture_exception = lambda exc=None, **_kw: capturadas.append(exc)  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "sentry_sdk", falso)
    monkeypatch.setattr(observability, "_ativo", True)

    async def quebra() -> None:
        raise RuntimeError(f"falha ao conectar em {URL}")

    fastapi_app.add_api_route("/api/_teste/erro", quebra, methods=["GET"])
    try:
        with TestClient(fastapi_app, raise_server_exceptions=False) as cliente:
            resposta = cliente.get("/api/_teste/erro")
    finally:
        fastapi_app.router.routes = [
            rota
            for rota in fastapi_app.router.routes
            if getattr(rota, "path", "") != "/api/_teste/erro"
        ]

    assert resposta.status_code == 500
    assert resposta.json()["detail"] == "Erro interno no servidor."
    assert len(capturadas) == 1

    # O evento que sairia do processo passa por `before_send` — a senha nao sai.
    evento = observability.sem_segredos_no_evento(
        {"exception": {"values": [{"value": str(capturadas[0])}]}}, None
    )
    assert SEGREDO not in json.dumps(evento)


# ============ logs estruturados ============
# 🧪 [FIM: TESTE - TEST ERRO 500 ACIONA A CAPTURA E O EVENTO NA]


# 🧪 [INÍCIO: TESTE - TEST LOG JSON TEM OS CAMPOS E NAO VAZA SEGRE]
def test_log_json_tem_os_campos_e_nao_vaza_segredo() -> None:
    formatador = FormatadorJson()
    registro = logging.LogRecord(
        name="backend.app.teste",
        level=logging.INFO,
        pathname=__file__,
        lineno=1,
        msg="acesso a %s",
        args=(URL,),
        exc_info=None,
    )
    registro.metodo = "GET"
    registro.rota = "/api/transactions"
    registro.status = 200
    registro.duration_ms = 12.5
    registro.request_id = "abc123"
    registro.usuario = "deadbeef"

    evento = json.loads(formatador.format(registro))

    assert evento["level"] == "INFO"
    assert evento["logger"] == "backend.app.teste"
    assert evento["metodo"] == "GET"
    assert evento["rota"] == "/api/transactions"
    assert evento["status"] == 200
    assert evento["duration_ms"] == 12.5
    assert evento["request_id"] == "abc123"
    assert evento["usuario"] == "deadbeef"
    # A mensagem foi montada a partir da URL: sai mascarada, nunca crua.
    assert SEGREDO not in json.dumps(evento)
    assert "***:***@" in evento["message"]
# 🧪 [FIM: TESTE - TEST LOG JSON TEM OS CAMPOS E NAO VAZA SEGRE]


# 🧪 [INÍCIO: TESTE - TEST LOG JSON REDIGE O TRACEBACK]
def test_log_json_redige_o_traceback() -> None:
    formatador = FormatadorJson()
    erro: BaseException | None = None
    try:
        raise RuntimeError(f'missing "=" after {URL}')
    except RuntimeError as exc:  # pragma: no cover - so para montar o exc_info
        erro = exc

    registro = logging.LogRecord(
        name="backend.app.teste",
        level=logging.ERROR,
        pathname=__file__,
        lineno=1,
        msg="erro",
        args=(),
        exc_info=(type(erro), erro, erro.__traceback__),
    )

    evento = json.loads(formatador.format(registro))

    assert SEGREDO not in json.dumps(evento)
    assert "Traceback" in evento["excecao"]
# 🧪 [FIM: TESTE - TEST LOG JSON REDIGE O TRACEBACK]


# 🧪 [INÍCIO: TESTE - TEST PSEUDONIMIZAR E ESTAVEL E NAO DEVOLVE O]
def test_pseudonimizar_e_estavel_e_nao_devolve_o_id() -> None:
    assert pseudonimizar(None) == ""
    assert pseudonimizar("") == ""

    primeiro = pseudonimizar("usuario-123")
    assert primeiro == pseudonimizar("usuario-123")
    assert primeiro != pseudonimizar("outro")
    assert "usuario-123" not in primeiro
    assert len(primeiro) == 12
# 🧪 [FIM: TESTE - TEST PSEUDONIMIZAR E ESTAVEL E NAO DEVOLVE O]


# 🧪 [INÍCIO: TESTE - TEST INSTALAR LOGS ESTRUTURADOS E IDEMPOTENT]
def test_instalar_logs_estruturados_e_idempotente() -> None:
    instalar_logs_estruturados()
    instalar_logs_estruturados()

    raiz = logging.getLogger()
    handlers_json = [h for h in raiz.handlers if getattr(h, "_logs_json", False)]

    assert len(handlers_json) == 1, "o handler JSON nao pode ser empilhado a cada chamada"
# 🧪 [FIM: TESTE - TEST INSTALAR LOGS ESTRUTURADOS E IDEMPOTENT]


# 🧪 [INÍCIO: TESTE - TEST SEM SEGREDO SEGUE VALENDO NOS LOGS]
def test_sem_segredo_segue_valendo_nos_logs() -> None:
    """Guarda de coerencia com o modulo de redacao (F5 nao afrouxa nada)."""
    assert sem_segredo(URL) != URL
# 🧪 [FIM: TESTE - TEST SEM SEGREDO SEGUE VALENDO NOS LOGS]

# 🧪 [FIM: TESTE - OBSERVABILITY]

# 🧪 [INÍCIO: TESTE - LOGS_SEM_SEGREDO]
"""Guarda contra credencial em log.

Nasceu de um vazamento real: uma URL `postgresql+psycopg://usuario:senha@host` foi entregue
crua ao `psycopg` e o texto da EXCECAO (com a senha dentro) apareceu no terminal. Aqui se
garante que o mesmo nao acontece no log do servidor: mensagem, argumentos e TRACEBACK saem
mascarados — inclusive no `logger.exception` do handler de erro do FastAPI.
"""
from __future__ import annotations

import io
import logging

from backend.app.logs import (
    FiltroDeSegredos,
    FormatadorSemSegredos,
    instalar_filtro_de_segredos,
    sem_segredo,
)

SEGREDO = "senha-super-secreta-do-teste"
URL = (
    "postgresql+psycopg://postgres.projeto:"
    f"{SEGREDO}@db.projeto.supabase.co:5432/postgres"
)


# 🧪 [INÍCIO: TESTE - TEST MASCARA A CREDENCIAL E PRESERVA O RESTO]
def test_mascara_a_credencial_e_preserva_o_resto() -> None:
    limpa = sem_segredo(f"falha ao conectar em {URL}")

    assert SEGREDO not in limpa
    assert "***:***@" in limpa
    # O resto da URL continua legivel de proposito — e o que ajuda a diagnosticar.
    assert "db.projeto.supabase.co:5432/postgres" in limpa
# 🧪 [FIM: TESTE - TEST MASCARA A CREDENCIAL E PRESERVA O RESTO]


# 🧪 [INÍCIO: TESTE - TEST E IDEMPOTENTE E NAO MEXE EM TEXTO SEM C]
def test_e_idempotente_e_nao_mexe_em_texto_sem_credencial() -> None:
    assert sem_segredo(sem_segredo(URL)) == sem_segredo(URL)
    assert sem_segredo("https://dash-produtividade.pages.dev/api/health") == (
        "https://dash-produtividade.pages.dev/api/health"
    )
# 🧪 [FIM: TESTE - TEST E IDEMPOTENTE E NAO MEXE EM TEXTO SEM C]


# 🧪 [INÍCIO: TESTE - TEST OUTROS ESQUEMAS TAMBEM SAO MASCARADOS]
def test_outros_esquemas_tambem_sao_mascarados() -> None:
    for texto in (
        "redis://usuario:senha@host:6379/0",
        "https://usuario:senha@exemplo.com/caminho",
        "amqp://a:b@host",
    ):
        assert "senha" not in sem_segredo(texto)
# 🧪 [FIM: TESTE - TEST OUTROS ESQUEMAS TAMBEM SAO MASCARADOS]


# 🧪 [INÍCIO: TESTE - TEST TOKEN EM QUERY STRING SAI MASCARADO]
def test_token_em_query_string_sai_mascarado() -> None:
    """O caminho real: o uvicorn registra `"WebSocket /api/ws?token=<JWT>" [accepted]`."""
    jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyLTEifQ.assinatura"
    linha = f'127.0.0.1:5000 - "WebSocket /api/ws?token={jwt}" [accepted]'

    limpa = sem_segredo(linha)

    assert jwt not in limpa
    assert "/api/ws?token=***" in limpa
    # A aspa do log continua no lugar (senao a linha vira ruido ilegivel).
    assert limpa.endswith('" [accepted]')
# 🧪 [FIM: TESTE - TEST TOKEN EM QUERY STRING SAI MASCARADO]


# 🧪 [INÍCIO: TESTE - TEST PARAMETROS SENSIVEIS E PRESERVA OS INOF]
def test_parametros_sensiveis_e_preserva_os_inofensivos() -> None:
    for texto in (
        "https://api.exemplo.com/retorno?secret=abc123&ok=1",
        "https://api.exemplo.com/x?api_key=abc123",
        "https://api.exemplo.com/x?a=1&password=abc123",
    ):
        assert "abc123" not in sem_segredo(texto)

    # Parametro comum nao e mascarado — o log continua util para diagnosticar.
    assert sem_segredo("GET /api/transactions?page=2&limit=50") == (
        "GET /api/transactions?page=2&limit=50"
    )
# 🧪 [FIM: TESTE - TEST PARAMETROS SENSIVEIS E PRESERVA OS INOF]


# 🧪 [INÍCIO: TESTE - TEST FILTRO LIMPA MENSAGEM E ARGUMENTOS]
def test_filtro_limpa_mensagem_e_argumentos() -> None:
    registro = logging.LogRecord(
        name="teste",
        level=logging.ERROR,
        pathname=__file__,
        lineno=1,
        msg="conexao falhou: %s",
        args=(URL,),
        exc_info=None,
    )

    assert FiltroDeSegredos().filter(registro) is True

    mensagem = registro.getMessage()
    assert SEGREDO not in mensagem
    assert "***:***@" in mensagem
# 🧪 [FIM: TESTE - TEST FILTRO LIMPA MENSAGEM E ARGUMENTOS]


# 🧪 [INÍCIO: TESTE - TEST TRACEBACK SAI MASCARADO]
def test_traceback_sai_mascarado() -> None:
    """O caminho do vazamento real: era a EXCECAO que carregava a URL."""
    formatador = FormatadorSemSegredos(logging.Formatter("%(levelname)s %(message)s"))
    error: BaseException | None = None

    try:
        raise RuntimeError(f'missing "=" after {URL}')
    except RuntimeError as exc:  # pragma: no cover - so para montar o exc_info
        error = exc

    registro = logging.LogRecord(
        name="teste",
        level=logging.ERROR,
        pathname=__file__,
        lineno=1,
        msg="erro inesperado",
        args=(),
        exc_info=(type(error), error, error.__traceback__),
    )

    saida = formatador.format(registro)

    assert SEGREDO not in saida
    assert "***:***@" in saida
    assert "Traceback" in saida
# 🧪 [FIM: TESTE - TEST TRACEBACK SAI MASCARADO]


# 🧪 [INÍCIO: TESTE - TEST INSTALAR PROTEGE UM HANDLER REAL DE PON]
def test_instalar_protege_um_handler_real_de_ponta_a_ponta() -> None:
    """Prova de integracao: um handler com formatter proprio passa a mascarar."""
    logger = logging.getLogger("teste-segredos")
    logger.propagate = False
    stream = io.StringIO()
    handler = logging.StreamHandler(stream)
    handler.setFormatter(logging.Formatter("%(levelname)s %(message)s"))
    logger.addHandler(handler)

    try:
        instalar_filtro_de_segredos()
        logger.error("falhou em %s", URL)
        saida = stream.getvalue()
    finally:
        logger.removeHandler(handler)

    assert SEGREDO not in saida
    assert "***:***@" in saida
# 🧪 [FIM: TESTE - TEST INSTALAR PROTEGE UM HANDLER REAL DE PON]


# 🧪 [INÍCIO: TESTE - TEST INSTALAR E IDEMPOTENTE]
def test_instalar_e_idempotente() -> None:
    instalar_filtro_de_segredos()
    instalar_filtro_de_segredos()

    raiz = logging.getLogger()
    filtros = [item for item in raiz.filters if isinstance(item, FiltroDeSegredos)]

    assert len(filtros) == 1, "o filtro nao pode ser empilhado a cada chamada"
# 🧪 [FIM: TESTE - TEST INSTALAR E IDEMPOTENTE]
# 🧪 [FIM: TESTE - LOGS_SEM_SEGREDO]

# 🚀 [INÍCIO: BACKEND - LOGS]
"""Redacao de credenciais nos logs.

Motivo concreto (incidente real): ao diagnosticar o schema atrasado, a URL de conexao foi
entregue crua ao `psycopg` e a EXCECAO reproduziu a conninfo inteira — senha incluida — no
terminal. O vazamento nao veio de um `print` da senha: veio da mensagem de erro carregando a
URL. Enquanto isso depender da disciplina de quem debuga, vai acontecer de novo em um log do
Render (que costuma ser copiado para outro lugar).

O que este modulo faz: troca `esquema://usuario:senha@host` por `esquema://***:***@host` e
`?token=...`/`&secret=...` por `?token=***` em TODA mensagem registrada — inclusive no
traceback de `logger.exception`, que e por onde a URL costuma vazar (o traceback e montado pelo
`Formatter`, nao pelos argumentos do registro).

O segundo padrao tem motivo proprio: o token do canal de tempo real vai na QUERY STRING (o
navegador nao permite header `Authorization` em `new WebSocket`) e o uvicorn registra
`"WebSocket /api/ws?token=..." [accepted]` a cada conexao — ou seja, o JWT do usuario cairia no
log do Render em cada reconexao.
"""
from __future__ import annotations

import contextvars
import hashlib
import json
import logging
import re
from datetime import datetime, timezone

# `esquema://usuario:senha@` — cobre postgresql+psycopg, postgres, http, redis, amqp...
PADRAO_DE_CREDENCIAL = re.compile(r"([a-zA-Z][a-zA-Z0-9+.\-]*://)[^:@/\s]+:[^@/\s]+@")
MASCARA = r"\1***:***@"

# Parametro de URL que carrega credencial (`?token=`, `&secret=`, `?api_key=`...). A classe de
# caracteres para na aspa de proposito: o uvicorn registra o caminho entre `"`.
PADRAO_DE_PARAMETRO = re.compile(
    r"(?i)([?&](?:token|access_token|refresh_token|secret|api_key|apikey|password|senha)=)[^&\s\"']+"
)
MASCARA_DE_PARAMETRO = r"\1***"


# 🚀 [INÍCIO: BACKEND - LOGS - SEM SEGREDO]
def sem_segredo(texto: str) -> str:
    """Redige credenciais da URL: a dupla `usuario:senha` e os parametros sensiveis.

    Idempotente: aplicar de novo em um texto ja mascarado nao muda nada. O resto da URL
    (host, porta, banco, caminho) continua legivel de proposito — e o que ajuda a diagnosticar.
    """
    return PADRAO_DE_PARAMETRO.sub(
        MASCARA_DE_PARAMETRO, PADRAO_DE_CREDENCIAL.sub(MASCARA, texto)
    )
# 🚀 [FIM: BACKEND - LOGS - SEM SEGREDO]


# 🚀 [INÍCIO: BACKEND - LOGS - LIMPAR]
def _limpar(valor: object) -> object:
    return sem_segredo(valor) if isinstance(valor, str) else valor
# 🚀 [FIM: BACKEND - LOGS - LIMPAR]


# 🚀 [INÍCIO: BACKEND - LOGS - FILTRO DE SEGREDOS]
class FiltroDeSegredos(logging.Filter):
    """Limpa a mensagem e os argumentos de cada registro ANTES de ele ser formatado."""

    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.msg, str):
            record.msg = sem_segredo(record.msg)

        if isinstance(record.args, tuple):
            record.args = tuple(_limpar(arg) for arg in record.args)
        elif isinstance(record.args, dict):
            record.args = {chave: _limpar(valor) for chave, valor in record.args.items()}

        return True
# 🚀 [FIM: BACKEND - LOGS - FILTRO DE SEGREDOS]


# 🚀 [INÍCIO: BACKEND - LOGS - FORMATADOR SEM SEGREDOS]
class FormatadorSemSegredos(logging.Formatter):
    """Envolve um `Formatter` existente limpando o resultado final.

    Existe alem do filtro porque o TRACEBACK de `logger.exception` nao passa por
    `record.msg`/`record.args`: quem monta o texto e o formatter. Sem isto, um
    `psycopg.OperationalError: ... postgres://usuario:senha@host` sairia intacto no log.
    """

    def __init__(self, base: logging.Formatter | None = None) -> None:
        super().__init__()
        self._base = base or logging.Formatter()

    def format(self, record: logging.LogRecord) -> str:  # noqa: A003 (assinatura do logging)
        return sem_segredo(self._base.format(record))
# 🚀 [FIM: BACKEND - LOGS - FORMATADOR SEM SEGREDOS]


# 🚀 [INÍCIO: BACKEND - LOGS - LOGGERS EXISTENTES]
def _loggers_existentes() -> list[logging.Logger]:
    """O raiz e todos os loggers ja criados (o uvicorn cria os dele antes de importar o app)."""
    raiz = logging.getLogger()
    registrados = [
        objeto
        for objeto in logging.Logger.manager.loggerDict.values()
        if isinstance(objeto, logging.Logger)
    ]
    return [raiz, *registrados]
# 🚀 [FIM: BACKEND - LOGS - LOGGERS EXISTENTES]


# 🚀 [INÍCIO: BACKEND - LOGS - INSTALAR FILTRO DE SEGREDOS]
def instalar_filtro_de_segredos() -> None:
    """Aplica a redacao no logging do processo inteiro (idempotente).

    Cobre as duas pontas: os loggers (mensagem/argumentos) e os handlers (traceback, via
    formatter). Assim funciona tanto para os nossos `logger.error(...)` quanto para o que o
    uvicorn ja tinha configurado antes de a aplicacao ser importada.
    """
    filtro = FiltroDeSegredos()

    for logger in _loggers_existentes():
        if not any(isinstance(item, FiltroDeSegredos) for item in logger.filters):
            logger.addFilter(filtro)

        for handler in logger.handlers:
            if not any(isinstance(item, FiltroDeSegredos) for item in handler.filters):
                handler.addFilter(filtro)
            if not isinstance(handler.formatter, FormatadorSemSegredos):
                handler.setFormatter(FormatadorSemSegredos(handler.formatter))


# ============ F5: logs estruturados em JSON ============


# Contexto da requisicao, preenchido pelo middleware (`main.registrar_requisicao`). `contextvars`
# (e nao um dict global) porque cada requisicao roda no proprio contexto: sem isso, requisicoes
# concorrentes misturariam o `request_id` uma da outra.
REQUEST_ID: contextvars.ContextVar[str] = contextvars.ContextVar("request_id", default="")
# Ja PSEUDONIMO (hash): o id cru do usuario nunca vai para o log.
USUARIO: contextvars.ContextVar[str] = contextvars.ContextVar("usuario", default="")
ROTA: contextvars.ContextVar[str] = contextvars.ContextVar("rota", default="")

# Campos extras que o `FormatadorJson` promove para o topo do objeto (o resto é ignorado).
_EXTRAS_PERMITIDOS = ("metodo", "rota", "status", "duration_ms", "request_id", "usuario")
# 🚀 [FIM: BACKEND - LOGS - INSTALAR FILTRO DE SEGREDOS]


# 🚀 [INÍCIO: BACKEND - LOGS - PSEUDONIMIZAR]
def pseudonimizar(user_id: str | None) -> str:
    """Hash curto e estavel do id do usuario — correlaciona sem identificar (LGPD).

    Estavel de proposito: assim da para seguir "as requisicoes do usuario X" num periodo sem
    guardar o `sub` do Supabase. Vazio continua vazio (requisicao anonima).
    """
    if not user_id:
        return ""
    return hashlib.sha256(user_id.encode("utf-8")).hexdigest()[:12]
# 🚀 [FIM: BACKEND - LOGS - PSEUDONIMIZAR]


# 🚀 [INÍCIO: BACKEND - LOGS - FORMATADOR JSON]
class FormatadorJson(logging.Formatter):
    """Registro em UMA linha JSON, pronta para um agregador de logs.

    `sem_segredo` é aplicado na mensagem e, de novo, na string final: e a ultima barreira antes
    de a linha sair — o mesmo motivo do `FormatadorSemSegredos` (um segredo pode chegar por um
    `extra` que ninguem previu).
    """

    def format(self, record: logging.LogRecord) -> str:  # noqa: A003 (assinatura do logging)
        evento: dict[str, object] = {
            "ts": datetime.now(timezone.utc).isoformat(timespec="milliseconds"),
            "level": record.levelname,
            "logger": record.name,
            "message": sem_segredo(record.getMessage()),
        }

        request_id = REQUEST_ID.get() or getattr(record, "request_id", "")
        if request_id:
            evento["request_id"] = request_id
        usuario = USUARIO.get() or getattr(record, "usuario", "")
        if usuario:
            evento["usuario"] = usuario
        rota = ROTA.get() or getattr(record, "rota", "")
        if rota:
            evento["rota"] = rota

        for campo in _EXTRAS_PERMITIDOS:
            valor = getattr(record, campo, None)
            if valor not in (None, ""):
                evento[campo] = valor

        if record.exc_info:
            evento["excecao"] = sem_segredo(self.formatException(record.exc_info))

        return sem_segredo(json.dumps(evento, ensure_ascii=False, default=str))
# 🚀 [FIM: BACKEND - LOGS - FORMATADOR JSON]


# 🚀 [INÍCIO: BACKEND - LOGS - FILTRO DO APP]
class FiltroDoApp(logging.Filter):
    """Deixa passar so os loggers da APLICACAO.

    Sem isto, o handler JSON no logger raiz duplicaria cada linha do uvicorn (que ja tem o
    handler dele) — o log ficaria com duas versoes do mesmo fato. O que nos interessa aqui e o
    que a nossa aplicacao registra.
    """

    def filter(self, record: logging.LogRecord) -> bool:
        return record.name == "backend" or record.name.startswith("backend.")
# 🚀 [FIM: BACKEND - LOGS - FILTRO DO APP]


# 🚀 [INÍCIO: BACKEND - LOGS - INSTALAR LOGS ESTRUTURADOS]
def instalar_logs_estruturados() -> None:
    """Instala o handler JSON no logger raiz (idempotente).

    Ligado SEMPRE (independente do Sentry): e a base de observabilidade sem dependencia nova.
    A saida vai para o `stderr`, que e onde o Render coleta.
    """
    raiz = logging.getLogger()
    if any(getattr(handler, "_logs_json", False) for handler in raiz.handlers):
        return

    handler = logging.StreamHandler()
    handler.setFormatter(FormatadorJson())
    handler.addFilter(FiltroDoApp())
    handler.addFilter(FiltroDeSegredos())
    handler._logs_json = True  # type: ignore[attr-defined]  # marca para a idempotencia
    raiz.addHandler(handler)

    if raiz.level in (logging.NOTSET, logging.WARNING):
        raiz.setLevel(logging.INFO)


__all__ = [
    "FiltroDeSegredos",
    "FiltroDoApp",
    "FormatadorJson",
    "FormatadorSemSegredos",
    "REQUEST_ID",
    "ROTA",
    "USUARIO",
    "instalar_filtro_de_segredos",
    "instalar_logs_estruturados",
    "pseudonimizar",
    "sem_segredo",
]
# 🚀 [FIM: BACKEND - LOGS - INSTALAR LOGS ESTRUTURADOS]

# 🚀 [FIM: BACKEND - LOGS]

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

import logging
import re

# `esquema://usuario:senha@` — cobre postgresql+psycopg, postgres, http, redis, amqp...
PADRAO_DE_CREDENCIAL = re.compile(r"([a-zA-Z][a-zA-Z0-9+.\-]*://)[^:@/\s]+:[^@/\s]+@")
MASCARA = r"\1***:***@"

# Parametro de URL que carrega credencial (`?token=`, `&secret=`, `?api_key=`...). A classe de
# caracteres para na aspa de proposito: o uvicorn registra o caminho entre `"`.
PADRAO_DE_PARAMETRO = re.compile(
    r"(?i)([?&](?:token|access_token|refresh_token|secret|api_key|apikey|password|senha)=)[^&\s\"']+"
)
MASCARA_DE_PARAMETRO = r"\1***"


def sem_segredo(texto: str) -> str:
    """Redige credenciais da URL: a dupla `usuario:senha` e os parametros sensiveis.

    Idempotente: aplicar de novo em um texto ja mascarado nao muda nada. O resto da URL
    (host, porta, banco, caminho) continua legivel de proposito — e o que ajuda a diagnosticar.
    """
    return PADRAO_DE_PARAMETRO.sub(
        MASCARA_DE_PARAMETRO, PADRAO_DE_CREDENCIAL.sub(MASCARA, texto)
    )


def _limpar(valor: object) -> object:
    return sem_segredo(valor) if isinstance(valor, str) else valor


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


def _loggers_existentes() -> list[logging.Logger]:
    """O raiz e todos os loggers ja criados (o uvicorn cria os dele antes de importar o app)."""
    raiz = logging.getLogger()
    registrados = [
        objeto
        for objeto in logging.Logger.manager.loggerDict.values()
        if isinstance(objeto, logging.Logger)
    ]
    return [raiz, *registrados]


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

# 🔄 [INÍCIO: SERVIÇO - OBSERVABILITY]
"""Sentry condicional (F5 — decisao 13A).

Por que condicional: o projeto tem um plano gratuito e nem toda implantacao quer um servico
externo. Sem `SENTRY_DSN` o Sentry simplesmente NAO liga — e o boot continua normal. Se o
pacote `sentry-sdk` nao estiver instalado (o mesmo caso: nem toda instalacao quer a
dependencia), tambem nao derruba o boot: registra e segue. Os **logs estruturados em JSON**
(`logs.py`) sao a base que funciona sempre, com ou sem Sentry.

Regra de ouro (11B/LGPD): o evento enviado passa por `before_send` -> `logs.sem_segredo`.
Uma conninfo ou um JWT que apareca na mensagem/traceback sai mascarado. `send_default_pii`
fica desligado: o Sentry nao anexa IP/headers/cookies por conta propria.
"""
from __future__ import annotations

import logging
from typing import Any

from ..config import settings
from ..logs import sem_segredo

logger = logging.getLogger(__name__)

# Estado do processo: `True` so depois de um `init` bem-sucedido. Existe para o handler de erro
# nao precisar importar/decidir nada a cada excecao.
_ativo = False


# 🔄 [INÍCIO: SERVIÇO - OBSERVABILITY - ATIVO]
def ativo() -> bool:
    """O Sentry esta ligado de verdade? (usado pelo handler e pelos testes)."""
    return _ativo
# 🔄 [FIM: SERVIÇO - OBSERVABILITY - ATIVO]


# 🔄 [INÍCIO: SERVIÇO - OBSERVABILITY - DESLIGAR]
def desligar() -> None:
    """Marca o Sentry como desligado (os testes usam; nao chama `sentry_sdk`)."""
    global _ativo
    _ativo = False
# 🔄 [FIM: SERVIÇO - OBSERVABILITY - DESLIGAR]


# 🔄 [INÍCIO: SERVIÇO - OBSERVABILITY - REDIGIR]
def _redigir(valor: Any) -> Any:
    """Aplica `sem_segredo` recursivamente em strings de um evento do Sentry."""
    if isinstance(valor, str):
        return sem_segredo(valor)
    if isinstance(valor, dict):
        return {chave: _redigir(item) for chave, item in valor.items()}
    if isinstance(valor, (list, tuple)):
        return [_redigir(item) for item in valor]
    return valor
# 🔄 [FIM: SERVIÇO - OBSERVABILITY - REDIGIR]


# 🔄 [INÍCIO: SERVIÇO - OBSERVABILITY - SEM SEGREDOS NO EVENTO]
def sem_segredos_no_evento(evento: dict[str, Any], _hint: Any) -> dict[str, Any]:
    """`before_send`: limpa o evento inteiro antes de ele sair do processo.

    Assinatura exigida pelo `sentry_sdk` (`(event, hint) -> event`).
    """
    return _redigir(evento)
# 🔄 [FIM: SERVIÇO - OBSERVABILITY - SEM SEGREDOS NO EVENTO]


# 🔄 [INÍCIO: SERVIÇO - OBSERVABILITY - INICIAR SENTRY]
def iniciar_sentry() -> bool:
    """Liga o Sentry se houver DSN E o pacote. Nunca levanta — devolve se ligou.

    Chamado no `lifespan` (startup). Sem DSN: `False` + log. Com DSN mas sem pacote: `False` +
    aviso. Com DSN e pacote: `init` com amostragem baixa e `before_send` de redacao.
    """
    global _ativo

    dsn = settings.sentry_dsn.strip()
    if not dsn:
        logger.info("Sentry desligado: SENTRY_DSN vazio (logs estruturados seguem ativos).")
        return False
    if _ativo:
        return True

    try:
        import sentry_sdk  # import tardio: e opcional na instalacao
    except Exception:  # noqa: BLE001 - pacote ausente/instalacao quebrada: seguir sem Sentry
        logger.warning(
            "Sentry configurado (SENTRY_DSN preenchido), mas o pacote `sentry-sdk` nao esta "
            "instalado. Seguindo com os logs estruturados."
        )
        return False

    try:
        sentry_sdk.init(
            dsn=dsn,
            traces_sample_rate=settings.sentry_traces_sample_rate,
            send_default_pii=False,
            before_send=sem_segredos_no_evento,
        )
    except Exception:  # noqa: BLE001 - dsn invalido/rede: nao pode impedir o boot
        logger.exception("Falha ao iniciar o Sentry; seguindo com os logs estruturados.")
        return False

    _ativo = True
    logger.info(
        "Sentry iniciado (traces_sample_rate=%.2f).", settings.sentry_traces_sample_rate
    )
    return True
# 🔄 [FIM: SERVIÇO - OBSERVABILITY - INICIAR SENTRY]


# 🔄 [INÍCIO: SERVIÇO - OBSERVABILITY - CAPTURAR EXCECAO]
def capturar_excecao(exc: BaseException) -> bool:
    """Envia a excecao ao Sentry, se estiver ligado. Devolve se enviou.

    Nunca levanta: observabilidade nao pode virar uma segunda falha durante o erro.
    """
    if not _ativo:
        return False
    try:
        import sentry_sdk

        sentry_sdk.capture_exception(exc)
    except Exception:  # noqa: BLE001
        logger.debug("Falha ao enviar a excecao ao Sentry.")
        return False
    return True


__all__ = [
    "ativo",
    "capturar_excecao",
    "desligar",
    "iniciar_sentry",
    "sem_segredos_no_evento",
]
# 🔄 [FIM: SERVIÇO - OBSERVABILITY - CAPTURAR EXCECAO]
# 🔄 [FIM: SERVIÇO - OBSERVABILITY]

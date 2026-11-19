# 🔄 [INÍCIO: SERVIÇO - PUSH]
"""Web Push (VAPID) para os lembretes das metas.

O navegador se inscreve (`src/services/push.ts`) e o backend guarda o endpoint + chaves em
`pushSubscriptions`. Na hora de avisar, este modulo cifra a mensagem com `pywebpush` e entrega ao
servico de push do fabricante.

Duas travas de robustez:

- **Opcional de verdade:** sem as chaves VAPID (ou sem o pacote `pywebpush`) nada e enviado e o
  servidor continua funcionando — a tela mostra "indisponivel". E o mesmo tratamento da fila de
  importacao e do Sentry.
- **Assinatura morta sai da tabela:** `404`/`410` do servico de push significa que o navegador
  desinstalou/expirou a inscricao; ela e removida para nao ser tentada de novo para sempre.
"""
from __future__ import annotations

import json
import logging
from typing import Any, Mapping

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..models import PushSubscription

logger = logging.getLogger(__name__)


# 🔄 [INÍCIO: SERVIÇO - PUSH - DISPONIVEL]
def _pywebpush() -> tuple[Any, Any]:
    """Importa `pywebpush` sob demanda. `(webpush, WebPushException)` ou `(None, None)`."""
    try:
        from pywebpush import WebPushException, webpush
    except Exception:  # noqa: BLE001 - pacote ausente nao pode derrubar o boot
        return None, None
    return webpush, WebPushException


def push_disponivel() -> bool:
    """`True` quando ha chaves VAPID E a biblioteca instalada."""
    return settings.push_configured and _pywebpush()[0] is not None


def chave_publica() -> str:
    """Chave VAPID publica (vai para o navegador na inscricao)."""
    return settings.vapid_public_key.strip()
# 🔄 [FIM: SERVIÇO - PUSH - DISPONIVEL]


# 🔄 [INÍCIO: SERVIÇO - PUSH - ENVIAR]
def _info_da_assinatura(assinatura: PushSubscription) -> dict[str, Any]:
    return {
        "endpoint": assinatura.endpoint,
        "keys": {"p256dh": assinatura.p256dh, "auth": assinatura.auth},
    }


def enviar_para_usuario(
    db: Session,
    user_id: str | None,
    payload: Mapping[str, Any],
) -> dict[str, int]:
    """Envia o aviso para TODOS os dispositivos do usuario.

    Devolve contadores (`sent`, `failed`, `removed`, `subscriptions`, `skipped`) — o resultado e
    usado pelo endpoint de teste e pelos lembretes, nunca pelo fluxo financeiro.
    """
    consulta = select(PushSubscription)
    consulta = (
        consulta.where(PushSubscription.userId == user_id)
        if user_id is not None
        else consulta.where(PushSubscription.userId.is_(None))
    )
    assinaturas = list(db.execute(consulta).scalars().all())
    resultado = {
        "sent": 0,
        "failed": 0,
        "removed": 0,
        "skipped": 0,
        "subscriptions": len(assinaturas),
    }
    if not assinaturas:
        return resultado

    webpush, webpush_exception = _pywebpush()
    if webpush is None or not settings.push_configured:
        resultado["skipped"] = len(assinaturas)
        return resultado

    corpo = json.dumps(dict(payload), ensure_ascii=False)
    for assinatura in assinaturas:
        try:
            webpush(
                subscription_info=_info_da_assinatura(assinatura),
                data=corpo,
                vapid_private_key=settings.vapid_private_key.strip(),
                vapid_claims={
                    "sub": settings.vapid_subject.strip() or "mailto:contato@fincontrol.app"
                },
                timeout=10,
            )
            resultado["sent"] += 1
        except Exception as exc:  # noqa: BLE001 - uma assinatura ruim nao derruba as outras
            status = getattr(getattr(exc, "response", None), "status_code", None)
            if webpush_exception is not None and isinstance(exc, webpush_exception) and status in (
                404,
                410,
            ):
                db.delete(assinatura)
                resultado["removed"] += 1
            else:
                resultado["failed"] += 1
                logger.warning("Push: falha ao enviar (status=%s): %s", status, exc)

    if resultado["removed"]:
        db.commit()
    return resultado
# 🔄 [FIM: SERVIÇO - PUSH - ENVIAR]
# 🔄 [FIM: SERVIÇO - PUSH]

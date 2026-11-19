# 🔄 [INÍCIO: ROTA - PUSH]
"""Inscricao de DISPOSITIVOS para Web Push + aviso de teste.

A inscricao e do DONO do token (`userId`), nao de um workspace: o mesmo usuario pode ter o app no
celular e no PC. A tabela fica FORA do CRUD generico (`registry.RESOURCES`) de proposito — o
`endpoint`/`auth` sao segredos do dispositivo, como a trilha de auditoria.
"""
from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..domain.dates import today_iso
from ..models import PushSubscription
from ..security import get_current_user_id
from ..services import push

router = APIRouter(prefix="/api/push", tags=["notificacoes"])


# 🔄 [INÍCIO: ROTA - PUSH - CHAVE PUBLICA]
@router.get("/key")
def public_key() -> dict[str, Any]:
    """Chave VAPID publica que o navegador usa para se inscrever.

    Responde 503 quando o servidor nao tem as chaves: e o sinal que a tela usa para mostrar
    "indisponivel" em vez de um erro sem explicação.
    """
    if not settings.push_configured:
        raise HTTPException(503, "Web Push nao configurado neste servidor.")
    return {"publicKey": push.chave_publica()}
# 🔄 [FIM: ROTA - PUSH - CHAVE PUBLICA]


# 🔄 [INÍCIO: ROTA - PUSH - INSCRICAO]
@router.post("/subscriptions", status_code=201)
def subscribe(
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Guarda (ou atualiza) a inscricao do dispositivo do usuario logado.

    O MESMO `endpoint` que voltar a se inscrever e atualizado no lugar — nunca duplica a linha
    (o navegador pode reenviar depois de um F5).
    """
    endpoint = str(payload.get("endpoint") or "").strip()
    chaves = payload.get("keys") or {}
    p256dh = str(chaves.get("p256dh") or "").strip()
    auth = str(chaves.get("auth") or "").strip()
    if not endpoint or not p256dh or not auth:
        raise HTTPException(422, "Assinatura incompleta: endpoint, p256dh e auth sao obrigatorios.")

    existente = db.execute(
        select(PushSubscription).where(PushSubscription.endpoint == endpoint)
    ).scalar_one_or_none()
    user_agent = str(payload.get("userAgent") or "")[:255]
    if existente is not None:
        existente.userId = user_id
        existente.p256dh = p256dh
        existente.auth = auth
        existente.userAgent = user_agent
        db.commit()
        db.refresh(existente)
        return {"subscription": existente.to_dict(), "updated": True}

    assinatura = PushSubscription(
        id=str(uuid.uuid4()),
        userId=user_id,
        endpoint=endpoint,
        p256dh=p256dh,
        auth=auth,
        userAgent=user_agent,
        createdAt=today_iso(),
    )
    db.add(assinatura)
    db.commit()
    db.refresh(assinatura)
    return {"subscription": assinatura.to_dict(), "updated": False}


@router.delete("/subscriptions")
def unsubscribe(
    endpoint: str = Query(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, bool]:
    """Remove a inscricao do dispositivo (desligar os lembretes na tela)."""
    assinatura = db.execute(
        select(PushSubscription).where(PushSubscription.endpoint == endpoint)
    ).scalar_one_or_none()
    if assinatura is None:
        return {"ok": True, "removed": False}
    if user_id is not None and assinatura.userId not in (None, user_id):
        raise HTTPException(403, "Assinatura de outro usuario.")
    db.delete(assinatura)
    db.commit()
    return {"ok": True, "removed": True}
# 🔄 [FIM: ROTA - PUSH - INSCRICAO]


# 🔄 [INÍCIO: ROTA - PUSH - TESTE]
@router.post("/test")
def test_push(
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Envia um aviso de teste para os dispositivos do usuario (botao da tela)."""
    if not push.push_disponivel():
        raise HTTPException(503, "Web Push nao configurado neste servidor.")
    resultado = push.enviar_para_usuario(
        db,
        user_id,
        {
            "title": "FINCONTROL",
            "body": "Notificacoes ativadas neste dispositivo.",
            "tag": "fincontrol-teste",
            "url": "/",
        },
    )
    return {"ok": resultado["sent"] > 0, **resultado}
# 🔄 [FIM: ROTA - PUSH - TESTE]
# 🔄 [FIM: ROTA - PUSH]

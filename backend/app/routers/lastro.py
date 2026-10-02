# 🔄 [INÍCIO: ROTA - LASTRO]
"""Ajuste de lastro pela API (§61): o app cria o lancamento de ajuste das contas `app` negativas.

O sync do provedor NAO ajusta de proposito (a janela importada pode nao ser a FINAL — veja §61): ele
SINALIZA (`saldoSemPontoDePartida`). Quem CRIA o ajuste e' esta rota, chamada pelo app logo depois
da sincronizacao. O middleware de tempo real avisa `transactions`/`accounts`
(`services/realtime.RECURSOS_POR_PREFIXO`), entao os lancamentos de "Ajuste de saldo" aparecem na
tela de Transacoes na hora — sem F5.
"""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException
from sqlalchemy.orm import Session

from ..db import get_db
from ..domain.lastro import ajustar_contas_sem_lastro
from ..security import CurrentUser, get_current_user, owned_workspace_ids

router = APIRouter(prefix="/api/lastro", tags=["lastro"])


# 🔄 [INÍCIO: ROTA - LASTRO - AJUSTAR]
@router.post("/ajustar")
def ajustar(
    payload: dict[str, Any] = Body(default={}),
    db: Session = Depends(get_db),
    user: CurrentUser | None = Depends(get_current_user),
) -> dict[str, Any]:
    """Da' lastro as contas `app` com saldo NEGATIVO do workspace (idempotente).

    Sem `workspaceId`, considera todos os workspaces do usuario. Conta que ja' tem lastro
    ("Ajuste" ou "Saldo inicial") NAO e' tocada: a partir dali a decisao e' do usuario.
    """
    permitidos = owned_workspace_ids(db, user.id) if user is not None else []
    workspace_id = str(payload.get("workspaceId") or "").strip()

    if workspace_id:
        if user is not None and workspace_id not in permitidos:
            raise HTTPException(403, "Acesso negado.")
        alvos: list[str] | None = [workspace_id]
    elif user is None:
        # Desenvolvimento sem auth: visao global, o mesmo espirito das demais rotas.
        alvos = None
    else:
        alvos = list(permitidos)

    resultados = ajustar_contas_sem_lastro(db, workspace_ids=alvos)
    db.commit()
    return {"ajustados": len(resultados), "detalhes": resultados}
# 🔄 [FIM: ROTA - LASTRO - AJUSTAR]
# 🔄 [FIM: ROTA - LASTRO]

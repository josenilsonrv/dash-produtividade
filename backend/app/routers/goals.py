# 🔄 [INÍCIO: ROTA - GOALS]
"""Metas/cofrinhos: movimentacoes NAO geram receita nem despesa (port de §18)."""
from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException
from sqlalchemy.orm import Session

from ..db import get_db
from ..domain.balances import adjust_account
from ..domain.dates import today_iso
from ..models import Goal, GoalMovement
from ..security import get_current_user_id, owned_workspace_ids

router = APIRouter(prefix="/api/goals", tags=["metas"])


# 🔄 [INÍCIO: ROTA - GOALS - CHECK]
def _check(user_id: str | None, db: Session, workspace_id: str | None) -> None:
    if user_id is not None and workspace_id and workspace_id not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, "Acesso negado.")


@router.post("/movements", status_code=201)
# 🔄 [FIM: ROTA - GOALS - CHECK]
# 🔄 [INÍCIO: ROTA - GOALS - CREATE MOVEMENT]
def create_movement(
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Deposita ou retira do cofrinho, atualizando meta e conta (sem DRE)."""
    goal_id = payload.get("goalId")
    goal = db.get(Goal, goal_id) if goal_id else None
    if goal is None:
        raise HTTPException(404, "Meta nao encontrada.")

    amount = float(payload.get("amount") or 0)
    if amount <= 0:
        raise HTTPException(422, "amount deve ser maior que zero.")

    movement_type = payload.get("type") or "deposit"
    account_id = payload.get("accountId")
    _check(user_id, db, goal.workspaceId or payload.get("workspaceId"))

    movement = GoalMovement(
        id=str(uuid.uuid4()),
        workspaceId=payload.get("workspaceId") or goal.workspaceId,
        goalId=goal_id,
        type=movement_type,
        amount=amount,
        date=str(payload.get("date") or today_iso()),
        accountId=account_id,
    )
    db.add(movement)

    delta = amount if movement_type == "deposit" else -amount
    goal.currentAmount = max(float(goal.currentAmount or 0) + delta, 0)

    if account_id:
        # Deposito tira dinheiro da conta; retirada devolve.
        adjust_account(db, account_id, -amount if movement_type == "deposit" else amount)

    db.commit()
    db.refresh(movement)
    db.refresh(goal)
    return {"movement": movement.to_dict(), "goal": goal.to_dict()}


@router.delete("/movements/{movement_id}")
# 🔄 [FIM: ROTA - GOALS - CREATE MOVEMENT]
# 🔄 [INÍCIO: ROTA - GOALS - DELETE MOVEMENT]
def delete_movement(
    movement_id: str,
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Desfaz a movimentacao revertendo meta e conta."""
    movement = db.get(GoalMovement, movement_id)
    if movement is None:
        raise HTTPException(404, "Movimentacao nao encontrada.")
    _check(user_id, db, movement.workspaceId)

    goal = db.get(Goal, movement.goalId)
    if goal is not None:
        delta = -movement.amount if movement.type == "deposit" else movement.amount
        goal.currentAmount = max(float(goal.currentAmount or 0) + delta, 0)

    if movement.accountId:
        adjust_account(
            db,
            movement.accountId,
            movement.amount if movement.type == "deposit" else -movement.amount,
        )

    db.delete(movement)
    db.commit()
    return {"ok": True, "goal": goal.to_dict() if goal else None}
# 🔄 [FIM: ROTA - GOALS - DELETE MOVEMENT]
# 🔄 [FIM: ROTA - GOALS]

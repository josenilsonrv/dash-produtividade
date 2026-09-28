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
from ..domain.lancamentos import remover as remover_lancamento
from ..domain.patrimony_movements import APORTE, RESGATE
from ..domain.patrimony_movements import registrar as registrar_movimentacao
from ..models import Goal, GoalMovement, Transaction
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
    """Deposita ou retira do cofrinho: mexe na META, na CONTA e cria o LANCAMENTO VINCULADO.

    Duas coisas na MESMA transacao (§22/§Saldo):

    1. a META muda de valor — o historico da secao continua sendo o `GoalMovement`;
    2. nasce o LANCAMENTO em Transacoes, vinculado pela meta (`goalId`).

    O efeito no saldo NAO e aplicado aqui na mao: quem aplica e o fluxo unico de lancamentos
    (`balances.apply_effect`, via `patrimony_movements.registrar`) — senao o saldo contaria 2x.
    """
    goal_id = payload.get("goalId")
    goal = db.get(Goal, goal_id) if goal_id else None
    if goal is None:
        raise HTTPException(404, "Meta nao encontrada.")

    amount = float(payload.get("amount") or 0)
    if amount <= 0:
        raise HTTPException(422, "amount deve ser maior que zero.")

    movement_type = payload.get("type") or "deposit"
    account_id = payload.get("accountId")
    workspace_id = payload.get("workspaceId") or goal.workspaceId
    _check(user_id, db, workspace_id)

    try:
        lancamento, goal = registrar_movimentacao(
            db,
            alvo="goal",
            alvo_id=str(goal_id),
            tipo=APORTE if movement_type == "deposit" else RESGATE,
            valor=amount,
            date=str(payload.get("date") or today_iso()),
            account_id=account_id,
            workspace_id=workspace_id,
            user_id=user_id,
        )
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc

    movement = GoalMovement(
        id=str(uuid.uuid4()),
        workspaceId=workspace_id,
        goalId=goal_id,
        type=movement_type,
        amount=amount,
        date=str(payload.get("date") or today_iso()),
        accountId=account_id,
        transactionId=lancamento.id,
    )
    db.add(movement)

    db.commit()
    db.refresh(movement)
    db.refresh(goal)
    return {"movement": movement.to_dict(), "goal": goal.to_dict(), "transaction": lancamento.to_dict()}


@router.delete("/movements/{movement_id}")
# 🔄 [FIM: ROTA - GOALS - CREATE MOVEMENT]
# 🔄 [INÍCIO: ROTA - GOALS - DELETE MOVEMENT]
def delete_movement(
    movement_id: str,
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Desfaz a movimentacao: recompõe a META e apaga o LANCAMENTO vinculado.

    O lancamento e o registro do efeito no saldo, entao apaga-lo ja reverte a conta pelo fluxo
    unico. Movimentacao antiga (sem vinculo, gravada antes desta regra) cai no ajuste direto.
    """
    movement = db.get(GoalMovement, movement_id)
    if movement is None:
        raise HTTPException(404, "Movimentacao nao encontrada.")
    _check(user_id, db, movement.workspaceId)

    goal = db.get(Goal, movement.goalId)
    if goal is not None:
        delta = -movement.amount if movement.type == "deposit" else movement.amount
        goal.currentAmount = max(float(goal.currentAmount or 0) + delta, 0)

    lancamento = db.get(Transaction, movement.transactionId) if movement.transactionId else None
    if lancamento is not None:
        remover_lancamento(db, lancamento)
    elif movement.accountId:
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

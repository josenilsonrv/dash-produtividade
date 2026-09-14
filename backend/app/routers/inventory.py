"""Estoque: movimentos recalculam o saldo do produto (port de `AppContext`, §35)."""
from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import InventoryMovement, InventoryProduct
from ..security import get_current_user_id, owned_workspace_ids

router = APIRouter(prefix="/api/inventory", tags=["estoque"])


def _check(user_id: str | None, db: Session, workspace_id: str | None) -> None:
    if user_id is not None and workspace_id and workspace_id not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, "Acesso negado.")


@router.post("/movements", status_code=201)
def create_movement(
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Registra entrada/saida/ajuste e recalcula a quantidade do produto."""
    product_id = payload.get("productId")
    product = db.get(InventoryProduct, product_id) if product_id else None
    if product is None:
        raise HTTPException(404, "Produto nao encontrado.")

    quantity = float(payload.get("quantity") or 0)
    if quantity < 0:
        raise HTTPException(422, "quantity nao pode ser negativa.")

    movement_type = payload.get("type") or "in"
    _check(user_id, db, product.workspaceId or payload.get("workspaceId"))

    movement = InventoryMovement(
        id=str(uuid.uuid4()),
        workspaceId=payload.get("workspaceId") or product.workspaceId,
        productId=product_id,
        type=movement_type,
        quantity=quantity,
        date=str(payload.get("date") or ""),
        unitCost=payload.get("unitCost"),
        notes=payload.get("notes"),
    )
    db.add(movement)

    current = float(product.quantity or 0)
    if movement_type == "in":
        next_quantity = current + quantity
    elif movement_type == "out":
        next_quantity = current - quantity
    else:  # ajuste: define o saldo final
        next_quantity = quantity
    product.quantity = max(next_quantity, 0)

    db.commit()
    db.refresh(movement)
    db.refresh(product)
    return {"movement": movement.to_dict(), "product": product.to_dict()}


@router.delete("/movements/{movement_id}")
def delete_movement(
    movement_id: str,
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Desfaz o movimento e reverte o saldo (ajustes nao sao revertidos com precisao)."""
    movement = db.get(InventoryMovement, movement_id)
    if movement is None:
        raise HTTPException(404, "Movimento nao encontrado.")
    _check(user_id, db, movement.workspaceId)

    product = db.get(InventoryProduct, movement.productId)
    if product is not None:
        current = float(product.quantity or 0)
        quantity = float(movement.quantity or 0)
        if movement.type == "in":
            reverted = current - quantity
        elif movement.type == "out":
            reverted = current + quantity
        else:
            reverted = current
        product.quantity = max(reverted, 0)

    db.delete(movement)
    db.commit()
    return {"ok": True, "product": product.to_dict() if product else None}

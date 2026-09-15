"""Transacoes: CRUD com EFEITO NO SALDO das contas (port de `AppContext`).

- Criar/editar/excluir um lancamento pago ajusta o saldo da(s) conta(s).
- Editar reverte o efeito antigo antes de aplicar o novo (evita dupla contagem).
"""
from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..domain.balances import apply_effect
from ..domain.dates import today_iso
from ..models import Transaction
from ..schemas import SCHEMAS_BY_TABLE
from ..security import get_current_user_id, owned_workspace_ids

router = APIRouter(prefix="/api/transactions", tags=["transactions"])
SCHEMA = SCHEMAS_BY_TABLE["transactions"]


def _validate(payload: dict[str, Any]) -> dict[str, Any]:
    try:
        return SCHEMA(**payload).model_dump(exclude_unset=True)
    except ValidationError as exc:
        raise HTTPException(422, exc.errors()) from exc


def _scoped(db: Session, user_id: str | None):
    statement = select(Transaction)
    if user_id is not None:
        statement = statement.where(Transaction.workspaceId.in_(owned_workspace_ids(db, user_id)))
    return statement


@router.get("/today")
def today() -> dict[str, str]:
    """Data de hoje do servidor (usada como referencia para gerar ocorrencias)."""
    return {"today": today_iso()}


@router.get("")
def list_transactions(
    type: str | None = None,
    categoryId: str | None = Query(None, alias="categoryId"),
    accountId: str | None = Query(None, alias="accountId"),
    cardId: str | None = Query(None, alias="cardId"),
    workspaceId: str | None = Query(None, alias="workspaceId"),
    status: str | None = None,
    search: str | None = None,
    from_date: str | None = Query(None, alias="from"),
    to_date: str | None = Query(None, alias="to"),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> list[dict[str, Any]]:
    statement = _scoped(db, user_id)
    if type:
        statement = statement.where(Transaction.type == type)
    if categoryId:
        statement = statement.where(Transaction.categoryId == categoryId)
    if accountId:
        statement = statement.where(Transaction.accountId == accountId)
    if cardId:
        statement = statement.where(Transaction.cardId == cardId)
    if workspaceId:
        statement = statement.where(Transaction.workspaceId == workspaceId)
    if status:
        statement = statement.where(Transaction.status == status)
    if from_date:
        statement = statement.where(Transaction.date >= from_date)
    if to_date:
        statement = statement.where(Transaction.date <= to_date)

    items = [row.to_dict() for row in db.execute(statement).scalars().all()]
    if search:
        needle = search.lower()
        items = [item for item in items if needle in str(item.get("description", "")).lower()]
    return items


@router.post("", status_code=201)
def create_transaction(
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    data = _validate(payload)
    data.setdefault("id", payload.get("id") or str(uuid.uuid4()))
    if user_id is not None and data.get("workspaceId"):
        if data["workspaceId"] not in owned_workspace_ids(db, user_id):
            raise HTTPException(403, "Workspace nao pertence ao usuario autenticado.")
    if db.get(Transaction, data["id"]) is not None:
        raise HTTPException(409, "Ja existe uma transacao com esse id.")

    row = Transaction(**data)
    db.add(row)
    db.flush()  # aplica os defaults da coluna (ex.: status='paid') antes de mexer no saldo
    apply_effect(db, row.to_dict(), 1)
    db.commit()
    db.refresh(row)
    return row.to_dict()


@router.put("/{transaction_id}")
def update_transaction(
    transaction_id: str,
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    row = db.get(Transaction, transaction_id)
    if row is None:
        raise HTTPException(404, "Transacao nao encontrada.")
    if user_id is not None and row.workspaceId not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, "Acesso negado.")

    apply_effect(db, row.to_dict(), -1)  # reverte o efeito anterior

    categoria_anterior = row.categoryId
    data = _validate(payload)
    data.pop("id", None)
    for key, value in data.items():
        setattr(row, key, value)

    # Edicao MANUAL da categoria marca a origem (§45): uma regra persistida nunca
    # sobrescreve "manual" (a escolha do usuario prevalece na reaplicacao retroativa).
    if "categoryId" in data and row.categoryId != categoria_anterior:
        if "categorySource" not in data:
            row.categorySource = "manual"

    db.flush()
    apply_effect(db, row.to_dict(), 1)  # aplica o efeito novo
    db.commit()
    db.refresh(row)
    return row.to_dict()


@router.delete("/{transaction_id}")
def delete_transaction(
    transaction_id: str,
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, bool]:
    row = db.get(Transaction, transaction_id)
    if row is None:
        raise HTTPException(404, "Transacao nao encontrada.")
    if user_id is not None and row.workspaceId not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, "Acesso negado.")

    apply_effect(db, row.to_dict(), -1)
    db.delete(row)
    db.commit()
    return {"ok": True}


@router.patch("/{transaction_id}/reconciliation")
def set_reconciliation(
    transaction_id: str,
    reconciled: bool = Body(..., embed=True),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Marca/desmarca a conciliacao de um lancamento (§44)."""
    row = db.get(Transaction, transaction_id)
    if row is None:
        raise HTTPException(404, "Transacao nao encontrada.")
    if user_id is not None and row.workspaceId not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, "Acesso negado.")
    row.reconciled = reconciled
    db.commit()
    db.refresh(row)
    return row.to_dict()


@router.post("/reconcile/pending")
def mark_pending_as_reconciled(
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, int]:
    """Marca como conciliados todos os lancamentos importados ainda pendentes."""
    rows = db.execute(_scoped(db, user_id).where(Transaction.reconciled.is_(False))).scalars().all()
    for row in rows:
        row.reconciled = True
    db.commit()
    return {"reconciled": len(rows)}


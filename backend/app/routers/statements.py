"""Faturas de cartao: pagamento do ciclo e consulta das faturas derivadas."""
from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..domain.balances import adjust_account
from ..domain.dates import today_iso
from ..domain.statements import build_statement, purchases_for_ciclo, reference_month_for_date
from ..models import CardStatementPayment, CreditCard, Transaction
from ..security import get_current_user_id, owned_workspace_ids

router = APIRouter(prefix="/api/statements", tags=["faturas"])


@router.post("/pay", status_code=201)
def pay_statement(
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Quita a fatura do ciclo: compras viram `paid` e a conta escolhida e debitada.

    Nao cria despesa nova — as compras ja eram as despesas (evita contabilizar 2x).
    """
    card_id = payload.get("cardId")
    reference_month = payload.get("referenceMonth")
    account_id = payload.get("accountId")
    workspace_id = payload.get("workspaceId")

    card = db.get(CreditCard, card_id) if card_id else None
    if card is None:
        raise HTTPException(404, "Cartao nao encontrado.")
    if not reference_month:
        raise HTTPException(422, "referenceMonth e obrigatorio.")

    if user_id is not None and card.workspaceId not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, "Acesso negado.")

    statement = select(Transaction).where(
        Transaction.cardId == card_id,
        Transaction.type == "expense",
        Transaction.status.notin_(["paid", "cancelled"]),
    )
    if card.workspaceId:
        statement = statement.where(Transaction.workspaceId == card.workspaceId)

    purchases = [
        row
        for row in db.execute(statement).scalars().all()
        if reference_month_for_date(row.date, card.closingDay or 1) == reference_month
    ]

    for purchase in purchases:
        purchase.status = "paid"
        if account_id:
            adjust_account(db, account_id, -float(purchase.amount or 0))

    payment = CardStatementPayment(
        id=str(uuid.uuid4()),
        workspaceId=workspace_id or card.workspaceId,
        cardId=card_id,
        referenceMonth=reference_month,
        paidAt=today_iso(),
        amount=float(payload.get("amount") or sum(float(p.amount or 0) for p in purchases)),
        accountId=account_id,
    )
    db.add(payment)
    db.commit()
    db.refresh(payment)
    return {"payment": payment.to_dict(), "purchasesPaid": len(purchases)}


@router.get("/{card_id}")
def statements_for_card(
    card_id: str,
    referenceMonth: str | None = Query(None, alias="referenceMonth"),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Fatura do cartao derivada das transacoes (fonte unica de verdade).

    Sem `referenceMonth`, devolve o ciclo ATUAL; com o parametro, devolve o ciclo
    informado (`YYYY-MM`) — usado para consultar faturas passadas.
    """
    card = db.get(CreditCard, card_id)
    if card is None:
        raise HTTPException(404, "Cartao nao encontrado.")
    if user_id is not None and card.workspaceId not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, "Acesso negado.")

    statement = select(Transaction).where(Transaction.cardId == card_id)
    if card.workspaceId:
        statement = statement.where(Transaction.workspaceId == card.workspaceId)
    transactions = [row.to_dict() for row in db.execute(statement).scalars().all()]

    card_dict = card.to_dict()
    reference = referenceMonth or reference_month_for_date(today_iso(), card.closingDay or 1)
    purchases = purchases_for_ciclo(card_dict, transactions, reference)
    return build_statement(card_dict, reference, purchases)

# 🔄 [INÍCIO: ROTA - STATEMENTS]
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
# 🔄 [INÍCIO: ROTA - STATEMENTS - PAY STATEMENT]
def pay_statement(
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Paga a fatura de um ciclo.

    Debita a conta UMA vez pelo valor em aberto e grava o `CardStatementPayment` do ciclo.
    NAO altera o `status` das compras (a situacao da compra e do provedor, §D1=A) e NAO cria
    despesa nova — as compras ja eram as despesas (evita contabilizar 2x). Pagar o mesmo ciclo
    de novo -> 409 (idempotencia por codigo, §D4), com a conta intacta.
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

    # §D4: idempotencia por CODIGO (sem indice unico novo). Se o ciclo ja tem pagamento, nao
    # debitamos de novo — o valor em aberto ja e zero.
    ja_pago = db.execute(
        select(CardStatementPayment).where(
            CardStatementPayment.cardId == card_id,
            CardStatementPayment.referenceMonth == reference_month,
        )
    ).scalars().first()
    if ja_pago is not None:
        raise HTTPException(409, "A fatura deste ciclo ja foi paga.")

    # Compras do ciclo: TODAS as nao canceladas. O `status` da compra NAO define quitacao (§D1=A).
    statement = select(Transaction).where(
        Transaction.cardId == card_id,
        Transaction.type == "expense",
        Transaction.status != "cancelled",
    )
    if card.workspaceId:
        statement = statement.where(Transaction.workspaceId == card.workspaceId)

    purchases = [
        row
        for row in db.execute(statement).scalars().all()
        if reference_month_for_date(row.date, card.closingDay or 1) == reference_month
    ]

    # Valor em aberto do ciclo = total das compras (o ciclo ainda nao tem pagamento).
    open_amount = sum(float(p.amount or 0) for p in purchases)
    if account_id:
        adjust_account(db, account_id, -open_amount)

    payment = CardStatementPayment(
        id=str(uuid.uuid4()),
        workspaceId=workspace_id or card.workspaceId,
        cardId=card_id,
        referenceMonth=reference_month,
        paidAt=today_iso(),
        amount=open_amount,
        accountId=account_id,
    )
    db.add(payment)
    db.commit()
    db.refresh(payment)
    return {"payment": payment.to_dict(), "purchasesPaid": len(purchases)}


@router.get("/{card_id}")
# 🔄 [FIM: ROTA - STATEMENTS - PAY STATEMENT]
# 🔄 [INÍCIO: ROTA - STATEMENTS - STATEMENTS FOR CARD]
def statements_for_card(
    card_id: str,
    referenceMonth: str | None = Query(None, alias="referenceMonth"),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Fatura do cartao derivada das transacoes (fonte unica de verdade).

    Sem `referenceMonth`, devolve o ciclo ATUAL; com o parametro, devolve o ciclo
    informado (`YYYY-MM`) — usado para consultar faturas passadas.

    §D1=A: a quitacao vem do `CardStatementPayment` do ciclo (quando existe), nao do `status`
    das compras.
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

    payment_query = select(CardStatementPayment).where(
        CardStatementPayment.cardId == card_id,
        CardStatementPayment.referenceMonth == reference,
    )
    if card.workspaceId:
        payment_query = payment_query.where(CardStatementPayment.workspaceId == card.workspaceId)
    payment_row = db.execute(payment_query).scalars().first()

    return build_statement(
        card_dict,
        reference,
        purchases,
        payment_row.to_dict() if payment_row is not None else None,
    )
# 🔄 [FIM: ROTA - STATEMENTS - STATEMENTS FOR CARD]
# 🔄 [FIM: ROTA - STATEMENTS]

# 🔄 [INÍCIO: ROTA - STATEMENTS]
"""Faturas de cartao: pagamento do ciclo e consulta das faturas derivadas."""
from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..domain.balances import assert_pagamento_em_conta_corrente
from ..domain.dates import today_iso
from ..domain.lancamentos import categoria_de_transferencia
from ..domain.lancamentos import criar as criar_lancamento
from ..domain.lancamentos import remover as remover_lancamento
from ..domain.statements import build_statement, purchases_for_ciclo, reference_month_for_date
from ..models import CardStatementPayment, CreditCard, Transaction
from ..security import get_current_user_id, owned_workspace_ids

router = APIRouter(prefix="/api/statements", tags=["faturas"])


# 🔄 [INÍCIO: ROTA - STATEMENTS - PAGO SO EM CONTA CORRENTE]
def _assert_conta_do_pagamento(db: Session, account_id: str) -> None:
    """§59: o pagamento da fatura debita uma CONTA CORRENTE — 422 quando nao for.

    A fatura e a UNICA saida de caixa de uma compra de cartao (§D2): paga de uma conta que nao entra
    no Saldo, a compra sumiria do Saldo para sempre. A regra vive no dominio
    (`balances.assert_pagamento_em_conta_corrente`).
    """
    try:
        assert_pagamento_em_conta_corrente(
            db, {"status": "paid", "type": "transfer", "accountId": account_id}
        )
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
# 🔄 [FIM: ROTA - STATEMENTS - PAGO SO EM CONTA CORRENTE]


@router.post("/pay", status_code=201)
# 🔄 [INÍCIO: ROTA - STATEMENTS - PAY STATEMENT]
def pay_statement(
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Paga a fatura de um ciclo.

    Duas coisas na MESMA transacao (§D2):

    1. o ciclo fecha com o `CardStatementPayment` — o HISTORICO da fatura, com a CONTA de onde o
       dinheiro saiu;
    2. o dinheiro sai da conta escolhida por um LANCAMENTO `transfer` VINCULADO ao pagamento
       (`cardStatementPaymentId`): e ele que aparece em Transacoes e que separa "pagou a fatura"
       de "comprou no cartao".

    O lancamento e NEUTRO em receitas/despesas — as compras do ciclo JA sao as despesas —, e o
    efeito no saldo NAO e aplicado aqui na mao: quem aplica e o fluxo unico de lancamentos.

    NAO altera o `status` das compras (a situacao da compra e do provedor, §D1=A). Pagar o mesmo
    ciclo de novo -> 409 (idempotencia por codigo, §D4), com a conta intacta. Sem conta escolhida
    nao ha lancamento: o pagamento fica so registrado no historico.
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

    # §59: a conta que PAGA a fatura tem de ser CORRENTE. Sem conta escolhida nao ha lancamento (o
    # pagamento fica so no historico da fatura, §D2) — aí nao ha caixa para conferir.
    if account_id:
        _assert_conta_do_pagamento(db, str(account_id))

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

    payment_id = str(uuid.uuid4())
    workspace = workspace_id or card.workspaceId

    # O LANCAMENTO VINCULADO (§D2): sai da conta escolhida e vai para Transacoes. Sem conta (ou
    # sem valor), nao ha movimento de caixa — o pagamento fica so no historico da fatura.
    lancamento = None
    if account_id and open_amount > 0:
        lancamento = criar_lancamento(
            db,
            {
                "type": "transfer",
                "description": f"Pagamento de fatura — {card.name} ({reference_month})",
                "amount": open_amount,
                "date": today_iso(),
                "status": "paid",
                "tags": [],
                "isFixed": False,
                "accountId": account_id,
                "toAccountId": "",
                "categoryId": categoria_de_transferencia(db, user_id=user_id),
                "categorySource": "system",
                "cardStatementPaymentId": payment_id,
            },
            source="manual",
            workspace_id=workspace,
        )

    payment = CardStatementPayment(
        id=payment_id,
        workspaceId=workspace,
        cardId=card_id,
        referenceMonth=reference_month,
        paidAt=today_iso(),
        amount=open_amount,
        accountId=account_id,
    )
    db.add(payment)
    db.commit()
    db.refresh(payment)
    if lancamento is not None:
        db.refresh(lancamento)
    return {
        "payment": payment.to_dict(),
        "purchasesPaid": len(purchases),
        "transaction": lancamento.to_dict() if lancamento is not None else None,
    }


@router.delete("/payments/{payment_id}")
# 🔄 [FIM: ROTA - STATEMENTS - PAY STATEMENT]
# 🔄 [INÍCIO: ROTA - STATEMENTS - UNDO PAYMENT]
def undo_payment(
    payment_id: str,
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """DESFAZ o pagamento da fatura: apaga o lancamento vinculado e o registro do ciclo.

    Apagar o lancamento ja estorna a conta pelo fluxo unico — e o ciclo volta a ficar EM ABERTO
    (o valor reaparece em "Em aberto"). Antes nao havia caminho para desfazer: o CRUD generico
    bloqueia escrita em `cardStatementPayments` e o dominio nao tinha esta rota.
    """
    payment = db.get(CardStatementPayment, payment_id)
    if payment is None:
        raise HTTPException(404, "Pagamento de fatura nao encontrado.")
    if user_id is not None and payment.workspaceId not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, "Acesso negado.")

    vinculado = db.execute(
        select(Transaction).where(Transaction.cardStatementPaymentId == payment_id)
    ).scalars().first()
    if vinculado is not None:
        remover_lancamento(db, vinculado)

    db.delete(payment)
    db.commit()
    return {"ok": True}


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

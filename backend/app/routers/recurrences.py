# 🔄 [INÍCIO: ROTA - RECURRENCES]
"""Recorrencias: geracao IDEMPOTENTE das ocorrencias vencidas (port de `lib/recurrence.ts`)."""
from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..domain.dates import today_iso
from ..domain.ignored import ORIGEM_RECORRENCIA
from ..domain.lancamentos import criar as criar_lancamento
from ..domain.recurrence import occurrence_to_transaction, pending_occurrences
from ..models import RecurrenceRule, Transaction
from ..security import get_current_user_id, owned_workspace_ids

router = APIRouter(prefix="/api/recurrences", tags=["recorrencias"])


@router.post("/run")
# 🔄 [INÍCIO: ROTA - RECURRENCES - RUN RECURRENCES]
def run_recurrences(
    payload: dict[str, Any] | None = Body(default=None),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Gera as ocorrencias vencidas de todas as regras ativas.

    Idempotente: rodar novamente nao cria duplicatas, pois cada ocorrencia tem a
    chave deterministica `recurrenceId:occurrenceDate` ja gravada na transacao.
    """
    data = payload or {}
    until = data.get("until") or today_iso()
    workspace_id = data.get("workspaceId")

    rules_statement = select(RecurrenceRule).where(RecurrenceRule.active.is_(True))
    if workspace_id:
        rules_statement = rules_statement.where(RecurrenceRule.workspaceId == workspace_id)
    elif user_id is not None:
        rules_statement = rules_statement.where(
            RecurrenceRule.workspaceId.in_(owned_workspace_ids(db, user_id))
        )

    rules = db.execute(rules_statement).scalars().all()
    if not rules:
        return {"generated": 0, "occurrences": []}

    workspace_ids = {rule.workspaceId for rule in rules if rule.workspaceId}
    transactions_statement = select(Transaction)
    if workspace_ids:
        transactions_statement = transactions_statement.where(
            Transaction.workspaceId.in_(workspace_ids)
        )
    existing = [row.to_dict() for row in db.execute(transactions_statement).scalars().all()]

    pending = pending_occurrences(
        [rule.to_dict() for rule in rules], existing, until
    )

    generated: list[str] = []
    last_by_rule: dict[str, str] = {}
    for rule, date in pending:
        rule_data = rule if isinstance(rule, dict) else rule.to_dict()
        data_row = dict(occurrence_to_transaction(rule_data, date))
        # A categoria da ocorrência vem da REGRA: é decisão, não pode ser reclassificada.
        if data_row.get("categoryId"):
            data_row.setdefault("categorySource", "rule")
        # FLUXO ÚNICO (§M3). As ocorrências nascem PENDENTES, então o efeito no saldo é zero.
        row = criar_lancamento(
            db,
            data_row,
            source=ORIGEM_RECORRENCIA,
            workspace_id=rule_data.get("workspaceId"),
            user_id=user_id,
        )
        generated.append(row.id)

        rule_id = str(rule_data.get("id"))
        current = last_by_rule.get(rule_id)
        if current is None or date > current:
            last_by_rule[rule_id] = date

    for rule_id, date in last_by_rule.items():
        rule_row = db.get(RecurrenceRule, rule_id)
        if rule_row is not None:
            rule_row.lastGeneratedDate = date

    db.commit()
    return {"generated": len(generated), "transactionIds": generated, "lastGenerated": last_by_rule}


@router.get("/pending")
# 🔄 [FIM: ROTA - RECURRENCES - RUN RECURRENCES]
# 🔄 [INÍCIO: ROTA - RECURRENCES - LIST PENDING]
def list_pending(
    until: str | None = None,
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> list[dict[str, Any]]:
    """Ocorrencias vencidas que ainda nao existem (pre-visualizacao)."""
    limit = until or today_iso()

    rules_statement = select(RecurrenceRule).where(RecurrenceRule.active.is_(True))
    if user_id is not None:
        rules_statement = rules_statement.where(
            RecurrenceRule.workspaceId.in_(owned_workspace_ids(db, user_id))
        )
    rules = [row.to_dict() for row in db.execute(rules_statement).scalars().all()]

    transactions_statement = select(Transaction)
    if user_id is not None:
        transactions_statement = transactions_statement.where(
            Transaction.workspaceId.in_(owned_workspace_ids(db, user_id))
        )
    existing = [row.to_dict() for row in db.execute(transactions_statement).scalars().all()]

    return [
        {"ruleId": rule.get("id"), "date": date, "template": rule.get("template")}
        for rule, date in pending_occurrences(rules, existing, limit)
    ]
# 🔄 [FIM: ROTA - RECURRENCES - LIST PENDING]
# 🔄 [FIM: ROTA - RECURRENCES]

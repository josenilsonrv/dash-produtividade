# ⚙️ [INÍCIO: DOMÍNIO - RECURRENCE]
"""Motor de RECORRENCIA (port de `src/lib/recurrence.ts`, §15).

A geracao e IDEMPOTENTE: cada ocorrencia tem uma chave deterministica (`ruleId:data`)
e nunca e criada duas vezes, mesmo rodando o motor repetidas vezes.
"""
from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any

from .dates import add_days_iso, add_months_iso, today_iso

GUARD_LIMIT = 400

RECURRENCE_LABEL = {
    "weekly": "Semanal",
    "biweekly": "Quinzenal",
    "monthly": "Mensal",
    "quarterly": "Trimestral",
    "semiannual": "Semestral",
    "annual": "Anual",
    "custom": "Personalizado",
}


# ⚙️ [INÍCIO: DOMÍNIO - RECURRENCE - NEXT OCCURRENCE DATE]
def next_occurrence_date(rule: Mapping[str, Any], from_date: str) -> str:
    """Proxima data APOS `from_date`, conforme a frequencia da regra."""
    frequency = rule.get("frequency")
    due_day = rule.get("dueDay")

    if frequency == "weekly":
        return add_days_iso(from_date, 7)
    if frequency == "biweekly":
        return add_days_iso(from_date, 14)
    if frequency == "quarterly":
        return add_months_iso(from_date, 3, due_day)
    if frequency == "semiannual":
        return add_months_iso(from_date, 6, due_day)
    if frequency == "annual":
        return add_months_iso(from_date, 12, due_day)
    if frequency == "custom":
        return add_days_iso(from_date, max(int(rule.get("intervalDays") or 30), 1))
    return add_months_iso(from_date, 1, due_day)
# ⚙️ [FIM: DOMÍNIO - RECURRENCE - NEXT OCCURRENCE DATE]


# ⚙️ [INÍCIO: DOMÍNIO - RECURRENCE - DUE OCCURRENCES]
def due_occurrences(rule: Mapping[str, Any], until: str) -> list[str]:
    """Todas as datas da regra ate `until` (respeitando `endDate`)."""
    dates: list[str] = []
    end_date = rule.get("endDate")
    limit = end_date if end_date and end_date < until else until
    cursor = str(rule.get("startDate") or "")

    guard = 0
    while cursor and cursor <= limit and guard < GUARD_LIMIT:
        dates.append(cursor)
        cursor = next_occurrence_date(rule, cursor)
        guard += 1
    return dates
# ⚙️ [FIM: DOMÍNIO - RECURRENCE - DUE OCCURRENCES]


# ⚙️ [INÍCIO: DOMÍNIO - RECURRENCE - OCCURRENCE KEY]
def occurrence_key(rule_id: str, date: str) -> str:
    """Chave deterministica de uma ocorrencia — garante a idempotencia."""
    return f"{rule_id}:{date}"
# ⚙️ [FIM: DOMÍNIO - RECURRENCE - OCCURRENCE KEY]


# ⚙️ [INÍCIO: DOMÍNIO - RECURRENCE - NEXT DUE DATE]
def next_due_date(rule: Mapping[str, Any], from_date: str | None = None) -> str | None:
    """Proxima data da regra a partir de `from_date`."""
    reference = from_date or today_iso()
    cursor = str(rule.get("startDate") or "")
    guard = 0
    while cursor < reference and guard < GUARD_LIMIT:
        cursor = next_occurrence_date(rule, cursor)
        guard += 1
    end_date = rule.get("endDate")
    if end_date and cursor > end_date:
        return None
    return cursor
# ⚙️ [FIM: DOMÍNIO - RECURRENCE - NEXT DUE DATE]


# ⚙️ [INÍCIO: DOMÍNIO - RECURRENCE - MONTHLY EQUIVALENT]
def monthly_equivalent(rule: Mapping[str, Any]) -> float:
    """Equivalente mensal aproximado (para medir o comprometimento da regra)."""
    amount = float((rule.get("template") or {}).get("amount") or 0)
    frequency = rule.get("frequency")
    if frequency == "weekly":
        return (amount * 52) / 12
    if frequency == "biweekly":
        return (amount * 26) / 12
    if frequency == "quarterly":
        return amount / 3
    if frequency == "semiannual":
        return amount / 6
    if frequency == "annual":
        return amount / 12
    if frequency == "custom":
        return (amount * 30) / max(int(rule.get("intervalDays") or 30), 1)
    return amount
# ⚙️ [FIM: DOMÍNIO - RECURRENCE - MONTHLY EQUIVALENT]


# ⚙️ [INÍCIO: DOMÍNIO - RECURRENCE - PENDING OCCURRENCES]
def pending_occurrences(
    rules: Sequence[Mapping[str, Any]],
    transactions: Sequence[Mapping[str, Any]],
    until: str | None = None,
) -> list[tuple[Mapping[str, Any], str]]:
    """Ocorrencias vencidas que AINDA NAO existem (idempotente)."""
    limit = until or today_iso()
    existing = {
        occurrence_key(str(item.get("recurrenceId")), str(item.get("occurrenceDate")))
        for item in transactions
        if item.get("recurrenceId") and item.get("occurrenceDate")
    }

    pending: list[tuple[Mapping[str, Any], str]] = []
    for rule in rules:
        if not rule.get("active"):
            continue
        for date in due_occurrences(rule, limit):
            key = occurrence_key(str(rule.get("id")), date)
            if key in existing:
                continue
            existing.add(key)  # evita duplicar dentro da propria execucao
            pending.append((rule, date))
    return pending
# ⚙️ [FIM: DOMÍNIO - RECURRENCE - PENDING OCCURRENCES]


# ⚙️ [INÍCIO: DOMÍNIO - RECURRENCE - OCCURRENCE TO TRANSACTION]
def occurrence_to_transaction(rule: Mapping[str, Any], date: str) -> dict[str, Any]:
    """Converte uma ocorrencia em lancamento PENDENTE."""
    template = rule.get("template") or {}
    return {
        "type": template.get("type", "expense"),
        "description": template.get("description", ""),
        "amount": template.get("amount", 0),
        "date": date,
        "categoryId": template.get("categoryId", ""),
        "subcategoryId": template.get("subcategoryId"),
        "costCenterId": template.get("costCenterId"),
        "accountId": template.get("accountId", ""),
        "cardId": template.get("cardId"),
        "status": "pending",
        "tags": template.get("tags") or [],
        "notes": template.get("notes"),
        "isFixed": bool(template.get("isFixed")),
        "isRecurring": True,
        "recurrenceId": rule.get("id"),
        "occurrenceDate": date,
    }
# ⚙️ [FIM: DOMÍNIO - RECURRENCE - OCCURRENCE TO TRANSACTION]
# ⚙️ [FIM: DOMÍNIO - RECURRENCE]

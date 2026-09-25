# 🧪 [INÍCIO: TESTE - RECURRENCE_PARITY]
"""Paridade do motor de recorrencia com `src/lib/recurrence.ts` (§15)."""
from __future__ import annotations

from backend.app.domain.dates import add_days_iso, add_months_iso, today_iso
from backend.app.domain.recurrence import (
    due_occurrences,
    monthly_equivalent,
    next_due_date,
    next_occurrence_date,
    occurrence_key,
    occurrence_to_transaction,
    pending_occurrences,
)


# 🧪 [INÍCIO: TESTE - RULE]
def rule(**overrides):
    base = {
        "id": "rule1",
        "active": True,
        "frequency": "monthly",
        "startDate": "2025-01-05",
        "dueDay": 5,
        "template": {
            "type": "expense",
            "description": "Aluguel",
            "amount": 2200,
            "categoryId": "cat1",
            "accountId": "acc1",
            "isFixed": True,
            "tags": ["fixo"],
        },
    }
    base.update(overrides)
    return base
# 🧪 [FIM: TESTE - RULE]


# 🧪 [INÍCIO: TESTE - TEST ADD DAYS E ADD MONTHS COM AJUSTE DE FIM]
def test_add_days_e_add_months_com_ajuste_de_fim_de_mes() -> None:
    assert add_days_iso("2025-01-01", 7) == "2025-01-08"
    assert add_days_iso("2025-01-01", -1) == "2024-12-31"
    assert add_months_iso("2025-01-31", 1) == "2025-02-28"
    assert add_months_iso("2024-01-31", 1) == "2024-02-29"  # ano bissexto
    assert add_months_iso("2025-01-05", 1, 15) == "2025-02-15"
# 🧪 [FIM: TESTE - TEST ADD DAYS E ADD MONTHS COM AJUSTE DE FIM]


# 🧪 [INÍCIO: TESTE - TEST NEXT OCCURRENCE DATE POR FREQUENCIA]
def test_next_occurrence_date_por_frequencia() -> None:
    assert next_occurrence_date(rule(frequency="weekly"), "2025-01-01") == "2025-01-08"
    assert next_occurrence_date(rule(frequency="biweekly"), "2025-01-01") == "2025-01-15"
    assert next_occurrence_date(rule(frequency="monthly", dueDay=5), "2025-01-05") == "2025-02-05"
    assert next_occurrence_date(rule(frequency="quarterly", dueDay=5), "2025-01-05") == "2025-04-05"
    assert next_occurrence_date(rule(frequency="semiannual", dueDay=5), "2025-01-05") == "2025-07-05"
    assert next_occurrence_date(rule(frequency="annual", dueDay=5), "2025-01-05") == "2026-01-05"
    assert next_occurrence_date(rule(frequency="custom", intervalDays=10), "2025-01-05") == "2025-01-15"
    # Sem intervalo definido, o custom usa 30 dias.
    assert next_occurrence_date(rule(frequency="custom"), "2025-01-05") == "2025-02-04"
# 🧪 [FIM: TESTE - TEST NEXT OCCURRENCE DATE POR FREQUENCIA]


# 🧪 [INÍCIO: TESTE - TEST DUE OCCURRENCES RESPEITA END DATE]
def test_due_occurrences_respeita_end_date() -> None:
    assert due_occurrences(rule(), "2025-04-01") == ["2025-01-05", "2025-02-05", "2025-03-05"]
    assert due_occurrences(rule(endDate="2025-02-28"), "2025-04-01") == ["2025-01-05", "2025-02-05"]
# 🧪 [FIM: TESTE - TEST DUE OCCURRENCES RESPEITA END DATE]


# 🧪 [INÍCIO: TESTE - TEST OCCURRENCE KEY E IDEMPOTENCIA]
def test_occurrence_key_e_idempotencia() -> None:
    assert occurrence_key("rule1", "2025-01-05") == "rule1:2025-01-05"

    transactions = [
        {
            "id": "t1",
            "recurrenceId": "rule1",
            "occurrenceDate": "2025-01-05",
        }
    ]
    # A ocorrencia de janeiro ja existe; so fevereiro e marco estao pendentes.
    pending = pending_occurrences([rule()], transactions, "2025-03-31")
    assert [date for _, date in pending] == ["2025-02-05", "2025-03-05"]

    # Rodando de novo com tudo ja gravado, nada e gerado.
    todas = transactions + [
        {"id": "t2", "recurrenceId": "rule1", "occurrenceDate": "2025-02-05"},
        {"id": "t3", "recurrenceId": "rule1", "occurrenceDate": "2025-03-05"},
    ]
    assert pending_occurrences([rule()], todas, "2025-03-31") == []
# 🧪 [FIM: TESTE - TEST OCCURRENCE KEY E IDEMPOTENCIA]


# 🧪 [INÍCIO: TESTE - TEST REGRA INATIVA NAO GERA]
def test_regra_inativa_nao_gera() -> None:
    assert pending_occurrences([rule(active=False)], [], "2025-03-31") == []
# 🧪 [FIM: TESTE - TEST REGRA INATIVA NAO GERA]


# 🧪 [INÍCIO: TESTE - TEST OCCURRENCE TO TRANSACTION NASCE PENDENT]
def test_occurrence_to_transaction_nasce_pendente() -> None:
    generated = occurrence_to_transaction(rule(), "2025-02-05")
    assert generated["status"] == "pending"
    assert generated["isRecurring"] is True
    assert generated["recurrenceId"] == "rule1"
    assert generated["occurrenceDate"] == "2025-02-05"
    assert generated["amount"] == 2200
    assert generated["tags"] == ["fixo"]
# 🧪 [FIM: TESTE - TEST OCCURRENCE TO TRANSACTION NASCE PENDENT]


# 🧪 [INÍCIO: TESTE - TEST MONTHLY EQUIVALENT]
def test_monthly_equivalent() -> None:
    assert monthly_equivalent(rule()) == 2200
    assert monthly_equivalent(rule(frequency="annual")) == 2200 / 12
    assert round(monthly_equivalent(rule(frequency="weekly")), 2) == round(2200 * 52 / 12, 2)
    assert round(monthly_equivalent(rule(frequency="custom", intervalDays=30)), 2) == 2200
# 🧪 [FIM: TESTE - TEST MONTHLY EQUIVALENT]


# 🧪 [INÍCIO: TESTE - TEST NEXT DUE DATE]
def test_next_due_date() -> None:
    assert next_due_date(rule(), "2025-03-01") == "2025-03-05"
    assert next_due_date(rule(endDate="2025-02-05"), "2025-03-01") is None
# 🧪 [FIM: TESTE - TEST NEXT DUE DATE]
# 🧪 [FIM: TESTE - RECURRENCE_PARITY]

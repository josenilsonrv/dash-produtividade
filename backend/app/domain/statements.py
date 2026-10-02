# ⚙️ [INÍCIO: DOMÍNIO - STATEMENTS]
"""Motor de FATURAS de cartao (port de `src/lib/creditCardStatements.ts`).

A fatura e um CICLO de fechamento (dia de fechamento -> dia de vencimento), e nao o
mes de calendario. Tudo aqui e DERIVADO das transacoes do cartao.
"""
from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from .dates import add_days_iso, clamp_day, days_between_iso, month_label, shift_month, today_iso, to_iso
from .finance_rules import classificacao_da_fatura


# ⚙️ [INÍCIO: DOMÍNIO - STATEMENTS - REFERENCE MONTH FOR DATE]
def reference_month_for_date(date: str, closing_day: int) -> str:
    """Mes de referencia da fatura em que uma compra cai (`YYYY-MM`)."""
    year, month, day = (int(part) for part in date.split("-"))
    if day > closing_day:
        month += 1
        if month > 12:
            month = 1
            year += 1
    return f"{year}-{str(month).zfill(2)}"
# ⚙️ [FIM: DOMÍNIO - STATEMENTS - REFERENCE MONTH FOR DATE]


# ⚙️ [INÍCIO: DOMÍNIO - STATEMENTS - CYCLE FOR MONTH]
def cycle_for_month(reference_month: str, closing_day: int, due_day: int) -> dict[str, str]:
    """Ciclo de fatura a partir do MES de referencia."""
    year, month = (int(part) for part in reference_month.split("-"))
    closing_date = to_iso(year, month, clamp_day(year, month, closing_day))

    prev_month = month - 1
    prev_year = year
    if prev_month < 1:
        prev_month = 12
        prev_year -= 1
    period_start = add_days_iso(
        to_iso(prev_year, prev_month, clamp_day(prev_year, prev_month, closing_day)), 1
    )

    due_month = month
    due_year = year
    if due_day <= closing_day:
        due_month += 1
        if due_month > 12:
            due_month = 1
            due_year += 1
    due_date = to_iso(due_year, due_month, clamp_day(due_year, due_month, due_day))

    return {
        "referenceMonth": reference_month,
        "periodStart": period_start,
        "closingDate": closing_date,
        "dueDate": due_date,
    }
# ⚙️ [FIM: DOMÍNIO - STATEMENTS - CYCLE FOR MONTH]


# ⚙️ [INÍCIO: DOMÍNIO - STATEMENTS - CARD PURCHASES]
def card_purchases(card_id: str, transactions: list[Mapping[str, Any]]) -> list[Mapping[str, Any]]:
    """Compras do cartao (despesas nao canceladas)."""
    return [
        t
        for t in transactions
        if t.get("cardId") == card_id and t.get("type") == "expense" and t.get("status") != "cancelled"
    ]
# ⚙️ [FIM: DOMÍNIO - STATEMENTS - CARD PURCHASES]


# ⚙️ [INÍCIO: DOMÍNIO - STATEMENTS - STATEMENT OPEN AMOUNT]
def statement_open_amount(
    card: Mapping[str, Any],
    transactions: list[Mapping[str, Any]],
    payments: list[Mapping[str, Any]] | None = None,
) -> float:
    """Limite ocupado do cartao: compras dos ciclos SEM pagamento registrado (§11.3).

    Derivado do `CardStatementPayment` do ciclo — NAO do `status` da compra (§D1=A). Uma compra
    que veio `paid` do provedor nao quita a fatura; um ciclo pago zera o valor em aberto e um
    ciclo sem pagamento entra pelo total. Assim o cartao do Open Finance mostra limite usado e
    passivo reais (antes, com tudo `paid`, os dois ficavam zerados).

    O pagamento e filtrado pelo CARTAO (`cardId`): o ciclo pago de um cartao nao pode zerar o
    ciclo de mesmo nome de OUTRO cartao. Era exatamente a divergencia com o espelho do front
    (`openCardAmount`, que sempre filtrou) — corrigida na C3, com teste em
    `test_statements_parity.py::test_faturas_abertas_soma_o_aberto_de_todos_os_cartoes`.
    """
    closing_day = int(card.get("closingDay") or 1)
    card_id = str(card.get("id") or "")
    pagos = {
        str(p.get("referenceMonth") or "")
        for p in (payments or [])
        if str(p.get("cardId") or "") == card_id
    }
    return sum(
        float(t.get("amount") or 0)
        for t in card_purchases(card_id, transactions)
        if reference_month_for_date(str(t.get("date") or ""), closing_day) not in pagos
    )
# ⚙️ [FIM: DOMÍNIO - STATEMENTS - STATEMENT OPEN AMOUNT]


# ⚙️ [INÍCIO: DOMÍNIO - STATEMENTS - BUILD STATEMENT]
def build_statement(
    card: Mapping[str, Any],
    reference_month: str,
    purchases: list[Mapping[str, Any]],
    payment: Mapping[str, Any] | None = None,
) -> dict[str, Any]:
    """Monta uma fatura a partir do ciclo e das compras que caem nele.

    `payment` e o `CardStatementPayment` do ciclo (quando existe). §D1=A: a quitacao da fatura vem
    DESSE registro, nunca do `status` da compra — uma compra `POSTED`/`paid` do provedor nao pode
    fazer a fatura parecer paga.
    """
    cycle = cycle_for_month(reference_month, int(card.get("closingDay") or 1), int(card.get("dueDay") or 1))
    total = sum(float(t.get("amount") or 0) for t in purchases)
    paid_amount = min(total, float(payment.get("amount") or 0)) if payment else 0.0
    open_amount = total - paid_amount
    today = today_iso()

    # CLASSIFICACAO UNICA (`aberta`/`pendente`/`atrasada`/`paga`): a MESMA regra da tela, do
    # lancamento e da compra de cartao (`finance_rules.classificacao_da_fatura`). "Fechada" deixou
    # de existir como rotulo proprio: ciclo fechado e nao pago e "pendente".
    status = classificacao_da_fatura(
        total=total,
        open_amount=open_amount,
        closing_date=str(cycle["closingDate"]),
        due_date=str(cycle["dueDate"]),
        hoje=today,
    )

    return {
        **cycle,
        "cardId": card.get("id"),
        "label": month_label(reference_month),
        "purchases": sorted(purchases, key=lambda t: str(t.get("date") or "")),
        "total": total,
        "paidAmount": paid_amount,
        "openAmount": open_amount,
        "status": status,
        # DIAS EM ATRASO (`0` fora do estado `atrasada`): nasce AQUI, junto de quem decide a
        # classificacao, para a tela apenas exibir o numero (`CreditCardSummary`).
        "daysOverdue": (
            max(0, days_between_iso(str(cycle["dueDate"]), today)) if status == "atrasada" else 0
        ),
    }
# ⚙️ [FIM: DOMÍNIO - STATEMENTS - BUILD STATEMENT]


# ⚙️ [INÍCIO: DOMÍNIO - STATEMENTS - PURCHASES FOR CICLO]
def purchases_for_ciclo(
    card: Mapping[str, Any], transactions: list[Mapping[str, Any]], reference_month: str
) -> list[Mapping[str, Any]]:
    """Compras do cartao que caem no ciclo informado."""
    closing_day = int(card.get("closingDay") or 1)
    return [
        t
        for t in card_purchases(str(card.get("id")), transactions)
        if reference_month_for_date(str(t.get("date") or ""), closing_day) == reference_month
    ]
# ⚙️ [FIM: DOMÍNIO - STATEMENTS - PURCHASES FOR CICLO]


# ⚙️ [INÍCIO: DOMÍNIO - STATEMENTS - FATURAS ABERTAS]
def faturas_abertas(
    cards: list[Mapping[str, Any]],
    transactions: list[Mapping[str, Any]],
    payments: list[Mapping[str, Any]] | None = None,
) -> float:
    """Soma do valor EM ABERTO de TODOS os cartoes — o passivo das faturas (§11.3).

    Mesma definicao por cartao de `statement_open_amount` (o dono), que o front espelha em
    `openCardAmount`; aqui e o total que o resumo/Dashboard exibe.
    """
    return round(sum(statement_open_amount(card, transactions, payments) for card in cards), 2)
# ⚙️ [FIM: DOMÍNIO - STATEMENTS - FATURAS ABERTAS]


# ⚙️ [INÍCIO: DOMÍNIO - STATEMENTS - CURRENT REFERENCE MONTH]
def current_reference_month(closing_day: int) -> str:
    return reference_month_for_date(today_iso(), closing_day)


__all__ = [
    "reference_month_for_date",
    "cycle_for_month",
    "card_purchases",
    "statement_open_amount",
    "faturas_abertas",
    "build_statement",
    "purchases_for_ciclo",
    "current_reference_month",
    "shift_month",
]
# ⚙️ [FIM: DOMÍNIO - STATEMENTS - CURRENT REFERENCE MONTH]
# ⚙️ [FIM: DOMÍNIO - STATEMENTS]

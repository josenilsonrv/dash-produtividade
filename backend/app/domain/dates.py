# ⚙️ [INÍCIO: DOMÍNIO - DATES]
"""Utilitarios de data do dominio (equivalentes a `src/lib/format.ts` / `recurrence.ts`)."""
from __future__ import annotations

import calendar
from datetime import date, datetime, timezone


# ⚙️ [INÍCIO: DOMÍNIO - DATES - PAD]
def pad(value: int) -> str:
    return str(value).zfill(2)
# ⚙️ [FIM: DOMÍNIO - DATES - PAD]


# ⚙️ [INÍCIO: DOMÍNIO - DATES - TO ISO]
def to_iso(year: int, month: int, day: int) -> str:
    return f"{year}-{pad(month)}-{pad(day)}"
# ⚙️ [FIM: DOMÍNIO - DATES - TO ISO]


# ⚙️ [INÍCIO: DOMÍNIO - DATES - TODAY ISO]
def today_iso() -> str:
    """Data de hoje no formato `YYYY-MM-DD` (mesma semantica de `todayISO()`)."""
    return datetime.now(timezone.utc).date().isoformat()
# ⚙️ [FIM: DOMÍNIO - DATES - TODAY ISO]


# ⚙️ [INÍCIO: DOMÍNIO - DATES - GET CURRENT MONTH]
def get_current_month() -> str:
    """Chave do mes atual no formato `YYYY-MM`."""
    return today_iso()[:7]
# ⚙️ [FIM: DOMÍNIO - DATES - GET CURRENT MONTH]


# ⚙️ [INÍCIO: DOMÍNIO - DATES - PARSE ISO]
def parse_iso(value: str) -> date:
    return date.fromisoformat(value)
# ⚙️ [FIM: DOMÍNIO - DATES - PARSE ISO]


# ⚙️ [INÍCIO: DOMÍNIO - DATES - DAYS IN MONTH]
def days_in_month(year: int, month: int) -> int:
    return calendar.monthrange(year, month)[1]
# ⚙️ [FIM: DOMÍNIO - DATES - DAYS IN MONTH]


# ⚙️ [INÍCIO: DOMÍNIO - DATES - CLAMP DAY]
def clamp_day(year: int, month: int, day: int) -> int:
    return min(max(day, 1), days_in_month(year, month))
# ⚙️ [FIM: DOMÍNIO - DATES - CLAMP DAY]


# ⚙️ [INÍCIO: DOMÍNIO - DATES - ADD DAYS ISO]
def add_days_iso(iso: str, days: int) -> str:
    """Soma (ou subtrai) dias a uma data `YYYY-MM-DD` sem depender de fuso."""
    return date.fromordinal(parse_iso(iso).toordinal() + days).isoformat()
# ⚙️ [FIM: DOMÍNIO - DATES - ADD DAYS ISO]


# ⚙️ [INÍCIO: DOMÍNIO - DATES - ADD MONTHS ISO]
def add_months_iso(iso: str, months: int, preferred_day: int | None = None) -> str:
    """Soma meses preservando o dia (ou `preferred_day`, com ajuste de fim de mes)."""
    year, month, day = (int(part) for part in iso.split("-"))
    total = year * 12 + (month - 1) + months
    new_year = total // 12
    new_month = (total % 12) + 1
    return to_iso(new_year, new_month, clamp_day(new_year, new_month, preferred_day or day))
# ⚙️ [FIM: DOMÍNIO - DATES - ADD MONTHS ISO]


# ⚙️ [INÍCIO: DOMÍNIO - DATES - DAYS BETWEEN ISO]
def days_between_iso(start: str, end: str) -> int:
    """Dias inteiros de `start` ate `end` (negativo quando `end` e' anterior a `start`)."""
    return (parse_iso(end) - parse_iso(start)).days
# ⚙️ [FIM: DOMÍNIO - DATES - DAYS BETWEEN ISO]


# ⚙️ [INÍCIO: DOMÍNIO - DATES - SHIFT MONTH]
def shift_month(reference_month: str, delta: int) -> str:
    """Desloca um mes de referencia `YYYY-MM` em `delta` meses."""
    year, month = (int(part) for part in reference_month.split("-"))
    total = year * 12 + (month - 1) + delta
    return f"{total // 12}-{pad((total % 12) + 1)}"


MONTHS = [
    "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
    "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
]
# ⚙️ [FIM: DOMÍNIO - DATES - SHIFT MONTH]


# ⚙️ [INÍCIO: DOMÍNIO - DATES - MONTH LABEL]
def month_label(reference_month: str) -> str:
    """`2025-01` -> `Janeiro 2025`."""
    year, month = (int(part) for part in reference_month.split("-"))
    return f"{MONTHS[month - 1]} {year}"
# ⚙️ [FIM: DOMÍNIO - DATES - MONTH LABEL]
# ⚙️ [FIM: DOMÍNIO - DATES]

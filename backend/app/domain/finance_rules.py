# ⚙️ [INÍCIO: DOMÍNIO - FINANCE RULES]
"""ESPELHO de `src/lib/financeRules.ts` — a classificação única (§M1/M7).

A regra é a MESMA dos dois lados: mudar aqui exige mudar lá na MESMA fase (paridade provada em
`tests/test_calculos_parity.py`). As decisões do contrato §3:

- `conta_como_receita`: `income` pago;
- `conta_como_despesa`: `expense` pago **ou** compra de cartão (competência), nunca cancelada;
- `efeito_no_caixa`: só PAGO e SEM cartão move a conta (transferência é neutra no total);
- `e_previsto`: pendente/atrasado SEM cartão e que não seja transferência;
- `esta_na_fatura`: compra de cartão não cancelada;
- `mes_de_competencia`: mês da `date`;
- `parcela_quitada`: pelo ciclo (cartão) ou pelo `status` (sem cartão); cancelada nunca.
"""
from __future__ import annotations

from collections.abc import Mapping
from typing import Any


def is_paid(transaction: Mapping[str, Any]) -> bool:
    """Lançamento já PAGO — a definição única de "aconteceu" (§M5)."""
    return transaction.get("status") == "paid"


def is_expected(transaction: Mapping[str, Any]) -> bool:
    """Lançamento que ainda não aconteceu (`pending`/`overdue`)."""
    return transaction.get("status") in ("pending", "overdue")


def conta_como_receita(transaction: Mapping[str, Any]) -> bool:
    return transaction.get("type") == "income" and is_paid(transaction)


def conta_como_despesa(transaction: Mapping[str, Any]) -> bool:
    if transaction.get("type") != "expense" or transaction.get("status") == "cancelled":
        return False
    return is_paid(transaction) or bool(transaction.get("cardId"))


def efeito_no_caixa(transaction: Mapping[str, Any]) -> float:
    if not is_paid(transaction) or transaction.get("cardId"):
        return 0.0
    amount = float(transaction.get("amount") or 0)
    if transaction.get("type") == "income":
        return amount
    if transaction.get("type") == "expense":
        return -amount
    return 0.0


def e_previsto(transaction: Mapping[str, Any]) -> bool:
    if transaction.get("type") == "transfer":
        return False
    return is_expected(transaction) and not transaction.get("cardId")


def esta_na_fatura(transaction: Mapping[str, Any]) -> bool:
    return (
        transaction.get("type") == "expense"
        and bool(transaction.get("cardId"))
        and transaction.get("status") != "cancelled"
    )


def mes_de_competencia(transaction: Mapping[str, Any]) -> str:
    return str(transaction.get("date") or "")[:7]


def parcela_quitada(transaction: Mapping[str, Any], ciclo_pago: bool) -> bool:
    if transaction.get("status") == "cancelled":
        return False
    if transaction.get("cardId"):
        return bool(ciclo_pago)
    return is_paid(transaction)


def totais(transactions: list[Mapping[str, Any]]) -> dict[str, float]:
    """Receitas/despesas/saldo pelo CONTRATO — base do `dashboard_summary` (paridade de período)."""
    receitas = sum(float(t.get("amount") or 0) for t in transactions if conta_como_receita(t))
    despesas = sum(float(t.get("amount") or 0) for t in transactions if conta_como_despesa(t))
    return {"receitas": receitas, "despesas": despesas, "saldo": receitas - despesas}


__all__ = [
    "is_paid",
    "is_expected",
    "conta_como_receita",
    "conta_como_despesa",
    "efeito_no_caixa",
    "e_previsto",
    "esta_na_fatura",
    "mes_de_competencia",
    "parcela_quitada",
    "totais",
]
# ⚙️ [FIM: DOMÍNIO - FINANCE RULES]

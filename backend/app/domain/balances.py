"""Efeito dos lancamentos pagos nos saldos das contas (port de `AppContext.applyEffect`).

Regras (identicas as do frontend):
- `income`  pago: soma o valor na conta.
- `expense` pago: subtrai o valor da conta.
- `transfer` pago: subtrai da origem e soma no destino.
- Status diferente de `paid` nao altera saldo.
"""
from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from sqlalchemy.orm import Session

from ..models import Account


def adjust_account(db: Session, account_id: str | None, delta: float) -> None:
    """Ajusta o saldo de uma conta somando `delta`.

    Conta cujo saldo vem da INSTITUICAO (Open Finance) NAO e ajustada por aqui (§48): quem
    manda no valor e o banco. Sem esta trava, mover/editar/apagar um lancamento de uma conta
    sincronizada mexia num saldo que o app nao calcula — e a conta divergia ate a proxima
    sincronizacao.
    """
    if not account_id or delta == 0:
        return
    account = db.get(Account, account_id)
    if account is None:
        return
    if getattr(account, "balanceSource", "app") == "institution":
        return
    account.balance = float(account.balance or 0) + delta


def apply_effect(db: Session, transaction: Mapping[str, Any], sign: int = 1) -> None:
    """Aplica (`sign=1`) ou reverte (`sign=-1`) o efeito de um lancamento nos saldos."""
    if transaction.get("status") != "paid":
        return

    kind = transaction.get("type")
    amount = float(transaction.get("amount") or 0)

    if kind == "income":
        adjust_account(db, transaction.get("accountId"), sign * amount)
    elif kind == "expense":
        adjust_account(db, transaction.get("accountId"), -sign * amount)
    elif kind == "transfer":
        adjust_account(db, transaction.get("accountId"), -sign * amount)
        adjust_account(db, transaction.get("toAccountId"), sign * amount)


def clear_effect(db: Session, transaction: Mapping[str, Any]) -> None:
    """Reverte o efeito de um lancamento (usado ao editar/excluir)."""
    apply_effect(db, transaction, -1)

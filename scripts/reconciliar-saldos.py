# 🧪 [INÍCIO: SCRIPT - RECONCILIAR SALDOS]
"""Reconcilia o saldo das contas cujo valor o APP calcula (`balanceSource == "app"`).

O saldo dessas contas e' a SOMA dos lancamentos (`balances.saldo_das_movimentacoes`). Quando algo
sai do trilho — uma conta de DESTINO que foi EXCLUIDA, um lancamento convertido em transferencia
cujo efeito nao foi totalmente aplicado (`category_rules._converter_para_transferencia`), uma
importacao revertida — o campo `balance` fica DESALINHADO dos lancamentos: nasce um RESIDUO ORFAO
e os numeros da tela mentem (conta negativa sem nenhum lancamento que a explique).

Este script RECALCULA cada conta `app` pela soma dos lancamentos e, com `--apply`, grava o resultado.
Contas com `balanceSource == "institution"` (Open Finance) ficam de FORA: quem manda no saldo delas
e' o banco (a reconciliacao de la' e' o `domain/divergence.conciliar`, §51).

Uso:
    node scripts/python-do-venv.mjs scripts/reconciliar-saldos.py            # dry-run (so' mostra)
    node scripts/python-do-venv.mjs scripts/reconciliar-saldos.py --apply    # grava o ajuste
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

from sqlalchemy import select

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.app.db import SessionLocal  # noqa: E402
from backend.app.domain.balances import saldo_das_movimentacoes  # noqa: E402
from backend.app.models import Account  # noqa: E402


# 🧪 [INÍCIO: SCRIPT - RECONCILIAR SALDOS - MAIN]
def main() -> None:
    parser = argparse.ArgumentParser(description="Reconcilia o saldo das contas `app`.")
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Grava o ajuste (sem esta flag o script so' mostra o que mudaria).",
    )
    args = parser.parse_args()

    db = SessionLocal()
    if db is None:
        print("Sem banco configurado (SUPABASE_DB_URL vazio).")
        return

    try:
        contas = db.execute(select(Account)).scalars().all()
        ajustadas = 0
        print("conta | tipo | saldo_atual | recalculado | diferenca")
        for conta in contas:
            if getattr(conta, "balanceSource", "app") == "institution":
                continue
            atual = round(float(conta.balance or 0), 2)
            recalc = saldo_das_movimentacoes(db, conta.id)
            diferenca = round(atual - recalc, 2)
            if diferenca == 0:
                continue
            print(
                f"  [{conta.type}] {conta.name!r} id={conta.id} "
                f"atual={atual:.2f} recalc={recalc:.2f} diff={diferenca:+.2f}"
            )
            if args.apply:
                conta.balance = recalc
                ajustadas += 1

        if args.apply:
            db.commit()
            print(f"OK: {ajustadas} conta(s) reconciliada(s).")
        else:
            print("DRY-RUN: nada foi gravado. Rode com --apply para reconciliar.")
    finally:
        db.close()
# 🧪 [FIM: SCRIPT - RECONCILIAR SALDOS - MAIN]


if __name__ == "__main__":
    main()
# 🧪 [FIM: SCRIPT - RECONCILIAR SALDOS]

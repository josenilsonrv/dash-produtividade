# 🧪 [INÍCIO: SCRIPT - DIAGNOSTICO SALDO]
"""Diagnóstico READ-ONLY do saldo das contas correntes (§Saldo).

Responde "por que o Saldo não bate com Receitas − Despesas" mostrando, por conta:

- `balance` guardado (o que o app exibe) × `saldo_das_movimentacoes` recalculado;
- Σ receitas pagas, Σ despesas pagas, Σ cartão, Σ pendentes (em conta/todo o histórico);
- o extrato por tipo e o net de cada mês.

Não grava nada. Uso:
    node scripts/python-do-venv.mjs scripts/diagnostico-saldo.py
"""
from __future__ import annotations

import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.app.db import SessionLocal  # noqa: E402
from backend.app.domain import finance_rules as fr  # noqa: E402
from backend.app.domain.balances import (  # noqa: E402
    saldo_das_contas_correntes,
    saldo_das_movimentacoes,
)
from backend.app.models import Account, Transaction, Workspace  # noqa: E402


def _num(t: dict) -> float:
    return float(t.get("amount") or 0)


def main() -> None:
    db = SessionLocal()
    if db is None:
        print("Sem banco configurado (SUPABASE_DB_URL vazio).")
        return
    try:
        # 0) Panorama GLOBAL: onde está cada conta e para onde apontam as regras de transferência.
        todas = db.query(Account).all()
        print(f"contas_globais={len(todas)}")
        for a in todas:
            print(f"  [GLOBAL][{a.type}] id={a.id} ws={a.workspaceId} {a.name!r} balance={a.balance}")
        from backend.app.models import CategoryRule  # noqa: E402

        regras = db.query(CategoryRule).all()
        print(f"regras={len(regras)}")
        for r in regras:
            d = r.to_dict()
            if d.get("toAccountId") or d.get("type") == "transfer":
                print(f"  [REGRA] {d.get('name') or d.get('pattern')!r} type={d.get('type')} "
                      f"toAccountId={d.get('toAccountId')}")

        workspaces = db.query(Workspace).all()
        print(f"workspaces={len(workspaces)}")
        for ws in workspaces:
            contas = db.query(Account).filter(Account.workspaceId == ws.id).all()
            txs = [t.to_dict() for t in db.query(Transaction).filter(Transaction.workspaceId == ws.id).all()]
            print("=" * 72)
            print(f"WORKSPACE id={ws.id!r} name={ws.name!r} type={ws.type} contas={len(contas)} transacoes={len(txs)}")

            for a in contas:
                linhas = [t for t in txs if t.get("accountId") == a.id or t.get("toAccountId") == a.id]
                receitas = sum(_num(t) for t in linhas if fr.conta_como_receita(t))
                despesas = sum(_num(t) for t in linhas if fr.conta_como_despesa(t))
                cartao = sum(_num(t) for t in linhas if fr.esta_na_fatura(t))
                pendentes = sum(_num(t) for t in linhas if fr.e_previsto(t))
                recalc = saldo_das_movimentacoes(db, a.id)
                print(f"  - [{a.type}] id={a.id} {a.name!r} source={getattr(a, 'balanceSource', '?')} balance={a.balance}")
                print(f"      receitas_pagas={receitas:.2f} despesas_pagas={despesas:.2f} "
                      f"cartao={cartao:.2f} pendentes={pendentes:.2f}")
                print(f"      saldo_das_movimentacoes(recalculado)={recalc:.2f}  "
                      f"diff(balance-recalc)={(float(a.balance or 0) - recalc):.2f}")

            saldo = saldo_das_contas_correntes([a.to_dict() for a in contas])
            print(f"  >> SALDO (contas correntes) = {saldo:.2f}")

            por_tipo: dict[str, list[float]] = defaultdict(lambda: [0.0, 0.0])
            for t in txs:
                por_tipo[t["type"]][0] += _num(t)
                por_tipo[t["type"]][1] += 1
            for tipo, (soma, qtd) in sorted(por_tipo.items()):
                print(f"  >> tipo {tipo}: {int(qtd)} lancamentos soma={soma:.2f}")

            transferencias = [t for t in txs if t["type"] == "transfer"]
            por_par: dict[tuple, list[float]] = defaultdict(lambda: [0.0, 0.0])
            for t in transferencias:
                chave = (t.get("accountId"), t.get("toAccountId"))
                por_par[chave][0] += _num(t)
                por_par[chave][1] += 1
            print("  >> TRANSFERENCIAS por (origem -> destino):")
            for (orig, dest), (soma, qtd) in sorted(por_par.items(), key=lambda kv: -kv[1][0]):
                print(f"      {orig} -> {dest}: {int(qtd)}x soma={soma:.2f}")
            print("      12 primeiras:")
            for t in transferencias[:12]:
                print(f"        {t.get('date')} {str(t.get('description'))[:40]!r} "
                      f"amount={_num(t):.2f} acc={t.get('accountId')} to={t.get('toAccountId')} "
                      f"src={t.get('source')} tags={t.get('tags')}")

            meses: dict[str, list[float]] = defaultdict(lambda: [0.0, 0.0])
            for t in txs:
                k = str(t.get("date") or "")[:7]
                if fr.conta_como_receita(t):
                    meses[k][0] += _num(t)
                elif fr.conta_como_despesa(t):
                    meses[k][1] += _num(t)
            for k in sorted(meses):
                r, d = meses[k]
                print(f"  >> mes {k}: receitas={r:.2f} despesas={d:.2f} net={r - d:.2f}")
    finally:
        db.close()


if __name__ == "__main__":
    main()
# 🧪 [FIM: SCRIPT - DIAGNOSTICO SALDO]

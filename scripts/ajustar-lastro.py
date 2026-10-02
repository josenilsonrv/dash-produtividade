# 🧪 [INÍCIO: SCRIPT - AJUSTAR LASTRO]
"""Da' LASTRO as contas `app` com saldo NEGATIVO — o dinheiro que JA existia e nao esta' na janela.

O saldo de uma conta `app` e' a soma dos lancamentos. Quando uma movimentacao REAL saiu dela sem o
app ter visto o dinheiro ENTRAR (a janela importada comeca depois), o saldo fica NEGATIVO sem nada
que o explique — foi o que aconteceu com os Potes do Mercado Pago (§60): o cofrinho pagou mais do
que recebeu DENTRO da janela, porque o dinheiro ja' estava la' antes.

O ajuste e' um LANCAMENTO com a categoria de sistema **"Ajuste"** (`domain/lastro.py`, §61): na
conta CORRENTE, uma receita de ajuste; numa conta que NAO entra no Saldo (investimento/poupanca),
o par receita + transferencia (o §59 exige a conta corrente na receita). UMA correcao por conta: se
ela ja' tem "Ajuste" ou "Saldo inicial", o script NAO mexe.

Uso:
    node scripts/python-do-venv.mjs scripts/ajustar-lastro.py           # dry-run (so' mostra)
    node scripts/python-do-venv.mjs scripts/ajustar-lastro.py --apply   # cria o ajuste
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.app.db import SessionLocal  # noqa: E402
from backend.app.domain.lastro import (  # noqa: E402
    ajustar_contas_sem_lastro,
    conta_ja_tem_lastro,
    remover_lastro_orfaos,
)
from backend.app.models import Account, Category, Transaction  # noqa: E402

TIPO_CONTA_CORRENTE = "checking"


# 🧪 [INÍCIO: SCRIPT - AJUSTAR LASTRO - REMOVER ORFAOS]
def _remover_orfaos(db: object, *, aplicar: bool) -> None:
    """Remove o ajuste que ficou ORFAO (o "Desfazer" ja' levou o lote que o justificava).

    So' remove quando, SEM o ajuste, nenhuma conta tocada fica negativa — a mesma regra do
    dominio (`lastro.remover_lastro_orfaos`), que e' quem decide.
    """
    categorias = [
        str(categoria.id)
        for categoria in db.query(Category).all()  # type: ignore[attr-defined]
        if str(getattr(categoria, "categoryKey", "") or "") == "ajuste"
    ]
    linhas = (
        [linha for linha in db.query(Transaction).all() if linha.categoryId in categorias]  # type: ignore[attr-defined]
        if categorias
        else []
    )
    if not linhas:
        print("Nenhum ajuste de lastro gravado.")
        return

    contas = sorted(
        {str(id_) for linha in linhas for id_ in (linha.accountId, linha.toAccountId) if id_}
    )
    print(f"ajustes gravados={len(linhas)} contas tocadas={len(contas)}")
    if not aplicar:
        print(
            "DRY-RUN: o ajuste so' sai quando fica ORFAO (sem ele nenhuma conta fica negativa) "
            "— rode com --apply para remover."
        )
        return

    removidos = remover_lastro_orfaos(db)  # type: ignore[arg-type]
    db.commit()  # type: ignore[attr-defined]
    print(f"OK: {len(removidos)} conta(s) com o ajuste orfao removido.")
    for item in removidos:
        conta = db.get(Account, item["accountId"])  # type: ignore[attr-defined]
        nome = conta.name if conta is not None else item["accountId"]
        saldo = float(conta.balance or 0) if conta is not None else 0.0
        tipo = getattr(conta, "type", "?")
        print(f"  [{tipo}] {nome!r} efeito={item['efeito']:.2f} saldo={saldo:.2f}")
# 🧪 [FIM: SCRIPT - AJUSTAR LASTRO - REMOVER ORFAOS]


# 🧪 [INÍCIO: SCRIPT - AJUSTAR LASTRO - MAIN]
def main() -> None:
    parser = argparse.ArgumentParser(
        description="Da' lastro (lancamento de Ajuste) as contas `app` com saldo negativo."
    )
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Grava a mudanca (sem esta flag o script so' mostra o que faria).",
    )
    parser.add_argument(
        "--remover-orfaos",
        action="store_true",
        help="Remove o ajuste de lastro que ficou ORFAO (o lote que o justificava foi desfeito).",
    )
    args = parser.parse_args()

    db = SessionLocal()
    if db is None:
        print("Sem banco configurado (SUPABASE_DB_URL vazio).")
        return

    try:
        if args.remover_orfaos:
            _remover_orfaos(db, aplicar=args.apply)
            return

        pendentes: list[tuple[Account, float]] = []
        for conta in db.query(Account).all():
            if getattr(conta, "balanceSource", "app") != "app":
                continue
            saldo = round(float(conta.balance or 0), 2)
            if saldo >= 0:
                continue
            if conta_ja_tem_lastro(db, str(conta.id)):
                print(f"  (ja' tem lastro) [{conta.type}] {conta.name!r} saldo={saldo:.2f}")
                continue
            pendentes.append((conta, round(-saldo, 2)))

        if not pendentes:
            print("Nenhuma conta `app` com saldo negativo sem lastro.")
            return

        print("conta | tipo | saldo_atual | ajuste")
        for conta, valor in pendentes:
            formato = "receita de ajuste na propria conta"
            if conta.type != TIPO_CONTA_CORRENTE:
                formato = "par: receita de ajuste na conta corrente + transferencia"
            print(
                f"  [{conta.type}] {conta.name!r} id={conta.id} "
                f"saldo={-valor:.2f} ajuste=+{valor:.2f} ({formato})"
            )

        if not args.apply:
            print("DRY-RUN: nada foi gravado. Rode com --apply para criar o ajuste.")
            return

        resultados = ajustar_contas_sem_lastro(db)
        db.commit()
        print(f"OK: {len(resultados)} conta(s) com lastro.")
        for resultado in resultados:
            conta = db.get(Account, resultado["accountId"])
            nome = conta.name if conta is not None else resultado["accountId"]
            saldo = float(conta.balance or 0) if conta is not None else 0.0
            par = " (par)" if resultado["par"] else ""
            print(
                f"  {nome!r} ajuste=+{resultado['valor']:.2f}{par} "
                f"lancamentos={len(resultado['lancamentos'])} saldo={saldo:.2f}"
            )
    finally:
        db.close()
# 🧪 [FIM: SCRIPT - AJUSTAR LASTRO - MAIN]


if __name__ == "__main__":
    main()
# 🧪 [FIM: SCRIPT - AJUSTAR LASTRO]

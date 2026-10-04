# 🧪 [INÍCIO: SCRIPT - CONCILIAR TRANSFERENCIAS MP]
'''Corrige as transferencias do Mercado Pago SEM CONTRAPARTE (§44).

As movimentacoes entre a carteira do Mercado Pago e os POTES (cofrinhos) foram importadas de PDF
sem a outra ponta: ficaram como `transfer` com `toAccountId` vazio (saida sem destino) ou com a
conta de ORIGEM ja APAGADA. O dinheiro anda sem o Saldo saber.

O script aponta os DOIS sentidos para uma UNICA conta de Pote escolhida:

- Dinheiro reservado / Reserva programada (carteira para Pote): define o DESTINO = Pote;
- Dinheiro retirado Reserva (Pote para carteira): define a ORIGEM = Pote e o DESTINO = carteira.

Como a origem dos retirados aponta para uma conta que nao existe mais, o script troca a origem pela
conta do Pote e grava a carteira como destino. No fim re-baseia o saldo das contas `app` tocadas.

READ-ONLY por padrao (dry-run). Use --apply para gravar.

Uso:
    node scripts/python-do-venv.mjs scripts/conciliar-transferencias-mp.py --pote ID --carteira ID
    node scripts/python-do-venv.mjs scripts/conciliar-transferencias-mp.py --pote ID --carteira ID --apply
'''
from __future__ import annotations

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.app.db import SessionLocal  # noqa: E402
from backend.app.domain.balances import saldo_das_movimentacoes  # noqa: E402
from backend.app.domain.lancamentos import categoria_de_transferencia  # noqa: E402
from backend.app.models import Account, Transaction  # noqa: E402


# 🧪 [INÍCIO: SCRIPT - CONCILIAR TRANSFERENCIAS MP - SEM CONTRAPARTE]
def _sem_contraparte(linha: Transaction, contas: set[str]) -> bool:
    '''`True` quando a transferencia nao tem as DUAS pontas resolvidas em contas existentes.'''
    if linha.type != 'transfer':
        return False
    origem = str(linha.accountId or '')
    destino = str(linha.toAccountId or '')
    if destino and destino in contas and (not origem or origem in contas):
        return False
    return True
# 🧪 [FIM: SCRIPT - CONCILIAR TRANSFERENCIAS MP - SEM CONTRAPARTE]


# 🧪 [INÍCIO: SCRIPT - CONCILIAR TRANSFERENCIAS MP - MAIN]
def main() -> None:
    parser = argparse.ArgumentParser(
        description='Aponta as transferencias sem contraparte do MP para a conta do Pote.'
    )
    parser.add_argument('--pote', required=True, help='Id da conta que representa o Pote (Economias).')
    parser.add_argument('--carteira', required=True, help='Id da conta do Mercado Pago (carteira).')
    parser.add_argument('--apply', action='store_true', help='Grava as mudancas (sem isto, so mostra).')
    args = parser.parse_args()

    db = SessionLocal()
    if db is None:
        print('Sem banco configurado (SUPABASE_DB_URL vazio).')
        return
    try:
        pote = db.get(Account, args.pote)
        carteira = db.get(Account, args.carteira)
        if pote is None or carteira is None:
            print('Conta de Pote ou carteira nao encontrada.')
            return

        contas = {str(c.id) for c in db.query(Account).all()}
        linhas = [l for l in db.query(Transaction).all() if _sem_contraparte(l, contas)]
        print('transferencias sem contraparte:', len(linhas))

        categoria = categoria_de_transferencia(db, user_id=None)
        reservado = retirado = 0
        for linha in linhas:
            desc = str(linha.description or '')
            if 'retirado' in desc.lower():
                origem, destino = args.pote, args.carteira
                retirado += 1
            else:
                origem, destino = args.carteira, args.pote
                reservado += 1
            print('  ', linha.date, '%.2f' % float(linha.amount or 0), repr(desc[:42]),
                  '|', linha.accountId, 'para', linha.toAccountId,
                  '=>', origem, 'para', destino)
            if args.apply:
                linha.accountId = origem
                linha.toAccountId = destino
                linha.categoryId = categoria
                linha.categorySource = 'system'
                linha.reconciled = True

        print('reservado=%d retirado=%d' % (reservado, retirado))
        if not args.apply:
            print('DRY-RUN: nada gravado. Use --apply para corrigir.')
            return

        db.flush()
        for conta in (pote, carteira):
            if getattr(conta, 'balanceSource', 'app') == 'app':
                conta.balance = saldo_das_movimentacoes(db, conta.id)
        db.commit()
        print('OK: Pote(%s) saldo=%.2f | carteira(%s) saldo=%.2f'
              % (pote.name, float(pote.balance or 0), carteira.name, float(carteira.balance or 0)))
    finally:
        db.close()
# 🧪 [FIM: SCRIPT - CONCILIAR TRANSFERENCIAS MP - MAIN]


if __name__ == '__main__':
    main()
# 🧪 [FIM: SCRIPT - CONCILIAR TRANSFERENCIAS MP]
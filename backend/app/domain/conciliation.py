# ⚙️ [INÍCIO: DOMÍNIO - CONCILIATION]
'''Transferencias SEM CONTRAPARTE — os casos que a Conciliacao (§44) precisa resolver.

Uma transferencia pode chegar do extrato sem a outra ponta: o provedor move dinheiro entre a
carteira e um POTE (cofrinho) que o app nao tem, ou a conta de destino foi APAGADA depois da
importacao. Sem a ponta, o dinheiro anda sem o Saldo sentir (§59) — e o usuario precisa dizer
para onde foi/veio (ou que nao era transferencia).

Este modulo SO DETECTA (leitura pura). A resolucao acontece na Conciliacao, pelo FLUXO UNICO de
escrita (routers/transactions.py::conciliar_transferencia).
'''
from __future__ import annotations

from typing import Any

from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session

from ..models import Account, Transaction


MOTIVO_SEM_DESTINO = 'SEM_DESTINO'
MOTIVO_ORIGEM_INEXISTENTE = 'ORIGEM_INEXISTENTE'


# ⚙️ [INÍCIO: DOMÍNIO - CONCILIATION - CONDICAO]
def condicao_sem_contraparte():
    '''Condicao SQL da transferencia sem contraparte — a MESMA regua do helper.'''
    origem_valida = Transaction.accountId.in_(select(Account.id))
    destino_valido = Transaction.toAccountId.in_(select(Account.id))
    return and_(
        Transaction.type == 'transfer',
        or_(
            Transaction.toAccountId.is_(None),
            Transaction.toAccountId == '',
            Transaction.accountId.is_(None),
            Transaction.accountId == '',
            ~origem_valida,
            ~destino_valido,
        ),
    )
# ⚙️ [FIM: DOMÍNIO - CONCILIATION - CONDICAO]


# ⚙️ [INÍCIO: DOMÍNIO - CONCILIATION - DETECTAR]
def transferencias_sem_contraparte(db: Session, workspace_id: str) -> list[dict[str, Any]]:
    '''Lista as transferencias do workspace cuja contraparte o app NAO conhece.'''
    contas = {
        str(identificador)
        for identificador in db.execute(
            select(Account.id).where(Account.workspaceId == workspace_id)
        ).scalars().all()
    }
    linhas = (
        db.execute(
            select(Transaction)
            .where(
                Transaction.workspaceId == workspace_id,
                Transaction.type == 'transfer',
            )
            .order_by(Transaction.date.desc())
        )
        .scalars()
        .all()
    )
    casos: list[dict[str, Any]] = []
    for linha in linhas:
        origem = str(linha.accountId or '')
        destino = str(linha.toAccountId or '')
        origem_existe = bool(origem) and origem in contas
        destino_existe = bool(destino) and destino in contas
        if destino and destino_existe and (not origem or origem_existe):
            continue
        motivo = MOTIVO_SEM_DESTINO
        if origem and not origem_existe:
            motivo = MOTIVO_ORIGEM_INEXISTENTE
        casos.append(
            {
                'transactionId': str(linha.id),
                'date': str(linha.date or ''),
                'description': str(linha.description or ''),
                'amount': float(linha.amount or 0),
                'accountId': origem,
                'toAccountId': destino,
                'accountExists': origem_existe,
                'toAccountExists': destino_existe,
                'motivo': motivo,
                'reconciled': bool(linha.reconciled),
            }
        )
    return casos
# ⚙️ [FIM: DOMÍNIO - CONCILIATION - DETECTAR]
# ⚙️ [FIM: DOMÍNIO - CONCILIATION]
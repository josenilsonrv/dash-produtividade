# 🧪 [INÍCIO: TESTE - TRANSFERENCIAS A CONCILIAR]
'''§44: as transferencias IMPORTADAS sem contraparte entram na Conciliacao e podem ser resolvidas.

Trava a capacidadede que o usuario "leva o caso para a Conciliacao": a LISTA (`GET
/api/conciliation/transfers`) mostra a transferencia cujo destino o app nao conhece e a RESOLUCAO
(`POST .../resolve`) completa a ponta pelo FLUXO UNICO de escrita (reverte/aplica saldo, §50/§59) e
marca `reconciled`.
'''
from __future__ import annotations

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from backend.app.models import Account, Transaction


# 🧪 [INÍCIO: TESTE - TRANSFERENCIAS A CONCILIAR - SEMEAR]
def _semear(db: Session) -> None:
    db.add(Account(id='accCarteira', workspaceId='w1', name='Mercado Pago', institution='Mercado Pago', type='checking', balance=0, balanceSource='app'))
    db.add(Account(id='accPote', workspaceId='w1', name='Economias', institution='MP', type='investment', balance=0, balanceSource='app'))
    db.add(Transaction(id='t1', workspaceId='w1', type='transfer', description='Dinheiro reservado Reserva 1', amount=100, date='2026-09-10', accountId='accCarteira', status='paid', source='pdf', reconciled=False))
    db.commit()
# 🧪 [FIM: TESTE - TRANSFERENCIAS A CONCILIAR - SEMEAR]


# 🧪 [INÍCIO: TESTE - TRANSFERENCIAS A CONCILIAR - RESOLVE]
def test_lista_e_resolve_a_transferencia_sem_contraparte(client: TestClient, db_session: Session) -> None:
    _semear(db_session)

    casos = client.get('/api/conciliation/transfers', params={'workspaceId': 'w1'}).json()
    assert [c['transactionId'] for c in casos] == ['t1']
    assert casos[0]['motivo'] == 'SEM_DESTINO'
    assert casos[0]['accountExists'] is True
    assert casos[0]['toAccountExists'] is False

    resolvido = client.post('/api/conciliation/transfers/t1/resolve', json={'destinoId': 'accPote'}).json()
    assert resolvido['type'] == 'transfer'
    assert resolvido['toAccountId'] == 'accPote'
    assert resolvido['reconciled'] is True

    assert client.get('/api/conciliation/transfers', params={'workspaceId': 'w1'}).json() == []
# 🧪 [FIM: TESTE - TRANSFERENCIAS A CONCILIAR - RESOLVE]
# 🧪 [FIM: TESTE - TRANSFERENCIAS A CONCILIAR]
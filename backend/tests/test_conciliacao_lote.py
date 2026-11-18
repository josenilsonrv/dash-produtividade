# 🧪 [INÍCIO: TESTE - CONCILIACAO LOTE]
'''§44 — CONCILIACAO EM LOTE (`POST /api/conciliation/bulk`): a MESMA regua das rotas unitarias
aplicada a varios ids numa UNICA transacao, com o re-base do saldo das contas `app` tocadas UMA vez.

Os helpers `_dados_*` sao compartilhados com as rotas unitarias (paridade por construcao); estes
testes travam o RESULTADO (cada item termina no mesmo estado da via unitaria) e o re-base unico.
'''
from __future__ import annotations

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from backend.app.domain.balances import saldo_das_movimentacoes
from backend.app.models import Account, Transaction

WS = 'w1'


# 🧪 [INÍCIO: TESTE - CONCILIACAO LOTE - SEMEAR]
def _semear(db: Session) -> None:
    db.add(Account(id='accA', workspaceId=WS, name='Conta A', institution='Banco', type='checking', balance=0, balanceSource='app'))
    db.add(Account(id='accB', workspaceId=WS, name='Conta B', institution='Banco', type='checking', balance=0, balanceSource='app'))
    # DUAS a triar (etapa NULA), no MESMO workspace/conta.
    db.add(Transaction(id='tTri1', workspaceId=WS, type='expense', description='Padaria', amount=10, date='2026-09-01', accountId='accA', status='paid', source='pdf', reconciled=False))
    db.add(Transaction(id='tTri2', workspaceId=WS, type='expense', description='Cafe', amount=15, date='2026-09-02', accountId='accA', status='paid', source='pdf', reconciled=False))
    # CATEGORIA (falta a categoria).
    db.add(Transaction(id='tCat', workspaceId=WS, type='expense', description='Mercado', amount=80, date='2026-09-03', accountId='accA', status='paid', source='csv', reconciled=False, conciliationStage='categoria'))
    # RECEITA (falta a conta).
    db.add(Transaction(id='tRec', workspaceId=WS, type='income', description='Pix', amount=500, date='2026-09-04', accountId='accA', status='paid', source='mercadopago', reconciled=False, conciliationStage='receita'))
    # TRANSFERENCIA (falta a ponta).
    db.add(Transaction(id='tTrans', workspaceId=WS, type='transfer', description='Reserva', amount=100, date='2026-09-05', accountId='accA', status='paid', source='pdf', reconciled=False, conciliationStage='transferencia'))
    db.commit()
# 🧪 [FIM: TESTE - CONCILIACAO LOTE - SEMEAR]


# 🧪 [INÍCIO: TESTE - CONCILIACAO LOTE - CLASSIFY]
def test_bulk_classify_conclui_os_itens_e_rebaseia_uma_vez(client: TestClient, db_session: Session) -> None:
    '''Triagem em lote com `semCategoria`: os dois itens concluem e a conta `app` e' re-baseada UMA vez.

    O saldo guardado (0) DIVERGE da soma dos lancamentos — o re-base do lote confere a conta.
    '''
    _semear(db_session)

    resultado = client.post(
        '/api/conciliation/bulk',
        json={
            'action': 'classify',
            'transactionIds': ['tTri1', 'tTri2'],
            'params': {'type': 'expense', 'semCategoria': True},
        },
    ).json()

    assert resultado['updated'] == 2
    assert resultado['saldosReconciliados'] == 1  # so' a accA foi tocada (e tinha drift)

    for tid in ('tTri1', 'tTri2'):
        row = db_session.get(Transaction, tid)
        assert row.conciliationStage == 'concluido' and row.reconciled is True

    # accA re-baseada = soma dos lancamentos (mesma regua do re-base unitario).
    assert db_session.get(Account, 'accA').balance == saldo_das_movimentacoes(db_session, 'accA')
    # accB nao foi tocada: continua como estava.
    assert db_session.get(Account, 'accB').balance == 0
# 🧪 [FIM: TESTE - CONCILIACAO LOTE - CLASSIFY]


# 🧪 [INÍCIO: TESTE - CONCILIACAO LOTE - PARIDADE COM A ROTA UNITARIA]
def test_bulk_tem_paridade_com_as_rotas_unitarias(client: TestClient, db_session: Session) -> None:
    '''O MESMO comando pela via UNITARIA e pela via LOTE termina no MESMO estado do lancamento.'''
    _semear(db_session)

    unico = client.post('/api/conciliation/tRec/account', json={'accountId': 'accB'}).json()
    lote = client.post(
        '/api/conciliation/bulk',
        json={'action': 'account', 'transactionIds': ['tCat'], 'params': {'accountId': 'accB'}},
    ).json()
    assert lote['updated'] == 1

    cat = db_session.get(Transaction, 'tCat')
    # Mesmos campos relevantes (conta + etapa + espelho da conciliacao).
    assert (unico['accountId'], unico['conciliationStage'], unico['reconciled']) == (
        'accB',
        'categoria',
        False,
    )
    assert (cat.accountId, cat.conciliationStage, cat.reconciled) == ('accB', 'categoria', False)
# 🧪 [FIM: TESTE - CONCILIACAO LOTE - PARIDADE COM A ROTA UNITARIA]


# 🧪 [INÍCIO: TESTE - CONCILIACAO LOTE - RESOLVE TRANSFER]
def test_bulk_resolve_transferencia(client: TestClient, db_session: Session) -> None:
    '''A resolucao das PONTAS tambem funciona em lote (`action=resolveTransfer`).'''
    _semear(db_session)

    resultado = client.post(
        '/api/conciliation/bulk',
        json={
            'action': 'resolveTransfer',
            'transactionIds': ['tTrans'],
            'params': {'origemId': 'accA', 'destinoId': 'accB'},
        },
    ).json()

    assert resultado['updated'] == 1
    row = db_session.get(Transaction, 'tTrans')
    assert row.type == 'transfer'
    assert row.toAccountId == 'accB'
    assert row.conciliationStage == 'concluido' and row.reconciled is True
# 🧪 [FIM: TESTE - CONCILIACAO LOTE - RESOLVE TRANSFER]


# 🧪 [INÍCIO: TESTE - CONCILIACAO LOTE - VALIDACOES]
def test_bulk_sem_ids_e_action_invalida(client: TestClient, db_session: Session) -> None:
    _semear(db_session)

    # Sem ids: nada acontece.
    vazio = client.post(
        '/api/conciliation/bulk', json={'action': 'category', 'transactionIds': []}
    )
    assert vazio.json() == {'updated': 0, 'saldosReconciliados': 0}

    # Acao desconhecida: 422 (nada e' gravado).
    invalida = client.post(
        '/api/conciliation/bulk', json={'action': 'nada', 'transactionIds': ['tCat']}
    )
    assert invalida.status_code == 422

    # Id inexistente: 404 e ALL-OR-NOTHING — a falha impede o lote INTEIRO (o id invalido vem
    # PRIMEIRO, entao o item valido nem chega a ser tocado).
    faltando = client.post(
        '/api/conciliation/bulk',
        json={
            'action': 'category',
            'transactionIds': ['nao-existe', 'tCat'],
            'params': {'categoryId': 'catE'},
        },
    )
    assert faltando.status_code == 404
    assert db_session.get(Transaction, 'tCat').conciliationStage == 'categoria'
# 🧪 [FIM: TESTE - CONCILIACAO LOTE - VALIDACOES]
# 🧪 [INÍCIO: TESTE - CONCILIACAO LOTE - CLASSIFY COM PONTAS]
def test_bulk_classify_com_as_pontas_conclui_e_rebaseia_uma_vez(
    client: TestClient, db_session: Session
) -> None:
    '''A triagem em lote tambem completa as pontas na MESMA operacao (§44, Fase 2).'''
    _semear(db_session)

    resultado = client.post(
        '/api/conciliation/bulk',
        json={
            'action': 'classify',
            'transactionIds': ['tTri1', 'tTri2'],
            'params': {'type': 'transfer', 'origemId': 'accA', 'destinoId': 'accB'},
        },
    ).json()

    assert resultado['updated'] == 2
    # As DUAS contas foram tocadas numa UNICA passada de re-base. O contador diz quantas
    # precisaram de AJUSTE (as que ja' estavam certas nao entram); a garantia real e' o saldo
    # final bater com a soma das movimentacoes (assercoes abaixo).
    assert 1 <= resultado['saldosReconciliados'] <= 2

    for tid in ('tTri1', 'tTri2'):
        row = db_session.get(Transaction, tid)
        assert row.type == 'transfer'
        assert (row.accountId, row.toAccountId) == ('accA', 'accB')
        assert row.conciliationStage == 'concluido' and row.reconciled is True

    assert db_session.get(Account, 'accA').balance == saldo_das_movimentacoes(db_session, 'accA')
    assert db_session.get(Account, 'accB').balance == saldo_das_movimentacoes(db_session, 'accB')
# 🧪 [FIM: TESTE - CONCILIACAO LOTE - CLASSIFY COM PONTAS]

# 🧪 [FIM: TESTE - CONCILIACAO LOTE]

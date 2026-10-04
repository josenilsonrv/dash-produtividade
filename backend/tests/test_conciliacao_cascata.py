# 🧪 [INÍCIO: TESTE - CONCILIACAO CASCATA]
'''§44: a Conciliacao em CASCATA (Triagem -> Receita -> Transferencia -> Categoria -> Concluido).

Trava a FILA (`GET /api/conciliation/queue`), o ENCAMINHAMENTO por tipo (`classify`), as etapas
(`account`/`category`/`resolve`) e o DESCARTAR (remove + registra o `externalId` como ignorado).
'''
from __future__ import annotations

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from backend.app.models import Account, IgnoredMovement, Transaction

WS = 'w1'


# 🧪 [INÍCIO: TESTE - CONCILIACAO CASCATA - SEMEAR]
def _semear(db: Session) -> None:
    db.add(Account(id='accA', workspaceId=WS, name='Conta A', institution='Banco', type='checking', balance=0, balanceSource='app'))
    db.add(Account(id='accB', workspaceId=WS, name='Conta B', institution='Banco', type='checking', balance=0, balanceSource='app'))

    # A TRIAR (etapa NULA).
    db.add(Transaction(id='tTri', workspaceId=WS, type='expense', description='Padaria', amount=10, date='2026-09-01', accountId='accA', status='paid', source='pdf', reconciled=False))
    # RECEITA (falta a conta).
    db.add(Transaction(id='tRec', workspaceId=WS, type='income', description='Pix recebido', amount=500, date='2026-09-02', accountId='accA', status='paid', source='mercadopago', reconciled=False, conciliationStage='receita'))
    # CATEGORIA (falta a categoria).
    db.add(Transaction(id='tCat', workspaceId=WS, type='expense', description='Mercado', amount=80, date='2026-09-03', accountId='accA', status='paid', source='csv', reconciled=False, conciliationStage='categoria'))
    # TRANSFERENCIA (falta a ponta).
    db.add(Transaction(id='tTrans', workspaceId=WS, type='transfer', description='Reserva', amount=100, date='2026-09-04', accountId='accA', status='paid', source='pdf', reconciled=False, conciliationStage='transferencia'))
    # CONCLUIDO.
    db.add(Transaction(id='tDone', workspaceId=WS, type='expense', description='Cafe', amount=15, date='2026-09-05', accountId='accA', status='paid', source='pdf', reconciled=True, conciliationStage='concluido'))
    # DESCARTAVEL (com externalId para registrar o ignorado).
    db.add(Transaction(id='tDesc', workspaceId=WS, type='expense', description='Linha vazia', amount=1, date='2026-09-06', accountId='accA', status='paid', source='mercadopago', externalId='ext-desc', reconciled=False))
    # INTERNO (manual) — NAO entra na cascata.
    db.add(Transaction(id='tManual', workspaceId=WS, type='expense', description='Digitado', amount=5, date='2026-09-07', accountId='accA', status='paid', source='manual', reconciled=False))
    db.commit()
# 🧪 [FIM: TESTE - CONCILIACAO CASCATA - SEMEAR]


# 🧪 [INÍCIO: TESTE - CONCILIACAO CASCATA - FILA]
def test_fila_agrupa_por_etapa_e_exclui_os_internos(client: TestClient, db_session: Session) -> None:
    _semear(db_session)

    fila = client.get('/api/conciliation/queue', params={'workspaceId': WS}).json()
    grupos = fila['grupos']
    counts = fila['counts']

    assert [t['id'] for t in grupos['triagem']] == ['tDesc', 'tTri']  # ordem: data desc
    assert [t['id'] for t in grupos['receita']] == ['tRec']
    assert [t['id'] for t in grupos['categoria']] == ['tCat']
    assert [t['id'] for t in grupos['transferencia']] == ['tTrans']
    assert [t['id'] for t in grupos['concluido']] == ['tDone']
    assert counts == {'triagem': 2, 'receita': 1, 'transferencia': 1, 'categoria': 1, 'concluido': 1}
    # O manual NAO aparece em nenhuma etapa.
    assert all(t['id'] != 'tManual' for etapa in grupos.values() for t in etapa)
# 🧪 [FIM: TESTE - CONCILIACAO CASCATA - FILA]


# 🧪 [INÍCIO: TESTE - CONCILIACAO CASCATA - TRIAGEM]
def test_triagem_encaminha_para_a_etapa_do_tipo(client: TestClient, db_session: Session) -> None:
    _semear(db_session)

    receita = client.post('/api/conciliation/tTri/classify', json={'type': 'income'}).json()
    assert receita['type'] == 'income'
    assert receita['conciliationStage'] == 'receita'
    assert receita['reconciled'] is False


def test_triagem_sem_categoria_conclui_o_item(client: TestClient, db_session: Session) -> None:
    _semear(db_session)

    item = client.post('/api/conciliation/tTri/classify', json={'type': 'expense', 'semCategoria': True}).json()
    assert item['conciliationStage'] == 'concluido'
    assert item['reconciled'] is True
# 🧪 [FIM: TESTE - CONCILIACAO CASCATA - TRIAGEM]


# 🧪 [INÍCIO: TESTE - CONCILIACAO CASCATA - ETAPAS]
def test_definir_conta_move_a_receita_para_categoria(client: TestClient, db_session: Session) -> None:
    _semear(db_session)

    item = client.post('/api/conciliation/tRec/account', json={'accountId': 'accB'}).json()
    assert item['accountId'] == 'accB'
    assert item['conciliationStage'] == 'categoria'
    assert item['reconciled'] is False


def test_definir_categoria_conclui(client: TestClient, db_session: Session) -> None:
    _semear(db_session)

    item = client.post('/api/conciliation/tCat/category', json={'categoryId': 'catE'}).json()
    assert item['categoryId'] == 'catE'
    assert item['conciliationStage'] == 'concluido'
    assert item['reconciled'] is True


def test_resolver_a_transferencia_conclui(client: TestClient, db_session: Session) -> None:
    _semear(db_session)

    item = client.post('/api/conciliation/transfers/tTrans/resolve', json={'origemId': 'accA', 'destinoId': 'accB'}).json()
    assert item['type'] == 'transfer'
    assert item['toAccountId'] == 'accB'
    assert item['conciliationStage'] == 'concluido'
    assert item['reconciled'] is True
# 🧪 [FIM: TESTE - CONCILIACAO CASCATA - ETAPAS]


# 🧪 [INÍCIO: TESTE - CONCILIACAO CASCATA - DESCARTAR]
def test_descartar_remove_e_registra_o_ignorado(client: TestClient, db_session: Session) -> None:
    _semear(db_session)

    resposta = client.post('/api/conciliation/tDesc/discard').json()
    assert resposta == {'ok': True}
    assert db_session.get(Transaction, 'tDesc') is None
    # §R4: a sincronizacao do provedor passa a PULAR este movimento externo.
    ignorados = db_session.query(IgnoredMovement).filter_by(externalId='ext-desc').all()
    assert len(ignorados) == 1
    assert ignorados[0].kind == 'undone'
# 🧪 [FIM: TESTE - CONCILIACAO CASCATA - DESCARTAR]
# 🧪 [FIM: TESTE - CONCILIACAO CASCATA]
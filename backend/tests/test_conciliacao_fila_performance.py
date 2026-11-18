# 🧪 [INÍCIO: TESTE - CONCILIACAO FILA PERFORMANCE]
'''§44 / etapa F do carregamento: a FILA nao pode crescer com o tamanho do historico.

Antes, `GET /api/conciliation/queue` lia TODOS os lancamentos importados/sincronizados do workspace
(inclusive o historico inteiro de concluidos) e so' DEPOIS cortava a lista em Python. Agora:

- os CONTADORES saem de UMA consulta (`GROUP BY` da etapa), do conjunto completo;
- cada etapa faz a SUA consulta com `LIMIT`;
- "Concluidos" aceita uma JANELA (`diasConcluidos`; `0` = sem janela) e a devolve no payload.
'''
from __future__ import annotations

from datetime import date, timedelta

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from backend.app.models import Account, Transaction

WS = 'w1'
OUTRO_WS = 'w2'


# 🧪 [INÍCIO: TESTE - CONCILIACAO FILA PERFORMANCE - SEMEAR]
def _semear(db: Session) -> None:
    db.add(Account(id='accA', workspaceId=WS, name='Conta A', institution='Banco', type='checking', balance=0, balanceSource='app'))
    db.add(Account(id='accOutro', workspaceId=OUTRO_WS, name='Outra', institution='Banco', type='checking', balance=0, balanceSource='app'))

    # CINCO a triar (etapa NULA) — o LIMIT vai cortar a lista, mas NAO o contador.
    for indice in range(5):
        db.add(Transaction(
            id=f'tTri{indice}', workspaceId=WS, type='expense', description=f'Padaria {indice}',
            amount=10 + indice, date=f'2026-09-0{indice + 1}', accountId='accA', status='paid',
            source='pdf', reconciled=False,
        ))
    db.add(Transaction(id='tRec', workspaceId=WS, type='income', description='Pix', amount=500, date='2026-09-10', accountId='accA', status='paid', source='mercadopago', reconciled=False, conciliationStage='receita'))

    # CONCLUIDOS: um RECENTE (dentro de 30 dias) e um ANTIGO (fora da janela).
    hoje = date.today()
    db.add(Transaction(
        id='tDoneNovo', workspaceId=WS, type='expense', description='Cafe', amount=15,
        date=hoje.isoformat(), accountId='accA', status='paid', source='pdf',
        reconciled=True, conciliationStage='concluido',
    ))
    db.add(Transaction(
        id='tDoneAntigo', workspaceId=WS, type='expense', description='Antigo', amount=20,
        date=(hoje - timedelta(days=400)).isoformat(), accountId='accA', status='paid',
        source='pdf', reconciled=True, conciliationStage='concluido',
    ))

    # OUTRO workspace e um INTERNO (manual) — nenhum dos dois entra na fila deste.
    db.add(Transaction(id='tOutro', workspaceId=OUTRO_WS, type='expense', description='De fora', amount=9, date='2026-09-11', accountId='accOutro', status='paid', source='pdf', reconciled=False))
    db.add(Transaction(id='tManual', workspaceId=WS, type='expense', description='Digitado', amount=5, date='2026-09-12', accountId='accA', status='paid', source='manual', reconciled=False))
    db.commit()
# 🧪 [FIM: TESTE - CONCILIACAO FILA PERFORMANCE - SEMEAR]


# 🧪 [INÍCIO: TESTE - CONCILIACAO FILA PERFORMANCE - CONTADORES]
def test_contador_e_do_conjunto_completo_mas_a_lista_respeita_o_limite(
    client: TestClient, db_session: Session
) -> None:
    _semear(db_session)

    fila = client.get('/api/conciliation/queue', params={'workspaceId': WS, 'limite': 2}).json()

    # O CONTADOR enxerga os 5; a LISTA traz so' os 2 mais recentes (data desc).
    assert fila['counts']['triagem'] == 5
    assert [item['id'] for item in fila['grupos']['triagem']] == ['tTri4', 'tTri3']
    assert fila['counts']['receita'] == 1
    assert [item['id'] for item in fila['grupos']['receita']] == ['tRec']
# 🧪 [FIM: TESTE - CONCILIACAO FILA PERFORMANCE - CONTADORES]


# 🧪 [INÍCIO: TESTE - CONCILIACAO FILA PERFORMANCE - JANELA]
def test_concluidos_respeitam_a_janela_e_a_devolvem_no_payload(
    client: TestClient, db_session: Session
) -> None:
    _semear(db_session)

    # Janela de 30 dias: o antigo (400 dias) NAO entra — nem na lista, nem no contador.
    fila = client.get(
        '/api/conciliation/queue',
        params={'workspaceId': WS, 'diasConcluidos': 30},
    ).json()
    assert fila['diasConcluidos'] == 30
    assert fila['counts']['concluido'] == 1
    assert [item['id'] for item in fila['grupos']['concluido']] == ['tDoneNovo']

    # Sem janela (`0`), o historico inteiro de concluidos volta (comportamento anterior).
    tudo = client.get(
        '/api/conciliation/queue',
        params={'workspaceId': WS, 'diasConcluidos': 0},
    ).json()
    assert tudo['counts']['concluido'] == 2
    assert [item['id'] for item in tudo['grupos']['concluido']] == ['tDoneNovo', 'tDoneAntigo']
# 🧪 [FIM: TESTE - CONCILIACAO FILA PERFORMANCE - JANELA]


# 🧪 [INÍCIO: TESTE - CONCILIACAO FILA PERFORMANCE - ESCOPO]
def test_fila_nao_vaza_entre_workspaces_nem_traz_os_internos(
    client: TestClient, db_session: Session
) -> None:
    _semear(db_session)

    fila = client.get('/api/conciliation/queue', params={'workspaceId': WS}).json()
    ids = [item['id'] for etapa in fila['grupos'].values() for item in etapa]

    assert 'tOutro' not in ids  # outro workspace
    assert 'tManual' not in ids  # origem INTERNA (o manual ja' nasce pronto no formulario)
    assert set(fila['grupos'].keys()) == {'triagem', 'receita', 'transferencia', 'categoria', 'concluido'}
# 🧪 [FIM: TESTE - CONCILIACAO FILA PERFORMANCE - ESCOPO]
# 🧪 [FIM: TESTE - CONCILIACAO FILA PERFORMANCE]
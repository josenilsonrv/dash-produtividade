# 🧪 [INÍCIO: TESTE - CONCILIACAO SEMELHANTES]
'''§44/§45 — "aplicar aos lançamentos de mesmo nome" (`POST /api/conciliation/apply-similar`).

A opção da modal replica a decisão nos JÁ existentes SEM criar regra permanente. Diferente do
`applyNow` da regra, ela cobre TUDO o que a modal edita: tipo, CONTA (receita/despesa), categoria
(ou "sem categoria") e as pontas/semântica da transferência. Estes testes travam o resultado, a
régua de proteção (§50/§M9) e o re-base único do saldo.
'''
from __future__ import annotations

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from backend.app.domain.balances import saldo_das_movimentacoes
from backend.app.models import Account, Category, Transaction

WS = 'w1'


# 🧪 [INÍCIO: TESTE - CONCILIACAO SEMELHANTES - SEMEAR]
def _conta(identificador: str = 'accA', workspace: str = WS) -> Account:
    return Account(
        id=identificador,
        workspaceId=workspace,
        name=f'Conta {identificador[-1].upper()}',
        institution='Banco',
        type='checking',
        balance=0,
        balanceSource='app',
    )


def _categoria(identificador: str, nome: str) -> Category:
    return Category(
        id=identificador,
        userId=None,
        name=nome,
        icon='folder',
        color='#6366f1',
        type='expense',
        subcategories=[],
    )


def _tx(
    identificador: str,
    *,
    tipo: str = 'expense',
    descricao: str = 'Uber do Brasil',
    conta: str = 'accA',
    categoria: str = '',
    fonte: str = 'pdf',
    etapa: str | None = 'categoria',
    editado: bool = False,
    origem_categoria: str = '',
    workspace: str = WS,
    contraparte: str = 'Uber do Brasil',
) -> Transaction:
    return Transaction(
        id=identificador,
        workspaceId=workspace,
        type=tipo,
        description=descricao,
        originalDescription=descricao,
        amount=10,
        date='2026-09-01',
        accountId=conta,
        categoryId=categoria,
        categorySource=origem_categoria,
        status='paid',
        source=fonte,
        reconciled=False,
        conciliationStage=etapa,
        userEdited=editado,
        tags=[],
        isFixed=False,
        counterparties=[
            {'kind': 'merchant', 'name': contraparte, 'source': fonte, 'confidence': 'high'}
        ],
    )


def _semear(db: Session) -> None:
    '''Referência + 2 elegíveis + 2 protegidos + nome diferente + OUTRO workspace.'''
    db.add_all([_conta('accA'), _conta('accB')])
    db.add_all([_categoria('catExp', 'Transporte'), _categoria('catManual', 'Lazer')])
    db.add_all(
        [
            _tx('tRef', etapa=None),
            _tx('tOutro', fonte='csv'),
            _tx('tReceita', tipo='income', conta='accB', fonte='mercadopago', etapa='receita'),
            # §50: já editado pelo usuário — a replicação respeita (receita/despesa).
            _tx('tEditado', editado=True),
            # §M9: decisão manual da categoria — nunca sobrescrita por regra/replicação.
            _tx('tManual', categoria='catManual', origem_categoria='manual'),
            # Nome DIFERENTE e outro WORKSPACE: não podem ser tocados.
            _tx('tOutroNome', descricao='Padaria', contraparte='Padaria'),
            _tx('tOutroWorkspace', workspace='w2'),
        ]
    )
    db.commit()
# 🧪 [FIM: TESTE - CONCILIACAO SEMELHANTES - SEMEAR]


# 🧪 [INÍCIO: TESTE - CONCILIACAO SEMELHANTES - APLICAR]
def _aplicar(client: TestClient, **overrides: object):
    payload: dict[str, object] = {
        'referenceIds': ['tRef'],
        'keys': [{'kind': 'merchant', 'pattern': 'Uber do Brasil'}],
        'params': {
            'type': 'expense',
            'accountId': 'accA',
            'categoryId': 'catExp',
            'semCategoria': False,
        },
    }
    payload.update(overrides)
    return client.post('/api/conciliation/apply-similar', json=payload)


def test_aplica_tipo_conta_e_categoria_nos_outros_de_mesmo_nome(
    client: TestClient, db_session: Session
) -> None:
    '''A decisão da modal vale para os já existentes — inclusive a CONTA, que a regra não replica.'''
    _semear(db_session)

    resultado = _aplicar(client).json()

    assert resultado['matched'] == 4
    assert resultado['updated'] == 2
    # `tEditado` (userEdited) + `tManual` (categorySource=manual) foram respeitados.
    assert resultado['ignored'] == 2
    assert resultado['saldosReconciliados'] == 2

    for tid in ('tOutro', 'tReceita'):
        row = db_session.get(Transaction, tid)
        assert (row.type, row.accountId, row.categoryId) == ('expense', 'accA', 'catExp')
        assert row.categorySource == 'manual'
        assert row.conciliationStage == 'concluido' and row.reconciled is True

    editado = db_session.get(Transaction, 'tEditado')
    assert editado.categoryId == '' and editado.categorySource == ''
    assert editado.conciliationStage == 'categoria' and editado.reconciled is False

    manual = db_session.get(Transaction, 'tManual')
    assert (manual.categoryId, manual.categorySource) == ('catManual', 'manual')
    assert manual.conciliationStage == 'categoria'

    # A REFERÊNCIA não é reescrita pela rota (ela já passou pelo `/classify` na tela).
    referencia = db_session.get(Transaction, 'tRef')
    assert referencia.categoryId == '' and referencia.conciliationStage is None

    # Nome diferente e outro workspace intactos.
    assert db_session.get(Transaction, 'tOutroNome').categoryId == ''
    outro_ws = db_session.get(Transaction, 'tOutroWorkspace')
    assert outro_ws.categoryId == '' and outro_ws.conciliationStage == 'categoria'

    # O saldo das contas `app` tocadas fecha com a soma dos lançamentos (re-base único).
    for conta_id in ('accA', 'accB'):
        assert db_session.get(Account, conta_id).balance == saldo_das_movimentacoes(
            db_session, conta_id
        )
# 🧪 [FIM: TESTE - CONCILIACAO SEMELHANTES - APLICAR]


# 🧪 [INÍCIO: TESTE - CONCILIACAO SEMELHANTES - SEM CATEGORIA]
def test_sem_categoria_conclui_e_limpa_os_semelhantes(
    client: TestClient, db_session: Session
) -> None:
    '''"Sem categoria (concluir assim)" replica E limpa uma categoria anterior (§64).'''
    db_session.add_all([_conta('accA'), _categoria('catExp', 'Transporte')])
    db_session.add_all(
        [
            _tx('tA', categoria='catExp', origem_categoria='rule'),
            _tx('tB', categoria='catExp', origem_categoria='rule'),
        ]
    )
    db_session.commit()

    # A referência é classificada pelo fluxo ÚNICO (é o que a tela faz antes da replicação).
    client.post('/api/conciliation/tA/classify', json={'type': 'expense', 'semCategoria': True})

    resultado = _aplicar(
        client,
        referenceIds=['tA'],
        params={'type': 'expense', 'semCategoria': True},
    ).json()

    assert resultado['matched'] == 1 and resultado['updated'] == 1
    for tid in ('tA', 'tB'):
        row = db_session.get(Transaction, tid)
        assert row.categoryId == '' and row.categorySource == ''
        assert row.conciliationStage == 'concluido' and row.reconciled is True
# 🧪 [FIM: TESTE - CONCILIACAO SEMELHANTES - SEM CATEGORIA]


# 🧪 [INÍCIO: TESTE - CONCILIACAO SEMELHANTES - TRANSFERENCIA]
def test_transferencia_orienta_o_par_pela_direcao_de_cada_linha(
    client: TestClient, db_session: Session
) -> None:
    '''O par ensinado é SIMÉTRICO (§47): cada linha cai no lado que a direção dela indica.'''
    db_session.add_all([_conta('accA'), _conta('accB')])
    db_session.add_all(
        [
            _tx('tRef', etapa='categoria'),
            _tx('tSaida', etapa='categoria'),
            _tx('tEntrada', tipo='income', etapa='receita'),
        ]
    )
    db_session.commit()

    resultado = _aplicar(
        client,
        params={
            'type': 'transfer',
            'origemId': 'accA',
            'destinoId': 'accB',
            'transferKind': 'resgate',
        },
    ).json()

    assert resultado['matched'] == 2 and resultado['updated'] == 2

    saida = db_session.get(Transaction, 'tSaida')
    assert (saida.type, saida.accountId, saida.toAccountId) == ('transfer', 'accA', 'accB')
    assert 'resgate' in (saida.tags or [])
    assert saida.conciliationStage == 'concluido' and saida.reconciled is True

    entrada = db_session.get(Transaction, 'tEntrada')
    assert (entrada.type, entrada.accountId, entrada.toAccountId) == ('transfer', 'accB', 'accA')
    assert 'resgate' in (entrada.tags or [])
    assert entrada.conciliationStage == 'concluido' and entrada.reconciled is True
# 🧪 [FIM: TESTE - CONCILIACAO SEMELHANTES - TRANSFERENCIA]


# 🧪 [INÍCIO: TESTE - CONCILIACAO SEMELHANTES - VALIDACOES]
def test_validacoes_e_referencias_de_workspaces_diferentes(
    client: TestClient, db_session: Session
) -> None:
    _semear(db_session)

    sem_referencia = client.post(
        '/api/conciliation/apply-similar',
        json={
            'keys': [{'kind': 'merchant', 'pattern': 'Uber do Brasil'}],
            'params': {'type': 'expense'},
        },
    )
    assert sem_referencia.status_code == 422

    assert _aplicar(client, params={'type': 'x'}).status_code == 422
    assert _aplicar(client, referenceIds=['nao-existe']).status_code == 404

    sem_chaves = _aplicar(client, keys=[]).json()
    assert sem_chaves == {'matched': 0, 'updated': 0, 'ignored': 0, 'saldosReconciliados': 0}

    db_session.add(_tx('tW2', workspace='w2'))
    db_session.commit()
    misto = _aplicar(client, referenceIds=['tRef', 'tW2'])
    assert misto.status_code == 422
# 🧪 [FIM: TESTE - CONCILIACAO SEMELHANTES - VALIDACOES]
# 🧪 [FIM: TESTE - CONCILIACAO SEMELHANTES]

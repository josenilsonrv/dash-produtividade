# 🧪 [INÍCIO: TESTE - CONCILIACAO CASCATA]
'''§44: a Conciliacao em CASCATA (Triagem -> Receita -> Transferencia -> Categoria -> Concluido).

Trava a FILA (`GET /api/conciliation/queue`), o ENCAMINHAMENTO por tipo (`classify`), as etapas
(`account`/`category`/`resolve`) e o DESCARTAR (remove + registra o `externalId` como ignorado).
'''
from __future__ import annotations

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from backend.app.domain.balances import apply_effect, saldo_das_movimentacoes
from backend.app.models import Account, Category, IgnoredMovement, Transaction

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
# 🧪 [INÍCIO: TESTE - CONCILIACAO CASCATA - FILTROS]
def test_fila_filtra_por_busca_periodo_conta_tipo_e_valor(
    client: TestClient, db_session: Session
) -> None:
    _semear(db_session)
    # Uma receita na CONTA B prova o filtro por conta (a semeadura base so' usa a conta A).
    db_session.add(
        Transaction(
            id="tRecB",
            workspaceId=WS,
            type="income",
            description="Pix conta B",
            amount=250,
            date="2026-09-10",
            accountId="accB",
            status="paid",
            source="pdf",
            reconciled=False,
            conciliationStage="receita",
        )
    )
    db_session.commit()

    # BUSCA por nome/descricao — a mesma regua da tela de Transacoes.
    fila = client.get(
        "/api/conciliation/queue", params={"workspaceId": WS, "busca": "Padaria"}
    ).json()
    assert [t["id"] for t in fila["grupos"]["triagem"]] == ["tTri"]
    assert fila["counts"]["triagem"] == 1
    assert fila["counts"]["categoria"] == 0
    assert fila["countsTotais"]["triagem"] == 2  # o total continua SEM filtro

    # A MESMA regua cobre a ORIGEM (`mercadopago`) e a descricao (`Mercado`).
    fila = client.get(
        "/api/conciliation/queue", params={"workspaceId": WS, "busca": "Mercado"}
    ).json()
    assert [t["id"] for t in fila["grupos"]["triagem"]] == ["tDesc"]
    assert [t["id"] for t in fila["grupos"]["categoria"]] == ["tCat"]

    # BUSCA pelo NOME DA CONTA (valor resolvido que a tabela mostra).
    fila = client.get(
        "/api/conciliation/queue", params={"workspaceId": WS, "busca": "Conta B"}
    ).json()
    assert [t["id"] for t in fila["grupos"]["receita"]] == ["tRecB"]

    # PERIODO (de/ate).
    fila = client.get(
        "/api/conciliation/queue",
        params={"workspaceId": WS, "de": "2026-09-03", "ate": "2026-09-05"},
    ).json()
    assert [t["id"] for t in fila["grupos"]["categoria"]] == ["tCat"]
    assert [t["id"] for t in fila["grupos"]["transferencia"]] == ["tTrans"]
    assert [t["id"] for t in fila["grupos"]["concluido"]] == ["tDone"]
    assert fila["counts"]["triagem"] == 0

    # CONTA (origem OU destino).
    fila = client.get(
        "/api/conciliation/queue", params={"workspaceId": WS, "conta": "accB"}
    ).json()
    assert [t["id"] for t in fila["grupos"]["receita"]] == ["tRecB"]

    # TIPO.
    fila = client.get(
        "/api/conciliation/queue", params={"workspaceId": WS, "tipo": "income"}
    ).json()
    assert [t["id"] for t in fila["grupos"]["receita"]] == ["tRecB", "tRec"]

    # FAIXA DE VALOR.
    fila = client.get(
        "/api/conciliation/queue",
        params={"workspaceId": WS, "valorMin": 80, "valorMax": 100},
    ).json()
    assert [t["id"] for t in fila["grupos"]["categoria"]] == ["tCat"]
    assert [t["id"] for t in fila["grupos"]["transferencia"]] == ["tTrans"]


def test_fila_recusa_filtros_invalidos(client: TestClient, db_session: Session) -> None:
    _semear(db_session)
    invalidos = [
        {"workspaceId": WS, "tipo": "pix"},
        {"workspaceId": WS, "de": "31/12/2026"},
        {"workspaceId": WS, "de": "2026-09-10", "ate": "2026-09-01"},
        {"workspaceId": WS, "valorMin": 100, "valorMax": 10},
    ]
    for params in invalidos:
        resposta = client.get("/api/conciliation/queue", params=params)
        assert resposta.status_code == 422, resposta.text
# 🧪 [FIM: TESTE - CONCILIACAO CASCATA - FILTROS]

# 🧪 [INÍCIO: TESTE - CONCILIACAO CASCATA - DIRECAO DA TRANSFERENCIA]
def test_despesa_marcada_como_transferencia_mantem_a_origem(
    client: TestClient, db_session: Session
) -> None:
    _semear(db_session)

    item = client.post('/api/conciliation/tTri/classify', json={'type': 'transfer'}).json()

    assert item['type'] == 'transfer'
    assert item['accountId'] == 'accA'
    assert not item['toAccountId']
    assert item['conciliationStage'] == 'transferencia'
    assert item['reconciled'] is False

    fila = client.get('/api/conciliation/queue', params={'workspaceId': WS}).json()
    pendente = next(t for t in fila['grupos']['transferencia'] if t['id'] == 'tTri')
    assert pendente['motivo'] == 'SEM_DESTINO'

    resolvido = client.post(
        '/api/conciliation/transfers/tTri/resolve', json={'destinoId': 'accB'}
    ).json()
    assert resolvido['accountId'] == 'accA'
    assert resolvido['toAccountId'] == 'accB'
    assert resolvido['conciliationStage'] == 'concluido'
    assert resolvido['reconciled'] is True


def test_receita_marcada_como_transferencia_vira_o_destino(
    client: TestClient, db_session: Session
) -> None:
    _semear(db_session)

    item = client.post('/api/conciliation/tRec/classify', json={'type': 'transfer'}).json()

    assert item['type'] == 'transfer'
    assert item['accountId'] == ''
    assert item['toAccountId'] == 'accA'
    assert item['conciliationStage'] == 'transferencia'

    fila = client.get('/api/conciliation/queue', params={'workspaceId': WS}).json()
    pendente = next(t for t in fila['grupos']['transferencia'] if t['id'] == 'tRec')
    assert pendente['motivo'] == 'SEM_ORIGEM'

    resolvido = client.post(
        '/api/conciliation/transfers/tRec/resolve', json={'origemId': 'accB'}
    ).json()
    assert resolvido['accountId'] == 'accB'
    assert resolvido['toAccountId'] == 'accA'
    assert resolvido['conciliationStage'] == 'concluido'


def test_triagem_em_lote_tambem_respeita_a_direcao(
    client: TestClient, db_session: Session
) -> None:
    _semear(db_session)

    resposta = client.post(
        '/api/conciliation/bulk',
        json={
            'action': 'classify',
            'transactionIds': ['tTri', 'tRec'],
            'params': {'type': 'transfer'},
        },
    )

    assert resposta.status_code == 200, resposta.text
    tri = db_session.get(Transaction, 'tTri')
    rec = db_session.get(Transaction, 'tRec')
    assert (tri.accountId, tri.toAccountId) == ('accA', None)
    assert (rec.accountId, rec.toAccountId) == ('', 'accA')
# 🧪 [FIM: TESTE - CONCILIACAO CASCATA - DIRECAO DA TRANSFERENCIA]

# 🧪 [INÍCIO: TESTE - CONCILIACAO CASCATA - RESGATE E APLICACAO]
def test_resgate_e_aplicacao_sao_transferencias_neutras(
    client: TestClient, db_session: Session
) -> None:
    _semear(db_session)

    # Resgate: dinheiro ENTRA na conta do lancamento (destino), falta a origem (pote/investimento).
    resgate = client.post(
        '/api/conciliation/tRec/classify',
        json={'type': 'transfer', 'transferKind': 'resgate'},
    ).json()
    assert resgate['type'] == 'transfer'
    assert 'resgate' in resgate['tags']
    assert resgate['conciliationStage'] == 'transferencia'
    assert resgate['accountId'] == ''
    assert resgate['toAccountId'] == 'accA'

    # Aplicacao: dinheiro SAI da conta do lancamento (origem), falta o destino (pote/investimento).
    aplicacao = client.post(
        '/api/conciliation/tTri/classify',
        json={'type': 'transfer', 'transferKind': 'aplicacao'},
    ).json()
    assert aplicacao['type'] == 'transfer'
    assert 'aplicacao' in aplicacao['tags']
    assert aplicacao['conciliationStage'] == 'transferencia'
    assert aplicacao['accountId'] == 'accA'
    assert not aplicacao['toAccountId']

    # Sair de transferencia remove a etiqueta (nao pode virar despesa "aplicacao").
    despesa = client.post('/api/conciliation/tTri/classify', json={'type': 'expense'}).json()
    assert despesa['type'] == 'expense'
    assert 'aplicacao' not in despesa['tags']


def test_transfer_kind_invalido_responde_422(client: TestClient, db_session: Session) -> None:
    _semear(db_session)

    invalido = client.post(
        '/api/conciliation/tTri/classify',
        json={'type': 'transfer', 'transferKind': 'pix'},
    )
    assert invalido.status_code == 422, invalido.text

    combinacao = client.post(
        '/api/conciliation/tTri/classify',
        json={'type': 'expense', 'transferKind': 'resgate'},
    )
    assert combinacao.status_code == 422, combinacao.text
def test_lote_resgate_aplicacao_processa_todos_os_selecionados(
    client: TestClient, db_session: Session
) -> None:
    _semear(db_session)
    ids = ['tTri', 'tRec', 'tCat']

    resposta = client.post(
        '/api/conciliation/bulk',
        json={
            'action': 'classify',
            'transactionIds': ids,
            'params': {'type': 'transfer', 'transferKind': 'resgate'},
        },
    )

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()['updated'] == len(ids)
    for transaction_id in ids:
        row = db_session.get(Transaction, transaction_id)
        assert row is not None
        assert row.type == 'transfer'
        assert row.conciliationStage == 'transferencia'
        assert 'resgate' in row.tags

def test_semantica_na_etapa_das_pontas_conclui_e_preserva_a_etiqueta(
    client: TestClient, db_session: Session
) -> None:
    '''§44: a etapa TRANSFERÊNCIA também marca Resgate/Aplicação — na linha e no lote.

    A semântica entra pelo MESMO `/classify` da Triagem; com as DUAS pontas o item CONCLUI na
    mesma escrita. Depois disso, completar/trocar as pontas pelo `/resolve` NÃO pode perder a
    etiqueta (ela só sai ao converter para receita/despesa).
    '''
    _semear(db_session)

    # Despesa (sai de accA) marcada como APLICAÇÃO + destino escolhido na própria linha.
    aplicacao = client.post(
        '/api/conciliation/tTri/classify',
        json={'type': 'transfer', 'transferKind': 'aplicacao', 'destinoId': 'accB'},
    ).json()
    assert aplicacao['type'] == 'transfer'
    assert aplicacao['accountId'] == 'accA'
    assert aplicacao['toAccountId'] == 'accB'
    assert aplicacao['conciliationStage'] == 'concluido'
    assert aplicacao['reconciled'] is True
    assert 'aplicacao' in aplicacao['tags']

    # Receita (entra em accA) marcada como RESGATE + origem escolhida: conclui e guarda a tag.
    resgate = client.post(
        '/api/conciliation/tRec/classify',
        json={'type': 'transfer', 'transferKind': 'resgate', 'origemId': 'accB'},
    ).json()
    assert resgate['accountId'] == 'accB'
    assert resgate['toAccountId'] == 'accA'
    assert resgate['conciliationStage'] == 'concluido'
    assert 'resgate' in resgate['tags']

    # A etiqueta sobrevive a uma nova escrita que só completa as pontas.
    resolvido = client.post(
        '/api/conciliation/transfers/tTri/resolve',
        json={'origemId': 'accA', 'destinoId': 'accB'},
    ).json()
    assert resolvido['conciliationStage'] == 'concluido'
    assert 'aplicacao' in resolvido['tags']

# 🧪 [FIM: TESTE - CONCILIACAO CASCATA - RESGATE E APLICACAO]

# 🧪 [INÍCIO: TESTE - CONCILIACAO CASCATA - PONTAS NA TRIAGEM]
def test_triagem_com_as_pontas_conclui_a_transferencia_numa_escrita(
    client: TestClient, db_session: Session
) -> None:
    '''§44 (Fase 2): "Conciliar (1 passo)" — a MESMA escrita classifica e completa as pontas.'''
    _semear(db_session)

    item = client.post(
        '/api/conciliation/tTri/classify',
        json={'type': 'transfer', 'origemId': 'accA', 'destinoId': 'accB'},
    ).json()

    assert item['type'] == 'transfer'
    assert (item['accountId'], item['toAccountId']) == ('accA', 'accB')
    assert item['conciliationStage'] == 'concluido'
    assert item['reconciled'] is True
    assert item['categoryId']  # transferencia tem categoria NEUTRA (nao e' despesa)

    fila = client.get('/api/conciliation/queue', params={'workspaceId': WS}).json()
    assert all(t['id'] != 'tTri' for t in fila['grupos']['transferencia'])


def test_triagem_com_uma_ponta_so_continua_na_etapa_transferencia(
    client: TestClient, db_session: Session
) -> None:
    '''A ponta informada entra; faltando a outra, o item segue na etapa TRANSFERENCIA.'''
    _semear(db_session)

    item = client.post(
        '/api/conciliation/tRec/classify',
        json={'type': 'transfer', 'destinoId': 'accB'},
    ).json()

    assert item['accountId'] == ''
    assert item['toAccountId'] == 'accB'
    assert item['conciliationStage'] == 'transferencia'
    assert item['reconciled'] is False


def test_triagem_conclui_transferencia_que_ja_veio_completa(
    client: TestClient, db_session: Session
) -> None:
    '''Importada com as DUAS pontas: a triagem nao pede um segundo passo para concluir.'''
    _semear(db_session)
    db_session.add(
        Transaction(
            id='tTransOk',
            workspaceId=WS,
            type='transfer',
            description='Completa',
            amount=50,
            date='2026-09-08',
            accountId='accA',
            toAccountId='accB',
            status='paid',
            source='pdf',
            reconciled=False,
        )
    )
    db_session.commit()

    item = client.post('/api/conciliation/tTransOk/classify', json={'type': 'transfer'}).json()

    assert (item['accountId'], item['toAccountId']) == ('accA', 'accB')
    assert item['conciliationStage'] == 'concluido'
    assert item['reconciled'] is True


def test_triagem_recusa_a_mesma_conta_na_transferencia_comum(
    client: TestClient, db_session: Session
) -> None:
    """Transferencia COMUM com a mesma conta continua 422 (vira credito sem contrapartida, §47)."""
    _semear(db_session)

    resposta = client.post(
        '/api/conciliation/tTri/classify',
        json={'type': 'transfer', 'origemId': 'accA', 'destinoId': 'accA'},
    )
    assert resposta.status_code == 422, resposta.text


def test_triagem_permite_a_mesma_conta_em_resgate_e_aplicacao(
    client: TestClient, db_session: Session
) -> None:
    """RESGATE/APLICACAO com as duas pontas na MESMA conta: permitido e NEUTRO (§45).

    O dinheiro so' mudou de pote dentro do mesmo lugar rastreado — nao entra em Receitas/Despesas
    e nao mexe no saldo. A etiqueta fica no lancamento para a tela explicar o que aconteceu.
    """
    _semear(db_session)

    item = client.post(
        '/api/conciliation/tTri/classify',
        json={
            'type': 'transfer',
            'transferKind': 'resgate',
            'origemId': 'accA',
            'destinoId': 'accA',
        },
    ).json()

    assert (item['accountId'], item['toAccountId']) == ('accA', 'accA')
    assert 'resgate' in item['tags']
    assert item['conciliationStage'] == 'concluido'
    assert item['reconciled'] is True


def test_resgate_com_a_mesma_conta_nao_mexe_no_saldo(db_session: Session) -> None:
    """O EFEITO no saldo do par identico marcado como resgate/aplicacao e' ZERO (decisao §45)."""
    db_session.add(
        Account(
            id='accNeutra',
            workspaceId=WS,
            name='Carteira',
            institution='Banco',
            type='checking',
            balance=50,
            balanceSource='app',
        )
    )
    db_session.add(
        Transaction(
            id='tNeutra',
            workspaceId=WS,
            type='transfer',
            description='Saldo Mercado Pago',
            amount=100,
            date='2026-10-01',
            accountId='accNeutra',
            toAccountId='accNeutra',
            tags=['resgate'],
            status='paid',
            source='pdf',
            reconciled=True,
            conciliationStage='concluido',
        )
    )
    db_session.commit()

    apply_effect(db_session, db_session.get(Transaction, 'tNeutra').to_dict(), 1)
    db_session.commit()

    assert db_session.get(Account, 'accNeutra').balance == 50
    assert saldo_das_movimentacoes(db_session, 'accNeutra') == 0


def test_classify_resolve_conta_e_categoria_na_mesma_escrita(
    client: TestClient, db_session: Session
) -> None:
    """A escrita UNICA da Triagem: tipo + conta + categoria concluem o item de uma vez (§44)."""
    _semear(db_session)
    db_session.add(
        Category(
            id='catMercado',
            userId=None,
            name='Mercado',
            icon='cart',
            color='#6366f1',
            type='expense',
        )
    )
    db_session.commit()

    item = client.post(
        '/api/conciliation/tTri/classify',
        json={'type': 'expense', 'accountId': 'accB', 'categoryId': 'catMercado'},
    ).json()

    assert item['accountId'] == 'accB'
    assert item['categoryId'] == 'catMercado'
    assert item['categorySource'] == 'manual'
    assert item['conciliationStage'] == 'concluido'
    assert item['reconciled'] is True


def test_classify_recusa_categoria_de_outro_tipo(
    client: TestClient, db_session: Session
) -> None:
    """A categoria escolhida precisa valer para o TIPO do lancamento (a tela ja' filtra)."""
    _semear(db_session)
    db_session.add(
        Category(
            id='catReceita',
            userId=None,
            name='Salário',
            icon='dollar',
            color='#16a34a',
            type='income',
        )
    )
    db_session.commit()

    resposta = client.post(
        '/api/conciliation/tTri/classify',
        json={'type': 'expense', 'categoryId': 'catReceita'},
    )
    assert resposta.status_code == 422, resposta.text


def test_triagem_recusa_conta_inexistente_nas_pontas(
    client: TestClient, db_session: Session
) -> None:
    _semear(db_session)

    resposta = client.post(
        '/api/conciliation/tTri/classify',
        json={'type': 'transfer', 'destinoId': 'accFantasma'},
    )
    assert resposta.status_code == 404, resposta.text
# 🧪 [FIM: TESTE - CONCILIACAO CASCATA - PONTAS NA TRIAGEM]

# 🧪 [FIM: TESTE - CONCILIACAO CASCATA]
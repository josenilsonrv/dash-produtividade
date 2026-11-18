# 🧪 [INÍCIO: TESTE - REALTIME CONCILIATION]
'''§44 / etapa G do carregamento: a CONCILIACAO avisa as colecoes que ela afeta.

Sem a entrada no mapa, uma escrita em `/api/conciliation/...` publicava o recurso
`conciliation` — que nenhuma colecao do front escuta. Resultado: a fila de OUTRA aba ficava
velha ate um F5, mesmo com o tempo real ligado.

O aviso NAO carrega dado financeiro (contrato do canal): so' diz QUAIS colecoes recarregar.
'''
from backend.app.services.realtime import recursos_do_caminho


# 🧪 [INÍCIO: TESTE - REALTIME CONCILIATION - MAPA]
def test_escrita_de_conciliacao_avisa_lancamentos_contas_e_lotes() -> None:
    caminhos = (
        '/api/conciliation/abc/classify',
        '/api/conciliation/abc/account',
        '/api/conciliation/abc/category',
        '/api/conciliation/abc/discard',
        '/api/conciliation/transfers/abc/resolve',
        '/api/conciliation/bulk',
    )
    for caminho in caminhos:
        assert set(recursos_do_caminho(caminho)) == {
            'transactions',
            'accounts',
            'importJobs',
        }, caminho
# 🧪 [FIM: TESTE - REALTIME CONCILIATION - MAPA]


# 🧪 [INÍCIO: TESTE - REALTIME CONCILIATION - OUTROS RECURSOS]
def test_mapa_nao_muda_o_aviso_dos_outros_recursos() -> None:
    assert recursos_do_caminho('/api/transactions/1') == ('transactions', 'accounts')
    assert recursos_do_caminho('/api/lastro/ajustar') == ('transactions', 'accounts')
    assert recursos_do_caminho('/api/mercadopago/sync') == (
        'accounts',
        'cards',
        'transactions',
        'importJobs',
    )
# 🧪 [FIM: TESTE - REALTIME CONCILIATION - OUTROS RECURSOS]
# 🧪 [FIM: TESTE - REALTIME CONCILIATION]
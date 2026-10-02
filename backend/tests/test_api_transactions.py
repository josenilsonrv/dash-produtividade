# 🧪 [INÍCIO: TESTE - API_TRANSACTIONS]
"""Testes de integracao da API (SQLite em memoria, autenticacao desligada)."""
from __future__ import annotations

from fastapi.testclient import TestClient

from backend.app.domain import finance_rules as fr
from backend.app.domain.balances import saldo_das_contas_correntes
from backend.tests.conftest import semear_saldo


# 🧪 [INÍCIO: TESTE - CREATE ACCOUNT]
def _create_account(client: TestClient, account_id: str = "acc1", balance: float = 1000, workspace: str = "w1") -> None:
    """Cria a conta SEM saldo (o CRUD ignora `balance`) e semeia o valor no SERVIDOR (§F1)."""
    response = client.post(
        "/api/accounts",
        json={
            "id": account_id,
            "workspaceId": workspace,
            "name": "Conta Corrente",
            "institution": "Nubank",
            "type": "checking",
            "color": "#8b5cf6",
            "icon": "wallet",
            "currency": "BRL",
        },
    )
    assert response.status_code == 201, response.text
    semear_saldo(account_id, balance)
# 🧪 [FIM: TESTE - CREATE ACCOUNT]


# 🧪 [INÍCIO: TESTE - CRIAR CONTA DE UM TIPO]
def _criar_conta(client: TestClient, account_id: str, tipo: str, balance: float = 0.0) -> None:
    """Cria uma conta de um TIPO especifico e semeia o saldo no SERVIDOR (§F1).

    Necessario porque `_create_account` cria sempre `checking` — e a diferenca entre "conta
    corrente" (entra no Saldo, §Saldo) e os demais tipos (compoem o patrimonio) e' justamente o
    que estes testes medem.
    """
    resposta = client.post(
        "/api/accounts",
        json={
            "id": account_id,
            "workspaceId": "w1",
            "name": f"Conta {account_id}",
            "institution": "Teste",
            "type": tipo,
            "color": "#0ea5e9",
            "icon": "wallet",
            "currency": "BRL",
        },
    )
    assert resposta.status_code == 201, resposta.text
    semear_saldo(account_id, balance)
# 🧪 [FIM: TESTE - CRIAR CONTA DE UM TIPO]


# 🧪 [INÍCIO: TESTE - SALDO DE CONTA DO BANCO NAO E AJUSTADO ]
def test_saldo_de_conta_do_banco_nao_e_ajustado_por_lancamento(client: TestClient) -> None:
    """§48: quem manda no saldo de uma conta do Open Finance e o banco.

    O lancamento entra (aparece no extrato e nos totais), mas NAO soma/subtrai do saldo —
    senao o app ajustaria um valor que ele nao calcula e a conta divergiria ate a proxima
    sincronizacao.
    """
    _create_account(client, "accBanco", 1000)
    # O Open Finance marca a conta assim ao sincronizar.
    marcada = client.put("/api/accounts/accBanco", json={"balanceSource": "institution"})
    assert marcada.status_code == 200, marcada.text
    _create_account(client, "accApp", 1000)

    for acc in ("accBanco", "accApp"):
        resposta = client.post(
            "/api/transactions",
            json={
                "id": f"t-{acc}",
                "workspaceId": "w1",
                "type": "expense",
                "description": "Compra",
                "amount": 100,
                "date": "2026-07-01",
                "categoryId": "cat1",
                "accountId": acc,
                "status": "paid",
                "tags": [],
                "isFixed": False,
            },
        )
        assert resposta.status_code == 201, resposta.text

    saldos = {item["id"]: item["balance"] for item in client.get("/api/accounts").json()}
    assert saldos["accBanco"] == 1000.0  # o banco manda
    assert saldos["accApp"] == 900.0  # o app soma
# 🧪 [FIM: TESTE - SALDO DE CONTA DO BANCO NAO E AJUSTADO ]


# 🧪 [INÍCIO: TESTE - HEALTH INDICA BANCO NAO CONFIGURADO NO ]
def test_health_indica_banco_nao_configurado_no_ambiente_de_teste(client: TestClient) -> None:
    body = client.get("/api/health").json()
    assert body["status"] == "degradado"
    assert body["database"] == "nao configurado"
    assert body["resources"] == 30
# 🧪 [FIM: TESTE - HEALTH INDICA BANCO NAO CONFIGURADO NO ]


# 🧪 [INÍCIO: TESTE - CRUD GENERICO DE CONTAS]
def test_crud_generico_de_contas(client: TestClient) -> None:
    """O CRUD edita a CONTA; o SALDO e do servidor (§F1) e o cliente nao o escreve.

    Antes este teste provava o contrario (mandar `balance: 2500` no PUT mudava o saldo): era
    justamente o furo de dois escritores — um cliente desatualizado sobrescrevia o saldo do
    servidor. Agora o campo enviado pelo cliente e DESCARTADO, e o resto do payload e aplicado.
    """
    _create_account(client)

    listed = client.get("/api/accounts").json()
    assert [item["id"] for item in listed] == ["acc1"]
    assert listed[0]["balance"] == 1000

    updated = client.put("/api/accounts/acc1", json={"name": "Conta Poupanca", "balance": 2500})
    assert updated.status_code == 200
    assert updated.json()["name"] == "Conta Poupanca"
    # `balance` ignorado: continua o que o SERVIDOR tem (o valor semeado por `semear_saldo`).
    assert updated.json()["balance"] == 1000
    assert client.get("/api/accounts/acc1").json()["balance"] == 1000

    # A exclusao ganhou LIMPEZA das referencias (§47): a resposta traz o que saiu junto.
    # Aqui a conta nao e' destino de nada, entao a limpeza e' zero.
    excluida = client.delete("/api/accounts/acc1").json()
    assert excluida["ok"] is True
    assert excluida["limpeza"] == {"categoryRules": 0, "transfers": 0}
    assert client.get("/api/accounts/acc1").status_code == 404
# 🧪 [FIM: TESTE - CRUD GENERICO DE CONTAS]


# 🧪 [INÍCIO: TESTE - BALANCE DO CLIENTE E DESCARTADO]
def test_criar_conta_ignora_balance_do_cliente(client: TestClient) -> None:
    """O saldo nasce ZERO: quem o mantem e o SERVIDOR (§F1).

    Antes, criar a conta com `balance: 999` gravava 999 — o cliente escrevia o saldo mais
    importante do app. O "saldo inicial" do produto e um LANCAMENTO de receita
    (`src/lib/openingBalance.ts`), nao um campo da conta.
    """
    created = client.post(
        "/api/accounts",
        json={"id": "acc1", "workspaceId": "w1", "name": "Conta", "balance": 999},
    )
    assert created.status_code == 201, created.text
    assert created.json()["balance"] == 0
    assert client.get("/api/accounts/acc1").json()["balance"] == 0


def test_replace_de_contas_ignora_balance(client: TestClient) -> None:
    """O `PUT /api/accounts` (substitui a colecao inteira) tambem descarta `balance`."""
    replaced = client.put("/api/accounts", json=[{"id": "acc1", "name": "Conta", "balance": 10}])
    assert replaced.status_code == 200
    assert replaced.json() == {"replaced": 1}
    assert client.get("/api/accounts/acc1").json()["balance"] == 0
# 🧪 [FIM: TESTE - BALANCE DO CLIENTE E DESCARTADO]


# 🧪 [INÍCIO: TESTE - CRIAR CONTA COM ID DUPLICADO DEVOLVE 40]
def test_criar_conta_com_id_duplicado_devolve_409(client: TestClient) -> None:
    _create_account(client)
    duplicate = client.post("/api/accounts", json={"id": "acc1", "name": "Outra", "balance": 0})
    assert duplicate.status_code == 409
# 🧪 [FIM: TESTE - CRIAR CONTA COM ID DUPLICADO DEVOLVE 40]


# 🧪 [INÍCIO: TESTE - TRANSACAO PAGA AJUSTA O SALDO E REVERTE]
def test_transacao_paga_ajusta_o_saldo_e_reverte_ao_excluir(client: TestClient) -> None:
    _create_account(client, balance=1000)

    created = client.post(
        "/api/transactions",
        json={
            "id": "t1",
            "workspaceId": "w1",
            "type": "income",
            "description": "Salário",
            "amount": 500,
            "date": "2025-01-05",
            "categoryId": "cat8",
            "accountId": "acc1",
            "status": "paid",
            "tags": ["fixo"],
        },
    )
    assert created.status_code == 201, created.text
    assert client.get("/api/accounts/acc1").json()["balance"] == 1500

    # Editar reverte o efeito antigo e aplica o novo (1000 + 300).
    updated = client.put(
        "/api/transactions/t1",
        json={"amount": 300, "type": "income", "status": "paid", "accountId": "acc1"},
    )
    assert updated.status_code == 200
    assert client.get("/api/accounts/acc1").json()["balance"] == 1300

    assert client.delete("/api/transactions/t1").json() == {"ok": True}
    assert client.get("/api/accounts/acc1").json()["balance"] == 1000
    assert client.get("/api/transactions").json() == []
# 🧪 [FIM: TESTE - TRANSACAO PAGA AJUSTA O SALDO E REVERTE]


# 🧪 [INÍCIO: TESTE - TRANSFERENCIA PAGA MEXE NAS DUAS CONTAS]
def test_transferencia_paga_mexe_nas_duas_contas(client: TestClient) -> None:
    _create_account(client, "acc1", 1000)
    _create_account(client, "acc2", 0)

    response = client.post(
        "/api/transactions",
        json={
            "type": "transfer",
            "description": "Para investimentos",
            "amount": 400,
            "date": "2025-01-20",
            "accountId": "acc1",
            "toAccountId": "acc2",
            "status": "paid",
            "tags": [],
        },
    )
    assert response.status_code == 201, response.text
    assert client.get("/api/accounts/acc1").json()["balance"] == 600
    assert client.get("/api/accounts/acc2").json()["balance"] == 400
# 🧪 [FIM: TESTE - TRANSFERENCIA PAGA MEXE NAS DUAS CONTAS]


# 🧪 [INÍCIO: TESTE - APAGAR TRANSFERENCIA ESTORNA AS DUAS CONTAS]
def test_apagar_transferencia_estorna_as_duas_contas(client: TestClient) -> None:
    """Mover um valor entre contas e' SEMPRE simetrico — e DESFAZER desfaz os DOIS lados.

    A origem perde X e o destino ganha X na criacao; ao apagar, a origem volta a ter o que tinha e
    o destino devolve o credito. Sem o estorno das DUAS pontas o valor fica PRESO numa conta sem
    lancamento que o explique — e o residuo orfao que o `reconciliar_saldos` depois re-baseia.
    """
    _create_account(client, "acc1", 1000)  # origem
    _create_account(client, "acc2", 0)  # destino

    criada = client.post(
        "/api/transactions",
        json={
            "id": "t-transf-apagar",
            "workspaceId": "w1",
            "type": "transfer",
            "description": "Para a poupanca",
            "amount": 400,
            "date": "2026-07-11",
            "categoryId": "cat1",
            "accountId": "acc1",
            "toAccountId": "acc2",
            "status": "paid",
            "tags": [],
            "isFixed": False,
        },
    )
    assert criada.status_code == 201, criada.text
    # A origem SUBTRAI e o destino SOMA.
    assert client.get("/api/accounts/acc1").json()["balance"] == 600
    assert client.get("/api/accounts/acc2").json()["balance"] == 400

    assert client.delete("/api/transactions/t-transf-apagar").json() == {"ok": True}

    # As DUAS contas voltam ao que eram — nenhum valor preso em lugar nenhum.
    assert client.get("/api/accounts/acc1").json()["balance"] == 1000
    assert client.get("/api/accounts/acc2").json()["balance"] == 0
    assert client.get("/api/transactions").json() == []
# 🧪 [FIM: TESTE - APAGAR TRANSFERENCIA ESTORNA AS DUAS CONTAS]


# 🧪 [INÍCIO: TESTE - TRANSFERENCIA PARA A MESMA CONTA SOMA NO SALDO]
def test_transferencia_para_a_mesma_conta_soma_no_saldo(client: TestClient) -> None:
    """Origem = destino (§47): vale a ponta de DESTINO — o valor ENTRA na conta corrente.

    Caso real (resgate do cofrinho, que nao e' uma conta do app): a ponta de destino e' a propria
    conta e o valor tem que aparecer no saldo dela. O servidor nunca teve a trava "destino
    diferente da origem" (ela existia so na tela).
    """
    _create_account(client, "acc1", 1000)

    response = client.post(
        "/api/transactions",
        json={
            "type": "transfer",
            "description": "Resgate para a conta corrente",
            "amount": 400,
            "date": "2025-01-20",
            "accountId": "acc1",
            "toAccountId": "acc1",
            "status": "paid",
            "tags": [],
        },
    )

    assert response.status_code == 201, response.text
    assert response.json()["toAccountId"] == "acc1"
    # A ponta de DESTINO vale: o valor SOMA na conta.
    assert client.get("/api/accounts/acc1").json()["balance"] == 1400
# 🧪 [FIM: TESTE - TRANSFERENCIA PARA A MESMA CONTA SOMA NO SALDO]


# 🧪 [INÍCIO: TESTE - EDITAR PARA TRANSFERENCIA CREDITA A CONTA CORRENTE]
def test_editar_para_transferencia_credita_a_conta_corrente(client: TestClient) -> None:
    """Alterar o TIPO para transferencia (destino = conta CORRENTE) MOVIMENTA os saldos.

    Cenario do dia a dia: o lancamento entrou como RECEITA numa carteira que nao e' conta corrente
    e o usuario descobre que aquilo era, na verdade, uma TRANSFERENCIA para a conta corrente. A
    edicao precisa tirar o dinheiro da carteira (reverter o efeito antigo) e credita-lo na corrente
    — e o Saldo (§Saldo = contas correntes) sobe. Se a reversao do efeito ANTIGO nao acontecesse, a
    receita continuaria contada na carteira e a corrente ficaria sem o credito.
    """
    _create_account(client, "accCorrente", 1000)  # `checking`: entra no Saldo
    _criar_conta(client, "accCarteira", "digital", 500)  # nao entra no Saldo

    criada = client.post(
        "/api/transactions",
        json={
            "id": "t-pix",
            "workspaceId": "w1",
            "type": "income",
            "description": "Pix recebido",
            "amount": 150,
            "date": "2026-07-10",
            "categoryId": "cat1",
            "accountId": "accCarteira",
            "status": "paid",
            "tags": [],
            "isFixed": False,
        },
    )
    assert criada.status_code == 201, criada.text
    assert client.get("/api/accounts/accCarteira").json()["balance"] == 650
    assert client.get("/api/accounts/accCorrente").json()["balance"] == 1000

    # O usuario reclassifica: era transferencia da carteira para a CONTA CORRENTE.
    editada = client.put(
        "/api/transactions/t-pix",
        json={"type": "transfer", "toAccountId": "accCorrente"},
    )
    assert editada.status_code == 200, editada.text

    # A carteira perde a receita (reversao) E envia o valor (e' a origem da transferencia);
    # a CONTA CORRENTE recebe o credito — o Saldo (§Saldo) sobe de 1000 para 1150.
    assert client.get("/api/accounts/accCarteira").json()["balance"] == 350
    assert client.get("/api/accounts/accCorrente").json()["balance"] == 1150
# 🧪 [FIM: TESTE - EDITAR PARA TRANSFERENCIA CREDITA A CONTA CORRENTE]


# 🧪 [INÍCIO: TESTE - EDITAR O DESTINO DA TRANSFERENCIA MOVE O SALDO]
def test_editar_o_destino_da_transferencia_move_o_saldo(client: TestClient) -> None:
    """Trocar o DESTINO de uma transferencia estorna a conta antiga e credita a nova.

    E' o ponto onde um erro classico mora: reverter o efeito usando o destino NOVO (em vez do
    ANTIGO) deixaria a conta antiga creditada para sempre. A ORIGEM segue debitada — so o destino
    mudou de lugar.

    §59: a transferencia PAGA parte de uma CONTA CORRENTE. Antes este teste saia de uma conta
    `digital` para a poupanca; a regra passou a exigir a ponta corrente na origem.
    """
    _create_account(client, "accCorrente", 1000)
    _criar_conta(client, "accPoupanca", "savings", 100)
    _criar_conta(client, "accCarteira", "digital", 500)

    criada = client.post(
        "/api/transactions",
        json={
            "id": "t-transf",
            "workspaceId": "w1",
            "type": "transfer",
            "description": "Guardar",
            "amount": 200,
            "date": "2026-07-10",
            "categoryId": "cat1",
            "accountId": "accCorrente",
            "toAccountId": "accPoupanca",
            "status": "paid",
            "tags": [],
            "isFixed": False,
        },
    )
    assert criada.status_code == 201, criada.text
    assert client.get("/api/accounts/accCorrente").json()["balance"] == 800
    assert client.get("/api/accounts/accPoupanca").json()["balance"] == 300

    # O destino passa a ser a CARTEIRA (conta digital).
    editada = client.put(
        "/api/transactions/t-transf", json={"toAccountId": "accCarteira"}
    )
    assert editada.status_code == 200, editada.text

    # A poupanca devolve os 200 (estorno do destino ANTIGO), a carteira recebe o credito e a ORIGEM
    # continua debitada — o efeito antigo da origem nao se desfaz.
    assert client.get("/api/accounts/accPoupanca").json()["balance"] == 100
    assert client.get("/api/accounts/accCarteira").json()["balance"] == 700
    assert client.get("/api/accounts/accCorrente").json()["balance"] == 800
# 🧪 [FIM: TESTE - EDITAR O DESTINO DA TRANSFERENCIA MOVE O SALDO]


# 🧪 [INÍCIO: TESTE - MOVER A CONTA DE ORIGEM MOVE O SALDO]
def test_mover_a_conta_de_origem_move_o_saldo(client: TestClient) -> None:
    """Trocar a CONTA DE ORIGEM tira o debito de uma conta e poe na outra (a origem SUBTRAI).

    E' o "movi este valor de uma conta para outra" da tela: a conta de origem ANTIGA deixa de ser
    debitada e a NOVA passa a ser — o destino nao se mexe (fica com o credito). A reversao usa o
    estado ANTERIOR, nunca o payload: reverter com o valor NOVO deixaria a conta antiga debitada
    para sempre.
    """
    _create_account(client, "acc1", 1000)
    _create_account(client, "acc2", 0)
    _create_account(client, "acc3", 1000)

    criada = client.post(
        "/api/transactions",
        json={
            "id": "t-transf-origem",
            "workspaceId": "w1",
            "type": "transfer",
            "description": "Guardar",
            "amount": 400,
            "date": "2026-07-11",
            "categoryId": "cat1",
            "accountId": "acc1",
            "toAccountId": "acc2",
            "status": "paid",
            "tags": [],
            "isFixed": False,
        },
    )
    assert criada.status_code == 201, criada.text
    assert client.get("/api/accounts/acc1").json()["balance"] == 600
    assert client.get("/api/accounts/acc2").json()["balance"] == 400

    # O usuario descobre que quem enviou foi a acc3 (nao a acc1).
    movida = client.put("/api/transactions/t-transf-origem", json={"accountId": "acc3"})
    assert movida.status_code == 200, movida.text
    assert movida.json()["accountId"] == "acc3"

    # A acc1 volta a 1000 (deixou de enviar), a acc3 passa a 600 (e' ela que envia agora) e o
    # DESTINO segue com o credito dos 400 — o valor mudou de conta de origem, nao sumiu.
    assert client.get("/api/accounts/acc1").json()["balance"] == 1000
    assert client.get("/api/accounts/acc3").json()["balance"] == 600
    assert client.get("/api/accounts/acc2").json()["balance"] == 400
# 🧪 [FIM: TESTE - MOVER A CONTA DE ORIGEM MOVE O SALDO]


# 🧪 [INÍCIO: TESTE - DESTINO DO BANCO NAO E AJUSTADO PELA TRANSFERENCIA]
def test_destino_do_banco_nao_e_ajustado_pela_transferencia(client: TestClient) -> None:
    """§48: conta cujo saldo vem do BANCO nao e' ajustada — nem como DESTINO de transferencia.

    E' a explicacao para o caso "editei para transferencia e o saldo da corrente nao mudou": se a
    conta corrente e' sincronizada pelo Open Finance (`balanceSource == "institution"`), quem manda
    no numero e' o banco — o app nao soma o lancamento nela (a proxima sincronizacao ja' traz o
    valor real). A conta de ORIGEM (do app) continua sendo debitada normalmente.
    """
    _create_account(client, "accApp", 1000)
    _create_account(client, "accBanco", 1000)
    marcada = client.put("/api/accounts/accBanco", json={"balanceSource": "institution"})
    assert marcada.status_code == 200, marcada.text

    criada = client.post(
        "/api/transactions",
        json={
            "id": "t-destino-banco",
            "workspaceId": "w1",
            "type": "transfer",
            "description": "Guardar",
            "amount": 200,
            "date": "2026-07-10",
            "categoryId": "cat1",
            "accountId": "accApp",
            "toAccountId": "accBanco",
            "status": "paid",
            "tags": [],
            "isFixed": False,
        },
    )
    assert criada.status_code == 201, criada.text

    # A ORIGEM (conta do app) e' debitada; o DESTINO do banco fica como o banco mandou.
    assert client.get("/api/accounts/accApp").json()["balance"] == 800
    assert client.get("/api/accounts/accBanco").json()["balance"] == 1000
# 🧪 [FIM: TESTE - DESTINO DO BANCO NAO E AJUSTADO PELA TRANSFERENCIA]


# 🧪 [INÍCIO: TESTE - TRANSACAO PENDENTE NAO AJUSTA SALDO]
def test_transacao_pendente_nao_ajusta_saldo(client: TestClient) -> None:
    _create_account(client, balance=1000)
    client.post(
        "/api/transactions",
        json={
            "type": "expense",
            "description": "Roupa",
            "amount": 200,
            "date": "2025-01-23",
            "accountId": "acc1",
            "status": "pending",
            "tags": [],
        },
    )
    assert client.get("/api/accounts/acc1").json()["balance"] == 1000
# 🧪 [FIM: TESTE - TRANSACAO PENDENTE NAO AJUSTA SALDO]


# 🧪 [INÍCIO: TESTE - FILTROS E BUSCA DE TRANSACOES]
def test_filtros_e_busca_de_transacoes(client: TestClient) -> None:
    _create_account(client)
    for index, (kind, description, amount) in enumerate(
        [("income", "Salário", 100), ("expense", "Mercado", 50), ("expense", "Farmácia", 30)]
    ):
        client.post(
            "/api/transactions",
            json={
                "type": kind,
                "description": description,
                "amount": amount,
                "date": f"2025-01-{index + 5:02d}",
                "accountId": "acc1",
                "status": "paid",
                "tags": [],
            },
        )

    assert len(client.get("/api/transactions?type=expense").json()) == 2
    assert len(client.get("/api/transactions?search=mercado").json()) == 1
    assert len(client.get("/api/transactions?from=2025-01-06").json()) == 2
    assert len(client.get("/api/transactions?to=2025-01-06").json()) == 2
# 🧪 [FIM: TESTE - FILTROS E BUSCA DE TRANSACOES]


# 🧪 [INÍCIO: TESTE - CONCILIACAO DE TRANSACAO]
def test_conciliacao_de_transacao(client: TestClient) -> None:
    _create_account(client)
    client.post(
        "/api/transactions",
        json={
            "id": "t1",
            "type": "expense",
            "description": "Importado",
            "amount": 10,
            "date": "2025-01-10",
            "accountId": "acc1",
            "status": "paid",
            "tags": [],
            "reconciled": False,
        },
    )
    response = client.patch("/api/transactions/t1/reconciliation", json={"reconciled": True})
    assert response.status_code == 200
    assert response.json()["reconciled"] is True

    assert client.post("/api/transactions/reconcile/pending").json()["reconciled"] == 0
# 🧪 [FIM: TESTE - CONCILIACAO DE TRANSACAO]
# 🧪 [INÍCIO: TESTE - PAGO SO EM CONTA CORRENTE]
"""
§59: PAGO so em CONTA CORRENTE.

"Pago" e o que mexe no Saldo (§Saldo/§F1), e o Saldo e a soma das contas CORRENTES. Um lancamento
pago numa conta que nao entra no Saldo (poupanca, carteira digital, dinheiro, investimento) — ou sem
conta nenhuma — gasta dinheiro invisivel: a despesa aparece no Resultado e o dinheiro parece ter
saido do nada. A regra e do SERVIDOR (422, `domain/balances.py`); o formulario espelha em
`src/lib/saldo.ts` so para avisar antes de enviar.
"""


# 🧪 [INÍCIO: TESTE - LANCAMENTO DE TESTE]
def _lancamento(**campos):
    """Payload minimo de um lancamento (o teste completa tipo/conta/situacao)."""
    base = {
        "workspaceId": "w1",
        "description": "Compra",
        "amount": 100,
        "date": "2026-07-01",
        "categoryId": "cat1",
        "tags": [],
        "isFixed": False,
    }
    base.update(campos)
    return base
# 🧪 [FIM: TESTE - LANCAMENTO DE TESTE]


# 🧪 [INÍCIO: TESTE - DESPESA PAGA FORA DA CORRENTE]
def test_despesa_paga_fora_da_conta_corrente_e_recusada(client: TestClient) -> None:
    _criar_conta(client, "accCorrente", "checking", 1000)
    _criar_conta(client, "accPoupanca", "savings", 1000)

    recusada = client.post(
        "/api/transactions",
        json=_lancamento(id="t1", type="expense", accountId="accPoupanca", status="paid"),
    )
    assert recusada.status_code == 422, recusada.text
    assert "CONTA CORRENTE" in recusada.json()["detail"]
    # Nada foi gravado e NENHUM saldo se moveu: a recusa vem antes do efeito.
    assert client.get("/api/transactions").json() == []
    saldos = {item["id"]: item["balance"] for item in client.get("/api/accounts").json()}
    assert saldos == {"accCorrente": 1000.0, "accPoupanca": 1000.0}

    # O MESMO lancamento na conta corrente passa — e debita.
    aceita = client.post(
        "/api/transactions",
        json=_lancamento(id="t1", type="expense", accountId="accCorrente", status="paid"),
    )
    assert aceita.status_code == 201, aceita.text
    assert client.get("/api/accounts/accCorrente").json()["balance"] == 900
# 🧪 [FIM: TESTE - DESPESA PAGA FORA DA CORRENTE]


# 🧪 [INÍCIO: TESTE - PENDENTE E SEM CONTA]
def test_despesa_pendente_fora_da_conta_corrente_e_aceita(client: TestClient) -> None:
    """Pendente ainda NAO pagou nada: pode estar em qualquer conta (nao mexe no Saldo)."""
    _criar_conta(client, "accPoupanca", "savings", 1000)
    pendente = client.post(
        "/api/transactions",
        json=_lancamento(id="t1", type="expense", accountId="accPoupanca", status="pending"),
    )
    assert pendente.status_code == 201, pendente.text
    assert client.get("/api/accounts/accPoupanca").json()["balance"] == 1000


def test_despesa_paga_sem_conta_e_recusada(client: TestClient) -> None:
    """Sem conta o dinheiro sai sem o Saldo sentir — e exatamente o que a regra proibe."""
    _criar_conta(client, "accCorrente", "checking", 1000)
    recusada = client.post(
        "/api/transactions",
        json=_lancamento(id="t1", type="expense", accountId="", status="paid"),
    )
    assert recusada.status_code == 422, recusada.text
    assert "CONTA CORRENTE" in recusada.json()["detail"]
# 🧪 [FIM: TESTE - PENDENTE E SEM CONTA]
# 🧪 [INÍCIO: TESTE - EDICAO NAO DEIXA O SALDO PELA METADE]
def test_editar_despesa_paga_para_conta_fora_da_corrente_e_recusado(client: TestClient) -> None:
    """A regra vale na EDICAO e a recusa NAO reverte o efeito antigo (o saldo nao fica pela metade)."""
    _criar_conta(client, "accCorrente", "checking", 1000)
    _criar_conta(client, "accPoupanca", "savings", 1000)
    criada = client.post(
        "/api/transactions",
        json=_lancamento(id="t1", type="expense", accountId="accCorrente", status="paid"),
    )
    assert criada.status_code == 201, criada.text

    recusada = client.put("/api/transactions/t1", json={"accountId": "accPoupanca"})
    assert recusada.status_code == 422, recusada.text
    assert "CONTA CORRENTE" in recusada.json()["detail"]
    saldos = {item["id"]: item["balance"] for item in client.get("/api/accounts").json()}
    assert saldos == {"accCorrente": 900.0, "accPoupanca": 1000.0}
    assert client.get("/api/transactions/t1").json()["accountId"] == "accCorrente"

    # Mover para a poupanca e voltar a PENDENTE libera o caminho (e devolve o valor a corrente).
    pendente = client.put(
        "/api/transactions/t1", json={"accountId": "accPoupanca", "status": "pending"}
    )
    assert pendente.status_code == 200, pendente.text
    assert client.get("/api/accounts/accCorrente").json()["balance"] == 1000
# 🧪 [FIM: TESTE - EDICAO NAO DEIXA O SALDO PELA METADE]


# 🧪 [INÍCIO: TESTE - TRANSFERENCIA CORRENTE]
def test_transferencia_paga_precisa_de_uma_ponta_corrente(client: TestClient) -> None:
    _criar_conta(client, "accCorrente", "checking", 1000)
    _criar_conta(client, "accInvestimento", "investment", 0)
    _criar_conta(client, "accCarteira", "cash", 0)

    # APORTE: a origem e corrente — vale (o Saldo cai e o patrimonio sobe, §22).
    aporte = client.post(
        "/api/transactions",
        json=_lancamento(
            id="t1",
            type="transfer",
            accountId="accCorrente",
            toAccountId="accInvestimento",
            status="paid",
        ),
    )
    assert aporte.status_code == 201, aporte.text
    assert client.get("/api/accounts/accCorrente").json()["balance"] == 900
    assert client.get("/api/accounts/accInvestimento").json()["balance"] == 100

    # RESGATE: agora a ponta corrente e o DESTINO — tambem vale.
    resgate = client.post(
        "/api/transactions",
        json=_lancamento(
            id="t2",
            type="transfer",
            accountId="accInvestimento",
            toAccountId="accCorrente",
            status="paid",
        ),
    )
    assert resgate.status_code == 201, resgate.text
    assert client.get("/api/accounts/accCorrente").json()["balance"] == 1000

    # NENHUMA ponta corrente: o dinheiro andaria sem o Saldo sentir.
    recusada = client.post(
        "/api/transactions",
        json=_lancamento(
            id="t3",
            type="transfer",
            accountId="accInvestimento",
            toAccountId="accCarteira",
            status="paid",
        ),
    )
    assert recusada.status_code == 422, recusada.text
    assert "CONTA CORRENTE" in recusada.json()["detail"]
# 🧪 [FIM: TESTE - TRANSFERENCIA CORRENTE]


# 🧪 [INÍCIO: TESTE - RECEITA PAGA FORA DA CORRENTE]
def test_receita_paga_fora_da_conta_corrente_e_recusada(client: TestClient) -> None:
    """A receita segue o MESMO criterio da despesa — nao ha mais excecao de rendimento.

    Os dois lados do resultado passam por conta corrente: e' o que faz o Saldo (as correntes) fechar
    com receitas - despesas, independente das movimentacoes.
    """
    _criar_conta(client, "accCorrente", "checking", 0)
    _criar_conta(client, "accInvestimento", "investment", 0)

    recusada = client.post(
        "/api/transactions",
        json=_lancamento(id="t1", type="income", accountId="accInvestimento", status="paid"),
    )
    assert recusada.status_code == 422, recusada.text
    assert "CONTA CORRENTE" in recusada.json()["detail"]
    # Nada foi gravado e nenhum saldo se moveu: a recusa vem antes do efeito.
    assert client.get("/api/transactions").json() == []
    assert client.get("/api/accounts/accInvestimento").json()["balance"] == 0

    # O MESMO lancamento na conta corrente passa — e soma.
    aceita = client.post(
        "/api/transactions",
        json=_lancamento(id="t1", type="income", accountId="accCorrente", status="paid"),
    )
    assert aceita.status_code == 201, aceita.text
    assert client.get("/api/accounts/accCorrente").json()["balance"] == 100
# 🧪 [FIM: TESTE - RECEITA PAGA FORA DA CORRENTE]


# 🧪 [INÍCIO: TESTE - COMPRA NO CARTAO FORA DA REGRA]
def test_compra_no_cartao_continua_fora_da_regra(client: TestClient) -> None:
    """Compra de cartao (§D2) e' fato do extrato: nao sai de conta nenhuma — segue aceita."""
    _criar_conta(client, "accInvestimento", "investment", 0)

    cartao = client.post(
        "/api/transactions",
        json=_lancamento(
            id="t2", type="expense", accountId="accInvestimento", cardId="card1", status="paid"
        ),
    )
    assert cartao.status_code == 201, cartao.text
    assert client.get("/api/accounts/accInvestimento").json()["balance"] == 0
# 🧪 [FIM: TESTE - COMPRA NO CARTAO FORA DA REGRA]


# 🧪 [INÍCIO: TESTE - SALDO EQUIVALE A RECEITAS MENOS DESPESAS]
def test_saldo_equivale_a_receitas_menos_despesas(client: TestClient) -> None:
    """A EQUIVALENCIA do produto: Saldo (contas correntes) = receitas - despesas (§59/§47/§Saldo).

    Vale INDEPENDENTE DAS MOVIMENTACOES: o credito sem contrapartida (transferencia com a MESMA conta
    nas duas pontas — dinheiro que entrou de fora, §47) conta como RECEITA, e o que entra/sai por
    receita/despesa esta numa conta corrente por §59. E' o numero que o usuario confere na tela.
    """
    _criar_conta(client, "accCorrente", "checking", 0)
    _criar_conta(client, "accInvestimento", "investment", 0)

    for payload in (
        _lancamento(id="r1", type="income", accountId="accCorrente", status="paid", amount=1000),
        _lancamento(id="d1", type="expense", accountId="accCorrente", status="paid", amount=250),
        # Credito sem contrapartida (§47): resgate do cofrinho — ENTRA na conta e e' receita.
        _lancamento(
            id="m1",
            type="transfer",
            accountId="accCorrente",
            toAccountId="accCorrente",
            status="paid",
            amount=400,
        ),
    ):
        criada = client.post("/api/transactions", json=payload)
        assert criada.status_code == 201, criada.text

    contas = client.get("/api/accounts").json()
    saldo = saldo_das_contas_correntes(contas)
    totais = fr.totais(client.get("/api/transactions").json())
    assert totais["receitas"] == 1400  # 1000 + 400 (credito sem contrapartida)
    assert totais["despesas"] == 250
    assert saldo == totais["receitas"] - totais["despesas"] == 1150
    # `transfer` com duas contas DIFERENTES continua neutra no resultado (o dinheiro mudou de lugar),
    # e por isso tambem nao entra na equivalencia acima.
    aporte = client.post(
        "/api/transactions",
        json=_lancamento(
            id="a1",
            type="transfer",
            accountId="accCorrente",
            toAccountId="accInvestimento",
            status="paid",
            amount=150,
        ),
    )
    assert aporte.status_code == 201, aporte.text
    totais_depois = fr.totais(client.get("/api/transactions").json())
    assert totais_depois == totais
# 🧪 [FIM: TESTE - SALDO EQUIVALE A RECEITAS MENOS DESPESAS]
# 🧪 [FIM: TESTE - PAGO SO EM CONTA CORRENTE]
# 🧪 [INÍCIO: TESTE - MESES DO EXTRATO]
def test_meses_lista_os_meses_com_lancamento(client: TestClient) -> None:
    """`GET /api/transactions/months`: meses (`YYYY-MM`) do workspace, do mais novo ao mais antigo (T3)."""
    _create_account(client)
    for data in ("2026-09-10", "2026-10-02", "2026-10-20"):
        criada = client.post(
            "/api/transactions",
            json={
                "type": "expense",
                "description": "x",
                "amount": 1,
                "date": data,
                "workspaceId": "w1",
                "accountId": "acc1",
                "status": "paid",
                "tags": [],
            },
        )
        assert criada.status_code == 201, criada.text

    meses = client.get("/api/transactions/months?workspaceId=w1").json()
    assert meses == ["2026-10", "2026-09"]

    # Um workspace sem lancamento responde lista vazia (nao inventa meses).
    assert client.get("/api/transactions/months?workspaceId=outro").json() == []
# 🧪 [FIM: TESTE - MESES DO EXTRATO]
# 🧪 [FIM: TESTE - API_TRANSACTIONS]

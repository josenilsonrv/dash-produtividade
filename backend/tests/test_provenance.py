# 🧪 [INÍCIO: TESTE - PROVENANCE]
"""§50: dado importado e FATO — so o titulo e a categorizacao se alteram.

Vale no Pessoal e na Empresa: o extrato e o extrato. A trava e o que permite reprocessar
lancamentos antigos (pareamento, deduplicacao, reaplicacao de regras) sem reescrever a
historia nem desfazer a escolha do usuario.
"""
from __future__ import annotations

from types import SimpleNamespace

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from backend.app.domain.provenance import (
    TAG_TRANSFERENCIA_INTERNA,
    fact_changes,
    is_imported,
    mark_user_edited,
)
from backend.app.models import Category, Transaction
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


# 🧪 [INÍCIO: TESTE - CREATE TRANSACTION]
def _create_transaction(
    client: TestClient,
    tx_id: str,
    *,
    source: str,
    amount: float = 100,
    account: str = "acc1",
    description: str = "Compra",
) -> dict:
    response = client.post(
        "/api/transactions",
        json={
            "id": tx_id,
            "workspaceId": "w1",
            "type": "expense",
            "description": description,
            "amount": amount,
            "date": "2026-07-01",
            "categoryId": "cat1",
            "accountId": account,
            "status": "paid",
            "tags": [],
            "isFixed": False,
            "source": source,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()
# 🧪 [FIM: TESTE - CREATE TRANSACTION]


# 🧪 [INÍCIO: TESTE - FATO IMPORTADO NAO PODE SER REESCRITO]
def test_fato_importado_nao_pode_ser_reescrito(client: TestClient) -> None:
    """VALOR, DATA, CARTAO e a CONTA DE ORIGEM ORIGINAL de um lancamento nao se alteram.

    O TIPO e a CONTA ATUAL nao estao nesta lista (§47/§50): sao do dono do dado — os testes deles
    sao `test_tipo_e_destino_sao_do_usuario_mesmo_sem_marca` e
    `test_conta_de_origem_importada_pode_ser_ajustada`. A SITUACAO tambem saiu: corrigir
    "pago/pendente" e decisao de quem organiza.
    """
    _create_account(client)
    _create_transaction(client, "tx1", source="ofx")

    for mudanca in (
        {"amount": 999},
        {"date": "2026-08-02"},
        {"originalAccountId": "acc2"},
    ):
        resposta = client.put("/api/transactions/tx1", json=mudanca)
        assert resposta.status_code == 409, f"{mudanca} deveria ser recusado: {resposta.text}"

    atual = next(item for item in client.get("/api/transactions").json() if item["id"] == "tx1")
    assert atual["amount"] == 100.0
    assert atual["date"] == "2026-07-01"
    assert atual["type"] == "expense"
    assert atual["status"] == "paid"
    # A recusa vem ANTES de mexer no saldo: nada ficou pela metade.
    saldos = {item["id"]: item["balance"] for item in client.get("/api/accounts").json()}
    assert saldos["acc1"] == 900.0
# 🧪 [FIM: TESTE - FATO IMPORTADO NAO PODE SER REESCRITO]


# 🧪 [INÍCIO: TESTE - CONTA DE ORIGEM IMPORTADA PODE SER AJUSTADA]
def test_conta_de_origem_importada_pode_ser_ajustada(client: TestClient) -> None:
    """§47: a CONTA DE ORIGEM de um importado e' organizacao do usuario — muda, move o saldo e
    marca o lancamento; o valor de ORIGEM continua guardado (e travado) em `originalAccountId`."""
    _create_account(client, "acc1", 1000)
    _create_account(client, "accInv", 0)
    criado = _create_transaction(client, "txOri", source="mercadopago")
    assert criado["accountId"] == "acc1"
    assert criado["originalAccountId"] == "acc1"

    resposta = client.put("/api/transactions/txOri", json={"accountId": "accInv"})

    assert resposta.status_code == 200, resposta.text
    salvo = resposta.json()
    assert salvo["accountId"] == "accInv"
    assert salvo["originalAccountId"] == "acc1"  # o fato de ORIGEM nao se reescreve
    assert salvo["userEdited"] is True
    # O efeito no saldo ACOMPANHA: a conta antiga devolve, a nova recebe.
    saldos = {item["id"]: item["balance"] for item in client.get("/api/accounts").json()}
    assert saldos["acc1"] == 1000.0
    assert saldos["accInv"] == -100.0
# 🧪 [FIM: TESTE - CONTA DE ORIGEM IMPORTADA PODE SER AJUSTADA]


# 🧪 [INÍCIO: TESTE - SITUACAO DO LANCAMENTO IMPORTADO PODE S]
def test_situacao_do_lancamento_importado_pode_ser_corrigida(client: TestClient) -> None:
    """A SITUACAO nao e fato (§50): corrigir o status e decisao do dono do dado.

    E o que permite dizer "esta compra ja foi paga" (ou o contrario) num lancamento que veio do
    extrato — o valor, a data e a conta continuam intocados. A correcao marca o
    lancamento como ASSUMIDO (`userEdited`), para nenhum reprocesso desfazer a escolha.
    """
    _create_account(client)
    _create_transaction(client, "txStatus", source="pdf")
    assert client.get("/api/accounts/acc1").json()["balance"] == 900.0  # pago: saiu da conta

    # Misturar um FATO no mesmo payload continua sendo recusado (e a recusa e tudo-ou-nada).
    recusado = client.put(
        "/api/transactions/txStatus",
        json={"status": "pending", "amount": 999},
    )
    assert recusado.status_code == 409

    corrigido = client.put("/api/transactions/txStatus", json={"status": "pending"})

    assert corrigido.status_code == 200, corrigido.text
    corpo = corrigido.json()
    assert corpo["status"] == "pending"
    assert corpo["amount"] == 100.0  # o fato segue intacto
    assert corpo["date"] == "2026-07-01"
    assert corpo["userEdited"] is True  # assumido: nem regra nem sincronizacao desfazem
    # O saldo acompanha a situacao: pendente nao saiu da conta.
    assert client.get("/api/accounts/acc1").json()["balance"] == 1000.0
# 🧪 [FIM: TESTE - SITUACAO DO LANCAMENTO IMPORTADO PODE S]


# 🧪 [INÍCIO: TESTE - TITULO E CATEGORIA SAO EDITAVEIS E MARC]
def test_titulo_e_categoria_sao_editaveis_e_marcam_o_lancamento(client: TestClient) -> None:
    """O que e do usuario — titulo e categoria — passa, e o lancamento fica marcado."""
    _create_account(client)
    _create_transaction(client, "tx2", source="openfinance")

    resposta = client.put(
        "/api/transactions/tx2",
        json={"description": "Padaria da esquina", "categoryId": "catPadaria"},
    )
    assert resposta.status_code == 200, resposta.text
    salvo = resposta.json()
    assert salvo["description"] == "Padaria da esquina"
    assert salvo["categoryId"] == "catPadaria"
    assert salvo["categorySource"] == "manual"  # §45: a escolha do usuario prevalece
    assert salvo["userEdited"] is True  # §50: reprocesso nao sobrescreve mais
# 🧪 [FIM: TESTE - TITULO E CATEGORIA SAO EDITAVEIS E MARC]


# 🧪 [INÍCIO: TESTE - LANCAMENTO MANUAL CONTINUA LIVRE]
def test_lancamento_manual_continua_livre(client: TestClient) -> None:
    """A trava vale para IMPORTADO: o que o usuario digitou ele corrige quando quiser."""
    _create_account(client)
    _create_transaction(client, "tx3", source="manual")

    resposta = client.put("/api/transactions/tx3", json={"amount": 250, "date": "2026-07-15"})
    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["amount"] == 250.0
    # O saldo acompanha a correcao (conta `app`): 1000 - 250.
    saldos = {item["id"]: item["balance"] for item in client.get("/api/accounts").json()}
    assert saldos["acc1"] == 750.0
# 🧪 [FIM: TESTE - LANCAMENTO MANUAL CONTINUA LIVRE]


# 🧪 [INÍCIO: TESTE - ORIGENS GERADAS PELO APP NAO SAO IMPORT]
def test_origens_geradas_pelo_app_nao_sao_importacao() -> None:
    """`recurrence`, `receivable` e `profit` sao do app; o resto veio de fora."""
    for source in ("manual", "recurrence", "receivable", "profit"):
        assert is_imported(SimpleNamespace(source=source, tags=[])) is False
    for source in ("ofx", "csv", "xlsx", "pdf", "mercadopago", "openfinance"):
        assert is_imported(SimpleNamespace(source=source, tags=[])) is True
    # Compatibilidade: registro anterior a coluna `source` vinha com a tag `importado`.
    assert is_imported(SimpleNamespace(source="", tags=["importado"])) is True
# 🧪 [FIM: TESTE - ORIGENS GERADAS PELO APP NAO SAO IMPORT]


# 🧪 [INÍCIO: TESTE - AUSENCIA DE VALOR NAO E MUDANCA DE FATO]
def test_ausencia_de_valor_nao_e_mudanca_de_fato() -> None:
    """`None` e `""` significam a mesma coisa: a tela nao pode virar falso positivo."""
    row = SimpleNamespace(amount=100, accountId="a1", toAccountId=None, cardId="")
    assert fact_changes(row, {"amount": 100, "accountId": "a1"}) == []
    assert fact_changes(row, {"toAccountId": "", "cardId": None}) == []
    assert fact_changes(row, {"amount": 101}) == ["amount"]
    # §47: a conta ATUAL e' organizacao (nao e' fato); o valor de ORIGEM e'.
    assert fact_changes(row, {"accountId": "a2"}) == []
    assert fact_changes(row, {"originalAccountId": "a2"}) == ["originalAccountId"]
# 🧪 [FIM: TESTE - AUSENCIA DE VALOR NAO E MUDANCA DE FATO]


# 🧪 [INÍCIO: TESTE - MARCAR AUTORIA SO QUANDO MEXEU NO QUE E]
def test_marcar_autoria_so_quando_mexeu_no_que_e_dele() -> None:
    """Mexer num fato nao marca autoria; mexer no titulo/categoria, sim."""
    row = SimpleNamespace(userEdited=False)
    assert mark_user_edited(row, {"amount": 10}) is False
    assert row.userEdited is False
    assert mark_user_edited(row, {"description": "Novo titulo"}) is True
    assert row.userEdited is True
    # §47: ajustar a CONTA DE ORIGEM tambem marca autoria (organizacao do usuario).
    outra = SimpleNamespace(userEdited=False)
    assert mark_user_edited(outra, {"accountId": "acc9"}) is True
    assert outra.userEdited is True
# 🧪 [FIM: TESTE - MARCAR AUTORIA SO QUANDO MEXEU NO QUE E]


# 🧪 [INÍCIO: TESTE - RENOMEAR PRESERVA O NOME ORIGINAL]
def test_renomear_preserva_o_nome_original(client: TestClient) -> None:
    """§53: o titulo pode ser reescrito; o NOME ORIGINAL fica guardado para o "Restaurar"."""
    _create_account(client)
    _create_transaction(client, "tx4", source="ofx", description="COMPRA CARTAO XYZ 123")

    resposta = client.put("/api/transactions/tx4", json={"description": "Padaria da esquina"})
    assert resposta.status_code == 200, resposta.text
    salvo = resposta.json()
    assert salvo["description"] == "Padaria da esquina"
    # O texto que veio do provedor continua intacto — e por ele que a tela mostra de onde veio.
    assert salvo["originalDescription"] == "COMPRA CARTAO XYZ 123"
# 🧪 [FIM: TESTE - RENOMEAR PRESERVA O NOME ORIGINAL]


# 🧪 [INÍCIO: TESTE - NOME ORIGINAL DO LANCAMENTO DIGITADO E ]
def test_nome_original_do_lancamento_digitado_e_o_titulo(client: TestClient) -> None:
    """No lancamento manual o "original" e o titulo digitado (nao existe provedor)."""
    _create_account(client)
    criado = _create_transaction(client, "tx5", source="manual", description="Aluguel")

    assert criado["originalDescription"] == "Aluguel"
# 🧪 [FIM: TESTE - NOME ORIGINAL DO LANCAMENTO DIGITADO E ]


# 🧪 [INÍCIO: TESTE - TENTAR REESCREVER O NOME ORIGINAL E REC]
def test_tentar_reescrever_o_nome_original_e_recusado(client: TestClient) -> None:
    """O nome original e fato: um PUT que tente troca-lo recebe 409 (§50 + §53)."""
    _create_account(client)
    _create_transaction(client, "tx6", source="openfinance", description="PIX RECEBIDO JOAO")

    resposta = client.put("/api/transactions/tx6", json={"originalDescription": "outra coisa"})
    assert resposta.status_code == 409, resposta.text
    assert "originalDescription" in resposta.text
# 🧪 [FIM: TESTE - TENTAR REESCREVER O NOME ORIGINAL E REC]


# 🧪 [INÍCIO: TESTE - CATEGORIA TRANSFERENCIAS]
def _categoria_transferencias(db_session: Session, categoria_id: str = "catTr") -> None:
    """Categoria "Transferencias" com a CHAVE estavel (§48) — a marca dos importados antigos."""
    db_session.add(
        Category(
            id=categoria_id,
            userId=None,
            name="Transferências",
            categoryKey="transferencias",
            icon="switch",
            color="#64748b",
            type="both",
            subcategories=[],
        )
    )
    db_session.commit()
# 🧪 [FIM: TESTE - CATEGORIA TRANSFERENCIAS]


# 🧪 [INÍCIO: TESTE - MARCAR TRANSFERENCIA INTERNA]
def _marcar_transferencia_interna(client: TestClient, tx_id: str) -> dict:
    """Grava a MARCA da coleta (§47) — no fluxo real ela nasce em `mapear_pagamento`."""
    resposta = client.put(
        f"/api/transactions/{tx_id}",
        json={"tags": ["importado", TAG_TRANSFERENCIA_INTERNA]},
    )
    assert resposta.status_code == 200, resposta.text
    return resposta.json()
# 🧪 [FIM: TESTE - MARCAR TRANSFERENCIA INTERNA]


# 🧪 [INÍCIO: TESTE - TRANSFERENCIA ENTRE CONTAS PROPRIAS AJU]
def test_transferencia_entre_contas_proprias_ajusta_o_tipo(client: TestClient) -> None:
    """§47: na transferencia entre contas proprias o TIPO e ajustavel; o resto continua fato.

    A MARCA da coleta continua existindo — agora para o PAREAMENTO (§52) reconhecer as duas
    pontas, nao para liberar o tipo (que ja e do usuario em qualquer importado).
    """
    _create_account(client)
    _create_transaction(client, "tx7", source="mercadopago")
    _marcar_transferencia_interna(client, "tx7")

    resposta = client.put("/api/transactions/tx7", json={"type": "income"})

    assert resposta.status_code == 200, resposta.text
    salvo = resposta.json()
    assert salvo["type"] == "income"
    # §50: mexer no tipo marca o lancamento como ASSUMIDO (o pareamento nao desfaz depois).
    assert salvo["userEdited"] is True
    # O saldo foi RECALCULADO pelo fluxo unico: despesa de 100 (900) revertida e a receita
    # aplicada (1100) — 1000 da conta inicial + 100 de receita.
    saldos = {item["id"]: item["balance"] for item in client.get("/api/accounts").json()}
    assert saldos["acc1"] == 1100.0
# 🧪 [FIM: TESTE - TRANSFERENCIA ENTRE CONTAS PROPRIAS AJU]


# 🧪 [INÍCIO: TESTE - TRANSFERENCIA ANTIGA PELA CATEGORIA AJU]
def test_transferencia_antiga_pela_categoria_ajusta_o_tipo(
    client: TestClient, db_session: Session
) -> None:
    """A marca tambem e a CATEGORIA "Transferencias" (§48): cobre os importados antes da tag."""
    _categoria_transferencias(db_session)
    _create_account(client)
    _create_transaction(client, "tx8", source="mercadopago")
    client.put("/api/transactions/tx8", json={"categoryId": "catTr"})

    resposta = client.put("/api/transactions/tx8", json={"type": "income"})

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["type"] == "income"
# 🧪 [FIM: TESTE - TRANSFERENCIA ANTIGA PELA CATEGORIA AJU]


# 🧪 [INÍCIO: TESTE - TIPO E DESTINO SAO DO USUARIO]
def test_tipo_e_destino_sao_do_usuario_mesmo_sem_marca(client: TestClient) -> None:
    """§50: o TIPO e o DESTINO sao do dono do dado — em QUALQUER importado, sem precisar de marca.

    Antes isso valia so para a transferencia entre contas proprias (§47), identificada por uma
    tag/categoria. A direcao de uma ponta unica e leitura nossa, nao fato do extrato: quem sabe o
    que o lancamento e de verdade e o usuario.
    """
    _create_account(client)
    _create_transaction(client, "tx9", source="mercadopago")

    resposta = client.put("/api/transactions/tx9", json={"type": "income", "toAccountId": "acc2"})

    assert resposta.status_code == 200, resposta.text
    salvo = resposta.json()
    assert salvo["type"] == "income"
    assert salvo["toAccountId"] == "acc2"
    # Assumir o tipo marca o lancamento (§50): o pareamento nao desfaz a escolha depois.
    assert salvo["userEdited"] is True
    # O saldo foi RECALCULADO pelo fluxo unico: 1000 da conta + 100 de receita.
    assert client.get("/api/accounts/acc1").json()["balance"] == 1100.0
# 🧪 [FIM: TESTE - TIPO E DESTINO SAO DO USUARIO]


# 🧪 [INÍCIO: TESTE - VINCULO COM A IMPORTACAO NAO SE REESCR]
def test_vinculo_com_a_importacao_nao_se_reescreve(
    client: TestClient, db_session: Session
) -> None:
    """O que liga o lancamento ao importado — LOTE, id do provedor e nome original — fica.

    E por esse vinculo que o painel Origem mostra de onde o lancamento veio e que o historico de
    importacao continua rastreavel, mesmo depois de o usuario organizar o resto.
    """
    _create_account(client)
    _create_transaction(client, "tx11", source="openfinance", description="PIX ENVIADO MARIA")
    # O lote nasce no fluxo de IMPORTACAO (nao pelo CRUD generico) — grava como o ingest faz.
    row = db_session.get(Transaction, "tx11")
    assert row is not None
    row.importJobId = "job1"
    db_session.commit()

    for mudanca in (
        {"importJobId": "job2"},
        {"originalDescription": "outra coisa"},
        {"amount": 999},
    ):
        resposta = client.put("/api/transactions/tx11", json=mudanca)
        assert resposta.status_code == 409, f"{mudanca} deveria ser recusado: {resposta.text}"

    atual = next(item for item in client.get("/api/transactions").json() if item["id"] == "tx11")
    assert atual["importJobId"] == "job1"
    assert atual["originalDescription"] == "PIX ENVIADO MARIA"
# 🧪 [FIM: TESTE - VINCULO COM A IMPORTACAO NAO SE REESCR]


# 🧪 [INÍCIO: TESTE - TRANSFERENCIA INTERNA AINDA RECUSA VALO]
def test_transferencia_interna_ainda_recusa_valor_e_data(client: TestClient) -> None:
    """O tipo e a conta de origem sao do usuario; VALOR e DATA continuam fatos — nada abre o
    extrato inteiro."""
    _create_account(client)
    _create_transaction(client, "tx10", source="mercadopago")
    _marcar_transferencia_interna(client, "tx10")

    for mudanca in ({"amount": 999}, {"date": "2026-08-02"}):
        resposta = client.put("/api/transactions/tx10", json=mudanca)
        assert resposta.status_code == 409, f"{mudanca} deveria ser recusado: {resposta.text}"

    atual = next(item for item in client.get("/api/transactions").json() if item["id"] == "tx10")
    assert atual["amount"] == 100.0
    assert atual["date"] == "2026-07-01"
# 🧪 [FIM: TESTE - TRANSFERENCIA INTERNA AINDA RECUSA VALO]
# 🧪 [FIM: TESTE - PROVENANCE]

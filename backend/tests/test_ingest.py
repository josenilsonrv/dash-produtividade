# 🧪 [INÍCIO: TESTE - INGEST]
"""Fase 2 — o MOLDE (`normalizar`) e o FLUXO (`ingerir_lote`): um caminho para toda origem.

Prova que o mesmo fato entra pela mesma forma (data, valor positivo, sinal->tipo, status,
originalDescription), que o lote por arquivo agora pareia as duas pontas (§52/P5) e que o
`ImportJob` sai com `levels` e `ignored` (§2.5), venha de onde vier.
"""
from __future__ import annotations

from fastapi.testclient import TestClient

from backend.app.domain.ingest import normalizar
from backend.tests.conftest import semear_saldo


# 🧪 [INÍCIO: TESTE - ACCOUNT]
def _account(client: TestClient, account_id: str, balance: float = 1000.0) -> None:
    """Cria a conta SEM saldo (o CRUD ignora `balance`) e semeia o valor no SERVIDOR (§F1)."""
    resposta = client.post(
        "/api/accounts",
        json={"id": account_id, "workspaceId": "w1", "name": account_id},
    )
    assert resposta.status_code == 201, resposta.text
    semear_saldo(account_id, balance)
# 🧪 [FIM: TESTE - ACCOUNT]


# 🧪 [INÍCIO: TESTE - IMPORT]
def _import(client: TestClient, items: list[dict], file_name: str = "extrato.ofx", formato: str = "OFX") -> dict:
    resposta = client.post(
        "/api/imports",
        json={"workspaceId": "w1", "items": items, "meta": {"file": file_name, "format": formato}},
    )
    assert resposta.status_code == 201, resposta.text
    return resposta.json()


# ============ MOLDE (puro) ============
# 🧪 [FIM: TESTE - IMPORT]


# 🧪 [INÍCIO: TESTE - NORMALIZAR DATA VALOR TIPO E TEXTO]
def test_normalizar_data_valor_tipo_e_texto() -> None:
    """O molde devolve SEMPRE a mesma forma, qualquer que seja o formato da fonte."""
    # Pluggy manda ISO com hora; o sinal vira `type`; a descricao e preservada no original.
    candidato = normalizar(
        {"date": "2026-09-10T00:00:00.000Z", "amount": -320.5, "description": "  Compra   no mercado  "},
        source="openfinance",
        account_id="acc1",
    )
    assert candidato["date"] == "2026-09-10"
    assert candidato["amount"] == 320.5  # SEMPRE positivo
    assert candidato["type"] == "expense"  # o sinal virou tipo
    assert candidato["description"] == "Compra no mercado"
    assert candidato["originalDescription"] == "Compra no mercado"
    assert candidato["status"] == "paid"
    assert candidato["accountId"] == "acc1"
    assert candidato["source"] == "openfinance"
    assert candidato["counterparties"][0]["kind"] == "unknown"
# 🧪 [FIM: TESTE - NORMALIZAR DATA VALOR TIPO E TEXTO]


# 🧪 [INÍCIO: TESTE - NORMALIZAR STATUS PENDENTE E TIPO EXPLI]
def test_normalizar_status_pendente_e_tipo_explicito() -> None:
    """`POSTED`/`PENDING` viram nosso status; tipo explicito vence o sinal do valor."""
    pendente = normalizar({"date": "2026-09-10", "amount": 50, "status": "PENDING"}, source="ofx")
    assert pendente["status"] == "pending"
    assert pendente["type"] == "income"

    saida = normalizar({"date": "2026-09-10", "amount": 50, "type": "expense"}, source="ofx")
    assert saida["amount"] == 50
    assert saida["type"] == "expense"


# ============ FLUXO (lote por arquivo) ============
# 🧪 [FIM: TESTE - NORMALIZAR STATUS PENDENTE E TIPO EXPLI]


# 🧪 [INÍCIO: TESTE - IMPORT POR ARQUIVO PAREIA AS DUAS PONTA]
def test_import_por_arquivo_pareia_as_duas_pontas(client: TestClient) -> None:
    """P5/§52: duas pernas importadas por arquivo viram UMA transferencia (nao inflam totais)."""
    _account(client, "acc1")
    _account(client, "acc2")
    job = _import(
        client,
        [
            {"type": "expense", "description": "Pix enviado", "amount": 100, "date": "2026-09-10", "accountId": "acc1", "status": "paid", "tags": []},
            {"type": "income", "description": "Pix recebido", "amount": 100, "date": "2026-09-10", "accountId": "acc2", "status": "paid", "tags": []},
        ],
    )

    lancamentos = client.get("/api/transactions?workspaceId=w1").json()
    assert len(lancamentos) == 1
    transferencia = lancamentos[0]
    assert transferencia["type"] == "transfer"
    assert transferencia["accountId"] == "acc1"
    assert transferencia["toAccountId"] == "acc2"
    assert transferencia["transferGroupId"]
    assert job["imported"] == 2
# 🧪 [FIM: TESTE - IMPORT POR ARQUIVO PAREIA AS DUAS PONTA]


# 🧪 [INÍCIO: TESTE - IMPORT JOB TEM LEVELS E IGNORED]
def test_import_job_tem_levels_e_ignored(client: TestClient) -> None:
    """§2.5: o recibo sai com `levels` preenchido e `ignored` (nunca somado em `duplicates`)."""
    _account(client, "acc1")
    item = {"type": "expense", "description": "Mercado", "amount": 200, "date": "2026-09-10", "accountId": "acc1", "status": "paid", "tags": []}
    primeiro = _import(client, [item])
    assert primeiro["levels"] == {"externalId": 0, "fitid": 0, "hash": 0, "similar": 0}
    assert primeiro["ignored"] == 0

    # Reimportar o MESMO arquivo: cai como duplicata por hash e o nivel aparece no resumo.
    segundo = _import(client, [item], "copia.ofx")
    assert segundo["duplicates"] == 1
    assert segundo["ignored"] == 0
    assert segundo["levels"]["hash"] == 1


# ============ destino CARTAO (§P1/§I1) ============
# 🧪 [FIM: TESTE - IMPORT JOB TEM LEVELS E IGNORED]


# 🧪 [INÍCIO: TESTE - CARD]
def _card(client: TestClient, card_id: str = "card1") -> None:
    resposta = client.post(
        "/api/cards",
        json={
            "id": card_id,
            "workspaceId": "w1",
            "name": "Nubank",
            "bank": "Nubank",
            "brand": "Mastercard",
            "limit": 15000,
            "closingDay": 22,
            "dueDay": 5,
            "last4": "1234",
            "accountId": "acc1",
        },
    )
    assert resposta.status_code == 201, resposta.text
# 🧪 [FIM: TESTE - CARD]


# 🧪 [INÍCIO: TESTE - IMPORT CARD]
def _import_card(
    client: TestClient, items: list[dict], card_id: str = "card1", file_name: str = "fatura.pdf"
) -> dict:
    resposta = client.post(
        "/api/imports",
        json={
            "workspaceId": "w1",
            "cardId": card_id,
            "items": items,
            "meta": {"file": file_name, "format": "PDF"},
        },
    )
    assert resposta.status_code == 201, resposta.text
    return resposta.json()
# 🧪 [FIM: TESTE - IMPORT CARD]


# 🧪 [INÍCIO: TESTE - IMPORT COM CARD ID CRIA COMPRAS NO CART]
def test_import_com_card_id_cria_compras_no_cartao_sem_mexer_no_saldo(
    client: TestClient,
) -> None:
    """§P1: `cardId` no lote cria a compra no cartao (`accountId=""`) e NAO debita a conta (§D2)."""
    _account(client, "acc1", balance=1000.0)
    _card(client, "card1")

    itens = [
        {"type": "expense", "description": "Mercado", "amount": 200, "date": "2026-09-10", "accountId": "", "status": "paid", "tags": []},
        {"type": "expense", "description": "TV Samsung", "amount": 250, "date": "2026-09-11", "accountId": "", "status": "paid", "tags": []},
    ]
    job = _import_card(client, itens, file_name="fatura.pdf")
    assert job["imported"] == 2
    assert job["levels"] == {"externalId": 0, "fitid": 0, "hash": 0, "similar": 0}
    assert job["ignored"] == 0

    compras = client.get("/api/transactions?workspaceId=w1&cardId=card1").json()
    assert len(compras) == 2
    assert {compra["accountId"] for compra in compras} == {""}
    assert {compra["cardId"] for compra in compras} == {"card1"}
    # A conta so e debitada no pagamento da fatura: importar a compra nao mexe no saldo.
    assert client.get("/api/accounts/acc1").json()["balance"] == 1000.0

    # Reimportar o MESMO lote: o portador e o CARTAO, entao tudo cai como duplicata (§P2).
    repetido = _import_card(client, itens, file_name="fatura-copia.pdf")
    assert repetido["imported"] == 0
    assert repetido["duplicates"] == 2
    assert repetido["levels"]["hash"] == 2
    assert len(client.get("/api/transactions?workspaceId=w1&cardId=card1").json()) == 2
    # Segue sem mexer no saldo da conta.
    assert client.get("/api/accounts/acc1").json()["balance"] == 1000.0
# 🧪 [FIM: TESTE - IMPORT COM CARD ID CRIA COMPRAS NO CART]



# 🧪 [INÍCIO: TESTE - IMPORT SEM CONTA E SEM CARTAO E 422]
def test_import_sem_conta_e_sem_cartao_e_422(client: TestClient) -> None:
    """Sem destino (nem `accountId` no item nem `cardId` no lote) nao ha onde gravar."""
    resposta = client.post(
        "/api/imports",
        json={
            "workspaceId": "w1",
            "items": [{"type": "expense", "description": "X", "amount": 1, "date": "2026-09-10", "accountId": "", "status": "paid", "tags": []}],
            "meta": {"file": "x.pdf", "format": "PDF"},
        },
    )
    assert resposta.status_code == 422, resposta.text



# ============ rastro da categoria (§P12 / D6) ============
# 🧪 [FIM: TESTE - IMPORT SEM CONTA E SEM CARTAO E 422]


# 🧪 [INÍCIO: TESTE - CATEGORIA DE TESTE]
def _categoria_de_teste(
    client: TestClient, categoria_id: str, nome: str, chave: str, tipo: str = "expense"
) -> None:
    resposta = client.post(
        "/api/categories",
        json={
            "id": categoria_id,
            "name": nome,
            "type": tipo,
            "categoryKey": chave,
            "icon": "wallet",
            "color": "#000000",
            "subcategories": [],
        },
    )
    assert resposta.status_code == 201, resposta.text
# 🧪 [FIM: TESTE - CATEGORIA DE TESTE]


# 🧪 [INÍCIO: TESTE - RASTRO KEYWORD E FALLBACK]
def test_rastro_keyword_e_fallback(client: TestClient) -> None:
    """Ordem D6/§64: casou palavra-chave -> `keyword`; nada casou -> SEM CATEGORIA (nao ha mais `fallback`)."""
    _categoria_de_teste(client, "c_ali", "Alimentação", "alimentacao")
    _categoria_de_teste(client, "c_trans", "Transporte", "transporte")
    _account(client, "acc1")

    job = _import(
        client,
        [
            {"type": "expense", "description": "Supermercado Extra", "amount": 100, "date": "2026-09-10", "accountId": "acc1", "status": "paid", "tags": []},
            {"type": "expense", "description": "Zzzz nada casa 123", "amount": 55, "date": "2026-09-11", "accountId": "acc1", "status": "paid", "tags": []},
        ],
    )

    lancamentos = {
        item["description"]: item
        for item in client.get("/api/transactions?workspaceId=w1").json()
    }
    assert lancamentos["Supermercado Extra"]["categoryId"] == "c_ali"
    assert lancamentos["Supermercado Extra"]["categorySource"] == "keyword"
    # §64: nada casou -> SEM CATEGORIA (o "primeira do tipo" deixou de existir); e' o que o filtro
    # "Nao categorizadas" mostra para o usuario ensinar uma REGRA PERMANENTE.
    assert lancamentos["Zzzz nada casa 123"]["categorySource"] == ""
    assert lancamentos["Zzzz nada casa 123"]["categoryId"] == ""
    assert job["imported"] == 2
# 🧪 [FIM: TESTE - RASTRO KEYWORD E FALLBACK]


# 🧪 [INÍCIO: TESTE - APRENDIZADO REAPROVEITA A CATEGORIA COR]
def test_aprendizado_reaproveita_a_categoria_corrigida(client: TestClient) -> None:
    """`learned`: a proxima MESMA descricao herda a categoria que o usuario escolheu antes."""
    _categoria_de_teste(client, "c_ali", "Alimentação", "alimentacao")
    _categoria_de_teste(client, "c_trans", "Transporte", "transporte")
    _account(client, "acc1")

    _import(
        client,
        [{"type": "expense", "description": "Padaria da esquina", "amount": 25, "date": "2026-09-10", "accountId": "acc1", "status": "paid", "tags": []}],
    )
    primeiro = client.get("/api/transactions?workspaceId=w1").json()[0]
    assert primeiro["categoryId"] == "c_ali"

    # O usuario corrige a categoria a mao; a proxima descricao igual deve aprender.
    resposta = client.put(
        f"/api/transactions/{primeiro['id']}",
        json={"categoryId": "c_trans", "categorySource": "manual"},
    )
    assert resposta.status_code == 200, resposta.text

    _import(
        client,
        [{"type": "expense", "description": "Padaria da esquina", "amount": 30, "date": "2026-09-20", "accountId": "acc1", "status": "paid", "tags": []}],
        "dias.ofx",
    )
    novo = next(
        item
        for item in client.get("/api/transactions?workspaceId=w1").json()
        if item["amount"] == 30
    )
    assert novo["categoryId"] == "c_trans"
    assert novo["categorySource"] == "learned"
# 🧪 [FIM: TESTE - APRENDIZADO REAPROVEITA A CATEGORIA COR]


# 🧪 [INÍCIO: TESTE - TIPO EDITADO NAO APAGA O APRENDIZADO]
def test_tipo_editado_pelo_usuario_nao_apaga_o_aprendizado(client: TestClient) -> None:
    """§50: organizar o TIPO de um importado nao apaga a memoria daquele estabelecimento.

    A memoria do `learned` e a DESCRICAO (o estabelecimento/nome) — nao o tipo. Antes, chaveada
    por descricao+tipo, ajustar o tipo de um lancamento antigo fazia o proximo extrato com o MESMO
    nome perder a categoria aprendida. A preferencia por tipo continua nas REGRAS (§45), que vencem
    o `learned`.
    """
    _categoria_de_teste(client, "c_ali", "Alimentação", "alimentacao")
    _categoria_de_teste(client, "c_trans", "Transporte", "transporte")
    _account(client, "acc1")

    _import(
        client,
        [{"type": "expense", "description": "Padaria da esquina", "amount": 25, "date": "2026-09-10", "accountId": "acc1", "status": "paid", "tags": []}],
    )
    primeiro = client.get("/api/transactions?workspaceId=w1").json()[0]
    client.put(
        f"/api/transactions/{primeiro['id']}",
        json={"categoryId": "c_trans", "categorySource": "manual"},
    )

    # O usuario ORGANIZA o tipo (agora liberado em importado) — e o lancamento fica assumido.
    ajustado = client.put(f"/api/transactions/{primeiro['id']}", json={"type": "income"})
    assert ajustado.status_code == 200, ajustado.text
    assert ajustado.json()["userEdited"] is True

    _import(
        client,
        [{"type": "expense", "description": "Padaria da esquina", "amount": 30, "date": "2026-09-20", "accountId": "acc1", "status": "paid", "tags": []}],
        "dias2.ofx",
    )
    novo = next(
        item
        for item in client.get("/api/transactions?workspaceId=w1").json()
        if item["amount"] == 30
    )
    assert novo["categoryId"] == "c_trans"
    assert novo["categorySource"] == "learned"
# 🧪 [FIM: TESTE - TIPO EDITADO NAO APAGA O APRENDIZADO]

# 🧪 [FIM: TESTE - INGEST]

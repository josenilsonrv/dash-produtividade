# 🧪 [INÍCIO: TESTE - OPENFINANCE]
"""Testes do Open Finance (Pluggy): mapeamento puro + endpoints com a Pluggy simulada.

O mapeamento e testado sem rede (ele ficou isolado de proposito). Os endpoints rodam contra
uma Pluggy **falsa**, que tem a mesma superficie usada pelo router — assim da para testar o
fluxo inteiro (conectar, sincronizar, revogar, webhook) sem gastar chamada real.
"""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from backend.app.config import settings
from backend.app.domain import openfinance
from backend.app.models import Transaction
from backend.app.routers import openfinance as openfinance_router
from backend.app.services.pluggy import PluggyClient, PluggyError


# 🧪 [INÍCIO: TESTE - CLIENTE CAPTURANDO]
def _cliente_capturando(
    monkeypatch: pytest.MonkeyPatch,
) -> tuple[dict[str, object], PluggyClient]:
    """Cliente da Pluggy sem rede: `_pedir` guarda o corpo enviado e devolve um token."""
    capturado: dict[str, object] = {}
    cliente = PluggyClient("client-id", "client-secret", "https://api.pluggy.ai")
    monkeypatch.setattr(cliente, "api_key", lambda: "chave-de-teste")

    def falso_pedir(
        metodo: str,
        caminho: str,
        *,
        token: str,
        json: dict[str, object] | None = None,
        params: dict[str, object] | None = None,
    ) -> dict[str, object]:
        capturado["caminho"] = caminho
        capturado["corpo"] = json
        return {"accessToken": "token-falso"}

    monkeypatch.setattr(cliente, "_pedir", falso_pedir)
    return capturado, cliente
# 🧪 [FIM: TESTE - CLIENTE CAPTURANDO]


# 🧪 [INÍCIO: TESTE - OPCOES ENVIADAS]
def _opcoes_enviadas(capturado: dict[str, object]) -> dict[str, object]:
    corpo = capturado["corpo"]
    assert isinstance(corpo, dict)
    opcoes = corpo["options"]
    assert isinstance(opcoes, dict)
    return opcoes
# 🧪 [FIM: TESTE - OPCOES ENVIADAS]


# 🧪 [INÍCIO: TESTE - CONNECT TOKEN ENVIA OAUTH REDIRECT URI]
def test_connect_token_envia_oauth_redirect_uri(monkeypatch: pytest.MonkeyPatch) -> None:
    """Sem `oauthRedirectUri` a janela do banco nao fecha/redireciona e o widget da erro.

    A propria documentacao da Pluggy exige o campo nos conectores OAuth.
    """
    capturado, cliente = _cliente_capturando(monkeypatch)

    token = cliente.create_connect_token(
        "user-1", oauth_redirect_uri="https://meu-site.pages.dev"
    )

    assert token == "token-falso"
    opcoes = _opcoes_enviadas(capturado)
    assert opcoes["oauthRedirectUri"] == "https://meu-site.pages.dev"
    assert opcoes["clientUserId"] == "user-1"
# 🧪 [FIM: TESTE - CONNECT TOKEN ENVIA OAUTH REDIRECT URI]


# 🧪 [INÍCIO: TESTE - CONNECT TOKEN SEM OAUTH REDIRECT URI NA]
def test_connect_token_sem_oauth_redirect_uri_nao_manda_o_campo(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Em desenvolvimento (localhost) nao ha URI valida: o campo fica de fora em vez de invalido."""
    capturado, cliente = _cliente_capturando(monkeypatch)

    cliente.create_connect_token("user-1")

    assert "oauthRedirectUri" not in _opcoes_enviadas(capturado)
# 🧪 [FIM: TESTE - CONNECT TOKEN SEM OAUTH REDIRECT URI NA]


# 🧪 [INÍCIO: TESTE - TRANSACOES USAM V2 COM PAGINACAO POR CU]
def test_transacoes_usam_v2_com_paginacao_por_cursor(monkeypatch: pytest.MonkeyPatch) -> None:
    """O endpoint antigo (`/transactions`) foi descontinuado pela Pluggy (410).

    O `v2` nao aceita `pageSize`/`limit`: a proxima pagina vem em `next`, que e o cursor.
    """
    cliente = PluggyClient("client-id", "client-secret", "https://api.pluggy.ai")
    monkeypatch.setattr(cliente, "api_key", lambda: "chave-de-teste")
    chamadas: list[dict[str, object]] = []
    paginas = [
        {"results": [{"id": "t1"}, {"id": "t2"}], "next": "cursor-2"},
        {"results": [{"id": "t3"}], "next": None},
    ]

    def falso_pedir(
        metodo: str,
        caminho: str,
        *,
        token: str,
        json: dict[str, object] | None = None,
        params: dict[str, object] | None = None,
    ) -> dict[str, object]:
        chamadas.append({"metodo": metodo, "caminho": caminho, "params": params or {}})
        return paginas[len(chamadas) - 1]

    monkeypatch.setattr(cliente, "_pedir", falso_pedir)

    transacoes = cliente.list_transactions("conta-1")

    assert [t["id"] for t in transacoes] == ["t1", "t2", "t3"]
    assert chamadas[0]["caminho"] == "/v2/transactions"
    assert chamadas[0]["params"] == {"accountId": "conta-1"}
    # A segunda pagina leva o cursor devolvido em `next`.
    assert chamadas[1]["params"] == {"accountId": "conta-1", "cursor": "cursor-2"}
    assert len(chamadas) == 2  # parou porque `next` veio vazio


# ============ mapeamento (puro) ============
# 🧪 [FIM: TESTE - TRANSACOES USAM V2 COM PAGINACAO POR CU]


# 🧪 [INÍCIO: TESTE - VALOR COM SINAL VIRA TIPO E VALOR POSIT]
def test_valor_com_sinal_vira_tipo_e_valor_positivo() -> None:
    """A Pluggy manda debito negativo; o nosso contrato usa `type` + valor positivo."""
    assert openfinance.valor_e_tipo(-100.5) == (100.5, "expense")
    assert openfinance.valor_e_tipo(8500) == (8500.0, "income")
    assert openfinance.valor_e_tipo(None) == (0.0, "income")
# 🧪 [FIM: TESTE - VALOR COM SINAL VIRA TIPO E VALOR POSIT]


# 🧪 [INÍCIO: TESTE - DATA ISO VIRA DATA SIMPLES]
def test_data_iso_vira_data_simples() -> None:
    assert openfinance.data_iso_para_date("2026-07-23T00:00:00.000Z") == "2026-07-23"
    assert openfinance.data_iso_para_date(None) == ""
# 🧪 [FIM: TESTE - DATA ISO VIRA DATA SIMPLES]


# 🧪 [INÍCIO: TESTE - DIA DO CICLO DO CARTAO]
def test_dia_do_ciclo_do_cartao() -> None:
    assert openfinance.dia_de("2026-07-22T00:00:00.000Z") == 22
    assert openfinance.dia_de("") == 0
# 🧪 [FIM: TESTE - DIA DO CICLO DO CARTAO]


# 🧪 [INÍCIO: TESTE - SUBTYPE VIRA TIPO DE CONTA]
def test_subtype_vira_tipo_de_conta() -> None:
    assert openfinance.tipo_da_conta("CHECKING_ACCOUNT") == "checking"
    assert openfinance.tipo_da_conta("SAVINGS_ACCOUNT") == "savings"
    assert openfinance.tipo_da_conta("CREDIT_CARD") == "credit"
    assert openfinance.tipo_da_conta(None) == "checking"
# 🧪 [FIM: TESTE - SUBTYPE VIRA TIPO DE CONTA]


# 🧪 [INÍCIO: TESTE - STATUS DO ITEM VIRA STATUS DA CONEXAO]
def test_status_do_item_vira_status_da_conexao() -> None:
    assert openfinance.status_da_conexao("UPDATED") == "connected"
    assert openfinance.status_da_conexao("LOGIN_ERROR") == "error"
    assert openfinance.status_da_conexao("OUTDATED") == "expired"
    assert openfinance.status_da_conexao("DELETED") == "revoked"
    assert openfinance.status_da_conexao("ALGO_NOVO") == "connecting"
# 🧪 [FIM: TESTE - STATUS DO ITEM VIRA STATUS DA CONEXAO]


# 🧪 [INÍCIO: TESTE - CATEGORIA DO BANCO MAPEIA PARA A NOSSA]
def test_categoria_do_banco_mapeia_para_a_nossa() -> None:
    """O banco ja categoriza — aproveitar isso e melhor que recalcular do zero."""
    categorias = [
        {"id": "c1", "name": "Salário", "type": "income"},
        {"id": "c2", "name": "Moradia", "type": "expense"},
    ]
    assert openfinance.categoria_por_nome("Salary", "income", categorias) == "c1"
    assert openfinance.categoria_por_nome("groceries", "expense", categorias) == "c2"
# 🧪 [FIM: TESTE - CATEGORIA DO BANCO MAPEIA PARA A NOSSA]


# 🧪 [INÍCIO: TESTE - CATEGORIA DESCONHECIDA CAI NA PRIMEIRA ]
def test_categoria_desconhecida_cai_na_primeira_do_tipo() -> None:
    """`categoryId` e obrigatorio no nosso banco, entao precisa de um fallback."""
    categorias = [
        {"id": "c1", "name": "Salário", "type": "income"},
        {"id": "c2", "name": "Lazer", "type": "expense"},
    ]
    assert openfinance.categoria_por_nome("Categoria Nova", "expense", categorias) == "c2"
# 🧪 [FIM: TESTE - CATEGORIA DESCONHECIDA CAI NA PRIMEIRA ]


# 🧪 [INÍCIO: TESTE - CATEGORIA SEM CANDIDATA FICA VAZIA]
def test_categoria_sem_candidata_fica_vazia() -> None:
    assert openfinance.categoria_por_nome("Qualquer", "expense", []) == ""
# 🧪 [FIM: TESTE - CATEGORIA SEM CANDIDATA FICA VAZIA]


# 🧪 [INÍCIO: TESTE - COR DA CONTA E DETERMINISTICA]
def test_cor_da_conta_e_deterministica() -> None:
    assert openfinance.cor_para("Nubank") == openfinance.cor_para("Nubank")
    assert openfinance.cor_para("Nubank") in openfinance.PALETA
# 🧪 [FIM: TESTE - COR DA CONTA E DETERMINISTICA]


# 🧪 [INÍCIO: TESTE - MAPEAR CONTA SEM DECIDIR O ID]
def test_mapear_conta_sem_decidir_o_id() -> None:
    campos = openfinance.mapear_conta(
        {
            "id": "acc-1",
            "subtype": "CHECKING_ACCOUNT",
            "name": "Conta",
            "balance": 10.5,
            "currencyCode": "BRL",
        },
        "w1",
        "Nubank",
    )
    assert campos["externalId"] == "acc-1"
    assert campos["type"] == "checking"
    assert campos["balance"] == 10.5
    assert campos["institution"] == "Nubank"
    assert "id" not in campos  # o id local e da sincronizacao
# 🧪 [FIM: TESTE - MAPEAR CONTA SEM DECIDIR O ID]


# 🧪 [INÍCIO: TESTE - MAPEAR CARTAO USA O CICLO DO BANCO]
def test_mapear_cartao_usa_o_ciclo_do_banco() -> None:
    campos = openfinance.mapear_cartao(
        {
            "id": "card-1",
            "subtype": "CREDIT_CARD",
            "name": "Black",
            "number": "4521",
            "creditData": {
                "brand": "MASTERCARD",
                "creditLimit": 5000,
                "balanceCloseDate": "2026-07-22T00:00:00.000Z",
                "balanceDueDate": "2026-07-29T00:00:00.000Z",
            },
        },
        "w1",
        "Nubank",
    )
    assert campos["brand"] == "Mastercard"
    assert campos["limit"] == 5000
    assert campos["closingDay"] == 22
    assert campos["dueDay"] == 29
    assert campos["last4"] == "4521"
    assert campos["externalId"] == "card-1"
# 🧪 [FIM: TESTE - MAPEAR CARTAO USA O CICLO DO BANCO]


# 🧪 [INÍCIO: TESTE - MAPEAR TRANSACAO DE CONTAS PROPRIAS E P]
def test_mapear_transacao_de_contas_proprias_e_ponta_unica() -> None:
    """Pix entre contas do mesmo titular: por ora e ponta unica (§47).

    A NATUREZA (pagador = recebedor) e detectada por `eh_transferencia_propria`, que e o
    sinal do pareamento futuro. Como o app ainda nao pareia as duas pernas, o lancamento
    entra como despesa/receita — nao como `transfer` (o que anularia a saida).
    """
    transacao = {
        "id": "t-9",
        "amount": -500,
        "date": "2026-07-20T00:00:00.000Z",
        "description": "Pix enviado",
        "paymentData": {
            "payer": {"name": "Eu Mesmo", "documentNumber": {"value": "111"}},
            "receiver": {"name": "Eu Mesmo", "documentNumber": {"value": "111"}},
        },
    }

    campos = openfinance.mapear_transacao(
        transacao, workspace_id="w1", account_id="acc1", category_id="cat2"
    )

    assert campos["type"] == "expense"
    assert openfinance.eh_transferencia_propria(transacao) is True
# 🧪 [FIM: TESTE - MAPEAR TRANSACAO DE CONTAS PROPRIAS E P]


# 🧪 [INÍCIO: TESTE - MAPEAR TRANSACAO GUARDA O ID DO PROVEDO]
def test_mapear_transacao_guarda_o_id_do_provedor() -> None:
    campos = openfinance.mapear_transacao(
        {
            "id": "t-1",
            "description": "Mercado",
            "amount": -50,
            "date": "2026-07-20T00:00:00.000Z",
            "category": "Groceries",
        },
        workspace_id="w1",
        account_id="acc1",
        category_id="cat2",
    )
    assert campos["type"] == "expense"
    assert campos["amount"] == 50
    assert campos["date"] == "2026-07-20"
    assert campos["externalId"] == "t-1"
    assert campos["categoryId"] == "cat2"
    assert campos["cardId"] is None


# ============ endpoints (Pluggy simulada) ============

CONTA = {
    "id": "acc-1",
    "subtype": "CHECKING_ACCOUNT",
    "name": "Conta Corrente",
    "balance": 1500.0,
    "currencyCode": "BRL",
}

LANCAMENTOS = [
    {
        "id": "t-1",
        "description": "Salario",
        "amount": 8500,
        "date": "2026-07-05T00:00:00.000Z",
        "category": "Salary",
    },
    {
        "id": "t-2",
        "description": "Mercado",
        "amount": -320.5,
        "date": "2026-07-06T00:00:00.000Z",
        "category": "Groceries",
    },
]

CARTAO = {
    "id": "card-1",
    "subtype": "CREDIT_CARD",
    "name": "Black",
    "number": "4521",
    "balance": -500.0,
    "creditData": {
        "brand": "MASTERCARD",
        "creditLimit": 8000,
        "balanceCloseDate": "2026-07-22",
        "balanceDueDate": "2026-07-29",
    },
}
# 🧪 [FIM: TESTE - MAPEAR TRANSACAO GUARDA O ID DO PROVEDO]


# 🧪 [INÍCIO: TESTE - PLUGGY FALSA]
class PluggyFalsa:
    """Dublê do cliente da Pluggy: mesma superfície usada pelo router, sem rede."""

    def __init__(self) -> None:
        self.item: dict[str, object] = {
            "id": "item-1",
            "status": "UPDATED",
            "connector": {"name": "Nubank"},
            "connectorId": "201",
            "clientUserId": "",
        }
        self.contas: list[dict[str, object]] = []
        self.transacoes: dict[str, list[dict[str, object]]] = {}
        self.apagados: list[str] = []
        self.erro: Exception | None = None

    def create_connect_token(
        self,
        client_user_id: str,
        webhook_url: str | None = None,
        item_id: str | None = None,
        oauth_redirect_uri: str | None = None,
    ) -> str:
        return f"token-de-{client_user_id}"

    def get_item(self, item_id: str) -> dict[str, object]:
        if self.erro:
            raise self.erro
        return {**self.item, "id": item_id}

    def list_accounts(self, item_id: str) -> list[dict[str, object]]:
        if self.erro:
            raise self.erro
        return self.contas

    def list_transactions(self, account_id: str) -> list[dict[str, object]]:
        if self.erro:
            raise self.erro
        return self.transacoes.get(account_id, [])

    def delete_item(self, item_id: str) -> None:
        self.apagados.append(item_id)
        if self.erro:
            raise self.erro


@pytest.fixture
# 🧪 [FIM: TESTE - PLUGGY FALSA]
# 🧪 [INÍCIO: TESTE - PLUGGY FALSA]
def pluggy_falsa(monkeypatch: pytest.MonkeyPatch) -> PluggyFalsa:
    falsa = PluggyFalsa()
    monkeypatch.setattr(openfinance_router, "_cliente", lambda: falsa)
    return falsa
# 🧪 [FIM: TESTE - PLUGGY FALSA]


# 🧪 [INÍCIO: TESTE - BASE]
def _base(client: TestClient, headers: dict[str, str] | None = None) -> str:
    """Workspace + categorias + conexao registrada. Devolve o id da conexao."""
    cabecalhos = headers or {}
    client.post(
        "/api/workspaces",
        json={"id": "wOF", "name": "Open Finance", "type": "personal"},
        headers=cabecalhos,
    )
    client.post(
        "/api/categories",
        json={"id": "cSal", "name": "Salário", "type": "income"},
        headers=cabecalhos,
    )
    client.post(
        "/api/categories",
        json={"id": "cAli", "name": "Alimentação", "type": "expense"},
        headers=cabecalhos,
    )
    resposta = client.post(
        "/api/openfinance/connections",
        json={"itemId": "item-1", "workspaceId": "wOF"},
        headers=cabecalhos,
    )
    assert resposta.status_code == 201, resposta.text
    return str(resposta.json()["connection"]["id"])
# 🧪 [FIM: TESTE - BASE]


# 🧪 [INÍCIO: TESTE - DO WORKSPACE]
def _do_workspace(client: TestClient, recurso: str) -> list[dict[str, object]]:
    return [
        item
        for item in client.get(f"/api/{recurso}").json()
        if item.get("workspaceId") == "wOF"
    ]
# 🧪 [FIM: TESTE - DO WORKSPACE]


# 🧪 [INÍCIO: TESTE - CONNECT TOKEN FICA VINCULADO AO USUARIO]
def test_connect_token_fica_vinculado_ao_usuario(
    client: TestClient, pluggy_falsa: PluggyFalsa
) -> None:
    corpo = client.post("/api/openfinance/connect-token", json={}).json()

    assert corpo["connectToken"] == "token-de-local"
    assert corpo["includeSandbox"] is True  # ambiente de desenvolvimento
    # O OAuth abre no navegador do sistema por padrao (provedores que recusam iframe).
    assert corpo["forceOauthInBrowser"] is True
# 🧪 [FIM: TESTE - CONNECT TOKEN FICA VINCULADO AO USUARIO]


# 🧪 [INÍCIO: TESTE - REGISTRAR CONEXAO GUARDA ITEM PROVIDER ]
def test_registrar_conexao_guarda_item_provider_e_status(
    client: TestClient, pluggy_falsa: PluggyFalsa
) -> None:
    _base(client)

    conexoes = client.get("/api/openFinanceConnections").json()

    assert len(conexoes) == 1
    assert conexoes[0]["itemId"] == "item-1"
    assert conexoes[0]["provider"] == "pluggy"
    assert conexoes[0]["status"] == "connected"
    assert conexoes[0]["institutionName"] == "Nubank"
# 🧪 [FIM: TESTE - REGISTRAR CONEXAO GUARDA ITEM PROVIDER ]


# 🧪 [INÍCIO: TESTE - REFRESH RECONCILIA O STATUS DA CONEXAO]
def test_refresh_reconcilia_o_status_da_conexao(
    client: TestClient, pluggy_falsa: PluggyFalsa
) -> None:
    """Conexao registrada enquanto o item subia ficava "conectando" para sempre.

    O status e gravado no REGISTRO e so era atualizado ao SINCRONIZAR; a Pluggy leva alguns
    segundos para deixar o item `UPDATED`. O refresh rele o item e conserta a tela sem exigir
    que o usuario sincronize.
    """
    pluggy_falsa.item["status"] = "UPDATING"  # instante do registro: item ainda subindo
    _base(client)
    assert client.get("/api/openFinanceConnections").json()[0]["status"] == "connecting"

    pluggy_falsa.item["status"] = "UPDATED"  # a Pluggy terminou de montar o item
    resumo = client.post("/api/openfinance/connections/refresh", json={}).json()

    assert resumo["checked"] == 1
    assert resumo["updated"] == 1
    assert resumo["errors"] == []
    assert client.get("/api/openFinanceConnections").json()[0]["status"] == "connected"
# 🧪 [FIM: TESTE - REFRESH RECONCILIA O STATUS DA CONEXAO]


# 🧪 [INÍCIO: TESTE - REFRESH NAO MARCA A CONEXAO COMO QUEBRA]
def test_refresh_nao_marca_a_conexao_como_quebrada_quando_o_provedor_falha(
    client: TestClient, pluggy_falsa: PluggyFalsa
) -> None:
    """Indisponibilidade momentanea do provedor NAO e o mesmo que item invalido.

    O status anterior e mantido (e o erro volta no resumo): marcar a conexao como "com erro"
    aqui faria a tela acusar um problema que nao existe.
    """
    _base(client)  # status = connected
    pluggy_falsa.erro = PluggyError("Nao foi possivel falar com a Pluggy: timeout")

    resumo = client.post("/api/openfinance/connections/refresh", json={}).json()

    assert resumo["checked"] == 0
    assert resumo["updated"] == 0
    assert len(resumo["errors"]) == 1
    assert client.get("/api/openFinanceConnections").json()[0]["status"] == "connected"
# 🧪 [FIM: TESTE - REFRESH NAO MARCA A CONEXAO COMO QUEBRA]


# 🧪 [INÍCIO: TESTE - SINCRONIZACAO CRIA CONTA E LANCAMENTOS]
def test_sincronizacao_cria_conta_e_lancamentos(
    client: TestClient, pluggy_falsa: PluggyFalsa
) -> None:
    pluggy_falsa.contas = [CONTA]
    pluggy_falsa.transacoes = {"acc-1": LANCAMENTOS}
    conexao_id = _base(client)

    resumo = client.post(
        f"/api/openfinance/connections/{conexao_id}/sync", json={"workspaceId": "wOF"}
    ).json()

    assert resumo["accountsCreated"] == 1
    assert resumo["transactionsCreated"] == 2

    contas = _do_workspace(client, "accounts")
    assert contas[0]["externalId"] == "acc-1"
    # O saldo vem da INSTITUICAO (nao da soma dos lancamentos importados).
    assert contas[0]["balance"] == 1500.0

    lancamentos = {str(t["externalId"]): t for t in _do_workspace(client, "transactions")}
    assert set(lancamentos) == {"t-1", "t-2"}
    assert lancamentos["t-1"]["type"] == "income"
    assert lancamentos["t-1"]["amount"] == 8500
    assert lancamentos["t-2"]["type"] == "expense"
    assert lancamentos["t-2"]["amount"] == 320.5
    assert lancamentos["t-1"]["categoryId"] == "cSal"
    assert lancamentos["t-2"]["categoryId"] == "cAli"
    assert lancamentos["t-1"]["accountId"] == contas[0]["id"]
# 🧪 [FIM: TESTE - SINCRONIZACAO CRIA CONTA E LANCAMENTOS]


# 🧪 [INÍCIO: TESTE - REGRA DE TRANSFERENCIA NO OPEN FINANCE]
def test_regra_de_transferencia_vira_transferencia_com_destino(
    client: TestClient, pluggy_falsa: PluggyFalsa
) -> None:
    """§47: o lancamento do Open Finance que casa com a regra nasce `transfer` com o destino."""
    conexao_id = _base(client)
    client.post(
        "/api/accounts",
        json={
            "id": "accDest",
            "workspaceId": "wOF",
            "name": "Conta Corrente",
            "type": "checking",
        },
    )
    criada = client.post(
        "/api/categoryRules",
        json={
            "kind": "merchant",
            "pattern": "Pix enviado",
            "type": "transfer",
            "toAccountId": "accDest",
            "applyNow": False,
        },
    )
    assert criada.status_code == 201, criada.text

    pluggy_falsa.contas = [CONTA]
    pluggy_falsa.transacoes = {
        "acc-1": [
            {
                "id": "t-transf",
                "description": "Pix enviado",
                "amount": -200,
                "date": "2026-07-10T00:00:00.000Z",
                "merchant": {"name": "Pix enviado"},
            }
        ]
    }

    resumo = client.post(
        f"/api/openfinance/connections/{conexao_id}/sync", json={"workspaceId": "wOF"}
    ).json()
    assert resumo["transactionsCreated"] == 1

    linha = {str(t["externalId"]): t for t in _do_workspace(client, "transactions")}["t-transf"]
    assert linha["type"] == "transfer"
    assert linha["toAccountId"] == "accDest"
    assert linha["categoryId"] == criada.json()["rule"]["categoryId"]
    # A conta de DESTINO (conta corrente) recebe o valor; a de ORIGEM mantem o saldo do banco.
    destino = [a for a in _do_workspace(client, "accounts") if a["id"] == "accDest"][0]
    assert destino["balance"] == 200.0
    origem = [a for a in _do_workspace(client, "accounts") if a["externalId"] == "acc-1"][0]
    assert origem["balance"] == 1500.0
# 🧪 [FIM: TESTE - REGRA DE TRANSFERENCIA NO OPEN FINANCE]


# 🧪 [INÍCIO: TESTE - TRANSACAO PENDING DO PROVEDOR ENTRA PAGA]
def test_transacao_pending_do_provedor_entra_paga(
    client: TestClient, pluggy_falsa: PluggyFalsa
) -> None:
    """§58: sincronizado entra PAGO/RECEBIDO — o `PENDING` da Pluggy nao segura a contabilizacao.

    Antes a transacao ficava "Pendente": fora das Despesas (`conta_como_despesa` exige pago ou
    cartao) e fora do saldo, mesmo com o dinheiro ja tratado.
    """
    pluggy_falsa.contas = [CONTA]
    pluggy_falsa.transacoes = {
        "acc-1": [
            {
                "id": "t-pend",
                "description": "Compra recente",
                "amount": -120.5,
                "date": "2026-07-10T00:00:00.000Z",
                "status": "PENDING",
            }
        ]
    }
    conexao_id = _base(client)

    resumo = client.post(
        f"/api/openfinance/connections/{conexao_id}/sync", json={"workspaceId": "wOF"}
    ).json()
    assert resumo["transactionsCreated"] == 1

    linha = {str(t["externalId"]): t for t in _do_workspace(client, "transactions")}["t-pend"]
    assert linha["type"] == "expense"
    assert linha["status"] == "paid"
# 🧪 [FIM: TESTE - TRANSACAO PENDING DO PROVEDOR ENTRA PAGA]


# 🧪 [INÍCIO: TESTE - SYNC RECONCILIA O STATUS DOS JA IMPORTADOS]
def test_sync_reconcilia_o_status_dos_ja_importados(
    client: TestClient, db_session: Session, pluggy_falsa: PluggyFalsa
) -> None:
    """§58: um lançamento importado antes da regra (ficou "Pendente") passa a realizado no sync.

    A sincronização pula o que já existe (`externalId`), então sem esta reconciliação o lançamento
    ficava fora das Despesas e fora do saldo para sempre.
    """
    pluggy_falsa.contas = [CONTA]
    pluggy_falsa.transacoes = {"acc-1": LANCAMENTOS}
    conexao_id = _base(client)
    client.post(f"/api/openfinance/connections/{conexao_id}/sync", json={"workspaceId": "wOF"})

    # Estado ANTERIOR a esta regra: o mesmo lançamento gravado como pendente.
    antigo = db_session.query(Transaction).filter(Transaction.externalId == "t-1").one()
    antigo.status = "pending"
    db_session.commit()

    resumo = client.post(
        f"/api/openfinance/connections/{conexao_id}/sync", json={"workspaceId": "wOF"}
    ).json()

    assert resumo["transactionsSkipped"] == 2  # nao reimporta
    assert resumo["statusUpdated"] == 1  # mas reconcilia a situacao
    db_session.expire_all()
    conciliado = db_session.query(Transaction).filter(Transaction.externalId == "t-1").one()
    assert conciliado.status == "paid"
# 🧪 [FIM: TESTE - SYNC RECONCILIA O STATUS DOS JA IMPORTADOS]


# 🧪 [INÍCIO: TESTE - SINCRONIZAR DE NOVO NAO DUPLICA LANCAME]
def test_sincronizar_de_novo_nao_duplica_lancamento(
    client: TestClient, pluggy_falsa: PluggyFalsa
) -> None:
    """Idempotencia por `externalId`: sincronizar de novo atualiza, nao duplica."""
    pluggy_falsa.contas = [CONTA]
    pluggy_falsa.transacoes = {"acc-1": LANCAMENTOS}
    conexao_id = _base(client)

    client.post(f"/api/openfinance/connections/{conexao_id}/sync", json={"workspaceId": "wOF"})
    segunda = client.post(
        f"/api/openfinance/connections/{conexao_id}/sync", json={"workspaceId": "wOF"}
    ).json()

    assert segunda["transactionsCreated"] == 0
    assert segunda["transactionsSkipped"] == 2
    assert segunda["accountsUpdated"] == 1
    assert segunda["accountsCreated"] == 0
    assert len(_do_workspace(client, "transactions")) == 2
# 🧪 [FIM: TESTE - SINCRONIZAR DE NOVO NAO DUPLICA LANCAME]


# 🧪 [INÍCIO: TESTE - SYNC NAO REESCREVE A ORGANIZACAO DA CONTA]
def test_sync_nao_reescreve_a_organizacao_da_conta(
    client: TestClient, pluggy_falsa: PluggyFalsa
) -> None:
    """O nome que o usuario deu a conta sobrevive a sincronizacao (§50/§F3).

    O Open Finance tinha o MESMO defeito do Mercado Pago: o `setattr` de todo o mapeamento
    reescrevia a conta a cada sync — um nome renomeado voltava ao nome do provedor.
    """
    pluggy_falsa.contas = [CONTA]
    pluggy_falsa.transacoes = {"acc-1": LANCAMENTOS}
    conexao_id = _base(client)
    client.post(f"/api/openfinance/connections/{conexao_id}/sync", json={"workspaceId": "wOF"})
    conta = _do_workspace(client, "accounts")[0]

    # O usuario ajusta a conta pelo formulario — e' o que e' DELE.
    ajuste = client.put(
        f"/api/accounts/{conta['id']}",
        json={"name": "Conta do dia a dia", "color": "#f97316"},
    )
    assert ajuste.status_code == 200, ajuste.text

    client.post(f"/api/openfinance/connections/{conexao_id}/sync", json={"workspaceId": "wOF"})

    depois = _do_workspace(client, "accounts")[0]
    assert depois["name"] == "Conta do dia a dia"
    assert depois["color"] == "#f97316"
    # O que e' do PROVEDOR segue entrando: identidade, dono do saldo (§48) e a foto do banco (§51).
    assert depois["externalId"] == "acc-1"
    assert depois["balanceSource"] == "institution"
    assert depois["balance"] == 1500.0
# 🧪 [FIM: TESTE - SYNC NAO REESCREVE A ORGANIZACAO DA CONTA]


# 🧪 [INÍCIO: TESTE - CARTAO DE CREDITO VIRA CARTAO DO APP]
def test_cartao_de_credito_vira_cartao_do_app(
    client: TestClient, pluggy_falsa: PluggyFalsa
) -> None:
    pluggy_falsa.contas = [CARTAO]
    pluggy_falsa.transacoes = {
        "card-1": [
            {
                "id": "tc-1",
                "description": "Compra",
                "amount": -120.9,
                "date": "2026-07-10T00:00:00.000Z",
                "category": "Shopping",
            }
        ]
    }
    conexao_id = _base(client)

    resumo = client.post(
        f"/api/openfinance/connections/{conexao_id}/sync", json={"workspaceId": "wOF"}
    ).json()

    assert resumo["cardsCreated"] == 1
    cartoes = _do_workspace(client, "cards")
    assert cartoes[0]["closingDay"] == 22
    assert cartoes[0]["dueDay"] == 29
    assert cartoes[0]["last4"] == "4521"

    lancamento = _do_workspace(client, "transactions")[0]
    assert lancamento["cardId"] == cartoes[0]["id"]
    assert lancamento["accountId"] == ""  # compra de cartao nao pertence a uma conta
# 🧪 [FIM: TESTE - CARTAO DE CREDITO VIRA CARTAO DO APP]


# 🧪 [INÍCIO: TESTE - ERRO DA PLUGGY MARCA A CONEXAO COMO ERR]
def test_erro_da_pluggy_marca_a_conexao_como_erro(
    client: TestClient, pluggy_falsa: PluggyFalsa
) -> None:
    conexao_id = _base(client)
    pluggy_falsa.erro = PluggyError("A Pluggy recusou a chamada.")

    resposta = client.post(
        f"/api/openfinance/connections/{conexao_id}/sync", json={"workspaceId": "wOF"}
    )

    assert resposta.status_code == 502, resposta.text
    assert client.get("/api/openFinanceConnections").json()[0]["status"] == "error"
# 🧪 [FIM: TESTE - ERRO DA PLUGGY MARCA A CONEXAO COMO ERR]


# 🧪 [INÍCIO: TESTE - REVOGAR CONEXAO APAGA NO PROVEDOR E LOC]
def test_revogar_conexao_apaga_no_provedor_e_localmente(
    client: TestClient, pluggy_falsa: PluggyFalsa
) -> None:
    conexao_id = _base(client)

    resposta = client.delete(f"/api/openfinance/connections/{conexao_id}")

    assert resposta.json() == {"removed": conexao_id}
    assert pluggy_falsa.apagados == ["item-1"]
    assert client.get("/api/openFinanceConnections").json() == []
# 🧪 [FIM: TESTE - REVOGAR CONEXAO APAGA NO PROVEDOR E LOC]


# 🧪 [INÍCIO: TESTE - SEM CHAVES DA PLUGGY A ROTA EXPLICA]
def test_sem_chaves_da_pluggy_a_rota_explica(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Sem `PLUGGY_*` configurada, a resposta diz o que falta (e nao um erro opaco)."""
    monkeypatch.setattr(settings, "pluggy_client_id", "")
    monkeypatch.setattr(settings, "pluggy_client_secret", "")

    resposta = client.post("/api/openfinance/connect-token", json={})

    assert resposta.status_code == 503, resposta.text
    assert "PLUGGY_CLIENT_ID" in resposta.text


# ============ historico de importacao ============
# 🧪 [FIM: TESTE - SEM CHAVES DA PLUGGY A ROTA EXPLICA]


# 🧪 [INÍCIO: TESTE - SINCRONIZACAO REGISTRA NO HISTORICO DE ]
def test_sincronizacao_registra_no_historico_de_importacao(
    client: TestClient, pluggy_falsa: PluggyFalsa
) -> None:
    """O que vem do Open Finance aparece no Historico de Importacoes.

    Sem isso o usuario nao tinha registro nenhum da sincronizacao na tela de importacoes.
    """
    pluggy_falsa.contas = [CONTA]
    pluggy_falsa.transacoes = {"acc-1": LANCAMENTOS}
    conexao_id = _base(client)

    client.post(f"/api/openfinance/connections/{conexao_id}/sync", json={"workspaceId": "wOF"})

    jobs = [job for job in client.get("/api/importJobs").json() if job["workspaceId"] == "wOF"]
    assert len(jobs) == 1
    assert jobs[0]["format"] == "Open Finance"
    assert jobs[0]["found"] == len(LANCAMENTOS)
    assert jobs[0]["imported"] == len(LANCAMENTOS)
    assert jobs[0]["duplicates"] == 0
    assert len(jobs[0]["transactionIds"]) == len(LANCAMENTOS)
    assert "Pluggy Bank" in jobs[0]["file"] or jobs[0]["file"]
# 🧪 [FIM: TESTE - SINCRONIZACAO REGISTRA NO HISTORICO DE ]


# 🧪 [INÍCIO: TESTE - SINCRONIZAR DE NOVO REGISTRA DUPLICADAS]
def test_sincronizar_de_novo_registra_duplicadas(client: TestClient, pluggy_falsa: PluggyFalsa) -> None:
    """A segunda sincronizacao entra no historico mostrando o que ja existia (duplicadas)."""
    pluggy_falsa.contas = [CONTA]
    pluggy_falsa.transacoes = {"acc-1": LANCAMENTOS}
    conexao_id = _base(client)

    client.post(f"/api/openfinance/connections/{conexao_id}/sync", json={"workspaceId": "wOF"})
    client.post(f"/api/openfinance/connections/{conexao_id}/sync", json={"workspaceId": "wOF"})

    jobs = [job for job in client.get("/api/importJobs").json() if job["workspaceId"] == "wOF"]
    assert len(jobs) == 2  # um lote por sincronizacao
    segundo = min(jobs, key=lambda job: job["imported"])
    assert segundo["imported"] == 0
    assert segundo["duplicates"] == len(LANCAMENTOS)
    assert segundo["transactionIds"] == []
# 🧪 [FIM: TESTE - SINCRONIZAR DE NOVO REGISTRA DUPLICADAS]


# 🧪 [INÍCIO: TESTE - DESFAZER LOTE DO OPEN FINANCE NAO MEXE ]
def test_desfazer_lote_do_open_finance_nao_mexe_no_saldo(
    client: TestClient, pluggy_falsa: PluggyFalsa
) -> None:
    """Os lancamentos do Open Finance NAO ajustaram saldo; desfazer tambem nao pode ajustar."""
    pluggy_falsa.contas = [CONTA]
    pluggy_falsa.transacoes = {"acc-1": LANCAMENTOS}
    conexao_id = _base(client)
    client.post(f"/api/openfinance/connections/{conexao_id}/sync", json={"workspaceId": "wOF"})

    saldo_antes = _do_workspace(client, "accounts")[0]["balance"]
    job = [j for j in client.get("/api/importJobs").json() if j["workspaceId"] == "wOF"][0]

    removidos = client.post(f"/api/imports/{job['id']}/undo").json()["removed"]

    assert removidos == len(LANCAMENTOS)
    assert _do_workspace(client, "transactions") == []
    # O saldo continua o que a instituicao informou (1500), sem debito/credito extra.
    assert _do_workspace(client, "accounts")[0]["balance"] == saldo_antes == 1500.0


# ============ webhook ============
# 🧪 [FIM: TESTE - DESFAZER LOTE DO OPEN FINANCE NAO MEXE ]


# 🧪 [INÍCIO: TESTE - WEBHOOK ATUALIZA O STATUS DE UMA CONEXA]
def test_webhook_atualiza_o_status_de_uma_conexao_nossa(
    client: TestClient, pluggy_falsa: PluggyFalsa
) -> None:
    _base(client)

    erro = client.post(
        "/api/openfinance/webhook", json={"event": "item/error", "itemId": "item-1"}
    )
    assert erro.json() == {"ok": True, "queued": False}
    assert client.get("/api/openFinanceConnections").json()[0]["status"] == "error"

    client.post("/api/openfinance/webhook", json={"event": "item/updated", "itemId": "item-1"})
    assert client.get("/api/openFinanceConnections").json()[0]["status"] == "connected"
# 🧪 [FIM: TESTE - WEBHOOK ATUALIZA O STATUS DE UMA CONEXA]


# 🧪 [INÍCIO: TESTE - SESSAO QUE NAO FECHA]
class _SessaoQueNaoFecha:
    """Empresta a sessao do teste para o trabalho em segundo plano, sem fecha-la."""

    def __init__(self, sessao: Session) -> None:
        self._sessao = sessao

    def __enter__(self) -> Session:
        return self._sessao

    def __exit__(self, *_: object) -> bool:
        return False
# 🧪 [FIM: TESTE - SESSAO QUE NAO FECHA]


# 🧪 [INÍCIO: TESTE - WEBHOOK DE TRANSACAO SINCRONIZA EM TEMP]
def test_webhook_de_transacao_sincroniza_em_tempo_real(
    client: TestClient,
    db_session: Session,
    pluggy_falsa: PluggyFalsa,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A Pluggy avisa da transacao nova e o app importa SEM o usuario clicar em Sincronizar.

    O webhook responde 200 na hora (o provedor reenvia quando falha) e a importacao roda em
    segundo plano — aqui o `SessionLocal` do trabalho de fundo empresta a sessao do teste, que
    roda as tarefas antes de devolver a resposta.
    """
    monkeypatch.setattr(settings, "pluggy_webhook_secret", "")
    monkeypatch.setattr(
        openfinance_router, "SessionLocal", lambda: _SessaoQueNaoFecha(db_session)
    )
    pluggy_falsa.contas = [CONTA]
    pluggy_falsa.transacoes = {"acc-1": []}
    conexao_id = _base(client)
    # O primeiro sync e pela TELA (escolhe o destino) e deixa a conexao ligada as contas.
    client.post(
        f"/api/openfinance/connections/{conexao_id}/sync", json={"workspaceId": "wOF"}
    )

    pluggy_falsa.transacoes = {"acc-1": LANCAMENTOS}
    resposta = client.post(
        "/api/openfinance/webhook",
        json={"event": "transactions/created", "itemId": "item-1"},
    )

    assert resposta.status_code == 200
    assert resposta.json()["queued"] is True
    novos = [t for t in _do_workspace(client, "transactions") if t["source"] == "openfinance"]
    assert len(novos) == len(LANCAMENTOS)
# 🧪 [FIM: TESTE - WEBHOOK DE TRANSACAO SINCRONIZA EM TEMP]


# 🧪 [INÍCIO: TESTE - WEBHOOK DE TRANSACAO SEM WORKSPACE NAO ]
def test_webhook_de_transacao_sem_workspace_nao_agenda_nada(
    client: TestClient, pluggy_falsa: PluggyFalsa
) -> None:
    """Conexao que nunca sincronizou nao tem destino conhecido: o aviso so atualiza o status."""
    _base(client)

    resposta = client.post(
        "/api/openfinance/webhook",
        json={"event": "transactions/created", "itemId": "item-1"},
    )

    assert resposta.json() == {"ok": True, "queued": False}
    assert _do_workspace(client, "transactions") == []
# 🧪 [FIM: TESTE - WEBHOOK DE TRANSACAO SEM WORKSPACE NAO ]


# 🧪 [INÍCIO: TESTE - WEBHOOK IGNORA ITEM DESCONHECIDO]
def test_webhook_ignora_item_desconhecido(
    client: TestClient, pluggy_falsa: PluggyFalsa
) -> None:
    """Endpoint publico: nunca cria nada a partir do corpo, so localiza o que ja e nosso."""
    resposta = client.post(
        "/api/openfinance/webhook", json={"event": "item/created", "itemId": "item-alheio"}
    )

    assert resposta.json() == {"ignored": True}
    assert client.get("/api/openFinanceConnections").json() == []
# 🧪 [FIM: TESTE - WEBHOOK IGNORA ITEM DESCONHECIDO]


# 🧪 [INÍCIO: TESTE - WEBHOOK EXIGE SEGREDO QUANDO CONFIGURAD]
def test_webhook_exige_segredo_quando_configurado(
    client: TestClient, pluggy_falsa: PluggyFalsa, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "pluggy_webhook_secret", "segredo-123")
    _base(client)

    sem_segredo = client.post(
        "/api/openfinance/webhook", json={"event": "item/error", "itemId": "item-1"}
    )
    assert sem_segredo.status_code == 401
    assert client.get("/api/openFinanceConnections").json()[0]["status"] == "connected"

    com_segredo = client.post(
        "/api/openfinance/webhook?secret=segredo-123",
        json={"event": "item/error", "itemId": "item-1"},
    )
    assert com_segredo.status_code == 200
    assert client.get("/api/openFinanceConnections").json()[0]["status"] == "error"


# ============ posse ============
# 🧪 [FIM: TESTE - WEBHOOK EXIGE SEGREDO QUANDO CONFIGURAD]


# 🧪 [INÍCIO: TESTE - CONEXAO DE OUTRO USUARIO NAO PODE SER S]
def test_conexao_de_outro_usuario_nao_pode_ser_sincronizada(
    client: TestClient, pluggy_falsa: PluggyFalsa
) -> None:
    conexao_id = _base(client, headers={"X-User-Id": "user-a"})

    resposta = client.post(
        f"/api/openfinance/connections/{conexao_id}/sync",
        json={"workspaceId": "wOF"},
        headers={"X-User-Id": "user-b"},
    )

    assert resposta.status_code == 403, resposta.text
# 🧪 [FIM: TESTE - CONEXAO DE OUTRO USUARIO NAO PODE SER S]


# 🧪 [INÍCIO: TESTE - WORKSPACE DE OUTRO USUARIO E RECUSADO]
def test_workspace_de_outro_usuario_e_recusado(
    client: TestClient, pluggy_falsa: PluggyFalsa
) -> None:
    _base(client, headers={"X-User-Id": "user-b"})

    resposta = client.post(
        "/api/openfinance/connect-token",
        json={"workspaceId": "wOF"},
        headers={"X-User-Id": "user-a"},
    )

    assert resposta.status_code == 403, resposta.text
# 🧪 [FIM: TESTE - WORKSPACE DE OUTRO USUARIO E RECUSADO]


# 🧪 [FIM: TESTE - OPENFINANCE]

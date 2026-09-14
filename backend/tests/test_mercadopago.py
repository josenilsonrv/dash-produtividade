"""Testes do Mercado Pago: mapeamento puro, cliente (token/paginacao), gate do dono e sync.

O gate e o ponto mais sensivel: a funcao e PESSOAL e as credenciais sao globais no
`backend/.env`. Se qualquer usuario passasse, ele traria a conta do dono para o workspace
dele. Por isso os testes cobrem explicitamente o "nao dono recebe 403".
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

import pytest
from fastapi.testclient import TestClient

from backend.app.config import settings
from backend.app.domain import mercadopago
from backend.app.routers import mercadopago as mercadopago_router
from backend.app.services import mercadopago as mercadopago_service
from backend.app.services.mercadopago import MercadoPagoClient, MercadoPagoError


# ============ mapeamento (puro) ============


def test_valor_com_sinal_vira_tipo_e_valor_positivo() -> None:
    assert mercadopago.valor_e_tipo(-100.5) == (100.5, "expense")
    assert mercadopago.valor_e_tipo(8500) == (8500.0, "income")
    assert mercadopago.valor_e_tipo(None) == (0.0, "income")


def test_data_iso_vira_data_simples() -> None:
    assert mercadopago.data_iso_para_date("2026-07-23T00:00:00.000Z") == "2026-07-23"
    assert mercadopago.data_iso_para_date(None) == ""


def test_id_externo_do_usuario_tem_prefixo() -> None:
    """O prefixo evita colisao com ids de outros provedores (ex.: Pluggy)."""
    assert mercadopago.external_id_do_usuario("123") == "mp:123"


def test_saldo_aceita_os_nomes_do_mercado_pago() -> None:
    assert mercadopago.valor_do_saldo({"available_balance": 10.5}) == 10.5
    assert mercadopago.valor_do_saldo({"total_amount": 20}) == 20.0
    assert mercadopago.valor_do_saldo({}) == 0.0
    assert mercadopago.valor_do_saldo(None) == 0.0


def test_status_do_movimento() -> None:
    assert mercadopago.status_do_movimento("approved") == "paid"
    assert mercadopago.status_do_movimento("pending") == "pending"
    assert mercadopago.status_do_movimento("in_process") == "pending"
    assert mercadopago.status_do_movimento("algo_novo") == "paid"


def test_descricao_usa_fallback() -> None:
    assert mercadopago.descricao_do_movimento({"description": "Pix"}) == "Pix"
    assert mercadopago.descricao_do_movimento({"detail": "Compra"}) == "Compra"
    assert mercadopago.descricao_do_movimento({}) == "Lançamento"


def test_categoria_por_palavra_chave() -> None:
    categorias = [
        {"id": "c1", "name": "Salário", "type": "income"},
        {"id": "c2", "name": "Alimentação", "type": "expense"},
    ]
    assert mercadopago.categoria_por_nome("Salário mensal", "income", categorias) == "c1"
    assert mercadopago.categoria_por_nome("Supermercado Extra", "expense", categorias) == "c2"


def test_categoria_desconhecida_cai_na_primeira_do_tipo() -> None:
    """`categoryId` e obrigatorio no nosso banco, entao precisa de um fallback."""
    categorias = [
        {"id": "c1", "name": "Salário", "type": "income"},
        {"id": "c2", "name": "Lazer", "type": "expense"},
    ]
    assert mercadopago.categoria_por_nome("Pagamento recebido", "expense", categorias) == "c2"
    assert mercadopago.categoria_por_nome("Qualquer", "expense", []) == ""


def test_mapear_conta_usa_o_saldo_do_provedor() -> None:
    campos = mercadopago.mapear_conta("123", {"available_balance": 1500.0}, "w1")
    assert campos["externalId"] == "mp:123"
    assert campos["balance"] == 1500.0
    assert campos["institution"] == "Mercado Pago"
    assert campos["type"] == "checking"
    assert "id" not in campos  # o id local e da sincronizacao


def test_mapear_transacao_sem_decidir_o_id() -> None:
    campos = mercadopago.mapear_transacao(
        {
            "id": "mov-1",
            "description": "Mercado",
            "amount": -50,
            "date_created": "2026-07-20T00:00:00.000Z",
            "status": "approved",
        },
        workspace_id="w1",
        account_id="acc1",
        category_id="cat2",
    )
    assert campos["type"] == "expense"
    assert campos["amount"] == 50
    assert campos["date"] == "2026-07-20"
    assert campos["externalId"] == "mov-1"
    assert campos["categoryId"] == "cat2"
    assert campos["status"] == "paid"

# ============ cliente (token e paginacao, sem rede) ============


def test_token_estatico_do_painel_e_usado_direto() -> None:
    cliente = MercadoPagoClient("https://api.mercadopago.com", access_token="token-do-painel")
    assert cliente.access_token() == "token-do-painel"


def test_client_credentials_emite_e_cacheia(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Emitir token a cada chamada seria desperdicio (e ha limite por aplicacao)."""
    cliente = MercadoPagoClient(
        "https://api.mercadopago.com", client_id="id", client_secret="secret"
    )
    chamadas: list[int] = []

    def falso_emitir() -> Any:
        chamadas.append(1)
        return mercadopago_service._Token(
            "token-emitido", datetime.now(timezone.utc) + timedelta(hours=1)
        )

    monkeypatch.setattr(cliente, "_emitir_token", falso_emitir)

    assert cliente.access_token() == "token-emitido"
    assert cliente.access_token() == "token-emitido"
    assert len(chamadas) == 1


def test_sem_credenciais_o_token_levanta() -> None:
    cliente = MercadoPagoClient("https://api.mercadopago.com")

    with pytest.raises(MercadoPagoError):
        cliente.access_token()


def test_movimentos_paginam_por_offset(monkeypatch: pytest.MonkeyPatch) -> None:
    """O Mercado Pago usa `offset`/`limit` (nao o cursor da Pluggy)."""
    cliente = MercadoPagoClient("https://api.mercadopago.com", access_token="t")
    chamadas: list[dict[str, object]] = []
    pagina_cheia = [
        {"id": f"m{indice}"} for indice in range(mercadopago_service.TAMANHO_DA_PAGINA)
    ]
    paginas = [{"results": pagina_cheia}, {"results": [{"id": "ultimo"}]}]

    def falso_pedir(
        metodo: str,
        caminho: str,
        *,
        token: str,
        json: dict[str, object] | None = None,
        params: dict[str, object] | None = None,
    ) -> dict[str, object]:
        chamadas.append({"caminho": caminho, "params": params or {}})
        return paginas[len(chamadas) - 1]

    monkeypatch.setattr(cliente, "_pedir", falso_pedir)

    movimentos = cliente.list_movements("123", begin_date="2026-01-01", end_date="2026-01-31")

    assert len(movimentos) == mercadopago_service.TAMANHO_DA_PAGINA + 1
    assert chamadas[0]["caminho"] == "/users/123/mercadopago_account/movements/search"
    assert chamadas[0]["params"]["offset"] == 0
    assert chamadas[1]["params"]["offset"] == mercadopago_service.TAMANHO_DA_PAGINA
    assert chamadas[0]["params"]["begin_date"] == "2026-01-01"


# ============ gate do dono (config pura) ============


def _ligar(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "mercadopago_enabled", True)
    monkeypatch.setattr(settings, "mercadopago_client_id", "client-id")
    monkeypatch.setattr(settings, "mercadopago_client_secret", "client-secret")
    monkeypatch.setattr(settings, "mercadopago_access_token", "")


def test_gate_desligado_nega(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "mercadopago_enabled", False)
    monkeypatch.setattr(settings, "mercadopago_owner_user_ids", "")
    monkeypatch.setattr(settings, "mercadopago_owner_emails", "")

    assert settings.is_mercadopago_owner("dono", "dono@exemplo.com") is False


def test_gate_casa_por_id_ou_email(monkeypatch: pytest.MonkeyPatch) -> None:
    _ligar(monkeypatch)
    monkeypatch.setattr(settings, "mercadopago_owner_user_ids", "dono-1")
    monkeypatch.setattr(settings, "mercadopago_owner_emails", "eu@exemplo.com")

    assert settings.is_mercadopago_owner("dono-1", "") is True
    assert settings.is_mercadopago_owner("", "EU@exemplo.com") is True
    assert settings.is_mercadopago_owner("outro", "outro@exemplo.com") is False


def test_gate_sem_dono_em_producao_nega_todos(monkeypatch: pytest.MonkeyPatch) -> None:
    """Seguro por padrao: a versao comercializada nunca expoe a funcao por esquecimento."""
    _ligar(monkeypatch)
    monkeypatch.setattr(settings, "mercadopago_owner_user_ids", "")
    monkeypatch.setattr(settings, "mercadopago_owner_emails", "")
    monkeypatch.setattr(settings, "app_env", "production")

    assert settings.is_mercadopago_owner("qualquer", "qualquer@exemplo.com") is False


def test_gate_sem_dono_em_dev_libera(monkeypatch: pytest.MonkeyPatch) -> None:
    _ligar(monkeypatch)
    monkeypatch.setattr(settings, "mercadopago_owner_user_ids", "")
    monkeypatch.setattr(settings, "mercadopago_owner_emails", "")
    monkeypatch.setattr(settings, "app_env", "development")

    assert settings.is_mercadopago_owner("qualquer", "qualquer@exemplo.com") is True


# ============ endpoints (Mercado Pago simulado) ============


class MercadoPagoFalsa:
    """Dublê do cliente: mesma superfície usada pelo router, sem rede."""

    def __init__(self) -> None:
        self.perfil: dict[str, object] = {"id": 12345}
        self.saldo: dict[str, object] = {"available_balance": 1500.0}
        self.movimentos: list[dict[str, object]] = [
            {
                "id": "m-1",
                "description": "Salário",
                "amount": 8500,
                "date_created": "2026-07-05T00:00:00.000Z",
                "status": "approved",
            },
            {
                "id": "m-2",
                "description": "Supermercado",
                "amount": -320.5,
                "date_created": "2026-07-06T00:00:00.000Z",
                "status": "approved",
            },
        ]
        self.erro: Exception | None = None

    def get_user(self) -> dict[str, object]:
        if self.erro:
            raise self.erro
        return self.perfil

    def get_balance(self, user_id: str) -> dict[str, object]:
        if self.erro:
            raise self.erro
        return self.saldo

    def list_movements(
        self,
        user_id: str,
        begin_date: str | None = None,
        end_date: str | None = None,
        limite_paginas: int = 10,
    ) -> list[dict[str, object]]:
        if self.erro:
            raise self.erro
        return self.movimentos


@pytest.fixture
def mercadopago_falsa(monkeypatch: pytest.MonkeyPatch) -> MercadoPagoFalsa:
    falsa = MercadoPagoFalsa()
    monkeypatch.setattr(mercadopago_router, "_cliente", lambda: falsa)
    return falsa


@pytest.fixture
def mercadopago_ligado(monkeypatch: pytest.MonkeyPatch) -> None:
    """Funcao ligada, configurada e sem dono fixo (dev) — cenario do dono local."""
    _ligar(monkeypatch)
    monkeypatch.setattr(settings, "mercadopago_owner_user_ids", "")
    monkeypatch.setattr(settings, "mercadopago_owner_emails", "")
    monkeypatch.setattr(settings, "app_env", "development")


def _base(client: TestClient, headers: dict[str, str] | None = None) -> None:
    cabecalhos = headers or {}
    client.post(
        "/api/workspaces",
        json={"id": "wMP", "name": "Mercado Pago", "type": "personal"},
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


def test_status_desligado_nao_e_dono(client: TestClient) -> None:
    corpo = client.get("/api/mercadopago/status").json()
    assert corpo == {"enabled": False, "configured": False, "isOwner": False}


def test_status_ligado_marca_o_dono(client: TestClient, mercadopago_ligado: None) -> None:
    corpo = client.get("/api/mercadopago/status").json()
    assert corpo["enabled"] is True
    assert corpo["isOwner"] is True


def test_sync_desligado_responde_404(client: TestClient) -> None:
    """Desligada, a funcao nem revela que existe."""
    resposta = client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})
    assert resposta.status_code == 404


def test_sync_traz_saldo_e_movimentos(
    client: TestClient, mercadopago_ligado: None, mercadopago_falsa: MercadoPagoFalsa
) -> None:
    _base(client)

    resumo = client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"}).json()

    assert resumo["accountsCreated"] == 1
    assert resumo["transactionsCreated"] == 2

    contas = [a for a in client.get("/api/accounts").json() if a["workspaceId"] == "wMP"]
    assert contas[0]["externalId"] == "mp:12345"
    # O saldo vem do Mercado Pago, NAO da soma dos lancamentos importados.
    assert contas[0]["balance"] == 1500.0

    lancamentos = {str(t["externalId"]): t for t in client.get("/api/transactions").json()}
    assert set(lancamentos) == {"m-1", "m-2"}
    assert lancamentos["m-1"]["type"] == "income"
    assert lancamentos["m-1"]["amount"] == 8500
    assert lancamentos["m-1"]["categoryId"] == "cSal"
    assert lancamentos["m-2"]["type"] == "expense"
    assert lancamentos["m-2"]["amount"] == 320.5
    assert lancamentos["m-2"]["categoryId"] == "cAli"
    assert lancamentos["m-1"]["accountId"] == contas[0]["id"]

    jobs = [j for j in client.get("/api/importJobs").json() if j["workspaceId"] == "wMP"]
    assert jobs[0]["format"] == "Mercado Pago"
    assert jobs[0]["imported"] == 2


def test_sync_de_novo_nao_duplica(
    client: TestClient, mercadopago_ligado: None, mercadopago_falsa: MercadoPagoFalsa
) -> None:
    """Idempotencia por `externalId`: sincronizar de novo atualiza o saldo, nao duplica."""
    _base(client)

    client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})
    segunda = client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"}).json()

    assert segunda["transactionsCreated"] == 0
    assert segunda["transactionsSkipped"] == 2
    assert segunda["accountsUpdated"] == 1
    assert segunda["accountsCreated"] == 0
    assert len(client.get("/api/transactions").json()) == 2


def test_sync_negado_para_quem_nao_e_dono(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, mercadopago_falsa: MercadoPagoFalsa
) -> None:
    """O ponto mais sensivel: as credenciais sao globais, entao outro usuario nao pode usar."""
    _ligar(monkeypatch)
    monkeypatch.setattr(settings, "mercadopago_owner_user_ids", "dono-1")
    monkeypatch.setattr(settings, "mercadopago_owner_emails", "")

    resposta = client.post(
        "/api/mercadopago/sync",
        json={"workspaceId": "wMP"},
        headers={"X-User-Id": "outro"},
    )

    assert resposta.status_code == 403, resposta.text


def test_sync_permitido_para_o_dono_configurado(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, mercadopago_falsa: MercadoPagoFalsa
) -> None:
    _ligar(monkeypatch)
    monkeypatch.setattr(settings, "mercadopago_owner_user_ids", "dono-1")
    monkeypatch.setattr(settings, "mercadopago_owner_emails", "")

    _base(client, headers={"X-User-Id": "dono-1"})

    resposta = client.post(
        "/api/mercadopago/sync",
        json={"workspaceId": "wMP"},
        headers={"X-User-Id": "dono-1"},
    )

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["transactionsCreated"] == 2


def test_erro_do_provedor_vira_502(
    client: TestClient, mercadopago_ligado: None, mercadopago_falsa: MercadoPagoFalsa
) -> None:
    _base(client)
    mercadopago_falsa.erro = MercadoPagoError("O Mercado Pago recusou a chamada.")

    resposta = client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})

    assert resposta.status_code == 502, resposta.text


def test_workspace_de_outro_usuario_e_recusado(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, mercadopago_falsa: MercadoPagoFalsa
) -> None:
    _ligar(monkeypatch)
    monkeypatch.setattr(settings, "mercadopago_owner_user_ids", "dono-1")
    monkeypatch.setattr(settings, "mercadopago_owner_emails", "")

    # Workspace criado para OUTRO usuario; o dono tenta sincronizar nele.
    client.post(
        "/api/workspaces",
        json={"id": "wAlheio", "name": "Alheio", "type": "personal"},
        headers={"X-User-Id": "outro"},
    )

    resposta = client.post(
        "/api/mercadopago/sync",
        json={"workspaceId": "wAlheio"},
        headers={"X-User-Id": "dono-1"},
    )

    assert resposta.status_code == 403, resposta.text

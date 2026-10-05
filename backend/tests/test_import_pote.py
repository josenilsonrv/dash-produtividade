# 🧪 [INÍCIO: TESTE - IMPORT POTE]
"""Fase 2 — o aporte/resgate do POTE do Mercado Pago vira TRANSFERENCIA das DUAS pontas.

O provedor manda a movimentacao do cofrinho como UMA linha (ponta unica: receita/despesa) e o app
nao sabe para onde o dinheiro foi. Quando o dono diz QUAL conta e' o pote (`contaPoteId` no `/sync`),
o lancamento passa a ser `transfer` — `saldo -> pote` no APORTE e `pote -> saldo` no RESGATE — e o
SALDO das DUAS contas reflete a movimentacao (o dinheiro so' mudou de lugar, §60).
"""
from __future__ import annotations

from typing import Any

from fastapi.testclient import TestClient

from backend.app.domain import mercadopago
from backend.tests.test_mercadopago import (  # noqa: F401 - fixtures/helpers do MP
    MercadoPagoFalsa,
    _base,
    _conta_mp,
    mercadopago_falsa,
    mercadopago_ligado,
)


# 🧪 [INÍCIO: TESTE - IMPORT POTE - PAGAMENTO DE POTE]
def _pagamento_de_pote(
    pagamento_id: int, origem: str, destino: str, valor: float
) -> dict[str, Any]:
    """Pagamento `partition_transfer` entre o SALDO e um POTE do MESMO titular (o dono, id 12345)."""
    return {
        "id": pagamento_id,
        "transaction_amount": valor,
        "date_created": "2026-07-10T00:00:00.000-03:00",
        "status": "approved",
        "operation_type": "partition_transfer",
        "payment_type_id": "account_money",
        "payer": {"id": 12345},
        "collector_id": 12345,
        "amounts": {
            "payer": {"transaction_source": {"sources": [{"partitions": [{"partition": origem}]}]}},
            "collector": {"transaction_destination": {"fund_partition": destino}},
        },
    }
# 🧪 [FIM: TESTE - IMPORT POTE - PAGAMENTO DE POTE]


# 🧪 [INÍCIO: TESTE - IMPORT POTE - DOMINIO]
def test_virar_transferencia_de_pote() -> None:
    """A funcao pura monta as pontas: APORTE `saldo -> pote`, RESGATE `pote -> saldo`."""
    aporte = _pagamento_de_pote(90, "available", "available_for_pots", 100)
    resgate = _pagamento_de_pote(91, "available_for_pots", "available", 40)

    item: dict[str, Any] = {"type": "expense", "accountId": "accMP", "toAccountId": None}
    mercadopago.virar_transferencia_de_pote(item, aporte, "accPote")
    assert item["type"] == "transfer"
    assert item["accountId"] == "accMP"
    assert item["toAccountId"] == "accPote"

    item = {"type": "income", "accountId": "accMP", "toAccountId": None}
    mercadopago.virar_transferencia_de_pote(item, resgate, "accPote")
    assert item["type"] == "transfer"
    assert item["accountId"] == "accPote"
    assert item["toAccountId"] == "accMP"

    # Sem a conta do pote, NADA muda: segue a ponta unica (receita/despesa).
    intacto: dict[str, Any] = {"type": "expense", "accountId": "accMP", "toAccountId": None}
    assert mercadopago.virar_transferencia_de_pote(intacto, aporte, "") == intacto
    assert intacto["type"] == "expense"
# 🧪 [FIM: TESTE - IMPORT POTE - DOMINIO]


# 🧪 [INÍCIO: TESTE - IMPORT POTE - CRIAR POTE]
def _criar_pote(client: TestClient, account_id: str = "accPote") -> dict[str, Any]:
    """Conta de INVESTIMENTO que representa o cofrinho (o pote) no workspace."""
    return client.post(
        "/api/accounts",
        json={
            "id": account_id,
            "workspaceId": "wMP",
            "name": "Reserva",
            "type": "investment",
        },
    ).json()
# 🧪 [FIM: TESTE - IMPORT POTE - CRIAR POTE]


# 🧪 [INÍCIO: TESTE - IMPORT POTE - SYNC DAS DUAS PONTAS]
def test_sync_de_pote_atualiza_o_saldo_das_duas_contas(
    client: TestClient,
    mercadopago_ligado: None,
    mercadopago_falsa: MercadoPagoFalsa,
) -> None:
    """Com `contaPoteId`, o APORTE vira transferencia: DEBITA o saldo e CREDITA o pote."""
    _base(client)
    pote = _criar_pote(client)
    mercadopago_falsa.pagamentos.append(
        _pagamento_de_pote(90, "available", "available_for_pots", 100)
    )

    resposta = client.post(
        "/api/mercadopago/sync",
        json={"workspaceId": "wMP", "contaPoteId": pote["id"]},
    )
    assert resposta.status_code == 200, resposta.text

    conta_mp = _conta_mp(client)
    lancamento = next(
        t for t in client.get("/api/transactions").json() if t["externalId"] == "mp-90"
    )
    assert lancamento["type"] == "transfer"
    assert lancamento["accountId"] == conta_mp["id"]
    assert lancamento["toAccountId"] == pote["id"]

    contas = {a["id"]: a for a in client.get("/api/accounts").json()}
    # O pote RECEBEU o aporte; a conta do provedor o DESCONTOU (saldo recalculado pelo sync).
    assert contas[pote["id"]]["balance"] == 100.0
    assert contas[conta_mp["id"]]["balance"] == 9079.5  # 8500 - 320,5 + 1000 - 100


def test_sync_de_pote_resgate_volta_do_pote_para_o_saldo(
    client: TestClient,
    mercadopago_ligado: None,
    mercadopago_falsa: MercadoPagoFalsa,
) -> None:
    """O RESGATE faz o caminho de volta: o pote e' a ORIGEM e a conta do provedor o DESTINO."""
    _base(client)
    pote = _criar_pote(client)
    mercadopago_falsa.pagamentos.append(
        _pagamento_de_pote(91, "available_for_pots", "available", 40)
    )

    assert client.post(
        "/api/mercadopago/sync",
        json={"workspaceId": "wMP", "contaPoteId": pote["id"]},
    ).status_code == 200

    conta_mp = _conta_mp(client)
    lancamento = next(
        t for t in client.get("/api/transactions").json() if t["externalId"] == "mp-91"
    )
    assert lancamento["type"] == "transfer"
    assert lancamento["accountId"] == pote["id"]
    assert lancamento["toAccountId"] == conta_mp["id"]

    contas = {a["id"]: a for a in client.get("/api/accounts").json()}
    assert contas[pote["id"]]["balance"] == -40.0
    assert contas[conta_mp["id"]]["balance"] == 9219.5  # 8500 - 320,5 + 1000 + 40
# 🧪 [FIM: TESTE - IMPORT POTE - SYNC DAS DUAS PONTAS]


# 🧪 [INÍCIO: TESTE - IMPORT POTE - SEM POTE E SEM DONO]
def test_sync_sem_conta_pote_mantem_a_ponta_unica(
    client: TestClient,
    mercadopago_ligado: None,
    mercadopago_falsa: MercadoPagoFalsa,
) -> None:
    """Sem `contaPoteId`, o aporte continua PONTA UNICA (receita/despesa), como antes."""
    _base(client)
    mercadopago_falsa.pagamentos.append(
        _pagamento_de_pote(90, "available", "available_for_pots", 100)
    )

    assert client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"}).status_code == 200

    lancamento = next(
        t for t in client.get("/api/transactions").json() if t["externalId"] == "mp-90"
    )
    assert lancamento["type"] == "expense"
    assert not lancamento["toAccountId"]


def test_sync_de_pote_recusa_conta_de_outro_workspace(
    client: TestClient,
    mercadopago_ligado: None,
    mercadopago_falsa: MercadoPagoFalsa,
) -> None:
    """A conta do pote tem de ser do MESMO workspace — senao 422 (nao vaza acervo)."""
    _base(client)
    client.post("/api/workspaces", json={"id": "wOutro", "name": "Outro", "type": "personal"})
    client.post(
        "/api/accounts",
        json={"id": "accAlheia", "workspaceId": "wOutro", "name": "Alheia", "type": "investment"},
    )
    mercadopago_falsa.pagamentos.append(
        _pagamento_de_pote(90, "available", "available_for_pots", 100)
    )

    resposta = client.post(
        "/api/mercadopago/sync",
        json={"workspaceId": "wMP", "contaPoteId": "accAlheia"},
    )

    assert resposta.status_code == 422
# 🧪 [FIM: TESTE - IMPORT POTE - SEM POTE E SEM DONO]
# 🧪 [FIM: TESTE - IMPORT POTE]

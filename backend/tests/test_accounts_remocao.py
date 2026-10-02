# 🧪 [INÍCIO: TESTE - ACCOUNTS REMOCAO]
"""Excluir a conta de DESTINO limpa as referencias (§47): regra e transferencias.

Sem isto, a regra de transferencia e os lancamentos seguiam apontando para um id que nao existe
mais — e cada sincronizacao que casava a regra criava um `transfer` para o destino FANTASMA: o
dinheiro saia da conta de origem e NAO entrava em lugar nenhum (o Saldo ficava errado).
"""
from __future__ import annotations

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from backend.tests.conftest import semear_saldo


# 🧪 [INÍCIO: TESTE - ACC CONTA]
def _conta(client: TestClient, account_id: str) -> None:
    resposta = client.post(
        "/api/accounts",
        json={
            "id": account_id,
            "workspaceId": "w1",
            "name": account_id,
            "institution": "Teste",
            "type": "checking",
            "color": "#0ea5e9",
            "icon": "wallet",
            "currency": "BRL",
        },
    )
    assert resposta.status_code == 201, resposta.text
# 🧪 [FIM: TESTE - ACC CONTA]


# 🧪 [INÍCIO: TESTE - EXCLUIR CONTA DE DESTINO LIMPA REFERENCIAS]
def test_excluir_conta_de_destino_limpa_regra_e_transferencias(client: TestClient) -> None:
    _conta(client, "accOrigem")
    _conta(client, "accDestino")

    regra = client.post(
        "/api/categoryRules",
        json={
            "kind": "institution",
            "pattern": "Saldo Mercado Pago",
            "type": "transfer",
            "toAccountId": "accDestino",
            "applyNow": False,
        },
    )
    assert regra.status_code == 201, regra.text
    regra_id = regra.json()["rule"]["id"]

    transferencia = client.post(
        "/api/transactions",
        json={
            "id": "t1",
            "workspaceId": "w1",
            "type": "transfer",
            "description": "Saldo Mercado Pago",
            "amount": 100,
            "date": "2026-07-01",
            "accountId": "accOrigem",
            "toAccountId": "accDestino",
            "status": "paid",
            "tags": [],
            "isFixed": False,
        },
    )
    assert transferencia.status_code == 201, transferencia.text

    resposta = client.delete("/api/accounts/accDestino")
    assert resposta.status_code == 200, resposta.text
    corpo = resposta.json()
    assert corpo["ok"] is True
    assert corpo["limpeza"] == {"categoryRules": 1, "transfers": 1}

    # A regra perdeu o destino e foi PAUSADA: nao pode mais cravar um destino que nao existe.
    regra_limpa = next(r for r in client.get("/api/categoryRules").json() if r["id"] == regra_id)
    assert regra_limpa["toAccountId"] is None
    assert regra_limpa["active"] is False

    # A transferencia deixou de apontar para o destino excluido.
    linha = client.get("/api/transactions/t1").json()
    assert linha["toAccountId"] is None
# 🧪 [FIM: TESTE - EXCLUIR CONTA DE DESTINO LIMPA REFERENCIAS]


# 🧪 [INÍCIO: TESTE - EXCLUIR CONTA RE-BASEIA O SALDO DAS CONTAS APP]
def test_excluir_conta_rebaseia_o_saldo_das_contas_app(
    client: TestClient, db_session: Session
) -> None:
    """Excluir conta RE-BASEIA o saldo das contas `app` do workspace (§Saldo).

    Remover as referencias (regra + `toAccountId`) muda o que as contas vizinhas deveriam mostrar.
    Sem o reajuste, um saldo que ja' estivesse DESALINHADO dos lancamentos — o "drift" que produziu
    um residuo orfao real de R$ -20 — continuaria mentindo. Aqui o `balance` volta a ser a soma.
    """
    _conta(client, "accFixa")
    _conta(client, "accApagar")

    receita = client.post(
        "/api/transactions",
        json={
            "id": "tFixa",
            "workspaceId": "w1",
            "type": "income",
            "description": "Receita",
            "amount": 50,
            "date": "2026-07-01",
            "accountId": "accFixa",
            "status": "paid",
            "tags": [],
            "isFixed": False,
        },
    )
    assert receita.status_code == 201, receita.text
    assert client.get("/api/accounts/accFixa").json()["balance"] == 50

    # DESALINHA de proposito: o saldo guardado (999) nao bate com os lancamentos (50).
    semear_saldo("accFixa", 999)
    assert client.get("/api/accounts/accFixa").json()["balance"] == 999

    # Excluir QUALQUER conta do workspace re-baseia as contas `app` dele.
    apagada = client.delete("/api/accounts/accApagar")
    assert apagada.status_code == 200, apagada.text
    assert apagada.json()["saldosReconciliados"] >= 1

    assert client.get("/api/accounts/accFixa").json()["balance"] == 50
# 🧪 [FIM: TESTE - EXCLUIR CONTA RE-BASEIA O SALDO DAS CONTAS APP]
# 🧪 [FIM: TESTE - ACCOUNTS REMOCAO]

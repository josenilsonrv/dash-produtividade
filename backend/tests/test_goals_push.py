# 🧪 [INÍCIO: TESTE - GOALS PUSH]
"""Metas: deposito SEM conta, previsao na resposta e lembretes/push sem duplicar.

O que este arquivo trava:

- "depositar sem levar em consideracao as contas" e valido: a meta sobe, NENHUM saldo muda e o
  lancamento vinculado nasce sem conta (o front manda o payload sem `accountId`);
- o servidor devolve `forecast` (a mesma regra da tela) em toda movimentacao;
- o lembrete sai UMA vez por meta/situacao/dia — nem o deposito nem a varredura duplicam;
- a conclusao antecipada vira aviso `success` com a chave SEM dia (fato unico);
- a inscricao de push e do dispositivo: upsert por endpoint, e sem VAPID a rota responde 503.
"""
from __future__ import annotations

from fastapi.testclient import TestClient

from backend.app.config import settings
from backend.app.domain.dates import today_iso
from backend.app.domain.goals import somar_dias
from backend.tests.conftest import semear_saldo


# 🧪 [INÍCIO: TESTE - GOALS PUSH - AJUDANTES]
def _account(client: TestClient, account_id: str, balance: float) -> None:
    resposta = client.post(
        "/api/accounts",
        json={"id": account_id, "workspaceId": "w1", "name": account_id},
    )
    assert resposta.status_code == 201, resposta.text
    semear_saldo(account_id, balance)


def _goal(client: TestClient, *, deadline: str | None = None, **over: object) -> dict:
    payload: dict[str, object] = {
        "id": "g1",
        "workspaceId": "w1",
        "name": "Reserva",
        "targetAmount": 1000,
        "currentAmount": 0,
        "deadline": deadline or somar_dias(today_iso(), 60),
        "priority": "medium",
        "icon": "target",
        "color": "#22c55e",
    }
    payload.update(over)
    resposta = client.post("/api/goals", json=payload)
    assert resposta.status_code == 201, resposta.text
    return resposta.json()
# 🧪 [FIM: TESTE - GOALS PUSH - AJUDANTES]


# 🧪 [INÍCIO: TESTE - DEPOSITO SEM CONTA]
def test_deposito_sem_conta_nao_mexe_saldo_e_nao_vincula_conta(client: TestClient) -> None:
    """A opcao "nao considerar contas" da tela: so a meta muda."""
    _account(client, "acc1", 1000)
    _goal(client)

    criado = client.post(
        "/api/goals/movements",
        json={"goalId": "g1", "type": "deposit", "amount": 100},
    )
    assert criado.status_code == 201, criado.text
    corpo = criado.json()

    assert corpo["goal"]["currentAmount"] == 100
    assert "forecast" in corpo
    assert corpo["forecast"]["depositos"] == 1
    # Nenhum saldo foi tocado: o dinheiro nao saiu de conta nenhuma.
    assert client.get("/api/accounts/acc1").json()["balance"] == 1000

    lancamentos = client.get("/api/transactions?workspaceId=w1").json()
    assert len(lancamentos) == 1
    assert lancamentos[0]["type"] == "transfer"
    assert lancamentos[0]["goalId"] == "g1"
    assert lancamentos[0]["accountId"] == ""
    assert lancamentos[0]["toAccountId"] == ""
# 🧪 [FIM: TESTE - DEPOSITO SEM CONTA]


# 🧪 [INÍCIO: TESTE - CONCLUSAO ANTECIPADA AVISA UMA VEZ]
def test_conclusao_antecipada_gera_aviso_unico_com_antecedencia(client: TestClient) -> None:
    _goal(client, deadline=somar_dias(today_iso(), 60))

    criado = client.post(
        "/api/goals/movements",
        json={"goalId": "g1", "type": "deposit", "amount": 1000, "date": today_iso()},
    )
    assert criado.status_code == 201, criado.text
    previsao = criado.json()["forecast"]
    assert previsao["situacao"] == "concluida_antecipada"
    assert previsao["diasDeAntecedencia"] == 60
    assert previsao["cor"] == "#7c3aed"

    notificacoes = client.get("/api/notifications").json()
    assert len(notificacoes) == 1
    assert notificacoes[0]["dedupeKey"] == "goal:g1:concluida_antecipada"
    assert notificacoes[0]["type"] == "success"
    assert "antes do prazo" in notificacoes[0]["message"]

    # A varredura do dia NAO repete o aviso de conclusao (fato unico).
    lembrete = client.post("/api/goals/reminders")
    assert lembrete.status_code == 200, lembrete.text
    assert lembrete.json()["notified"] == 0
    assert len(client.get("/api/notifications").json()) == 1
# 🧪 [FIM: TESTE - CONCLUSAO ANTECIPADA AVISA UMA VEZ]


# 🧪 [INÍCIO: TESTE - LEMBRETE DO DIA NAO DUPLICA]
def test_lembrete_de_atencao_deduplica_no_mesmo_dia(client: TestClient) -> None:
    _goal(client, deadline=somar_dias(today_iso(), 20))

    primeira = client.post("/api/goals/reminders")
    segunda = client.post("/api/goals/reminders")
    assert primeira.status_code == 200 and segunda.status_code == 200
    assert primeira.json()["notified"] == 1
    assert segunda.json()["notified"] == 0

    notificacoes = client.get("/api/notifications").json()
    assert len(notificacoes) == 1
    assert notificacoes[0]["dedupeKey"] == f"goal:g1:atencao:{today_iso()}"
    assert notificacoes[0]["type"] == "warning"
# 🧪 [FIM: TESTE - LEMBRETE DO DIA NAO DUPLICA]

# 🧪 [INÍCIO: TESTE - INSCRICAO DE PUSH]
def test_push_sem_vapid_responde_503(client: TestClient) -> None:
    """Sem as chaves no servidor a tela mostra "indisponivel" — e nao um erro sem explicacao."""
    assert client.get("/api/push/key").status_code == 503
    assert client.post("/api/push/test").status_code == 503


def test_push_com_vapid_entrega_a_chave_e_faz_upsert(client: TestClient, monkeypatch) -> None:
    monkeypatch.setattr(settings, "vapid_public_key", "chave-publica-teste")
    monkeypatch.setattr(settings, "vapid_private_key", "chave-privada-teste")

    assert client.get("/api/push/key").json() == {"publicKey": "chave-publica-teste"}

    assinatura = {
        "endpoint": "https://push.example/ep1",
        "keys": {"p256dh": "chave-p256dh", "auth": "segredo-auth"},
        "userAgent": "teste",
    }
    primeira = client.post("/api/push/subscriptions", json=assinatura)
    segunda = client.post("/api/push/subscriptions", json=assinatura)

    assert primeira.status_code == 201, primeira.text
    assert primeira.json()["updated"] is False
    assert segunda.status_code == 201, segunda.text
    assert segunda.json()["updated"] is True
    # O MESMO endpoint nao duplica a linha (o navegador pode reenviar depois de um F5).
    assert primeira.json()["subscription"]["id"] == segunda.json()["subscription"]["id"]

    removida = client.delete(
        "/api/push/subscriptions", params={"endpoint": assinatura["endpoint"]}
    )
    assert removida.status_code == 200
    assert removida.json() == {"ok": True, "removed": True}
    # Remover de novo nao quebra o "desligar lembretes".
    assert client.delete(
        "/api/push/subscriptions", params={"endpoint": assinatura["endpoint"]}
    ).json()["removed"] is False


def test_inscricao_incompleta_e_422(client: TestClient) -> None:
    resposta = client.post("/api/push/subscriptions", json={"endpoint": "https://push.example/x"})
    assert resposta.status_code == 422
# 🧪 [FIM: TESTE - INSCRICAO DE PUSH]
# 🧪 [FIM: TESTE - GOALS PUSH]


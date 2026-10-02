# 🧪 [INÍCIO: TESTE - SERIES_API]
"""Endpoints das séries do gráfico (§54): os NÚMEROS vêm do servidor (não da coleção no front)."""
from __future__ import annotations

from fastapi.testclient import TestClient

from backend.tests.conftest import semear_saldo


def _conta(client: TestClient) -> None:
    resposta = client.post(
        "/api/accounts",
        json={
            "id": "acc1",
            "workspaceId": "w1",
            "name": "Conta",
            "institution": "Banco",
            "type": "checking",
            "color": "#000000",
            "icon": "wallet",
            "currency": "BRL",
        },
    )
    assert resposta.status_code == 201, resposta.text
    semear_saldo("acc1", 1000)


# 🧪 [INÍCIO: TESTE - SERIES ENDPOINTS]
def test_series_monthly_e_daily(client: TestClient) -> None:
    """`/series/monthly` devolve os buckets; `/series/daily` o caixa dia a dia com o saldo do domínio."""
    _conta(client)
    # Datas no passado distante: ficam FORA da janela diária (não afetam o saldo de abertura).
    for tipo, valor, data in (("income", 500, "2020-01-05"), ("expense", 200, "2020-01-10")):
        criada = client.post(
            "/api/transactions",
            json={
                "type": tipo,
                "description": tipo,
                "amount": valor,
                "date": data,
                "workspaceId": "w1",
                "accountId": "acc1",
                "status": "paid",
                "tags": [],
            },
        )
        assert criada.status_code == 201, criada.text

    mensal = client.get("/api/analytics/series/monthly?workspaceId=w1&count=1").json()
    bucket = mensal["buckets"][0]
    assert bucket["key"] == "2020-01"
    assert (bucket["income"], bucket["expense"], bucket["cashIn"], bucket["cashOut"]) == (500, 200, 500, 200)
    # Saldo de abertura da janela (2020-01): 1300 (saldo atual) − 300 (efeito de jan/2020) = 1000.
    assert mensal["openingBalance"] == 1000

    diario = client.get("/api/analytics/series/daily?workspaceId=w1&days=5").json()
    # 15 dias passados + hoje + 5 futuros = 21 pontos. Os lançamentos de 2020 já estão no SALDO da
    # conta (o POST ajusta a conta) e ficam FORA da janela — o caixa fica no saldo corrente (1300).
    assert len(diario["points"]) == 21
    assert diario["points"][-1]["closing"] == 1300
# 🧪 [FIM: TESTE - SERIES ENDPOINTS]
# 🧪 [FIM: TESTE - SERIES_API]

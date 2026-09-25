# 🧪 [INÍCIO: TESTE - ANALYTICS]
"""F7 — analytics aditivo: paridade com a regra unica (`finance_rules` / `financeRules.ts`).

O que `docs/prompt-p3-arquitetura-lacunas.md` exige nesta fase:

- os 3 endpoints devolvem os MESMOS numeros de `monthTotals`/`totalByCategory`/`expectedTotals`
  (paridade), reusando `finance_rules`;
- autorizacao identica as demais rotas (dono/workspace);
- `admin.dashboard_summary` NAO muda (a fase e ADITIVA).

Os vetores abaixo foram gerados a partir da regra do TypeScript (mesmo padrao de
`test_calculos_parity.py`): a coluna `monthlyTotals`/`expectedTotals` e o numero que a tela
mostra, e o teste prova que a API responde o mesmo.
"""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from backend.app.domain import finance_rules as fr
from backend.app.models import Transaction, Workspace
from backend.app.routers import analytics

USUARIO = {"X-User-Id": "u1"}


# 🧪 [INÍCIO: TESTE - CRIAR]
def _criar(db: Session, **dados: object) -> dict[str, object]:
    """Insere um lancamento no workspace `w1` e devolve os campos que a regra enxerga."""
    base: dict[str, object] = {
        "id": dados.get("id", "t"),
        "workspaceId": "w1",
        "type": "expense",
        "description": "teste",
        "amount": 0,
        "date": "2026-09-01",
        "categoryId": "c1",
        "accountId": "a1",
        "status": "paid",
        "cardId": None,
    }
    base.update(dados)
    db.add(Transaction(**base))
    return base


@pytest.fixture
# 🧪 [FIM: TESTE - CRIAR]
# 🧪 [INÍCIO: TESTE - CENARIO]
def cenario(db_session: Session) -> list[dict[str, object]]:
    """Workspace do dono + outro dono, e um historico de dois meses (set/2026 e ago/2026)."""
    db_session.add_all(
        [
            Workspace(id="w1", name="Pessoal", type="personal", userId="u1"),
            Workspace(id="w2", name="Outro", type="personal", userId="u2"),
        ]
    )
    linhas = [
        _criar(db_session, id="t1", type="income", status="paid", amount=1000, date="2026-09-05", categoryId="c1"),
        _criar(db_session, id="t2", type="expense", status="paid", amount=100, date="2026-09-06", categoryId="c1"),
        # Compra de CARTAO pendente: despesa por competencia.
        _criar(db_session, id="t3", type="expense", status="pending", amount=200, date="2026-09-07", categoryId="c2", cardId="card1"),
        _criar(db_session, id="t4", type="expense", status="pending", amount=999, date="2026-09-08", categoryId="c2"),
        _criar(db_session, id="t5", type="expense", status="cancelled", amount=999, date="2026-09-09", categoryId="c1"),
        _criar(db_session, id="t6", type="transfer", status="paid", amount=50, date="2026-09-10"),
        _criar(db_session, id="t7", type="expense", status="paid", amount=50, date="2026-08-15", categoryId="c1"),
    ]
    db_session.commit()
    return linhas


# ============ /monthly ============
# 🧪 [FIM: TESTE - CENARIO]


# 🧪 [INÍCIO: TESTE - TEST MONTHLY PARIDADE COM OS TOTAIS DO CONTR]
def test_monthly_paridade_com_os_totais_do_contrato(
    client: TestClient, cenario: list[dict[str, object]]
) -> None:
    resposta = client.get("/api/analytics/monthly?workspaceId=w1&months=3", headers=USUARIO)
    assert resposta.status_code == 200, resposta.text
    por_mes = {item["month"]: item for item in resposta.json()}

    assert list(por_mes) == ["2026-07", "2026-08", "2026-09"]

    # O esperado vem da MESMA regra (finance_rules.totais) sobre os lancamentos de cada mes.
    for chave, do_mes in (
        ("2026-07", []),
        ("2026-08", [linha for linha in cenario if str(linha["date"]).startswith("2026-08")]),
        ("2026-09", [linha for linha in cenario if str(linha["date"]).startswith("2026-09")]),
    ):
        esperado = fr.totais(do_mes)
        assert por_mes[chave]["income"] == esperado["receitas"]
        assert por_mes[chave]["expense"] == esperado["despesas"]
        assert por_mes[chave]["net"] == esperado["saldo"]

    # Setembro pelos numeros que a tela mostra (vetor do TypeScript): 1000 - (100 + 200).
    assert por_mes["2026-09"] == {"month": "2026-09", "income": 1000, "expense": 300, "net": 700}
# 🧪 [FIM: TESTE - TEST MONTHLY PARIDADE COM OS TOTAIS DO CONTR]


# 🧪 [INÍCIO: TESTE - TEST MONTHLY ANCORA NO MES COM DADOS]
def test_monthly_ancora_no_mes_com_dados(client: TestClient, cenario: list[dict[str, object]]) -> None:
    """Sem lancamento no mes corrente, a janela termina no ULTIMO mes com movimento."""
    resposta = client.get("/api/analytics/monthly?workspaceId=w1&months=1", headers=USUARIO)
    assert resposta.status_code == 200, resposta.text
    assert [item["month"] for item in resposta.json()] == ["2026-09"]


# ============ /by-category ============
# 🧪 [FIM: TESTE - TEST MONTHLY ANCORA NO MES COM DADOS]


# 🧪 [INÍCIO: TESTE - TEST BY CATEGORY PARIDADE COM TOTAL BY CATEG]
def test_by_category_paridade_com_total_by_category(
    client: TestClient, cenario: list[dict[str, object]]
) -> None:
    resposta = client.get("/api/analytics/by-category?workspaceId=w1&type=expense", headers=USUARIO)
    assert resposta.status_code == 200, resposta.text
    por_categoria = {item["categoryId"]: item["total"] for item in resposta.json()}

    # Espelho do `totalByCategory(transactions, categoryId, type)` do frontend.
    for categoria in ("c1", "c2"):
        esperado = sum(
            float(linha["amount"])
            for linha in cenario
            if linha["categoryId"] == categoria and fr.conta_como_despesa(linha)
        )
        assert por_categoria.get(categoria, 0) == esperado

    assert por_categoria["c1"] == 150  # 100 pago + 50 de agosto
    assert por_categoria["c2"] == 200  # so a compra de cartao (a pendente sem cartao e previsto)
# 🧪 [FIM: TESTE - TEST BY CATEGORY PARIDADE COM TOTAL BY CATEG]


# 🧪 [INÍCIO: TESTE - TEST BY CATEGORY FILTRA POR PERIODO E TIPO]
def test_by_category_filtra_por_periodo_e_tipo(client: TestClient, cenario: list[dict[str, object]]) -> None:
    so_setembro = client.get(
        "/api/analytics/by-category?workspaceId=w1&type=expense&from=2026-09-01&to=2026-09-30",
        headers=USUARIO,
    ).json()
    assert {item["categoryId"]: item["total"] for item in so_setembro} == {"c1": 100, "c2": 200}

    receitas = client.get("/api/analytics/by-category?workspaceId=w1&type=income", headers=USUARIO).json()
    assert receitas == [{"categoryId": "c1", "total": 1000}]
# 🧪 [FIM: TESTE - TEST BY CATEGORY FILTRA POR PERIODO E TIPO]


# 🧪 [INÍCIO: TESTE - TEST BY CATEGORY RECUSA TIPO INVALIDO]
def test_by_category_recusa_tipo_invalido(client: TestClient, cenario: list[dict[str, object]]) -> None:
    resposta = client.get("/api/analytics/by-category?workspaceId=w1&type=transfer", headers=USUARIO)
    assert resposta.status_code == 422, resposta.text


# ============ /previsto ============
# 🧪 [FIM: TESTE - TEST BY CATEGORY RECUSA TIPO INVALIDO]


# 🧪 [INÍCIO: TESTE - TEST PREVISTO PARIDADE COM EXPECTED TOTALS]
def test_previsto_paridade_com_expected_totals(
    client: TestClient, cenario: list[dict[str, object]]
) -> None:
    resposta = client.get("/api/analytics/previsto?workspaceId=w1&month=2026-09", headers=USUARIO)
    assert resposta.status_code == 200, resposta.text

    esperados = [linha for linha in cenario if fr.e_previsto(linha)]
    esquerda = sum(float(linha["amount"]) for linha in esperados if linha["type"] == "income")
    direita = sum(float(linha["amount"]) for linha in esperados if linha["type"] == "expense")

    assert resposta.json() == {"income": esquerda, "expense": direita, "net": esquerda - direita}
    # So a pendente SEM cartao entra (t4=999); a compra de cartao (t3) e a transferencia ficam fora.
    assert resposta.json() == {"income": 0, "expense": 999, "net": -999}


# ============ autorizacao ============
# 🧪 [FIM: TESTE - TEST PREVISTO PARIDADE COM EXPECTED TOTALS]


# 🧪 [INÍCIO: TESTE - TEST WORKSPACE DE OUTRO DONO RESPONDE 403]
def test_workspace_de_outro_dono_responde_403(client: TestClient, cenario: list[dict[str, object]]) -> None:
    for caminho in (
        "/api/analytics/monthly?workspaceId=w2",
        "/api/analytics/by-category?workspaceId=w2",
        "/api/analytics/previsto?workspaceId=w2",
    ):
        resposta = client.get(caminho, headers=USUARIO)
        assert resposta.status_code == 403, (caminho, resposta.text)
# 🧪 [FIM: TESTE - TEST WORKSPACE DE OUTRO DONO RESPONDE 403]


# 🧪 [INÍCIO: TESTE - TEST SEM WORKSPACE LE APENAS OS DO DONO]
def test_sem_workspace_le_apenas_os_do_dono(client: TestClient, cenario: list[dict[str, object]]) -> None:
    """Sem `workspaceId`, o escopo e o do dono — o dado de `u2` nunca entra."""
    resposta = client.get("/api/analytics/monthly?months=3", headers=USUARIO)
    assert resposta.status_code == 200, resposta.text
    setembro = resposta.json()[-1]
    assert setembro == {"month": "2026-09", "income": 1000, "expense": 300, "net": 700}


# ============ regras puras ============
# 🧪 [FIM: TESTE - TEST SEM WORKSPACE LE APENAS OS DO DONO]


# 🧪 [INÍCIO: TESTE - TEST DESLOCAR MES ATRAVESSA VIRADA DE ANO]
def test_deslocar_mes_atravessa_virada_de_ano() -> None:
    assert analytics.deslocar_mes("2026-01", -1) == "2025-12"
    assert analytics.deslocar_mes("2026-12", 1) == "2027-01"
    assert analytics.deslocar_mes("2026-09", 0) == "2026-09"
# 🧪 [FIM: TESTE - TEST DESLOCAR MES ATRAVESSA VIRADA DE ANO]


# 🧪 [INÍCIO: TESTE - TEST MES ANCORA PRIORIZA O ULTIMO MES REALIZ]
def test_mes_ancora_prioriza_o_ultimo_mes_realizado() -> None:
    realizado = {"type": "expense", "status": "paid", "amount": 1, "date": "2026-05-10"}
    previsto = {"type": "expense", "status": "pending", "amount": 1, "date": "2026-09-10"}
    assert analytics.mes_ancora([realizado, previsto]) == "2026-05"
    assert analytics.mes_ancora([]) == analytics.mes_atual()
# 🧪 [FIM: TESTE - TEST MES ANCORA PRIORIZA O ULTIMO MES REALIZ]

# 🧪 [FIM: TESTE - ANALYTICS]

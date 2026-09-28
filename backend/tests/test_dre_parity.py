# 🧪 [INÍCIO: TESTE - DRE_PARITY]
"""Paridade da DRE com `src/lib/dre.ts` (§F2 do plano backend-fonte-unica).

Os vetores foram GERADOS NO NODE (rodando o `buildDre` do frontend sobre o MESMO dataset) e sao
conferidos contra o dono no servidor (`backend/app/domain/dre.py`) — mesmo padrao dos outros
`*_parity.py`: sem paridade, nao entra.

Dataset (15 lancamentos, 2026-09): receita, receita FINANCEIRA, custo variavel, despesa fixa,
imposto, pendente sem cartao, compra de CARTAO pendente (competencia), cancelada, transferencia
(neutra), categoria INEXISTENTE, sem categoria, atrasada, imposto com centro, despesa fixa com
centro inexistente e um lancamento de OUTRO mes.
"""
from __future__ import annotations

from typing import Any

from fastapi.testclient import TestClient

from backend.app.domain.dre import build_dre


# 🧪 [INÍCIO: TESTE - DATASET DA PARIDADE]
CATEGORIAS: list[dict[str, Any]] = [
    {"id": "c1", "name": "Impostos", "categoryKey": "impostos"},
    {"id": "c2", "name": "Mercado", "categoryKey": "mercado"},
    {"id": "c3", "name": "Aluguel", "categoryKey": "aluguel"},
    {"id": "c4", "name": "Rendimentos", "categoryKey": "rendimentos"},
    {"id": "c5", "name": "Vendas", "categoryKey": "vendas"},
]

CENTROS: list[dict[str, Any]] = [{"id": "cc1", "name": "Loja 1"}, {"id": "cc2", "name": "Loja 2"}]


def _tx(**campos: Any) -> dict[str, Any]:
    base: dict[str, Any] = {"amount": 0, "date": "2026-09-10", "status": "paid"}
    base.update(campos)
    return base


LANCAMENTOS: list[dict[str, Any]] = [
    _tx(id="t1", type="income", amount=10000, categoryId="c5"),
    _tx(id="t2", type="income", amount=500, categoryId="c4"),
    _tx(id="t3", type="expense", amount=1000, categoryId="c2", costCenterId="cc1"),
    _tx(id="t4", type="expense", amount=800, categoryId="c3", isFixed=True, costCenterId="cc2"),
    _tx(id="t5", type="expense", amount=200, categoryId="c1", costCenterId="cc1"),
    _tx(id="t6", type="expense", amount=300, status="pending"),
    _tx(id="t7", type="expense", amount=400, status="pending", cardId="card1", categoryId="c2", costCenterId="cc2"),
    _tx(id="t8", type="expense", amount=900, status="cancelled", categoryId="c2"),
    _tx(id="t9", type="transfer", amount=50),
    _tx(id="t10", type="income", amount=700, categoryId="cNaoExiste"),
    _tx(id="t11", type="expense", amount=100),
    _tx(id="t12", type="income", amount=999, status="overdue", categoryId="c5"),
    _tx(id="t13", type="expense", amount=150, categoryId="c1", costCenterId="cc1"),
    _tx(id="t14", type="expense", amount=60, categoryId="c3", isFixed=True, costCenterId="ccInexistente"),
    _tx(id="t15", type="expense", amount=5000, date="2026-08-10", categoryId="c2"),
]

# Saida do `buildDre` (Node) para 2026-09, na ordem das linhas.
LINHAS_SETEMBRO = [
    ("Receita Bruta", 10700),
    ("(-) Deduções e impostos", -350),
    ("= Receita Líquida", 10350),
    ("(-) Custos (variáveis)", -1500),
    ("= Lucro Bruto", 8850),
    ("(-) Custos Operacionais (fixos)", -860),
    ("= Resultado Operacional", 7990),
    ("(+/-) Resultado Financeiro", 500),
    ("= Resultado Líquido", 8490),
]

TOTAIS_SETEMBRO = {
    "grossRevenue": 10700,
    "deductions": 350,
    "netRevenue": 10350,
    "costs": 1500,
    "grossProfit": 8850,
    "operatingExpenses": 860,
    "operatingResult": 7990,
    "financialIncome": 500,
    "netResult": 8490,
}

CENTROS_SETEMBRO = [
    {"costCenterId": "cc1", "name": "Loja 1", "expenses": 1350},
    {"costCenterId": "cc2", "name": "Loja 2", "expenses": 1200},
    {"costCenterId": "ccInexistente", "name": "Centro removido", "expenses": 60},
]
# 🧪 [FIM: TESTE - DATASET DA PARIDADE]


# 🧪 [INÍCIO: TESTE - PARIDADE COM O NODE]
def test_totais_batem_com_o_node() -> None:
    resultado = build_dre("2026-09", LANCAMENTOS, CATEGORIAS, CENTROS)
    assert resultado["totals"] == TOTAIS_SETEMBRO
    assert resultado["netResult"] == 8490
    assert resultado["month"] == "2026-09"
    assert resultado["hasData"] is True


def test_linhas_batem_com_o_node() -> None:
    resultado = build_dre("2026-09", LANCAMENTOS, CATEGORIAS, CENTROS)
    assert [(linha["label"], linha["value"]) for linha in resultado["lines"]] == LINHAS_SETEMBRO
    # A ultima linha e o resultado (destaque + `final`), como na tela.
    assert resultado["lines"][-1]["final"] is True
    assert resultado["lines"][-1]["value"] == resultado["netResult"]


def test_centros_de_custo_batem_com_o_node() -> None:
    """Rateio GERENCIAL (§49): so despesas com centro, da maior para a menor."""
    resultado = build_dre("2026-09", LANCAMENTOS, CATEGORIAS, CENTROS)
    assert resultado["costCenters"] == CENTROS_SETEMBRO


def test_mes_sem_lancamento_nao_tem_dado() -> None:
    resultado = build_dre("2026-12", LANCAMENTOS, CATEGORIAS, CENTROS)
    assert resultado["hasData"] is False
    assert resultado["totals"] == dict.fromkeys(TOTAIS_SETEMBRO, 0)
    assert resultado["costCenters"] == []
# 🧪 [FIM: TESTE - PARIDADE COM O NODE]


# 🧪 [INÍCIO: TESTE - ROTA DRE]
def test_rota_dre_devolve_a_mesma_conta(client: TestClient) -> None:
    """`GET /api/analytics/dre` monta as entradas autorizadas e devolve a DRE do dominio."""
    client.post("/api/accounts", json={"id": "acc1", "workspaceId": "w1", "name": "Conta"})
    client.post(
        "/api/categories",
        json={"id": "cImposto", "name": "Impostos", "categoryKey": "impostos", "type": "expense"},
    )
    client.post("/api/categories", json={"id": "cVendas", "name": "Vendas", "type": "income"})
    client.post("/api/categories", json={"id": "cMercado", "name": "Mercado", "type": "expense"})
    client.post("/api/costCenters", json={"id": "cc1", "workspaceId": "w1", "name": "Loja 1"})

    def _lancamento(**campos: Any) -> None:
        payload: dict[str, Any] = {
            "type": "expense",
            "description": "Lancamento",
            "amount": 100,
            "date": "2025-01-10",
            "workspaceId": "w1",
            "accountId": "acc1",
            "status": "paid",
            # `manual`: a categoria e uma DECISAO — sem isso o servidor categorizaria pela
            # descricao (palavra-chave) e o teste mediria a categorizacao, nao a DRE.
            "categorySource": "manual",
            "tags": [],
        }
        payload.update(campos)
        resposta = client.post("/api/transactions", json=payload)
        assert resposta.status_code == 201, resposta.text

    _lancamento(type="income", amount=1000, categoryId="cVendas")
    _lancamento(amount=200, categoryId="cImposto", costCenterId="cc1")
    _lancamento(amount=300, categoryId="cMercado")

    dre = client.get("/api/analytics/dre?workspaceId=w1&month=2025-01").json()
    assert dre["month"] == "2025-01"
    assert dre["hasData"] is True
    assert dre["totals"]["grossRevenue"] == 1000
    assert dre["totals"]["deductions"] == 200  # a chave "impostos" classifica sem depender do nome
    assert dre["totals"]["costs"] == 300
    assert dre["totals"]["netRevenue"] == 800
    assert dre["totals"]["netResult"] == 500
    assert dre["costCenters"] == [{"costCenterId": "cc1", "name": "Loja 1", "expenses": 200}]

    # Sem `month`, o mes-ancora dos DADOS (mesmo criterio de `/monthly`).
    sem_mes = client.get("/api/analytics/dre?workspaceId=w1").json()
    assert sem_mes["month"] == "2025-01"
    assert sem_mes["totals"] == dre["totals"]

    # Mes sem lancamento: a tela mostra estado vazio (`hasData` falso).
    vazio = client.get("/api/analytics/dre?workspaceId=w1&month=2025-07").json()
    assert vazio["hasData"] is False
    assert vazio["netResult"] == 0
# 🧪 [FIM: TESTE - ROTA DRE]
# 🧪 [FIM: TESTE - DRE_PARITY]

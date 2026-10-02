# 🧪 [INÍCIO: TESTE - SERIES_PARITY]
"""Paridade dos buckets mensais com `src/lib/financialSeries.ts` (`monthBuckets`/`monthlyTotals`)."""
from __future__ import annotations

from typing import Any

from backend.app.domain.series import (
    mes_ancora,
    month_buckets,
    monthly_totals,
    saldo_de_abertura,
    walk_cash_series,
)


def tx(date: str, tipo: str, amount: float, **over: Any) -> dict[str, Any]:
    base: dict[str, Any] = {"date": date, "type": tipo, "amount": amount, "status": "paid"}
    base.update(over)
    return base


# 🧪 [INÍCIO: TESTE - MES ANCORA]
def test_mes_ancora_usa_movimento_realizado() -> None:
    # O mes de 2025-03 tem receita PAGA (realizada) -> ancora nele, mesmo com 2025-04 pendente.
    txs = [
        tx("2025-03-05", "income", 500),
        tx("2025-04-05", "expense", 100, status="pending"),
    ]
    assert mes_ancora(txs) == "2025-03"

    # Sem realizacao, ancora no mes mais recente QUALQUER (inclui pendente).
    assert mes_ancora([tx("2025-04-05", "expense", 100, status="pending")]) == "2025-04"

    # Sem dado nenhum: mes atual (nao inventa janela).
    from backend.app.domain.dates import get_current_month
    assert mes_ancora([]) == get_current_month()
# 🧪 [FIM: TESTE - MES ANCORA]


# 🧪 [INÍCIO: TESTE - MONTH BUCKETS]
def test_month_buckets_competencia_e_caixa() -> None:
    """Competência (cartão conta, cancelada não) × caixa (cartão/pendente fora) por mês."""
    txs = [
        tx("2025-01-10", "income", 1000),
        tx("2025-01-15", "expense", 200),
        tx("2025-02-10", "expense", 300, status="pending", cardId="card1"),
        tx("2025-02-20", "expense", 100, status="pending"),
        tx("2025-03-05", "income", 500),
        tx("2025-03-20", "expense", 400, isFixed=True),
    ]
    buckets = month_buckets(txs, 3)
    assert [b["key"] for b in buckets] == ["2025-01", "2025-02", "2025-03"]

    janeiro, fevereiro, marco = buckets
    assert (janeiro["income"], janeiro["expense"], janeiro["cashIn"], janeiro["cashOut"]) == (1000, 200, 1000, 200)
    # Cartao conta na competencia (300), a PENDENTE sem cartao NAO; caixa do mes fica zerado.
    assert (fevereiro["expense"], fevereiro["fixed"], fevereiro["cashIn"], fevereiro["cashOut"]) == (300, 0, 0, 0)
    assert (marco["income"], marco["expense"], marco["fixed"], marco["variable"]) == (500, 400, 400, 0)


def test_monthly_totals_saldo() -> None:
    txs = [
        tx("2025-03-05", "income", 500),
        tx("2025-03-20", "expense", 400, isFixed=True),
    ]
    totais = monthly_totals(txs, 1)
    assert totais == [
        {"key": "2025-03", "label": "Março 2025", "receitas": 500, "despesas": 400, "saldo": 100}
    ]


def test_saldo_de_abertura_desfaz_o_periodo() -> None:
    """Reconstrói o saldo no início da janela subtraindo o efeito de caixa DENTRO dela."""
    txs = [
        tx("2024-02-20", "income", 300),
        tx("2024-03-05", "income", 500),
        tx("2024-03-10", "expense", 200),
    ]
    # Janela desde 2024-03-01: só março (500-200=300) → 1300-300=1000.
    assert saldo_de_abertura(txs, 1300, "2024-03-01") == 1000
    # Janela desde 2024-02-01 inclui fevereiro (600) → 1300-600=700.
    assert saldo_de_abertura(txs, 1300, "2024-02-01") == 700
# 🧪 [FIM: TESTE - MONTH BUCKETS]


# 🧪 [INÍCIO: TESTE - WALK CASH SERIES]
def test_walk_cash_series_realizado_e_previsto() -> None:
    """`caixa anterior + entradas − saídas = caixa atual`; realizado=pago, previsto=vence amanhã."""
    txs = [
        tx("2025-03-10", "income", 200),
        tx("2025-03-12", "expense", 50),
        tx("2025-03-20", "expense", 100, status="pending"),
        tx("2025-03-05", "expense", 30, status="pending"),  # vencido -> cai no dia seguinte a hoje
        tx("2025-03-18", "income", 80),  # PAGO no FUTURO: nao entra no realizado da janela
    ]
    serie = walk_cash_series(txs, 1000, days=10, past_days=15, hoje="2025-03-15")

    assert serie[0]["date"] == "2025-02-28"
    # 03-10: abertura 850 (1000 - 150 de efeito entre 02-28 e hoje), entrada 200 -> 1050.
    dia10 = serie[10]
    assert (dia10["date"], dia10["realized"], dia10["opening"], dia10["inflow"], dia10["closing"]) == (
        "2025-03-10", True, 850, 200, 1050,
    )
    # 03-12: saida 50 -> 1000.
    dia12 = serie[12]
    assert (dia12["outflow"], dia12["closing"]) == (50, 1000)
    # 03-15 (hoje): sem evento -> fecha igual a abertura.
    dia15 = serie[15]
    assert (dia15["date"], dia15["realized"], dia15["closing"]) == ("2025-03-15", True, 1000)
    # 03-16: o vencido de 03-05 cai aqui (previsto) -> 970.
    dia16 = serie[16]
    assert (dia16["date"], dia16["realized"], dia16["outflow"], dia16["closing"]) == (
        "2025-03-16", False, 30, 970,
    )
    # 03-20: previsto de 100 -> 870; fecha a série em 03-25 (hoje+10) sem novos eventos.
    assert (serie[20]["outflow"], serie[20]["closing"]) == (100, 870)
    assert serie[-1]["date"] == "2025-03-25"
    assert serie[-1]["closing"] == 870
# 🧪 [FIM: TESTE - WALK CASH SERIES]
# 🧪 [FIM: TESTE - SERIES_PARITY]

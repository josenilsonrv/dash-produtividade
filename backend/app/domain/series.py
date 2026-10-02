# ⚙️ [INÍCIO: DOMÍNIO - SERIES]
"""Séries temporais do dashboard/relatórios — espelho de `src/lib/financialSeries.ts` (§54).

Dono único dos BUCKETS mensais que alimentam o `FinancialTimeSeriesChart` (competência: receita
paga, despesa por competência; caixa: `efeito_no_caixa`, cartão fora). Aqui ficam só os NÚMEROS; a
apresentação (labels/cores/séries) continua no frontend. Paridade em `test_series_parity.py`.
"""
from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any

from .dates import add_days_iso, get_current_month, month_label, shift_month, today_iso
from .finance_rules import (
    conta_como_despesa,
    conta_como_receita,
    e_previsto,
    efeito_no_caixa,
)

MESES_PADRAO = 6
MESES_MAXIMO = 24


# ⚙️ [INÍCIO: DOMÍNIO - SERIES - MES ANCORA]
def mes_ancora(transactions: Sequence[Mapping[str, Any]]) -> str:
    """Mês mais recente com movimento REALIZADO; senão o mais recente; senão o mês atual.

    Mesma âncora de `financialSeries.anchorMonth`: a janela acompanha os DADOS, não o relógio.
    """
    realizado = sorted(
        str(t.get("date") or "")[:7]
        for t in transactions
        if (conta_como_receita(t) or conta_como_despesa(t)) and str(t.get("date") or "")
    )
    if realizado:
        return realizado[-1]
    todos = sorted(
        str(t.get("date") or "")[:7] for t in transactions if str(t.get("date") or "")
    )
    return todos[-1] if todos else get_current_month()
# ⚙️ [FIM: DOMÍNIO - SERIES - MES ANCORA]


# ⚙️ [INÍCIO: DOMÍNIO - SERIES - MONTH BUCKETS]
def month_buckets(
    transactions: Sequence[Mapping[str, Any]], count: int = MESES_PADRAO
) -> list[dict[str, Any]]:
    """Últimos `count` meses (ancorados nos dados) com competência E caixa por mês.

    `income`/`expense` são de COMPETÊNCIA (a barra mostra a compra de cartão); `cashIn`/`cashOut` são
    de CAIXA (`efeito_no_caixa`). Essa separação é o que faz o gráfico de Saldo fechar.
    """
    quantidade = min(max(int(count), 1), MESES_MAXIMO)
    atual = mes_ancora(transactions)
    chaves = [shift_month(atual, -i) for i in range(quantidade - 1, -1, -1)]

    buckets: list[dict[str, Any]] = []
    for chave in chaves:
        do_mes = [t for t in transactions if str(t.get("date") or "").startswith(chave)]
        income = sum(float(t.get("amount") or 0) for t in do_mes if conta_como_receita(t))
        despesas = [t for t in do_mes if conta_como_despesa(t)]
        expense = sum(float(t.get("amount") or 0) for t in despesas)
        fixed = sum(float(t.get("amount") or 0) for t in despesas if t.get("isFixed"))
        cash_in = sum(max(efeito_no_caixa(t), 0.0) for t in do_mes)
        cash_out = sum(-min(efeito_no_caixa(t), 0.0) for t in do_mes)
        buckets.append(
            {
                "key": chave,
                "label": month_label(chave)[:3],
                "income": income,
                "expense": expense,
                "fixed": fixed,
                "variable": expense - fixed,
                "cashIn": cash_in,
                "cashOut": cash_out,
            }
        )
    return buckets
# ⚙️ [FIM: DOMÍNIO - SERIES - MONTH BUCKETS]


# ⚙️ [INÍCIO: DOMÍNIO - SERIES - MONTHLY TOTALS]
def monthly_totals(
    transactions: Sequence[Mapping[str, Any]], count: int = MESES_PADRAO
) -> list[dict[str, Any]]:
    """Espelho de `monthlyTotals`: `{key, label, receitas, despesas, saldo}` por mês."""
    return [
        {
            "key": bucket["key"],
            "label": month_label(bucket["key"]),
            "receitas": bucket["income"],
            "despesas": bucket["expense"],
            "saldo": bucket["income"] - bucket["expense"],
        }
        for bucket in month_buckets(transactions, count)
    ]
# ⚙️ [FIM: DOMÍNIO - SERIES - MONTHLY TOTALS]


# ⚙️ [INÍCIO: DOMÍNIO - SERIES - SALDO DE ABERTURA]
def saldo_de_abertura(
    transactions: Sequence[Mapping[str, Any]], saldo_contas: float, period_start: str
) -> float:
    """Saldo no INÍCIO da janela: desfaz o que já aconteceu DENTRO dela (`t.date >= period_start`).

    Espelho do `monthlyBalanceModel` (`src/lib/financialSeries.ts`): o saldo atual já contém tudo; o
    efeito de caixa a partir de `period_start` é subtraído para reconstruir o ponto de partida.
    """
    net_inside = sum(
        efeito_no_caixa(t)
        for t in transactions
        if str(t.get("date") or "") >= period_start
    )
    return saldo_contas - net_inside
# ⚙️ [FIM: DOMÍNIO - SERIES - SALDO DE ABERTURA]


# ⚙️ [INÍCIO: DOMÍNIO - SERIES - WALK CASH SERIES]
def walk_cash_series(
    transactions: Sequence[Mapping[str, Any]],
    saldo_contas: float,
    days: int,
    past_days: int = 15,
    hoje: str | None = None,
) -> list[dict[str, Any]]:
    """Percorre o caixa dia a dia — espelho de `walkCashSeries` (`src/lib/financialSeries.ts`).

    `caixa anterior + entradas − saídas = caixa atual`. REALIZADO usa só o PAGO (`efeito_no_caixa`);
    PREVISTO usa pendente/atrasado SEM cartão e SEM transferência (`e_previsto`), com vencidos caindo
    no dia seguinte. `hoje` é injetável (default `today_iso()`) só para o teste ser determinístico.
    """
    referencia = hoje or today_iso()
    inicio = add_days_iso(referencia, -past_days)

    pagos: dict[str, list[float]] = {}
    previstos: dict[str, list[float]] = {}

    def _bump(mapa: dict[str, list[float]], data: str, tipo: Any, valor: float) -> None:
        entrada = mapa.setdefault(data, [0.0, 0.0])
        if tipo == "income":
            entrada[0] += valor
        else:
            entrada[1] += valor

    for transaction in transactions:
        valor = float(transaction.get("amount") or 0)
        if efeito_no_caixa(transaction) != 0:
            _bump(pagos, str(transaction.get("date") or ""), transaction.get("type"), valor)
        elif e_previsto(transaction):
            data = str(transaction.get("date") or "")
            alvo = data if data > referencia else add_days_iso(referencia, 1)
            _bump(previstos, alvo, transaction.get("type"), valor)

    net_inside = sum(
        efeito_no_caixa(t)
        for t in transactions
        if inicio <= str(t.get("date") or "") <= referencia
    )
    running = saldo_contas - net_inside

    saida: list[dict[str, Any]] = []
    for indice in range(-past_days, days + 1):
        data = add_days_iso(referencia, indice)
        realizado = data <= referencia
        influxo, saida_valor = (pagos if realizado else previstos).get(data, [0.0, 0.0])
        opening = running
        running = opening + influxo - saida_valor
        saida.append(
            {
                "date": data,
                "label": f"{data[8:10]}/{data[5:7]}",
                "realized": realizado,
                "opening": opening,
                "inflow": influxo,
                "outflow": saida_valor,
                "closing": running,
            }
        )
    return saida
# ⚙️ [FIM: DOMÍNIO - SERIES - WALK CASH SERIES]
# ⚙️ [FIM: DOMÍNIO - SERIES]

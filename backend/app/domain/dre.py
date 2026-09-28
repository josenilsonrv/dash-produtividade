# ⚙️ [INÍCIO: DOMÍNIO - DRE]
"""DRE derivada dos lancamentos (§37) — FONTE UNICA no servidor (porte de `src/lib/dre.ts`).

Antes a DRE existia SO no frontend: nenhum relatorio/automacao gerado no servidor conseguia
reproduzir a tela (§F2 do `docs/plano-backend-fonte-unica.md`). Agora `GET /api/analytics/dre`
responde a DRE do mes e a tela so exibe; `src/lib/dre.ts` fica como **fallback offline**, e a
paridade entre os dois e travada em `backend/tests/test_dre_parity.py`.

Classificacao (deterministica e documentada — identica a do front):
- Receita Bruta ......... entradas do mes (exceto rendimentos financeiros)
- Deducoes .............. despesas de categoria de IMPOSTO/TRIBUTO sobre a receita
- Custos ................ despesas VARIAVEIS (custos diretos da operacao)
- Despesas Operacionais . despesas FIXAS (estrutura)
- Resultado Financeiro .. entradas de categoria de investimento/rendimento

Observacao: "Impostos" esta consolidado em "Deducoes" (uma unica linha) para nao contabilizar o
mesmo tributo duas vezes.

`status`/`cardId` NAO sao decididos aqui: quem diz o que conta como receita/despesa e
`domain/finance_rules.py` (`conta_como_receita`/`conta_como_despesa`, contrato §3) — nunca
reimplementado neste modulo.
"""
from __future__ import annotations

import re
from collections.abc import Callable, Iterable, Mapping, Sequence
from typing import Any

from .finance_rules import conta_como_despesa, conta_como_receita

# ⚙️ [INÍCIO: DOMÍNIO - DRE - PADROES]
# Mesmos padroes de `src/lib/dre.ts` (o `i` do JS vira `re.IGNORECASE`).
TAX_PATTERN = re.compile(
    r"imposto|tribut|\bdas\b|\bir\b|irrf|\biss\b|simples|inss|fgts|taxa",
    re.IGNORECASE,
)
FINANCIAL_PATTERN = re.compile(
    r"investiment|rendiment|dividend|juros|aplica",
    re.IGNORECASE,
)
# ⚙️ [FIM: DOMÍNIO - DRE - PADROES]


# ⚙️ [INÍCIO: DOMÍNIO - DRE - CATEGORIA HINT]
def _campo(item: Any, nome: str) -> Any:
    """Le um campo tanto de um dict (`to_dict`) quanto de uma linha ORM."""
    if isinstance(item, Mapping):
        return item.get(nome)
    return getattr(item, nome, None)


def hint_da_categoria(categories: Iterable[Any], category_id: str | None) -> str:
    """Texto que classifica a categoria: a **chave estavel** (§48) + o nome.

    A chave vem primeiro porque ela nao muda quando o usuario renomeia a categoria — sem ela,
    renomear "Impostos" para algo sem a palavra "imposto" tirava a despesa de "Deducoes" e mexia
    no resultado apresentado. Categorias sem chave (criadas pelo usuario) continuam classificando
    pelo nome, como antes.
    """
    alvo = str(category_id or "")
    for categoria in categories:
        if str(_campo(categoria, "id") or "") == alvo:
            return f"{_campo(categoria, 'categoryKey') or ''} {_campo(categoria, 'name') or ''}"
    return ""


def e_imposto(categories: Iterable[Any], transaction: Mapping[str, Any]) -> bool:
    return bool(TAX_PATTERN.search(hint_da_categoria(categories, transaction.get("categoryId"))))


def e_receita_financeira(categories: Iterable[Any], transaction: Mapping[str, Any]) -> bool:
    return bool(
        FINANCIAL_PATTERN.search(hint_da_categoria(categories, transaction.get("categoryId")))
    )
# ⚙️ [FIM: DOMÍNIO - DRE - CATEGORIA HINT]


# ⚙️ [INÍCIO: DOMÍNIO - DRE - BUILD DRE]
def _arredondar(valor: float) -> float:
    """2 casas, como todo valor monetario do dominio (evita ruido de ponto flutuante no JSON)."""
    return round(valor, 2)


def _soma_despesas(
    do_mes: Sequence[Mapping[str, Any]],
    predicado: Callable[[Mapping[str, Any]], bool],
) -> float:
    """Soma as despesas do mes conforme o predicado.

    O filtro de STATUS nao mora aqui: `conta_como_despesa` (contrato §3) decide o que e despesa —
    paga ou compra de cartao (competencia), nunca cancelada.
    """
    total = 0.0
    for transacao in do_mes:
        if conta_como_despesa(transacao) and predicado(transacao):
            total += float(transacao.get("amount") or 0)
    return total


def _nome_do_centro(centros: Sequence[Any], centro_id: str) -> str:
    for centro in centros:
        if str(_campo(centro, "id") or "") == centro_id:
            return str(_campo(centro, "name") or "Centro removido")
    return "Centro removido"


def build_dre(
    mes: str,
    transactions: Iterable[Mapping[str, Any]],
    categories: Iterable[Any],
    cost_centers: Iterable[Any] | None = None,
) -> dict[str, Any]:
    """Monta a DRE de um mes (`YYYY-MM`) — a MESMA saida de `buildDre` do frontend."""
    centros = list(cost_centers or [])
    do_mes = [
        transacao
        for transacao in transactions
        if str(transacao.get("date") or "").startswith(mes)
    ]

    financeiro = _arredondar(
        sum(
            float(t.get("amount") or 0)
            for t in do_mes
            if conta_como_receita(t) and e_receita_financeira(categories, t)
        )
    )
    receita_bruta = _arredondar(
        sum(
            float(t.get("amount") or 0)
            for t in do_mes
            if conta_como_receita(t) and not e_receita_financeira(categories, t)
        )
    )
    deducoes = _arredondar(_soma_despesas(do_mes, lambda t: e_imposto(categories, t)))
    custos = _arredondar(
        _soma_despesas(do_mes, lambda t: not e_imposto(categories, t) and not _campo(t, "isFixed"))
    )
    despesas_operacionais = _arredondar(
        _soma_despesas(do_mes, lambda t: not e_imposto(categories, t) and bool(_campo(t, "isFixed")))
    )

    receita_liquida = _arredondar(receita_bruta - deducoes)
    lucro_bruto = _arredondar(receita_liquida - custos)
    resultado_operacional = _arredondar(lucro_bruto - despesas_operacionais)
    resultado_liquido = _arredondar(resultado_operacional + financeiro)

    totals = {
        "grossRevenue": receita_bruta,
        "deductions": deducoes,
        "netRevenue": receita_liquida,
        "costs": custos,
        "grossProfit": lucro_bruto,
        "operatingExpenses": despesas_operacionais,
        "operatingResult": resultado_operacional,
        "financialIncome": financeiro,
        "netResult": resultado_liquido,
    }

    # Os rotulos e os sinais das linhas sao os mesmos do front (a tela nao calcula: so desenha).
    # A DRE e uma tela da EMPRESA: aqui nao existe "despesa", existe CUSTO (§48).
    lines = [
        {"label": "Receita Bruta", "value": receita_bruta, "bold": True, "indent": False, "highlight": False, "final": False},
        {"label": "(-) Deduções e impostos", "value": -deducoes, "bold": False, "indent": True, "highlight": False, "final": False},
        {"label": "= Receita Líquida", "value": receita_liquida, "bold": True, "indent": False, "highlight": True, "final": False},
        {"label": "(-) Custos (variáveis)", "value": -custos, "bold": False, "indent": True, "highlight": False, "final": False},
        {"label": "= Lucro Bruto", "value": lucro_bruto, "bold": True, "indent": False, "highlight": True, "final": False},
        {"label": "(-) Custos Operacionais (fixos)", "value": -despesas_operacionais, "bold": False, "indent": True, "highlight": False, "final": False},
        {"label": "= Resultado Operacional", "value": resultado_operacional, "bold": True, "indent": False, "highlight": True, "final": False},
        {"label": "(+/-) Resultado Financeiro", "value": financeiro, "bold": False, "indent": True, "highlight": False, "final": False},
        {"label": "= Resultado Líquido", "value": resultado_liquido, "bold": True, "indent": False, "highlight": True, "final": True},
    ]

    # Rateio GERENCIAL das despesas por centro de custo (§49): nao entra em nenhuma linha do
    # resultado — serve para responder "onde o custo foi consumido". Sem centro, fica fora.
    por_centro: dict[str, float] = {}
    for transacao in do_mes:
        if not conta_como_despesa(transacao):
            continue
        centro_id = transacao.get("costCenterId")
        if not centro_id:
            continue
        por_centro[str(centro_id)] = por_centro.get(str(centro_id), 0.0) + float(
            transacao.get("amount") or 0
        )

    cost_center_lines = [
        {
            "costCenterId": centro_id,
            "name": _nome_do_centro(centros, centro_id),
            "expenses": _arredondar(despesas),
        }
        for centro_id, despesas in por_centro.items()
    ]
    cost_center_lines.sort(key=lambda linha: linha["expenses"], reverse=True)

    return {
        "month": mes,
        "lines": lines,
        "netResult": resultado_liquido,
        # Falso quando nao ha nenhum lancamento no periodo (a tela mostra estado vazio).
        "hasData": len(do_mes) > 0,
        "totals": totals,
        "costCenters": cost_center_lines,
    }
# ⚙️ [FIM: DOMÍNIO - DRE - BUILD DRE]
# ⚙️ [FIM: DOMÍNIO - DRE]

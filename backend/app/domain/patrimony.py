# ⚙️ [INÍCIO: DOMÍNIO - PATRIMONY]
"""PATRIMONIO (§22): Ativos - Passivos = Patrimonio Liquido (porte de `src/lib/patrimony.ts`).

Bancos e Investimentos sao DERIVADOS das contas/carteira — nao sao digitados de novo, para nao
existir duas fontes do mesmo numero (§54). Os passivos incluem a fatura aberta dos cartoes quando
informada.

FRONTEIRA com o Saldo (§Saldo): `bankTotal` e a riqueza (TODAS as contas); `checkingTotal` e o
Saldo (so contas correntes, dono: `balances.saldo_das_contas_correntes`). Sao numeros diferentes de
proposito.
"""
from __future__ import annotations

from collections.abc import Iterable, Mapping
from typing import Any

from .balances import saldo_das_contas_correntes


# ⚙️ [INÍCIO: DOMÍNIO - PATRIMONY - CAMPO]
def _campo(item: Any, nome: str) -> Any:
    """Le um campo tanto de um dict (`to_dict`) quanto de uma linha ORM."""
    if isinstance(item, Mapping):
        return item.get(nome)
    return getattr(item, nome, None)
# ⚙️ [FIM: DOMÍNIO - PATRIMONY - CAMPO]


# ⚙️ [INÍCIO: DOMÍNIO - PATRIMONY - PATRIMONIO LIQUIDO]
# Categorias de item que JA estao representadas por contas/carteira (nao somar duas vezes).
CATEGORIAS_DERIVADAS = ("bank", "investment")


def patrimonio_liquido(
    accounts: Iterable[Any],
    investments: Iterable[Any],
    items: Iterable[Any],
    card_debt: float = 0.0,
) -> dict[str, float]:
    """Monta o retrato do patrimonio — a MESMA saida de `buildPatrimony` do frontend."""
    contas = list(accounts)
    carteira = list(investments)
    itens = list(items)

    bank_total = round(sum(float(_campo(conta, "balance") or 0) for conta in contas), 2)
    investment_total = round(sum(float(_campo(inv, "currentValue") or 0) for inv in carteira), 2)
    manual_assets = round(
        sum(
            float(_campo(item, "amount") or 0)
            for item in itens
            if _campo(item, "kind") == "asset" and _campo(item, "category") not in CATEGORIAS_DERIVADAS
        ),
        2,
    )
    liabilities = round(
        sum(float(_campo(item, "amount") or 0) for item in itens if _campo(item, "kind") == "liability")
        + float(card_debt or 0),
        2,
    )

    assets = round(bank_total + investment_total + manual_assets, 2)
    return {
        "bankTotal": bank_total,
        # O Saldo (so conta corrente) vem do dono do calculo (§F1) — nunca somado aqui na mao.
        "checkingTotal": saldo_das_contas_correntes(contas),
        "investmentTotal": investment_total,
        "manualAssets": manual_assets,
        "cardDebt": round(float(card_debt or 0), 2),
        "assets": assets,
        "liabilities": liabilities,
        "net": round(assets - liabilities, 2),
    }
# ⚙️ [FIM: DOMÍNIO - PATRIMONY - PATRIMONIO LIQUIDO]
# ⚙️ [FIM: DOMÍNIO - PATRIMONY]

# ⚙️ [INÍCIO: DOMÍNIO - PATRIMONY]
"""PATRIMONIO (§22): Ativos - Passivos = Patrimonio Liquido (porte de `src/lib/patrimony.ts`).

O Patrimonio considera APENAS o que e' investimento/patrimonio: a carteira de investimentos e os
itens manuais (bens). As CONTAS nao entram — o dinheiro do dia a dia e' o Saldo (§Saldo), que tem
dono proprio (`balances.saldo_das_contas_correntes`); soma-lo aqui misturaria os dois numeros.

`bankTotal` (todas as contas) e `checkingTotal` (so as correntes = Saldo) continuam no retrato
como INFORMACAO, mas NAO entram nos `assets`. Os passivos incluem a fatura aberta dos cartoes
quando informada.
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

# Tipo de CONTA que entra no Patrimonio (§22): a conta que o USUARIO categorizou como
# "Investimento". As demais contas (corrente, poupanca, carteira, dinheiro) ficam de fora — o
# dinheiro do dia a dia e' o Saldo (§Saldo), e misturar os dois faria o mesmo valor contar duas
# vezes. Assim tudo no Patrimonio tem RASTRO: o valor vive numa conta e os lancamentos o movem.
TIPO_CONTA_INVESTIMENTO = "investment"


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
    # ATIVO do Patrimonio: as contas do tipo INVESTIMENTO (categorizadas pelo usuario). As demais
    # contas ficam so como informacao (`bankTotal`/`checkingTotal`).
    investment_accounts = round(
        sum(
            float(_campo(conta, "balance") or 0)
            for conta in contas
            if _campo(conta, "type") == TIPO_CONTA_INVESTIMENTO
        ),
        2,
    )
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

    # ATIVOS do Patrimonio (§22): so as CONTAS de investimento + bens/itens manuais. As demais
    # contas ficam FORA (o dinheiro do dia a dia e' o Saldo, §Saldo) e a carteira de investimentos
    # tambem (ela nao e' uma conta — entra so como informacao).
    assets = round(investment_accounts + manual_assets, 2)
    return {
        "bankTotal": bank_total,
        # O Saldo (so conta corrente) vem do dono do calculo (§F1) — nunca somado aqui na mao.
        "checkingTotal": saldo_das_contas_correntes(contas),
        "investmentAccounts": investment_accounts,
        "investmentTotal": investment_total,
        "manualAssets": manual_assets,
        "cardDebt": round(float(card_debt or 0), 2),
        "assets": assets,
        "liabilities": liabilities,
        "net": round(assets - liabilities, 2),
    }
# ⚙️ [FIM: DOMÍNIO - PATRIMONY - PATRIMONIO LIQUIDO]
# ⚙️ [FIM: DOMÍNIO - PATRIMONY]

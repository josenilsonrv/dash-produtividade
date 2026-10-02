# 🧪 [INÍCIO: TESTE - PATRIMONY_PARITY]
"""Paridade do PATRIMONIO LIQUIDO e da MOVIMENTACAO DE PATRIMONIO com o frontend (§22 / §F3).

Vetores gerados no NODE (rodando `buildPatrimony` e `movimentacaoPatrimonioDoMes` sobre o mesmo
dataset) e conferidos contra os donos no servidor: `domain/patrimony.py` e
`domain/patrimony_movements.py`.
"""
from __future__ import annotations

from types import SimpleNamespace
from typing import Any

from backend.app.domain.patrimony import patrimonio_liquido
from backend.app.domain.patrimony_movements import movimentacao_do_mes, tipo_da_movimentacao


# 🧪 [INÍCIO: TESTE - DATASET DO PATRIMONIO]
CONTAS: list[dict[str, Any]] = [
    {"id": "corrente", "type": "checking", "balance": 4000},
    {"id": "poupanca", "type": "savings", "balance": 1000},
    {"id": "carteira", "type": "digital", "balance": 250},
    # A UNICA conta que entra no Patrimonio (§22): categorizada como investimento pelo usuario.
    {"id": "cofrinho", "type": "investment", "balance": 800},
]

INVESTIMENTOS: list[dict[str, Any]] = [{"id": "inv1", "amount": 2500, "currentValue": 3000}]

ITENS: list[dict[str, Any]] = [
    {"id": "i1", "kind": "asset", "category": "property", "amount": 500000},
    {"id": "i2", "kind": "asset", "category": "bank", "amount": 999},
    {"id": "i3", "kind": "asset", "category": "investment", "amount": 777},
    {"id": "i4", "kind": "liability", "category": "loan", "amount": 12000},
]

PATRIMONIO_DO_NODE = {
    "bankTotal": 6050,
    "checkingTotal": 4000,
    "investmentAccounts": 800,
    "investmentTotal": 3000,
    "manualAssets": 500000,
    "cardDebt": 700,
    "assets": 500800,
    "liabilities": 12700,
    "net": 488100,
}
# 🧪 [FIM: TESTE - DATASET DO PATRIMONIO]


# 🧪 [INÍCIO: TESTE - PATRIMONIO LIQUIDO]
def test_patrimonio_liquido_bate_com_o_node() -> None:
    assert patrimonio_liquido(CONTAS, INVESTIMENTOS, ITENS, 700) == PATRIMONIO_DO_NODE


def test_ativos_manuais_ignoram_categorias_derivadas() -> None:
    """Item de categoria `bank`/`investment` ja esta nas contas/carteira: nao soma duas vezes."""
    manuais = patrimonio_liquido([], [], ITENS)["manualAssets"]
    assert manuais == 500000  # so o imovel; os itens 999 e 777 ficam fora


def test_saldo_vem_do_dono_do_calculo() -> None:
    """`checkingTotal` e o SALDO (so conta corrente) — nunca somado aqui na mao (§F1)."""
    retrato = patrimonio_liquido(CONTAS, [], [])
    assert retrato["checkingTotal"] == 4000
    assert retrato["bankTotal"] == 6050  # informacao: TODAS as contas


def test_conta_que_nao_e_de_investimento_nao_entra_no_ativo() -> None:
    """§22: so as contas do tipo `investment` viram ativo — o resto e' o Saldo (informacao)."""
    retrato = patrimonio_liquido(CONTAS, [], [])
    assert retrato["investmentAccounts"] == 800
    assert retrato["assets"] == 800  # corrente/poupanca/carteira ficam de fora
    assert retrato["net"] == 800


def test_carteira_de_investimentos_nao_e_ativo() -> None:
    """A carteira da tela Investimentos e' INFORMACAO: o ativo e' a CONTA de investimento."""
    retrato = patrimonio_liquido(CONTAS, INVESTIMENTOS, [])
    assert retrato["investmentTotal"] == 3000
    assert retrato["assets"] == 800  # a carteira nao entra


def test_patrimonio_aceita_linha_orm() -> None:
    """A funcao serve para a resposta (`to_dict`) e para a linha do banco."""
    contas = [SimpleNamespace(id="a", type="investment", balance=300)]
    investimentos = [SimpleNamespace(id="i", currentValue=100)]
    itens = [SimpleNamespace(id="p", kind="liability", category="loan", amount=50)]
    retrato = patrimonio_liquido(contas, investimentos, itens, 25)
    assert retrato["investmentAccounts"] == 300
    assert retrato["investmentTotal"] == 100  # informacao
    assert retrato["net"] == 225  # 300 (conta de investimento) - 75 (50 + 25)
# 🧪 [FIM: TESTE - PATRIMONIO LIQUIDO]


# 🧪 [INÍCIO: TESTE - MOVIMENTACAO DE PATRIMONIO]
LANCAMENTOS: list[dict[str, Any]] = [
    {"type": "transfer", "amount": 300, "date": "2026-09-05", "accountId": "corrente", "goalId": "g1"},
    {"type": "transfer", "amount": 100, "date": "2026-09-06", "toAccountId": "corrente", "investmentId": "inv1"},
    {"type": "income", "amount": 50, "date": "2026-09-07", "patrimonyItemId": "i1"},
    {"type": "transfer", "amount": 25, "date": "2026-09-08", "goalId": "g1"},
    {"type": "expense", "amount": 999, "date": "2026-09-09", "investmentId": "inv1"},
    {"type": "transfer", "amount": 999, "date": "2026-09-10"},
    {"type": "transfer", "amount": 999, "date": "2026-08-10", "accountId": "corrente", "goalId": "g1"},
]


def test_movimentacao_do_mes_bate_com_o_node() -> None:
    assert movimentacao_do_mes(LANCAMENTOS, "2026-09") == {
        "aportes": 300,
        "resgates": 125,
        "liquido": 175,
        "rendimentos": 50,
    }


def test_tipo_da_movimentacao_deriva_do_lancamento() -> None:
    """`transfer` com ORIGEM e aporte; com DESTINO e resgate; `income` e rendimento."""
    assert tipo_da_movimentacao(LANCAMENTOS[0]) == "aporte"
    assert tipo_da_movimentacao(LANCAMENTOS[1]) == "resgate"
    assert tipo_da_movimentacao(LANCAMENTOS[2]) == "rendimento"
    # Sem conta de origem nem destino, o lancamento vinculado e um RESGATE.
    assert tipo_da_movimentacao(LANCAMENTOS[3]) == "resgate"
    # Despesa vinculada e transferencia SEM vinculo nao sao movimentacao de patrimonio.
    assert tipo_da_movimentacao(LANCAMENTOS[4]) == ""
    assert tipo_da_movimentacao(LANCAMENTOS[5]) == ""
    assert tipo_da_movimentacao({"type": "income"}) == ""


def test_mes_sem_movimentacao_e_zero() -> None:
    assert movimentacao_do_mes(LANCAMENTOS, "2026-01") == {
        "aportes": 0,
        "resgates": 0,
        "liquido": 0,
        "rendimentos": 0,
    }
# 🧪 [INÍCIO: TESTE - MOVIMENTACAO POR CONTA DE INVESTIMENTO]
def test_movimentacao_por_conta_de_investimento() -> None:
    """§22: QUALQUER conta `investment` rende aporte/resgate — sem vinculo com meta/item.

    E' o que faz a regra valer por TIPO de conta: o usuario cria a conta como "Investimento" e o
    transfer de/para ela ja' conta como movimentacao de patrimonio.
    """
    contas = frozenset({"cofrinho"})
    aporte = {
        "type": "transfer", "accountId": "corrente", "toAccountId": "cofrinho",
        "amount": 100, "date": "2026-09-10",
    }
    resgate = {
        "type": "transfer", "accountId": "cofrinho", "toAccountId": "corrente",
        "amount": 40, "date": "2026-09-20",
    }
    assert tipo_da_movimentacao(aporte, contas) == "aporte"
    assert tipo_da_movimentacao(resgate, contas) == "resgate"
    # Sem o conjunto de contas, o comportamento antigo (so vinculo) e' mantido — paridade travada.
    assert tipo_da_movimentacao(aporte) == ""
    assert movimentacao_do_mes([aporte, resgate], "2026-09", contas) == {
        "aportes": 100,
        "resgates": 40,
        "liquido": 60,
        "rendimentos": 0,
    }
# 🧪 [FIM: TESTE - MOVIMENTACAO POR CONTA DE INVESTIMENTO]
# 🧪 [FIM: TESTE - MOVIMENTACAO DE PATRIMONIO]
# 🧪 [FIM: TESTE - PATRIMONY_PARITY]

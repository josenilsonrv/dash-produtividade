# 🧪 [INÍCIO: TESTE - CALCULOS_PARITY]
"""Paridade de CÁLCULOS com `src/lib/financeRules.ts` (§M7).

Os vetores foram GERADOS NO NODE (script rodando a mesma regra do TypeScript) e são conferidos
contra o espelho Python — mesmo padrão de `test_dedup_parity.py`.
"""
from __future__ import annotations

from backend.app.domain import finance_rules as fr

# (type, status, card, contaComoReceita, contaComoDespesa, efeitoNoCaixa, ePrevisto, estaNaFatura)
VETORES = [
    ("income", "paid", False, True, False, 100, False, False),
    ("income", "paid", True, True, False, 0, False, False),
    ("income", "pending", False, False, False, 0, True, False),
    ("income", "pending", True, False, False, 0, False, False),
    ("income", "overdue", False, False, False, 0, True, False),
    ("income", "overdue", True, False, False, 0, False, False),
    ("income", "cancelled", False, False, False, 0, False, False),
    ("income", "cancelled", True, False, False, 0, False, False),
    ("expense", "paid", False, False, True, -100, False, False),
    ("expense", "paid", True, False, True, 0, False, True),
    ("expense", "pending", False, False, False, 0, True, False),
    ("expense", "pending", True, False, True, 0, False, True),
    ("expense", "overdue", False, False, False, 0, True, False),
    ("expense", "overdue", True, False, True, 0, False, True),
    ("expense", "cancelled", False, False, False, 0, False, False),
    ("expense", "cancelled", True, False, False, 0, False, False),
    ("transfer", "paid", False, False, False, 0, False, False),
    ("transfer", "paid", True, False, False, 0, False, False),
    ("transfer", "pending", False, False, False, 0, False, False),
    ("transfer", "pending", True, False, False, 0, False, False),
    ("transfer", "overdue", False, False, False, 0, False, False),
    ("transfer", "overdue", True, False, False, 0, False, False),
    ("transfer", "cancelled", False, False, False, 0, False, False),
    ("transfer", "cancelled", True, False, False, 0, False, False),
]


# 🧪 [INÍCIO: TESTE - TEST TABELA VERDADE PARIDADE COM O NODE]
def test_tabela_verdade_paridade_com_o_node() -> None:
    assert len(VETORES) == 3 * 4 * 2
    for tipo, status, cartao, receita, despesa, caixa, previsto, fatura in VETORES:
        t = {
            "type": tipo,
            "status": status,
            "amount": 100,
            "cardId": "card1" if cartao else None,
        }
        assert fr.conta_como_receita(t) is receita, (tipo, status, cartao)
        assert fr.conta_como_despesa(t) is despesa, (tipo, status, cartao)
        assert fr.efeito_no_caixa(t) == caixa, (tipo, status, cartao)
        assert fr.e_previsto(t) is previsto, (tipo, status, cartao)
        assert fr.esta_na_fatura(t) is fatura, (tipo, status, cartao)
# 🧪 [FIM: TESTE - TEST TABELA VERDADE PARIDADE COM O NODE]


# 🧪 [INÍCIO: TESTE - TEST PARCELA QUITADA PARIDADE]
def test_parcela_quitada_paridade() -> None:
    cartao = {"type": "expense", "status": "pending", "amount": 100, "cardId": "card1"}
    assert fr.parcela_quitada(cartao, True) is True
    assert fr.parcela_quitada(cartao, False) is False
    cancelada = {"type": "expense", "status": "cancelled", "cardId": "card1"}
    assert fr.parcela_quitada(cancelada, True) is False
    sem_cartao = {"type": "expense", "status": "paid"}
    assert fr.parcela_quitada(sem_cartao, False) is True
# 🧪 [FIM: TESTE - TEST PARCELA QUITADA PARIDADE]


# 🧪 [INÍCIO: TESTE - TEST MES DE COMPETENCIA]
def test_mes_de_competencia() -> None:
    assert fr.mes_de_competencia({"date": "2026-09-10"}) == "2026-09"
# 🧪 [FIM: TESTE - TEST MES DE COMPETENCIA]


# 🧪 [INÍCIO: TESTE - TEST TOTAIS ESPELHAM O TOTALS TS]
def test_totais_espelham_o_totals_ts() -> None:
    """O resumo do backend tem de dar o MESMO número dos cards do frontend (§3)."""
    lancamentos = [
        {"type": "income", "status": "paid", "amount": 1000},
        {"type": "expense", "status": "paid", "amount": 100},
        {"type": "expense", "status": "pending", "amount": 200, "cardId": "card1"},
        {"type": "expense", "status": "pending", "amount": 999},  # previsto: fora
        {"type": "expense", "status": "cancelled", "amount": 999},  # fora
        {"type": "transfer", "status": "paid", "amount": 50},  # neutra
    ]
    assert fr.totais(lancamentos) == {"receitas": 1000, "despesas": 300, "saldo": 700}
# 🧪 [FIM: TESTE - TEST TOTAIS ESPELHAM O TOTALS TS]
# 🧪 [FIM: TESTE - CALCULOS_PARITY]

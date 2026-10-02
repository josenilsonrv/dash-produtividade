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


# 🧪 [INÍCIO: TESTE - TABELA VERDADE PARIDADE COM O NODE]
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
# 🧪 [FIM: TESTE - TABELA VERDADE PARIDADE COM O NODE]


# 🧪 [INÍCIO: TESTE - PARCELA QUITADA PARIDADE]
def test_parcela_quitada_paridade() -> None:
    cartao = {"type": "expense", "status": "pending", "amount": 100, "cardId": "card1"}
    assert fr.parcela_quitada(cartao, True) is True
    assert fr.parcela_quitada(cartao, False) is False
    cancelada = {"type": "expense", "status": "cancelled", "cardId": "card1"}
    assert fr.parcela_quitada(cancelada, True) is False
    sem_cartao = {"type": "expense", "status": "paid"}
    assert fr.parcela_quitada(sem_cartao, False) is True
# 🧪 [FIM: TESTE - PARCELA QUITADA PARIDADE]


# 🧪 [INÍCIO: TESTE - MES DE COMPETENCIA]
def test_mes_de_competencia() -> None:
    assert fr.mes_de_competencia({"date": "2026-09-10"}) == "2026-09"
# 🧪 [FIM: TESTE - MES DE COMPETENCIA]


# 🧪 [INÍCIO: TESTE - TOTAIS ESPELHAM O TOTALS TS]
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
# 🧪 [FIM: TESTE - TOTAIS ESPELHAM O TOTALS TS]


# 🧪 [INÍCIO: TESTE - CREDITO SEM CONTRAPARTIDA E RECEITA]
def test_credito_sem_contrapartida_conta_como_receita() -> None:
    """§47/§59: transferencia com a MESMA conta nas duas pontas = dinheiro que ENTROU de fora.

    O credito entra na conta e conta como RECEITA — e' o que faz o Saldo (as correntes) fechar com
    receitas - despesas, independente das movimentacoes. A transferencia entre contas DIFERENTES
    segue neutra (o dinheiro so mudou de lugar), e a pendente nao e' receita nem caixa.
    """
    credito = {
        "type": "transfer",
        "status": "paid",
        "amount": 400,
        "accountId": "cc",
        "toAccountId": "cc",
    }
    assert fr.credito_sem_contrapartida(credito) is True
    assert fr.conta_como_receita(credito) is True
    assert fr.efeito_no_caixa(credito) == 400

    aporte = {
        "type": "transfer",
        "status": "paid",
        "amount": 400,
        "accountId": "cc",
        "toAccountId": "inv",
    }
    assert fr.credito_sem_contrapartida(aporte) is False
    assert fr.conta_como_receita(aporte) is False
    assert fr.efeito_no_caixa(aporte) == 0

    rendimento = {"type": "income", "status": "paid", "amount": 100, "accountId": "cc"}
    assert fr.credito_sem_contrapartida(rendimento) is False
    assert fr.conta_como_receita(rendimento) is True

    pendente = {**credito, "status": "pending"}
    assert fr.credito_sem_contrapartida(pendente) is True  # e' o formato...
    assert fr.conta_como_receita(pendente) is False  # ...mas ainda nao aconteceu
    assert fr.efeito_no_caixa(pendente) == 0
# 🧪 [FIM: TESTE - CREDITO SEM CONTRAPARTIDA E RECEITA]
# 🧪 [INÍCIO: TESTE - CLASSIFICACAO UNICA PARIDADE]
# Vetores escritos a partir do CONTRATO (nao da implementacao) e conferidos nos DOIS lados: o front
# repete exatamente estes pares em `src/lib/financeRules.test.ts`.
# (type, status, card, ciclo, esperado)
CLASSIFICACAO_LANCAMENTO = [
    ("expense", "paid", False, None, "paga"),
    ("expense", "pending", False, None, "pendente"),
    ("expense", "overdue", False, None, "atrasada"),
    ("expense", "cancelled", False, None, "cancelada"),
    # Compra de cartao: a classificacao vem do CICLO da fatura (o `status` do provedor nao decide).
    ("expense", "paid", True, "aberta", "pendente"),
    ("expense", "paid", True, "pendente", "pendente"),
    ("expense", "paid", True, "atrasada", "atrasada"),
    ("expense", "paid", True, "paga", "paga"),
    ("expense", "pending", True, "paga", "paga"),
    # Sem o ciclo em maos, o cartao cai na regra do `status`.
    ("expense", "pending", True, None, "pendente"),
    ("expense", "paid", True, None, "paga"),
    # Cancelada vence tudo, inclusive o ciclo pago.
    ("expense", "cancelled", True, "paga", "cancelada"),
    ("income", "paid", False, None, "paga"),
    ("income", "pending", False, None, "pendente"),
    ("transfer", "paid", False, None, "paga"),
]

# (total, open_amount, closing, due, hoje, esperado)
CLASSIFICACAO_FATURA = [
    (100, 0, "2025-01-22", "2025-02-05", "2025-01-10", "paga"),  # paga antes do vencimento
    (100, 0, "2025-01-22", "2025-02-05", "2025-02-10", "paga"),  # paga depois do vencimento
    (0, 0, "2025-01-22", "2025-02-05", "2025-01-10", "aberta"),  # sem compras
    (100, 100, "2025-01-22", "2025-02-05", "2025-01-10", "aberta"),  # antes do fechamento
    (100, 100, "2025-01-22", "2025-02-05", "2025-01-25", "pendente"),  # fechou, nao venceu
    (100, 60, "2025-01-22", "2025-02-05", "2025-01-25", "pendente"),  # pagou parte
    (100, 100, "2025-01-22", "2025-02-05", "2025-02-10", "atrasada"),  # venceu sem pagamento
    (100, 40, "2025-01-22", "2025-02-05", "2025-02-10", "atrasada"),  # pagou parte e venceu
]


def test_classificacao_do_lancamento_paridade() -> None:
    for tipo, status, cartao, ciclo, esperado in CLASSIFICACAO_LANCAMENTO:
        t = {
            "type": tipo,
            "status": status,
            "amount": 100,
            "cardId": "card1" if cartao else None,
        }
        assert fr.classificacao_do_lancamento(t, ciclo=ciclo) == esperado, (
            tipo,
            status,
            cartao,
            ciclo,
        )


def test_classificacao_da_fatura_paridade() -> None:
    for total, aberto, fechamento, vencimento, hoje, esperado in CLASSIFICACAO_FATURA:
        resultado = fr.classificacao_da_fatura(
            total=total,
            open_amount=aberto,
            closing_date=fechamento,
            due_date=vencimento,
            hoje=hoje,
        )
        assert resultado == esperado, (total, aberto, fechamento, vencimento, hoje)


def test_classificacao_label_unico() -> None:
    """Um vocabulario so — o mesmo do espelho TS (`CLASSIFICACAO_LABEL`)."""
    assert fr.CLASSIFICACAO_LABEL == {
        "aberta": "Aberta",
        "pendente": "Pendente",
        "atrasada": "Atrasada",
        "paga": "Paga",
        "cancelada": "Cancelada",
    }
# 🧪 [FIM: TESTE - CLASSIFICACAO UNICA PARIDADE]
# 🧪 [FIM: TESTE - CALCULOS_PARITY]

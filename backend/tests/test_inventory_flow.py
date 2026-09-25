# 🧪 [INÍCIO: TESTE - INVENTORY_FLOW]
"""§54: estoque entra no fluxo pela regra de rastreio.

Compra = o dinheiro saiu para fora do sistema -> custo. Venda = entrou -> receita. Perda, quebra e
ajuste mexem so na QUANTIDADE: nao geram lancamento nenhum.
"""
from __future__ import annotations

from types import SimpleNamespace

from backend.app.domain.inventory import (
    chave_do_lancamento,
    lancamento_do_movimento,
    natureza_do_movimento,
    valor_do_movimento,
)

PRODUTO = SimpleNamespace(name="Camiseta", cost=50.0, price=100.0)


# 🧪 [INÍCIO: TESTE - MOVIMENTO]
def _movimento(**campos: object) -> SimpleNamespace:
    dados: dict[str, object] = {
        "id": "mov1",
        "type": "in",
        "quantity": 10,
        "date": "2026-09-10",
        "notes": "",
    }
    dados.update(campos)
    return SimpleNamespace(**dados)
# 🧪 [FIM: TESTE - MOVIMENTO]


# 🧪 [INÍCIO: TESTE - LANCAR]
def _lancar(movimento: SimpleNamespace) -> dict | None:
    return lancamento_do_movimento(
        PRODUTO,
        movimento,
        workspace_id="w1",
        account_id="acc1",
        category_id="catEstoque",
    )
# 🧪 [FIM: TESTE - LANCAR]


# 🧪 [INÍCIO: TESTE - TEST COMPRA E CUSTO COM O CUSTO DE AQUISICAO]
def test_compra_e_custo_com_o_custo_de_aquisicao() -> None:
    """Entrada: saiu dinheiro para um fornecedor fora do sistema -> custo, pelo custo unitario."""
    movimento = _movimento(type="in", quantity=10)

    assert natureza_do_movimento(movimento) == "expense"
    assert valor_do_movimento(PRODUTO, movimento) == 500.0

    lancamento = _lancar(movimento)
    assert lancamento is not None
    assert lancamento["type"] == "expense"
    assert lancamento["amount"] == 500.0
    assert lancamento["accountId"] == "acc1"
    assert lancamento["source"] == "stock"
# 🧪 [FIM: TESTE - TEST COMPRA E CUSTO COM O CUSTO DE AQUISICAO]


# 🧪 [INÍCIO: TESTE - TEST VENDA E RECEITA COM O PRECO DE VENDA]
def test_venda_e_receita_com_o_preco_de_venda() -> None:
    """Saida por venda: entrou dinheiro de um cliente fora do sistema -> receita."""
    movimento = _movimento(type="out", quantity=4)

    assert natureza_do_movimento(movimento) == "income"
    assert valor_do_movimento(PRODUTO, movimento) == 400.0

    lancamento = _lancar(movimento)
    assert lancamento is not None
    assert lancamento["type"] == "income"
    assert lancamento["amount"] == 400.0
# 🧪 [FIM: TESTE - TEST VENDA E RECEITA COM O PRECO DE VENDA]


# 🧪 [INÍCIO: TESTE - TEST MOVIMENTO QUE NAO MEXEU NO DINHEIRO NAO]
def test_movimento_que_nao_mexeu_no_dinheiro_nao_gera_lancamento() -> None:
    """Perda, quebra e ajuste de inventario mudam a QUANTIDADE, nao o caixa."""
    for motivo in ("perda", "quebra", "ajuste", "inventario"):
        assert natureza_do_movimento(_movimento(type="out", notes=motivo)) is None
        assert _lancar(_movimento(type="out", notes=motivo)) is None
# 🧪 [FIM: TESTE - TEST MOVIMENTO QUE NAO MEXEU NO DINHEIRO NAO]


# 🧪 [INÍCIO: TESTE - TEST CHAVE DE IDEMPOTENCIA VEM DA MOVIMENTAC]
def test_chave_de_idempotencia_vem_da_movimentacao() -> None:
    """Registrar a mesma movimentacao duas vezes nao pode duplicar o lancamento."""
    movimento = _movimento()
    lancamento = _lancar(movimento)

    assert lancamento is not None
    assert chave_do_lancamento(movimento) == "estoque:mov1"
    assert lancamento["externalId"] == lancamento["id"] == "estoque:mov1"
# 🧪 [FIM: TESTE - TEST CHAVE DE IDEMPOTENCIA VEM DA MOVIMENTAC]


# 🧪 [INÍCIO: TESTE - TEST SEM CONTA OU SEM CATEGORIA NAO INVENTA ]
def test_sem_conta_ou_sem_categoria_nao_inventa_lancamento() -> None:
    """Falta de conta/categoria e falta de configuracao: melhor nao gravar do que gravar errado."""
    movimento = _movimento()
    assert (
        lancamento_do_movimento(
            PRODUTO, movimento, workspace_id="w1", account_id="", category_id="catEstoque"
        )
        is None
    )
    assert (
        lancamento_do_movimento(
            PRODUTO, movimento, workspace_id="w1", account_id="acc1", category_id=""
        )
        is None
    )
# 🧪 [FIM: TESTE - TEST SEM CONTA OU SEM CATEGORIA NAO INVENTA ]


# 🧪 [INÍCIO: TESTE - TEST QUANTIDADE ZERADA NAO GERA LANCAMENTO]
def test_quantidade_zerada_nao_gera_lancamento() -> None:
    """Movimentacao sem quantidade nao vale dinheiro nenhum."""
    assert _lancar(_movimento(quantity=0)) is None
# 🧪 [FIM: TESTE - TEST QUANTIDADE ZERADA NAO GERA LANCAMENTO]
# 🧪 [FIM: TESTE - INVENTORY_FLOW]

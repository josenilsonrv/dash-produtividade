# ⚙️ [INÍCIO: DOMÍNIO - INVENTORY]
"""Estoque entra no fluxo pela regra de RASTREIO (§54).

A natureza de um lançamento não vem da tela de origem — vem de **para onde o dinheiro foi**:

- saiu do sistema (comprou de um fornecedor que não existe no app) -> **custo**;
- entrou no sistema (vendeu para um cliente que não existe no app) -> **receita**;
- foi e voltou entre contas registradas -> **transferência** (§52).

E o corolário que evita lançamento fantasma: **movimentação que não moveu dinheiro não gera
lançamento nenhum.** Perda, quebra e ajuste de inventário mexem na QUANTIDADE, não no caixa.

A DRE é documento e fica na forma padrão: nada de competência/CMV. A compra vira custo no dia em
que o dinheiro saiu; a venda, receita no dia em que o dinheiro entrou.
"""
from __future__ import annotations

from typing import Any

# Origem do lançamento gerado pelo estoque (mesma família de `receivable`/`profit`).
SOURCE_ESTOQUE = "stock"

# Motivos que NÃO movem dinheiro: mexem só na quantidade (e por isso não geram lançamento).
MOTIVOS_SEM_DINHEIRO = frozenset({"perda", "quebra", "ajuste", "inventario", "inventário"})

# Tipo de movimentação -> natureza financeira, quando o dinheiro andou de verdade.
# `in`  = entrou mercadoria, saiu dinheiro  -> custo
# `out` = saiu mercadoria, entrou dinheiro  -> receita
NATUREZA_POR_TIPO: dict[str, str] = {"in": "expense", "out": "income"}


# ⚙️ [INÍCIO: DOMÍNIO - INVENTORY - QUANTIDADE]
def _quantidade(movimentacao: Any) -> float:
    return abs(float(getattr(movimentacao, "quantity", 0) or 0))
# ⚙️ [FIM: DOMÍNIO - INVENTORY - QUANTIDADE]


# ⚙️ [INÍCIO: DOMÍNIO - INVENTORY - MOTIVO]
def _motivo(movimentacao: Any) -> str:
    texto = str(getattr(movimentacao, "notes", "") or "").strip().lower()
    return texto.split()[0] if texto else ""
# ⚙️ [FIM: DOMÍNIO - INVENTORY - MOTIVO]


# ⚙️ [INÍCIO: DOMÍNIO - INVENTORY - NATUREZA DO MOVIMENTO]
def natureza_do_movimento(movimentacao: Any) -> str | None:
    """`expense`/`income` — ou `None` quando o dinheiro não andou (perda, quebra, ajuste)."""
    if _motivo(movimentacao) in MOTIVOS_SEM_DINHEIRO:
        return None
    return NATUREZA_POR_TIPO.get(str(getattr(movimentacao, "type", "")))
# ⚙️ [FIM: DOMÍNIO - INVENTORY - NATUREZA DO MOVIMENTO]


# ⚙️ [INÍCIO: DOMÍNIO - INVENTORY - VALOR DO MOVIMENTO]
def valor_do_movimento(produto: Any, movimentacao: Any) -> float:
    """Quanto a movimentação vale em dinheiro.

    Entrada: custo de aquisição (o que saiu do caixa). Saída: preço de venda (o que entrou).
    """
    quantidade = _quantidade(movimentacao)
    tipo = str(getattr(movimentacao, "type", ""))
    unitario = float(getattr(produto, "price" if tipo == "out" else "cost", 0) or 0)
    return round(unitario * quantidade, 2)
# ⚙️ [FIM: DOMÍNIO - INVENTORY - VALOR DO MOVIMENTO]


# ⚙️ [INÍCIO: DOMÍNIO - INVENTORY - CHAVE DO LANCAMENTO]
def chave_do_lancamento(movimentacao: Any) -> str:
    """Chave de idempotência: registrar a mesma movimentação duas vezes não duplica o lançamento."""
    return f"estoque:{getattr(movimentacao, 'id', '')}"
# ⚙️ [FIM: DOMÍNIO - INVENTORY - CHAVE DO LANCAMENTO]


# ⚙️ [INÍCIO: DOMÍNIO - INVENTORY - LANCAMENTO DO MOVIMENTO]
def lancamento_do_movimento(
    produto: Any,
    movimentacao: Any,
    *,
    workspace_id: str,
    account_id: str,
    category_id: str,
    subcategory_id: str | None = None,
    cost_center_id: str | None = None,
) -> dict[str, Any] | None:
    """O lançamento que a movimentação gera — ou `None` quando ela não mexe no caixa.

    O estoque não tem regra de categoria própria: quem decide é quem chama (a tela sugere uma
    categoria de estoque e usa a conta padrão). Aqui só mora a REGRA: natureza, valor e a chave
    que impede o lançamento duplicado.
    """
    natureza = natureza_do_movimento(movimentacao)
    valor = valor_do_movimento(produto, movimentacao)
    if natureza is None or valor <= 0 or not account_id or not category_id:
        return None

    nome = str(getattr(produto, "name", "") or "").strip() or "Estoque"
    return {
        "id": chave_do_lancamento(movimentacao),
        "workspaceId": workspace_id,
        "type": natureza,
        "description": f"{'Compra' if natureza == 'expense' else 'Venda'} de estoque — {nome}",
        "originalDescription": f"{'Compra' if natureza == 'expense' else 'Venda'} de estoque — {nome}",
        "amount": valor,
        "date": str(getattr(movimentacao, "date", "") or ""),
        "categoryId": category_id,
        "subcategoryId": subcategory_id,
        "costCenterId": cost_center_id,
        "accountId": account_id,
        "status": "paid",
        "tags": ["estoque"],
        "notes": getattr(movimentacao, "notes", None),
        "source": SOURCE_ESTOQUE,
        # Idempotência: a chave é a própria movimentação de estoque.
        "externalId": chave_do_lancamento(movimentacao),
        "reconciled": True,
    }
# ⚙️ [FIM: DOMÍNIO - INVENTORY - LANCAMENTO DO MOVIMENTO]
# ⚙️ [FIM: DOMÍNIO - INVENTORY]

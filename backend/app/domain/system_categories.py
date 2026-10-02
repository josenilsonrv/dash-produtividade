# ⚙️ [INÍCIO: DOMÍNIO - SYSTEM CATEGORIES]
"""Categorias de SISTEMA — as que o proprio app cria para si (§R1).

Nem toda categoria nasce do usuario: o Estoque precisa de onde lancar a compra/venda, e a Folha
precisa de onde lancar o salario. Criar isso a mao, no meio da acao, seria pedir a pessoa que
inventasse um nome antes de conseguir usar o recurso.

O que NAO fazer aqui:

- **Nunca casar por nome.** O usuario pode ter uma categoria chamada "Estoque" que nao e a de
  sistema. A identidade e a **chave estavel** (`categoryKey`), como no heuristico de palavras-
  chave (§48). Nome parecido nao e a mesma categoria.
- **Nunca sobrescrever** uma categoria existente. Se a de sistema ja existe, ela e devolvida como
  esta — mesmo que o usuario tenha renomeado/recriado. O que ja foi gravado fica.

As categorias sao PER-USER (nao por workspace): a busca e sempre pelo par (`categoryKey`, `userId`).
"""
from __future__ import annotations

from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Category

# Chaves estaveis das categorias de sistema. Sao a identidade — o nome pode mudar.
CHAVE_ESTOQUE = "estoque"
CHAVE_FOLHA = "folha"
CHAVE_SALDO_INICIAL = "saldo-inicial"
# LASTRO (§61): o ajuste que explica o dinheiro que JA existia numa conta e nao esta na janela
# importada. Distinto do "Saldo inicial" (que o USUARIO registra quando comeca a usar o app): este
# e criado pelo proprio sistema quando detecta o saldo negativo sem lastro.
CHAVE_AJUSTE = "ajuste"
# Lancamentos NEUTROS gerados pelo proprio app (movimentacao de patrimonio e pagamento de fatura)
# precisam de uma categoria que nao infle receita nem despesa. A chave e a MESMA do de/para de
# nomes (§48): a categoria ja existente do usuario (ou a semeada) e REAPROVEITADA, nunca duplicada.
CHAVE_TRANSFERENCIA = "transferencias"


# ⚙️ [INÍCIO: DOMÍNIO - SYSTEM CATEGORIES - GARANTIR CATEGORIA SISTEMA]
def garantir_categoria_sistema(
    db: Session,
    *,
    user_id: str | None,
    chave: str,
    nome: str,
    tipo: str,
    icon: str = "folder",
    color: str = "#6366f1",
) -> Category:
    """Devolve a categoria de sistema do usuario — criando-a na primeira vez.

    Procura pelo par (`categoryKey`, `userId`) do MESMO usuario. Nao casa por nome: se existir uma
    categoria do usuario com nome igual, ela e ignorada (nao e a categoria de sistema).
    """
    existente = db.execute(
        select(Category).where(
            Category.categoryKey == chave,
            Category.userId == user_id,
        )
    ).scalars().first()
    if existente is not None:
        return existente

    nova = Category(
        id=f"cat_{uuid4().hex[:20]}",
        userId=user_id,
        name=nome,
        icon=icon,
        color=color,
        type=tipo,
        categoryKey=chave,
        subcategories=[],
    )
    db.add(nova)
    # Flush (nao commit): quem chamou decide quando a transacao fecha. Assim a categoria ja aparece
    # na propria sessao (a segunda chamada devolve a mesma) sem gravar se o fluxo abortar.
    db.flush()
    return nova
# ⚙️ [FIM: DOMÍNIO - SYSTEM CATEGORIES - GARANTIR CATEGORIA SISTEMA]


# ⚙️ [INÍCIO: DOMÍNIO - SYSTEM CATEGORIES - GARANTIR CATEGORIA ESTOQUE]
def garantir_categoria_estoque(db: Session, *, user_id: str | None) -> Category:
    """Categoria de sistema para os lancamentos gerados pelo Estoque (§54)."""
    return garantir_categoria_sistema(
        db,
        user_id=user_id,
        chave=CHAVE_ESTOQUE,
        nome="Estoque",
        tipo="expense",
        icon="basket",
        color="#f97316",
    )
# ⚙️ [FIM: DOMÍNIO - SYSTEM CATEGORIES - GARANTIR CATEGORIA ESTOQUE]


# ⚙️ [INÍCIO: DOMÍNIO - SYSTEM CATEGORIES - GARANTIR CATEGORIA FOLHA]
def garantir_categoria_folha(db: Session, *, user_id: str | None) -> Category:
    """Categoria de sistema para os lancamentos gerados pela Folha de pagamento (§55)."""
    return garantir_categoria_sistema(
        db,
        user_id=user_id,
        chave=CHAVE_FOLHA,
        nome="Folha de pagamento",
        tipo="expense",
        icon="users",
        color="#0ea5e9",
    )
# ⚙️ [FIM: DOMÍNIO - SYSTEM CATEGORIES - GARANTIR CATEGORIA FOLHA]
# ⚙️ [INÍCIO: DOMÍNIO - SYSTEM CATEGORIES - GARANTIR CATEGORIA SALDO INICIAL]
def garantir_categoria_saldo_inicial(db: Session, *, user_id: str | None) -> Category:
    """Categoria de sistema (RECEITA) do saldo inicial.

    O saldo inicial deixou de ser um campo da conta e passou a ser um LANCAMENTO de receita:
    esta categoria da ao usuario o lugar certo para registra-lo, sem inventar um nome.
    """
    return garantir_categoria_sistema(
        db,
        user_id=user_id,
        chave=CHAVE_SALDO_INICIAL,
        nome="Saldo inicial",
        tipo="income",
        icon="wallet",
        color="#3b82f6",
    )
# ⚙️ [FIM: DOMÍNIO - SYSTEM CATEGORIES - GARANTIR CATEGORIA SALDO INICIAL]
# ⚙️ [INÍCIO: DOMÍNIO - SYSTEM CATEGORIES - GARANTIR CATEGORIA AJUSTE]
def garantir_categoria_ajuste(db: Session, *, user_id: str | None) -> Category:
    """Categoria de sistema (RECEITA) do AJUSTE DE LASTRO (§61).

    O saldo de uma conta `app` e' a soma dos lancamentos: quando uma movimentacao REAL saiu dela sem
    o app ter visto o dinheiro entrar (a janela importada comeca depois), o saldo fica negativo sem
    nada que o explique. O ajuste da a esse dinheiro um nome proprio — "Ajuste de saldo" — em vez de
    um numero sem rastro.
    """
    return garantir_categoria_sistema(
        db,
        user_id=user_id,
        chave=CHAVE_AJUSTE,
        nome="Ajuste",
        tipo="income",
        icon="scale",
        color="#f59e0b",
    )
# ⚙️ [FIM: DOMÍNIO - SYSTEM CATEGORIES - GARANTIR CATEGORIA AJUSTE]
# ⚙️ [INÍCIO: DOMÍNIO - SYSTEM CATEGORIES - GARANTIR CATEGORIA TRANSFERENCIA]
def garantir_categoria_transferencia(db: Session, *, user_id: str | None) -> Category:
    """Categoria de sistema das TRANSFERENCIAS — a base dos lancamentos NEUTROS do app.

    Movimentacao de patrimonio (aporte/resgate) e pagamento de fatura sao `transfer`: nao entram em
    receita nem despesa, mas precisam de um rotulo. Sem esta categoria, o lancamento cairia no
    `fallback` da cadeia de categorizacao (a primeira categoria do tipo) — e um aporte apareceria
    com a categoria de "Alimentacao", por exemplo.
    """
    return garantir_categoria_sistema(
        db,
        user_id=user_id,
        chave=CHAVE_TRANSFERENCIA,
        nome="Transferências",
        tipo="both",
        icon="switch",
        color="#64748b",
    )
# ⚙️ [FIM: DOMÍNIO - SYSTEM CATEGORIES - GARANTIR CATEGORIA TRANSFERENCIA]
# ⚙️ [FIM: DOMÍNIO - SYSTEM CATEGORIES]

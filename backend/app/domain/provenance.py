"""Quem pode alterar um lancamento (§50).

Regra do produto: dado IMPORTADO e **fato** — aconteceu, e fato nao se reescreve. Salvo o
**titulo** (descricao) e a **categorizacao** (categoria, subcategoria, centro de custo) e as
anotacoes do usuario, nada mais pode ser alterado. Vale no Pessoal e na Empresa.

E o que permite reprocessar lancamentos antigos (regra retroativa, pareamento de
transferencias, deduplicacao cruzada) sem reescrever a historia nem desfazer a escolha do
usuario. Sem esta trava, um reprocesso poderia "corrigir" um valor que veio do banco.
"""
from __future__ import annotations

from typing import Any

# Fontes GERADAS pelo proprio app — nao sao importacao.
# `stock` (estoque, §54) e `payroll` (folha, §55) entram aqui: sao lancamentos calculados pelo
# app a partir de um cadastro, nao dados que vieram de fora.
INTERNAL_SOURCES = frozenset(
    {"manual", "recurrence", "receivable", "profit", "stock", "payroll"}
)

# FATOS: o que aconteceu. Valor, data, tipo, conta/cartao, situacao, origem e os ids do
# provedor nao mudam — nem que o usuario queira (ele nao pode reescrever o extrato).
FACT_FIELDS = frozenset(
    {
        "amount",
        "date",
        "type",
        "status",
        "accountId",
        "toAccountId",
        "cardId",
        "source",
        "externalId",
        "fitid",
        "importJobId",
        "workspaceId",
        "counterparties",
        # §53: o NOME ORIGINAL e fato — nasce na importacao (ou na digitacao) e nao se reescreve.
        # Renomear o titulo nao pode apagar de onde o texto veio.
        "originalDescription",
        "installmentGroup",
        "installmentNumber",
        "installmentTotal",
        "recurrenceId",
        "occurrenceDate",
    }
)

# O que o usuario PODE ajustar: o titulo e a categorizacao (+ anotacoes).
EDITABLE_FIELDS = frozenset(
    {
        "description",
        "categoryId",
        "subcategoryId",
        "categorySource",
        "costCenterId",
        "tags",
        "notes",
        "isFixed",
        "isRecurring",
        "reconciled",
    }
)

# Ajustar qualquer um destes marca o lancamento como "assumido pelo usuario" (`userEdited`).
USER_OWNED_FIELDS = frozenset(
    {"description", "categoryId", "subcategoryId", "costCenterId", "tags", "notes", "isFixed", "isRecurring"}
)


def is_imported(transaction: Any) -> bool:
    """O lancamento veio de fora (importado/sincronizado)? Porta de `lib/transactionSource.ts`."""
    source = getattr(transaction, "source", "") or ""
    if source:
        return source not in INTERNAL_SOURCES
    # Lancamentos anteriores a coluna `source` tinham a tag `importado`.
    return "importado" in (getattr(transaction, "tags", None) or [])


def _same_value(current: Any, incoming: Any) -> bool:
    """`None` e string vazia significam "sem valor" — nao sao uma mudanca de fato."""
    if current == incoming:
        return True
    return current in (None, "") and incoming in (None, "")


def fact_changes(transaction: Any, payload: dict[str, Any]) -> list[str]:
    """Campos-FATO presentes no payload com valor DIFERENTE do atual (ordem estavel)."""
    return sorted(
        key
        for key, value in payload.items()
        if key in FACT_FIELDS and not _same_value(getattr(transaction, key, None), value)
    )


def assert_editable(transaction: Any, payload: dict[str, Any]) -> None:
    """Levanta `ValueError` se o payload tentar reescrever um fato de lancamento importado."""
    if not is_imported(transaction):
        return
    fatos = fact_changes(transaction, payload)
    if fatos:
        raise ValueError(
            "Lancamento importado e um fato: nao se altera "
            + ", ".join(fatos)
            + ". Somente o titulo e a categorizacao podem ser ajustados."
        )


def mark_user_edited(transaction: Any, payload: dict[str, Any]) -> bool:
    """Marca `userEdited` quando o usuario mexeu no que e dele (titulo/categoria/anotacoes)."""
    if any(key in payload for key in USER_OWNED_FIELDS):
        transaction.userEdited = True
        return True
    return False

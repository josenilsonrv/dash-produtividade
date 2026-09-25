# ⚙️ [INÍCIO: DOMÍNIO - PROVENANCE]
"""Quem pode alterar um lancamento (§50).

Regra do produto: dado IMPORTADO e **fato** — aconteceu, e fato nao se reescreve. Salvo o
**titulo** (descricao) e a **categorizacao** (categoria, subcategoria, centro de custo) e as
anotacoes do usuario, nada mais pode ser alterado. Vale no Pessoal e na Empresa.

UMA excecao (§47): a **transferencia entre contas do proprio titular**. Quando o provedor diz
que o dinheiro apenas mudou de conta, o lancamento entra como PONTA UNICA (receita/despesa),
porque a outra conta o app nao conhece — e a direcao ali e uma leitura nossa, nao um fato do
extrato. Nesse caso o **tipo** e ajustavel pelo usuario. A marca nasce na coleta
(`TAG_TRANSFERENCIA_INTERNA`).

E o que permite reprocessar lancamentos antigos (regra retroativa, pareamento de
transferencias, deduplicacao cruzada) sem reescrever a historia nem desfazer a escolha do
usuario. Sem esta trava, um reprocesso poderia "corrigir" um valor que veio do banco.
"""
from __future__ import annotations

from typing import Any

from .naming import CHAVE_POR_NOME

# Fontes GERADAS pelo proprio app — nao sao importacao.
# `stock` (estoque, §54) e `payroll` (folha, §55) entram aqui: sao lancamentos calculados pelo
# app a partir de um cadastro, nao dados que vieram de fora.
INTERNAL_SOURCES = frozenset(
    {"manual", "recurrence", "receivable", "profit", "stock", "payroll"}
)

# FATOS: o que aconteceu. Valor, data, tipo, conta/cartao, origem e os ids do provedor nao
# mudam — nem que o usuario queira (ele nao pode reescrever o extrato).
#
# A SITUACAO (`status`) NAO esta aqui: corrigir "pendente -> pago" (ou o inverso) e decisao do
# dono do dado e nao reescreve o extrato — valor, data e contraparte continuam os mesmos. Num
# lancamento do Mercado Pago o provedor continua informando a situacao, mas so sobrescreve o que
# o usuario NAO assumiu (`userEdited` — ver `routers/mercadopago._sincronizar_status`).
FACT_FIELDS = frozenset(
    {
        "amount",
        "date",
        "type",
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

# MARCA da movimentacao entre contas do PROPRIO titular (§47). Gravada na coleta
# (`mercadopago.mapear_pagamento` / `openfinance.mapear_transacao`) quando o provedor diz que
# o dinheiro apenas mudou de conta (money_transfer, Pix recebido de banco, pagador=recebedor).
TAG_TRANSFERENCIA_INTERNA = "transferencia-interna"

# Chave ESTAVEL (§48) da categoria "Transferencias". Ela tambem serve de marca: os lancamentos
# importados ANTES de a tag existir continuam reconheciveis sem migracao de dados.
CHAVE_DA_TRANSFERENCIA = CHAVE_POR_NOME["Transferências"]

# Fatos que a transferencia entre contas proprias admite ajustar: o TIPO (a ponta unica entra
# como receita/despesa por falta da outra conta) e o DESTINO, quando ela vira `transfer`.
# Valor, data, conta de origem e origem continuam fatos — o extrato nao se reescreve.
FATOS_DA_TRANSFERENCIA_INTERNA = frozenset({"type", "toAccountId"})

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
# `type`/`toAccountId` entram porque so um fato LIBERADO pode ser ajustado (hoje apenas a
# transferencia entre contas proprias, §47): mexer nele e o usuario assumindo o lancamento —
# e e isso que impede o pareamento (§52) de desfazer a escolha depois.
USER_OWNED_FIELDS = frozenset(
    {
        "description",
        "categoryId",
        "subcategoryId",
        "costCenterId",
        "tags",
        "notes",
        "isFixed",
        "isRecurring",
        "type",
        "toAccountId",
    }
)


# ⚙️ [INÍCIO: DOMÍNIO - PROVENANCE - IS IMPORTED]
def is_imported(transaction: Any) -> bool:
    """O lancamento veio de fora (importado/sincronizado)? Porta de `lib/transactionSource.ts`."""
    source = getattr(transaction, "source", "") or ""
    if source:
        return source not in INTERNAL_SOURCES
    # Lancamentos anteriores a coluna `source` tinham a tag `importado`.
    return "importado" in (getattr(transaction, "tags", None) or [])
# ⚙️ [FIM: DOMÍNIO - PROVENANCE - IS IMPORTED]


# ⚙️ [INÍCIO: DOMÍNIO - PROVENANCE - SAME VALUE]
def _same_value(current: Any, incoming: Any) -> bool:
    """`None` e string vazia significam "sem valor" — nao sao uma mudanca de fato."""
    if current == incoming:
        return True
    return current in (None, "") and incoming in (None, "")
# ⚙️ [FIM: DOMÍNIO - PROVENANCE - SAME VALUE]


# ⚙️ [INÍCIO: DOMÍNIO - PROVENANCE - FACT CHANGES]
def fact_changes(transaction: Any, payload: dict[str, Any]) -> list[str]:
    """Campos-FATO presentes no payload com valor DIFERENTE do atual (ordem estavel)."""
    return sorted(
        key
        for key, value in payload.items()
        if key in FACT_FIELDS and not _same_value(getattr(transaction, key, None), value)
    )
# ⚙️ [FIM: DOMÍNIO - PROVENANCE - FACT CHANGES]


# ⚙️ [INÍCIO: DOMÍNIO - PROVENANCE - EH TRANSFERENCIA INTERNA]
def eh_transferencia_interna(transaction: Any) -> bool:
    """O lancamento traz a MARCA de movimentacao entre contas do proprio titular (§47)?"""
    return TAG_TRANSFERENCIA_INTERNA in (getattr(transaction, "tags", None) or [])
# ⚙️ [FIM: DOMÍNIO - PROVENANCE - EH TRANSFERENCIA INTERNA]


# ⚙️ [INÍCIO: DOMÍNIO - PROVENANCE - FATOS LIBERADOS]
def fatos_liberados(transaction: Any, *, categoria_chave: str = "") -> frozenset[str]:
    """Fatos que ESTE lancamento admite ajustar (vazio = nenhum).

    Hoje ha uma unica excecao ao §50: a transferencia entre contas proprias (§47) tem o TIPO
    ajustavel. A marca vem da coleta; a chave estavel da categoria "Transferencias" cobre os
    lancamentos importados antes de a tag existir (sem migracao de dados).
    """
    if not is_imported(transaction):
        return frozenset()
    if eh_transferencia_interna(transaction) or categoria_chave == CHAVE_DA_TRANSFERENCIA:
        return FATOS_DA_TRANSFERENCIA_INTERNA
    return frozenset()
# ⚙️ [FIM: DOMÍNIO - PROVENANCE - FATOS LIBERADOS]


# ⚙️ [INÍCIO: DOMÍNIO - PROVENANCE - ASSERT EDITABLE]
def assert_editable(
    transaction: Any,
    payload: dict[str, Any],
    *,
    liberar: frozenset[str] = frozenset(),
) -> None:
    """Levanta `ValueError` se o payload tentar reescrever um fato de lancamento importado.

    `liberar` sao os fatos que ESTE lancamento admite ajustar (ver `fatos_liberados`).
    """
    if not is_imported(transaction):
        return
    fatos = [campo for campo in fact_changes(transaction, payload) if campo not in liberar]
    if fatos:
        raise ValueError(
            "Lancamento importado e um fato: nao se altera "
            + ", ".join(fatos)
            + ". Somente o titulo e a categorizacao podem ser ajustados."
        )
# ⚙️ [FIM: DOMÍNIO - PROVENANCE - ASSERT EDITABLE]


# ⚙️ [INÍCIO: DOMÍNIO - PROVENANCE - MARK USER EDITED]
def mark_user_edited(transaction: Any, payload: dict[str, Any]) -> bool:
    """Marca `userEdited` quando o usuario mexeu no que e DELE (§50).

    Titulo, categoria, subcategoria, centro de custo, tags, notas, Fixa/Recorrente e o tipo —
    **e a SITUACAO**: corrigir o status e decisao do dono do dado, e a marca e o que impede o
    proximo reprocesso (ou a sincronizacao do provedor) de desfazer a escolha.
    """
    if any(key in payload for key in USER_OWNED_FIELDS):
        transaction.userEdited = True
        return True
    if "status" in payload and not _same_value(getattr(transaction, "status", None), payload["status"]):
        transaction.userEdited = True
        return True
    return False
# ⚙️ [FIM: DOMÍNIO - PROVENANCE - MARK USER EDITED]
# ⚙️ [FIM: DOMÍNIO - PROVENANCE]

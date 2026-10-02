# ⚙️ [INÍCIO: DOMÍNIO - PROVENANCE]
"""Quem pode alterar um lancamento (§50).

Regra do produto: o dono do dado organiza como quiser — **tipo** (receita/despesa/transferencia),
**destino**, **titulo**, **categoria**, subcategoria, centro de custo e anotacoes sao DELE.

O que NAO se reescreve sao os FATOS do extrato: **valor**, **data**, **cartao** e a **CONTA DE
ORIGEM ORIGINAL** (`originalAccountId`) — aconteceram. E tambem o **VINCULO** com a importacao
(`importJobId`, `externalId`, `originalDescription`): e ele que mantem o rastro de que aquele
lancamento veio de fora, com o lote e o id do provedor visiveis na tela (painel Origem). O fato
importado continua no historico de importacao, mesmo depois de o usuario ajustar o resto.

A **conta ATUAL** (`accountId`) NAO entra nos fatos (§47): a direcao de uma transferencia de uma
ponta so e' leitura nossa, nao fato do extrato — o usuario pode ajustar a conta de origem (ex.:
dizer que o dinheiro saiu de uma CONTA de investimento), e isso marca `userEdited` para nenhum
reprocesso desfazer. O valor ORIGINAL fica guardado em `originalAccountId`.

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

# FATOS: o que aconteceu no extrato. Valor, data, cartao, a CONTA DE ORIGEM ORIGINAL, a origem e os
# ids do provedor nao mudam — nem que o usuario queira (ele nao pode reescrever o extrato).
#
# A CONTA ATUAL (`accountId`) NAO esta aqui (§47): quando o provedor diz que o dinheiro apenas mudou
# de conta, o lancamento entra como PONTA UNICA (receita/despesa) e a direcao (a origem) e leitura
# nossa, nao fato do extrato — quem sabe de onde o dinheiro saiu de verdade e o dono do dado. Mudar
# a conta marca `userEdited` (USER_OWNED_FIELDS) e o valor original continua em `originalAccountId`.
#
# O TIPO tambem nao esta aqui, pelo mesmo motivo (a marca da coleta continua em
# `TAG_TRANSFERENCIA_INTERNA`, que o pareamento usa).
#
# A SITUACAO (`status`) NAO esta aqui: corrigir "pendente -> pago" (ou o inverso) e decisao do
# dono do dado e nao reescreve o extrato — valor, data e contraparte continuam os mesmos. Num
# lancamento do Mercado Pago o provedor continua informando a situacao, mas so sobrescreve o que
# o usuario NAO assumiu (`userEdited` — ver `routers/mercadopago._sincronizar_status`).
FACT_FIELDS = frozenset(
    {
        "amount",
        "date",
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
        # §50: a CONTA DE ORIGEM ORIGINAL tambem e fato — a conta ATUAL pode ser organizada pelo
        # usuario, mas o valor de origem (o que a linha tinha ao entrar) nunca se reescreve.
        "originalAccountId",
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
# NAO e uma trava: e o que o PAREAMENTO (§52) usa para reconhecer as duas pontas.
TAG_TRANSFERENCIA_INTERNA = "transferencia-interna"

# O que o usuario PODE ajustar: o tipo/destino, o titulo e a categorizacao (+ anotacoes).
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
# `type`/`toAccountId` entram porque ajustar o tipo e a direcao e o usuario ASSUMINDO o lancamento
# (a ponta unica de uma transferencia entre contas proprias entra como receita/despesa, e a
# direcao ali e leitura nossa) — e e isso que impede o pareamento (§52) de desfazer a escolha.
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
        # §47/§50: a CONTA DE ORIGEM tambem e organizacao do usuario — ajusta-la marca `userEdited`
        # (o valor original fica em `originalAccountId`).
        "accountId",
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


# ⚙️ [INÍCIO: DOMÍNIO - PROVENANCE - ASSERT EDITABLE]
def assert_editable(transaction: Any, payload: dict[str, Any]) -> None:
    """Levanta `ValueError` se o payload tentar reescrever um fato de lancamento importado.

    Sao fatos: VALOR, DATA, CARTAO, a CONTA DE ORIGEM ORIGINAL (`originalAccountId`) e o VINCULO
    com a importacao (`importJobId`, `externalId`, `originalDescription`). Tipo, conta de origem
    ATUAL, destino, titulo, categoria e anotacoes sao do usuario (§50).

    """
    if not is_imported(transaction):
        return
    fatos = fact_changes(transaction, payload)
    if fatos:
        raise ValueError(
            "Lancamento importado: valor, data, cartao e a conta de ORIGEM original vem do extrato "
            "e nao mudam ("
            + ", ".join(fatos)
            + "). Tipo, conta de origem ATUAL, destino, titulo, categoria e anotacoes podem ser "
            "ajustados."
        )
# ⚙️ [FIM: DOMÍNIO - PROVENANCE - ASSERT EDITABLE]


# ⚙️ [INÍCIO: DOMÍNIO - PROVENANCE - MARK USER EDITED]
def mark_user_edited(transaction: Any, payload: dict[str, Any]) -> bool:
    """Marca `userEdited` quando o usuario mexeu no que e DELE (§50).

    Tipo/destino, titulo, categoria, subcategoria, centro de custo, tags, notas, Fixa/Recorrente —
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

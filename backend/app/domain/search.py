# ⚙️ [INÍCIO: DOMÍNIO - SEARCH]
'''Busca unica do app: o mesmo termo encontra o que a tela mostra.

Extraida de `routers/transactions.py` para ser a regua UNICA da lista de Transacoes e da fila da
Conciliacao. Sem esta extracao, a Conciliacao teria uma segunda busca (e os dois lugares
divergiriam ao primeiro ajuste).
'''
from __future__ import annotations

from typing import Any

from sqlalchemy import String, func, or_, select

from ..models import Account, Category, Transaction


# ⚙️ [INÍCIO: DOMÍNIO - SEARCH - BUSCA EM TODAS AS COLUNAS]
def busca_em_todas_as_colunas(termo: str) -> Any:
    '''§65: a BUSCA cobre TODAS as colunas da tela (texto, nomes resolvidos, data e valor).

    Antes casava so a `description`. Agora: descricao + nome ORIGINAL (§53), anotacoes (`notes`), id
    externo, CONTRA-PARTES (JSON — traz o estabelecimento/pessoa), a DATA (`YYYY-MM-DD`), o NOME da
    categoria e o NOME da conta (origem OU destino) — exatamente os valores que a tabela mostra.
    Quando o termo e um NUMERO, casa tambem o VALOR (a coluna e numerica; um `ilike` nela dependeria
    do formato de cada banco). A regua e a MESMA na lista e no `/count`.
    '''
    like = f'%{termo}%'
    condicoes = [
        Transaction.description.ilike(like),
        Transaction.originalDescription.ilike(like),
        Transaction.notes.ilike(like),
        Transaction.externalId.ilike(like),
        Transaction.type.ilike(like),
        Transaction.status.ilike(like),
        Transaction.source.ilike(like),
        Transaction.date.ilike(like),
        # Nomes RESOLVIDOS (a tabela mostra o nome, nao o id): categoria e conta (origem/destino).
        Transaction.categoryId.in_(select(Category.id).where(Category.name.ilike(like))),
        Transaction.accountId.in_(select(Account.id).where(Account.name.ilike(like))),
        Transaction.toAccountId.in_(select(Account.id).where(Account.name.ilike(like))),
        # Contra-partes (JSON): o NOME do estabelecimento/pessoa tambem e conteudo da linha.
        func.cast(Transaction.counterparties, String).ilike(like),
    ]
    # A coluna VALOR e numerica: casa por igualdade quando o termo e um numero (aceita virgula).
    for candidato in (termo, termo.replace(',', '.')):
        try:
            condicoes.append(Transaction.amount == float(candidato))
            break
        except ValueError:
            continue
    return or_(*condicoes)
# ⚙️ [FIM: DOMÍNIO - SEARCH - BUSCA EM TODAS AS COLUNAS]
# ⚙️ [FIM: DOMÍNIO - SEARCH]
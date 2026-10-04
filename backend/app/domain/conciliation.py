# ⚙️ [INÍCIO: DOMÍNIO - CONCILIATION]
'''Transferencias SEM CONTRAPARTE — os casos que a Conciliacao (§44) precisa resolver.

Uma transferencia pode chegar do extrato sem a outra ponta: o provedor move dinheiro entre a
carteira e um POTE (cofrinho) que o app nao tem, ou a conta de destino foi APAGADA depois da
importacao. Sem a ponta, o dinheiro anda sem o Saldo sentir (§59) — e o usuario precisa dizer
para onde foi/veio (ou que nao era transferencia).

Este modulo SO DETECTA (leitura pura). A resolucao acontece na Conciliacao, pelo FLUXO UNICO de
escrita (routers/transactions.py::conciliar_transferencia).
'''
from __future__ import annotations

from typing import Any

from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session

from ..models import Account, Transaction
from .provenance import INTERNAL_SOURCES


MOTIVO_SEM_DESTINO = 'SEM_DESTINO'
MOTIVO_ORIGEM_INEXISTENTE = 'ORIGEM_INEXISTENTE'


# ETAPAS da cascata (§44). `triagem` e o valor de APRESENTACAO da coluna NULA (`NULL` no banco):
# o importado/sincronizado nasce sem etapa e o primeiro passo e CLASSIFICAR o tipo.
ETAPA_TRIAGEM = 'triagem'
ETAPA_RECEITA = 'receita'
ETAPA_TRANSFERENCIA = 'transferencia'
ETAPA_CATEGORIA = 'categoria'
ETAPA_CONCLUIDO = 'concluido'

# Ordem da cascata (triagem primeiro; concluidos por ultimo).
ETAPAS = (ETAPA_TRIAGEM, ETAPA_RECEITA, ETAPA_TRANSFERENCIA, ETAPA_CATEGORIA, ETAPA_CONCLUIDO)


# ⚙️ [INÍCIO: DOMÍNIO - CONCILIATION - ETAPA PARA TIPO]
def etapa_para_tipo(tipo: str) -> str:
    '''A ETAPA em que um lancamento entra depois da TRIAGEM, pelo tipo decidido (§44).

    - receita  -> falta a CONTA (onde o dinheiro entrou);
    - transferencia -> faltam as PONTAS (origem/destino);
    - despesa (e qualquer outro) -> falta a CATEGORIA.
    '''
    if tipo == 'transfer':
        return ETAPA_TRANSFERENCIA
    if tipo == 'income':
        return ETAPA_RECEITA
    return ETAPA_CATEGORIA
# ⚙️ [FIM: DOMÍNIO - CONCILIATION - ETAPA PARA TIPO]


# ⚙️ [INÍCIO: DOMÍNIO - CONCILIATION - ETAPA DA LINHA]
def etapa_da_linha(linha: Transaction) -> str:
    '''A etapa de UM lancamento: a coluna gravada, com `NULL` apresentado como `triagem`.'''
    return str(linha.conciliationStage or '') or ETAPA_TRIAGEM
# ⚙️ [FIM: DOMÍNIO - CONCILIATION - ETAPA DA LINHA]


# ⚙️ [INÍCIO: DOMÍNIO - CONCILIATION - ITEM DA FILA]
def item_da_conciliacao(linha: Transaction) -> dict[str, Any]:
    '''O item que a tela de Conciliacao recebe: o lancamento INTEIRO + a `etapa`.

    O `motivo` (quando e transferencia) e decidido por quem tem as CONTAS em maos
    (`fila_da_conciliacao`), porque so ela sabe se a ponta citada ainda existe.
    '''
    item = linha.to_dict()
    item['etapa'] = etapa_da_linha(linha)
    return item
# ⚙️ [FIM: DOMÍNIO - CONCILIATION - ITEM DA FILA]


# ⚙️ [INÍCIO: DOMÍNIO - CONCILIATION - FILA]
def fila_da_conciliacao(db: Session, workspace_id: str, limite: int = 200) -> dict[str, Any]:
    '''A CASCATA inteira de um workspace (§44): os itens agrupados por ETAPA + os contadores.

    Le UMA vez os lancamentos de FORA (importado/sincronizado) e os agrupa pela coluna
    `conciliationStage` (`NULL` = triagem). A lista de cada grupo e LIMITADA (`limite`) — a tela
    nao precisa do historico inteiro — mas o CONTADOR e do conjunto completo.
    '''
    contas_existem = {
        str(identificador)
        for identificador in db.execute(
            select(Account.id).where(Account.workspaceId == workspace_id)
        ).scalars().all()
    }
    linhas = (
        db.execute(
            select(Transaction)
            .where(
                Transaction.workspaceId == workspace_id,
                Transaction.source.notin_(INTERNAL_SOURCES),
            )
            .order_by(Transaction.date.desc(), Transaction.id)
        )
        .scalars()
        .all()
    )

    grupos: dict[str, list[dict[str, Any]]] = {etapa: [] for etapa in ETAPAS}
    counts: dict[str, int] = {etapa: 0 for etapa in ETAPAS}

    for linha in linhas:
        etapa = etapa_da_linha(linha)
        if etapa not in grupos:
            etapa = ETAPA_TRIAGEM
        counts[etapa] += 1
        if len(grupos[etapa]) < limite:
            item = item_da_conciliacao(linha)
            if etapa == ETAPA_TRANSFERENCIA:
                origem = str(linha.accountId or '')
                if origem and origem not in contas_existem:
                    item['motivo'] = MOTIVO_ORIGEM_INEXISTENTE
            grupos[etapa].append(item)

    return {'grupos': grupos, 'counts': counts}
# ⚙️ [FIM: DOMÍNIO - CONCILIATION - FILA]


# ⚙️ [INÍCIO: DOMÍNIO - CONCILIATION - CONDICAO]
def condicao_sem_contraparte():
    '''Condicao SQL da transferencia sem contraparte — a MESMA regua do helper.'''
    origem_valida = Transaction.accountId.in_(select(Account.id))
    destino_valido = Transaction.toAccountId.in_(select(Account.id))
    return and_(
        Transaction.type == 'transfer',
        or_(
            Transaction.toAccountId.is_(None),
            Transaction.toAccountId == '',
            Transaction.accountId.is_(None),
            Transaction.accountId == '',
            ~origem_valida,
            ~destino_valido,
        ),
    )
# ⚙️ [FIM: DOMÍNIO - CONCILIATION - CONDICAO]


# ⚙️ [INÍCIO: DOMÍNIO - CONCILIATION - DETECTAR]
def transferencias_sem_contraparte(db: Session, workspace_id: str) -> list[dict[str, Any]]:
    '''Lista as transferencias do workspace cuja contraparte o app NAO conhece.'''
    contas = {
        str(identificador)
        for identificador in db.execute(
            select(Account.id).where(Account.workspaceId == workspace_id)
        ).scalars().all()
    }
    linhas = (
        db.execute(
            select(Transaction)
            .where(
                Transaction.workspaceId == workspace_id,
                Transaction.type == 'transfer',
            )
            .order_by(Transaction.date.desc())
        )
        .scalars()
        .all()
    )
    casos: list[dict[str, Any]] = []
    for linha in linhas:
        origem = str(linha.accountId or '')
        destino = str(linha.toAccountId or '')
        origem_existe = bool(origem) and origem in contas
        destino_existe = bool(destino) and destino in contas
        if destino and destino_existe and (not origem or origem_existe):
            continue
        motivo = MOTIVO_SEM_DESTINO
        if origem and not origem_existe:
            motivo = MOTIVO_ORIGEM_INEXISTENTE
        casos.append(
            {
                'transactionId': str(linha.id),
                'date': str(linha.date or ''),
                'description': str(linha.description or ''),
                'amount': float(linha.amount or 0),
                'accountId': origem,
                'toAccountId': destino,
                'accountExists': origem_existe,
                'toAccountExists': destino_existe,
                'motivo': motivo,
                'reconciled': bool(linha.reconciled),
            }
        )
    return casos
# ⚙️ [FIM: DOMÍNIO - CONCILIATION - DETECTAR]
# ⚙️ [FIM: DOMÍNIO - CONCILIATION]
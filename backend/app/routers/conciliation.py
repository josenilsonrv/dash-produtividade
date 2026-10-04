# 🔄 [INÍCIO: ROTA - CONCILIATION]
'''Conciliacao em CASCATA (§44).

O lancamento IMPORTADO/sincronizado percorre a cascata:

- TRIAGEM (a etapa nasce vazia): o usuario diz se e RECEITA, TRANSFERENCIA ou DESPESA;
- RECEITA: falta escolher a CONTA onde o dinheiro entrou;
- TRANSFERENCIA: faltam as PONTAS (origem = o que sai; destino = o que entra);
- CATEGORIA: falta a CATEGORIA (de despesa OU de receita ja com conta);
- CONCLUIDO: terminou (sai da cascata).

Uma transferencia pode chegar do extrato sem a outra ponta (o POTE do Mercado Pago que o app nao
tem, ou a conta de destino que foi APAGADA) — daí a resolucao das PONTAS.

A REGUA de escrita e a mesma do resto do app: `domain.lancamentos.atualizar` (reverte/aplica saldo e
marca `userEdited`, §50), `balances.assert_pagamento_em_conta_corrente` (§59) e re-base do saldo
(`saldo_das_movimentacoes`) das contas `app` tocadas.
'''
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from ..db import get_db
from ..domain.balances import assert_pagamento_em_conta_corrente, saldo_das_movimentacoes
from ..domain.conciliation import (
    ETAPA_CATEGORIA,
    ETAPA_CONCLUIDO,
    ETAPA_TRANSFERENCIA,
    etapa_para_tipo,
    fila_da_conciliacao,
    transferencias_sem_contraparte,
)
from ..domain.ignored import registrar_desfeitos
from ..domain.lancamentos import (
    atualizar as atualizar_lancamento,
    categoria_de_transferencia,
    remover as remover_lancamento,
)
from ..domain.provenance import assert_editable
from ..models import Account, Transaction
from ..security import get_current_user_id, owned_workspace_ids

router = APIRouter(prefix='/api/conciliation', tags=['conciliation'])


# 🔄 [INÍCIO: ROTA - CONCILIATION - ACHAR]
def _achar(db: Session, transaction_id: str, user_id: str | None) -> Transaction:
    '''Carrega o lancamento e confere a posse.'''
    row = db.get(Transaction, transaction_id)
    if row is None:
        raise HTTPException(404, 'Transacao nao encontrada.')
    if user_id is not None and row.workspaceId not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, 'Acesso negado.')
    return row
# 🔄 [FIM: ROTA - CONCILIATION - ACHAR]


# 🔄 [INÍCIO: ROTA - CONCILIATION - REBASEAR]
def _rebasear(db: Session, row: Transaction) -> None:
    '''Re-baseia o saldo DAS CONTAS `app` tocadas (§48/§F1) — cura resíduo dos casos antigos.

    Conta `app` tem o saldo DERIVADO das movimentacoes; conta `institution` (Open Finance) tem o
    saldo da instituicao e NAO e tocada.
    '''
    for conta_id in {str(c) for c in (row.accountId, row.toAccountId) if c}:
        conta = db.get(Account, conta_id)
        if conta is not None and getattr(conta, 'balanceSource', 'app') == 'app':
            conta.balance = saldo_das_movimentacoes(db, conta.id)
# 🔄 [FIM: ROTA - CONCILIATION - REBASEAR]


# 🔄 [INÍCIO: ROTA - CONCILIATION - APLICAR EDICAO]
def _aplicar(db: Session, row: Transaction, dados: dict[str, Any]) -> None:
    '''Escreve pela REGUA do app: §50 (o que e do usuario pode mudar), §59 (pago so em corrente).'''
    try:
        assert_editable(row, dados)
    except ValueError as exc:
        raise HTTPException(409, str(exc)) from exc

    try:
        assert_pagamento_em_conta_corrente(db, {**row.to_dict(), **dados})
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc

    atualizar_lancamento(db, row, dados)
# 🔄 [FIM: ROTA - CONCILIATION - APLICAR EDICAO]


# 🔄 [INÍCIO: ROTA - CONCILIATION - LISTAR]
@router.get('/transfers')
def listar_transferencias(
    workspaceId: str,
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> list[dict[str, Any]]:
    '''As transferencias IMPORTADAS do workspace cuja contraparte o app NAO conhece (§44).'''
    if user_id is not None and workspaceId not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, 'Acesso negado.')
    return transferencias_sem_contraparte(db, workspaceId)
# 🔄 [FIM: ROTA - CONCILIATION - LISTAR]


# 🔄 [INÍCIO: ROTA - CONCILIATION - FILA]
@router.get('/queue')
def fila(
    workspaceId: str = Query(..., alias='workspaceId'),
    limite: int = Query(200, ge=1, le=1000),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    '''A CASCATA de um workspace: itens agrupados por ETAPA + contadores (§44).'''
    if user_id is not None and workspaceId not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, 'Acesso negado.')
    return fila_da_conciliacao(db, workspaceId, limite=limite)
# 🔄 [FIM: ROTA - CONCILIATION - FILA]


# 🔄 [INÍCIO: ROTA - CONCILIATION - CLASSIFICAR]
@router.post('/{transaction_id}/classify')
def classificar(
    transaction_id: str,
    payload: dict[str, Any] = Body(default={}),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    '''TRIAGEM (§44): o usuario diz se e RECEITA, TRANSFERENCIA ou DESPESA.

    Com `semCategoria`, o item ja CONCLUI — sem passar pela etapa da categoria (§64: "sem
    categoria" e uma escolha legitima). Caso contrario ele cai na etapa do tipo
    (`etapa_para_tipo`): receita -> CONTA; transferencia -> PONTAS; despesa -> CATEGORIA.
    '''
    row = _achar(db, transaction_id, user_id)

    tipo = str(payload.get('type') or '').strip().lower()
    if tipo not in ('income', 'expense', 'transfer'):
        raise HTTPException(422, 'type deve ser income, expense ou transfer.')
    sem_categoria = bool(payload.get('semCategoria'))

    dados: dict[str, Any] = {'type': tipo}
    if tipo == 'transfer':
        dados['categoryId'] = categoria_de_transferencia(db, user_id=user_id)
        dados['categorySource'] = 'system'
        dados['conciliationStage'] = ETAPA_TRANSFERENCIA
    else:
        # Tipo diferente de transferencia zera o destino (nao faz sentido em receita/despesa).
        dados['toAccountId'] = None
        dados['conciliationStage'] = ETAPA_CONCLUIDO if sem_categoria else etapa_para_tipo(tipo)

    _aplicar(db, row, dados)
    # `reconciled` e o ESPELHO booleano de "concluido" (compatibilidade do filtro §44).
    row.reconciled = row.conciliationStage == ETAPA_CONCLUIDO
    _rebasear(db, row)
    db.commit()
    db.refresh(row)
    return row.to_dict()
# 🔄 [FIM: ROTA - CONCILIATION - CLASSIFICAR]


# 🔄 [INÍCIO: ROTA - CONCILIATION - DEFINIR CONTA]
@router.post('/{transaction_id}/account')
def definir_conta(
    transaction_id: str,
    payload: dict[str, Any] = Body(default={}),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    '''Etapa RECEITA (§44): escolhe a CONTA onde o dinheiro entrou. O item passa a CATEGORIA.'''
    row = _achar(db, transaction_id, user_id)
    conta = str(payload.get('accountId') or '').strip()
    if conta and db.get(Account, conta) is None:
        raise HTTPException(404, 'Conta nao encontrada.')
    dados: dict[str, Any] = {'conciliationStage': ETAPA_CATEGORIA}
    if conta:
        dados['accountId'] = conta
    _aplicar(db, row, dados)
    row.reconciled = row.conciliationStage == ETAPA_CONCLUIDO
    _rebasear(db, row)
    db.commit()
    db.refresh(row)
    return row.to_dict()
# 🔄 [FIM: ROTA - CONCILIATION - DEFINIR CONTA]


# 🔄 [INÍCIO: ROTA - CONCILIATION - DEFINIR CATEGORIA]
@router.post('/{transaction_id}/category')
def definir_categoria(
    transaction_id: str,
    payload: dict[str, Any] = Body(default={}),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    '''Etapa CATEGORIA (§44): define a categoria (de despesa OU de receita) e CONCLUI o item.'''
    row = _achar(db, transaction_id, user_id)
    categoria = str(payload.get('categoryId') or '').strip()
    dados: dict[str, Any] = {'conciliationStage': ETAPA_CONCLUIDO}
    if categoria:
        dados['categoryId'] = categoria
    _aplicar(db, row, dados)
    row.reconciled = row.conciliationStage == ETAPA_CONCLUIDO
    db.commit()
    db.refresh(row)
    return row.to_dict()
# 🔄 [FIM: ROTA - CONCILIATION - DEFINIR CATEGORIA]


# 🔄 [INÍCIO: ROTA - CONCILIATION - DESCARTAR]
@router.post('/{transaction_id}/discard')
def descartar(
    transaction_id: str,
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, bool]:
    '''DESCARTA um lancamento que nao deveria existir (§44).

    Registra o `externalId` como DESFEITO (`ignored`, §R4) — para a sincronizacao do provedor nao
    recriar — e REMOVE pelo fluxo unico (`remover_lancamento` reverte o saldo). Conta `app` tocada
    e re-baseada.
    '''
    row = _achar(db, transaction_id, user_id)

    external_id = str(getattr(row, 'externalId', '') or '').strip()
    if external_id:
        registrar_desfeitos(db, row.workspaceId, [external_id], str(row.source or ''))

    removidas = {str(c) for c in (row.accountId, row.toAccountId) if c}
    remover_lancamento(db, row)
    db.flush()

    for conta_id in removidas:
        conta = db.get(Account, conta_id)
        if conta is not None and getattr(conta, 'balanceSource', 'app') == 'app':
            conta.balance = saldo_das_movimentacoes(db, conta.id)

    db.commit()
    return {'ok': True}
# 🔄 [FIM: ROTA - CONCILIATION - DESCARTAR]



# 🔄 [INÍCIO: ROTA - CONCILIATION - RESOLVER]
@router.post('/transfers/{transaction_id}/resolve')
def resolver_transferencia(
    transaction_id: str,
    payload: dict[str, Any] = Body(default={}),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    '''RESOLVE uma transferencia cuja contraparte o app NAO conhece (§44).

    A Conciliacao manda UMA das intencoes:

    - definir a ponta que falta (`destinoId` e/ou `origemId`): vira transferencia COMPLETA, com a
      categoria NEUTRA de transferencia;
    - `converterPara` (`income`/`expense`) + `accountId`: NAO era transferencia (saida/entrada real)
      — o tipo muda e o efeito no saldo segue o fluxo unico.

    Ao final marca `reconciled=true` e re-baseia o saldo das contas `app` tocadas.
    '''
    row = _achar(db, transaction_id, user_id)

    dados: dict[str, Any] = {}
    converter = str(payload.get('converterPara') or '').strip().lower()
    if converter:
        if converter not in ('income', 'expense'):
            raise HTTPException(422, 'converterPara deve ser income ou expense.')
        dados['type'] = converter
        dados['toAccountId'] = None
        # Converter NAO era transferencia: a etapa segue o tipo (receita -> CONTA; despesa -> CATEGORIA).
        dados['conciliationStage'] = etapa_para_tipo(converter)
        conta = str(payload.get('accountId') or row.accountId or '').strip()
        if conta:
            dados['accountId'] = conta
    else:
        origem = str(payload.get('origemId') or row.accountId or '').strip()
        destino = str(payload.get('destinoId') or row.toAccountId or '').strip()
        if not destino and not origem:
            raise HTTPException(422, 'Informe a conta que falta (origemId/destinoId).')
        if origem and destino and origem == destino:
            raise HTTPException(
                422,
                'A origem e o destino nao podem ser a MESMA conta (vira credito sem contrapartida).',
            )
        dados['type'] = 'transfer'
        if origem:
            dados['accountId'] = origem
        if destino:
            dados['toAccountId'] = destino
        dados['categoryId'] = categoria_de_transferencia(db, user_id=user_id)
        dados['categorySource'] = 'system'
        dados['conciliationStage'] = ETAPA_CONCLUIDO

    _aplicar(db, row, dados)
    row.reconciled = row.conciliationStage == ETAPA_CONCLUIDO
    db.flush()

    _rebasear(db, row)
    db.commit()
    db.refresh(row)
    return row.to_dict()
# 🔄 [FIM: ROTA - CONCILIATION - RESOLVER]
# 🔄 [FIM: ROTA - CONCILIATION]

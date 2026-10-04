# 🔄 [INÍCIO: ROTA - CONCILIATION]
'''Conciliacao das TRANSFERENCIAS SEM CONTRAPARTE (§44).

Uma transferencia pode chegar do extrato sem a outra ponta (o POTE do Mercado Pago que o app nao
tem, ou a conta de destino que foi APAGADA). Sem a ponta, o dinheiro ANDA sem o Saldo sentir — e o
usuario precisa dizer para onde foi/veio (ou que NAO era transferencia).

Estes dois endpoints levam o caso a tela de Conciliacao:
- GET  /api/conciliation/transfers             -> a lista (deteccao, leitura pura);
- POST /api/conciliation/transfers/{id}/resolve -> a resolucao (fluxo unico de escrita).

A REGUA de escrita e a mesma do resto do app: `domain.lancamentos.atualizar` (reverte/aplica saldo e
marca `userEdited`, §50), `balances.assert_pagamento_em_conta_corrente` (§59) e re-base do saldo
(`saldo_das_movimentacoes`) das contas `app` tocadas.
'''
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException
from sqlalchemy.orm import Session

from ..db import get_db
from ..domain.balances import assert_pagamento_em_conta_corrente, saldo_das_movimentacoes
from ..domain.conciliation import transferencias_sem_contraparte
from ..domain.lancamentos import atualizar as atualizar_lancamento, categoria_de_transferencia
from ..domain.provenance import assert_editable
from ..models import Account, Transaction
from ..security import get_current_user_id, owned_workspace_ids

router = APIRouter(prefix='/api/conciliation', tags=['conciliation'])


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
    row = db.get(Transaction, transaction_id)
    if row is None:
        raise HTTPException(404, 'Transacao nao encontrada.')
    if user_id is not None and row.workspaceId not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, 'Acesso negado.')

    dados: dict[str, Any] = {}
    converter = str(payload.get('converterPara') or '').strip().lower()
    if converter:
        if converter not in ('income', 'expense'):
            raise HTTPException(422, 'converterPara deve ser income ou expense.')
        dados['type'] = converter
        dados['toAccountId'] = None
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

    # §50: tipo, conta de origem ATUAL, destino e categoria sao do usuario — o ajuste e permitido.
    try:
        assert_editable(row, dados)
    except ValueError as exc:
        raise HTTPException(409, str(exc)) from exc

    # §59: o estado FINAL precisa de uma conta CORRENTE numa das pontas.
    try:
        assert_pagamento_em_conta_corrente(db, {**row.to_dict(), **dados})
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc

    atualizar_lancamento(db, row, dados)
    row.reconciled = True
    db.flush()

    # Re-base do saldo das contas `app` tocadas: cura o desalinhamento dos casos antigos.
    for conta_id in {str(c) for c in (row.accountId, row.toAccountId) if c}:
        conta = db.get(Account, conta_id)
        if conta is not None and getattr(conta, 'balanceSource', 'app') == 'app':
            conta.balance = saldo_das_movimentacoes(db, conta.id)

    db.commit()
    db.refresh(row)
    return row.to_dict()
# 🔄 [FIM: ROTA - CONCILIATION - RESOLVER]
# 🔄 [FIM: ROTA - CONCILIATION]
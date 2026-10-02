# 🔄 [INÍCIO: ROTA - ACCOUNTS]
"""Exclusao de CONTA com LIMPEZA das referencias (§47 / §F1).

Excluir a conta pelo CRUD generico apagava so a LINHA: a REGRA de transferencia
(`CategoryRule.toAccountId`) e os lancamentos de transferencia (`Transaction.toAccountId`)
seguiam apontando para um id que nao existe mais. O efeito era caro — cada sincronizacao que
casava a regra criava um `transfer` para o destino FANTASMA: o dinheiro saia da conta de origem
e NAO entrava em lugar nenhum (`balances.adjust_account` ignora conta inexistente), deixando o
Saldo errado. Foi o que fez um usuario ver o Mercado Pago em -R$ 4.549,70 com R$ 6.143,72
"sumidos" em 157 transferencias para uma conta que ele havia excluido.

Regra da casa: excluir uma conta NAO deixa referencia pendurada. A LEITURA
(`GET /api/accounts`) continua no CRUD generico; so a EXCLUSAO vem para ca.
"""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..domain.balances import reconciliar_saldos
from ..models import Account, CategoryRule, Transaction
from ..security import get_current_user_id, owned_workspace_ids

router = APIRouter(prefix="/api/accounts", tags=["accounts"])


# 🔄 [INÍCIO: ROTA - ACCOUNTS - DELETE ACCOUNT]
@router.delete("/{account_id}")
def delete_account(
    account_id: str,
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Exclui a conta e LIMPA o que apontava para ela.

    - **Regras de transferencia** com esta conta como destino: o destino sai e a regra e
      **PAUSADA** (`active=False`). Sem a pausa, ela continuaria convertendo lancamentos em
      `transfer` apontando para um destino que nao existe — e o dinheiro sumiria da conta de
      origem.
    - **Lancamentos** com esta conta como DESTINO (`toAccountId`): a referencia e limpa.

    Devolve os contadores do que foi limpo, para a tela poder dizer o que aconteceu.
    """
    conta = db.get(Account, account_id)
    if conta is None:
        raise HTTPException(404, "Conta nao encontrada.")
    if user_id is not None and conta.workspaceId not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, "Acesso negado.")

    regras = (
        db.execute(select(CategoryRule).where(CategoryRule.toAccountId == account_id))
        .scalars()
        .all()
    )
    for regra in regras:
        regra.toAccountId = None
        if str(regra.type or "") == "transfer":
            regra.active = False

    transferencias = (
        db.execute(select(Transaction).where(Transaction.toAccountId == account_id))
        .scalars()
        .all()
    )
    # Workspaces tocados pela limpeza: e' neles que o saldo pode ter ficado desalinhado.
    workspaces_afetados = {str(conta.workspaceId)} if conta.workspaceId else set()
    for linha in transferencias:
        linha.toAccountId = None
        if linha.workspaceId:
            workspaces_afetados.add(str(linha.workspaceId))

    db.delete(conta)
    db.flush()
    # RE-BASE (§Saldo): remover as referencias acima muda o que as contas vizinhas deveriam mostrar.
    # Sem este reajuste, um saldo JA' desalinhado dos lancamentos continuaria mentindo — foi assim
    # que nasceu um residuo real de R$ -20 numa conta (a reversao posterior subtraiu uma perna que
    # nunca tinha sido somada). Recalcula as contas `app` dos workspaces afetados.
    saldos_ajustados = reconciliar_saldos(db, workspaces_afetados)
    db.commit()
    return {
        "ok": True,
        "limpeza": {"categoryRules": len(regras), "transfers": len(transferencias)},
        "saldosReconciliados": saldos_ajustados,
    }
# 🔄 [FIM: ROTA - ACCOUNTS - DELETE ACCOUNT]
# 🔄 [FIM: ROTA - ACCOUNTS]

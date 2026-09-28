# 🔄 [INÍCIO: ROTA - PATRIMONY]
"""Movimentacao de patrimonio (aporte/resgate/rendimento de meta, investimento e item).

Acao de DOMINIO: mexe na subcategoria E cria o lancamento vinculado na MESMA transacao. O CRUD
generico nao serve — ele nao sabe fazer as duas coisas juntas (e um lancamento avulso nao mexeria
no investimento).
"""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException
from sqlalchemy.orm import Session

from ..db import get_db
from ..domain.patrimony_movements import (
    ALVO_POR_CHAVE,
    APORTE,
    CAMPO_DE_VALOR,
    RENDIMENTO,
    novo_valor,
    registrar,
    tipo_inverso,
)
from ..models import Transaction
from ..security import get_current_user_id, owned_workspace_ids

router = APIRouter(prefix="/api/patrimony", tags=["patrimonio"])


# 🔄 [INÍCIO: ROTA - PATRIMONY - CHECK]
def _check(user_id: str | None, db: Session, workspace_id: str | None) -> None:
    if user_id is not None and workspace_id and workspace_id not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, "Acesso negado.")
# 🔄 [FIM: ROTA - PATRIMONY - CHECK]


# 🔄 [INÍCIO: ROTA - PATRIMONY - REGISTRAR MOVIMENTACAO]
@router.post("/movements", status_code=201)
def create_movement(
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Registra a movimentacao e devolve o LANCAMENTO VINCULADO + a subcategoria atualizada."""
    alvo = str(payload.get("alvo") or "")
    alvo_id = str(payload.get("alvoId") or "")
    workspace_id = payload.get("workspaceId")

    if alvo == "goal":
        from ..models import Goal

        meta = db.get(Goal, alvo_id) if alvo_id else None
        if meta is not None:
            _check(user_id, db, meta.workspaceId or workspace_id)
    elif alvo in ALVO_POR_CHAVE:
        entidade = ALVO_POR_CHAVE[alvo][1]
        row = db.get(entidade, alvo_id) if alvo_id else None
        if row is not None:
            _check(user_id, db, getattr(row, "workspaceId", None) or workspace_id)

    try:
        lancamento, atualizada = registrar(
            db,
            alvo=alvo,
            alvo_id=alvo_id,
            tipo=str(payload.get("tipo") or ""),
            valor=float(payload.get("valor") or payload.get("amount") or 0),
            date=payload.get("date"),
            account_id=payload.get("accountId"),
            category_id=payload.get("categoryId"),
            workspace_id=workspace_id,
            user_id=user_id,
        )
    except ValueError as exc:
        db.rollback()  # recusa nao deixa nenhuma metade aplicada
        raise HTTPException(422, str(exc)) from exc

    db.commit()
    db.refresh(lancamento)
    db.refresh(atualizada)
    return {"transaction": lancamento.to_dict(), "alvo": atualizada.to_dict(), "alvoTipo": alvo}
# 🔄 [FIM: ROTA - PATRIMONY - REGISTRAR MOVIMENTACAO]


# 🔄 [INÍCIO: ROTA - PATRIMONY - DESFAZER MOVIMENTACAO]
@router.delete("/movements/{transaction_id}")
def delete_movement(
    transaction_id: str,
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Desfaz a movimentacao: recompõe a subcategoria e apaga o lancamento vinculado.

    O tipo e deduzido do proprio lancamento (transfer com conta de origem = aporte; transfer com
    destino = resgate; income = rendimento) — o lancamento e o registro do que aconteceu.
    """
    lancamento = db.get(Transaction, transaction_id)
    if lancamento is None:
        raise HTTPException(404, "Lancamento da movimentacao nao encontrado.")
    _check(user_id, db, lancamento.workspaceId)

    alvo = ""
    alvo_id = ""
    for chave, (campo, _entidade) in ALVO_POR_CHAVE.items():
        valor = getattr(lancamento, campo, None)
        if valor:
            alvo, alvo_id = chave, str(valor)
            break
    if not alvo_id:
        raise HTTPException(422, "Este lancamento nao e uma movimentacao de patrimonio.")

    campo_vinculo, entidade = ALVO_POR_CHAVE[alvo]
    alvo_row = db.get(entidade, alvo_id)
    if alvo_row is None:
        raise HTTPException(404, "Subcategoria de patrimonio nao encontrada.")

    tipo = RENDIMENTO if lancamento.type == "income" else (APORTE if lancamento.accountId else "resgate")
    valor = float(lancamento.amount or 0)

    # Recompõe a subcategoria com a operação inversa — pelo SINAL do efeito, não pelo rótulo:
    # desfazer um rendimento REDUZ o valor (como um resgate), não soma de novo.
    campo_valor = CAMPO_DE_VALOR[alvo]
    atualizado = novo_valor(tipo_inverso(tipo), valor, float(getattr(alvo_row, campo_valor) or 0))
    if alvo == "investment":
        alvo_row.currentValue = atualizado
        if tipo != RENDIMENTO:
            principal = float(alvo_row.amount or 0) + (-valor if tipo == APORTE else valor)
            alvo_row.amount = max(principal, 0.0)
    elif alvo == "goal":
        alvo_row.currentAmount = atualizado
    else:
        alvo_row.amount = atualizado

    # O fluxo unico reverte o efeito no saldo antes de apagar.
    from ..domain.lancamentos import remover as remover_lancamento

    remover_lancamento(db, lancamento)
    db.commit()
    db.refresh(alvo_row)
    return {"ok": True, "alvo": alvo_row.to_dict(), "alvoTipo": alvo}
# 🔄 [FIM: ROTA - PATRIMONY - DESFAZER MOVIMENTACAO]
# 🔄 [FIM: ROTA - PATRIMONY]

# 🔄 [INÍCIO: ROTA - INVENTORY]
"""Estoque: movimentos recalculam o saldo do produto (port de `AppContext`, §35)."""
from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..domain.defaults import conta_padrao
from ..domain.inventory import (
    chave_do_lancamento,
    lancamento_do_movimento,
    natureza_do_movimento,
    valor_do_movimento,
)
from ..domain.lancamentos import criar as criar_lancamento
from ..domain.system_categories import garantir_categoria_estoque
from ..models import InventoryMovement, InventoryProduct, Transaction
from ..schemas import SCHEMAS_BY_TABLE
from ..security import get_current_user_id, owned_workspace_ids

router = APIRouter(prefix="/api/inventory", tags=["estoque"])
SCHEMA_TRANSACTION = SCHEMAS_BY_TABLE["transactions"]


# 🔄 [INÍCIO: ROTA - INVENTORY - VALIDATE TRANSACTION]
def _validate_transaction(payload: dict[str, Any]) -> dict[str, Any]:
    """Valida o lancamento gerado com a mesma regra do CRUD de transacoes."""
    try:
        return SCHEMA_TRANSACTION(**payload).model_dump(exclude_unset=True)
    except ValidationError as exc:
        raise HTTPException(422, exc.errors()) from exc
# 🔄 [FIM: ROTA - INVENTORY - VALIDATE TRANSACTION]


# 🔄 [INÍCIO: ROTA - INVENTORY - TOTAL POR NATUREZA]
def _total_por_natureza(itens: list[dict[str, Any]]) -> dict[str, float]:
    """Soma dos lancamentos por natureza (`expense`/`income`) — o resumo que a previa mostra."""
    total: dict[str, float] = {}
    for item in itens:
        natureza = str(item.get("type") or "")
        total[natureza] = round(total.get(natureza, 0.0) + float(item.get("amount") or 0), 2)
    return total
# 🔄 [FIM: ROTA - INVENTORY - TOTAL POR NATUREZA]


# 🔄 [INÍCIO: ROTA - INVENTORY - CHECK]
def _check(user_id: str | None, db: Session, workspace_id: str | None) -> None:
    if user_id is not None and workspace_id and workspace_id not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, "Acesso negado.")



@router.post("/movements", status_code=201)
# 🔄 [FIM: ROTA - INVENTORY - CHECK]
# 🔄 [INÍCIO: ROTA - INVENTORY - CREATE MOVEMENT]
def create_movement(
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Registra entrada/saida/ajuste e recalcula a quantidade do produto."""
    product_id = payload.get("productId")
    product = db.get(InventoryProduct, product_id) if product_id else None
    if product is None:
        raise HTTPException(404, "Produto nao encontrado.")

    quantity = float(payload.get("quantity") or 0)
    if quantity < 0:
        raise HTTPException(422, "quantity nao pode ser negativa.")

    movement_type = payload.get("type") or "in"
    _check(user_id, db, product.workspaceId or payload.get("workspaceId"))

    movement = InventoryMovement(
        id=str(uuid.uuid4()),
        workspaceId=payload.get("workspaceId") or product.workspaceId,
        productId=product_id,
        type=movement_type,
        quantity=quantity,
        date=str(payload.get("date") or ""),
        unitCost=payload.get("unitCost"),
        notes=payload.get("notes"),
    )
    db.add(movement)

    current = float(product.quantity or 0)
    if movement_type == "in":
        next_quantity = current + quantity
    elif movement_type == "out":
        next_quantity = current - quantity
    else:  # ajuste: define o saldo final
        next_quantity = quantity
    product.quantity = max(next_quantity, 0)

    db.commit()
    db.refresh(movement)
    db.refresh(product)
    return {"movement": movement.to_dict(), "product": product.to_dict()}


@router.post("/movements/financeiro/lote")
# 🔄 [FIM: ROTA - INVENTORY - CREATE MOVEMENT]
# 🔄 [INÍCIO: ROTA - INVENTORY - LANCAR MOVIMENTOS EM LOTE]
def lancar_movimentos_em_lote(
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Lanca no financeiro as movimentacoes que ainda nao tem lancamento (§54, R2).

    Lista as movimentacoes sem par em `transactions.externalId` (`estoque:<id>`), calcula o
    lancamento de cada uma e:

    - `preview=true`: devolve `{quantidade, totalPorNatureza, itens}` **sem gravar nada** (nem a
      categoria de sistema, que so existe de fato na confirmacao);
    - `preview=false`: grava todas, idempotente (rodar de novo nao duplica).

    Perda, quebra e ajuste mexem na QUANTIDADE: ficam de fora por nao moverem dinheiro.
    """
    preview = bool(payload.get("preview"))

    consulta = select(InventoryMovement).order_by(InventoryMovement.date)
    if user_id is not None:
        consulta = consulta.where(
            InventoryMovement.workspaceId.in_(owned_workspace_ids(db, user_id))
        )
    movimentos = db.execute(consulta).scalars().all()

    ja_lancados = {
        str(valor)
        for valor in db.execute(
            select(Transaction.externalId).where(Transaction.externalId.like("estoque:%"))
        ).scalars().all()
        if valor
    }

    lancaveis: list[tuple[Any, Any]] = []
    for movimento in movimentos:
        if chave_do_lancamento(movimento) in ja_lancados:
            continue
        produto = db.get(InventoryProduct, movimento.productId)
        if produto is None:
            continue
        if natureza_do_movimento(movimento) is None or valor_do_movimento(produto, movimento) <= 0:
            continue
        lancaveis.append((produto, movimento))

    if not lancaveis:
        return {"quantidade": 0, "totalPorNatureza": {}, "itens": [], "preview": preview}

    account_id = str(payload.get("accountId") or conta_padrao(db) or "")
    if not account_id:
        raise HTTPException(
            422,
            "Informe a conta do lancamento ou defina uma conta padrao nas Configuracoes.",
        )

    categoria_informada = str(payload.get("categoryId") or "")

    if preview:
        # PREVIA NAO GRAVA: o savepoint desfaz ate a categoria de sistema, que pode ter sido
        # criada so para o calculo. O que sai daqui e so a conta do que aconteceria.
        savepoint = db.begin_nested()
        category_id = categoria_informada or str(
            garantir_categoria_estoque(db, user_id=user_id).id
        )
        itens: list[dict[str, Any]] = []
        for produto, movimento in lancaveis:
            proposta = lancamento_do_movimento(
                produto,
                movimento,
                workspace_id=movimento.workspaceId or "",
                account_id=account_id,
                category_id=category_id,
            )
            if proposta is not None:
                itens.append(proposta)
        savepoint.rollback()
        return {
            "quantidade": len(itens),
            "totalPorNatureza": _total_por_natureza(itens),
            "itens": itens,
            "preview": True,
        }

    category_id = categoria_informada or str(garantir_categoria_estoque(db, user_id=user_id).id)
    # Decisão de categoria: `manual` quando o usuário informou; `system` quando veio do Estoque.
    origem_categoria = "manual" if categoria_informada else "system"
    criados: list[dict[str, Any]] = []
    for produto, movimento in lancaveis:
        proposta = lancamento_do_movimento(
            produto,
            movimento,
            workspace_id=movimento.workspaceId or "",
            account_id=account_id,
            category_id=category_id,
        )
        if proposta is None:
            continue
        # FLUXO ÚNICO (§M3): categoria de SISTEMA nunca é reclassificada por regra/palavra-chave.
        dados = dict(_validate_transaction(proposta))
        dados["categorySource"] = origem_categoria
        row = criar_lancamento(
            db,
            dados,
            source="stock",
            workspace_id=movimento.workspaceId,
            user_id=user_id,
        )
        criados.append(row.to_dict())

    db.commit()
    return {
        "quantidade": len(criados),
        "totalPorNatureza": _total_por_natureza(criados),
        "itens": criados,
        "preview": False,
    }


@router.delete("/movements/{movement_id}")
# 🔄 [FIM: ROTA - INVENTORY - LANCAR MOVIMENTOS EM LOTE]
# 🔄 [INÍCIO: ROTA - INVENTORY - DELETE MOVEMENT]
def delete_movement(
    movement_id: str,
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Desfaz o movimento e reverte o saldo (ajustes nao sao revertidos com precisao)."""
    movement = db.get(InventoryMovement, movement_id)
    if movement is None:
        raise HTTPException(404, "Movimento nao encontrado.")
    _check(user_id, db, movement.workspaceId)

    product = db.get(InventoryProduct, movement.productId)
    if product is not None:
        current = float(product.quantity or 0)
        quantity = float(movement.quantity or 0)
        if movement.type == "in":
            reverted = current - quantity
        elif movement.type == "out":
            reverted = current + quantity
        else:
            reverted = current
        product.quantity = max(reverted, 0)

    db.delete(movement)
    db.commit()
    return {"ok": True, "product": product.to_dict() if product else None}
# 🔄 [FIM: ROTA - INVENTORY - DELETE MOVEMENT]
# 🔄 [FIM: ROTA - INVENTORY]

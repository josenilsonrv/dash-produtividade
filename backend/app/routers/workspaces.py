# 🔄 [INÍCIO: ROTA - WORKSPACES]
"""Workspaces (Pessoal/Empresa): criacao com dono e remocao em cascata."""
from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Workspace
from ..registry import RESOURCES
from ..security import get_current_user_id

router = APIRouter(prefix="/api/workspaces", tags=["workspaces"])


@router.get("")
# 🔄 [INÍCIO: ROTA - WORKSPACES - LIST WORKSPACES]
def list_workspaces(
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> list[dict[str, Any]]:
    statement = select(Workspace)
    if user_id is not None:
        statement = statement.where(Workspace.userId == user_id)
    return [row.to_dict() for row in db.execute(statement).scalars().all()]


@router.post("", status_code=201)
# 🔄 [FIM: ROTA - WORKSPACES - LIST WORKSPACES]
# 🔄 [INÍCIO: ROTA - WORKSPACES - CREATE WORKSPACE]
def create_workspace(
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    workspace_id = payload.get("id") or str(uuid.uuid4())
    if db.get(Workspace, workspace_id) is not None:
        raise HTTPException(409, "Ja existe um workspace com esse id.")

    row = Workspace(
        id=workspace_id,
        name=str(payload.get("name") or ""),
        type=str(payload.get("type") or "personal"),
        userId=user_id,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row.to_dict()


@router.put("/{workspace_id}")
# 🔄 [FIM: ROTA - WORKSPACES - CREATE WORKSPACE]
# 🔄 [INÍCIO: ROTA - WORKSPACES - UPDATE WORKSPACE]
def update_workspace(
    workspace_id: str,
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Atualiza nome/tipo do workspace (o dono nunca e trocado por aqui)."""
    workspace = db.get(Workspace, workspace_id)
    if workspace is None:
        raise HTTPException(404, "Workspace nao encontrado.")
    if user_id is not None and workspace.userId != user_id:
        raise HTTPException(403, "Acesso negado.")

    if "name" in payload and payload["name"] is not None:
        workspace.name = str(payload["name"])
    if "type" in payload and payload["type"] is not None:
        workspace.type = str(payload["type"])
    db.commit()
    db.refresh(workspace)
    return workspace.to_dict()


@router.delete("/{workspace_id}")
# 🔄 [FIM: ROTA - WORKSPACES - UPDATE WORKSPACE]
# 🔄 [INÍCIO: ROTA - WORKSPACES - DELETE WORKSPACE]
def delete_workspace(
    workspace_id: str,
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Remove o workspace e TODOS os dados vinculados (port de `deleteWorkspace`)."""
    workspace = db.get(Workspace, workspace_id)
    if workspace is None:
        raise HTTPException(404, "Workspace nao encontrado.")
    if user_id is not None and workspace.userId != user_id:
        raise HTTPException(403, "Acesso negado.")

    purged: dict[str, int] = {}
    for name, model in RESOURCES.items():
        if name == "workspaces":
            continue
        if "workspaceId" not in {column.name for column in model.__table__.columns}:
            continue
        result = db.execute(delete(model).where(model.workspaceId == workspace_id))
        purged[name] = int(result.rowcount or 0)

    db.delete(workspace)
    db.commit()
    return {"ok": True, "purged": purged}
# 🔄 [FIM: ROTA - WORKSPACES - DELETE WORKSPACE]
# 🔄 [FIM: ROTA - WORKSPACES]

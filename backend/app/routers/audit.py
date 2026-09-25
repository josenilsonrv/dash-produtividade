# 🔄 [INÍCIO: ROTA - AUDIT]
"""Consulta da trilha de auditoria (F3).

**Leitura apenas**: quem ESCREVE e o servidor (`services/audit.py`, chamado pelo middleware), nunca
o cliente — assim a trilha nao pode ser forjada pela API (a tabela tambem nao esta em
`registry.RESOURCES`, ou seja, nao tem CRUD generico).

A resposta tem SO METADADOS (decisao 11B): autor, recurso, acao, id do registro, origem, resultado
e o instante. Nenhum campo do lancamento.
"""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import AuditLog
from ..security import get_current_user_id, owned_workspace_ids

router = APIRouter(prefix="/api/audit", tags=["auditoria"])

LIMITE_PADRAO = 200
LIMITE_MAXIMO = 500


@router.get("")
def list_audit(
    workspaceId: str | None = Query(default=None),
    from_: str | None = Query(default=None, alias="from"),
    to: str | None = Query(default=None),
    resource: str | None = Query(default=None),
    limit: int = Query(default=LIMITE_PADRAO),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> list[dict[str, Any]]:
    """Linhas de auditoria do DONO, mais recentes primeiro.

    Sempre restrito ao usuario autenticado: a trilha nao e um recurso compartilhado de workspace.
    `from`/`to` comparam a coluna `at` como string (ISO com hora, UTC — a mesma comparacao usada no
    resto do projeto); `resource` filtra pelo recurso escrito (ex.: `transactions`).
    """
    limite = min(max(int(limit), 1), LIMITE_MAXIMO)
    consulta = select(AuditLog).order_by(AuditLog.at.desc()).limit(limite)

    if user_id is not None:
        consulta = consulta.where(AuditLog.userId == user_id)
    if workspaceId:
        if user_id is not None and workspaceId not in owned_workspace_ids(db, user_id):
            raise HTTPException(403, "Workspace nao pertence ao usuario autenticado.")
        consulta = consulta.where(AuditLog.workspaceId == workspaceId)
    if resource:
        consulta = consulta.where(AuditLog.resource == resource)
    if from_:
        consulta = consulta.where(AuditLog.at >= from_)
    if to:
        consulta = consulta.where(AuditLog.at <= to)

    return [linha.to_dict() for linha in db.execute(consulta).scalars().all()]
# 🔄 [FIM: ROTA - AUDIT]

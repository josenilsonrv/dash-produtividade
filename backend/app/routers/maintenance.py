"""Manutencao: reprocessar lancamentos antigos (§R5, item 11).

O que ja existe na base nem sempre passou pelas regras de hoje: as regras de categoria foram
aprendidas depois, e o pareamento de transferencias (§52) tambem nasceu depois. Reprocessar
reaplica as duas coisas ao HISTORICO — com previa, para o usuario ver o tamanho do estrago antes.

Duas travas que valem registro:

- **`userEdited` nunca e tocado** (§50): o que o usuario assumiu (titulo/categoria/anotacoes) vence
  qualquer reprocesso. O pareamento ja respeita; a recategorizacao respeita aqui.
- **`categorySource == "manual"` nunca e sobrescrito**: uma categoria escolhida a mao nao volta
  atras por causa de uma regra.

`preview=true` roda tudo dentro de um savepoint e desfaz no fim: nada muda.
"""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..domain.categorization import categoria_por_regra
from ..domain.matching import parear_workspace
from ..models import CategoryRule, Transaction
from ..security import get_current_user_id, owned_workspace_ids

router = APIRouter(prefix="/api/maintenance", tags=["manutencao"])

# Teto da recategorizacao retroativa: evita varrer o historico inteiro numa requisicao.
LIMITE = 2000


def _regras_ativas(db: Session, user_id: str | None) -> list[CategoryRule]:
    consulta = select(CategoryRule).where(CategoryRule.active.is_(True))
    if user_id is not None:
        consulta = consulta.where(
            or_(CategoryRule.userId == user_id, CategoryRule.userId.is_(None))
        )
    return list(db.execute(consulta).scalars().all())


def _recategorizar(
    db: Session, workspace_id: str, user_id: str | None
) -> tuple[int, list[dict[str, Any]]]:
    """Reaplica as regras ao historico do workspace. Devolve `(quantos, detalhes)`.

    Pula o que o usuario assumiu (`userEdited`) e o que foi categorizado a mao
    (`categorySource == "manual"`).
    """
    regras = _regras_ativas(db, user_id)
    if not regras:
        return 0, []
    regras_dict = [regra.to_dict() for regra in regras]

    linhas = db.execute(
        select(Transaction)
        .where(
            Transaction.workspaceId == workspace_id,
            Transaction.userEdited.is_(False),
        )
        .order_by(Transaction.date)
    ).scalars().all()

    alterados = 0
    detalhes: list[dict[str, Any]] = []
    for linha in linhas:
        if alterados >= LIMITE:
            break
        if linha.categorySource == "manual":
            continue
        categoria_id, regra = categoria_por_regra(
            regras_dict, list(linha.counterparties or []), linha.type, ""
        )
        if not categoria_id or categoria_id == linha.categoryId:
            continue
        linha.categoryId = categoria_id
        linha.categorySource = "rule"
        alterados += 1
        detalhes.append(
            {
                "transactionId": linha.id,
                "ruleId": str((regra or {}).get("id") or ""),
                "categoryId": categoria_id,
            }
        )
    return alterados, detalhes


@router.post("/reprocess")
def reprocess(
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Reprocessa o workspace: pareia transferencias e reaplica as regras de categoria.

    Com `preview=true`, nada e gravado — a resposta diz o que ACONTECERIA.
    """
    workspace_id = str(payload.get("workspaceId") or "").strip()
    if not workspace_id:
        raise HTTPException(422, "Informe o workspace a reprocessar.")
    if user_id is not None and workspace_id not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, "Workspace nao pertence ao usuario.")

    preview = bool(payload.get("preview"))
    savepoint = db.begin_nested()

    pareados = parear_workspace(db, workspace_id)
    recategorizados, detalhes = _recategorizar(db, workspace_id, user_id)

    if preview:
        # PREVIA NAO GRAVA: desfaz o pareamento (que chega a apagar a perna absorvida) e a
        # recategorizacao.
        savepoint.rollback()
        return {
            "pareados": pareados,
            "recategorizados": recategorizados,
            "detalhes": detalhes,
            "preview": True,
        }

    db.commit()
    return {
        "pareados": pareados,
        "recategorizados": recategorizados,
        "detalhes": detalhes,
        "preview": False,
    }

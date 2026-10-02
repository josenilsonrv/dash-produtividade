# 🔄 [INÍCIO: ROTA - CATEGORIES]
"""Categorias: criar, renomear e excluir com CASCATA (§45).

Duas decisoes que valem registro:

1. **Renomear e seguro por construcao.** As regras de categorizacao (`categoryRules`)
   apontam para o `categoryId`, nunca para o nome — entao renomear nao quebra a regra e
   nao deixa "nome anterior" persistido.
2. **Excluir apaga tudo o que foi persistido DAQUELA categoria**: regras de categorizacao
   e orcamentos saem; os lancamentos e as recorrencias CONTINUAM (sao historico), mas
   deixam de apontar para a categoria excluida — a mesma promessa do dialogo da tela.

A leitura (`GET /api/categories`) continua no CRUD generico; a escrita vem para ca.
"""
from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Budget, Category, CategoryRule, RecurrenceRule, Transaction
from ..security import get_current_user_id, owned_workspace_ids

router = APIRouter(prefix="/api/categories", tags=["categories"])


# 🔄 [INÍCIO: ROTA - CATEGORIES - DA CATEGORIA]
def _da_categoria(db: Session, category_id: str, user_id: str | None) -> Category:
    categoria = db.get(Category, category_id)
    if categoria is None:
        raise HTTPException(404, "Categoria nao encontrada.")
    if user_id is not None and categoria.userId not in (None, user_id):
        raise HTTPException(403, "Acesso negado.")
    return categoria


@router.post("", status_code=201)
# 🔄 [FIM: ROTA - CATEGORIES - DA CATEGORIA]
# 🔄 [INÍCIO: ROTA - CATEGORIES - CREATE CATEGORY]
def create_category(
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    categoria_id = str(payload.get("id") or f"cat_{uuid.uuid4().hex[:20]}")
    if db.get(Category, categoria_id) is not None:
        raise HTTPException(409, "Ja existe uma categoria com esse id.")

    categoria = Category(
        id=categoria_id,
        userId=user_id,
        name=str(payload.get("name") or ""),
        icon=str(payload.get("icon") or "folder"),
        color=str(payload.get("color") or "#6366f1"),
        type=str(payload.get("type") or "expense"),
        # A CHAVE ESTAVEL identifica uma categoria de SISTEMA ("Saldo inicial", "Estoque",
        # "Folha", "Transferencias"). Quem a informa e o proprio app (o lancamento canonico
        # nasce no front, `src/lib/systemCategories.ts`, e chega aqui pelo POST). Sem gravar
        # a chave, a categoria ficava anonima no banco: `categoriaDeSistema` nao a achava no
        # recarregamento e o app criava uma DUPLICADA a cada uso ("Saldo inicial" repetido).
        categoryKey=str(payload.get("categoryKey") or ""),
        subcategories=list(payload.get("subcategories") or []),
    )
    db.add(categoria)
    db.commit()
    db.refresh(categoria)
    return categoria.to_dict()


@router.put("/{category_id}")
# 🔄 [FIM: ROTA - CATEGORIES - CREATE CATEGORY]
# 🔄 [INÍCIO: ROTA - CATEGORIES - UPDATE CATEGORY]
def update_category(
    category_id: str,
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Atualiza a categoria (renomear, trocar icone/cor/tipo, editar subcategorias).

    Renomear NAO exige migracao: as regras apontam para o `categoryId`. O nome anterior
    deixa de existir no instante da edicao.
    """
    categoria = _da_categoria(db, category_id, user_id)

    if payload.get("name") is not None:
        categoria.name = str(payload["name"])
    if payload.get("icon") is not None:
        categoria.icon = str(payload["icon"])
    if payload.get("color") is not None:
        categoria.color = str(payload["color"])
    if payload.get("type") is not None:
        categoria.type = str(payload["type"])
    if payload.get("subcategories") is not None:
        categoria.subcategories = list(payload["subcategories"])
    # Mesma razao do create: a chave de SISTEMA e do app, e e ela que o reconhecimento usa.
    if payload.get("categoryKey") is not None:
        categoria.categoryKey = str(payload["categoryKey"])

    db.commit()
    db.refresh(categoria)
    return categoria.to_dict()


@router.delete("/{category_id}")
# 🔄 [FIM: ROTA - CATEGORIES - UPDATE CATEGORY]
# 🔄 [INÍCIO: ROTA - CATEGORIES - DELETE CATEGORY]
def delete_category(
    category_id: str,
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Exclui a categoria e o que foi persistido DELA (regras e orcamentos).

    Devolve os contadores do que saiu, para a tela dizer exatamente o que aconteceu.
    """
    _da_categoria(db, category_id, user_id)

    regras = int(
        db.execute(
            delete(CategoryRule).where(CategoryRule.categoryId == category_id)
        ).rowcount
        or 0
    )
    orcamentos = int(
        db.execute(delete(Budget).where(Budget.categoryId == category_id)).rowcount or 0
    )

    consulta = select(Transaction).where(Transaction.categoryId == category_id)
    if user_id is not None:
        consulta = consulta.where(
            Transaction.workspaceId.in_(owned_workspace_ids(db, user_id))
        )
    lancamentos = 0
    for linha in db.execute(consulta).scalars().all():
        linha.categoryId = ""
        linha.categorySource = ""
        lancamentos += 1

    # As recorrencias guardam a categoria dentro do `template` (JSON), entao nao da para
    # resolver por um `UPDATE` simples: percorremos e limpamos o campo.
    recorrencias = 0
    for regra in db.execute(select(RecurrenceRule)).scalars().all():
        template = dict(regra.template or {})
        if str(template.get("categoryId") or "") == category_id:
            template["categoryId"] = ""
            regra.template = template
            recorrencias += 1

    categoria = db.get(Category, category_id)
    if categoria is not None:
        db.delete(categoria)
    db.commit()

    return {
        "ok": True,
        "cascade": {
            "categoryRules": regras,
            "budgets": orcamentos,
            "transactions": lancamentos,
            "recurrenceRules": recorrencias,
        },
    }
# 🔄 [FIM: ROTA - CATEGORIES - DELETE CATEGORY]
# 🔄 [FIM: ROTA - CATEGORIES]

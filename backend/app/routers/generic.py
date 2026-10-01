# 🔄 [INÍCIO: ROTA - GENERIC]
"""CRUD generico espelhando a interface `Collection` de `src/services/collection.ts`.

Rotas geradas para todos os recursos de `registry.RESOURCES`:
  GET    /api/<recurso>             -> lista
  POST   /api/<recurso>             -> cria
  GET    /api/<recurso>/{id}        -> busca
  PUT    /api/<recurso>/{id}        -> atualiza
  DELETE /api/<recurso>/{id}        -> remove
  PUT    /api/<recurso>             -> substitui a colecao inteira (`Collection.replace`)

Recursos com regra de negocio propria (transacoes, faturas, recorrencias, estoque,
metas, workspaces e importacoes) NAO recebem escrita aqui — apenas leitura.
"""
from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..registry import RESOURCES
from ..schemas import SCHEMAS_BY_TABLE
from ..security import get_current_user_id, owned_workspace_ids

# Recursos cujas escritas sao tratadas por routers de dominio.
# Os demais usam o CRUD generico — inclusive `recurrenceRules` e `inventoryProducts`, que o
# frontend cria/edita diretamente.
DOMAIN_MANAGED = {
    "transactions",  # efeito no saldo das contas
    "cardStatementPayments",  # pagamento da fatura
    "inventoryMovements",  # recalculo de estoque
    "goalMovements",  # meta + conta
    "workspaces",  # dono + remocao em cascata
    "categories",  # rename + cascata na exclusao (§45)
    "categoryRules",  # reclassificacao retroativa ao criar (§45)
    # O `ImportJob` e o RECIBO de um lote: so o fluxo de importacao (server-side) pode criar e
    # so o `undo` pode remover. Escrever por aqui permitiria forjar um lote apontando para
    # lancamentos arbitrarios e "desfaze-los" (apagando sem reverter saldo). A LEITURA (GET)
    # continua no CRUD generico.
    "importJobs",
}

# Recursos cujas LEITURAS de lista sao definidas por um router de dominio.
# O GET generico continua existindo (fica registrado depois, como fallback), mas sai
# do OpenAPI para nao duplicar o operationId.
DOMAIN_READ = {"transactions", "workspaces"}

# 🔄 [INÍCIO: ROTA - GENERIC - DOMAIN FIELDS]
# Campos que o SERVIDOR mantem: o cliente NAO os escreve (nem ao criar, nem ao atualizar, nem no
# `replace`) — o valor que vier no payload e DESCARTADO.
#
# Em `accounts` o saldo e calculado e gravado por `domain/balances.py` (e a divergencia por
# `domain/divergence.py`). Aceitar o numero que o cliente manda daria DOIS escritores ao valor mais
# importante do app: um cliente desatualizado (outro dispositivo, sincronizacao no meio) sobrescrevia
# o saldo correto do servidor (§F1, `docs/plano-backend-fonte-unica.md`).
#
# Nao se usa `DOMAIN_MANAGED` de proposito: ele bloqueia a rota inteira, e a EDICAO da conta pelo
# formulario (nome, instituicao, tipo, cor) precisa continuar funcionando.
DOMAIN_FIELDS: dict[str, set[str]] = {
    "accounts": {
        "balance",
        "balanceAnchor",
        "balanceAnchorDate",
        "balanceCheckedAt",
        "balanceDivergence",
    },
}
# 🔄 [FIM: ROTA - GENERIC - DOMAIN FIELDS]

router = APIRouter(prefix="/api", tags=["recursos"])


# 🔄 [INÍCIO: ROTA - GENERIC - MODEL HAS]
def model_has(model: type, column: str) -> bool:
    return column in {info.name for info in model.__table__.columns}
# 🔄 [FIM: ROTA - GENERIC - MODEL HAS]


# 🔄 [INÍCIO: ROTA - GENERIC - VALIDATE PAYLOAD]
def validate_payload(name: str, model: type, payload: dict[str, Any]) -> dict[str, Any]:
    """Valida o corpo com o schema gerado e devolve apenas os campos enviados."""
    schema = SCHEMAS_BY_TABLE[model.__tablename__]
    try:
        parsed = schema(**payload)
    except ValidationError as exc:
        raise HTTPException(422, exc.errors()) from exc

    data = parsed.model_dump(exclude_unset=True)

    # Campo que o SERVIDOR mantem (ex.: o saldo da conta) nunca entra no payload aceito — nem no
    # create, nem no update, nem no `replace`. A rota continua existindo (a edicao da conta pelo
    # formulario passa por aqui); o que sai e so o valor enviado pelo cliente.
    for campo in DOMAIN_FIELDS.get(name, ()):
        data.pop(campo, None)

    # `null` num campo OBRIGATORIO estourava no banco (resposta 500). Como o campo e
    # obrigatorio, `null` passa a ser tratado como "nao informado": o default da coluna (ou
    # o id gerado) e usado. Campos OPCIONAIS continuam aceitando `null` para serem limpos.
    columns = {column.name: column for column in model.__table__.columns}
    return {
        key: value
        for key, value in data.items()
        if not (value is None and not columns[key].nullable)
    }
# 🔄 [FIM: ROTA - GENERIC - VALIDATE PAYLOAD]


# 🔄 [INÍCIO: ROTA - GENERIC - CHECK OWNERSHIP]
def check_ownership(db: Session, model: type, user_id: str | None, payload: dict[str, Any]) -> None:
    """Garante que o registro pertence a um workspace do usuario autenticado."""
    if user_id is None or not model_has(model, "workspaceId"):
        return
    workspace_id = payload.get("workspaceId")
    if workspace_id and workspace_id not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, "Workspace nao pertence ao usuario autenticado.")
# 🔄 [FIM: ROTA - GENERIC - CHECK OWNERSHIP]


# 🔄 [INÍCIO: ROTA - GENERIC - STAMP OWNER]
def stamp_owner(model: type, user_id: str | None, payload: dict[str, Any]) -> dict[str, Any]:
    """Marca o dono quando o modelo tem coluna `userId` (caso de `Workspace`)."""
    if user_id and model_has(model, "userId"):
        payload["userId"] = user_id
    return payload
# 🔄 [FIM: ROTA - GENERIC - STAMP OWNER]


# 🔄 [INÍCIO: ROTA - GENERIC - OWNS ROW]
def owns_row(db: Session, model: type, row: Any, user_id: str | None) -> bool:
    """O registro pertence ao usuario autenticado?

    Recursos com `userId` sao do dono direto; recursos com `workspaceId` herdam o dono do
    workspace; dados globais compartilhados (ex.: `institutions`) sao livres.
    """
    if user_id is None:
        return True
    if model_has(model, "userId"):
        return getattr(row, "userId", None) == user_id
    if model_has(model, "workspaceId"):
        return getattr(row, "workspaceId", None) in owned_workspace_ids(db, user_id)
    return True
# 🔄 [FIM: ROTA - GENERIC - OWNS ROW]


# 🔄 [INÍCIO: ROTA - GENERIC - REGISTER]
def _register(name: str, model: type) -> None:
    read_only = name in DOMAIN_MANAGED

    @router.get(f"/{name}", name=f"list_{name}", include_in_schema=name not in DOMAIN_READ)
    def list_items(
        workspaceId: str | None = Query(None, alias="workspaceId"),
        limit: int | None = Query(None, ge=1, le=1000),
        offset: int = Query(0, ge=0),
        db: Session = Depends(get_db),
        user_id: str | None = Depends(get_current_user_id),
    ) -> list[dict[str, Any]]:
        statement = select(model)
        if user_id is not None:
            if model_has(model, "userId"):
                statement = statement.where(model.userId == user_id)
            elif model_has(model, "workspaceId"):
                statement = statement.where(model.workspaceId.in_(owned_workspace_ids(db, user_id)))
        # FATIA por workspace: o cliente pede UM workspace (o corrente). Valida o dono antes — a
        # fatia nunca vaza dado de workspace alheio. Sem o param, o comportamento e o de antes.
        if workspaceId and model_has(model, "workspaceId"):
            if user_id is not None and workspaceId not in owned_workspace_ids(db, user_id):
                raise HTTPException(403, "Workspace nao pertence ao usuario autenticado.")
            statement = statement.where(model.workspaceId == workspaceId)
        # Paginacao opcional (fatia de volume). Sem `limit`, devolve o conjunto inteiro (como antes).
        if offset:
            statement = statement.offset(offset)
        if limit is not None:
            statement = statement.limit(limit)
        return [row.to_dict() for row in db.execute(statement).scalars().all()]

    @router.get(f"/{name}/{{item_id}}", name=f"get_{name}")
    def get_item(
        item_id: str,
        db: Session = Depends(get_db),
        user_id: str | None = Depends(get_current_user_id),
    ) -> dict[str, Any]:
        row = db.get(model, item_id)
        if row is None:
            raise HTTPException(404, "Registro nao encontrado.")
        if not owns_row(db, model, row, user_id):
            raise HTTPException(403, "Acesso negado.")
        return row.to_dict()

    if not read_only:

        @router.post(f"/{name}", name=f"create_{name}", status_code=201)
        def create_item(
            payload: dict[str, Any] = Body(...),
            db: Session = Depends(get_db),
            user_id: str | None = Depends(get_current_user_id),
        ) -> dict[str, Any]:
            data = validate_payload(name, model, payload)
            data.setdefault("id", payload.get("id") or str(uuid.uuid4()))
            check_ownership(db, model, user_id, data)
            stamp_owner(model, user_id, data)
            if db.get(model, data["id"]) is not None:
                raise HTTPException(409, "Ja existe um registro com esse id.")
            row = model(**data)
            db.add(row)
            db.commit()
            db.refresh(row)
            return row.to_dict()

        @router.put(f"/{name}/{{item_id}}", name=f"update_{name}")
        def update_item(
            item_id: str,
            payload: dict[str, Any] = Body(...),
            db: Session = Depends(get_db),
            user_id: str | None = Depends(get_current_user_id),
        ) -> dict[str, Any]:
            row = db.get(model, item_id)
            if row is None:
                raise HTTPException(404, "Registro nao encontrado.")
            data = validate_payload(name, model, payload)
            check_ownership(db, model, user_id, data)
            for key, value in data.items():
                if key != "id":
                    setattr(row, key, value)
            db.commit()
            db.refresh(row)
            return row.to_dict()

        @router.delete(f"/{name}/{{item_id}}", name=f"delete_{name}")
        def delete_item(
            item_id: str,
            db: Session = Depends(get_db),
            user_id: str | None = Depends(get_current_user_id),
        ) -> dict[str, bool]:
            row = db.get(model, item_id)
            if row is None:
                raise HTTPException(404, "Registro nao encontrado.")
            if not owns_row(db, model, row, user_id):
                raise HTTPException(403, "Acesso negado.")
            db.delete(row)
            db.commit()
            return {"ok": True}

    @router.put(f"/{name}", name=f"replace_{name}")
    def replace_items(
        payload: list[dict[str, Any]] = Body(...),
        db: Session = Depends(get_db),
        user_id: str | None = Depends(get_current_user_id),
    ) -> dict[str, int]:
        """Substitui a colecao inteira (equivalente a `Collection.replace`)."""
        if read_only:
            raise HTTPException(
                405, "Recurso com regra de negocio propria: use os endpoints especificos."
            )
        statement = select(model)
        if user_id is not None:
            if model_has(model, "userId"):
                statement = statement.where(model.userId == user_id)
            elif model_has(model, "workspaceId"):
                statement = statement.where(model.workspaceId.in_(owned_workspace_ids(db, user_id)))
        for row in db.execute(statement).scalars().all():
            db.delete(row)

        count = 0
        for item in payload:
            data = validate_payload(name, model, item)
            if not data.get("id"):
                continue
            check_ownership(db, model, user_id, data)
            stamp_owner(model, user_id, data)
            db.add(model(**data))
            count += 1
        db.commit()
        return {"replaced": count}


for _name, _model in RESOURCES.items():
    _register(_name, _model)
# 🔄 [FIM: ROTA - GENERIC - REGISTER]


# 🔄 [FIM: ROTA - GENERIC]

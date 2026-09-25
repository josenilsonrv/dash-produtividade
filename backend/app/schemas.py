# 🚀 [INÍCIO: BACKEND - SCHEMAS]
"""Schemas Pydantic gerados a partir das colunas dos modelos.

Isso garante paridade 1:1 com `src/types/index.ts`: o nome de cada campo e exatamente
o nome da coluna (camelCase) e o tipo Python e derivado do tipo SQLAlchemy.
"""
from __future__ import annotations

from typing import Any

from pydantic import BaseModel, ConfigDict, create_model
from sqlalchemy import Boolean, Integer, Numeric, String
from sqlalchemy.orm import DeclarativeBase

from . import models


# 🚀 [INÍCIO: BACKEND - SCHEMAS - PYTHON TYPE]
def _python_type(column: Any) -> Any:
    """Mapeia o tipo SQLAlchemy para o tipo Python correspondente."""
    try:
        column_type = column.type
    except AttributeError:  # pragma: no cover - defensivo
        return Any

    if isinstance(column_type, Boolean):
        return bool
    if isinstance(column_type, Integer):
        return int
    if isinstance(column_type, Numeric):
        return float
    if isinstance(column_type, String):
        return str
    return Any
# 🚀 [FIM: BACKEND - SCHEMAS - PYTHON TYPE]


# 🚀 [INÍCIO: BACKEND - SCHEMAS - SCHEMA FOR]
def schema_for(model: type[DeclarativeBase]) -> type[BaseModel]:
    """Cria o schema de entrada com todos os campos opcionais.

    Os handlers aplicam apenas os campos realmente enviados
    (`model_dump(exclude_unset=True)`), o que serve tanto para criar quanto para
    atualizacao parcial — e mantem os defaults do banco quando o campo nao vem.
    """
    fields: dict[str, Any] = {}
    for column in model.__table__.columns:
        fields[column.name] = (_python_type(column) | None, None)

    return create_model(
        f"{model.__name__}In",
        __config__=ConfigDict(extra="ignore"),
        **fields,
    )


# Modelos concretos declarados em `models` (exclui a propria Base abstrata).
_MODEL_CLASSES = [
    model
    for model in vars(models).values()
    if isinstance(model, type) and issubclass(model, models.Base) and model is not models.Base
]

# Schema de entrada por NOME da classe.
SCHEMAS: dict[str, type[BaseModel]] = {
    model.__name__: schema_for(model) for model in _MODEL_CLASSES
}

# Indice alternativo por nome de tabela, usado pelo CRUD generico.
SCHEMAS_BY_TABLE: dict[str, type[BaseModel]] = {
    model.__tablename__: SCHEMAS[model.__name__] for model in _MODEL_CLASSES
}
# 🚀 [FIM: BACKEND - SCHEMAS - SCHEMA FOR]
# 🚀 [FIM: BACKEND - SCHEMAS]

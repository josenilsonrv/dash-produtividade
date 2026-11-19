"""Semantica da regra de transferencia (§45): resgate ou aplicacao.

Revision ID: c4d9e2a7b1f8
Revises: b6d8e0f2a4c1

`categoryRules."transferKind"`: quando a regra ensina um RESGATE ou uma APLICACAO, guarda a
semantica junto do tipo (`transfer`) e das pontas. As proximas importacoes que casarem com a
palavra entram com a etiqueta em `tags` — e, quando as duas pontas forem a MESMA conta, nascem
NEUTRAS (nem receita, nem saldo). Nas regras de categoria e na transferencia comum fica nula.

Sem backfill: nenhuma regra existente tem semantica de investimento/pote, entao `NULL` e o valor
correto (a transferencia comum continua com a regra do §47).
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "c4d9e2a7b1f8"
down_revision = "b6d8e0f2a4c1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "categoryRules",
        sa.Column("transferKind", sa.String(length=16), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("categoryRules", "transferKind")
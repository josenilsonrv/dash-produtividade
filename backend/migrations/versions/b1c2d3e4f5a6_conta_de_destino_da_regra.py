"""Conta de destino da regra de transferencia (§47).

Revision ID: b1c2d3e4f5a6
Revises: a9b8c7d6e5f4

`categoryRules."toAccountId"`: quando a regra ensina uma transferencia entre contas proprias
(`type == "transfer"`), guarda a conta de DESTINO para que as proximas importacoes que casarem
com a palavra entrem como `transfer` apontando para essa conta — o par origem/destino fica
rastreado sem precisar reensinar. Nas regras de categoria normais (`income`/`expense`/`both`) o
campo fica nulo.

Sem backfill: nenhuma regra existente e de transferencia, entao `NULL` e o valor correto.
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "b1c2d3e4f5a6"
down_revision = "a9b8c7d6e5f4"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "categoryRules",
        sa.Column("toAccountId", sa.String(length=64), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("categoryRules", "toAccountId")

"""Pareamento das duas pontas: um par vira uma transferencia (§52).

Revision ID: b2c3d4e5f6a7
Revises: a7b8c9d0e1f2

Duas colunas em `transactions`:

1. `transferGroupId` — a marca do grupo pareado (rastreabilidade e o "Desfazer").
2. `absorbedExternalIds` — os ids do provedor das pernas ABSORVIDAS pela linha canonica.

A segunda e o que mantem a IDEMPOTENCIA: fundido o par em um lancamento so, a sincronizacao
seguinte precisa reconhecer o `externalId` da perna que sumiu, senao ela volta a ser importada.

Sem backfill: nada foi pareado ainda.
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "b2c3d4e5f6a7"
down_revision = "a7b8c9d0e1f2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("transactions", sa.Column("transferGroupId", sa.String(length=64), nullable=True))
    op.create_index(
        "ix_transactions_transferGroupId", "transactions", ["transferGroupId"], unique=False
    )
    op.add_column(
        "transactions",
        sa.Column("absorbedExternalIds", sa.JSON(), nullable=False, server_default="[]"),
    )
    op.alter_column("transactions", "absorbedExternalIds", server_default=None)


def downgrade() -> None:
    op.drop_column("transactions", "absorbedExternalIds")
    op.drop_index("ix_transactions_transferGroupId", table_name="transactions")
    op.drop_column("transactions", "transferGroupId")

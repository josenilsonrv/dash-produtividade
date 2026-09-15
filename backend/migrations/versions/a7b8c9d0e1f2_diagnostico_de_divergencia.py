"""Diagnostico de divergencia de saldo (§51).

Revision ID: a7b8c9d0e1f2
Revises: f1a2b3c4d5e6

Quatro colunas de diagnostico em `accounts`, todas NULAS (nada a migrar): a foto que o banco
mandou (`balanceAnchor`/`balanceAnchorDate`) e o resultado da conferencia que o app faz a cada
nova foto (`balanceCheckedAt`/`balanceDivergence`).

Nao ha backfill de proposito: conta que nunca foi conferida mostra "ainda nao conferido", em
vez de um zero que passaria por "esta tudo certo" sem ninguem ter olhado.
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "a7b8c9d0e1f2"
down_revision = "f1a2b3c4d5e6"
branch_labels = None
depends_on = None

COLUNAS = (
    sa.Column("balanceAnchor", sa.Float(), nullable=True),
    sa.Column("balanceAnchorDate", sa.String(length=10), nullable=True),
    sa.Column("balanceCheckedAt", sa.String(length=10), nullable=True),
    sa.Column("balanceDivergence", sa.Float(), nullable=True),
)


def upgrade() -> None:
    for coluna in COLUNAS:
        op.add_column("accounts", coluna)


def downgrade() -> None:
    for coluna in reversed(COLUNAS):
        op.drop_column("accounts", coluna.name)

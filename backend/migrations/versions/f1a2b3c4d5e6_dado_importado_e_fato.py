"""Dado importado e fato: so titulo e categorizacao mudam (§50).

Revision ID: f1a2b3c4d5e6
Revises: e8f1a3b6c2d9

Cria `transactions.userEdited`: a marca de que o usuario assumiu o titulo/categoria/anotacoes
daquele lancamento. E o que deixa os reprocessos futuros (pareamento de transferencias,
deduplicacao cruzada, reaplicacao de regras) seguros — eles nunca sobrescrevem a escolha do
usuario nem reescrevem um fato importado (`domain/provenance.py`).

Sem backfill: ninguem editou nada ainda, entao `False` e o valor correto para o historico.
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "f1a2b3c4d5e6"
down_revision = "e8f1a3b6c2d9"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "transactions",
        sa.Column(
            "userEdited", sa.Boolean(), nullable=False, server_default=sa.false()
        ),
    )
    op.alter_column("transactions", "userEdited", server_default=None)


def downgrade() -> None:
    op.drop_column("transactions", "userEdited")

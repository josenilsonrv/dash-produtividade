"""importJobs.ignored: "ignorados" deixa de ser somado em "duplicadas"

Revision ID: a1b2c3d4e5f6
Revises: f2b3c4d5e6a7

O `ImportJob` ganha a contagem propria de movimentos IGNORADOS (o usuario desfez e a
sincronizacao pulou). No Mercado Pago esse numero entrava somado em `duplicates`, o que
misturava duas coisas diferentes: "ja existia" e "o usuario recusou". Com a coluna, as tres
origens (arquivo, MP, Open Finance) passam a preencher o recibo com a mesma definicao (§2.5).

`create_all` NAO altera tabela existente: sem esta migracao o backend quebraria em producao.
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "a1b2c3d4e5f6"
down_revision = "f2b3c4d5e6a7"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "importJobs",
        sa.Column("ignored", sa.Integer(), nullable=False, server_default="0"),
    )
    op.alter_column("importJobs", "ignored", server_default=None)


def downgrade() -> None:
    op.drop_column("importJobs", "ignored")

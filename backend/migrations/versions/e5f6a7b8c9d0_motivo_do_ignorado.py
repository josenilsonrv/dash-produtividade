"""Motivo do registro em `ignoredMovements` (R4).

Revision ID: e5f6a7b8c9d0
Revises: c3d4e5f6a7b8

Acrescenta `ignoredMovements.kind`: ate aqui a tabela so sabia dizer "o usuario DESFEZ esta
importacao". A deduplicacao cruzada (§R4) precisou de um segundo motivo: "o usuario decidiu que
esta linha NAO e duplicata". Os dois usam a mesma memoria, mas com efeitos opostos na
sincronizacao:

- `undone`: a sincronizacao PULA o `externalId` (o dado apagado nao volta sozinho);
- `not_duplicate`: a sincronizacao IMPORTA normalmente — o registro serve apenas para a deteccao
  de duplicatas nao voltar a perguntar.

Backfill: as linhas antigas significam "desfeito", entao assumem `undone` (o `server_default`
cobre o historico durante a criacao da coluna).
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "e5f6a7b8c9d0"
down_revision = "c3d4e5f6a7b8"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "ignoredMovements",
        sa.Column("kind", sa.String(length=16), nullable=False, server_default="undone"),
    )
    op.alter_column("ignoredMovements", "kind", server_default=None)


def downgrade() -> None:
    op.drop_column("ignoredMovements", "kind")

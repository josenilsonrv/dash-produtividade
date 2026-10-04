"""stage_do_lote_de_importacao

Revision ID: d8e0f2a4b6c8
Revises: a5c7e9b1d3f5

speed/T2 — o lote de importacao passa a publicar a ETAPA em que esta.

- `importJobs` ganha `stage` (`queued`|`writing`|`matching`|`done`). A coluna NAO NULA entra com
  `server_default` porque a tabela ja tem dados (os recibos antigos estao concluidos) e o default e
  removido em seguida — quem preenche passa a ser o codigo (`domain/ingest.py`).

`create_all` NAO altera tabela existente: sem esta migracao o backend quebraria em producao.
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "d8e0f2a4b6c8"
down_revision = "a5c7e9b1d3f5"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "importJobs",
        sa.Column("stage", sa.String(length=16), nullable=False, server_default="done"),
    )
    op.alter_column("importJobs", "stage", server_default=None)


def downgrade() -> None:
    op.drop_column("importJobs", "stage")

"""notifications.dedupeKey — lembrete de meta sem duplicar

Revision ID: b6d8e0f2a4c1
Revises: a4f7c2d9e1b3

O lembrete da meta e avaliado em tres momentos (deposito, abertura da tela e varredura diaria) e
precisa sair UMA vez por meta/situacao/dia. A chave fica gravada em `notifications.dedupeKey`:
`goal:<id>:<situacao>:<YYYY-MM-DD>` (ou sem o dia, na conclusao, que e um fato unico). Sem a coluna
o backend responderia 500 ao gravar o aviso.

`create_all` NAO altera tabela existente: sem esta migracao a coluna nao existe em producao.
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "b6d8e0f2a4c1"
down_revision = "a4f7c2d9e1b3"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "notifications",
        sa.Column("dedupeKey", sa.String(length=255), nullable=True),
    )
    op.create_index("ix_notifications_dedupeKey", "notifications", ["dedupeKey"])


def downgrade() -> None:
    op.drop_index("ix_notifications_dedupeKey", table_name="notifications")
    op.drop_column("notifications", "dedupeKey")

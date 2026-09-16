"""Hora do lancamento (`occurredAt`).

Revision ID: b3c5d7e9f1a2
Revises: a2c4e6b8d0f1

Cria `transactions.occurredAt`: o INSTANTE da transacao (ISO do provedor, com hora). O `date`
continua sendo o dia (`YYYY-MM-DD`) que toda a regra de negocio usa; este campo existe para o
Historico de Importacoes mostrar **nome de origem, data e hora**.

Sem backfill automatico: nos lancamentos anteriores este dado nao existe (a hora era descartada
na importacao). Ficam nulos e a tela mostra "—". A acao "Importar do Mercado Pago" preenche a
hora dos lancamentos ja existentes casando por `externalId`.
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "b3c5d7e9f1a2"
down_revision = "a2c4e6b8d0f1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "transactions",
        sa.Column("occurredAt", sa.String(length=32), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("transactions", "occurredAt")

"""alinhamento de tipos e defaults entre o banco e os modelos

Revision ID: f2b3c4d5e6a7
Revises: e5f6a7b8c9d0

Nasceu do `alembic check`: as revisoes anteriores criaram quatro colunas com um tipo/default
diferente do que os modelos (a fonte da verdade) declaram. Nada disso quebrava a aplicacao,
mas deixava o banco fora do modelo — e um `alembic revision --autogenerate` futuro proporia
essas mudancas de novo, misturadas com as mudancas reais.

1. `accounts.balanceAnchor` / `balanceDivergence`: `double precision` -> `numeric(14,2)`
   (`Money`), igual a `balance`/`amount` das demais tabelas. Valores nulos hoje; o `USING`
   explicito torna a conversao determinista.
2. `transactions.absorbedExternalIds`: `json` -> `jsonb`, igual as outras colunas JSON do
   modelo (`JsonType` = JSONB no Postgres).
3. `ignoredMovements.kind`: devolve o `server_default` que o modelo declara e que a revisao
   `e5f6a7b8c9d0` removeu — sem ele, um INSERT que omita `kind` falha por NOT NULL.
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy import Text
from sqlalchemy.dialects import postgresql

revision = "f2b3c4d5e6a7"
down_revision = "e5f6a7b8c9d0"
branch_labels = None
depends_on = None

COLUNAS_MONETARIAS = ("balanceAnchor", "balanceDivergence")


def upgrade() -> None:
    for coluna in COLUNAS_MONETARIAS:
        op.alter_column(
            "accounts",
            coluna,
            existing_type=sa.Float(),
            type_=sa.Numeric(14, 2, asdecimal=False),
            existing_nullable=True,
            postgresql_using=f'"{coluna}"::numeric(14, 2)',
        )

    op.alter_column(
        "transactions",
        "absorbedExternalIds",
        existing_type=sa.JSON(),
        type_=postgresql.JSONB(astext_type=Text()),
        existing_nullable=False,
        postgresql_using='"absorbedExternalIds"::jsonb',
    )

    op.alter_column(
        "ignoredMovements",
        "kind",
        existing_type=sa.String(length=16),
        existing_nullable=False,
        server_default="undone",
    )


def downgrade() -> None:
    op.alter_column(
        "ignoredMovements",
        "kind",
        existing_type=sa.String(length=16),
        existing_nullable=False,
        server_default=None,
    )

    op.alter_column(
        "transactions",
        "absorbedExternalIds",
        existing_type=postgresql.JSONB(astext_type=Text()),
        type_=sa.JSON(),
        existing_nullable=False,
        postgresql_using='"absorbedExternalIds"::json',
    )

    for coluna in reversed(COLUNAS_MONETARIAS):
        op.alter_column(
            "accounts",
            coluna,
            existing_type=sa.Numeric(14, 2, asdecimal=False),
            type_=sa.Float(),
            existing_nullable=True,
            postgresql_using=f'"{coluna}"::double precision',
        )

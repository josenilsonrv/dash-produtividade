"""etapa_da_conciliacao

Revision ID: e9c1d3b5a7f2
Revises: d8e0f2a4b6c8

§44 — a Conciliacao passa a ser uma CASCATA. O lancamento importado/sincronizado publica em que
ETAPA esta:

- `transactions` ganha `conciliationStage` (nullable): `NULL` = ainda na TRIAGEM; `receita` =
  falta escolher a CONTA; `transferencia` = faltam as PONTAS (origem/destino); `categoria` =
  falta a CATEGORIA; `concluido` = terminou a cascata.
- BACKFILL: o que JA estava conciliado (`reconciled = true`) entra como `concluido`; o resto fica
  `NULL` e passa a aparecer na triagem (o comportamento novo).

`create_all` NAO altera tabela existente: sem esta migracao o backend quebraria em producao.
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "e9c1d3b5a7f2"
down_revision = "d8e0f2a4b6c8"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "transactions",
        sa.Column("conciliationStage", sa.String(length=16), nullable=True),
    )
    # §44: o que ja estava conferido nasce "concluido" — o resto entra na triagem.
    op.execute(
        "UPDATE transactions SET \"conciliationStage\" = 'concluido' "
        "WHERE reconciled IS TRUE"
    )


def downgrade() -> None:
    op.drop_column("transactions", "conciliationStage")

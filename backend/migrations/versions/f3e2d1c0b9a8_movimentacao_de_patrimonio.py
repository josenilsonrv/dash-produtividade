"""transactions: vinculo com a subcategoria de patrimonio (meta, investimento, item)

Revision ID: f3e2d1c0b9a8
Revises: d5f7a9b1c3e5

A movimentacao de patrimonio (aporte/resgate/rendimento de uma meta, de um investimento ou de um
item) passa a gerar um LANCAMENTO VINCULADO. As tres colunas novas em `transactions` sao o vinculo:
e por elas que a tela mostra o historico da subcategoria e o Dashboard separa a "Movimentacao de
patrimonio do mes" de receitas/despesas. Em `goalMovements`, `transactionId` guarda o caminho de
volta (o historico da secao continua existindo ao lado do lancamento).

`create_all` NAO altera tabela existente: sem esta migracao o backend quebraria em producao.
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "f3e2d1c0b9a8"
down_revision = "d5f7a9b1c3e5"
branch_labels = None
depends_on = None

# As tres colunas de `transactions` e os indices, na mesma ordem do downgrade.
COLUNAS = ("goalId", "investmentId", "patrimonyItemId")
INDICES = {
    "goalId": "ix_transactions_goalId",
    "investmentId": "ix_transactions_investmentId",
    "patrimonyItemId": "ix_transactions_patrimonyItemId",
}


def upgrade() -> None:
    for coluna in COLUNAS:
        op.add_column(
            "transactions",
            sa.Column(coluna, sa.String(length=64), nullable=True),
        )
        op.create_index(INDICES[coluna], "transactions", [coluna])

    op.add_column(
        "goalMovements",
        sa.Column("transactionId", sa.String(length=64), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("goalMovements", "transactionId")
    for coluna in COLUNAS:
        op.drop_index(INDICES[coluna], table_name="transactions")
        op.drop_column("transactions", coluna)

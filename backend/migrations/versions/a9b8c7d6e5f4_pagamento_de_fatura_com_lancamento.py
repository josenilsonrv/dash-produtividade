"""transactions.pagamentoDeFatura: o dinheiro da fatura paga ganha lancamento

Revision ID: a9b8c7d6e5f4
Revises: f3e2d1c0b9a8

Pagar a fatura debita a conta escolhida — e o dinheiro precisa de rastro em Transacoes. A coluna
guarda o vinculo com o `CardStatementPayment` do ciclo: o lancamento nasce `transfer` (NEUTRO em
receitas/despesas, porque as compras JA eram as despesas) e o registro do pagamento continua sendo
o historico da fatura.

`create_all` NAO altera tabela existente: sem esta migracao o backend quebraria em producao.
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "a9b8c7d6e5f4"
down_revision = "f3e2d1c0b9a8"
branch_labels = None
depends_on = None

COLUNA = "cardStatementPaymentId"
INDICE = "ix_transactions_cardStatementPaymentId"


def upgrade() -> None:
    op.add_column(
        "transactions",
        sa.Column(COLUNA, sa.String(length=64), nullable=True),
    )
    op.create_index(INDICE, "transactions", [COLUNA])


def downgrade() -> None:
    op.drop_index(INDICE, table_name="transactions")
    op.drop_column("transactions", COLUNA)

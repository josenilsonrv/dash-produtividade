"""Conta de origem organizavel + dado original da conta (§47/§50).

Revision ID: a5c7e9b1d3f5
Revises: b1c2d3e4f5a6

Duas mudancas que andam juntas:

1. `categoryRules.accountId` — a conta de ORIGEM que a regra de transferencia (§47) ensina. As
   proximas importacoes que casarem entram como `transfer` COM essa origem e, com `applyNow`, o
   historico de mesma nomenclatura e' convertido junto (o efeito no saldo e' reacertado). Nula nas
   regras de categoria e quando o usuario nao ensina a origem.
2. `transactions.originalAccountId` — a conta de ORIGEM no momento em que a linha ENTROU
   (import/manual). A conta ATUAL (`accountId`) passou a ser ORGANIZACAO do usuario: pode ser
   ajustada, marcando `userEdited` (§47/§50); o valor de ORIGEM fica guardado aqui, para a modal
   mostrar os "dados originais do import".

Backfill: `originalAccountId = accountId` nos lancamentos existentes (a conta atual E' a origem de
quem nasceu antes deste campo).

`create_all` NAO altera tabela existente: sem esta migracao o backend quebraria em producao ao
consultar as colunas novas.
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

# Identificadores da revisao, usados pelo Alembic.
revision = "a5c7e9b1d3f5"
down_revision = "b1c2d3e4f5a6"
branch_labels = None
depends_on = None

BACKFILL_ORIGINAL = """
UPDATE public."transactions"
   SET "originalAccountId" = "accountId"
 WHERE "originalAccountId" = '';
"""


def upgrade() -> None:
    op.add_column(
        "categoryRules",
        sa.Column("accountId", sa.String(length=64), nullable=True),
    )
    op.add_column(
        "transactions",
        sa.Column("originalAccountId", sa.String(length=64), nullable=False, server_default=""),
    )
    # Backfill ANTES de remover o default: a conta ATUAL e' a origem de quem nasceu antes do campo.
    op.execute(BACKFILL_ORIGINAL)
    op.alter_column("transactions", "originalAccountId", server_default=None)


def downgrade() -> None:
    op.drop_column("transactions", "originalAccountId")
    op.drop_column("categoryRules", "accountId")

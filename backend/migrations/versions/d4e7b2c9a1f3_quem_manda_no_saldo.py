"""quem manda no saldo + conta padrao

Revision ID: d4e7b2c9a1f3
Revises: c9d1f0a4b2e7
Create Date: 2026-09-14 23:30:00.000000

Duas colunas que fecham a regra de "um tratamento so" para qualquer origem (§48):

1. `accounts.balanceSource` — `app` (o app soma os lancamentos) ou `institution` (o banco
   informa o saldo, no Open Finance). E o que impede mover/editar/apagar um lancamento de
   mexer num saldo que o app nao calcula.
2. `userProfile.defaultAccountId` — a conta padrao escolhida pelo usuario, usada como valor
   inicial na importacao por arquivo e nos cadastros rapidos.

Backfill do `balanceSource`: as contas com `externalId` do Mercado Pago (`mp:...`) sao
calculadas pelo app; as demais com `externalId` (Open Finance) sao da instituicao; o resto
fica `app`.

`create_all` NAO altera tabela existente: sem esta migracao o backend quebraria em producao.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# Identificadores da revisao, usados pelo Alembic.
revision: str = 'd4e7b2c9a1f3'
down_revision: Union[str, None] = 'c9d1f0a4b2e7'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


BACKFILL_BALANCE_SOURCE = """
UPDATE public."accounts"
   SET "balanceSource" = 'institution'
 WHERE "externalId" IS NOT NULL AND "externalId" NOT LIKE 'mp:%';
"""


def upgrade() -> None:
    op.add_column(
        "accounts",
        sa.Column(
            "balanceSource", sa.String(length=16), nullable=False, server_default="app"
        ),
    )
    op.execute(BACKFILL_BALANCE_SOURCE)
    op.alter_column("accounts", "balanceSource", server_default=None)

    op.add_column(
        "userProfile",
        sa.Column("defaultAccountId", sa.String(length=64), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("userProfile", "defaultAccountId")
    op.drop_column("accounts", "balanceSource")

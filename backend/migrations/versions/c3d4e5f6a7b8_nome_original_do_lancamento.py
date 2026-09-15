"""Nome original do lancamento importado (§53).

Revision ID: c3d4e5f6a7b8
Revises: b2c3d4e5f6a7

Cria `transactions.originalDescription`: a legenda que veio do provedor/arquivo, gravada na
importacao e nunca alterada. O usuario pode renomear o lancamento (titulo) a vontade; o texto
de origem continua guardado para (a) ser mostrado na janela de edicao e (b) voltar no
"Restaurar > resetar dados".

Sem backfill possivel: nos lancamentos anteriores este dado nao existe (foi sobrescrito quando
o usuario renomeou). Ficam com string vazia e a tela trata como "sem nome original".
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "c3d4e5f6a7b8"
down_revision = "b2c3d4e5f6a7"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "transactions",
        sa.Column("originalDescription", sa.String(length=500), nullable=False, server_default=""),
    )
    op.alter_column("transactions", "originalDescription", server_default=None)


def downgrade() -> None:
    op.drop_column("transactions", "originalDescription")

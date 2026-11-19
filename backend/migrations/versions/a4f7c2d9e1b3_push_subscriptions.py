"""push_subscriptions

Revision ID: a4f7c2d9e1b3
Revises: e9c1d3b5a7f2

Web Push dos lembretes das metas: cada DISPOSITIVO inscrito guarda o `endpoint` do servico de push
e o par de chaves (`p256dh`/`auth`) usado para cifrar a mensagem. Sendo tabela NOVA, leva RLS +
policy por DONO na MESMA revisao: sem isso o endpoint/segredo do dispositivo ficaria exposto a
chave publica do projeto (ver `docs/migracoes.md`). O backend acessa com a conexao do servidor
(papel dono), que NAO passa pela policy.

`create_all` NAO cria RLS nem altera schema em Postgres: sem esta migracao a tabela nao existe.
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "a4f7c2d9e1b3"
down_revision = "e9c1d3b5a7f2"
branch_labels = None
depends_on = None


def _sql_rls_por_dono() -> str:
    """RLS das inscricoes: o navegador (chave publica) so ve/gerencia os proprios dispositivos."""
    return """
ALTER TABLE public."pushSubscriptions" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "pushSubscriptions_por_dono" ON public."pushSubscriptions";
CREATE POLICY "pushSubscriptions_por_dono" ON public."pushSubscriptions"
    FOR ALL TO authenticated
    USING ("userId" = (SELECT auth.uid())::text)
    WITH CHECK ("userId" = (SELECT auth.uid())::text);
"""


def upgrade() -> None:
    op.create_table(
        "pushSubscriptions",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("userId", sa.String(length=64), nullable=True),
        sa.Column("endpoint", sa.String(length=1000), nullable=False),
        sa.Column("p256dh", sa.String(length=255), nullable=False),
        sa.Column("auth", sa.String(length=255), nullable=False),
        sa.Column("userAgent", sa.String(length=255), nullable=False),
        sa.Column("createdAt", sa.String(length=10), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("endpoint", name="uq_pushSubscriptions_endpoint"),
    )
    op.create_index("ix_pushSubscriptions_userId", "pushSubscriptions", ["userId"])

    op.execute(_sql_rls_por_dono())


def downgrade() -> None:
    op.execute('DROP POLICY IF EXISTS "pushSubscriptions_por_dono" ON public."pushSubscriptions";')
    op.execute('ALTER TABLE public."pushSubscriptions" DISABLE ROW LEVEL SECURITY;')

    op.drop_index("ix_pushSubscriptions_userId", table_name="pushSubscriptions")
    op.drop_table("pushSubscriptions")

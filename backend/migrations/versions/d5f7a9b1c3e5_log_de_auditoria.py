"""log_de_auditoria

Revision ID: d5f7a9b1c3e5
Revises: c4e6f8a0b2d3

F3 — trilha de auditoria das alteracoes em dados financeiros (decisao 11B: **so metadados**).

Cria `auditLog` (quem / quando / recurso / acao / id / origem / resultado). Sendo tabela NOVA, leva
RLS + policy por workspace na MESMA revisao: sem isso ela ficaria exposta a chave publica do
projeto (ver `docs/migracoes.md`). Linha sem `workspaceId` (o middleware nao le payload) nao casa
com a policy — fica invisivel para `authenticated`, que e o comportamento desejado.

`create_all` NAO altera tabela existente nem cria com RLS: sem esta migracao a trilha nao existe.
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "d5f7a9b1c3e5"
down_revision = "c4e6f8a0b2d3"
branch_labels = None
depends_on = None


def _sql_rls_por_workspace() -> str:
    """RLS da trilha: mesma policy por workspace usada pelas demais tabelas do projeto."""
    return """
ALTER TABLE public."auditLog" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "auditLog_por_workspace" ON public."auditLog";
CREATE POLICY "auditLog_por_workspace" ON public."auditLog"
    FOR ALL TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.workspaces w
            WHERE w.id = "workspaceId" AND w."userId" = (SELECT auth.uid())::text
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.workspaces w
            WHERE w.id = "workspaceId" AND w."userId" = (SELECT auth.uid())::text
        )
    );
"""


def upgrade() -> None:
    op.create_table(
        "auditLog",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("userId", sa.String(length=64), nullable=True),
        sa.Column("workspaceId", sa.String(length=64), nullable=True),
        sa.Column("resource", sa.String(length=64), nullable=False),
        sa.Column("action", sa.String(length=16), nullable=False),
        sa.Column("targetId", sa.String(length=64), nullable=True),
        sa.Column("at", sa.String(length=32), nullable=False),
        sa.Column("source", sa.String(length=255), nullable=False),
        sa.Column("result", sa.String(length=16), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_auditLog_userId", "auditLog", ["userId"])
    op.create_index("ix_auditLog_workspaceId", "auditLog", ["workspaceId"])
    op.create_index("ix_auditLog_at", "auditLog", ["at"])

    op.execute(_sql_rls_por_workspace())


def downgrade() -> None:
    op.execute('DROP POLICY IF EXISTS "auditLog_por_workspace" ON public."auditLog";')
    op.execute('ALTER TABLE public."auditLog" DISABLE ROW LEVEL SECURITY;')

    op.drop_index("ix_auditLog_at", table_name="auditLog")
    op.drop_index("ix_auditLog_workspaceId", table_name="auditLog")
    op.drop_index("ix_auditLog_userId", table_name="auditLog")
    op.drop_table("auditLog")

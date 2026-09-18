"""fila_de_importacao_e_status

Revision ID: c4e6f8a0b2d3
Revises: b3c5d7e9f1a2

F1 — a importacao grande sai de dentro da requisicao.

- `importJobs` ganha os campos EXECUTAVEIS que faltavam (`status`, `storagePath`, `error`,
  `startedAt`, `finishedAt`, `attempts`). As colunas NAO NULAS entram com `server_default`
  porque a tabela ja tem dados (os recibos antigos sao, na pratica, `completed`) e o default e
  removido em seguida — quem preenche passa a ser o codigo (modelo/worker);
- nasce `importQueue`, a fila consumida pelo worker. Sendo tabela NOVA, leva RLS + policy por
  workspace na MESMA revisao: sem isso ela ficaria exposta a chave publica do projeto (ver
  `docs/migracoes.md`).

`create_all` NAO altera tabela existente: sem esta migracao o backend quebraria em producao.
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "c4e6f8a0b2d3"
down_revision = "b3c5d7e9f1a2"
branch_labels = None
depends_on = None


def _sql_rls_por_workspace() -> str:
    """RLS da fila: mesma policy por workspace usada pelas demais tabelas do projeto.

    `importQueue.workspaceId` aponta para `workspaces`, entao o dono (via `auth.uid()`) so
    enxerga a linha dos proprios workspaces. O papel `anon` (chave publica) nao recebe policy.
    """
    return """
ALTER TABLE public."importQueue" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "importQueue_por_workspace" ON public."importQueue";
CREATE POLICY "importQueue_por_workspace" ON public."importQueue"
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
    # ---- importJobs: campos do job executavel (tabela JA populada) ----
    op.add_column(
        "importJobs",
        sa.Column("status", sa.String(length=16), nullable=False, server_default="completed"),
    )
    op.alter_column("importJobs", "status", server_default=None)

    op.add_column("importJobs", sa.Column("storagePath", sa.String(length=500), nullable=True))
    op.add_column("importJobs", sa.Column("error", sa.String(length=1000), nullable=True))
    op.add_column("importJobs", sa.Column("startedAt", sa.String(length=32), nullable=True))
    op.add_column("importJobs", sa.Column("finishedAt", sa.String(length=32), nullable=True))
    op.add_column(
        "importJobs",
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
    )
    op.alter_column("importJobs", "attempts", server_default=None)

    # ---- importQueue: a fila (tabela NOVA) ----
    op.create_table(
        "importQueue",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("jobId", sa.String(length=64), nullable=False),
        sa.Column("workspaceId", sa.String(length=64), nullable=True),
        sa.Column("userId", sa.String(length=64), nullable=True),
        sa.Column("priority", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("availableAt", sa.String(length=32), nullable=False),
        sa.Column("lockedBy", sa.String(length=64), nullable=True),
        sa.Column("lockedAt", sa.String(length=32), nullable=True),
        sa.Column("attempts", sa.Integer(), nullable=False),
        sa.Column("payloadPath", sa.String(length=500), nullable=True),
        sa.Column("createdAt", sa.String(length=32), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_importQueue_jobId", "importQueue", ["jobId"])
    op.create_index("ix_importQueue_workspaceId", "importQueue", ["workspaceId"])
    op.create_index("ix_importQueue_userId", "importQueue", ["userId"])

    op.execute(_sql_rls_por_workspace())


def downgrade() -> None:
    op.execute('DROP POLICY IF EXISTS "importQueue_por_workspace" ON public."importQueue";')
    op.execute('ALTER TABLE public."importQueue" DISABLE ROW LEVEL SECURITY;')

    op.drop_index("ix_importQueue_userId", table_name="importQueue")
    op.drop_index("ix_importQueue_workspaceId", table_name="importQueue")
    op.drop_index("ix_importQueue_jobId", table_name="importQueue")
    op.drop_table("importQueue")

    op.drop_column("importJobs", "attempts")
    op.drop_column("importJobs", "finishedAt")
    op.drop_column("importJobs", "startedAt")
    op.drop_column("importJobs", "error")
    op.drop_column("importJobs", "storagePath")
    op.drop_column("importJobs", "status")

"""ignored_movements

Revision ID: b7f4c1d92e08
Revises: 8b170702408b
Create Date: 2026-09-14 20:30:00.000000

Movimentos externos que o usuario DESFEZ (`IgnoredMovement`).

Por que a tabela existe: ao desfazer uma importacao de provedor (Mercado Pago / Open
Finance), o extrato continua no provedor e a deduplicacao so compara com o que existe no
banco — entao a sincronizacao seguinte recriava os lancamentos apagados. Aqui fica o
`externalId` recusado, por workspace, e o desfazer passa a prevalecer.

A tabela e criada AQUI (e nao so pelo `create_all` do boot) porque o RLS faz parte da
migracao: sem ele a nova tabela nasceria exposta para a chave publica do projeto —
`test_rls_integration.py` cobre exatamente esse esquecimento.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
# `Text` e usado pelo Alembic ao renderizar colunas JSONB
# (`postgresql.JSONB(astext_type=Text())`) — sem este import a revisao nao aplica.
from sqlalchemy import Text


# Identificadores da revisao, usados pelo Alembic.
revision: str = 'b7f4c1d92e08'
down_revision: Union[str, None] = '8b170702408b'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'ignoredMovements',
        sa.Column('id', sa.String(length=64), nullable=False),
        sa.Column('workspaceId', sa.String(length=64), nullable=True),
        sa.Column('externalId', sa.String(length=128), nullable=False),
        sa.Column('source', sa.String(length=32), nullable=False),
        sa.Column('createdAt', sa.String(length=30), nullable=False),
        sa.PrimaryKeyConstraint('id'),
        # IDEMPOTENTE: o `create_all` do boot roda antes das migracoes e cria a tabela
        # (sem historico e sem RLS). Sem `if_not_exists` esta revisao abortaria com
        # DuplicateTable nesse cenario — foi o que aconteceu em producao, onde a tabela
        # existia mas o banco estava parado na revisao 8b170702408b.
        if_not_exists=True,
    )
    op.create_index(
        op.f('ix_ignoredMovements_workspaceId'),
        'ignoredMovements',
        ['workspaceId'],
        unique=False,
        if_not_exists=True,
    )
    op.create_index(
        op.f('ix_ignoredMovements_externalId'),
        'ignoredMovements',
        ['externalId'],
        unique=False,
        if_not_exists=True,
    )

    # RLS por workspace (mesma regra das demais tabelas que herdam o dono do workspace).
    op.execute(
        """
ALTER TABLE public."ignoredMovements" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "ignoredMovements_por_workspace" ON public."ignoredMovements";
CREATE POLICY "ignoredMovements_por_workspace" ON public."ignoredMovements"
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
    )


def downgrade() -> None:
    op.execute(
        'DROP POLICY IF EXISTS "ignoredMovements_por_workspace" ON public."ignoredMovements";'
    )
    op.drop_index(op.f('ix_ignoredMovements_externalId'), table_name='ignoredMovements')
    op.drop_index(op.f('ix_ignoredMovements_workspaceId'), table_name='ignoredMovements')
    op.drop_table('ignoredMovements')

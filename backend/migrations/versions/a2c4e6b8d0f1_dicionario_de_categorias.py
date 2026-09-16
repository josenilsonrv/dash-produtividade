"""dicionario de palavras-chave como dado

Revision ID: a2c4e6b8d0f1
Revises: a1b2c3d4e5f6
Create Date: 2026-09-15 12:00:00.000000

A tabela `categoryKeywords` (§P12) tira o de/para palavra -> categoria de DENTRO do codigo.

Antes ele existia DUAS vezes (`backend/app/domain/naming.py::PALAVRAS_POR_CATEGORIA` e
`src/lib/categorizer.ts::RULES`) e ja tinha divergido. Agora vira DADO global de referencia
(sem dono, como `institutions`), lido pelos DOIS lados: mudar uma palavra e mexer em UM lugar.

A tabela e criada AQUI (e nao so pelo `create_all` do boot) porque o RLS faz parte da
migracao: sem ele a nova tabela nasceria exposta para a chave publica do projeto —
`test_rls_integration.py` cobre exatamente esse esquecimento.

O backfill semeia o dicionario quando a tabela esta vazia. Sem ele, um banco existente ficaria
sem palavras-chave ate alguem pedir "Restaurar padroes".
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# `Text` e usado pelo Alembic ao renderizar colunas JSONB; mantido por padrao das outras revisoes.
from sqlalchemy import Text  # noqa: F401


# Identificadores da revisao, usados pelo Alembic.
revision: str = 'a2c4e6b8d0f1'
down_revision: Union[str, None] = 'a1b2c3d4e5f6'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _semear_dicionario() -> None:
    """Insert do dicionario padrao quando a tabela esta vazia (idempotente)."""
    # Importado DENTRO da funcao: a migracao roda com `backend` no path (ver `migrations/env.py`),
    # e assim a semente tem UMA fonte (nao ha copia dos termos aqui).
    from alembic import context

    from backend.app.domain.seed import SEED_CATEGORY_KEYWORDS

    # Modo offline (`--sql`) e so inspecao: sem conexao nao ha como ler a contagem.
    if context.is_offline_mode():
        return

    conexao = op.get_bind()
    total = conexao.execute(sa.text('SELECT count(*) FROM public."categoryKeywords"')).scalar()
    if total:
        return

    tabela = sa.table(
        "categoryKeywords",
        sa.column("id", sa.String),
        sa.column("term", sa.String),
        sa.column("categoryKey", sa.String),
        sa.column("priority", sa.Integer),
        sa.column("type", sa.String),
        sa.column("active", sa.Boolean),
    )
    op.bulk_insert(tabela, list(SEED_CATEGORY_KEYWORDS))


def upgrade() -> None:
    op.create_table(
        'categoryKeywords',
        sa.Column('id', sa.String(length=64), nullable=False),
        sa.Column('term', sa.String(length=255), nullable=False),
        sa.Column('categoryKey', sa.String(length=64), nullable=False),
        sa.Column('priority', sa.Integer(), nullable=False),
        sa.Column('type', sa.String(length=16), nullable=False),
        sa.Column('active', sa.Boolean(), nullable=False),
        sa.PrimaryKeyConstraint('id'),
        # IDEMPOTENTE: se um `create_all` de boot ja tiver criado a tabela, a revisao segue e
        # aplica o que importa (RLS/policy e o backfill) em vez de abortar com DuplicateTable.
        if_not_exists=True,
    )
    op.create_index(
        op.f('ix_categoryKeywords_categoryKey'),
        'categoryKeywords',
        ['categoryKey'],
        unique=False,
        if_not_exists=True,
    )

    # Dados de referencia COMPARTILHADOS: RLS ligado e leitura para quem esta autenticado
    # (mesma regra de `institutions`); `anon` nao recebe policy nenhuma.
    op.execute(
        """
ALTER TABLE public."categoryKeywords" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "categoryKeywords_leitura" ON public."categoryKeywords";
CREATE POLICY "categoryKeywords_leitura" ON public."categoryKeywords"
    FOR SELECT TO authenticated
    USING (true);
"""
    )

    _semear_dicionario()


def downgrade() -> None:
    op.execute(
        'DROP POLICY IF EXISTS "categoryKeywords_leitura" ON public."categoryKeywords";'
    )
    op.drop_index(op.f('ix_categoryKeywords_categoryKey'), table_name='categoryKeywords')
    op.drop_table('categoryKeywords')

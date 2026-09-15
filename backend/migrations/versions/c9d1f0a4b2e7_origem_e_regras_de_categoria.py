"""origem do lancamento + regras de categoria por contraparte

Revision ID: c9d1f0a4b2e7
Revises: b7f4c1d92e08
Create Date: 2026-09-14 22:10:00.000000

Duas mudancas que andam juntas (§45/§46):

1. `categoryRules`: a regra de categorizacao PERSISTENTE por estabelecimento/pessoa.
   A tabela e criada AQUI (e nao so pelo `create_all` do boot) porque o RLS faz parte da
   migracao: sem ele a tabela nasceria exposta para a chave publica do projeto —
   `test_rls_integration.py` cobre exatamente esse esquecimento.
2. `transactions`: `counterparties` (fatores detectados na sincronizacao),
   `categorySource` (como a categoria foi decidida) e `source` (a ORIGEM do lancamento).
   Juntas, dao a trilha de ponta a ponta.

`create_all` NAO altera tabela existente: sem esta migracao o backend quebraria em
producao ao consultar as colunas novas. O `source` dos lancamentos que JA EXISTEM e
preenchido por um backfill deterministico (lote -> formato; `mp-` -> mercadopago; outros
ids externos -> openfinance; `recurrenceId` -> recurrence; resto -> manual).
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
# `Text` e usado pelo Alembic ao renderizar colunas JSONB
# (`postgresql.JSONB(astext_type=Text())`) — sem este import a revisao nao aplica.
from sqlalchemy import Text
from sqlalchemy.dialects import postgresql


# Identificadores da revisao, usados pelo Alembic.
revision: str = 'c9d1f0a4b2e7'
down_revision: Union[str, None] = 'b7f4c1d92e08'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


# Backfill do `source`: o que ja existe ganha a origem provavel.
BACKFILL_SOURCE = """
UPDATE public."transactions" t
   SET "source" = CASE
       WHEN j.format = 'OFX' THEN 'ofx'
       WHEN j.format = 'CSV' THEN 'csv'
       WHEN j.format IN ('Excel', 'XLSX', 'xlsx') THEN 'xlsx'
       WHEN j.format = 'PDF' THEN 'pdf'
       WHEN j.format = 'Open Finance' THEN 'openfinance'
       WHEN j.format = 'Mercado Pago' THEN 'mercadopago'
       ELSE t."source" END
  FROM public."importJobs" j
 WHERE t."importJobId" = j.id;

UPDATE public."transactions"
   SET "source" = 'mercadopago'
 WHERE "importJobId" IS NULL AND "externalId" LIKE 'mp-%';

UPDATE public."transactions"
   SET "source" = 'openfinance'
 WHERE "importJobId" IS NULL AND "externalId" IS NOT NULL AND "externalId" NOT LIKE 'mp-%';

UPDATE public."transactions"
   SET "source" = 'recurrence'
 WHERE "importJobId" IS NULL AND "recurrenceId" IS NOT NULL;
"""


def upgrade() -> None:
    # ============ transactions: trilha do lancamento ============
    # `server_default` existe SO para preencher as linhas que ja existem; ele e removido no
    # fim para nao divergir dos modelos (que definem o default no lado do Python).
    op.add_column(
        "transactions",
        sa.Column(
            "counterparties",
            postgresql.JSONB(astext_type=Text()),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
    )
    op.add_column(
        "transactions",
        sa.Column("categorySource", sa.String(length=16), nullable=False, server_default=""),
    )
    op.add_column(
        "transactions",
        sa.Column("source", sa.String(length=16), nullable=False, server_default="manual"),
    )
    op.create_index(op.f("ix_transactions_source"), "transactions", ["source"], unique=False)

    # ============ regras de categorizacao persistente (§45) ============
    op.create_table(
        "categoryRules",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("userId", sa.String(length=64), nullable=True),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("pattern", sa.String(length=255), nullable=False),
        sa.Column("matchKey", sa.String(length=255), nullable=False),
        sa.Column("aliases", postgresql.JSONB(astext_type=Text()), nullable=False),
        sa.Column("counterpartyId", sa.String(length=128), nullable=True),
        sa.Column("categoryId", sa.String(length=64), nullable=False),
        sa.Column("type", sa.String(length=16), nullable=False),
        sa.Column("source", sa.String(length=32), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False),
        sa.Column("createdAt", sa.String(length=30), nullable=False),
        sa.Column("updatedAt", sa.String(length=30), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        # IDEMPOTENTE pelo mesmo motivo de `b7f4c1d92e08`: o `create_all` do boot cria a
        # tabela antes da migracao (foi o caso em producao). A POLICY/RLS logo abaixo continua
        # sendo aplicada em qualquer cenario.
        if_not_exists=True,
    )
    op.create_index(
        op.f("ix_categoryRules_userId"), "categoryRules", ["userId"], unique=False, if_not_exists=True
    )
    op.create_index(
        op.f("ix_categoryRules_matchKey"),
        "categoryRules",
        ["matchKey"],
        unique=False,
        if_not_exists=True,
    )
    op.create_index(
        op.f("ix_categoryRules_counterpartyId"),
        "categoryRules",
        ["counterpartyId"],
        unique=False,
        if_not_exists=True,
    )

    # RLS por dono (mesma regra de `categories`): sem isto a tabela nasceria exposta para a
    # chave publica do projeto.
    op.execute(
        """
ALTER TABLE public."categoryRules" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "categoryRules_dono" ON public."categoryRules";
CREATE POLICY "categoryRules_dono" ON public."categoryRules"
    FOR ALL TO authenticated
    USING ("userId" = (SELECT auth.uid())::text)
    WITH CHECK ("userId" = (SELECT auth.uid())::text);
"""
    )

    # Backfill DEPOIS das colunas existirem e ANTES de tirar o server_default.
    op.execute(BACKFILL_SOURCE)

    for coluna in ("counterparties", "categorySource", "source"):
        op.alter_column("transactions", coluna, server_default=None)


def downgrade() -> None:
    op.execute('DROP POLICY IF EXISTS "categoryRules_dono" ON public."categoryRules";')
    op.drop_index(op.f("ix_categoryRules_counterpartyId"), table_name="categoryRules")
    op.drop_index(op.f("ix_categoryRules_matchKey"), table_name="categoryRules")
    op.drop_index(op.f("ix_categoryRules_userId"), table_name="categoryRules")
    op.drop_table("categoryRules")

    op.drop_index(op.f("ix_transactions_source"), table_name="transactions")
    op.drop_column("transactions", "source")
    op.drop_column("transactions", "categorySource")
    op.drop_column("transactions", "counterparties")


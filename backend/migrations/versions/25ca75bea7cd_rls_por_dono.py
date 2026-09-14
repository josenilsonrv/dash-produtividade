"""rls_por_dono

Revision ID: 25ca75bea7cd
Revises: f581b49181ba
Create Date: 2026-09-14 01:02:05.048178

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
# `Text` e usado pelo Alembic ao renderizar colunas JSONB
# (`postgresql.JSONB(astext_type=Text())`) — sem este import a revisao nao aplica.
from sqlalchemy import Text


# Identificadores da revisao, usados pelo Alembic.
revision: str = '25ca75bea7cd'
down_revision: Union[str, None] = 'f581b49181ba'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


# ============ RLS POR DONO ============
#
# Motivo: o backend usa `service_role` (que ignora RLS), mas a chave publica do projeto
# e PUBLICA por natureza (vai no frontend). Sem RLS ligado, qualquer um com essa chave
# lia e escrevia TODAS as tabelas via PostgREST. Aqui a politica passa a ser "nega por
# padrao": o papel `authenticated` so enxerga as linhas cujo dono e ele, e o papel `anon`
# nao recebe policy nenhuma.
#
# O backend NAO e afetado: ele conecta como dono das tabelas e dono de tabela ignora RLS
# (nao usamos `FORCE ROW LEVEL SECURITY` justamente por isso).
#
# As policies usam `(SELECT auth.uid())` em vez de `auth.uid()` direto por recomendacao
# do Supabase: a subconsulta e avaliada uma vez, nao a cada linha.

DONO_DIRETO = (
    "workspaces",
    "categories",
    "notifications",
    "importTemplates",
    "userProfile",
    "openFinanceConnections",
)

POR_WORKSPACE = (
    "accounts",
    "cards",
    "transactions",
    "budgets",
    "goals",
    "goalMovements",
    "investments",
    "clients",
    "receivables",
    "costCenters",
    "cardStatementPayments",
    "recurrenceRules",
    "patrimonyItems",
    "employees",
    "proLabore",
    "inventoryProducts",
    "inventoryMovements",
    "profitDistributions",
    "taxProfiles",
    "importJobs",
)

# Dados de referencia compartilhados: leitura para quem esta autenticado, sem escrita.
COMPARTILHADAS = ("institutions",)

# Tabelas auxiliares: RLS ligado e nenhuma policy (ninguem acessa pela API publica).
SEM_POLICY = ("alembic_version",)


def _sql_dono_direto(tabela: str) -> str:
    return f"""
ALTER TABLE public."{tabela}" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "{tabela}_dono" ON public."{tabela}";
CREATE POLICY "{tabela}_dono" ON public."{tabela}"
    FOR ALL TO authenticated
    USING ("userId" = (SELECT auth.uid())::text)
    WITH CHECK ("userId" = (SELECT auth.uid())::text);
"""


def _sql_por_workspace(tabela: str) -> str:
    return f"""
ALTER TABLE public."{tabela}" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "{tabela}_por_workspace" ON public."{tabela}";
CREATE POLICY "{tabela}_por_workspace" ON public."{tabela}"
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
    for tabela in DONO_DIRETO:
        op.execute(_sql_dono_direto(tabela))

    for tabela in POR_WORKSPACE:
        op.execute(_sql_por_workspace(tabela))

    for tabela in COMPARTILHADAS:
        op.execute(
            f"""
ALTER TABLE public."{tabela}" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "{tabela}_leitura" ON public."{tabela}";
CREATE POLICY "{tabela}_leitura" ON public."{tabela}"
    FOR SELECT TO authenticated
    USING (true);
"""
        )

    for tabela in SEM_POLICY:
        op.execute(f'ALTER TABLE public."{tabela}" ENABLE ROW LEVEL SECURITY;')


def downgrade() -> None:
    for tabela, sufixo in (
        *((nome, "dono") for nome in DONO_DIRETO),
        *((nome, "por_workspace") for nome in POR_WORKSPACE),
        *((nome, "leitura") for nome in COMPARTILHADAS),
    ):
        op.execute(f'DROP POLICY IF EXISTS "{tabela}_{sufixo}" ON public."{tabela}";')
        op.execute(f'ALTER TABLE public."{tabela}" DISABLE ROW LEVEL SECURITY;')

    for tabela in SEM_POLICY:
        op.execute(f'ALTER TABLE public."{tabela}" DISABLE ROW LEVEL SECURITY;')

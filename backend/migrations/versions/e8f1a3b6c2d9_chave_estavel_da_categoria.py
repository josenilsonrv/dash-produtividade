"""chave estavel da categoria padrao

Revision ID: e8f1a3b6c2d9
Revises: d4e7b2c9a1f3
Create Date: 2026-09-15 00:40:00.000000

`categories.categoryKey` (§48): a chave que o de/para de palavras-chave usa para resolver a
categoria. Antes ele apontava para o NOME, entao renomear uma categoria padrao "quebrava" o
heurístico embutido (as regras do usuario nao eram afetadas — apontam para o `id`).

O backfill usa os nomes canonicos do seed; categorias criadas pelo usuario ficam com a chave
vazia (nao tem heurístico embutido para elas).

`create_all` NAO altera tabela existente: sem esta migracao o backend quebraria em producao.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# Identificadores da revisao, usados pelo Alembic.
revision: str = 'e8f1a3b6c2d9'
down_revision: Union[str, None] = 'd4e7b2c9a1f3'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


CHAVES = (
    ("Moradia", "moradia"),
    ("Alimentação", "alimentacao"),
    ("Transporte", "transporte"),
    ("Saúde", "saude"),
    ("Educação", "educacao"),
    ("Lazer", "lazer"),
    ("Assinaturas", "assinaturas"),
    ("Salário", "salario"),
    ("Freelance", "freelance"),
    ("Investimentos", "investimentos"),
    ("Compras", "compras"),
    ("Impostos", "impostos"),
    ("Transferências", "transferencias"),
)


def upgrade() -> None:
    op.add_column(
        "categories",
        sa.Column("categoryKey", sa.String(length=32), nullable=False, server_default=""),
    )

    quando = " ".join(
        f"WHEN \"name\" = '{nome}' THEN '{chave}'" for nome, chave in CHAVES
    )
    op.execute(
        f"""
UPDATE public."categories"
   SET "categoryKey" = CASE {quando} ELSE "categoryKey" END
 WHERE "categoryKey" = '';
"""
    )

    op.alter_column("categories", "categoryKey", server_default=None)


def downgrade() -> None:
    op.drop_column("categories", "categoryKey")

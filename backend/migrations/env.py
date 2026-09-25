# 💾 [INÍCIO: MIGRAÇÃO - ENV]
"""Ambiente do Alembic.

Os **modelos SQLAlchemy sao a fonte da verdade** (`backend/app/models.py`) e o Alembic
apenas materializa a diferenca entre eles e o banco.

A URL vem de `SUPABASE_MIGRATION_DB_URL` (conexao direta, porta 5432) e nao do
`alembic.ini`: DDL no transaction pooler (6543) nao e confiavel, e segredo nao fica em
arquivo versionado.
"""
from __future__ import annotations

from logging.config import fileConfig

from alembic import context
from sqlalchemy import engine_from_config, pool

from backend.app import models  # noqa: F401  (registra as 27 tabelas na metadata)
from backend.app.config import settings
from backend.app.db import Base

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata


# 🚀 [INÍCIO: ENV - DATABASE URL]
def _database_url() -> str:
    url = settings.migration_database_url
    if not url:
        raise RuntimeError(
            "Configure SUPABASE_MIGRATION_DB_URL (conexao direta, porta 5432) no "
            "backend/.env antes de rodar as migracoes."
        )
    return url
# 🚀 [FIM: ENV - DATABASE URL]


# 🚀 [INÍCIO: ENV - RUN MIGRATIONS OFFLINE]
def run_migrations_offline() -> None:
    """Gera o SQL das migracoes sem conectar (`alembic upgrade head --sql`)."""
    context.configure(
        url=_database_url(),
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        compare_type=True,
        compare_server_default=True,
    )

    with context.begin_transaction():
        context.run_migrations()
# 🚀 [FIM: ENV - RUN MIGRATIONS OFFLINE]


# 🚀 [INÍCIO: ENV - RUN MIGRATIONS ONLINE]
def run_migrations_online() -> None:
    """Aplica as migracoes conectando no banco."""
    configuration = config.get_section(config.config_ini_section, {})
    configuration["sqlalchemy.url"] = _database_url()

    connectable = engine_from_config(
        configuration,
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )

    with connectable.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            compare_type=True,
            compare_server_default=True,
        )

        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
# 🚀 [FIM: ENV - RUN MIGRATIONS ONLINE]
# 💾 [FIM: MIGRAÇÃO - ENV]

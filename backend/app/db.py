"""Engine e sessao do Postgres (Supabase) via psycopg3.

Usa o POOLER do Supabase: `NullPool` + prepared statements desabilitados, que e o
modo suportado no transaction pooler (porta 6543). A service_role fica so no servidor.

Se `SUPABASE_DB_URL` nao estiver configurada, `engine` fica `None` e a API responde
503 nas rotas de dados — assim o projeto importa e os testes rodam sem banco real.
"""
from __future__ import annotations

from collections.abc import Iterator
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.pool import NullPool

from .config import settings


class Base(DeclarativeBase):
    """Base declarativa com `to_dict()` generico usando o nome real da coluna.

    As colunas no banco ficam em camelCase (mesmo contrato dos tipos TypeScript),
    e o `to_dict()` devolve exatamente essas chaves para a API.
    """

    def to_dict(self) -> dict[str, Any]:
        return {column.name: getattr(self, column.key) for column in self.__table__.columns}


def _build_engine() -> Engine | None:
    url = settings.database_url
    if not url:
        return None
    return create_engine(
        url,
        poolclass=NullPool,
        # pgbouncer (transaction pooler) nao suporta prepared statements.
        connect_args={"prepare_threshold": None},
    )


engine: Engine | None = _build_engine()

SessionLocal = sessionmaker(bind=engine, autocommit=False, autoflush=False) if engine else None


def init_db() -> None:
    """Cria as tabelas que ainda nao existem (idempotente)."""
    if engine is None:
        return
    Base.metadata.create_all(bind=engine)


def get_db() -> Iterator[Session]:
    """Dependencia do FastAPI: uma sessao por requisicao."""
    if SessionLocal is None:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "SUPABASE_DB_URL nao configurada. Copie backend/.env.example para backend/.env.",
        )
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()

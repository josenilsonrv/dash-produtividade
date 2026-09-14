"""Fixtures dos testes: SQLite em memoria no lugar do Supabase.

O `SUPABASE_DB_URL` fica vazio para que o app nao tente abrir conexao real, e a
autenticacao e desligada (`AUTH_ENABLED=false`) para exercitar as rotas direto.

Todas as variaveis que mudam comportamento sao fixadas aqui: os testes nao podem
depender do `backend/.env` de quem roda (que tem segredos como `ADMIN_API_KEY`).
Variaveis de ambiente tem prioridade sobre o arquivo `.env` no pydantic-settings.
"""
from __future__ import annotations

import os

os.environ["APP_ENV"] = "development"
os.environ["AUTH_ENABLED"] = "false"
os.environ["SEED_DEMO_DATA"] = "false"
os.environ["ADMIN_API_KEY"] = ""
os.environ["SUPABASE_DB_URL"] = ""
os.environ["SUPABASE_MIGRATION_DB_URL"] = ""
os.environ["SUPABASE_URL"] = ""

from collections.abc import Iterator  # noqa: E402

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import create_engine  # noqa: E402
from sqlalchemy.orm import Session, sessionmaker  # noqa: E402
from sqlalchemy.pool import StaticPool  # noqa: E402

from backend.app import models  # noqa: E402,F401  (registra as tabelas na metadata)
from backend.app.db import Base, get_db  # noqa: E402
from backend.app.main import app as fastapi_app  # noqa: E402

engine = create_engine(
    "sqlite+pysqlite:///:memory:",
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)
TestingSession = sessionmaker(bind=engine, autocommit=False, autoflush=False)


@pytest.fixture
def db_session() -> Iterator[Session]:
    """Banco limpo por teste."""
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    session = TestingSession()
    try:
        yield session
    finally:
        session.close()


@pytest.fixture
def client(db_session: Session) -> Iterator[TestClient]:
    """TestClient com a dependencia de banco apontando para o SQLite de teste."""

    def override_get_db() -> Iterator[Session]:
        yield db_session

    fastapi_app.dependency_overrides[get_db] = override_get_db
    with TestClient(fastapi_app) as test_client:
        yield test_client
    fastapi_app.dependency_overrides.clear()

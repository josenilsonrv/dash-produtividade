"""Aplicacao FastAPI do FinControl (backend Python + Supabase).

Executar em desenvolvimento:
    uvicorn backend.app.main:app --reload --port 8000

A ordem de registro importa: os routers de DOMINIO vem antes do CRUD generico, para
que regras como o ajuste de saldo tenham prioridade sobre a escrita generica.
"""
from __future__ import annotations

from contextlib import asynccontextmanager
from typing import AsyncIterator

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import settings, validate_runtime_settings
from .db import SessionLocal, init_db
from .domain.seed import seed_database
from .routers import (
    admin,
    generic,
    goals,
    imports,
    inventory,
    openfinance,
    recurrences,
    statements,
    transactions,
    workspaces,
)


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Valida a configuracao, cria as tabelas que faltam e semeia o banco vazio.

    `validate_runtime_settings` roda primeiro e de proposito: em producao com
    `AUTH_ENABLED=false` ou sem `ADMIN_API_KEY`, a API **nao sobe** — e melhor nao subir
    do que subir aberta.
    """
    validate_runtime_settings()
    init_db()
    if SessionLocal is not None and settings.seed_demo_data:
        session = SessionLocal()
        try:
            seed_database(session, demo=True)
        finally:
            session.close()
    yield


app = FastAPI(
    title="FinControl API",
    version="1.0.0",
    description="Backend do FinControl: FastAPI + Supabase (Postgres via psycopg3).",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# 1) Dominio (transacoes, faturas, recorrencias, importacoes, estoque, metas, workspaces,
#    Open Finance)
for _module in (
    transactions,
    statements,
    recurrences,
    imports,
    inventory,
    goals,
    workspaces,
    openfinance,
):
    app.include_router(_module.router)

# 2) Administracao (health, seed, import-all, dashboard)
app.include_router(admin.router)

# 3) CRUD generico para todos os recursos (leitura + escrita onde nao ha regra propria)
app.include_router(generic.router)


@app.get("/", tags=["infra"])
def root() -> dict[str, str]:
    return {
        "name": "FinControl API",
        "docs": "/docs",
        "health": "/api/health",
    }

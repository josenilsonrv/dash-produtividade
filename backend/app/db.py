# 💾 [INÍCIO: BANCO DE DADOS - DB]
"""Engine e sessao do Postgres (Supabase) via psycopg3.

Usa o POOLER do Supabase: `NullPool` + prepared statements desabilitados, que e o
modo suportado no transaction pooler (porta 6543). A service_role fica so no servidor.

Se `SUPABASE_DB_URL` nao estiver configurada, `engine` fica `None` e a API responde
503 nas rotas de dados — assim o projeto importa e os testes rodam sem banco real.
"""
from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path
from typing import Any

from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory
from fastapi import HTTPException, status
from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.pool import NullPool

from .config import settings


# 🚀 [INÍCIO: BACKEND - DB - BASE]
class Base(DeclarativeBase):
    """Base declarativa com `to_dict()` generico usando o nome real da coluna.

    As colunas no banco ficam em camelCase (mesmo contrato dos tipos TypeScript),
    e o `to_dict()` devolve exatamente essas chaves para a API.
    """

    def to_dict(self) -> dict[str, Any]:
        return {column.name: getattr(self, column.key) for column in self.__table__.columns}
# 🚀 [FIM: BACKEND - DB - BASE]


# 🚀 [INÍCIO: BACKEND - DB - BUILD ENGINE]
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
# 🚀 [FIM: BACKEND - DB - BUILD ENGINE]


# 🚀 [INÍCIO: BACKEND - DB - INIT DB]
def init_db() -> None:
    """Cria as tabelas que ainda nao existem (idempotente) — **apenas fora do Postgres**.

    No banco real (Supabase) o schema e responsabilidade EXCLUSIVA do Alembic. O `create_all`
    NAO altera tabela existente e, quando cria uma que falta, cria **sem historico de revisao
    e sem RLS**. Foi assim que `categoryRules` e `ignoredMovements` nasceram fora das migracoes
    em producao: o banco ficou 9 revisoes atras, as consultas a `categories`, `accounts`,
    `transactions` e `userProfile` passaram a responder 500 (coluna inexistente) e o app
    mostrou "Sem conexao com o servidor" — enquanto o proprio `create_all` "consertava" o que
    faltava, escondendo a causa.

    Em SQLite (testes e uso local sem Supabase) ele continua sendo a forma pratica de montar o
    schema. Em Postgres, quem aplica e `alembic upgrade head` (ver `docs/migracoes.md`).
    """
    if engine is None or engine.dialect.name == "postgresql":
        return
    Base.metadata.create_all(bind=engine)
# 🚀 [FIM: BACKEND - DB - INIT DB]


# 🚀 [INÍCIO: BACKEND - DB - REVISOES DO BANCO]
def revisoes_do_banco() -> tuple[str | None, str | None]:
    """`(revisao aplicada no banco, cabeca das migracoes)`.

    `(None, None)` quando nao da para determinar (sem banco configurado, sem `alembic.ini`...):
    diagnostico nunca derruba o boot nem o health.

    Existe porque o `/api/health` testava apenas CONECTIVIDADE: um banco 9 revisoes atras
    respondia `{"status": "ok"}` enquanto as colunas novas simplesmente nao existiam. Com este
    par, o boot registra a causa no log e o health consegue dizer que o schema esta atrasado.
    """
    if engine is None:
        return None, None

    try:
        caminho = Path(__file__).resolve().parent.parent / "alembic.ini"
        cabeca = ScriptDirectory.from_config(Config(str(caminho))).get_current_head()
        with engine.connect() as conexao:
            atual = MigrationContext.configure(conexao).get_current_revision()
        return atual, cabeca
    except Exception:  # noqa: BLE001
        return None, None
# 🚀 [FIM: BACKEND - DB - REVISOES DO BANCO]


# 🚀 [INÍCIO: BACKEND - DB - GET DB]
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
# 🚀 [FIM: BACKEND - DB - GET DB]
# 💾 [FIM: BANCO DE DADOS - DB]

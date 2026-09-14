"""Configuracao do backend, lida de `backend/.env` (veja `.env.example`)."""
from __future__ import annotations

from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent


def _normalize_db_url(url: str) -> str:
    """Garante o driver psycopg3 no esquema da URL (aceita `postgres://` do painel)."""
    url = url.strip()
    if url.startswith("postgres://"):
        url = url.replace("postgres://", "postgresql://", 1)
    if url.startswith("postgresql://"):
        url = url.replace("postgresql://", "postgresql+psycopg://", 1)
    return url


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BASE_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # Supabase
    supabase_db_url: str = ""
    # Conexao DIRETA/session pooler (porta 5432) usada apenas pelas migracoes do Alembic:
    # DDL no transaction pooler (6543) nao e confiavel. Se vazia, cai na `supabase_db_url`.
    supabase_migration_db_url: str = ""
    supabase_url: str = ""
    supabase_anon_key: str = ""
    supabase_service_role_key: str = ""

    # App
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    app_env: str = "development"
    auth_enabled: bool = False
    seed_demo_data: bool = False
    # Chave de operador das rotas de infraestrutura (`X-Admin-Key`). Obrigatoria em producao.
    admin_api_key: str = ""

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def is_production(self) -> bool:
        return self.app_env.strip().lower() in {"production", "prod"}

    @property
    def database_url(self) -> str:
        """URL da app (pooler 6543) com o driver psycopg3 garantido."""
        return _normalize_db_url(self.supabase_db_url)

    @property
    def migration_database_url(self) -> str:
        """URL das MIGRACOES (Alembic): conexao direta (5432), que aceita DDL.

        Cai na URL da app quando a especifica nao esta configurada — o que serve para
        bancos locais/SQLite.
        """
        return _normalize_db_url(self.supabase_migration_db_url or self.supabase_db_url)


settings = Settings()


def validate_runtime_settings() -> None:
    """Recusa subir com configuracao insegura quando `APP_ENV=production`.

    Em producao o backend guarda dado financeiro real, entao duas coisas nao podem
    faltar: autenticacao ligada (sem ela qualquer um le e escreve tudo, e o header
    `X-User-Id` permite se passar por qualquer usuario) e a chave de operador que
    protege as rotas de infraestrutura (`/api/admin/seed`).

    Levanta `RuntimeError` — chamado no startup (`main.py`), de proposito: e melhor a
    API nao subir do que subir aberta.
    """
    if not settings.is_production:
        return

    problems: list[str] = []
    if not settings.auth_enabled:
        problems.append(
            "AUTH_ENABLED precisa ser 'true' em producao (sem isso as rotas ficam abertas "
            "e o header X-User-Id permite impersonar qualquer usuario)."
        )
    if not settings.admin_api_key.strip():
        problems.append("ADMIN_API_KEY precisa estar definida em producao.")

    if problems:
        raise RuntimeError("Configuracao insegura para producao: " + " ".join(problems))

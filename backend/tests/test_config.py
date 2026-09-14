"""Testes da normalizacao da URL do banco (`config._normalize_db_url`).

Cobrem as duas armadilhas reais ao colar a string do painel do Supabase:

1. O painel entrega a conexao do pooler com `?pgbouncer=true`, que e opcao do
   libpq/psycopg2 — o psycopg3 rejeita ("invalid connection option") e o backend
   derrubava a conexao da app (a das migracoes, sem esse parametro, funcionava).
2. O esquema vem como `postgresql://` (ou `postgres://`, nos projetos antigos) e o
   backend precisa do driver explicito `postgresql+psycopg://`.
"""
from __future__ import annotations

from backend.app.config import _normalize_db_url, _strip_libpq_only_params

BASE = "postgresql://postgres.ref:S3nh4%40f0rte@aws-0-sa-east-1.pooler.supabase.com"


def test_adiciona_o_driver_psycopg3() -> None:
    assert _normalize_db_url(f"{BASE}:6543/postgres").startswith(
        "postgresql+psycopg://postgres.ref"
    )


def test_aceita_o_esquema_antigo_postgres() -> None:
    url = _normalize_db_url("postgres://postgres.ref:senha@host:5432/postgres")
    assert url.startswith("postgresql+psycopg://")


def test_remove_o_parametro_pgbouncer_do_painel() -> None:
    url = _normalize_db_url(f"{BASE}:6543/postgres?pgbouncer=true")

    assert "pgbouncer" not in url
    assert url.endswith(":6543/postgres")


def test_preserva_parametros_uteis_ao_psycopg3() -> None:
    url = _normalize_db_url(f"{BASE}:6543/postgres?sslmode=require")

    assert url.endswith("?sslmode=require")


def test_mantem_a_senha_codificada_intacta() -> None:
    url = _normalize_db_url(f"{BASE}:6543/postgres?pgbouncer=true")

    assert "S3nh4%40f0rte" in url


def test_url_sem_query_nao_e_alterada() -> None:
    url = f"{BASE}:5432/postgres"

    assert _strip_libpq_only_params(url) == url


def test_remove_pgbouncer_entre_outros_parametros() -> None:
    url = _normalize_db_url(f"{BASE}:6543/postgres?pgbouncer=true&sslmode=require")

    assert "pgbouncer" not in url
    assert "sslmode=require" in url

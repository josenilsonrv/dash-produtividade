# 🧪 [INÍCIO: TESTE - RLS_INTEGRATION]
"""Teste de integracao do RLS contra o Postgres real.

Fica FORA da suite padrao (que roda em SQLite, onde RLS nem existe). Para rodar:

    $env:RUN_DB_TESTS='1'; npm run test:backend

A URL e lida direto do arquivo `backend/.env` de proposito: o `conftest.py` zera as
variaveis de banco para a suite rodar em SQLite, e aqui o alvo e justamente o banco real.

O que este arquivo protege: se alguem adicionar uma tabela e esquecer de ligar o RLS (ou
de escrever a policy), os testes abaixo falham — em vez de a nova tabela nascer exposta
para a chave publica do projeto.
"""
from __future__ import annotations

import os
from pathlib import Path

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.pool import NullPool

from backend.app.config import _normalize_db_url

ARQUIVO_ENV = Path(__file__).resolve().parent.parent / ".env"

# Tabelas auxiliares: RLS ligado, sem policy (ninguem acessa pela API publica).
SEM_POLICY_ESPERADO = {"alembic_version"}


# 🧪 [INÍCIO: TESTE - URL DO ENV]
def _url_do_env() -> str:
    if not ARQUIVO_ENV.exists():
        return ""
    for linha in ARQUIVO_ENV.read_text(encoding="utf-8-sig").splitlines():
        limpa = linha.strip()
        if limpa.startswith(("SUPABASE_MIGRATION_DB_URL=", "SUPABASE_DB_URL=")):
            valor = limpa.partition("=")[2].strip()
            if valor:
                return _normalize_db_url(valor)
    return ""


SQL_RLS = text(
    "select count(*) filter (where c.relrowsecurity) as ligados, count(*) as total "
    "from pg_class c join pg_namespace n on n.oid = c.relnamespace "
    "where n.nspname = 'public' and c.relkind = 'r'"
)

SQL_SEM_POLICY = text(
    "select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace "
    "where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity "
    "and not exists (select 1 from pg_policies p "
    "                where p.schemaname = 'public' and p.tablename = c.relname) "
    "order by c.relname"
)

URL = _url_do_env()

pytestmark = pytest.mark.skipif(
    os.environ.get("RUN_DB_TESTS") != "1" or not URL,
    reason="precisa de RUN_DB_TESTS=1 e de um backend/.env com a URL do banco",
)
# 🧪 [FIM: TESTE - URL DO ENV]


# 🧪 [INÍCIO: TESTE - CONEXAO]
def _conexao():
    return create_engine(URL, poolclass=NullPool).connect()
# 🧪 [FIM: TESTE - CONEXAO]


# 🧪 [INÍCIO: TESTE - TEST TODAS AS TABELAS TEM RLS LIGADO]
def test_todas_as_tabelas_tem_rls_ligado() -> None:
    with _conexao() as conexao:
        ligados, total = conexao.execute(SQL_RLS).one()

    assert total > 0, "nenhuma tabela encontrada: as migracoes foram aplicadas?"
    assert ligados == total, f"{total - ligados} tabela(s) com RLS desligado"
# 🧪 [FIM: TESTE - TEST TODAS AS TABELAS TEM RLS LIGADO]


# 🧪 [INÍCIO: TESTE - TEST SOMENTE TABELAS AUXILIARES FICAM SEM PO]
def test_somente_tabelas_auxiliares_ficam_sem_policy() -> None:
    with _conexao() as conexao:
        sem_policy = set(conexao.execute(SQL_SEM_POLICY).scalars().all())

    assert sem_policy == SEM_POLICY_ESPERADO, f"tabelas sem policy: {sem_policy}"
# 🧪 [FIM: TESTE - TEST SOMENTE TABELAS AUXILIARES FICAM SEM PO]


# 🧪 [INÍCIO: TESTE - TEST POLICIES VALEM PARA AUTHENTICATED E NUN]
def test_policies_valem_para_authenticated_e_nunca_para_anon() -> None:
    with _conexao() as conexao:
        papeis = conexao.execute(
            text("select distinct roles::text from pg_policies where schemaname = 'public'")
        ).scalars().all()

    assert papeis == ["{authenticated}"], f"papeis com policy: {papeis}"
# 🧪 [FIM: TESTE - TEST POLICIES VALEM PARA AUTHENTICATED E NUN]


# 🧪 [INÍCIO: TESTE - TEST MIGRACOES FORAM APLICADAS]
def test_migracoes_foram_aplicadas() -> None:
    with _conexao() as conexao:
        revisoes = conexao.execute(text("select count(*) from public.alembic_version")).scalar()

    assert revisoes == 1, "o banco nao tem revisao do Alembic aplicada"
# 🧪 [FIM: TESTE - TEST MIGRACOES FORAM APLICADAS]


# 🧪 [INÍCIO: TESTE - TEST SEM JWT O BANCO NAO ENTREGA LINHAS E O ]
def test_sem_jwt_o_banco_nao_entrega_linhas_e_o_dono_entrega() -> None:
    """Prova funcional: `authenticated`/`anon` veem 0; o dono (backend) ve as linhas.

    Cria e desfaz tudo em uma transacao, entao o banco fica como estava.

    O alvo e o banco REAL, que ja pode ter dados do dono — por isso a contagem do dono e
    RELATIVA (enxerga as linhas que acabamos de inserir); a de `authenticated`/`anon` e
    absoluta (zero), que e o que este teste existe para provar.
    """
    with _conexao() as conexao:
        conexao.execute(
            text(
                "insert into public.workspaces (id, name, type, \"userId\") "
                "values ('teste-rls-w1', 'Teste', 'personal', 'teste-user-a')"
            )
        )
        conexao.execute(
            text(
                "insert into public.accounts "
                "(id, \"workspaceId\", name, type, institution, balance, color, icon, currency, "
                "\"balanceSource\") "
                "values ('teste-rls-a1', 'teste-rls-w1', 'Conta', 'checking', 'Banco', 10, "
                "'#000', 'wallet', 'BRL', 'app')"
            )
        )

        def contar(papel: str | None) -> tuple[int, int]:
            if papel:
                conexao.execute(text(f"set role {papel}"))
            try:
                return (
                    conexao.execute(text("select count(*) from public.workspaces")).scalar(),
                    conexao.execute(text("select count(*) from public.accounts")).scalar(),
                )
            finally:
                if papel:
                    conexao.execute(text("reset role"))

        try:
            # RELATIVO de proposito: o alvo e o banco real, que ja pode ter linhas do dono.
            dono = contar(None)
            assert dono[0] >= 1 and dono[1] >= 1, "o dono deveria enxergar as linhas inseridas"
            assert contar("authenticated") == (0, 0), "authenticated viu linha sem JWT"
            assert contar("anon") == (0, 0), "anon viu linha com a chave publica"
        finally:
            conexao.rollback()
# 🧪 [FIM: TESTE - TEST SEM JWT O BANCO NAO ENTREGA LINHAS E O ]
# 🧪 [FIM: TESTE - RLS_INTEGRATION]

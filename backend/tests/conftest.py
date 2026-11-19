# 🧪 [INÍCIO: TESTE - CONFTEST]
"""Fixtures dos testes: SQLite em memoria no lugar do Supabase.

O `SUPABASE_DB_URL` fica vazio para que o app nao tente abrir conexao real, e a
autenticacao e desligada (`AUTH_ENABLED=false`) para exercitar as rotas direto.

Todas as variaveis que mudam comportamento sao fixadas aqui: os testes nao podem
depender do `backend/.env` de quem roda (que tem segredos como `ADMIN_API_KEY`).
Variaveis de ambiente tem prioridade sobre o arquivo `.env` no pydantic-settings.

Vale tambem para o BUILD DO DEPLOY: o container do Render roda com as variaveis do
servico, entao o que esta ligado em producao chega aqui tambem. Foi por isso que a
versao anterior desta lista deixou passar um `assert 403 == 404`: com o Mercado Pago
ligado na implantacao, `test_sync_desligado_responde_404` recebia 403 (o gate do dono)
em vez de 404 (funcao desligada) e o deploy do backend nao publicava.
"""
from __future__ import annotations

import os

os.environ["APP_ENV"] = "development"
os.environ["AUTH_ENABLED"] = "false"
os.environ["SEED_DEMO_DATA"] = "false"
# Fila de importacao (F1): o worker NAO roda na suite (competiria com o `TestClient`). O unico
# teste que exercita a fila drena a fila explicitamente e chama `import_worker.processar_item`.
os.environ["IMPORT_WORKER_ENABLED"] = "false"
# Rate limit (F6): a suite dispara centenas de requisicoes seguidas e estouraria os tetos.
# Desligado aqui; os testes do limitador LIGAM de proposito (`monkeypatch.setattr(settings, ...)`).
os.environ["RATE_LIMIT_ENABLED"] = "false"
os.environ["ADMIN_API_KEY"] = ""
os.environ["SUPABASE_DB_URL"] = ""
os.environ["SUPABASE_MIGRATION_DB_URL"] = ""
os.environ["SUPABASE_URL"] = ""
# Mercado Pago: recurso PESSOAL do dono, LIGADO na implantacao real. Sem fixar isto, os testes
# que descrevem a funcao desligada passam na maquina de quem tem `MERCADOPAGO_ENABLED=false` no
# `backend/.env` e quebram no build do deploy (que ve as variaveis do servico).
# Os testes que querem a funcao ligada usam `monkeypatch.setattr(settings, ...)` — a lista de
# donos tambem entra por dono proprio nesses casos.
os.environ["MERCADOPAGO_ENABLED"] = "false"
os.environ["MERCADOPAGO_CLIENT_ID"] = ""
os.environ["MERCADOPAGO_CLIENT_SECRET"] = ""
os.environ["MERCADOPAGO_ACCESS_TOKEN"] = ""
os.environ["MERCADOPAGO_WEBHOOK_SECRET"] = ""
os.environ["MERCADOPAGO_OWNER_USER_IDS"] = ""
os.environ["MERCADOPAGO_OWNER_EMAILS"] = ""
# Web Push: DESLIGADO na suite. Sem fixar isto, um par VAPID no `.env` de quem roda (ou nas
# variaveis do servidor) mudaria a resposta de `GET /api/push/key` e quebraria o build do deploy.
# Os testes que exercitam a inscricao/troca da chave LIGAM via `monkeypatch.setattr(settings, ...)`.
os.environ["VAPID_PUBLIC_KEY"] = ""
os.environ["VAPID_PRIVATE_KEY"] = ""

from collections.abc import Callable, Iterator  # noqa: E402

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import create_engine  # noqa: E402
from sqlalchemy.orm import Session, sessionmaker  # noqa: E402
from sqlalchemy.pool import StaticPool  # noqa: E402

from backend.app import models  # noqa: E402,F401  (registra as tabelas na metadata)
from backend.app.db import Base, get_db  # noqa: E402
from backend.app.domain.balances import saldo_das_movimentacoes  # noqa: E402
from backend.app.domain.seed import SEED_CATEGORY_KEYWORDS  # noqa: E402
from backend.app.domain.system_categories import garantir_categoria_saldo_inicial  # noqa: E402
from backend.app.main import app as fastapi_app  # noqa: E402

engine = create_engine(
    "sqlite+pysqlite:///:memory:",
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)
TestingSession = sessionmaker(bind=engine, autocommit=False, autoflush=False)


# 🧪 [INÍCIO: TESTE - CONFTEST - SEMEAR SALDO]
def semear_saldo(account_id: str, valor: float) -> None:
    """Semeia o saldo de uma conta DENTRO do servidor.

    O CRUD generico passou a DESCARTAR `balance` vindo do cliente (§F1: o saldo tem um unico dono,
    `domain/balances.py`). Nos testes, quem "da" o saldo inicial continua sendo o servidor: aqui a
    linha e gravada direto na sessao — o mesmo papel que `domain/divergence.py` faz ao receber a
    foto do banco. Assim os testes conferem os MESMOS numeros de antes, sem usar o caminho de
    escrita do cliente (que deixou de existir).

    Importavel pelos arquivos de teste (`from backend.tests.conftest import semear_saldo`): o
    pacote `backend.tests` garante que todos vejam a MESMA fabrica de sessao — e, portanto, o
    mesmo banco em memoria do teste.
    """
    session = TestingSession()
    try:
        conta = session.get(models.Account, account_id)
        assert conta is not None, f"conta {account_id} nao foi criada"
        conta.balance = float(valor)
        session.commit()
    finally:
        session.close()
# 🧪 [FIM: TESTE - CONFTEST - SEMEAR SALDO]


# 🧪 [INÍCIO: TESTE - CONFTEST - SEMEAR PONTO DE PARTIDA]
def semear_ponto_de_partida(account_id: str, valor: float) -> None:
    """Registra o PONTO DE PARTIDA de uma conta como LANCAMENTO de "Saldo inicial" (§F1/§Saldo).

    O dinheiro que JA existia na conta nao e campo digitado: e uma receita datada (categoria de
    sistema `saldo-inicial`), que entra no saldo pelo MESMO caminho de qualquer lancamento —
    exatamente o que `AppContext.registrarSaldoInicial` faz no app. Os testes que precisam do
    dinheiro ANTERIOR usam este helper no lugar de gravar `balance` a mao: assim a conta fecha
    (`balance == saldo_das_movimentacoes`), que e o invariante de uma conta `app` — e o numero que
    o re-base do Desfazer da importacao usa.

    Importavel pelos arquivos de teste (`from backend.tests.conftest import semear_ponto_de_partida`).
    """
    session = TestingSession()
    try:
        conta = session.get(models.Account, account_id)
        assert conta is not None, f"conta {account_id} nao foi criada"
        categoria = garantir_categoria_saldo_inicial(session, user_id=None)
        session.add(
            models.Transaction(
                id=f"tx_saldo_{account_id}",
                workspaceId=conta.workspaceId,
                type="income",
                description="Saldo inicial",
                amount=float(valor),
                date="2025-01-01",
                accountId=account_id,
                categoryId=str(categoria.id),
                categorySource="system",
                status="paid",
                source="manual",
                tags=[],
                isFixed=False,
            )
        )
        session.flush()
        # O saldo guardado passa a ser o canonico (a SOMA dos lancamentos): a conta nasce fechada.
        conta.balance = saldo_das_movimentacoes(session, account_id)
        session.commit()
    finally:
        session.close()
# 🧪 [FIM: TESTE - CONFTEST - SEMEAR PONTO DE PARTIDA]


@pytest.fixture
# 🧪 [INÍCIO: TESTE - DB SESSION]
def db_session() -> Iterator[Session]:
    """Banco limpo por teste."""
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    session = TestingSession()
    # Dicionario de palavras-chave (§P12): dado GLOBAL de referencia, como no banco real, que a
    # migracao semeia no backfill. Sem ele a categorizacao automatica nao teria palavra nenhuma.
    session.add_all(models.CategoryKeyword(**linha) for linha in SEED_CATEGORY_KEYWORDS)
    session.commit()
    try:
        yield session
    finally:
        session.close()


@pytest.fixture
# 🧪 [FIM: TESTE - DB SESSION]
# 🧪 [INÍCIO: TESTE - CLIENT]
def client(db_session: Session) -> Iterator[TestClient]:
    """TestClient com a dependencia de banco apontando para o SQLite de teste."""

    def override_get_db() -> Iterator[Session]:
        yield db_session

    fastapi_app.dependency_overrides[get_db] = override_get_db
    with TestClient(fastapi_app) as test_client:
        yield test_client
    fastapi_app.dependency_overrides.clear()


@pytest.fixture
# 🧪 [FIM: TESTE - CLIENT]
# 🧪 [INÍCIO: TESTE - SESSION FACTORY]
def session_factory() -> Callable[[], Session]:
    """Fabrica de sessoes do MESMO banco de teste.

    Existe para o codigo que abre a PROPRIA sessao — o worker da fila e a auditoria (que roda no
    middleware): o teste aponta o `SessionLocal` do modulo para esta fabrica e o que foi gravado
    fica visivel para o `db_session` do proprio teste.
    """
    return TestingSession
# 🧪 [FIM: TESTE - SESSION FACTORY]
# 🧪 [FIM: TESTE - CONFTEST]

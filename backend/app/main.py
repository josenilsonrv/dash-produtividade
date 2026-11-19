# 🚀 [INÍCIO: BACKEND - MAIN]
"""Aplicacao FastAPI do FinControl (backend Python + Supabase).

Executar em desenvolvimento:
    uvicorn backend.app.main:app --reload --port 8000

A ordem de registro importa: os routers de DOMINIO vem antes do CRUD generico, para
que regras como o ajuste de saldo tenham prioridade sobre a escrita generica.
"""
from __future__ import annotations

import asyncio
import logging
import time
import uuid
from contextlib import asynccontextmanager, suppress
from typing import AsyncIterator

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import JSONResponse

from .config import settings, validate_runtime_settings
from .db import SessionLocal, init_db, revisoes_do_banco
from .logs import (
    REQUEST_ID,
    ROTA,
    instalar_filtro_de_segredos,
    instalar_logs_estruturados,
    pseudonimizar,
)
from .domain.seed import seed_database
from .routers import (
    accounts,
    admin,
    analytics,
    audit as audit_router,
    categories,
    category_rules,
    conciliation,
    generic,
    goals,
    imports,
    inventory,
    lastro,
    maintenance,
    mercadopago,
    openfinance,
    patrimony,
    payroll,
    push,
    realtime,
    recurrences,
    statements,
    transactions,
    workspaces,
)
from .services import audit, import_worker, observability, rate_limit
from .services.realtime import (
    METODOS_DE_ESCRITA,
    evento_do_caminho,
    gerenciador,
    recursos_do_caminho,
)


logger = logging.getLogger(__name__)

# Antes de qualquer log de boot: credencial em log vira texto copiado para outros lugares.
# Aplica em TODO o processo, inclusive nos handlers que o uvicorn ja configurou (ver logs.py).
instalar_filtro_de_segredos()
# F5: logs em UMA linha JSON (stderr), so dos loggers da aplicacao. Sempre ligado, sem
# dependencia nova — e a base de observabilidade mesmo quando o Sentry esta desligado.
instalar_logs_estruturados()


# 🚀 [INÍCIO: BACKEND - MAIN - AVISAR SCHEMA ATRASADO]
def _avisar_schema_atrasado() -> None:
    """Registra no LOG quando o banco esta atras da cabeca das migracoes.

    Motivo concreto (incidente real): o banco ficou 9 revisoes atras, as colunas novas nao
    existiam e as consultas respondiam 500 — mas o `/api/health` devolvia `{"status": "ok"}`
    (ele testa conectividade) e o usuario via "Sem conexao com o servidor" na tela. O log do
    boot e onde essa causa precisa aparecer para quem opera.

    Nao derruba o servico de proposito: subir "quebrado" com o motivo no log e no health e
    melhor do que tirar o app do ar sem ninguem saber por que.
    """
    atual, cabeca = revisoes_do_banco()
    if atual is None or cabeca is None or atual == cabeca:
        return

    logger.error(
        "SCHEMA ATRASADO: banco na revisao %s e codigo na %s. Rode `alembic upgrade head` "
        "(ver docs/migracoes.md): consultas a colunas novas respondem 500 ate isso ser feito.",
        atual,
        cabeca,
    )


@asynccontextmanager
# 🚀 [FIM: BACKEND - MAIN - AVISAR SCHEMA ATRASADO]
# 🚀 [INÍCIO: BACKEND - MAIN - LIFESPAN]
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Valida a configuracao, confere o schema e semeia o banco vazio.

    `validate_runtime_settings` roda primeiro e de proposito: em producao com
    `AUTH_ENABLED=false` ou sem `ADMIN_API_KEY`, a API **nao sobe** — e melhor nao subir
    do que subir aberta.
    """
    validate_runtime_settings()
    init_db()
    _avisar_schema_atrasado()
    # F5: Sentry CONDICIONAL. Sem `SENTRY_DSN` (ou sem o pacote) nao liga e nao derruba o boot.
    observability.iniciar_sentry()
    # Retencao da auditoria (11b): a trilha nao cresce para sempre. Roda no boot e NUNCA impede
    # o servico de subir (`services/audit.py::podar_auditoria`).
    audit.podar_auditoria()
    # O canal de tempo real precisa do loop do servidor para publicar a partir de rotas
    # SINCRONAS (webhook e syncs rodam na threadpool do FastAPI).
    gerenciador.definir_loop(asyncio.get_running_loop())
    # Web Push (lembretes das metas): OPCIONAL. Sem as chaves VAPID (ou sem `pywebpush`) a funcao
    # fica desligada e a tela mostra "indisponivel" — o boot segue normalmente.
    if not settings.push_configured:
        logger.info(
            "Web Push DESLIGADO: defina VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY no ambiente "
            "(ver docs/operacao.md). Os lembretes continuam na central, sem push."
        )
    # Fila de importacao (F1): o worker processa UM job por ciclo, em thread propria
    # (`asyncio.to_thread`), para o trabalho pesado (dedup + pareamento) nao bloquear o loop.
    # `IMPORT_WORKER_ENABLED=false` desliga o consumidor (e o que a suite de testes faz).
    tarefa_do_worker: asyncio.Task[None] | None = None
    # `fila_de_importacao_ativa` = feature ligada (`IMPORT_WORKER_ENABLED`) **e** Storage
    # configurado. Sem Storage o worker so falharia no primeiro download; o boot ja registrou o
    # aviso ("Fila de importacao DESLIGADA...") e o `/api/imports/upload` responde 503.
    if settings.fila_de_importacao_ativa:
        tarefa_do_worker = asyncio.create_task(import_worker.executar_worker())
    if SessionLocal is not None and settings.seed_demo_data:
        session = SessionLocal()
        try:
            seed_database(session, demo=True)
        finally:
            session.close()
    yield
    if tarefa_do_worker is not None:
        tarefa_do_worker.cancel()
        with suppress(asyncio.CancelledError):
            await tarefa_do_worker


app = FastAPI(
    title="FinControl API",
    version="1.0.0",
    description="Backend do FinControl: FastAPI + Supabase (Postgres via psycopg3).",
    lifespan=lifespan,
    # A documentacao automatica descreve TODA a superficie da API (inclusive o formato dos
    # payloads). Em producao ela fica desligada: nao ha motivo para publicar esse mapa.
    docs_url=None if settings.is_production else "/docs",
    redoc_url=None if settings.is_production else "/redoc",
    openapi_url=None if settings.is_production else "/openapi.json",
)

@app.middleware("http")
# 🚀 [FIM: BACKEND - MAIN - LIFESPAN]
# 🚀 [INÍCIO: BACKEND - MAIN - LIMITAR REQUISICOES]
async def limitar_requisicoes(request: Request, call_next):
    """Rate limit por usuario/IP (F6) — `/api/imports*` 10/min, escritas 120/min, leituras 600/min.

    Fica registrado ANTES do `CORSMiddleware` de proposito: assim a resposta `429` sai com os
    cabecalhos de CORS (o navegador mostra o erro real em vez de "Failed to fetch"). O health e o
    WebSocket sao isentos e a decisao do que conta vive em `services/rate_limit.py`.
    """
    retry_after = rate_limit.verificar(request)
    if retry_after is not None:
        return JSONResponse(
            status_code=429,
            content={"detail": "Muitas requisicoes. Tente de novo em instantes."},
            headers={"Retry-After": str(int(retry_after))},
        )
    return await call_next(request)


if settings.allowed_hosts_list:
    # Defesa contra Host header injection: so responde pelos dominios configurados.
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=settings.allowed_hosts_list)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
# 🚀 [FIM: BACKEND - MAIN - LIMITAR REQUISICOES]
# 🚀 [INÍCIO: BACKEND - MAIN - CABECALHOS DE SEGURANCA]
async def cabecalhos_de_seguranca(request: Request, call_next):
    """Cabecalhos que o navegador usa como segunda linha de defesa.

    Uma SPA que guarda dado financeiro nao deveria ser embutida em iframe (clickjacking) nem
    ter o conteudo "farejado" como outro tipo (nosniff). Com HTTPS, o HSTS evita o downgrade.
    """
    resposta = await call_next(request)
    resposta.headers["X-Content-Type-Options"] = "nosniff"
    resposta.headers["X-Frame-Options"] = "DENY"
    resposta.headers["Referrer-Policy"] = "no-referrer"
    resposta.headers["Permissions-Policy"] = "geolocation=(), microphone=(), camera=()"
    if settings.is_production:
        resposta.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    return resposta


# Metodos que mudam dados (os que valem um aviso de tempo real e um registro de auditoria).
# O vocabulario vive em `services/realtime.py` — um lugar so, compartilhado com a auditoria.


@app.middleware("http")
# 🚀 [FIM: BACKEND - MAIN - CABECALHOS DE SEGURANCA]
# 🚀 [INÍCIO: BACKEND - MAIN - AVISAR TEMPO REAL]
async def avisar_tempo_real(request: Request, call_next):
    """Avisa as telas abertas quando uma escrita muda dados (tempo real).

    Um **unico ponto** cobre o sistema inteiro: qualquer escrita bem-sucedida em `/api` avisa os
    recursos afetados (mapa em `services/realtime.RECURSOS_POR_PREFIXO`; recursos do CRUD
    generico se identificam pelo proprio caminho). Assim nenhum endpoint novo fica esquecido —
    e nao ha uma chamada de `publicar` para lembrar em cada router.

    O canal NAO carrega dado financeiro: o frontend recebe "isto mudou" e recarrega pela API,
    que continua sendo o unico lugar que autoriza (dono/workspace).

    Este MESMO ponto coleta a AUDITORIA (F3): quem escreveu, em qual recurso, com que acao, qual
    registro e com que resultado (`services/audit.py`). Duas responsabilidades no mesmo middleware
    de proposito — um segundo middleware faria a mesma leitura de caminho duas vezes e poderia
    divergir.
    """
    resposta = await call_next(request)

    if request.method in METODOS_DE_ESCRITA:
        corpo: bytes | None = None
        if resposta.status_code < 300:
            recursos = recursos_do_caminho(request.url.path)
            if recursos:
                gerenciador.publicar(
                    getattr(request.state, "user_id", None),
                    recursos,
                    source=f"{request.method} {request.url.path}",
                    # F4: o aviso passa a NOMEAR o evento de dominio (campos aditivos).
                    evento=evento_do_caminho(request.method, request.url.path),
                    acao=audit.acao_do_metodo(request.method),
                )
            # A auditoria precisa do corpo da RESPOSTA para achar o id do registro CRIADO (um POST
            # de colecao nao tem id no caminho). Bufferiza apenas escrita bem-sucedida.
            resposta, corpo = await audit.capturar_corpo(resposta)
        # AUDITORIA (F3): o MESMO ponto cobre o sistema inteiro. Ela decide O QUE entra (leitura
        # nunca; falha de usuario anonimo nunca) e NUNCA derruba a requisicao (`services/audit.py`).
        audit.registrar_escrita(request, resposta, corpo)

    return resposta


@app.middleware("http")
# 🚀 [FIM: BACKEND - MAIN - AVISAR TEMPO REAL]
# 🚀 [INÍCIO: BACKEND - MAIN - REGISTRAR REQUISICAO]
async def registrar_requisicao(request: Request, call_next):
    """Log estruturado de ACESSO (F5): `request_id`, rota, status e `duration_ms`.

    Registrado por ULTIMO de proposito: e o middleware mais externo, entao a duracao inclui o
    rate limit e os cabecalhos. O `request_id` volta no `X-Request-Id` — com ele, um erro
    relatado pelo usuario pode ser cruzado com a linha exata do log e com o evento do Sentry.
    """
    request_id = uuid.uuid4().hex[:12]
    token_id = REQUEST_ID.set(request_id)
    token_rota = ROTA.set(request.url.path)
    inicio = time.perf_counter()
    try:
        resposta = await call_next(request)
    finally:
        REQUEST_ID.reset(token_id)
        ROTA.reset(token_rota)

    duracao_ms = round((time.perf_counter() - inicio) * 1000, 1)
    logger.info(
        "%s %s -> %s",
        request.method,
        request.url.path,
        resposta.status_code,
        extra={
            "metodo": request.method,
            "rota": request.url.path,
            "status": resposta.status_code,
            "duration_ms": duracao_ms,
            "request_id": request_id,
            # Pseudonimo: o id cru do usuario nunca entra no log. Disponivel aqui porque a
            # dependencia de autenticacao ja rodou dentro do `call_next`.
            "usuario": pseudonimizar(getattr(request.state, "user_id", None)),
        },
    )
    resposta.headers.setdefault("X-Request-Id", request_id)
    return resposta


@app.exception_handler(Exception)
# 🚀 [FIM: BACKEND - MAIN - REGISTRAR REQUISICAO]
# 🚀 [INÍCIO: BACKEND - MAIN - ERRO INESPERADO]
async def erro_inesperado(request: Request, exc: Exception) -> JSONResponse:
    """Devolve um JSON para qualquer erro nao tratado, COM os cabecalhos de CORS.

    O handler de erro do Starlette roda **fora** do `CORSMiddleware`. Sem isto, um `500`
    saia sem `Access-Control-Allow-Origin` e o navegador mostrava apenas
    "Failed to fetch" — escondendo a causa real do usuario e do suporte. Aqui repetimos os
    cabecalhos para a origem permitida e registramos o traceback no log do servidor.
    """
    logger.exception("Erro nao tratado em %s %s", request.method, request.url.path)
    # F5: envia ANTES de responder. O `before_send` do Sentry passa por `logs.sem_segredo`, entao
    # nem conninfo nem JWT saem do processo; sem Sentry ligado isto e um no-op.
    observability.capturar_excecao(exc)
    resposta = JSONResponse(status_code=500, content={"detail": "Erro interno no servidor."})
    origem = request.headers.get("origin")
    if origem and origem in settings.cors_origin_list:
        resposta.headers["Access-Control-Allow-Origin"] = origem
        resposta.headers["Access-Control-Allow-Credentials"] = "true"
        resposta.headers["Vary"] = "Origin"
    return resposta


# 1) Dominio (transacoes, faturas, recorrencias, importacoes, estoque, metas, workspaces,
#    Open Finance, Mercado Pago)
for _module in (
    transactions,
    statements,
    recurrences,
    imports,
    inventory,
    goals,
    patrimony,
    workspaces,
    accounts,
    categories,
    category_rules,
    conciliation,
    openfinance,
    mercadopago,
    payroll,
    maintenance,
    # §61: ajuste de lastro (acao explicita do app depois do sync)
    lastro,
    # F7: analytics aditivo (leitura) — so consulta o contrato de `finance_rules`.
    analytics,
    # Lembretes das metas: inscricao de dispositivos (Web Push) e aviso de teste. A avaliacao das
    # metas vive em `goals` (`/api/goals/reminders`).
    push,
):
    app.include_router(_module.router)

# 1b) Auditoria (F3) — apenas LEITURA da trilha: quem escreve nela e o middleware, nao o cliente.
app.include_router(audit_router.router)

# 2) Administracao (health, seed, import-all, dashboard)
app.include_router(admin.router)

# 3) CRUD generico para todos os recursos (leitura + escrita onde nao ha regra propria)
app.include_router(generic.router)

# 4) Tempo real (WebSocket) — fora do CRUD e dos routers de dominio de proposito: e um canal
#    de avisos, nao um recurso REST.
app.include_router(realtime.router)


@app.get("/", tags=["infra"])
# 🚀 [FIM: BACKEND - MAIN - ERRO INESPERADO]
# 🚀 [INÍCIO: BACKEND - MAIN - ROOT]
def root() -> dict[str, str]:
    return {
        "name": "FinControl API",
        "docs": "/docs",
        "health": "/api/health",
    }
# 🚀 [FIM: BACKEND - MAIN - ROOT]
# 🚀 [FIM: BACKEND - MAIN]

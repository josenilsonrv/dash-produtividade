# 🔄 [INÍCIO: SERVIÇO - IMPORT WORKER]
"""Worker da fila de importacao (F1) — consome `importQueue` no MESMO processo da API (decisao 9A).

Por que no mesmo processo: o plano gratuito do Render roda uma instancia; um worker separado
custaria infra. O loop processa UM job por ciclo e dorme — o objetivo nao e escoar fila, e tirar
o trabalho PESADO (deduplicacao sobre o historico + pareamento) de dentro da requisicao
(`docs/plano-escala-importacao.md` §3).

O processamento usa o FLUXO UNICO (`ingest.ingerir_lote`): nenhuma regra nova de lancamento,
saldo ou categorizacao nasce aqui (§4.1). Baixar o payload e o unico trabalho "de infra".

Idempotencia: rodar o mesmo job duas vezes NAO duplica lancamento — o `externalId`/hash da
deduplicacao ja garante isso. Falha reagenda com backoff (`availableAt` no futuro) ate
`TENTATIVAS_MAXIMAS`, quando o recibo passa a `failed` com a mensagem do erro.
"""
from __future__ import annotations

import asyncio
import logging
import socket
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Callable

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import SessionLocal
from ..domain.ingest import ingerir_lote
from ..models import ImportJob, ImportQueue
from . import storage

logger = logging.getLogger(__name__)

STATUS_PENDENTE = "pending"
STATUS_PROCESSANDO = "processing"
STATUS_CONCLUIDO = "completed"
STATUS_PARCIAL = "partial"
STATUS_FALHOU = "failed"

# Quantas tentativas antes de considerar o job definitivamente falho.
TENTATIVAS_MAXIMAS = 3
# Base do backoff entre tentativas (s); multiplicado pelo numero de tentativas.
ESPERA_ENTRE_TENTATIVAS_S = 30
# Depois deste tempo (s), um job que ficou em `processing` e considerado ORFAO: o processo morreu
# com o lock. Ele volta a ser elegivel (retomada).
TIMEOUT_DO_LOCK_S = 600

# Identifica QUEM pegou o job (diagnostico de lock orfao quando houver mais de uma instancia).
_ID_DO_PROCESSO = f"{socket.gethostname()}:{uuid.uuid4().hex[:8]}"


# 🔄 [INÍCIO: SERVIÇO - IMPORT WORKER - AGORA]
def _agora() -> datetime:
    return datetime.now(timezone.utc)
# 🔄 [FIM: SERVIÇO - IMPORT WORKER - AGORA]


# 🔄 [INÍCIO: SERVIÇO - IMPORT WORKER - ISO]
def _iso(momento: datetime | None = None) -> str:
    return (momento or _agora()).isoformat()
# 🔄 [FIM: SERVIÇO - IMPORT WORKER - ISO]


# 🔄 [INÍCIO: SERVIÇO - IMPORT WORKER - MENSAGEM DO ERRO]
def _mensagem_do_erro(erro: BaseException) -> str:
    """Mensagem curta para a tela. O `logs` ja censura credencial no log; aqui vai para o banco."""
    return (str(erro).strip() or erro.__class__.__name__)[:1000]
# 🔄 [FIM: SERVIÇO - IMPORT WORKER - MENSAGEM DO ERRO]


# 🔄 [INÍCIO: SERVIÇO - IMPORT WORKER - COM LOCK]
def _com_lock(consulta: Any, db: Session) -> ImportQueue | None:
    """`FOR UPDATE SKIP LOCKED` no Postgres; `LIMIT 1` puro no SQLite (testes).

    Sem o `SKIP LOCKED` duas instancias pegariam o mesmo job. O SQLite nao tem a clausula, entao
    ali a fila e drenada explicitamente (um unico teste de integracao, ver `test_import_queue`).
    """
    bind = db.get_bind()
    if bind is not None and bind.dialect.name == "postgresql":
        consulta = consulta.with_for_update(skip_locked=True)
    return db.execute(consulta).scalars().first()
# 🔄 [FIM: SERVIÇO - IMPORT WORKER - COM LOCK]


# 🔄 [INÍCIO: SERVIÇO - IMPORT WORKER - REIVINDICAR]
def _reivindicar(db: Session) -> ImportQueue | None:
    """Pega UM job elegivel e o marca como `processing` (com backoff e retomada de orfao)."""
    agora = _iso()
    consulta = (
        select(ImportQueue)
        .where(ImportQueue.status == STATUS_PENDENTE, ImportQueue.availableAt <= agora)
        .order_by(ImportQueue.priority.asc(), ImportQueue.createdAt.asc())
        .limit(1)
    )
    item = _com_lock(consulta, db)

    if item is None:
        # Retomada: job preso em `processing` cujo lock passou do timeout (processo morreu).
        limite = _iso(_agora() - timedelta(seconds=TIMEOUT_DO_LOCK_S))
        consulta = (
            select(ImportQueue)
            .where(
                ImportQueue.status == STATUS_PROCESSANDO,
                ImportQueue.lockedAt.is_not(None),
                ImportQueue.lockedAt < limite,
            )
            .order_by(ImportQueue.createdAt.asc())
            .limit(1)
        )
        item = _com_lock(consulta, db)

    if item is None:
        return None

    item.status = STATUS_PROCESSANDO
    item.lockedBy = _ID_DO_PROCESSO
    item.lockedAt = agora
    db.commit()
    return item
# 🔄 [FIM: SERVIÇO - IMPORT WORKER - REIVINDICAR]


# 🔄 [INÍCIO: SERVIÇO - IMPORT WORKER - REGISTRAR FALHA]
def _registrar_falha(
    db: Session, item: ImportQueue, erro: BaseException, *, nome: str, formato: str
) -> None:
    """Falha: reagenda com backoff ate o limite; esgotado, marca o REBIBO como `failed`."""
    item.attempts = int(item.attempts or 0) + 1
    item.lockedBy = None
    item.lockedAt = None

    if item.attempts < TENTATIVAS_MAXIMAS:
        item.status = STATUS_PENDENTE
        item.availableAt = _iso(
            _agora() + timedelta(seconds=ESPERA_ENTRE_TENTATIVAS_S * item.attempts)
        )
        logger.warning(
            "Fila de importacao: job %s falhou (tentativa %s/%s) e sera retomado: %s",
            item.jobId,
            item.attempts,
            TENTATIVAS_MAXIMAS,
            erro,
        )
    else:
        item.status = STATUS_FALHOU
        job = db.get(ImportJob, item.jobId)
        if job is None:
            # O recibo so nasce no SUCESSO (o FLUXO o cria); na falha e aqui que ele aparece,
            # para a tela ter o que mostrar no Historico.
            job = ImportJob(id=item.jobId, workspaceId=item.workspaceId, file=nome, format=formato)
            db.add(job)
        job.status = STATUS_FALHOU
        job.stage = "done"
        job.error = _mensagem_do_erro(erro)
        job.attempts = int(item.attempts or 0)
        job.finishedAt = _iso()
        logger.error(
            "Fila de importacao: job %s marcado como falho apos %s tentativas: %s",
            item.jobId,
            item.attempts,
            erro,
        )

    db.commit()
# 🔄 [FIM: SERVIÇO - IMPORT WORKER - REGISTRAR FALHA]


# 🔄 [INÍCIO: SERVIÇO - IMPORT WORKER - PROCESSAR ITEM]
def processar_item(db: Session, item: ImportQueue) -> None:
    """Processa UM job da fila usando o FLUXO UNICO e marca o resultado no recibo.

    O recibo (`ImportJob`) e criado pelo proprio FLUXO com o id RESERVADO no upload — assim a
    tela acompanha pelo mesmo `jobId` do inicio ao fim, e o `undo` funciona sem caso especial.
    """
    nome = "importacao"
    formato = "OFX"
    caminho_original: str | None = None

    try:
        lote = storage.baixar_payload(item.payloadPath or "")
        meta = lote.get("meta") or {}
        nome = str(meta.get("file") or nome)
        formato = str(lote.get("format") or formato)
        # O arquivo ORIGINAL viaja dentro do payload (nao ha coluna duplicada na fila).
        caminho_original = lote.get("storagePath")
        resultado = ingerir_lote(db, lote, user_id=item.userId, job_id=item.jobId)
    except Exception as erro:  # noqa: BLE001 - falha vira estado do job, nunca derruba o loop
        db.rollback()
        _registrar_falha(db, item, erro, nome=nome, formato=formato)
        return

    job = resultado.job or db.get(ImportJob, item.jobId)
    if job is None:
        # O lote nao tinha nada a registrar (ex.: tudo duplicado): o recibo nao existe e a tela
        # nao pode ficar esperando para sempre. Materializa um recibo concluido com os zeros.
        job = ImportJob(id=item.jobId, workspaceId=item.workspaceId, file=nome, format=formato)
        db.add(job)

    if caminho_original:
        job.storagePath = str(caminho_original)
    job.status = STATUS_PARCIAL if resultado.erros else STATUS_CONCLUIDO
    job.stage = "done"
    job.error = None
    job.finishedAt = _iso()
    job.attempts = int(item.attempts or 0)

    item.status = STATUS_CONCLUIDO
    item.lockedBy = None
    item.lockedAt = None
    db.commit()
# 🔄 [FIM: SERVIÇO - IMPORT WORKER - PROCESSAR ITEM]


# 🔄 [INÍCIO: SERVIÇO - IMPORT WORKER - PROCESSAR UM]
def processar_um(session_factory: Callable[[], Session] | None = None) -> bool:
    """Processa no maximo UM job. `False` = fila vazia (nada foi feito).

    `session_factory` existe para o teste de integracao drenar a fila com o proprio banco da
    suite; em producao vale o `SessionLocal`.
    """
    fabrica = session_factory or SessionLocal
    if fabrica is None:
        return False

    db = fabrica()
    try:
        item = _reivindicar(db)
        if item is None:
            return False
        processar_item(db, item)
        return True
    finally:
        db.close()
# 🔄 [FIM: SERVIÇO - IMPORT WORKER - PROCESSAR UM]


# 🔄 [INÍCIO: SERVIÇO - IMPORT WORKER - EXECUTAR WORKER]
async def executar_worker() -> None:
    """Loop do worker, iniciado no `lifespan` quando `IMPORT_WORKER_ENABLED` (main.py)."""
    intervalo = max(200, int(settings.import_worker_interval_ms)) / 1000
    logger.info("Fila de importacao: worker ligado (um job por ciclo, intervalo de %.1fs).", intervalo)

    while True:
        try:
            await asyncio.to_thread(processar_um)
        except asyncio.CancelledError:
            logger.info("Fila de importacao: worker encerrado.")
            raise
        except Exception:  # noqa: BLE001 - um ciclo que falha nao pode matar o loop
            logger.exception("Fila de importacao: falha inesperada no ciclo do worker.")
        await asyncio.sleep(intervalo)
# 🔄 [FIM: SERVIÇO - IMPORT WORKER - EXECUTAR WORKER]
# 🔄 [FIM: SERVIÇO - IMPORT WORKER]

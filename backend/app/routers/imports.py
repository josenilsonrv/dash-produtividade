"""Importacao de extratos: deduplicacao, conciliacao e desfazer (port de `AppContext`)."""
from __future__ import annotations

import logging
import uuid
from typing import Any

from fastapi import APIRouter, Body, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..domain.balances import apply_effect
from ..domain.dates import today_iso
from ..domain.dedup import classificar_candidatos, summarize_levels
from ..domain.ignored import (
    chaves_nao_duplicata,
    origem_do_formato,
    registrar_desfeitos,
    registrar_nao_duplicata,
)
from ..domain.pdf import extrair_texto, parse_linhas
from ..models import ImportJob, Transaction
from ..security import get_current_user_id, owned_workspace_ids
from .generic import validate_payload

router = APIRouter(prefix="/api/imports", tags=["importacoes"])

logger = logging.getLogger(__name__)


def _workspace_of(payload: dict[str, Any], user_id: str | None, db: Session) -> str | None:
    workspace_id = payload.get("workspaceId")
    if user_id is not None and workspace_id and workspace_id not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, "Workspace nao pertence ao usuario autenticado.")
    return workspace_id


def _clean_row(candidate: dict[str, Any]) -> dict[str, Any]:
    """Valida e normaliza UMA linha do extrato com a mesma regra do CRUD generico.

    Importante: `null` num campo obrigatorio (ex.: `tags: null`) e descartado. Sem isso o
    SQLAlchemy gravaria o literal JSON `null` e a API devolveria `tags: null` — violando o
    contrato `tags: string[]`.
    """
    data = validate_payload("transactions", Transaction, candidate)
    data.pop("id", None)
    data.pop("workspaceId", None)
    return data


def _chave_do_item(item: dict[str, Any]) -> str:
    """Chave durável de uma linha separada (§R4): o `externalId`, quando existe.

    Sem `externalId` nao ha como lembrar a decisao entre sincronizacoes — nesse caso a linha
    continua sendo decidida a cada vez (melhor perguntar de novo do que gravar errado).
    """
    return str(item.get("externalId") or "").strip()


@router.post("", status_code=201)
def import_transactions(
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Importa um lote aplicando a prioridade de deduplicacao (§43).

    Possiveis correspondencias NAO entram sozinhas: ficam no job para decisao na
    conciliacao (§44).
    """
    items = payload.get("items") or []
    if not items:
        raise HTTPException(422, "Envie `items` com os lancamentos do extrato.")

    workspace_id = _workspace_of(payload, user_id, db)
    meta = payload.get("meta") or {}

    existing_statement = select(Transaction)
    if workspace_id:
        existing_statement = existing_statement.where(Transaction.workspaceId == workspace_id)
    existing = [row.to_dict() for row in db.execute(existing_statement).scalars().all()]

    candidates = [{**item, "workspaceId": workspace_id} for item in items]
    # §R4: alem do dedup normal (mesma conta), compara ENTRE CONTAS (MP x banco x arquivo) e
    # respeita as decisoes de "nao e duplicata" ja tomadas pelo usuario.
    unique, duplicates = classificar_candidatos(
        candidates,
        existing,
        ignorados=frozenset(chaves_nao_duplicata(db, workspace_id)),
    )

    job_id = str(uuid.uuid4())
    formato = str(meta.get("format") or "OFX")
    ids: list[str] = []
    errors = 0
    for candidate in unique:
        try:
            data = _clean_row(candidate)
            row = Transaction(
                id=str(uuid.uuid4()),
                workspaceId=workspace_id,
                importJobId=job_id,
                reconciled=False,
                # Origem do lancamento (§46) — derivada do formato do lote.
                source=origem_do_formato(formato),
                **data,
            )
            db.add(row)
            db.flush()  # garante os defaults da coluna antes de aplicar o efeito no saldo
            apply_effect(db, row.to_dict(), 1)
            ids.append(row.id)
        except Exception:  # noqa: BLE001 - conta a linha como erro, sem derrubar o lote
            errors += 1

    exact = [match for match in duplicates if match[1]["level"] != "similar"]
    possible = [match for match in duplicates if match[1]["level"] == "similar"]

    job = ImportJob(
        id=job_id,
        workspaceId=workspace_id,
        file=str(meta.get("file") or "importacao"),
        format=formato,
        date=today_iso(),
        found=len(items),
        imported=len(unique),
        duplicates=len(exact),
        possible=len(possible),
        errors=errors,
        levels=summarize_levels(duplicates),
        transactionIds=ids,
        possibleItems=[_clean_row(dict(item)) for item, _ in possible],
    )
    db.add(job)
    db.commit()
    db.refresh(job)
    return job.to_dict()


@router.post("/pdf")
async def preview_pdf(
    file: UploadFile = File(...),
    workspaceId: str = Form(default=""),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Le um extrato em **PDF de texto** e devolve os lancamentos para a tela confirmar.

    Nao grava nada: a confirmacao continua no `POST /api/imports`, com a mesma deduplicacao
    (externalId -> FITID -> hash) e o registro no historico com `format: "PDF"`.

    PDF de scanner (imagem) nao tem camada de texto — nesse caso a resposta explica que o
    caminho seria OCR, em vez de devolver uma lista vazia sem motivo.
    """
    if workspaceId:
        _workspace_of({"workspaceId": workspaceId}, user_id, db)

    conteudo = await file.read()
    if not conteudo:
        raise HTTPException(422, "Arquivo vazio.")

    try:
        texto = extrair_texto(conteudo)
    except Exception as erro:  # noqa: BLE001 - PDF corrompido/protegido vira 422 legivel
        logger.warning("PDF ilegivel (%s): %s", file.filename, erro)
        raise HTTPException(
            422,
            "Nao foi possivel ler este PDF. Se ele for digitalizado (imagem), a importacao "
            "precisaria de OCR.",
        ) from erro

    lancamentos, ignoradas = parse_linhas(texto)
    if not lancamentos:
        raise HTTPException(
            422,
            "Nenhum lancamento reconhecido no PDF. Extratos digitalizados (imagem) precisam de "
            "OCR; nos demais, confira se o texto e selecionavel.",
        )

    return {
        "fileName": file.filename or "extrato.pdf",
        "rows": lancamentos,
        "ignored": ignoradas,
        "chars": len(texto),
    }


@router.post("/{job_id}/confirm/{index}")
def confirm_possible_item(
    job_id: str,
    index: int,
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Importa uma linha que o usuario decidiu NAO ser duplicata (§R4).

    A decisao fica registrada por `externalId` (`not_duplicate`), para a deteccao nao voltar a
    perguntar a mesma coisa na proxima varredura.
    """
    job = db.get(ImportJob, job_id)
    if job is None:
        raise HTTPException(404, "Importacao nao encontrada.")
    if user_id is not None and job.workspaceId not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, "Acesso negado.")

    possible_items = list(job.possibleItems or [])
    if index < 0 or index >= len(possible_items):
        raise HTTPException(404, "Item de conciliacao nao encontrado.")

    registrar_nao_duplicata(
        db,
        job.workspaceId,
        [_chave_do_item(dict(possible_items[index]))],
        origem_do_formato(job.format),
    )

    data = _clean_row(dict(possible_items[index]))
    row = Transaction(
        id=str(uuid.uuid4()),
        workspaceId=job.workspaceId,
        importJobId=job.id,
        reconciled=False,
        source=origem_do_formato(job.format),
        **data,
    )
    db.add(row)
    db.flush()
    apply_effect(db, row.to_dict(), 1)

    remaining = [item for position, item in enumerate(possible_items) if position != index]
    job.possibleItems = remaining
    job.possible = len(remaining)
    job.imported = int(job.imported or 0) + 1
    job.transactionIds = [*(job.transactionIds or []), row.id]
    db.commit()
    db.refresh(job)
    db.refresh(row)
    return {"job": job.to_dict(), "transaction": row.to_dict()}


@router.post("/{job_id}/dismiss/{index}")
def dismiss_possible_item(
    job_id: str,
    index: int,
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Confirma que a linha separada E duplicata: descarta e lembra o `externalId` (§R4).

    A linha separada NUNCA foi importada, entao nao ha efeito no saldo — o que fica registrado e
    que aquele movimento externo nao deve voltar (a sincronizacao do provedor passa a ignora-lo).
    """
    job = db.get(ImportJob, job_id)
    if job is None:
        raise HTTPException(404, "Importacao nao encontrada.")
    if user_id is not None and job.workspaceId not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, "Acesso negado.")

    possible_items = list(job.possibleItems or [])
    if index < 0 or index >= len(possible_items):
        raise HTTPException(404, "Item de conciliacao nao encontrado.")

    registrar_desfeitos(
        db,
        job.workspaceId,
        [_chave_do_item(dict(possible_items[index]))],
        origem_do_formato(job.format),
    )

    remaining = [item for position, item in enumerate(possible_items) if position != index]
    job.possibleItems = remaining
    job.possible = len(remaining)
    job.duplicates = int(job.duplicates or 0) + 1
    db.commit()
    db.refresh(job)
    return job.to_dict()


@router.post("/{job_id}/undo")
def undo_import(
    job_id: str,
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Desfaz uma importacao: reverte saldos e remove os lancamentos do lote."""
    job = db.get(ImportJob, job_id)
    if job is None:
        raise HTTPException(404, "Importacao nao encontrada.")
    if user_id is not None and job.workspaceId not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, "Acesso negado.")

    removed = 0
    # Lotes que NAO ajustaram saldo quando entraram (quem manda no saldo de uma conta
    # sincronizada e a instituicao/provedor): desfazer tambem nao pode ajustar, senao o
    # saldo sairia errado. Para os demais formatos o efeito e revertido normalmente.
    reverte_saldo = (job.format or "") not in {"Open Finance", "Mercado Pago"}

    # ANTES de apagar: guarda o `externalId` de cada lancamento. Sem isto o provedor
    # recriaria tudo na proxima sincronizacao, porque a deduplicacao so ve o que existe hoje.
    externos: list[str | None] = []
    for transaction_id in job.transactionIds or []:
        row = db.get(Transaction, transaction_id)
        if row is not None:
            externos.append(row.externalId)
    registrar_desfeitos(db, job.workspaceId, externos, origem_do_formato(job.format))

    for transaction_id in job.transactionIds or []:
        row = db.get(Transaction, transaction_id)
        if row is None:
            continue
        if reverte_saldo:
            apply_effect(db, row.to_dict(), -1)
        db.delete(row)
        removed += 1

    db.delete(job)
    db.commit()
    return {"removed": removed}

"""Memoria dos movimentos externos que o usuario DESFEU (Mercado Pago / Open Finance).

Sem isto, desfazer uma importacao nao "pegava": o extrato continua no provedor, e a
sincronizacao seguinte recriava os lancamentos (a deduplicacao so compara com o que existe
hoje no banco). Aqui a recusa do usuario fica registrada por `externalId` — e o desfazer
passa a PREVALECER, nao importa de onde o sistema e acessado.

O registro e por WORKSPACE (nao por dispositivo): apagar no celular tambem apaga no desktop.
"""
from __future__ import annotations

from collections.abc import Iterable
from datetime import datetime, timezone
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import IgnoredMovement

# Formato do lote de importacao -> origem gravada no registro.
ORIGEM_POR_FORMATO = {
    "Mercado Pago": "mercadopago",
    "Open Finance": "openfinance",
}


def origem_do_formato(formato: str | None) -> str:
    """`Mercado Pago` -> `mercadopago`; qualquer outro formato vira `manual`."""
    return ORIGEM_POR_FORMATO.get(str(formato or "").strip(), "manual")


def external_ids_ignorados(db: Session, workspace_id: str | None) -> set[str]:
    """Ids externos que o usuario ja desfez neste workspace (a sincronizacao deve pular)."""
    if not workspace_id:
        return set()

    linhas = db.execute(
        select(IgnoredMovement.externalId).where(IgnoredMovement.workspaceId == workspace_id)
    ).scalars().all()
    return {str(valor) for valor in linhas if valor}


def registrar_desfeitos(
    db: Session,
    workspace_id: str | None,
    external_ids: Iterable[str | None],
    source: str,
) -> int:
    """Grava os ids externos recusados. Idempotente; devolve quantos entraram agora.

    Chamado no desfazer da importacao, ANTES de apagar os lancamentos: depois de removidos,
    nao haveria mais de onde descobrir o `externalId` de cada um.
    """
    alvos = {str(valor).strip() for valor in external_ids if str(valor or "").strip()}
    if not workspace_id or not alvos:
        return 0

    novos = sorted(alvos - external_ids_ignorados(db, workspace_id))
    agora = datetime.now(timezone.utc).isoformat(timespec="seconds")

    for external_id in novos:
        db.add(
            IgnoredMovement(
                id=f"ign_{uuid4().hex[:20]}",
                workspaceId=workspace_id,
                externalId=external_id,
                source=source,
                createdAt=agora,
            )
        )
    return len(novos)

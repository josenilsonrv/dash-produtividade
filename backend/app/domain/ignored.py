# ⚙️ [INÍCIO: DOMÍNIO - IGNORED]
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

# Formato do lote de importacao -> origem gravada no lancamento/registro (§46).
#
# **Fonte unica**: e este mapa que decide o `source` do lancamento E o `source` do
# `IgnoredMovement` — antes cada um tinha a sua regra e podiam divergir.
ORIGEM_POR_FORMATO = {
    "OFX": "ofx",
    "CSV": "csv",
    "Excel": "xlsx",
    "XLSX": "xlsx",
    "PDF": "pdf",
    "Mercado Pago": "mercadopago",
    "Open Finance": "openfinance",
}

# Origem de um lancamento gerado por recorrencia (nao vem de lote nenhum).
ORIGEM_RECORRENCIA = "recurrence"

# MOTIVOS do registro (R4). O mesmo espaco guarda duas decisoes OPOSTAS do usuario:
# - `undone`: desfez a importacao -> a sincronizacao PULA este `externalId`;
# - `not_duplicate`: decidiu que NAO e duplicata -> a sincronizacao IMPORTA normalmente; o
#   registro so evita que a deteccao volte a perguntar a mesma coisa.
KIND_DESFEITO = "undone"
KIND_NAO_DUPLICATA = "not_duplicate"


# ⚙️ [INÍCIO: DOMÍNIO - IGNORED - ORIGEM DO FORMATO]
def origem_do_formato(formato: str | None) -> str:
    """`Mercado Pago` -> `mercadopago`; `OFX` -> `ofx`; formato desconhecido -> `manual`."""
    return ORIGEM_POR_FORMATO.get(str(formato or "").strip(), "manual")
# ⚙️ [FIM: DOMÍNIO - IGNORED - ORIGEM DO FORMATO]


# ⚙️ [INÍCIO: DOMÍNIO - IGNORED - EXTERNAL IDS IGNORADOS]
def external_ids_ignorados(db: Session, workspace_id: str | None) -> set[str]:
    """Ids externos que o usuario ja DESFEZ neste workspace (a sincronizacao deve pular).

    So os `undone`: um `not_duplicate` significa o contrario (o lancamento deve entrar).
    """
    if not workspace_id:
        return set()

    linhas = db.execute(
        select(IgnoredMovement.externalId).where(
            IgnoredMovement.workspaceId == workspace_id,
            IgnoredMovement.kind == KIND_DESFEITO,
        )
    ).scalars().all()
    return {str(valor) for valor in linhas if valor}
# ⚙️ [FIM: DOMÍNIO - IGNORED - EXTERNAL IDS IGNORADOS]


# ⚙️ [INÍCIO: DOMÍNIO - IGNORED - CHAVES NAO DUPLICATA]
def chaves_nao_duplicata(db: Session, workspace_id: str | None) -> set[str]:
    """Ids externos que o usuario marcou como "NAO e duplicata" (§R4).

    A deteccao consulta esta lista para nao voltar a perguntar o que ja foi decidido.
    """
    if not workspace_id:
        return set()

    linhas = db.execute(
        select(IgnoredMovement.externalId).where(
            IgnoredMovement.workspaceId == workspace_id,
            IgnoredMovement.kind == KIND_NAO_DUPLICATA,
        )
    ).scalars().all()
    return {str(valor) for valor in linhas if valor}
# ⚙️ [FIM: DOMÍNIO - IGNORED - CHAVES NAO DUPLICATA]


# ⚙️ [INÍCIO: DOMÍNIO - IGNORED - REGISTRAR NAO DUPLICATA]
def registrar_nao_duplicata(
    db: Session,
    workspace_id: str | None,
    external_ids: Iterable[str | None],
    source: str,
) -> int:
    """Grava a decisao "NAO e duplicata" (idempotente). Devolve quantas entraram agora."""
    alvos = {str(valor).strip() for valor in external_ids if str(valor or "").strip()}
    if not workspace_id or not alvos:
        return 0

    novos = sorted(alvos - chaves_nao_duplicata(db, workspace_id))
    agora = datetime.now(timezone.utc).isoformat(timespec="seconds")

    for external_id in novos:
        db.add(
            IgnoredMovement(
                id=f"ign_{uuid4().hex[:20]}",
                workspaceId=workspace_id,
                externalId=external_id,
                source=source,
                kind=KIND_NAO_DUPLICATA,
                createdAt=agora,
            )
        )
    return len(novos)
# ⚙️ [FIM: DOMÍNIO - IGNORED - REGISTRAR NAO DUPLICATA]


# ⚙️ [INÍCIO: DOMÍNIO - IGNORED - REGISTRAR DESFEITOS]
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
                kind=KIND_DESFEITO,
                createdAt=agora,
            )
        )
    return len(novos)
# ⚙️ [FIM: DOMÍNIO - IGNORED - REGISTRAR DESFEITOS]
# ⚙️ [FIM: DOMÍNIO - IGNORED]

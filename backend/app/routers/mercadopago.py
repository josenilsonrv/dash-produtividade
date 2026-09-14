"""Mercado Pago: sincronizacao da conta do DONO via API (recurso pessoal).

Diferente do Open Finance (widget + consentimento da Pluggy), aqui nao ha OAuth: o dono
configura as credenciais no servidor e a sincronizacao usa o fluxo `client_credentials` do
Mercado Pago (acessa os proprios recursos). O navegador nunca ve credencial nenhuma.

Duas decisoes que valem registro:

1. **Recurso PRIVADO do dono.** A versao comercializada do app sai com
   `MERCADOPAGO_ENABLED` ausente/false: nem o card aparece e nem estes endpoints respondem.
   Com a funcao ligada, so a identidade marcada em `MERCADOPAGO_OWNER_*` passa — as
   credenciais sao globais no `backend/.env`, entao sem essa trava um cliente logado
   poderia trazer a conta do dono para o workspace dele.
2. **O saldo vem do Mercado Pago.** A conta sincronizada tem o saldo do endpoint de saldo e
   os lancamentos importados **nao** ajustam saldo (diferente do lancamento criado a mao).
   Os lancamentos sao idempotentes por `externalId`.
"""
from __future__ import annotations

import logging
from datetime import date, timedelta
from typing import Any
from uuid import uuid4

from fastapi import APIRouter, Body, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..domain.mercadopago import (
    categoria_por_nome,
    external_id_do_usuario,
    mapear_conta,
    mapear_transacao,
    valor_e_tipo,
)
from ..models import Account, Category, ImportJob, Transaction
from ..security import CurrentUser, get_current_user, owned_workspace_ids
from ..services.mercadopago import MercadoPagoClient, MercadoPagoError, mercadopago_client

router = APIRouter(prefix="/api/mercadopago", tags=["mercadopago"])

logger = logging.getLogger(__name__)


def _novo_id(prefixo: str) -> str:
    """Id local para registros criados pela sincronizacao (o id do provedor vai em `externalId`)."""
    return f"{prefixo}_{uuid4().hex[:20]}"


def _liberado(user: CurrentUser | None) -> bool:
    """A identidade pode usar a funcao? (depende de estar ligada, configurada e ser o dono)."""
    return settings.is_mercadopago_owner(
        user.id if user else None,
        user.email if user else None,
    )


def require_mercadopago_owner(
    user: CurrentUser | None = Depends(get_current_user),
) -> CurrentUser | None:
    """Bloqueia o uso por qualquer pessoa que nao seja o dono configurado.

    Devolve **404** quando a funcao esta desligada (nao revela que ela existe) e **403**
    quando esta ligada mas a identidade nao e o dono.
    """
    if not settings.mercadopago_enabled:
        raise HTTPException(404, "Nao encontrado.")
    if not _liberado(user):
        raise HTTPException(403, "Recurso indisponivel para esta conta.")
    return user


def _cliente() -> MercadoPagoClient:
    try:
        return mercadopago_client()
    except MercadoPagoError as erro:
        raise HTTPException(503, str(erro)) from erro


def _mp(chamada: Any, *args: Any, **kwargs: Any) -> Any:
    """Executa uma chamada do Mercado Pago traduzindo falha em `502` com a mensagem real."""
    try:
        return chamada(*args, **kwargs)
    except MercadoPagoError as erro:
        logger.warning("Mercado Pago: a chamada falhou (%s): %s", chamada, erro)
        raise HTTPException(502, str(erro)) from erro


@router.get("/status")
def status(user: CurrentUser | None = Depends(get_current_user)) -> dict[str, Any]:
    """Estado da integracao para o usuario atual (decide se o card aparece na tela).

    Nao revela configuracao para quem nao e o dono: fora disso responde apenas
    `{enabled: false, configured: false, isOwner: false}`.
    """
    if not _liberado(user):
        return {"enabled": False, "configured": False, "isOwner": False}
    return {
        "enabled": True,
        "configured": settings.mercadopago_configured,
        "isOwner": True,
        "accountName": "Mercado Pago",
    }


def _categorias(db: Session, user_id: str | None) -> list[dict[str, Any]]:
    """Categorias de receita/despesa do usuario (base do mapeamento de categoria)."""
    consulta = select(Category)
    if user_id is not None:
        consulta = consulta.where(Category.userId == user_id)
    return [linha.to_dict() for linha in db.execute(consulta).scalars().all()]


def _importar_movimentos(
    db: Session,
    movimentos: list[dict[str, Any]],
    *,
    workspace_id: str,
    account_id: str,
    categorias: list[dict[str, Any]],
) -> tuple[list[str], int]:
    """Insere so o que ainda nao existe (casando por `externalId`).

    Devolve `(ids_criados, pulados)`. **Nao** chama `apply_effect`: o saldo da conta e o do
    Mercado Pago, entao ajusta-lo aqui contaria duas vezes.
    """
    existentes = {
        externo
        for externo in db.execute(
            select(Transaction.externalId).where(Transaction.workspaceId == workspace_id)
        ).scalars().all()
        if externo
    }

    criados: list[str] = []
    pulados = 0
    for movimento in movimentos:
        external_id = str(movimento.get("id") or "")
        if not external_id:
            continue
        if external_id in existentes:
            pulados += 1
            continue

        tipo = valor_e_tipo(movimento.get("amount"))[1]
        campos = mapear_transacao(
            movimento,
            workspace_id=workspace_id,
            account_id=account_id,
            category_id=categoria_por_nome(
                movimento.get("description") or movimento.get("detail"),
                tipo,
                categorias,
            ),
        )
        identificador = _novo_id("t")
        db.add(Transaction(id=identificador, **campos))
        existentes.add(external_id)
        criados.append(identificador)

    return criados, pulados


@router.post("/sync")
def sync(
    payload: dict[str, Any] = Body(default={}),
    db: Session = Depends(get_db),
    user: CurrentUser | None = Depends(require_mercadopago_owner),
) -> dict[str, Any]:
    """Traz o saldo e as movimentacoes da conta do Mercado Pago para o workspace.

    Idempotente: a conta e casada por `externalId` (`mp:<user_id>`) e cada movimentacao
    guarda o id do provedor. Rodar de novo atualiza o saldo e nao duplica o extrato.
    """
    user_id = user.id if user else None
    workspace_id = str(payload.get("workspaceId") or "").strip()
    if not workspace_id and user_id:
        workspace_id = (owned_workspace_ids(db, user_id) or [""])[0]
    if not workspace_id:
        raise HTTPException(422, "Informe o workspace que recebera os dados.")
    if user_id is not None and workspace_id not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, "Workspace nao pertence ao usuario.")

    cliente = _cliente()
    perfil = _mp(cliente.get_user)
    provedor_user_id = str(perfil.get("id") or "").strip()
    if not provedor_user_id:
        raise HTTPException(502, "O Mercado Pago nao devolveu o id do usuario.")

    saldo = _mp(cliente.get_balance, provedor_user_id)

    hoje = date.today()
    janela = max(1, int(settings.mercadopago_begin_days))
    inicio = (hoje - timedelta(days=janela)).isoformat()
    movimentos = _mp(cliente.list_movements, provedor_user_id, inicio, hoje.isoformat())

    external_id = external_id_do_usuario(provedor_user_id)
    conta = db.execute(
        select(Account).where(Account.externalId == external_id)
    ).scalars().first()

    campos_conta = mapear_conta(provedor_user_id, saldo, workspace_id)
    if conta is None:
        conta = Account(id=_novo_id("acc"), **campos_conta)
        db.add(conta)
        conta_criada = True
    else:
        if user_id is not None and conta.workspaceId not in owned_workspace_ids(db, user_id):
            raise HTTPException(403, "Conta sincronizada pertence a outro usuario.")
        for chave, valor in campos_conta.items():
            setattr(conta, chave, valor)
        conta_criada = False
    db.flush()  # garante os defaults da coluna antes de referenciar o id

    criados, pulados = _importar_movimentos(
        db,
        movimentos,
        workspace_id=workspace_id,
        account_id=conta.id,
        categorias=_categorias(db, user_id),
    )

    # Registra a sincronizacao no HISTORICO de importacoes (mesma tela do extrato): assim o
    # dono ve o que veio e pode desfazer o lote. O `format` proprio faz o "Desfazer" saber
    # que este lote NAO mexeu no saldo (quem manda no saldo e o Mercado Pago).
    if criados or pulados:
        data_hoje = hoje.isoformat()
        db.add(
            ImportJob(
                id=_novo_id("job"),
                workspaceId=workspace_id,
                file=f"Mercado Pago — {data_hoje}",
                format="Mercado Pago",
                date=data_hoje,
                found=len(criados) + pulados,
                imported=len(criados),
                duplicates=pulados,
                errors=0,
                possible=0,
                transactionIds=criados,
            )
        )

    db.commit()
    return {
        "accountId": conta.id,
        "accountsCreated": 1 if conta_criada else 0,
        "accountsUpdated": 0 if conta_criada else 1,
        "cardsCreated": 0,
        "cardsUpdated": 0,
        "transactionsCreated": len(criados),
        "transactionsSkipped": pulados,
    }

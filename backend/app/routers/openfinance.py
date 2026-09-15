"""Open Finance (Pluggy): conexao, sincronizacao e webhook.

O navegador **nunca** fala com a Pluggy e nunca ve as credenciais: ele recebe apenas o
connect token (escopo minimo, 30 minutos) e devolve o `itemId` que o widget criou. Daí em
diante a sincronizacao e server-side, com a API key.

Duas decisoes que valem registro:

1. **O saldo da conta vem da instituicao.** A Pluggy devolve o saldo real, entao a conta
   sincronizada tem o saldo ATUALIZADO pela sincronizacao e os lancamentos importados
   **nao** ajustam saldo (diferente do lancamento criado a mao, que ajusta). Sem isso, o
   saldo contaria duas vezes.
2. **Lancamentos sao idempotentes por `externalId`** (o id da Pluggy): sincronizar de novo
   atualiza o saldo e nao duplica o extrato.
"""
from __future__ import annotations

import logging
from datetime import date
from typing import Any
from uuid import uuid4

from fastapi import APIRouter, Body, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..domain.categorization import (
    FONTE_OPENFINANCE,
    categoria_por_regra,
    registrar_aliases,
    regras_do_usuario,
)
from ..domain.divergence import conciliar
from ..domain.ignored import chaves_nao_duplicata, external_ids_ignorados
from ..domain.dedup import item_de_conciliacao, possiveis_entre_contas
from ..domain.matching import parear_workspace
from ..domain.naming import categoria_de_fallback
from ..domain.openfinance import (
    categoria_do_banco,
    contrapartes_da_transacao,
    descricao_da_transacao,
    mapear_cartao,
    mapear_conta,
    mapear_transacao,
    status_da_conexao,
    tipo_da_conta,
    valor_e_tipo,
)
from ..models import (
    Account,
    Category,
    CreditCard,
    ImportJob,
    OpenFinanceConnection,
    Transaction,
)
from ..security import get_current_user_id, owned_workspace_ids
from ..services.pluggy import PluggyError, PluggyClient, pluggy_client

router = APIRouter(prefix="/api/openfinance", tags=["openfinance"])

logger = logging.getLogger(__name__)


def _novo_id(prefixo: str) -> str:
    """Id local para registros criados pela sincronizacao (o id do provedor vai em `externalId`)."""
    return f"{prefixo}_{uuid4().hex[:20]}"


def _cliente() -> PluggyClient:
    try:
        return pluggy_client()
    except PluggyError as erro:
        raise HTTPException(503, str(erro)) from erro


def _pluggy(chamada: Any, *args: Any, **kwargs: Any) -> Any:
    """Executa uma chamada da Pluggy traduzindo falha em `502` com a mensagem real.

    Sem isso, um erro da Pluggy (credencial, limite, timeout) escapava como excecao nao
    tratada: o FastAPI respondia `500` **sem** os cabecalhos de CORS (o handler de erro do
    Starlette fica fora do CORSMiddleware) e o navegador mostraria apenas
    "Failed to fetch" — escondendo a causa tanto do usuario quanto do suporte.
    """
    try:
        return chamada(*args, **kwargs)
    except PluggyError as erro:
        logger.warning("Open Finance: a Pluggy recusou a chamada (%s): %s", chamada, erro)
        raise HTTPException(502, str(erro)) from erro


def _conexao_do_usuario(
    db: Session, connection_id: str, user_id: str | None
) -> OpenFinanceConnection:
    conexao = db.get(OpenFinanceConnection, connection_id)
    if conexao is None:
        raise HTTPException(404, "Conexao nao encontrada.")
    if user_id is not None and conexao.userId != user_id:
        raise HTTPException(403, "Acesso negado.")
    return conexao


def _validar_workspace(db: Session, workspace_id: str, user_id: str | None) -> None:
    if user_id is None:
        return
    if workspace_id not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, "Workspace nao pertence ao usuario.")


def _nome_da_instituicao(item: dict[str, Any]) -> str:
    conector = item.get("connector") or {}
    return str(conector.get("name") or item.get("connectorName") or "")


@router.post("/connect-token")
def create_connect_token(
    payload: dict[str, Any] = Body(default={}),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Cria o token do widget Pluggy Connect para este usuario.

    O token fica vinculado ao nosso usuario (`clientUserId`), entao cada item criado ja
    nasce rastreavel. `includeSandbox` liga os conectores de teste — desligado em producao,
    porque a propria Pluggy diz que o conector Sandbox "nao e para uso em producao".
    """
    workspace_id = str(payload.get("workspaceId") or "")
    if workspace_id:
        _validar_workspace(db, workspace_id, user_id)

    cliente = _cliente()
    token = _pluggy(
        cliente.create_connect_token,
        client_user_id=user_id or "local",
        webhook_url=settings.pluggy_webhook_url or None,
        oauth_redirect_uri=settings.oauth_redirect_uri or None,
    )
    return {
        "connectToken": token,
        "includeSandbox": settings.include_sandbox,
        "forceOauthInBrowser": settings.pluggy_force_oauth_in_browser,
    }


@router.post("/connections", status_code=201)
def create_connection(
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Registra a conexao criada pelo widget a partir do `itemId`.

    Aqui o `itemId` vindo do navegador e **verificado na Pluggy**: buscamos o item para
    confirmar que ele existe e pertence a este usuario (`clientUserId`). Sem isso, alguem
    poderia registrar o item de outra pessoa e tentar ler os dados dela.
    """
    item_id = str(payload.get("itemId") or "").strip()
    workspace_id = str(payload.get("workspaceId") or "").strip()
    if not item_id:
        raise HTTPException(422, "Informe o itemId devolvido pelo widget.")
    if not workspace_id:
        raise HTTPException(422, "Informe o workspace que recebera os dados.")
    _validar_workspace(db, workspace_id, user_id)

    item = _pluggy(_cliente().get_item, item_id)

    dono_no_provedor = str(item.get("clientUserId") or "")
    if user_id is not None and dono_no_provedor and dono_no_provedor != user_id:
        raise HTTPException(403, "Este item pertence a outro usuario.")

    existente = db.execute(
        select(OpenFinanceConnection).where(OpenFinanceConnection.itemId == item_id)
    ).scalars().first()

    conexao = existente or OpenFinanceConnection(id=_novo_id("of"), userId=user_id)
    conexao.itemId = item_id
    conexao.provider = "pluggy"
    conexao.institutionId = str(item.get("connectorId") or "")
    conexao.institutionName = _nome_da_instituicao(item) or "Instituicao"
    conexao.status = status_da_conexao(item.get("status"))
    conexao.consentExpiresAt = str(item.get("consentExpiresAt") or "")[:10]
    if not existente:
        db.add(conexao)

    db.commit()
    db.refresh(conexao)
    return {"connection": conexao.to_dict(), "workspaceId": workspace_id}


# ============ sincronizacao ============


def _posso_usar(db: Session, workspace_id: str | None, user_id: str | None) -> bool:
    """Impede a sincronizacao de escrever em registro de outro usuario."""
    if user_id is None:
        return True
    return workspace_id in owned_workspace_ids(db, user_id)


def _categorias(db: Session, user_id: str | None) -> list[dict[str, Any]]:
    consulta = select(Category)
    if user_id is not None:
        consulta = consulta.where(Category.userId == user_id)
    return [linha.to_dict() for linha in db.execute(consulta).scalars().all()]


def _importar_lancamentos(
    db: Session,
    lancamentos: list[dict[str, Any]],
    *,
    workspace_id: str,
    account_id: str,
    card_id: str | None,
    categorias: list[dict[str, Any]],
    regras: list[dict[str, Any]],
    resumo: dict[str, int],
    job_id: str,
    instituicao: str = "",
) -> list[str]:
    """Insere so o que ainda nao existe (casando por `externalId`) e devolve os ids criados.

    O que o usuario DESFEZ (`ignoredMovements`) e pulado de proposito: desfazer a importacao
    tem de prevalecer, mesmo com o extrato ainda disponivel no provedor.
    """
    existentes = {
        externo
        for externo in db.execute(
            select(Transaction.externalId).where(Transaction.workspaceId == workspace_id)
        ).scalars().all()
        if externo
    }
    # §52: as pernas ABSORVIDAS pelo pareamento tambem contam como "ja existentes" — sem isso a
    # perna fundida voltaria a ser importada a cada sincronizacao (o id segue no provedor).
    existentes |= {
        absorvido
        for ids in db.execute(
            select(Transaction.absorbedExternalIds).where(Transaction.workspaceId == workspace_id)
        ).scalars().all()
        for absorvido in (ids or [])
        if absorvido
    }
    desfeitos = external_ids_ignorados(db, workspace_id)

    criados: list[str] = []
    for lancamento in lancamentos:
        external_id = str(lancamento.get("id") or "")
        if not external_id:
            continue
        if external_id in existentes or external_id in desfeitos:
            resumo["transactionsSkipped"] += 1
            continue

        tipo = valor_e_tipo(lancamento.get("amount"))[1]
        contrapartes = contrapartes_da_transacao(lancamento, instituicao)

        # 1) Regra persistida do usuario (aprendida uma vez, vale para MP e Open Finance).
        category_id, regra_usada = categoria_por_regra(
            regras, contrapartes, tipo, FONTE_OPENFINANCE
        )
        category_source = "rule" if category_id else ""
        if regra_usada is not None:
            # Aprende as variantes de legenda que casaram (§45).
            registrar_aliases(db, regra_usada, contrapartes)

        if not category_id:
            # 2) Categoria que o BANCO mandou; 3) palavras-chave compartilhadas com o MP.
            do_banco = categoria_do_banco(lancamento.get("category"), tipo, categorias)
            if do_banco:
                category_id, category_source = do_banco, "provider"
            else:
                category_id = categoria_de_fallback(
                    descricao_da_transacao(lancamento, instituicao), tipo, categorias
                )
                category_source = "keyword"

        campos = mapear_transacao(
            lancamento,
            workspace_id=workspace_id,
            account_id=account_id,
            card_id=card_id,
            category_id=category_id,
            instituicao=instituicao,
            counterparties=contrapartes,
            category_source=category_source,
        )
        identificador = _novo_id("t")
        db.add(Transaction(id=identificador, importJobId=job_id, **campos))
        existentes.add(external_id)
        criados.append(identificador)

    return criados


@router.post("/connections/{connection_id}/sync")
def sync_connection(
    connection_id: str,
    payload: dict[str, Any] = Body(default={}),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Traz contas, cartoes e lancamentos da instituicao para o workspace.

    Idempotente: conta e cartao sao casados por `externalId`, e cada lancamento guarda o id
    da Pluggy em `externalId`. Rodar de novo atualiza saldo e ciclo da fatura, sem duplicar
    o extrato. Os lancamentos importados **nao** ajustam saldo: quem manda no saldo de uma
    conta sincronizada e a instituicao.
    """
    conexao = _conexao_do_usuario(db, connection_id, user_id)
    if not conexao.itemId:
        raise HTTPException(409, "Conexao sem item da Pluggy; refaca a conexao.")

    workspace_id = str(payload.get("workspaceId") or "").strip()
    if not workspace_id and user_id:
        workspace_id = (owned_workspace_ids(db, user_id) or [""])[0]
    if not workspace_id:
        raise HTTPException(422, "Informe o workspace que recebera os dados.")
    _validar_workspace(db, workspace_id, user_id)

    cliente = _cliente()
    try:
        item = cliente.get_item(conexao.itemId)
        contas = cliente.list_accounts(conexao.itemId)
    except PluggyError as erro:
        conexao.status = "error"
        db.commit()
        logger.warning(
            "Open Finance: falha ao sincronizar a conexao %s: %s", connection_id, erro
        )
        raise HTTPException(502, str(erro)) from erro

    conexao.status = status_da_conexao(item.get("status"))
    instituicao = _nome_da_instituicao(item) or conexao.institutionName
    categorias = _categorias(db, user_id)
    regras = regras_do_usuario(db, user_id)
    # O lote e criado ANTES da importacao para que cada lancamento saia com o `importJobId`
    # (§46) — e a Conciliação passe a enxergar o que veio do Open Finance.
    job_id = _novo_id("job")
    resumo: dict[str, int] = {
        "accountsCreated": 0,
        "accountsUpdated": 0,
        "cardsCreated": 0,
        "cardsUpdated": 0,
        "transactionsCreated": 0,
        "transactionsSkipped": 0,
    }
    account_ids: list[str] = []
    transaction_ids: list[str] = []

    for conta in contas:
        external_id = str(conta.get("id") or "")
        if not external_id:
            continue
        lancamentos = _pluggy(cliente.list_transactions, external_id)

        if tipo_da_conta(conta.get("subtype")) == "credit":
            cartao = db.execute(
                select(CreditCard).where(CreditCard.externalId == external_id)
            ).scalars().first()
            campos_cartao = mapear_cartao(conta, workspace_id, instituicao)
            if cartao is None:
                cartao = CreditCard(id=_novo_id("card"), **campos_cartao)
                db.add(cartao)
                resumo["cardsCreated"] += 1
            else:
                if not _posso_usar(db, cartao.workspaceId, user_id):
                    continue
                for chave, valor in campos_cartao.items():
                    setattr(cartao, chave, valor)
                resumo["cardsUpdated"] += 1
            db.flush()
            criados = _importar_lancamentos(
                db,
                lancamentos,
                workspace_id=workspace_id,
                account_id="",
                card_id=cartao.id,
                categorias=categorias,
                regras=regras,
                resumo=resumo,
                job_id=job_id,
                instituicao=instituicao,
            )
            transaction_ids.extend(criados)
            resumo["transactionsCreated"] += len(criados)
            continue

        conta_local = db.execute(
            select(Account).where(Account.externalId == external_id)
        ).scalars().first()
        campos_conta = mapear_conta(conta, workspace_id, instituicao)
        hoje = date.today().isoformat()
        if conta_local is None:
            conta_local = Account(id=_novo_id("acc"), **campos_conta)
            # §51: a primeira foto do banco ja nasce como ancora — nao ha o que comparar ainda.
            conciliar(db, conta_local, campos_conta["balance"], hoje)
            db.add(conta_local)
            resumo["accountsCreated"] += 1
        else:
            if not _posso_usar(db, conta_local.workspaceId, user_id):
                continue
            # §51: o `balance` NAO entra no setattr: `conciliar` confere a foto NOVA contra a
            # ancora ANTERIOR + os lancamentos que o app registrou desde ela, e so entao grava.
            # E o que revela o furo (lancamento faltando ou duplicado) em vez de esconde-lo.
            for chave, valor in campos_conta.items():
                if chave != "balance":
                    setattr(conta_local, chave, valor)
            conciliar(db, conta_local, campos_conta["balance"], hoje)
            resumo["accountsUpdated"] += 1
        db.flush()
        account_ids.append(conta_local.id)
        criados = _importar_lancamentos(
            db,
            lancamentos,
            workspace_id=workspace_id,
            account_id=conta_local.id,
            card_id=None,
            categorias=categorias,
            regras=regras,
            resumo=resumo,
            job_id=job_id,
            instituicao=instituicao,
        )
        transaction_ids.extend(criados)
        resumo["transactionsCreated"] += len(criados)

    # §52: pareia as duas pontas das transferencias entre CONTAS PROPRIAS. Roda depois de
    # importar — e agora que as duas pernas existem no app. Funde o par em uma transferencia
    # (os totais param de contar saida e entrada do mesmo dinheiro), sem mexer no saldo e sem
    # tocar em lancamento que o usuario assumiu (§50).
    pareadas = parear_workspace(db, workspace_id)
    if pareadas:
        resumo["transfersPaired"] = pareadas

    # §R4: o que acabou de entrar e comparado com o que ja existe em OUTRAS contas (banco x MP x
    # arquivo). As duvidas vao para o lote e aparecem na Conciliacao; nada e decidido sozinho.
    possiveis: list[tuple[dict[str, Any], dict[str, str]]] = []
    if transaction_ids:
        base = [
            row.to_dict()
            for row in db.execute(
                select(Transaction).where(Transaction.workspaceId == workspace_id)
            ).scalars().all()
        ]
        novas = [
            row.to_dict()
            for row in (
                db.get(Transaction, identificador) for identificador in transaction_ids
            )
            if row is not None
        ]
        possiveis = possiveis_entre_contas(
            novas, base, ignorados=frozenset(chaves_nao_duplicata(db, workspace_id))
        )
        resumo["possible"] = len(possiveis)

    # Registra a sincronizacao no HISTORICO de importacoes (mesma tela do extrato): o usuario
    # ve o que veio da instituicao e pode desfazer o lote. O `format` e proprio para o
    # "Desfazer" saber que este lote NAO mexeu no saldo (quem manda no saldo e a instituicao).
    if resumo["transactionsCreated"] or resumo["transactionsSkipped"] or possiveis:
        hoje = date.today().isoformat()
        db.add(
            ImportJob(
                id=job_id,
                workspaceId=workspace_id,
                file=f"{instituicao or 'Open Finance'} — {hoje}",
                format="Open Finance",
                date=hoje,
                found=resumo["transactionsCreated"] + resumo["transactionsSkipped"],
                imported=resumo["transactionsCreated"],
                duplicates=resumo["transactionsSkipped"],
                errors=0,
                possible=len(possiveis),
                possibleItems=[item_de_conciliacao(dict(item)) for item, _ in possiveis],
                transactionIds=transaction_ids,
            )
        )

    conexao.accountIds = account_ids
    conexao.lastSyncAt = date.today().isoformat()
    db.commit()
    db.refresh(conexao)
    return {"connection": conexao.to_dict(), **resumo}


@router.delete("/connections/{connection_id}")
def delete_connection(
    connection_id: str,
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Revoga a conexao: apaga o item na Pluggy e remove o registro local.

    Os lancamentos ja importados **ficam** (sao historico do usuario); o que sai e a conexao
    e a possibilidade de sincronizar de novo. Se o item ja nao existir na Pluggy, a remocao
    local acontece do mesmo jeito — o resultado pretendido e o mesmo.
    """
    conexao = _conexao_do_usuario(db, connection_id, user_id)

    if conexao.itemId:
        try:
            _cliente().delete_item(conexao.itemId)
        except PluggyError:
            pass

    db.delete(conexao)
    db.commit()
    return {"removed": connection_id}


@router.post("/webhook")
def webhook(
    payload: dict[str, Any] = Body(...),
    secret: str = "",
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Eventos de item da Pluggy (criado, atualizado, com erro).

    Endpoint **publico**, entao trata o corpo como nao confiavel:

    - com `PLUGGY_WEBHOOK_SECRET` configurado, exige o mesmo valor em `?secret=` (a URL e
      montada por nos ao criar o connect token);
    - nunca cria nada a partir do corpo: usa o `itemId` apenas para **localizar** uma
      conexao que ja e nossa. Item desconhecido e ignorado, sem revelar nada.

    O webhook existe porque o `onSuccess` do widget nem sempre e chamado (a propria Pluggy
    avisa que alguns fluxos de autorizacao terminam depois, via webhook).
    """
    if settings.pluggy_webhook_secret and secret != settings.pluggy_webhook_secret:
        raise HTTPException(401, "Webhook sem segredo valido.")

    item_id = str(payload.get("itemId") or "")
    if not item_id:
        return {"ignored": True}

    conexao = db.execute(
        select(OpenFinanceConnection).where(OpenFinanceConnection.itemId == item_id)
    ).scalars().first()
    if conexao is None:
        return {"ignored": True}

    evento = str(payload.get("event") or "").lower()
    if "error" in evento:
        conexao.status = "error"
    elif "deleted" in evento:
        conexao.status = "revoked"
    else:
        conexao.status = "connected"

    db.commit()
    return {"ok": True}

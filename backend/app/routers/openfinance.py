# 🔄 [INÍCIO: ROTA - OPENFINANCE]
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

from fastapi import APIRouter, BackgroundTasks, Body, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import SessionLocal, get_db
from ..domain.accounts import atualizar_do_provedor
from ..domain.balances import acertar_contas_das_transferencias
from ..domain.categorization import (
    FONTE_OPENFINANCE,
    aplicar_regra_de_transferencia,
    categoria_por_regra,
    marcar_concluido_pela_regra,
    registrar_aliases,
    regras_do_usuario,
)
from ..domain.divergence import conciliar
from ..domain.ignored import external_ids_ignorados
from ..domain.ingest import ids_existentes, ingerir_candidatos
from ..domain.naming import categoria_por_palavra_chave, palavras_chave
from ..domain.openfinance import (
    STATUS_DA_TRANSACAO,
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
    OpenFinanceConnection,
    Transaction,
)
from ..security import get_current_user_id, owned_workspace_ids
from ..services.pluggy import PluggyError, PluggyClient, pluggy_client
from ..services.realtime import gerenciador

router = APIRouter(prefix="/api/openfinance", tags=["openfinance"])

logger = logging.getLogger(__name__)


# 🔄 [INÍCIO: ROTA - OPENFINANCE - NOVO ID]
def _novo_id(prefixo: str) -> str:
    """Id local para registros criados pela sincronizacao (o id do provedor vai em `externalId`)."""
    return f"{prefixo}_{uuid4().hex[:20]}"
# 🔄 [FIM: ROTA - OPENFINANCE - NOVO ID]


# 🔄 [INÍCIO: ROTA - OPENFINANCE - CLIENTE]
def _cliente() -> PluggyClient:
    try:
        return pluggy_client()
    except PluggyError as erro:
        raise HTTPException(503, str(erro)) from erro
# 🔄 [FIM: ROTA - OPENFINANCE - CLIENTE]


# 🔄 [INÍCIO: ROTA - OPENFINANCE - PLUGGY]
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
# 🔄 [FIM: ROTA - OPENFINANCE - PLUGGY]


# 🔄 [INÍCIO: ROTA - OPENFINANCE - CONEXAO DO USUARIO]
def _conexao_do_usuario(
    db: Session, connection_id: str, user_id: str | None
) -> OpenFinanceConnection:
    conexao = db.get(OpenFinanceConnection, connection_id)
    if conexao is None:
        raise HTTPException(404, "Conexao nao encontrada.")
    if user_id is not None and conexao.userId != user_id:
        raise HTTPException(403, "Acesso negado.")
    return conexao
# 🔄 [FIM: ROTA - OPENFINANCE - CONEXAO DO USUARIO]


# 🔄 [INÍCIO: ROTA - OPENFINANCE - VALIDAR WORKSPACE]
def _validar_workspace(db: Session, workspace_id: str, user_id: str | None) -> None:
    if user_id is None:
        return
    if workspace_id not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, "Workspace nao pertence ao usuario.")
# 🔄 [FIM: ROTA - OPENFINANCE - VALIDAR WORKSPACE]


# 🔄 [INÍCIO: ROTA - OPENFINANCE - NOME DA INSTITUICAO]
def _nome_da_instituicao(item: dict[str, Any]) -> str:
    conector = item.get("connector") or {}
    return str(conector.get("name") or item.get("connectorName") or "")


@router.post("/connect-token")
# 🔄 [FIM: ROTA - OPENFINANCE - NOME DA INSTITUICAO]
# 🔄 [INÍCIO: ROTA - OPENFINANCE - CREATE CONNECT TOKEN]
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
# 🔄 [FIM: ROTA - OPENFINANCE - CREATE CONNECT TOKEN]
# 🔄 [INÍCIO: ROTA - OPENFINANCE - CREATE CONNECTION]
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


@router.post("/connections/refresh")
# 🔄 [FIM: ROTA - OPENFINANCE - CREATE CONNECTION]
# 🔄 [INÍCIO: ROTA - OPENFINANCE - REFRESH CONNECTIONS]
def refresh_connections(
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Rele na Pluggy o estado das conexoes JA registradas (best-effort, uma a uma).

    O status e gravado no REGISTRO — quando o item ainda esta subindo (`UPDATING`) — e so era
    atualizado ao SINCRONIZAR: uma conexao que ficou pronta depois aparecia como "conectando"
    para sempre, mesmo com o item `UPDATED` na Pluggy. Aqui ele e reconciliado ao abrir a tela.

    Falha de UMA conexao nao derruba as outras nem marca a conexao como quebrada (o status
    anterior e mantido e o erro volta no resumo): indisponibilidade momentanea do provedor nao e
    o mesmo que item invalido.

    Aproveita a mesma leitura para ligar o WEBHOOK em item que ainda nao tem URL de retorno
    (o connect token so a leva para itens criados depois de `PLUGGY_WEBHOOK_URL` existir).
    """
    consulta = select(OpenFinanceConnection)
    if user_id is not None:
        consulta = consulta.where(OpenFinanceConnection.userId == user_id)
    conexoes = db.execute(consulta).scalars().all()

    cliente = _cliente()
    verificadas = 0
    atualizadas = 0
    webhooks_aplicados = 0
    erros: list[dict[str, str]] = []

    for conexao in conexoes:
        if not conexao.itemId:
            continue
        try:
            item = cliente.get_item(conexao.itemId)
        except PluggyError as erro:
            erros.append({"connectionId": conexao.id, "erro": str(erro)})
            continue

        verificadas += 1
        novo_status = status_da_conexao(item.get("status"))
        nova_instituicao = _nome_da_instituicao(item) or conexao.institutionName
        novo_consent = str(item.get("consentExpiresAt") or "")[:10]
        if (
            conexao.status != novo_status
            or conexao.institutionName != nova_instituicao
            or conexao.consentExpiresAt != novo_consent
        ):
            conexao.status = novo_status
            conexao.institutionName = nova_instituicao
            conexao.consentExpiresAt = novo_consent
            atualizadas += 1

        if settings.pluggy_webhook_url and not str(item.get("webhookUrl") or "").strip():
            try:
                cliente.update_item(conexao.itemId, webhookUrl=settings.pluggy_webhook_url)
                webhooks_aplicados += 1
            except PluggyError as erro:
                erros.append({"connectionId": conexao.id, "erro": f"webhook: {erro}"})

    db.commit()
    return {
        "checked": verificadas,
        "updated": atualizadas,
        "webhookApplied": webhooks_aplicados,
        "errors": erros,
    }
# 🔄 [FIM: ROTA - OPENFINANCE - REFRESH CONNECTIONS]


# 🔄 [INÍCIO: ROTA - OPENFINANCE - POSSO USAR]
def _posso_usar(db: Session, workspace_id: str | None, user_id: str | None) -> bool:
    """Impede a sincronizacao de escrever em registro de outro usuario."""
    if user_id is None:
        return True
    return workspace_id in owned_workspace_ids(db, user_id)
# 🔄 [FIM: ROTA - OPENFINANCE - POSSO USAR]


# 🔄 [INÍCIO: ROTA - OPENFINANCE - CATEGORIAS]
def _categorias(db: Session, user_id: str | None) -> list[dict[str, Any]]:
    consulta = select(Category)
    if user_id is not None:
        consulta = consulta.where(Category.userId == user_id)
    return [linha.to_dict() for linha in db.execute(consulta).scalars().all()]
# 🔄 [FIM: ROTA - OPENFINANCE - CATEGORIAS]


# 🔄 [INÍCIO: ROTA - OPENFINANCE - PREPARAR LANCAMENTOS]
def _preparar_lancamentos(
    db: Session,
    lancamentos: list[dict[str, Any]],
    *,
    workspace_id: str,
    account_id: str,
    card_id: str | None,
    categorias: list[dict[str, Any]],
    regras: list[dict[str, Any]],
    palavras: list[dict[str, Any]],
    instituicao: str = "",
) -> tuple[list[dict[str, Any]], int]:
    """COLETA do Open Finance: filtra o que ja existe / foi desfeito e devolve os CANDIDATOS.

    Casa por `externalId` (inclusive os ABSORVIDOS pelo pareamento) e pula o que o usuario
    DESFEZ — desfazer prevalece, mesmo com o extrato ainda disponivel no provedor. NAO grava
    nada: quem grava e o TRATAMENTO comum (`ingerir_candidatos`), o mesmo do arquivo e do
    Mercado Pago. Devolve `(candidatos, pulados)`.
    """
    existentes = ids_existentes(db, workspace_id)
    desfeitos = external_ids_ignorados(db, workspace_id)

    candidatos: list[dict[str, Any]] = []
    pulados = 0
    vistos: set[str] = set()
    for lancamento in lancamentos:
        external_id = str(lancamento.get("id") or "")
        if not external_id or external_id in vistos:
            continue
        vistos.add(external_id)
        # Ja esta no app OU o usuario desfez: o recibo registra que foi visto, e ele nao volta.
        if external_id in existentes or external_id in desfeitos:
            pulados += 1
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
            # 2) Categoria que o BANCO mandou; 3) palavra-chave compartilhada com o MP; sem casar,
            # o lancamento entra SEM CATEGORIA (§64: o "primeira do tipo" deixou de existir).
            do_banco = categoria_do_banco(lancamento.get("category"), tipo, categorias)
            if do_banco:
                category_id, category_source = do_banco, "provider"
            else:
                palavra = categoria_por_palavra_chave(
                    palavras,
                    descricao_da_transacao(lancamento, instituicao),
                    tipo,
                    categorias,
                )
                category_id, category_source = (palavra, "keyword") if palavra else ("", "")

        linha = mapear_transacao(
            lancamento,
            workspace_id=workspace_id,
            account_id=account_id,
            card_id=card_id,
            category_id=category_id,
            instituicao=instituicao,
            counterparties=contrapartes,
            category_source=category_source,
        )
        # §47: a regra de TRANSFERENCIA nao so decide a categoria — ela entrega o TIPO e a conta de
        # DESTINO. O provedor monta o lancamento com a direcao dele e `toAccountId` vazio; aqui o
        # par ensinado e aplicado (sem isto o `categorizar` nem rodava, porque o candidato chega
        # com `categoryId`/`categorySource` ja resolvidos).
        if regra_usada is not None:
            aplicar_regra_de_transferencia(linha, regra_usada)
            # §44/§45: regra completa -> o lancamento nasce CONCLUIDO (nao volta a Triagem).
            marcar_concluido_pela_regra(linha, de_fora=True)
        candidatos.append(linha)

    return candidatos, pulados
# 🔄 [FIM: ROTA - OPENFINANCE - PREPARAR LANCAMENTOS]


# 🔄 [INÍCIO: ROTA - OPENFINANCE - RECONCILIAR STATUS]
def _reconciliar_status(
    db: Session, workspace_id: str, lancamentos: list[dict[str, Any]]
) -> int:
    """§58: alinha o `status` dos lancamentos JA importados com a regra do sincronizado.

    O extrato do banco e o registro de algo que ACONTECEU. Quem entrou ANTES desta regra ficou
    "Pendente" (o `PENDING` da Pluggy) e nunca mais seria tocado — a sincronizacao pula o que ja
    existe, entao o lancamento ficava fora das Despesas e fora do saldo para sempre. Aqui muda SO
    o `status` (valor/data/descricao/categoria sao fatos, §50); `userEdited` nunca e sobrescrito e
    o saldo da conta sincronizada continua vindo da instituicao (§48).

    Devolve quantos lancamentos mudaram.
    """
    mudancas = 0
    for lancamento in lancamentos:
        external_id = str(lancamento.get("id") or "")
        if not external_id:
            continue
        alvo = STATUS_DA_TRANSACAO.get(str(lancamento.get("status") or "").upper(), "paid")
        row = db.execute(
            select(Transaction).where(
                Transaction.workspaceId == workspace_id,
                Transaction.externalId == external_id,
                Transaction.source == FONTE_OPENFINANCE,
            )
        ).scalars().first()
        if row is None or row.userEdited or row.status == alvo:
            continue
        row.status = alvo
        mudancas += 1
    if mudancas:
        db.flush()
    return mudancas
# 🔄 [FIM: ROTA - OPENFINANCE - RECONCILIAR STATUS]


# 🔄 [INÍCIO: ROTA - OPENFINANCE - SINCRONIZAR]
def _sincronizar(
    db: Session,
    conexao: OpenFinanceConnection,
    workspace_id: str,
    user_id: str | None,
) -> dict[str, Any]:
    """Traz contas, cartoes e lancamentos de UMA conexao (idempotente).

    Dono UNICO do trabalho: o endpoint `POST /connections/{id}/sync` (o usuario pede) e o
    WEBHOOK (a instituicao avisa em tempo real) chamam ESTA funcao — nao ha dois caminhos de
    importacao. Levanta `PluggyError` quando o provedor recusa; quem chama traduz em HTTP.

    Conta e cartao sao casados por `externalId` e cada lancamento guarda o id da Pluggy no
    `externalId`, entao rodar de novo atualiza saldo/ciclo sem duplicar o extrato. Os
    lancamentos importados **nao** ajustam saldo: quem manda no saldo de uma conta sincronizada
    e a instituicao (`conciliar`).
    """
    cliente = _cliente()
    try:
        item = cliente.get_item(conexao.itemId or "")
        contas = cliente.list_accounts(conexao.itemId or "")
    except PluggyError:
        conexao.status = "error"
        db.commit()
        raise

    conexao.status = status_da_conexao(item.get("status"))
    instituicao = _nome_da_instituicao(item) or conexao.institutionName
    categorias = _categorias(db, user_id)
    regras = regras_do_usuario(db, user_id)
    palavras = palavras_chave(db)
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
    candidatos: list[dict[str, Any]] = []
    pulados_total = 0
    status_atualizados = 0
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
            unicos, pulados = _preparar_lancamentos(
                db,
                lancamentos,
                workspace_id=workspace_id,
                account_id="",
                card_id=cartao.id,
                categorias=categorias,
                regras=regras,
                palavras=palavras,
                instituicao=instituicao,
            )
            candidatos.extend(unicos)
            pulados_total += pulados
            # §58: o que ja estava importado como "Pendente" passa a valer como realizado.
            status_atualizados += _reconciliar_status(db, workspace_id, lancamentos)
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
            # §51: o `balance` NAO entra: `conciliar` confere a foto NOVA contra a ancora
            # ANTERIOR + os lancamentos que o app registrou desde ela, e so entao grava.
            # E o que revela o furo (lancamento faltando ou duplicado) em vez de esconde-lo.
            # A ORGANIZACAO da conta (nome/instituicao/tipo/cor/icone/moeda) tambem nao entra: e do
            # USUARIO — o provedor CRIA, nunca reescreve (§50/§F3). Antes o `setattr` de todo o
            # mapeamento apagava um nome renomeado a cada sincronizacao.
            atualizar_do_provedor(conta_local, campos_conta)
            conciliar(db, conta_local, campos_conta["balance"], hoje)
            resumo["accountsUpdated"] += 1
        db.flush()
        account_ids.append(conta_local.id)
        unicos, pulados = _preparar_lancamentos(
            db,
            lancamentos,
            workspace_id=workspace_id,
            account_id=conta_local.id,
            card_id=None,
            categorias=categorias,
            regras=regras,
            palavras=palavras,
            instituicao=instituicao,
        )
        candidatos.extend(unicos)
        pulados_total += pulados
        # §58: o que ja estava importado como "Pendente" passa a valer como realizado.
        status_atualizados += _reconciliar_status(db, workspace_id, lancamentos)

    # §1/§52/§R4: o TRATAMENTO unico cria os lancamentos, pareia as duas pontas (§52) e deixa as
    # duvidas para a Conciliacao — o MESMO caminho do arquivo e do Mercado Pago. O saldo NAO e
    # ajustado aqui: quem manda no saldo de uma conta sincronizada e a instituicao (`conciliar`).
    hoje = date.today().isoformat()
    resultado = ingerir_candidatos(
        db,
        candidatos,
        workspace_id=workspace_id,
        arquivo=f"{instituicao or 'Open Finance'} — {hoje}",
        formato="Open Finance",
        source="openfinance",
        user_id=user_id,
        job_id=job_id,
        pulados=pulados_total,
        aplicar_saldo=False,
        conciliacao_cruzada_depois=True,
    )
    # SALDO DAS DUAS PONTAS (§47): DEBITA a ORIGEM e CREDITA o DESTINO (as duas podem ser contas do
    # usuario). A conta SINCRONIZADA nao e mexida quando e a origem: o saldo dela vem da instituicao
    # (`conciliar`, §48) e `adjust_account` ja a ignora. BLINDADO: falha aqui nao descarta o lote.
    try:
        acertar_contas_das_transferencias(db, resultado.criados)
        db.flush()
    except Exception:  # noqa: BLE001
        logger.exception(
            "Open Finance: falha ao acertar as contas das transferencias por regra."
        )
    resumo["transactionsCreated"] = len(resultado.criados)
    resumo["transactionsSkipped"] = resultado.pulados
    resumo["possible"] = resultado.possiveis
    if resultado.pareados:
        resumo["transfersPaired"] = resultado.pareados
    if status_atualizados:
        resumo["statusUpdated"] = status_atualizados

    conexao.accountIds = account_ids
    conexao.lastSyncAt = date.today().isoformat()
    db.commit()
    db.refresh(conexao)
    return {"connection": conexao.to_dict(), **resumo}


@router.post("/connections/{connection_id}/sync")
# 🔄 [FIM: ROTA - OPENFINANCE - SINCRONIZAR]
# 🔄 [INÍCIO: ROTA - OPENFINANCE - SYNC CONNECTION]
def sync_connection(
    connection_id: str,
    payload: dict[str, Any] = Body(default={}),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Traz contas, cartoes e lancamentos da instituicao para o workspace (o usuario pede).

    O trabalho mora em `_sincronizar` — o MESMO caminho que o webhook usa.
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

    try:
        return _sincronizar(db, conexao, workspace_id, user_id)
    except PluggyError as erro:
        logger.warning(
            "Open Finance: falha ao sincronizar a conexao %s: %s", connection_id, erro
        )
        raise HTTPException(502, str(erro)) from erro
# 🔄 [FIM: ROTA - OPENFINANCE - SYNC CONNECTION]


# 🔄 [INÍCIO: ROTA - OPENFINANCE - WORKSPACE DA CONEXAO]
def _workspace_da_conexao(db: Session, conexao: OpenFinanceConnection) -> str:
    """Workspace da conexao, deduzido das CONTAS que ela mesma ja criou.

    A conexao nao guarda workspace (quem escolhe e a tela, na hora de sincronizar). Para o
    aviso em TEMPO REAL, a pista e o `workspaceId` das contas criadas por ela: sem contas ainda
    nao ha o que importar, e o primeiro sync continua sendo pela tela (que escolhe o destino).
    """
    if not conexao.accountIds:
        return ""
    linha = db.execute(
        select(Account.workspaceId)
        .where(Account.id.in_(list(conexao.accountIds)))
        .limit(1)
    ).scalar()
    return str(linha or "")
# 🔄 [FIM: ROTA - OPENFINANCE - WORKSPACE DA CONEXAO]


# 🔄 [INÍCIO: ROTA - OPENFINANCE - SINCRONIZAR EM SEGUNDO PLANO]
def _sincronizar_em_segundo_plano(connection_id: str, workspace_id: str) -> None:
    """Sincroniza a conexao FORA do ciclo da requisicao (sessao propria).

    O provedor espera resposta RAPIDA do webhook (e reenvia quando falha); a coleta de
    contas/cartoes/lancamentos pode levar segundos. Por isso o webhook responde 200 na hora e o
    trabalho acontece aqui. Falha nao derruba o webhook — fica no log, e o proximo aviso (ou o
    botao Sincronizar) traz o que faltou.
    """
    if SessionLocal is None:
        return
    with SessionLocal() as db:
        conexao = db.get(OpenFinanceConnection, connection_id)
        if conexao is None:
            return
        try:
            _sincronizar(db, conexao, workspace_id, conexao.userId)
        except Exception as erro:  # noqa: BLE001 - aviso de terceiro nao pode virar 500
            db.rollback()
            logger.warning(
                "Open Finance: a sincronizacao em segundo plano falhou (%s): %s",
                connection_id,
                erro,
            )
            return
        gerenciador.publicar(
            conexao.userId,
            ["accounts", "cards", "transactions", "importJobs"],
            source="openfinance webhook",
        )


@router.delete("/connections/{connection_id}")
# 🔄 [FIM: ROTA - OPENFINANCE - SINCRONIZAR EM SEGUNDO PLANO]
# 🔄 [INÍCIO: ROTA - OPENFINANCE - DELETE CONNECTION]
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
# 🔄 [FIM: ROTA - OPENFINANCE - DELETE CONNECTION]
# 🔄 [INÍCIO: ROTA - OPENFINANCE - WEBHOOK]
def webhook(
    tarefas: BackgroundTasks,
    payload: dict[str, Any] = Body(...),
    secret: str = "",
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Eventos da Pluggy: item (criado/atualizado/com erro) e **transacoes**.

    Endpoint **publico**, entao trata o corpo como nao confiavel:

    - com `PLUGGY_WEBHOOK_SECRET` configurado, exige o mesmo valor em `?secret=` (a URL e
      montada por nos ao criar o connect token e tambem aplicada a itens existentes);
    - nunca cria nada a partir do corpo: usa o `itemId` apenas para **localizar** uma
      conexao que ja e nossa. Item desconhecido e ignorado, sem revelar nada.

    O webhook existe porque o `onSuccess` do widget nem sempre e chamado (a propria Pluggy
    avisa que alguns fluxos de autorizacao terminam depois, via webhook) — e, a partir dos
    eventos de TRANSACAO, e o que faz o extrato chegar **em tempo real**, sem o usuario clicar
    em Sincronizar. A importacao em si roda em segundo plano (ver `_sincronizar_em_segundo_plano`).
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

    # TEMPO REAL DAS TRANSACOES: a Pluggy avisa quando o item ganha/muda lancamentos
    # (`transactions/created`, `transactions/updated`, ...). O status ja foi atualizado acima e
    # a IMPORTACAO roda em segundo plano: o provedor espera resposta rapida (e reenvia quando
    # falha) e a coleta de contas/cartoes/lancamentos leva segundos.
    agendada = False
    if "transaction" in evento:
        workspace_id = _workspace_da_conexao(db, conexao)
        if workspace_id:
            tarefas.add_task(_sincronizar_em_segundo_plano, conexao.id, workspace_id)
            agendada = True

    db.commit()
    return {"ok": True, "queued": agendada}
# 🔄 [FIM: ROTA - OPENFINANCE - WEBHOOK]
# 🔄 [FIM: ROTA - OPENFINANCE]

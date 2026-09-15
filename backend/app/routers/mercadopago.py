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
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..domain.categorization import (
    FONTE_MERCADOPAGO,
    categoria_por_regra,
    registrar_aliases,
    regras_do_usuario,
)
from ..domain.mercadopago import (
    CATEGORIA_TRANSFERENCIA,
    categoria_por_nome,
    contrapartes_do_pagamento,
    direcao_do_pagamento,
    eh_transferencia_interna,
    external_id_do_pagamento,
    external_id_do_usuario,
    mapear_conta,
    nome_do_item,
    status_do_pagamento,
    transacoes_do_pagamento,
    valor_do_pagamento,
)
from ..domain.ignored import chaves_nao_duplicata, external_ids_ignorados
from ..domain.dates import today_iso
from ..domain.dedup import item_de_conciliacao, possiveis_entre_contas
from ..models import Account, Category, ImportJob, Transaction, Workspace
from ..security import CurrentUser, get_current_user, owned_workspace_ids
from ..services.mercadopago import MercadoPagoClient, MercadoPagoError, mercadopago_client
from ..services.realtime import gerenciador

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


# Teto da janela pedida pelo usuario: 10 anos. Existe para uma requisicao errada (ou um
# numero absurdo) nao varrer a conta inteira e estourar o limite de uso da API.
LIMITE_DE_DIAS = 3650


def _janela_de_dias(valor: Any) -> int:
    """Quantos dias de extrato buscar: o pedido do usuario, limitado ao teto.

    Sem valor valido, usa o padrao do servidor (`MERCADOPAGO_BEGIN_DAYS`) — antes essa janela
    era FIXA e um lancamento mais antigo simplesmente nao existia para o app.
    """
    try:
        dias = int(valor)
    except (TypeError, ValueError):
        return max(1, int(settings.mercadopago_begin_days))
    return max(1, min(dias, LIMITE_DE_DIAS))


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

    `beginDays` e a JANELA PADRAO da busca (o Mercado Pago so devolve pagamentos recentes
    quando nada mais e pedido): o frontend mostra o numero, para o usuario saber por que um
    lancamento antigo nao apareceu.
    """
    if not _liberado(user):
        return {"enabled": False, "configured": False, "isOwner": False}
    return {
        "enabled": True,
        "configured": settings.mercadopago_configured,
        "isOwner": True,
        "accountName": "Mercado Pago",
        "beginDays": max(1, int(settings.mercadopago_begin_days)),
    }


def _categorias(db: Session, user_id: str | None) -> list[dict[str, Any]]:
    """Categorias de receita/despesa do usuario (base do mapeamento de categoria)."""
    consulta = select(Category)
    if user_id is not None:
        consulta = consulta.where(Category.userId == user_id)
    return [linha.to_dict() for linha in db.execute(consulta).scalars().all()]


def _categoria_de_transferencia(
    db: Session, categorias: list[dict[str, Any]], dono_id: str | None
) -> str:
    """Id da categoria de transferencia, **criando-a na primeira vez** que for necessaria.

    E uma categoria NORMAL: o usuario pode renomea-la, reclassifica-la ou exclui-la depois. A
    ideia e marcar "isso e movimentacao entre contas minhas" sem inventar um tipo novo —
    se nao for transferencia de verdade, basta trocar a categoria no lancamento.

    `dono_id` e o id do usuario NO APP (nao o do Mercado Pago): a categoria precisa aparecer na
    lista dele, e o CRUD filtra por `userId`.
    """
    for item in categorias:
        if str(item.get("name")) == CATEGORIA_TRANSFERENCIA:
            return str(item.get("id") or "")

    nova = Category(
        id=_novo_id("cat"),
        userId=dono_id,
        name=CATEGORIA_TRANSFERENCIA,
        # Chave estavel (§48): recriada pelo sync, ela tambem tem de ser reconhecida pelo
        # heuristico de palavras-chave mesmo se o usuario renomear.
        categoryKey="transferencias",
        icon="switch",
        color="#64748b",
        type="both",
        subcategories=[],
    )
    db.add(nova)
    db.flush()
    registro = nova.to_dict()
    categorias.append(registro)
    return str(registro["id"])


def _importar_pagamentos(
    db: Session,
    pagamentos: list[dict[str, Any]],
    *,
    workspace_id: str,
    account_id: str,
    user_id: str,
    categorias: list[dict[str, Any]],
    regras: list[dict[str, Any]],
    dono_id: str | None,
    hoje: str,
    job_id: str,
) -> tuple[list[str], int, int]:
    """Insere so o que ainda nao existe (casando por `externalId`).

    Devolve `(ids_criados, pulados, ignorados)`. Pagamento recusado/cancelado/estornado fica
    de fora — nao aconteceu (ou foi desfeito) e sujaria o extrato. **Nao** chama
    `apply_effect`: o saldo da conta e recalculado pela propria sincronizacao (ver
    `_saldo_das_movimentacoes`).

    O que o usuario DESFEZ (`ignoredMovements`) fica de fora e e contado a parte
    (`ignorados`): e o que impede o extrato apagado de "voltar sozinho" na sincronizacao
    seguinte — e o resumo precisa dizer isso, em vez de chamar de "duplicado".

    Compra parcelada entra como um lancamento POR PARCELA (ver `transacoes_do_pagamento`).
    Quem ja tinha importado o formato antigo (a compra inteira num lancamento so) tem esse
    lancamento SUBSTITUIDO pelo conjunto de parcelas: sem isso, o extrato ficaria duplicado
    depois da mudanca.
    """
    existentes: dict[str, str] = {
        str(externo): str(identificador)
        for externo, identificador in db.execute(
            select(Transaction.externalId, Transaction.id).where(
                Transaction.workspaceId == workspace_id
            )
        ).all()
        if externo
    }
    desfeitos = external_ids_ignorados(db, workspace_id)

    criados: list[str] = []
    pulados = 0
    ignorados = 0
    for pagamento in pagamentos:
        if pagamento.get("id") in (None, ""):
            continue

        base_external_id = external_id_do_pagamento(pagamento)
        # Fonte da direcao/tipo: o status decidido pelo dominio (None = nao importar).
        if status_do_pagamento(pagamento.get("status")) is None:
            continue
        # Pagamento totalmente estornado tem valor liquido zero: nao e um lancamento.
        if valor_do_pagamento(pagamento) <= 0:
            continue

        # 1) Regra persistida do usuario: aprendida uma vez, vale para MP e Open Finance.
        tipo = direcao_do_pagamento(pagamento, user_id)
        contrapartes = contrapartes_do_pagamento(pagamento, user_id)
        category_id, regra_usada = categoria_por_regra(
            regras, contrapartes, tipo, FONTE_MERCADOPAGO
        )
        category_source = "rule" if category_id else ""
        if regra_usada is not None:
            # Aprende as variantes de legenda que casaram (§45): na proxima vez o match
            # deixa de depender da similaridade.
            registrar_aliases(db, regra_usada, contrapartes)

        if not category_id:
            # 2) Transferencia entre contas do usuario ganha a categoria propria (criada na
            #    hora); 3) o resto cai no mapeamento por palavra-chave.
            if eh_transferencia_interna(pagamento, user_id):
                category_id = _categoria_de_transferencia(db, categorias, dono_id)
            else:
                category_id = categoria_por_nome(
                    # O nome do estabelecimento (quando existe) categoriza melhor que a descricao.
                    nome_do_item(pagamento) or pagamento.get("description"),
                    tipo,
                    categorias,
                )
            category_source = "keyword"

        transacoes = transacoes_do_pagamento(
            pagamento,
            workspace_id=workspace_id,
            account_id=account_id,
            category_id=category_id,
            user_id=user_id,
            hoje=hoje,
            counterparties=contrapartes,
            category_source=category_source,
        )
        ids_externos = [str(item["externalId"]) for item in transacoes]

        # Tudo fora porque o usuario DESFEZ este movimento: nao e duplicata, e escolha dele.
        if all(chave in desfeitos for chave in ids_externos):
            ignorados += 1
            continue

        # Ja esta tudo no extrato: nada a fazer.
        if all(chave in existentes or chave in desfeitos for chave in ids_externos):
            pulados += 1
            continue

        # Formato ANTIGO: a compra parcelada entrou inteira num lancamento unico. Substitui
        # pelo conjunto de parcelas (a soma continua igual, muda so a distribuicao no tempo).
        if len(transacoes) > 1 and base_external_id in existentes:
            antigo = db.get(Transaction, existentes.pop(base_external_id))
            if antigo is not None:
                db.delete(antigo)

        for item in transacoes:
            chave = str(item["externalId"])
            if chave in existentes or chave in desfeitos:
                continue
            identificador = _novo_id("t")
            db.add(Transaction(id=identificador, importJobId=job_id, **item))
            existentes[chave] = identificador
            criados.append(identificador)

    return criados, pulados, ignorados


def _saldo_das_movimentacoes(db: Session, account_id: str) -> float:
    """Saldo da conta somando as movimentacoes JA REALIZADAS (receitas menos despesas).

    O Mercado Pago nao expoe o saldo da carteira por API publica (o endpoint de conta e
    recusado), entao o saldo mostrado e o resultado das movimentacoes que estao no app.
    Recalcular do zero mantem o valor estavel mesmo rodando a sincronizacao de novo.

    Entram apenas as PAGAS: pendente/atrasado ainda nao saiu da carteira — e, com o
    parcelamento, isso e o que separa "parcela que ja venceu" de "parcela futura".

    Transferencia entre contas do proprio usuario (§47) conta pelos DOIS lados: se a conta
    e a ORIGEM, o valor sai; se e o DESTINO, entra. Sem isso, uma carga de carteira ficaria
    negativa no extrato (o dinheiro entrou e o saldo cairia).
    """
    linhas = db.execute(
        select(Transaction).where(
            or_(Transaction.accountId == account_id, Transaction.toAccountId == account_id)
        )
    ).scalars().all()
    total = 0.0
    for linha in linhas:
        if linha.status != "paid":
            continue
        valor = float(linha.amount or 0)
        if linha.type == "income":
            total += valor
        elif linha.type == "expense":
            total -= valor
        elif linha.type == "transfer":
            total += valor if linha.toAccountId == account_id else -valor
    return round(total, 2)


@router.post("/sync")
def sync(
    payload: dict[str, Any] = Body(default={}),
    db: Session = Depends(get_db),
    user: CurrentUser | None = Depends(require_mercadopago_owner),
) -> dict[str, Any]:
    """Traz as movimentacoes da conta do Mercado Pago para o workspace.

    A fonte e `/v1/payments/search`. Idempotente: a conta e casada por `externalId`
    (`mp:<user_id>`) e cada pagamento vira um lancamento com `externalId` `mp-<id>`, entao
    rodar de novo nao duplica o extrato. O saldo da conta e recalculado a partir dos
    lancamentos importados (a API nao expoe o saldo).

    `days` (opcional) e a janela de busca em dias: sem ele vale `MERCADOPAGO_BEGIN_DAYS`.
    Existe porque a API so devolve um intervalo por vez — quem quer o historico mais antigo
    pede uma janela maior em vez de achar que "faltam lancamentos".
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

    hoje = date.today()
    janela = _janela_de_dias(payload.get("days"))
    inicio = (hoje - timedelta(days=janela)).isoformat()
    pagamentos = _mp(cliente.list_payments, provedor_user_id, inicio, hoje.isoformat())

    external_id = external_id_do_usuario(provedor_user_id)
    conta = db.execute(
        select(Account).where(Account.externalId == external_id)
    ).scalars().first()

    campos_conta = mapear_conta(provedor_user_id, workspace_id)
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

    # O lote e criado ANTES da importacao para que cada lancamento ja saia com o
    # `importJobId` (§46) — e a Conciliação passa a enxergar o que veio do Mercado Pago.
    job_id = _novo_id("job")
    criados, pulados, ignorados = _importar_pagamentos(
        db,
        pagamentos,
        workspace_id=workspace_id,
        account_id=conta.id,
        user_id=provedor_user_id,
        categorias=_categorias(db, user_id),
        regras=regras_do_usuario(db, user_id),
        dono_id=user_id,
        hoje=hoje.isoformat(),
        job_id=job_id,
    )

    # O saldo da conta e a soma das movimentacoes importadas (a API nao devolve o saldo da
    # carteira). Recalcular do zero a cada sync evita acumular diferenca ao repetir.
    db.flush()
    conta.balance = _saldo_das_movimentacoes(db, conta.id)

    # §R4: o que acabou de entrar e comparado com o que ja existe em OUTRAS contas (MP x banco).
    # As duvidas vao para o lote e aparecem na Conciliacao; nada e decidido sozinho.
    possiveis: list[tuple[dict[str, Any], dict[str, str]]] = []
    if criados:
        base = [
            row.to_dict()
            for row in db.execute(
                select(Transaction).where(Transaction.workspaceId == workspace_id)
            ).scalars().all()
        ]
        novas = [
            row.to_dict()
            for row in (
                db.get(Transaction, identificador) for identificador in criados
            )
            if row is not None
        ]
        possiveis = possiveis_entre_contas(
            novas, base, ignorados=frozenset(chaves_nao_duplicata(db, workspace_id))
        )

    # Registra a sincronizacao no HISTORICO de importacoes (mesma tela do extrato): assim o
    # dono ve o que veio e pode desfazer o lote.
    if criados or pulados or ignorados or possiveis:
        data_hoje = hoje.isoformat()
        db.add(
            ImportJob(
                id=job_id,
                workspaceId=workspace_id,
                file=f"Mercado Pago — {data_hoje}",
                format="Mercado Pago",
                date=data_hoje,
                found=len(criados) + pulados + ignorados,
                imported=len(criados),
                duplicates=pulados + ignorados,
                errors=0,
                possible=len(possiveis),
                possibleItems=[item_de_conciliacao(dict(item)) for item, _ in possiveis],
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
        "transactionsIgnored": ignorados,
        # Janela usada nesta busca (o usuario ve o que foi pedido ao provedor).
        "days": janela,
    }


@router.post("/webhook")
def webhook(
    payload: dict[str, Any] = Body(...),
    secret: str = "",
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Notificacao do Mercado Pago (pagamento criado/atualizado) — atualizacao em tempo real.

    Endpoint **publico**, entao o corpo e tratado como NAO confiavel: nada e criado a partir
    dele. O id recebido serve apenas para BUSCAR o pagamento na API (com as nossas
    credenciais) e, se ele pertencer a uma conta que ja sincronizamos, o lancamento entra (ou
    e ignorado, se ja existe) na hora.

    Com `MERCADOPAGO_WEBHOOK_SECRET` configurado, exige o mesmo valor em `?secret=` — a URL e
    registrada por nos no painel do Mercado Pago (*Webhooks > Pagamentos*):

        https://<sua-api>/api/mercadopago/webhook?secret=<SEGREDO>
    """
    if not settings.mercadopago_enabled:
        raise HTTPException(404, "Nao encontrado.")
    if settings.mercadopago_webhook_secret and secret != settings.mercadopago_webhook_secret:
        raise HTTPException(401, "Webhook sem segredo valido.")

    raw_id = (payload.get("data") or {}).get("id") if isinstance(payload.get("data"), dict) else None
    payment_id = str(raw_id or payload.get("id") or "").strip()
    if not payment_id:
        return {"ignored": True}

    cliente = _cliente()
    perfil = _mp(cliente.get_user)
    provedor_user_id = str(perfil.get("id") or "").strip()
    if not provedor_user_id:
        return {"ignored": True}

    conta = db.execute(
        select(Account).where(Account.externalId == external_id_do_usuario(provedor_user_id))
    ).scalars().first()
    if conta is None:
        return {"ignored": True}  # nunca sincronizou: o sync inicial cria a conta

    workspace = db.get(Workspace, conta.workspaceId) if conta.workspaceId else None
    dono_id = workspace.userId if workspace else None

    pagamento = _mp(cliente.get_payment, payment_id)
    # O lote tambem e criado aqui (§46): sem ele o lancamento ficaria com um `importJobId`
    # orfao — e a Conciliação nao teria como rastrear/desfazer o que chegou por webhook.
    job_id = _novo_id("job")
    criados, pulados, ignorados = _importar_pagamentos(
        db,
        [pagamento],
        workspace_id=conta.workspaceId or "",
        account_id=conta.id,
        user_id=provedor_user_id,
        categorias=_categorias(db, dono_id),
        regras=regras_do_usuario(db, dono_id),
        dono_id=dono_id,
        hoje=today_iso(),
        job_id=job_id,
    )

    if criados:
        data_hoje = today_iso()
        db.add(
            ImportJob(
                id=job_id,
                workspaceId=conta.workspaceId or "",
                file=f"Mercado Pago (tempo real) — {data_hoje}",
                format="Mercado Pago",
                date=data_hoje,
                found=len(criados),
                imported=len(criados),
                duplicates=pulados + ignorados,
                errors=0,
                possible=0,
                transactionIds=criados,
            )
        )

    db.flush()
    conta.balance = _saldo_das_movimentacoes(db, conta.id)
    db.commit()
    # O endpoint publico nao tem usuario logado, entao avisa POR CONTA PROPRIA para o dono da
    # conta sincronizada (o middleware pula este caminho: veja CAMINHOS_QUE_PUBLICAM_SOZINHOS).
    gerenciador.publicar(
        dono_id,
        ["accounts", "cards", "transactions", "importJobs"],
        source="mercadopago webhook",
    )
    return {"ok": True, "imported": len(criados), "skipped": pulados, "ignored": ignorados}

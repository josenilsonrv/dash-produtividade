# 🔄 [INÍCIO: ROTA - MERCADOPAGO]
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
from datetime import date, datetime, timedelta, timezone
from typing import Annotated, Any
from uuid import uuid4

from fastapi import APIRouter, Body, Depends, HTTPException
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..domain.accounts import atualizar_do_provedor
from ..domain.balances import (
    acertar_contas_das_transferencias,
    saldo_das_movimentacoes,
    tem_saldo_inicial,
)
from ..domain.categorization import (
    FONTE_MERCADOPAGO,
    aplicar_regra_de_transferencia,
    categoria_por_regra,
    marcar_concluido_pela_regra,
    registrar_aliases,
    regras_do_usuario,
)
from ..domain.mercadopago import (
    CATEGORIA_TRANSFERENCIA,
    contrapartes_do_pagamento,
    data_iso_para_date,
    data_iso_para_ocorrencia,
    direcao_do_pagamento,
    eh_transferencia_interna,
    external_id_do_pagamento,
    external_id_do_usuario,
    instante_do_pagamento,
    mapear_conta,
    nome_do_item,
    parcelas_do_pagamento,
    status_do_pagamento,
    transacoes_do_pagamento,
    valor_do_pagamento,
    virar_transferencia_de_pote,
)
from ..domain.ignored import external_ids_ignorados
from ..domain.dates import today_iso
from ..domain.ingest import ingerir_candidatos, montar_import_job
from ..domain.naming import categoria_por_palavra_chave, palavras_chave
from ..models import Account, Category, IgnoredMovement, Transaction, Workspace
from ..security import (
    CurrentUser,
    get_current_user,
    owned_workspace_ids,
)
from ..services.mercadopago import (
    MercadoPagoClient,
    MercadoPagoError,
    mercadopago_client,
    registrar_aviso,
    ultimo_aviso,
)
from ..services.realtime import gerenciador

router = APIRouter(prefix="/api/mercadopago", tags=["mercadopago"])

logger = logging.getLogger(__name__)


# 🔄 [INÍCIO: ROTA - MERCADOPAGO - NOVO ID]
def _novo_id(prefixo: str) -> str:
    """Id local para registros criados pela sincronizacao (o id do provedor vai em `externalId`)."""
    return f"{prefixo}_{uuid4().hex[:20]}"
# 🔄 [FIM: ROTA - MERCADOPAGO - NOVO ID]


# 🔄 [INÍCIO: ROTA - MERCADOPAGO - LIBERADO]
def _liberado(user: CurrentUser | None) -> bool:
    """A identidade pode usar a funcao? (depende de estar ligada, configurada e ser o dono)."""
    return settings.is_mercadopago_owner(
        user.id if user else None,
        user.email if user else None,
    )
# 🔄 [FIM: ROTA - MERCADOPAGO - LIBERADO]


# 🔄 [INÍCIO: ROTA - MERCADOPAGO - REQUIRE MERCADOPAGO OWNER]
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
# 🔄 [FIM: ROTA - MERCADOPAGO - REQUIRE MERCADOPAGO OWNER]


# 🔄 [INÍCIO: ROTA - MERCADOPAGO - WORKSPACE DO DONO]
def _workspace_do_dono(db: Session) -> str:
    """Workspace do dono configurado — quando da para resolver SEM ambiguidade.

    O webhook e publico e nao tem usuario logado: para criar a conta sozinho ele precisa saber
    ONDE. Isso so acontece com `MERCADOPAGO_OWNER_USER_IDS` preenchido (o `sub` do Supabase, o
    identificador estavel recomendado em producao) e **exatamente um** workspace para esses ids.

    Sem isso devolve `""` e o webhook segue ignorando — a conta e criada pela acao "Importar do
    Mercado Pago" — em vez de adivinhar o destino a partir de uma chamada anonima.
    """
    donos = settings.mercadopago_owner_user_id_list
    if not donos:
        return ""
    linhas = db.execute(select(Workspace.id).where(Workspace.userId.in_(donos))).scalars().all()
    return str(linhas[0]) if len(linhas) == 1 else ""
# 🔄 [FIM: ROTA - MERCADOPAGO - WORKSPACE DO DONO]


# 🔄 [INÍCIO: ROTA - MERCADOPAGO - CLIENTE]
def _cliente() -> MercadoPagoClient:
    try:
        return mercadopago_client()
    except MercadoPagoError as erro:
        raise HTTPException(503, str(erro)) from erro


# Teto da janela pedida pelo usuario: 10 anos. Existe para uma requisicao errada (ou um
# numero absurdo) nao varrer a conta inteira e estourar o limite de uso da API.
LIMITE_DE_DIAS = 3650
# 🔄 [FIM: ROTA - MERCADOPAGO - CLIENTE]


# 🔄 [INÍCIO: ROTA - MERCADOPAGO - JANELA DE DIAS]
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


# Teto da janela em HORAS: cobre o mesmo alcance, para as buscas CURTAS ("ultima hora").
LIMITE_DE_HORAS = LIMITE_DE_DIAS * 24
# 🔄 [FIM: ROTA - MERCADOPAGO - JANELA DE DIAS]


# 🔄 [INÍCIO: ROTA - MERCADOPAGO - JANELA DE HORAS]
def _janela_de_horas(valor: Any) -> int | None:
    """Quantas horas para tras buscar — `None` quando o pedido NAO usa janela em horas.

    Existe para a busca curta ("ultima hora" / "ultimo dia" = 24h): conferir algo que acabou de
    cair sem varrer 90 dias. No servidor, `hours` tem prioridade sobre `days`.
    """
    try:
        horas = int(valor)
    except (TypeError, ValueError):
        return None
    return max(1, min(horas, LIMITE_DE_HORAS))
# 🔄 [FIM: ROTA - MERCADOPAGO - JANELA DE HORAS]


# 🔄 [INÍCIO: ROTA - MERCADOPAGO - JANELA DE PAGINAS]
# Teto de PAGINAS da busca de pagamentos. Cada pagina traz `TAMANHO_DA_PAGINA` (50) registros — o
# mesmo tamanho que o cliente usa. Antes o cliente parava em 10 paginas (500 pagamentos): numa
# janela de meses a busca travava no 500o (a ordenacao e do mais NOVO para o mais ANTIGO) e o que
# era mais antigo simplesmente nao vinha. Agora o teto acompanha a janela pedida, com um piso
# (janela curta) e um teto duro (uma requisicao errada nao varre a conta inteira).
LIMITE_DE_PAGINAS = 400


def _limite_de_paginas(janela_em_dias: int) -> int:
    """Paginas a pedir a API: cresce com a janela, entre um piso e um teto duro.

    Cada pagina cobre `TAMANHO_DA_PAGINA` pagamentos e o cliente para sozinho quando a pagina vem
    incompleta, entao o teto e so uma rede de seguranca — na pratica a busca termina antes.
    `janela_em_dias` = 0 nas buscas CURTAS (horas): ali o piso (10) ja basta.
    """
    return max(10, min(LIMITE_DE_PAGINAS, max(1, int(janela_em_dias))))
# 🔄 [FIM: ROTA - MERCADOPAGO - JANELA DE PAGINAS]


# 🔄 [INÍCIO: ROTA - MERCADOPAGO - MP]
def _mp(chamada: Any, *args: Any, **kwargs: Any) -> Any:
    """Executa uma chamada do Mercado Pago traduzindo falha em `502` com a mensagem real."""
    try:
        return chamada(*args, **kwargs)
    except MercadoPagoError as erro:
        logger.warning("Mercado Pago: a chamada falhou (%s): %s", chamada, erro)
        raise HTTPException(502, str(erro)) from erro


@router.get("/status")
# 🔄 [FIM: ROTA - MERCADOPAGO - MP]
# 🔄 [INÍCIO: ROTA - MERCADOPAGO - STATUS]
def status(user: CurrentUser | None = Depends(get_current_user)) -> dict[str, Any]:
    """Estado da integracao para o usuario atual (decide se o card aparece na tela).

    Nao revela configuracao para quem nao e o dono: fora disso responde apenas
    `{enabled: false, configured: false, isOwner: false}`.

    `beginDays` e a JANELA PADRAO da busca (o Mercado Pago so devolve pagamentos recentes
    quando nada mais e pedido): o frontend mostra o numero, para o usuario saber por que um
    lancamento antigo nao apareceu.

    `webhookConfigured`/`lastWebhookAt` sao o diagnostico do TEMPO REAL: dizem se o aviso esta
    configurado e quando foi o ultimo aceito — e como a tela mostra "Tempo real ativo" com fato.
    """
    if not _liberado(user):
        return {"enabled": False, "configured": False, "isOwner": False}
    return {
        "enabled": True,
        "configured": settings.mercadopago_configured,
        "isOwner": True,
        "accountName": "Mercado Pago",
        "beginDays": max(1, int(settings.mercadopago_begin_days)),
        "webhookConfigured": bool(settings.mercadopago_webhook_secret.strip()),
        "lastWebhookAt": ultimo_aviso.em,
        "lastWebhookResult": ultimo_aviso.resultado,
    }
# 🔄 [FIM: ROTA - MERCADOPAGO - STATUS]


# 🔄 [INÍCIO: ROTA - MERCADOPAGO - CATEGORIAS]
def _categorias(db: Session, user_id: str | None) -> list[dict[str, Any]]:
    """Categorias de receita/despesa do usuario (base do mapeamento de categoria)."""
    consulta = select(Category)
    if user_id is not None:
        consulta = consulta.where(Category.userId == user_id)
    return [linha.to_dict() for linha in db.execute(consulta).scalars().all()]
# 🔄 [FIM: ROTA - MERCADOPAGO - CATEGORIAS]


# 🔄 [INÍCIO: ROTA - MERCADOPAGO - CATEGORIA DE TRANSFERENCIA]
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
# 🔄 [FIM: ROTA - MERCADOPAGO - CATEGORIA DE TRANSFERENCIA]


# 🔄 [INÍCIO: ROTA - MERCADOPAGO - PREPARAR PAGAMENTOS]
def _preparar_pagamentos(
    db: Session,
    pagamentos: list[dict[str, Any]],
    *,
    workspace_id: str,
    account_id: str,
    user_id: str,
    categorias: list[dict[str, Any]],
    regras: list[dict[str, Any]],
    palavras: list[dict[str, Any]],
    dono_id: str | None,
    hoje: str,
    conta_pote_id: str = "",
) -> tuple[list[dict[str, Any]], int, int, list[str]]:
    """COLETA do Mercado Pago: devolve os CANDIDATOS e o que ja existia (nao grava nada).

    Devolve `(candidatos, pulados, ignorados, remover)`. Pagamento recusado/cancelado/estornado
    fica de fora — nao aconteceu e sujaria o extrato. Quem GRAVA e o tratamento comum
    (`ingerir_candidatos`), o mesmo do arquivo e do Open Finance.

    O que o usuario DESFEZ (`ignoredMovements`) fica de fora e e contado a parte (`ignorados`):
    e o que impede o extrato apagado de "voltar sozinho" — e nao e duplicata, e escolha dele.

    Compra parcelada entra como um lancamento POR PARCELA (ver `transacoes_do_pagamento`); quem
    ja tinha o formato ANTIGO (a compra inteira num lancamento so) tem esse lancamento
    SUBSTITUIDO pelas parcelas — o id antigo vai em `remover`.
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

    candidatos: list[dict[str, Any]] = []
    remover: list[str] = []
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
            #    hora); 3) o resto cai no mapeamento por palavra-chave e, sem casar, na
            #    primeira do tipo.
            # O nome do estabelecimento (quando existe) categoriza melhor que a descricao.
            texto_da_categoria = nome_do_item(pagamento) or pagamento.get("description")
            if eh_transferencia_interna(pagamento, user_id):
                category_id = _categoria_de_transferencia(db, categorias, dono_id)
                # §46: nao foi palavra-chave nem fallback — foi o app IDENTIFICANDO uma
                # transferencia entre contas proprias. O rastro diz exatamente isso.
                category_source = "detected"
            else:
                # §64: so a PALAVRA-CHAVE categoriza. Sem casar, o lancamento entra SEM CATEGORIA —
                # o "primeira do tipo" (chute final) deixou de existir. E' o que o deixa visivel no
                # filtro "Nao categorizadas" da tela de Transacoes para o usuario ensinar a REGRA
                # (§45). A transferencia interna (acima) continua sendo identificada pelo app.
                palavra = categoria_por_palavra_chave(
                    palavras, texto_da_categoria, tipo, categorias
                )
                if palavra:
                    category_id = palavra
                    category_source = "keyword"
                else:
                    category_id = ""
                    category_source = ""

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
        # §47: a regra de TRANSFERENCIA nao so decide a categoria — ela entrega o TIPO e a conta de
        # DESTINO. O provedor monta o lancamento com a direcao dele (`expense`/`income`) e
        # `toAccountId` vazio; aqui o par ensinado e aplicado, inclusive nas parcelas. Sem isto o
        # candidato chegava com `categoryId`/`categorySource` e o `categorizar` nem rodava.
        if regra_usada is not None:
            for item in transacoes:
                aplicar_regra_de_transferencia(item, regra_usada)
                # §44/§45: regra completa -> o lancamento nasce CONCLUIDO (nao volta a Triagem).
                marcar_concluido_pela_regra(item, de_fora=True)
        # §60: movimentacao de POTE com a conta do cofrinho conhecida -> transferencia das DUAS
        # pontas (aporte `saldo -> pote` / resgate `pote -> saldo`). Vem DEPOIS da regra: a escolha
        # explicita do pote manda. Sem `conta_pote_id`, segue a ponta unica de antes.
        if conta_pote_id:
            for item in transacoes:
                virar_transferencia_de_pote(item, pagamento, conta_pote_id)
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
            remover.append(existentes.pop(base_external_id))

        for item in transacoes:
            chave = str(item["externalId"])
            if chave in existentes or chave in desfeitos:
                continue
            candidatos.append(item)
            existentes[chave] = ""  # ja "reservado" neste lote

    return candidatos, pulados, ignorados, remover
# 🔄 [FIM: ROTA - MERCADOPAGO - PREPARAR PAGAMENTOS]


# 🔄 [INÍCIO: ROTA - MERCADOPAGO - EXTERNAL IDS DO PAGAMENTO]
def _external_ids_do_pagamento(pagamento: dict[str, Any]) -> list[str]:
    """Todos os `externalId` que um pagamento gera (um por parcela, quando parcelado)."""
    base = external_id_do_pagamento(pagamento)
    parcelas = parcelas_do_pagamento(
        pagamento, data_iso_para_date(instante_do_pagamento(pagamento))
    )
    if not parcelas:
        return [base]
    return [f"{base}-{parcela['numero']}" for parcela in parcelas]
# 🔄 [FIM: ROTA - MERCADOPAGO - EXTERNAL IDS DO PAGAMENTO]


# 🔄 [INÍCIO: ROTA - MERCADOPAGO - RESTAURAR DESFEITOS]
def _restaurar_desfeitos(
    db: Session, pagamentos: list[dict[str, Any]], workspace_id: str
) -> int:
    """Apaga os `ignoredMovements` dos pagamentos desta janela — a acao "trazer de volta".

    E o UNICO caminho que reverte o "o desfazer prevalece": sem isso, o que o usuario desfez
    fica bloqueado para sempre (o provedor continua mandando e nos pulamos de proposito).

    Roda apenas quando o usuario PEDE (`trazerDeVolta` no corpo do `/sync`): a importacao, por
    padrao, mantem o comportamento seguro de nao ressuscitar o que foi apagado. O `workspaceId`
    entra no filtro: a recusa e do workspace, e apagar a de outro dono mexeria na sincronizacao
    dele sem que este tenha pedido nada.
    """
    ids = [
        identificador
        for pagamento in pagamentos
        for identificador in _external_ids_do_pagamento(pagamento)
    ]
    if not ids:
        return 0

    removidos = (
        db.execute(
            delete(IgnoredMovement).where(
                IgnoredMovement.workspaceId == workspace_id,
                IgnoredMovement.source == "mercadopago",
                IgnoredMovement.externalId.in_(ids),
                IgnoredMovement.kind == "undone",
            )
        ).rowcount
        or 0
    )
    db.flush()
    return removidos
# 🔄 [FIM: ROTA - MERCADOPAGO - RESTAURAR DESFEITOS]


# 🔄 [INÍCIO: ROTA - MERCADOPAGO - PREENCHER OCORRENCIAS]
def _preencher_ocorrencias(
    db: Session, pagamentos: list[dict[str, Any]], workspace_id: str
) -> None:
    """Preenche `occurredAt` dos lancamentos existentes a partir dos pagamentos do provedor.

    Casa por `externalId` (a MESMA identidade que o dedup usa) e so preenche o que esta **vazio** —
    nunca sobrescreve. E assim que a acao "Importar do Mercado Pago" conserta a hora dos
    lancamentos gravados antes deste campo existir. Pagamento sem hora no provedor nao mexe em
    nada; as parcelas compartilham o instante da compra.
    """
    instantes: dict[str, str] = {}
    for pagamento in pagamentos:
        instante = instante_do_pagamento(pagamento)
        if not instante:
            continue
        for identificador in _external_ids_do_pagamento(pagamento):
            instantes[identificador] = instante
    if not instantes:
        return

    linhas = db.execute(
        select(Transaction).where(
            Transaction.workspaceId == workspace_id,
            Transaction.externalId.in_(list(instantes)),
        )
    ).scalars().all()
    for row in linhas:
        if not str(row.occurredAt or "").strip():
            row.occurredAt = instantes[str(row.externalId)]
# 🔄 [FIM: ROTA - MERCADOPAGO - PREENCHER OCORRENCIAS]


# 🔄 [INÍCIO: ROTA - MERCADOPAGO - STATUS ALVO DO PAGAMENTO]
def _status_alvo_do_pagamento(pagamento: dict[str, Any], hoje: str) -> dict[str, str]:
    """`externalId` -> status que CADA lancamento deve ter, segundo o provedor.

    Espelha a regra da CRIACAO (`transacoes_do_pagamento`), que e o que mantem a paridade com o
    que ja foi importado:

    - o que o provedor nao permite importar (recusado/cancelado/estornado) ou o estorno TOTAL
      (valor liquido zero) -> `cancelled`;
    - pagamento **PARCELADO** -> a regra e por PARCELA: a vencida e `paid` e a que ainda nao
      venceu continua `pending` (a compra esta aprovada, mas o dinheiro daquela parcela ainda
      nao saiu — adiantar isso inflaria o saldo e apagaria os Parcelamentos Futuros);
    - pagamento simples -> **PAGO** (§58): o que veio do provedor entra como realizado, mesmo que o
      provedor ainda marque `pending`/`authorized` (a captura nao segura a contabilizacao).
    """
    base = external_id_do_pagamento(pagamento)
    ids = _external_ids_do_pagamento(pagamento)

    if status_do_pagamento(pagamento.get("status")) is None or valor_do_pagamento(pagamento) <= 0:
        return {chave: "cancelled" for chave in ids}

    parcelas = parcelas_do_pagamento(
        pagamento, data_iso_para_date(instante_do_pagamento(pagamento))
    )
    if not parcelas:
        return {base: status_do_pagamento(pagamento.get("status")) or "paid"}

    return {
        f"{base}-{parcela['numero']}": ("paid" if parcela["data"] <= hoje else "pending")
        for parcela in parcelas
    }
# 🔄 [FIM: ROTA - MERCADOPAGO - STATUS ALVO DO PAGAMENTO]


# 🔄 [INÍCIO: ROTA - MERCADOPAGO - SINCRONIZAR STATUS]
def _sincronizar_status(
    db: Session, pagamentos: list[dict[str, Any]], workspace_id: str
) -> int:
    """Reconcilia o `status` dos lancamentos JA importados com o que o provedor diz agora.

    O status do Mercado Pago MUDA depois da importacao: um pagamento no cartao de debito nasce
    `authorized` (`pending_capture`) e so vira `approved` na CAPTURA; um estorno vira
    `refunded`/`charged_back`. Antes disto o lancamento ficava "Pendente" para sempre — fora do
    Total (que conta o REALIZADO, §3) e fora do saldo.

    Decisoes desta reconciliacao:
    - casa por `externalId` (`mp-<id>`, um por parcela) e **so** em linhas `source="mercadopago"`:
      lancamento manual ou importado por arquivo nunca e tocado;
    - muda **apenas** o `status` (valor/data/descricao/categoria sao fatos e nao se reescrevem);
    - status nao importavel no provedor (`rejected`/`cancelled`/`refunded`/`charged_back`/
      `in_mediation`) ou valor liquido ZERO (estorno total) -> `cancelled`;
    - atualiza mesma em linha CONCILIADA (`reconciled`): conciliar e CONFERIR, nao editar;
    - NAO sobrescreve o que o usuario ASSUMIU (`userEdited`): corrigir o titulo, a categoria ou a
      PROPRIA SITUACAO e decisao dele (§50) — a marca e o que impede o provedor de desfazer a
      escolha. Sem esta trava, uma correcao manual de "pendente -> pago" voltaria atras no
      proximo sync;
    - devolve quantos lancamentos mudaram; quem chama RECALCULA o saldo (o valor passa a contar
      ou deixa de contar) logo depois.
    """
    mudancas = 0
    hoje = today_iso()
    for pagamento in pagamentos:
        for identificador, alvo in _status_alvo_do_pagamento(pagamento, hoje).items():
            row = db.execute(
                select(Transaction).where(
                    Transaction.workspaceId == workspace_id,
                    Transaction.externalId == identificador,
                    Transaction.source == FONTE_MERCADOPAGO,
                )
            ).scalars().first()
            if row is None or row.userEdited or row.status == alvo:
                continue
            row.status = alvo
            mudancas += 1
    if mudancas:
        db.flush()
    return mudancas


@router.post("/sync")
# 🔄 [FIM: ROTA - MERCADOPAGO - SINCRONIZAR STATUS]
# 🔄 [INÍCIO: ROTA - MERCADOPAGO - SYNC]
def sync(
    payload: dict[str, Any] = Body(default={}),
    db: Session = Depends(get_db),
    user: CurrentUser | None = Depends(require_mercadopago_owner),
) -> dict[str, Any]:
    """Acao "Importar do Mercado Pago" (o dono pede).

    Resolve o workspace e delega para `importar_do_provedor`, o **unico** caminho de importacao
    do provedor (o PULL periodico que existia para o cron foi removido — veja `docs/operacao.md`
    §8: um Pix recebido direto na carteira nao gera webhook e chega por esta acao).

    `trazerDeVolta` (opcional) refaz o que o usuario DESFEZ: sem ele, os `externalId` que
    passaram pelo "Desfazer" continuam sendo pulados (o desfazer prevalece).
    """
    user_id = user.id if user else None
    workspace_id = str(payload.get("workspaceId") or "").strip()
    if not workspace_id and user_id:
        workspace_id = (owned_workspace_ids(db, user_id) or [""])[0]
    if not workspace_id:
        raise HTTPException(422, "Informe o workspace que recebera os dados.")
    if user_id is not None and workspace_id not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, "Workspace nao pertence ao usuario.")

    horas = _janela_de_horas(payload.get("hours"))

    # §60: conta do POTE (cofrinho). Quando informada, a movimentacao de pote do provedor vira
    # TRANSFERENCIA das DUAS pontas (aporte/resgate). Precisa ser uma conta do MESMO workspace.
    conta_pote_id = str(payload.get("contaPoteId") or "").strip()
    if conta_pote_id:
        destino = db.get(Account, conta_pote_id)
        if destino is None or str(destino.workspaceId) != workspace_id:
            raise HTTPException(422, "A conta do pote informada nao pertence a este workspace.")

    return importar_do_provedor(
        db,
        workspace_id=workspace_id,
        dono_id=user_id,
        horas=horas,
        dias=None if horas is not None else _janela_de_dias(payload.get("days")),
        # So a acao MANUAL pede: e o que traz de volta o que foi desfeito.
        trazer_de_volta=bool(payload.get("trazerDeVolta")),
        conta_pote_id=conta_pote_id,
    )
# 🔄 [FIM: ROTA - MERCADOPAGO - SYNC]


# 🔄 [INÍCIO: ROTA - MERCADOPAGO - IMPORTAR DO PROVEDOR]
def importar_do_provedor(
    db: Session,
    *,
    workspace_id: str,
    dono_id: str | None,
    horas: int | None,
    dias: int | None,
    trazer_de_volta: bool = False,
    conta_pote_id: str = "",
) -> dict[str, Any]:
    """Nucleo da importacao: busca no provedor, cria/atualiza a conta, ingere e resume.

    `horas` tem PRIORIDADE sobre `dias` (a janela curta usa o instante exato).

    `trazer_de_volta` e ligado SO pela acao manual ("Importar do Mercado Pago" com a opcao de
    refazer): sem ele, mantemos o comportamento seguro de nao ressuscitar o que o usuario apagou.
    """
    # `dono_id` e o usuario do app (dono): decide categorias, regras e a posse da conta.
    user_id = dono_id
    cliente = _cliente()
    perfil = _mp(cliente.get_user)
    provedor_user_id = str(perfil.get("id") or "").strip()
    if not provedor_user_id:
        raise HTTPException(502, "O Mercado Pago nao devolveu o id do usuario.")

    hoje = date.today()
    if horas is not None:
        # Fuso fixo em UTC-3 (o site e o Brasil/MLB), o mesmo que `formato_data` usa no cliente.
        agora = datetime.now(timezone(timedelta(hours=-3)))
        janela = 0
        inicio = (agora - timedelta(hours=horas)).isoformat()
        fim = agora.isoformat()
    else:
        janela = _janela_de_dias(dias)
        inicio = (hoje - timedelta(days=janela)).isoformat()
        fim = hoje.isoformat()
    pagamentos = _mp(
        cliente.list_payments, provedor_user_id, inicio, fim, _limite_de_paginas(janela)
    )

    # "TRAZER DE VOLTA": reverte o desfazer (o unico caminho que faz isso). Precisa vir ANTES da
    # preparacao — e o que libera os `ignoredMovements` para os lancamentos serem recriados.
    restaurados = (
        _restaurar_desfeitos(db, pagamentos, workspace_id) if trazer_de_volta else 0
    )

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
        # A ORGANIZACAO da conta (nome, instituicao, tipo, cor, icone, moeda) e do USUARIO: o
        # provedor CRIA, nunca reescreve (§50/§F3). Antes o `setattr` de todo o mapeamento apagava
        # um nome renomeado — a conta voltava a se chamar "Mercado Pago" em cada sincronizacao.
        atualizar_do_provedor(conta, campos_conta)
        conta_criada = False
    db.flush()  # garante os defaults da coluna antes de referenciar o id

    # §1: o TRATAMENTO unico cria os lancamentos, pareia as duas pontas (§52) e deixa as duvidas
    # para a Conciliacao — o MESMO caminho do arquivo e do Open Finance. O saldo NAO e ajustado
    # lancamento a lancamento: ele e recalculado logo abaixo (a API nao expoe o saldo da carteira).
    data_hoje = hoje.isoformat()
    # A COLETA e resiliente de proposito: um registro estranho vindo do provedor NAO pode derrubar
    # o lote inteiro com 500. Primeiro tentamos o lote inteiro (rapido); se algo estourar, ISOLAMOS
    # pagamento por pagamento: o que e bom entra e o que falha vira `transactionsErrored` no
    # resumo, com o traceback no log do servidor.
    #
    # POR QUE `begin_nested` (SAVEPOINT): no POSTGRES, um erro em QUALQUER instrucao ABORTA a
    # transacao inteira — sem savepoint, todas as consultas seguintes falham em cascata e o
    # `try/except` so transformava o problema em "N erros" antes de estourar um 500 no primeiro
    # ponto NAO protegido (era o "Erro interno no servidor" que so aparecia em alguns periodos,
    # tipicamente quando havia mais pagamentos). No SQLite (onde os testes rodam) isso nao
    # acontecia, por isso o isolamento antigo parecia suficiente. Com o savepoint, cada tentativa
    # falha isolada e a transacao EXTERNA (com a conta ja preparada) continua utilizavel.
    erros = 0
    try:
        with db.begin_nested():
            candidatos, pulados, ignorados, remover = _preparar_pagamentos(
                db,
                pagamentos,
                workspace_id=workspace_id,
                account_id=conta.id,
                user_id=provedor_user_id,
                categorias=_categorias(db, user_id),
                regras=regras_do_usuario(db, user_id),
                palavras=palavras_chave(db),
                dono_id=user_id,
                hoje=data_hoje,
                conta_pote_id=conta_pote_id,
            )
    except Exception:  # noqa: BLE001 - isola o pagamento problematico
        logger.exception(
            "Mercado Pago: a preparacao do lote falhou; isolando pagamento por pagamento."
        )
        candidatos, pulados, ignorados, remover = [], 0, 0, []
        for pagamento in pagamentos:
            try:
                with db.begin_nested():
                    um_candidato, um_pulado, um_ignorado, um_remover = _preparar_pagamentos(
                        db,
                        [pagamento],
                        workspace_id=workspace_id,
                        account_id=conta.id,
                        user_id=provedor_user_id,
                        categorias=_categorias(db, user_id),
                        regras=regras_do_usuario(db, user_id),
                        palavras=palavras_chave(db),
                        dono_id=user_id,
                        hoje=data_hoje,
                        conta_pote_id=conta_pote_id,
                    )
            except Exception:  # noqa: BLE001 - conta como erro e segue
                logger.exception(
                    "Mercado Pago: pagamento ignorado por falha de preparacao (id=%s).",
                    pagamento.get("id"),
                )
                erros += 1
                continue
            candidatos.extend(um_candidato)
            pulados += um_pulado
            ignorados += um_ignorado
            remover.extend(um_remover)
    try:
        resultado = ingerir_candidatos(
            db,
            candidatos,
            workspace_id=workspace_id,
            arquivo=f"Mercado Pago — {data_hoje}",
            formato="Mercado Pago",
            source="mercadopago",
            user_id=user_id,
            job_id=_novo_id("job"),
            pulados=pulados,
            ignorados=ignorados,
            aplicar_saldo=False,
            conciliacao_cruzada_depois=True,
            remover=remover,
        )
    except Exception as erro:  # noqa: BLE001 - falha FATAL de gravacao: traduz, nao vira 500 opaco
        logger.exception("Mercado Pago: falha ao gravar o lote de lancamentos.")
        db.rollback()
        raise HTTPException(
            502,
            "Os pagamentos foram lidos, mas o lote nao pode ser gravado. "
            "Nada deste lote foi salvo - tente de novo.",
        ) from erro
    criados = resultado.criados

    # SALDO DAS DUAS PONTAS (§47): o lancamento que a REGRA converteu em transferencia DEBITA a
    # conta de ORIGEM e CREDITA a de DESTINO — as duas podem ser contas do usuario (o cofrinho e a
    # carteira). A conta do PROVEDOR e recalculada logo abaixo (`saldo_das_movimentacoes`, que
    # sobrescreve o valor) e a do Open Finance vem da instituicao. Sem o debito da origem, uma conta
    # `app` acumulava credito a cada sync. BLINDADO: falha aqui nao pode descartar o lote ja gravado.
    try:
        acertar_contas_das_transferencias(db, criados)
        db.flush()
    except Exception:  # noqa: BLE001
        logger.exception(
            "Mercado Pago: falha ao acertar as contas das transferencias por regra."
        )

    # ETAPAS ACESSORIAS (hora e status): blindadas — uma falha aqui nao desfaz o lote ja gravado.
    status_atualizados = 0
    try:
        with db.begin_nested():
            # BACKFILL DA HORA: quem ja estava no extrato ganha `occurredAt` a partir do pagamento
            # correspondente (so preenche o que esta vazio). Assim esta acao tambem conserta os
            # lancamentos antigos, gravados quando a hora ainda era descartada.
            _preencher_ocorrencias(db, pagamentos, workspace_id)

            # RECONCILIACAO DE STATUS: o provedor muda o status DEPOIS da importacao (a CAPTURA do
            # cartao de debito vira `approved`; um estorno vira `refunded`). Sem esta linha o
            # lancamento ficava pendente para sempre — fora do Total e fora do saldo.
            status_atualizados = _sincronizar_status(db, pagamentos, workspace_id)
    except Exception:  # noqa: BLE001 - acessorio: o lote gravado permanece
        logger.exception(
            "Mercado Pago: falha ao atualizar hora/status; o lote ja gravado permanece."
        )

    # SALDO: recalculo PROPRIO, FORA do savepoint acima. E o valor que a tela mostra, entao nao
    # pode depender de hora/status — uma falha aqui mantem o saldo ANTERIOR (melhor um saldo
    # defasado do que zerado).
    try:
        db.flush()
        conta.balance = saldo_das_movimentacoes(db, conta.id)
    except Exception:  # noqa: BLE001
        logger.exception("Mercado Pago: falha ao recalcular o saldo; mantido o valor anterior.")

    # SALDO DA CONTA DO POTE (§60): quando o aporte/resgate virou TRANSFERENCIA das duas pontas
    # (`conta_pote_id`), a conta do cofrinho — que NAO e' a do provedor — tambem precisa refletir a
    # movimentacao. Recalcula do ZERO (`saldo_das_movimentacoes` sobrescreve), como a do provedor.
    if conta_pote_id:
        try:
            db.flush()
            pote = db.get(Account, conta_pote_id)
            if pote is not None and getattr(pote, "balanceSource", "app") == "app":
                pote.balance = saldo_das_movimentacoes(db, pote.id)
        except Exception:  # noqa: BLE001 - acessorio: mantido o saldo anterior do pote
            logger.exception("Mercado Pago: falha ao recalcular o saldo do pote; mantido o anterior.")

    # SALVAGUARDA (§Saldo): o saldo de uma conta `app` e' so' o resultado das movimentacoes que o
    # app tem. Como o provedor busca apenas a JANELA pedida, o dinheiro que JA estava na conta antes
    # dela nao aparece — e o numero pode ficar NEGATIVO sem nenhum lancamento que justifique. Sem o
    # ponto de partida (o lancamento "Saldo inicial"), o sync SINALIZA em vez de gravar negativo
    # calado: a tela orienta a registrar o Saldo inicial (um LANCAMENTO, nunca um campo da conta).
    saldo_sem_ponto_de_partida = False
    try:
        saldo_sem_ponto_de_partida = float(conta.balance or 0) < 0 and not tem_saldo_inicial(
            db, conta.id
        )
    except Exception:  # noqa: BLE001 - acessorio ao sync
        logger.exception("Mercado Pago: falha ao checar o saldo inicial; seguindo.")

    # O AJUSTE DE LASTRO (§61) NAO roda aqui de proposito: a janela importada pode nao ser a FINAL
    # (o usuario ainda vai registrar o "Saldo inicial" dele) e criar o ajuste agora faria os dois
    # SOMAREM. Foi o que o teste `test_cenario_cofrinho_investimento_saldo_reflete_a_realidade`
    # pegou: o sync fechava a conta com um ajuste e o "Saldo inicial" do usuario entrava por cima
    # (MP 2.000 virava 3.000). O sync SINALIZA (`saldoSemPontoDePartida`) e o ajuste e' uma acao
    # EXPLICITA: `domain/lastro.py` + `scripts/ajustar-lastro.py`.
    db.commit()
    return {
        "accountId": conta.id,
        "accountsCreated": 1 if conta_criada else 0,
        "accountsUpdated": 0 if conta_criada else 1,
        "cardsCreated": 0,
        "cardsUpdated": 0,
        "transactionsCreated": len(criados),
        "transactionsSkipped": resultado.pulados,
        "transactionsIgnored": resultado.ignorados,
        # Falhas do lote: pagamentos que nao deram para LER na preparacao (`erros`) + linhas que
        # nao deram para GRAVAR (`resultado.erros`). O lote segue; isto vira um numero no resumo
        # (a tela avisa) em vez de derrubar o sync com 500.
        "transactionsErrored": erros + resultado.erros,
        # Quantos lancamentos que o usuario havia DESFEITO voltaram nesta importacao (0 quando
        # `trazerDeVolta` nao foi pedido).
        "transactionsRestored": restaurados,
        # Quantos lancamentos JA importados tiveram o `status` reconciliado com o provedor
        # (0 = nada mudou; nao e lote novo).
        "statusUpdated": status_atualizados,
        # §Saldo: o saldo ficou NEGATIVO e NAO ha "Saldo inicial" registrado? A tela orienta a
        # registrar o ponto de partida (a janela importada nao cobre o dinheiro que ja' existia).
        "saldoSemPontoDePartida": saldo_sem_ponto_de_partida,
        # Janela usada nesta busca (o usuario ve o que foi pedido ao provedor). `hours` vem
        # preenchido quando a busca foi CURTA ("ultima hora"); nesse caso `days` e 0.
        "days": janela,
        "hours": horas,
    }


@router.post("/webhook")
# 🔄 [FIM: ROTA - MERCADOPAGO - IMPORTAR DO PROVEDOR]
# 🔄 [INÍCIO: ROTA - MERCADOPAGO - WEBHOOK]
def webhook(
    payload: dict[str, Any] = Body(...),
    secret: str = "",
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Notificacao do Mercado Pago (pagamento criado/atualizado) — atualizacao em TEMPO REAL.

    Endpoint **publico**, entao o corpo e tratado como NAO confiavel: nada e criado a partir
    dele. O id recebido serve apenas para BUSCAR o pagamento na API (com as nossas credenciais).

    Duas coisas que valem registro:

    1. **O lancamento NAO gera lote aqui.** A chegada em tempo real so cria a transacao; a LINHA
       do Historico de Importacoes nasce depois, agrupada pela acao "Atualizar historico" (uma
       linha por clique, com as transacoes que estavam faltando). Sem isso, cada pagamento
       notificado viraria uma linha propria no Historico.
    2. **A conta pode ser criada aqui** — mas so quando o dono e resolvivel sem ambiguidade
       (`MERCADOPAGO_OWNER_USER_IDS` + um unico workspace; veja `_workspace_do_dono`). E o que
       faz o tempo real funcionar desde a PRIMEIRA transacao. Sem isso a notificacao e ignorada
       ate a acao "Importar do Mercado Pago" criar a conta.
    3. **404 do provedor vira `200 {"ignored": true}`**, nao erro. Um id que nao existe (ou que
       nao e acessivel por este token) nao tem o que importar e reenviar nao muda nada — e por
       isso o "Simular" do painel parava marcando falha. Falha de rede/5xx/429 continua 502.

    Com `MERCADOPAGO_WEBHOOK_SECRET` configurado, exige o mesmo valor em `?secret=` — a URL e
    registrada por nos no painel do Mercado Pago (*Webhooks > Pagamentos*):

        https://<sua-api>/api/mercadopago/webhook?secret=<SEGREDO>
    """
    if not settings.mercadopago_enabled:
        raise HTTPException(404, "Nao encontrado.")
    if settings.mercadopago_webhook_secret and secret != settings.mercadopago_webhook_secret:
        # Registra ANTES de recusar: senao um 401 seria invisivel no diagnostico (o
        # `registrar_aviso` roda depois da validacao) e "o MP nao chamou" pareceria a mesma coisa
        # que "o MP chamou com o segredo errado".
        registrar_aviso("recusado: segredo invalido")
        raise HTTPException(401, "Webhook sem segredo valido.")

    raw_id = (payload.get("data") or {}).get("id") if isinstance(payload.get("data"), dict) else None
    payment_id = str(raw_id or payload.get("id") or "").strip()
    if not payment_id:
        registrar_aviso("ignored: sem id")
        return {"ignored": True}

    cliente = _cliente()
    perfil = _mp(cliente.get_user)
    provedor_user_id = str(perfil.get("id") or "").strip()
    if not provedor_user_id:
        registrar_aviso("ignored: provedor sem usuario")
        return {"ignored": True}

    try:
        pagamento = cliente.get_payment(payment_id)
    except MercadoPagoError as erro:
        # 404 = o pagamento nao existe (ou nao e acessivel por este token). NAO e erro nosso, e
        # reenviar nao vai mudar nada: respondemos 200 para o Mercado Pago PARAR de reenviar (o
        # "Simular" do painel manda um id ficticio e cai exatamente aqui). Falha de rede/5xx/429
        # continua 502/503 — essas fazem sentido reenviar.
        if erro.status == 404:
            registrar_aviso("ignored: pagamento inexistente")
            return {"ignored": True}
        logger.warning("Mercado Pago: a busca do pagamento falhou: %s", erro)
        raise HTTPException(502, str(erro)) from erro

    externo = external_id_do_usuario(provedor_user_id)
    conta = db.execute(select(Account).where(Account.externalId == externo)).scalars().first()
    if conta is None:
        # Só cria a conta quando ha um pagamento REAL para entrar: um id desconhecido (ou um corpo
        # inventado) nao cria nada — o endpoint segue "nada criado a partir do corpo".
        if pagamento.get("id") in (None, "") or status_do_pagamento(pagamento.get("status")) is None:
            registrar_aviso("ignored: pagamento desconhecido")
            return {"ignored": True}
        # Cria-la aqui (quando o dono e resolvivel) e o que faz o tempo real valer desde a
        # PRIMEIRA transacao — antes isso dependia do sync manual.
        destino = _workspace_do_dono(db)
        if not destino:
            registrar_aviso("ignored: sem conta sincronizada")
            return {"ignored": True}
        conta = Account(id=_novo_id("acc"), **mapear_conta(provedor_user_id, destino))
        db.add(conta)
        db.flush()

    workspace = db.get(Workspace, conta.workspaceId) if conta.workspaceId else None
    dono_id = workspace.userId if workspace else None

    data_hoje = today_iso()
    candidatos, pulados, ignorados, remover = _preparar_pagamentos(
        db,
        [pagamento],
        workspace_id=conta.workspaceId or "",
        account_id=conta.id,
        user_id=provedor_user_id,
        categorias=_categorias(db, dono_id),
        regras=regras_do_usuario(db, dono_id),
        palavras=palavras_chave(db),
        dono_id=dono_id,
        hoje=data_hoje,
    )
    # §1: mesmo TRATAMENTO (criar + parear) do arquivo, do Open Finance e da importacao.
    # `registrar_recibo=False`: a LINHA do Historico e criada depois, pela acao "Atualizar
    # historico" — aqui a TRANSACAO entra. `conciliacao_cruzada_depois` fica desligada porque a
    # chegada em tempo real nao abre a Conciliação.
    resultado = ingerir_candidatos(
        db,
        candidatos,
        workspace_id=conta.workspaceId or "",
        arquivo=f"Mercado Pago (tempo real) — {data_hoje}",
        formato="Mercado Pago",
        source="mercadopago",
        user_id=dono_id,
        pulados=pulados,
        ignorados=ignorados,
        aplicar_saldo=False,
        remover=remover,
        registrar_recibo=False,
    )
    criados = resultado.criados

    # SALDO DAS DUAS PONTAS (§47): a chegada em TEMPO REAL segue a mesma regra da importacao — o
    # lancamento que a REGRA converteu em transferencia DEBITA a origem e CREDITA o destino (a conta
    # recalculada logo abaixo tem o efeito sobrescrito). BLINDADO: um aviso de terceiro nao pode
    # virar 500 por causa disto.
    try:
        acertar_contas_das_transferencias(db, criados)
        db.flush()
    except Exception:  # noqa: BLE001
        logger.exception(
            "Mercado Pago (tempo real): falha ao acertar as contas das transferencias."
        )

    # A notificacao pode ser justamente a MUDANCA de status (captura do debito/estorno) de um
    # pagamento que JA esta no extrato: mesma reconciliacao que o sync faz.
    status_atualizados = _sincronizar_status(db, [pagamento], conta.workspaceId or "")

    db.flush()
    conta.balance = saldo_das_movimentacoes(db, conta.id)
    db.commit()
    # O endpoint publico nao tem usuario logado, entao avisa POR CONTA PROPRIA para o dono da
    # conta sincronizada (o middleware pula este caminho: veja CAMINHOS_QUE_PUBLICAM_SOZINHOS).
    gerenciador.publicar(
        dono_id,
        ["accounts", "cards", "transactions", "importJobs"],
        source="mercadopago webhook",
    )
    registrar_aviso(
        f"imported={len(criados)} skipped={resultado.pulados} ignored={resultado.ignorados}"
    )
    return {
        "ok": True,
        "imported": len(criados),
        "skipped": resultado.pulados,
        "ignored": resultado.ignorados,
        # Quantos lancamentos JA existentes tiveram o `status` reconciliado com o provedor.
        "statusUpdated": status_atualizados,
    }


@router.post("/historico")
# 🔄 [FIM: ROTA - MERCADOPAGO - WEBHOOK]
# 🔄 [INÍCIO: ROTA - MERCADOPAGO - ATUALIZAR HISTORICO]
def atualizar_historico(
    payload: dict[str, Any] = Body(default={}),
    db: Session = Depends(get_db),
    user: CurrentUser | None = Depends(require_mercadopago_owner),
) -> dict[str, Any]:
    """Documenta no Historico os lancamentos do Mercado Pago que ainda NAO tem linha.

    NAO consulta o Mercado Pago: agrupa o que o tempo real (webhook) ja trouxe para o sistema e
    que ainda nao aparece em nenhuma linha do Historico de Importacoes. Cria UMA linha com esse
    lote — a linha E o recibo e, expandida, mostra as transacoes (nome de origem, data e hora),
    no mesmo padrao de visualizacao das demais origens.

    Sem lancamento pendente NADA e criado: o Historico nao acumula linhas vazias.
    """
    user_id = user.id if user else None
    workspace_id = str(payload.get("workspaceId") or "").strip()
    if not workspace_id and user_id:
        workspace_id = (owned_workspace_ids(db, user_id) or [""])[0]
    if not workspace_id:
        raise HTTPException(422, "Informe o workspace que recebera os dados.")
    if user_id is not None and workspace_id not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, "Workspace nao pertence ao usuario.")

    contas = db.execute(
        select(Account.id).where(
            Account.workspaceId == workspace_id,
            Account.externalId.like("mp:%"),
        )
    ).scalars().all()
    if not contas:
        return {"documented": 0, "jobId": None}

    pendentes = db.execute(
        select(Transaction)
        .where(
            Transaction.workspaceId == workspace_id,
            Transaction.accountId.in_(list(contas)),
            Transaction.source == "mercadopago",
            Transaction.importJobId.is_(None),
        )
        .order_by(Transaction.date, Transaction.id)
    ).scalars().all()
    if not pendentes:
        return {"documented": 0, "jobId": None}

    hoje = today_iso()
    job = montar_import_job(
        job_id=_novo_id("job"),
        workspace_id=workspace_id,
        arquivo=f"Mercado Pago — {hoje}",
        formato="Mercado Pago",
        considerados=len(pendentes),
        importados=len(pendentes),
        duplicados=0,
        ignorados=0,
        para_conciliar=0,
        erros=0,
        niveis={},
        transaction_ids=[row.id for row in pendentes],
        possible_items=[],
    )
    db.add(job)
    for row in pendentes:
        row.importJobId = job.id
    db.commit()
    # O middleware de tempo real ja avisa (o caminho `/api/mercadopago/*` mapeia para
    # accounts/cards/transactions/importJobs) — por isso nao ha publicacao manual aqui.
    logger.info(
        "Mercado Pago: %s lancamento(s) documentado(s) no historico (workspace %s).",
        len(pendentes),
        workspace_id,
    )
    return {"documented": len(pendentes), "jobId": job.id}
# 🔄 [FIM: ROTA - MERCADOPAGO - ATUALIZAR HISTORICO]

# 🔄 [FIM: ROTA - MERCADOPAGO]

# 🔄 [INÍCIO: ROTA - ADMIN]
"""Administracao: saude, seed, migracao do localStorage e resumo do dashboard."""
from __future__ import annotations

import hashlib
import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Any

import httpx
from fastapi import APIRouter, Body, Depends, HTTPException
from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from ..config import env_summary, settings
from ..db import engine, get_db, revisoes_do_banco
from ..domain.balances import saldo_das_contas_correntes
from ..domain.finance_rules import (
    conta_como_despesa,
    e_previsto,
    mes_de_competencia,
    totais as totais_do_contrato,
)
from ..domain.lacunas import lacunas_do_workspace
from ..domain.lastro import contas_sem_lastro
from ..domain.patrimony import patrimonio_liquido
from ..domain.patrimony_movements import movimentacao_do_mes
from ..domain.statements import faturas_abertas
from ..domain.mercadopago import (
    direcao_do_pagamento,
    external_id_do_usuario,
    id_do_coletor,
    id_do_pagador,
)
from ..domain.seed import (
    SEED_INSTITUTIONS,
    categorias_padrao,
    contas_padrao,
    insert_rows,
    metas_padrao,
    palavras_chave_padrao,
    seed_database,
)
from ..models import (
    Account,
    CardStatementPayment,
    Category,
    CategoryKeyword,
    CreditCard,
    Goal,
    Institution,
    Investment,
    PatrimonyItem,
    Transaction,
    Workspace,
)
from ..registry import RESOURCES
from ..security import (
    CurrentUser,
    get_current_user,
    get_current_user_id,
    owned_workspace_ids,
    require_operator_key,
    user_id_or_anonymous,
)
from ..services.pluggy import PluggyError, pluggy_client
from ..services.mercadopago import (
    MercadoPagoError,
    formato_data,
    mercadopago_client,
    ultimo_aviso,
)
from ..services.realtime import gerenciador

router = APIRouter(prefix="/api", tags=["admin"])

# Momento em que o processo subiu. No plano gratuito o servico hiberna e acorda com o
# ambiente ATUAL do painel: comparar esta hora com a hora do ultimo deploy distingue
# "processo antigo ainda no ar" de "variavel nao esta vinculada a este servico".
BOOT_TIME = datetime.now(timezone.utc)


# 🔄 [INÍCIO: ROTA - ADMIN - SCOPED INSERT]
def _scoped_insert(db: Session, name: str, rows: list[Any], user_id: str) -> int:
    """Importa linhas de um backup **sem atravessar a fronteira de posse**.

    `insert_rows` faz `merge` por chave primaria, ou seja, sobrescreve a linha existente.
    Sem escopo, um usuario autenticado poderia enviar o `id` de um registro alheio e
    reescrever o conteudo — ou tomar posse de um workspace mandando `userId` proprio.

    Regras (quando ha usuario):
    - recurso com `userId`: a linha so entra se o dono for o proprio usuario; linhas
      existentes de outro dono sao ignoradas, e o `userId` gravado e sempre o do chamador
      (e o que permite **adotar** o que veio do `localStorage`, que nao tem dono);
    - recurso com `workspaceId`: a linha so entra se o workspace for do usuario;
    - recurso global de referencia (ex.: `institutions`): entra como esta.
    """
    model = RESOURCES[name]
    columns = {column.name for column in model.__table__.columns}
    allowed = set(owned_workspace_ids(db, user_id))

    accepted: list[dict[str, Any]] = []
    for row in rows:
        if not isinstance(row, dict) or not row.get("id"):
            continue

        existing = db.get(model, row["id"])

        if "userId" in columns:
            if row.get("userId") not in (None, user_id):
                continue
            if existing is not None and getattr(existing, "userId", None) not in (None, user_id):
                continue
            payload = {key: value for key, value in row.items() if key in columns}
            payload["userId"] = user_id
            accepted.append(payload)
        elif "workspaceId" in columns:
            if row.get("workspaceId") not in allowed:
                continue
            if existing is not None and getattr(existing, "workspaceId", None) not in allowed:
                continue
            accepted.append({key: value for key, value in row.items() if key in columns})
        else:
            accepted.append({key: value for key, value in row.items() if key in columns})

    return insert_rows(db, name, accepted)
# 🔄 [FIM: ROTA - ADMIN - SCOPED INSERT]


# 🔄 [INÍCIO: ROTA - ADMIN - TEM DONO DIRETO]
def _tem_dono_direto(model: Any) -> bool:
    """`True` quando o recurso tem a coluna `userId` (dono direto, não herdado)."""
    return "userId" in {column.name for column in model.__table__.columns}
# 🔄 [FIM: ROTA - ADMIN - TEM DONO DIRETO]


# 🔄 [INÍCIO: ROTA - ADMIN - CRIAR CATEGORIAS PADRAO]
def _criar_categorias_padrao(db: Session, user_id: str) -> int:
    """Cria o conjunto inicial de categorias de receita/despesa. Devolve quantas criou.

    Se o id do seed (`cat1`, `cat2`...) ja existir — caso do banco com dados de demonstracao
    — usa um id novo, para nao violar a chave primaria. As categorias sao linhas normais:
    podem ser editadas ou excluidas depois, e nao sao recriadas (o bootstrap so passa por
    aqui no primeiro acesso, quando o usuario ainda nao tem workspace).
    """
    criadas = 0
    for modelo in categorias_padrao(user_id):
        identificador = str(modelo["id"])
        if db.get(Category, identificador) is not None:
            identificador = f"cat_{uuid.uuid4().hex[:16]}"
        db.add(Category(**{**modelo, "id": identificador}))
        criadas += 1
    return criadas


@router.get("/health", tags=["infra"])
# 🔄 [FIM: ROTA - ADMIN - CRIAR CATEGORIAS PADRAO]
# 🔄 [INÍCIO: ROTA - ADMIN - HEALTH]
def health() -> dict[str, Any]:
    """Estado do backend e da conexao com o Supabase.

    Em producao responde o minimo (sem contagem de recursos nem mensagem de erro do banco),
    **exceto** pelos NOMES das configuracoes que estao faltando: isso transforma um
    "degradado" opaco num diagnostico acionavel, sem revelar valor nenhum.

    Alem da conexao, confere a REVISAO do schema: um banco atrasado responde `select 1` numa boa
    e mesmo assim derruba as consultas as colunas novas (foi assim que o app passou a mostrar
    "Sem conexao" com o banco 9 revisoes atras).
    """
    database = "nao configurado"
    if engine is not None:
        try:
            with engine.connect() as connection:
                connection.execute(select(1))
            database = "ok"
        except Exception as exc:  # noqa: BLE001
            database = f"erro: {exc}"

    # Sem banco configurado nao ha o que comparar — e nao vale gastar outra conexao quando o
    # proprio `select 1` ja falhou.
    atual, cabeca = revisoes_do_banco() if database == "ok" else (None, None)
    schema_atrasado = atual is not None and cabeca is not None and atual != cabeca

    status_text = "ok" if (database == "ok" and not schema_atrasado) else "degradado"
    faltando = settings.missing_required_settings()
    boot = BOOT_TIME.isoformat(timespec="seconds")

    if settings.is_production:
        resposta: dict[str, Any] = {
            "status": status_text,
            "boot": boot,
            # Quantas conexoes de tempo real (WebSocket) estao abertas. E so um numero: serve
            # para saber se o canal esta funcionando, sem revelar dado nenhum.
            "realtimeConnections": gerenciador.total(),
        }
        if faltando:
            # Diagnostico so quando ha algo errado: o estado saudavel continua minimo.
            resposta["missing"] = faltando
            resposta["envSeen"] = env_summary()
        if schema_atrasado:
            # Posicao do banco e posicao do codigo — sem nomes de coluna e sem dados.
            resposta["schema"] = {"current": atual, "head": cabeca}
        return resposta

    return {
        "status": status_text,
        "boot": boot,
        "database": database,
        "authEnabled": settings.auth_enabled,
        "resources": len(RESOURCES),
        "schema": {"current": atual, "head": cabeca},
        "missing": faltando,
        "envSeen": env_summary(),
        "realtimeConnections": gerenciador.total(),
    }
# 🔄 [FIM: ROTA - ADMIN - HEALTH]


# 🔄 [INÍCIO: ROTA - ADMIN - IMPRESSAO DO SEGREDO]
def _impressao_do_segredo(valor: str) -> dict[str, Any]:
    """Impressao digital de uma credencial: permite COMPARAR sem revelar o valor."""
    texto = valor or ""
    return {
        "tamanho": len(texto),
        "hash": hashlib.sha256(texto.encode("utf-8")).hexdigest()[:12],
    }
# 🔄 [FIM: ROTA - ADMIN - IMPRESSAO DO SEGREDO]


# 🔄 [INÍCIO: ROTA - ADMIN - CHAMADA DE AUTH]
def _chamada_de_auth(api_url: str, client_id: str, client_secret: str) -> dict[str, Any]:
    """`POST /auth` cru — só para diagnóstico: devolve status e corpo, **nunca** a apiKey.

    Distingue "credencial errada" (JSON de erro da Pluggy) de bloqueio de rede/WAF (HTML,
    403 do Cloudflare), que viram a mesma mensagem genérica no fluxo normal.
    """
    try:
        with httpx.Client(timeout=20) as http:
            resposta = http.post(
                f"{api_url}/auth",
                json={"clientId": client_id, "clientSecret": client_secret},
            )
    except httpx.HTTPError as erro:
        return {"erro": f"{type(erro).__name__}: {erro}"}

    if resposta.status_code == 200:
        return {"status": 200, "ok": True}
    return {
        "status": resposta.status_code,
        "server": resposta.headers.get("server", ""),
        "contentType": resposta.headers.get("content-type", ""),
        "corpo": resposta.text[:300],
    }


@router.get("/admin/pluggy-check", tags=["infra"])
# 🔄 [FIM: ROTA - ADMIN - CHAMADA DE AUTH]
# 🔄 [INÍCIO: ROTA - ADMIN - PLUGGY CHECK]
def pluggy_check(
    itemId: str | None = None,
    _: None = Depends(require_operator_key),
) -> dict[str, Any]:
    """Diagnostico do Open Finance, executado **de dentro do servidor**.

    Existe porque um erro da Pluggy chegava ao navegador apenas como "Failed to fetch" (o
    `500` saia sem cabecalhos de CORS). Aqui cada passo e testado e reportado: credenciais,
    autenticacao e a criacao do connect token — o mesmo caminho que o widget usa, com e sem
    o webhook configurado (para isolar um `PLUGGY_WEBHOOK_URL` invalido).

    Protegido por `X-Admin-Key`. **Nunca** devolve segredo nem token: apenas se o passo deu
    certo e, em caso de erro, a mensagem da Pluggy.
    """
    cliente_id = settings.pluggy_client_id.strip()
    cliente_secreto = settings.pluggy_client_secret.strip()
    api_url = settings.pluggy_api_url.rstrip("/")

    resultado: dict[str, Any] = {
        "apiUrl": api_url,
        # Impressao digital (tamanho + hash curto) para comparar com o ambiente local sem
        # expor o valor. O `prefixo` so vai para o clientId, que e um identificador publico.
        "clientId": {"prefixo": cliente_id[:6], **_impressao_do_segredo(cliente_id)},
        "clientSecret": _impressao_do_segredo(cliente_secreto),
        "webhookUrl": settings.pluggy_webhook_url or "",
        "webhookSecretDefinido": bool(settings.pluggy_webhook_secret.strip()),
        "oauthRedirectUri": settings.oauth_redirect_uri or "",
        "includeSandbox": settings.include_sandbox,
        "forceOauthInBrowser": settings.pluggy_force_oauth_in_browser,
        "autenticacao": "nao testada",
        "connectToken": "nao testado",
    }

    # Chamada CRUA ao /auth: devolve status e corpo para distinguir "credencial errada" de
    # bloqueio de rede/WAF — um 403 com HTML virava a mensagem generica de credenciais.
    resultado["authCall"] = _chamada_de_auth(api_url, cliente_id, cliente_secreto)

    try:
        cliente = pluggy_client()
    except PluggyError as erro:
        resultado["autenticacao"] = "erro"
        resultado["erro"] = str(erro)
        return resultado

    try:
        cliente.api_key()
        resultado["autenticacao"] = "ok"
    except PluggyError as erro:
        resultado["autenticacao"] = "erro"
        resultado["erro"] = str(erro)
        return resultado

    try:
        token = cliente.create_connect_token(
            client_user_id="diagnostico",
            oauth_redirect_uri=settings.oauth_redirect_uri or None,
        )
        resultado["connectToken"] = "ok" if token else "vazio"
    except PluggyError as erro:
        resultado["connectToken"] = "erro"
        resultado["erro"] = str(erro)

    if settings.pluggy_webhook_url:
        try:
            token = cliente.create_connect_token(
                client_user_id="diagnostico",
                webhook_url=settings.pluggy_webhook_url or None,
            )
            resultado["connectTokenComWebhook"] = "ok" if token else "vazio"
        except PluggyError as erro:
            resultado["connectTokenComWebhook"] = "erro"
            resultado["erroComWebhook"] = str(erro)

    # `?itemId=<uuid>`: inspeciona um item criado pelo widget. E aqui que aparece o motivo
    # real de uma conexao que falhou no fim do fluxo (o widget mostra apenas "ErrorCode:").
    if itemId:
        try:
            item = cliente.get_item(itemId)
            conector = item.get("connector") or {}
            resultado["item"] = {
                "id": item.get("id"),
                "status": item.get("status"),
                "executionStatus": item.get("executionStatus"),
                "clientUserId": item.get("clientUserId"),
                "connectorName": conector.get("name") if isinstance(conector, dict) else "",
                "consentExpiresAt": item.get("consentExpiresAt"),
                "error": item.get("error"),
            }
        except PluggyError as erro:
            resultado["item"] = {"erro": str(erro)}

    return resultado


@router.get("/admin/mercadopago-check", tags=["infra"])
# 🔄 [FIM: ROTA - ADMIN - PLUGGY CHECK]
# 🔄 [INÍCIO: ROTA - ADMIN - MERCADOPAGO CHECK]
def mercadopago_check(
    _: None = Depends(require_operator_key),
) -> dict[str, Any]:
    """Diagnostico da integracao pessoal do Mercado Pago, executado DE DENTRO do servidor.

    Existe pelo mesmo motivo do `pluggy-check`: um erro da API saia para o navegador apenas
    como "Failed to fetch". Aqui cada passo e testado e reportado — credenciais, `/users/me`,
    saldo e movimentacoes. Os caminhos de saldo/movimentacoes sao os unicos da integracao que
    nao vem de documentacao estavel; este endpoint e a forma de confirma-los com credencial
    real.

    Protegido por `X-Admin-Key`. **Nunca** devolve segredo nem token: apenas se o passo deu
    certo e, em caso de erro, a mensagem do Mercado Pago.
    """
    resultado: dict[str, Any] = {
        "enabled": settings.mercadopago_enabled,
        "configured": settings.mercadopago_configured,
        "apiUrl": settings.mercadopago_api_url,
        "origemDoToken": (
            "estatico (MERCADOPAGO_ACCESS_TOKEN)"
            if settings.mercadopago_access_token.strip()
            else "client_credentials"
        ),
        # Listas completas: o endpoint exige `X-Admin-Key` (operador = dono) e o objetivo e
        # justamente CONFERIR se o dono configurado bate com o e-mail logado no app.
        "ownerUserIds": settings.mercadopago_owner_user_id_list,
        "ownerEmails": settings.mercadopago_owner_email_list,
        "clientId": {
            "prefixo": settings.mercadopago_client_id.strip()[:6],
            **_impressao_do_segredo(settings.mercadopago_client_id.strip()),
        },
        "clientSecret": _impressao_do_segredo(settings.mercadopago_client_secret.strip()),
        "usuario": "nao testado",
        "pagamentos": "nao testado",
    }

    if not settings.mercadopago_configured:
        resultado["erro"] = (
            "MERCADOPAGO_CLIENT_ID/MERCADOPAGO_CLIENT_SECRET (ou MERCADOPAGO_ACCESS_TOKEN) "
            "nao configurados."
        )
        return resultado

    try:
        cliente = mercadopago_client()
    except MercadoPagoError as erro:
        resultado["erro"] = str(erro)
        return resultado

    try:
        perfil = cliente.get_user()
        provedor_user_id = str(perfil.get("id") or "")
        resultado["usuario"] = "ok" if provedor_user_id else "sem id"
    except MercadoPagoError as erro:
        resultado["usuario"] = "erro"
        resultado["erro"] = str(erro)
        return resultado

    if not provedor_user_id:
        resultado["erro"] = "O Mercado Pago nao devolveu o id do usuario."
        return resultado

    # Sonda os endpoints CANDIDATOS: a permissao varia por aplicacao/conta e, sem isto, so
    # saberiamos "recusou" sem descobrir qual alternativa funciona. Reporta so ok/erro e os
    # NOMES dos campos — nunca valores de dado financeiro.
    hoje_probe = date.today()
    janela_probe = min(30, max(1, int(settings.mercadopago_begin_days)))
    resultado["probes"] = {
        "users_me": cliente.probe("/users/me"),
        "saldo_conta": cliente.probe(
            f"/users/{provedor_user_id}/mercadopago_account/balance"
        ),
        "movimentos_conta": cliente.probe(
            f"/users/{provedor_user_id}/mercadopago_account/movements/search",
            {"offset": 0, "limit": 1},
        ),
        "payments_search": cliente.probe(
            "/v1/payments/search",
            {
                "sort": "date_created",
                "criteria": "desc",
                "range": "date_created",
                "begin_date": formato_data(
                    (hoje_probe - timedelta(days=janela_probe)).isoformat()
                ),
                "end_date": formato_data(hoje_probe.isoformat(), fim_do_dia=True),
                "offset": 0,
                "limit": 1,
            },
        ),
    }

    # Pagamentos — a fonte usada pela sincronizacao (o endpoint de CONTA e recusado para a
    # maioria das aplicacoes; `/v1/payments/search` responde com o token de producao).
    try:
        hoje = date.today()
        janela = min(30, max(1, int(settings.mercadopago_begin_days)))
        pagamentos = cliente.list_payments(
            provedor_user_id,
            (hoje - timedelta(days=janela)).isoformat(),
            hoje.isoformat(),
            limite_paginas=1,
        )
        resultado["pagamentos"] = f"ok ({len(pagamentos)})"
    except MercadoPagoError as erro:
        pagamentos = []
        resultado["pagamentos"] = "erro"
        resultado["erroPagamentos"] = str(erro)

    # Distribuicao por DIRECAO (sem expor valores). Responde a pergunta "a conta so paga, ou
    # tambem recebe?" e expoe o caso perigoso: se NDENHUM id bater com o `/users/me`, a direcao
    # cai no fallback e tudo viraria despesa.
    recebidas = 0
    pagas = 0
    sem_nenhum_id = 0
    for pagamento in pagamentos:
        if direcao_do_pagamento(pagamento, provedor_user_id) == "income":
            recebidas += 1
        else:
            pagas += 1
        if not id_do_coletor(pagamento) and not id_do_pagador(pagamento):
            sem_nenhum_id += 1
    resultado["direcao"] = {
        "recebidas": recebidas,
        "pagas": pagas,
        "semNenhumId": sem_nenhum_id,
    }
    resultado["userType"] = str(perfil.get("user_type") or "")

    # Formato dos pagamentos SEM identificacao (nem pagador, nem recebedor sao o nosso id).
    # Sem valores financeiros: so tipo/forma para descobrir de quem e o pagamento.
    amostra_sem_id: list[dict[str, Any]] = []
    for pagamento in pagamentos:
        coletor = id_do_coletor(pagamento)
        pagador = id_do_pagador(pagamento)
        if coletor == provedor_user_id or pagador == provedor_user_id:
            continue
        coletor_bruto = pagamento.get("collector")
        amostra_sem_id.append(
            {
                "payerId": "presente" if pagamento.get("payer_id") else "vazio",
                "temObjetoPayer": bool(pagamento.get("payer")),
                "collectorTipo": type(coletor_bruto).__name__,
                "operationType": str(pagamento.get("operation_type") or ""),
                "paymentTypeId": str(pagamento.get("payment_type_id") or ""),
                "paymentMethodId": str(pagamento.get("payment_method_id") or ""),
                "status": str(pagamento.get("status") or ""),
            }
        )
        if len(amostra_sem_id) >= 3:
            break
    resultado["amostraSemIdentificacao"] = amostra_sem_id

    # Busca o DETALHE (`/v1/payments/{id}`) dos pagamentos em que o search nao diz quem paga
    # nem quem recebe: e a unica forma de saber se um Pix foi RECEBIDO (entrada) ou enviado.
    detalhes: list[dict[str, Any]] = []
    for pagamento in pagamentos:
        if id_do_coletor(pagamento) or id_do_pagador(pagamento):
            continue
        try:
            detalhe = cliente.get_payment(str(pagamento.get("id")))
        except MercadoPagoError as erro:
            detalhes.append({"erro": str(erro)})
            break
        detalhes.append(
            {
                "operationType": str(detalhe.get("operation_type") or ""),
                "paymentTypeId": str(detalhe.get("payment_type_id") or ""),
                "paymentMethodId": str(detalhe.get("payment_method_id") or ""),
                "somosPagador": id_do_pagador(detalhe) == provedor_user_id,
                "somosRecebedor": id_do_coletor(detalhe) == provedor_user_id,
                "pagadorIdentificado": bool(id_do_pagador(detalhe)),
                "recebedorIdentificado": bool(id_do_coletor(detalhe)),
            }
        )
        if len(detalhes) >= 4:
            break
    resultado["detalhesSemId"] = detalhes

    # Resumo das SAIDAS: quantos recebedores distintos e por qual meio. Responde a pergunta
    # "os pagamentos vao para muitos destinos (lojas) ou para um so (a propria carteira)?" —
    # sem expor ids de terceiros, apenas contagens.
    recebedores: dict[str, int] = {}
    tipos_saida: dict[str, int] = {}
    tipos_entrada: dict[str, int] = {}
    for pagamento in pagamentos:
        chave_tipo = f"{pagamento.get('payment_type_id')}/{pagamento.get('payment_method_id')}"
        if direcao_do_pagamento(pagamento, provedor_user_id) == "expense":
            recebedores[id_do_coletor(pagamento)] = recebedores.get(id_do_coletor(pagamento), 0) + 1
            tipos_saida[chave_tipo] = tipos_saida.get(chave_tipo, 0) + 1
        else:
            tipos_entrada[chave_tipo] = tipos_entrada.get(chave_tipo, 0) + 1
    resultado["saidas"] = {
        "recebedoresDistintos": len(recebedores),
        "maioresRecebedores": sorted(recebedores.values(), reverse=True)[:3],
        "porTipo": tipos_saida,
    }
    resultado["entradas"] = {"porTipo": tipos_entrada}

    # Pix: o RECEBEDOR das saidas e sempre o mesmo (indicio de carteira/propria conta) ou varia
    # (lojas)? Usa hash curto do id para comparar sem expor o id de terceiros.
    def _digital(valor: str) -> str:
        return hashlib.sha256(valor.encode("utf-8")).hexdigest()[:8] if valor else ""

    pix_saidas: list[dict[str, Any]] = []
    pix_entradas: list[dict[str, Any]] = []
    for pagamento in pagamentos:
        if str(pagamento.get("payment_method_id") or "") != "pix":
            continue
        eh_saida = direcao_do_pagamento(pagamento, provedor_user_id) == "expense"
        if eh_saida:
            coletor = id_do_coletor(pagamento)
            pix_saidas.append(
                {
                    "recebedor": _digital(coletor),
                    "somosRecebedor": coletor == provedor_user_id,
                    "operationType": str(pagamento.get("operation_type") or ""),
                }
            )
        else:
            pagador = id_do_pagador(pagamento)
            pix_entradas.append(
                {
                    "pagador": _digital(pagador),
                    "somosPagador": pagador == provedor_user_id,
                    "operationType": str(pagamento.get("operation_type") or ""),
                }
            )
    resultado["pixSaidas"] = pix_saidas[:6]
    resultado["pixEntradas"] = pix_entradas[:6]

    # TEMPO REAL: o ultimo aviso do webhook (instante + resultado). Responde "o Mercado Pago esta
    # nos chamando?" sem depender do painel dele — e o mesmo dado do selo em `/mercadopago/status`.
    # Zera quando o processo reinicia (e telemetria de processo, nao historico).
    segredo = bool(settings.mercadopago_webhook_secret.strip())
    resultado["webhook"] = {
        "segredoConfigurado": segredo,
        "urlRegistradaNoPainel": "/api/mercadopago/webhook"
        + ("?secret=<SEGREDO>" if segredo else " (sem segredo)"),
        "ultimoAvisoEm": ultimo_aviso.em,
        "ultimoResultado": ultimo_aviso.resultado,
    }

    return resultado


@router.post("/admin/mercadopago-sync", tags=["infra"])
# 🔄 [FIM: ROTA - ADMIN - MERCADOPAGO CHECK]
# 🔄 [INÍCIO: ROTA - ADMIN - MERCADOPAGO SYNC DO OPERADOR]
def mercadopago_sync_do_operador(
    _: None = Depends(require_operator_key),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Roda a importacao do Mercado Pago pelo OPERADOR (`X-Admin-Key`).

    Dois casos de uso:

    1. **Conserto pontual** sem depender de alguem logado — por exemplo reconciliar o `status`
       de um lancamento que o provedor aprovou DEPOIS da importacao (a captura do cartao de
       debito vira `approved` dias depois de nascer `authorized`);
    2. **Automacao**: um cron do host chama este endpoint de tempos em tempos. O
       `POST /api/mercadopago/sync` normal exige o DONO logado, e um cron nao tem login — aqui a
       credencial e a do operador.

    Nao cria nada a partir do corpo: usa as credenciais do servidor e a CONTA ja sincronizada
    (`mp:<id do usuario no provedor>`) para descobrir o workspace de destino. Devolve o mesmo
    resumo da acao manual, incluindo `statusUpdated`.
    """
    from .mercadopago import _cliente as _cliente_do_provedor, importar_do_provedor

    if not settings.mercadopago_configured:
        raise HTTPException(503, "Mercado Pago nao configurado neste ambiente.")

    try:
        # Mesmo resolvedor do router do Mercado Pago: credenciais do servidor e falha traduzida.
        perfil = _cliente_do_provedor().get_user()
    except MercadoPagoError as erro:
        raise HTTPException(502, str(erro)) from erro

    provedor_user_id = str(perfil.get("id") or "").strip()
    if not provedor_user_id:
        raise HTTPException(502, "O Mercado Pago nao devolveu o id do usuario.")

    conta = db.execute(
        select(Account).where(Account.externalId == external_id_do_usuario(provedor_user_id))
    ).scalars().first()
    if conta is None or not conta.workspaceId:
        raise HTTPException(
            409,
            "Nenhuma conta do Mercado Pago sincronizada ainda: rode \"Importar do Mercado "
            "Pago\" no app uma vez (e ela que define o workspace de destino).",
        )

    workspace = db.get(Workspace, conta.workspaceId)
    return importar_do_provedor(
        db,
        workspace_id=conta.workspaceId,
        dono_id=workspace.userId if workspace is not None else None,
        horas=None,
        dias=None,
    )


@router.get("/admin/counts", tags=["infra"])
# 🔄 [FIM: ROTA - ADMIN - MERCADOPAGO SYNC DO OPERADOR]
# 🔄 [INÍCIO: ROTA - ADMIN - COUNTS]
def counts(
    _: None = Depends(require_operator_key),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Quantos registros existem por recurso (e quantos **sem dono**). Nunca devolve conteudo.

    Existe para responder "o dado esta ai?" sem abrir o banco. Um caso real: o recurso aparece
    vazio no app mesmo com linhas no banco — porque o filtro de posse so mostra `userId` do
    usuario, e as linhas ficaram com dono nulo (dados anteriores ao login / semeados).
    """
    resultado: dict[str, Any] = {}

    for nome, model in RESOURCES.items():
        colunas = {coluna.name for coluna in model.__table__.columns}
        total = db.execute(select(func.count()).select_from(model)).scalar() or 0

        item: dict[str, Any] = {"total": total}
        if "userId" in colunas:
            item["semDono"] = (
                db.execute(
                    select(func.count()).select_from(model).where(model.userId.is_(None))
                ).scalar()
                or 0
            )
        if "workspaceId" in colunas:
            item["semWorkspace"] = (
                db.execute(
                    select(func.count())
                    .select_from(model)
                    .where((model.workspaceId.is_(None)) | (model.workspaceId == ""))
                ).scalar()
                or 0
            )
        resultado[nome] = item

    return resultado


@router.post("/bootstrap/defaults")
@router.post("/bootstrap/categories")
# 🔄 [FIM: ROTA - ADMIN - COUNTS]
# 🔄 [INÍCIO: ROTA - ADMIN - RESTAURAR PADROES]
def restaurar_padroes(
    db: Session = Depends(get_db),
    user: CurrentUser | None = Depends(get_current_user),
) -> dict[str, int]:
    """Recria as **configuracoes padrao do sistema** que estiverem faltando. Idempotente.

    O usuario tem a liberdade de apagar tudo ("Excluir tudo") — esta rota e a VOLTA, usada
    quando ele quiser. Garante, sem duplicar nada e sem desfazer escolhas dele:

    1. um **workspace** (sem ele o app nao tem onde gravar: toda escrita carrega `workspaceId`);
    2. o **conjunto padrao de categorias** que faltar (comparando por NOME — entao renomear
       continua valendo e uma categoria apagada de proposito nao volta sozinha);
    3. as **contas padrao** que faltarem (por nome): sao o ponto de partida para lancar —
       entram com saldo ZERADO, porque saldo e do usuario;
    4. as **metas padrao** que faltarem (por nome), tambem com progresso zerado e sem prazo,
       ligadas a conta padrao de mesmo nome quando ela existir;
    5. os **dados de referencia** (instituicoes), que sao globais e sem dono: o "Excluir tudo"
       nao os toca, mas eles nao existem quando `SEED_DEMO_DATA=false` — garantir aqui mantem a
       lista de instituicoes disponivel.

    Existe porque o `bootstrap` **sai antes** quando o usuario ja tem workspace: sem esta rota,
    quem apagava as categorias ficava sem nenhuma e sem caminho de volta.

    A segunda rota e um alias do caminho anterior (`/bootstrap/categories`), mantido para um
    frontend que ainda esteja em cache chamando o nome antigo.
    """
    user_id = user.id if user else None
    if user_id is None:
        return {}

    criados: dict[str, int] = {}

    # 1) Workspace
    if not owned_workspace_ids(db, user_id):
        db.add(
            Workspace(
                id=str(uuid.uuid4()),
                name=(user.name if user else "") or "Pessoal",
                type="personal",
                userId=user_id,
            )
        )
        db.flush()
        criados["workspaces"] = 1

    # 2) Categorias padrao faltantes (por nome)
    existentes = {
        str(linha.name)
        for linha in db.execute(
            select(Category).where(Category.userId == user_id)
        ).scalars().all()
    }
    criadas = 0
    for modelo in categorias_padrao(user_id):
        if str(modelo["name"]) in existentes:
            continue
        identificador = str(modelo["id"])
        if db.get(Category, identificador) is not None:
            identificador = f"cat_{uuid.uuid4().hex[:16]}"
        db.add(Category(**{**modelo, "id": identificador}))
        criadas += 1
    if criadas:
        criados["categories"] = criadas

    # 3) Contas e 4) METAS padrao faltantes (por NOME, dentro dos workspaces do usuario).
    # So a ESTRUTURA vem do seed (nome, instituicao, tipo, icone, valor-alvo): saldo de
    # conta e progresso de meta sao do usuario, entao entram ZERADOS. O id e gerado aqui
    # porque a chave primaria e global no banco — reaproveitar o id do seed poderia bater
    # com o registro de outro usuario.
    workspaces_do_usuario = owned_workspace_ids(db, user_id)
    if workspaces_do_usuario:
        destino = workspaces_do_usuario[0]
        contas_do_usuario = (
            db.execute(
                select(Account).where(Account.workspaceId.in_(workspaces_do_usuario))
            )
            .scalars()
            .all()
        )
        nomes_das_contas = {str(linha.name) for linha in contas_do_usuario}
        contas_por_nome = {str(linha.name): str(linha.id) for linha in contas_do_usuario}

        criadas_contas = 0
        for modelo in contas_padrao(destino):
            if str(modelo["name"]) in nomes_das_contas:
                continue
            identificador = f"acc_{uuid.uuid4().hex[:16]}"
            db.add(Account(id=identificador, **modelo))
            nomes_das_contas.add(str(modelo["name"]))
            contas_por_nome[str(modelo["name"])] = identificador
            criadas_contas += 1
        if criadas_contas:
            criados["accounts"] = criadas_contas

        nomes_das_metas = {
            str(linha.name)
            for linha in db.execute(
                select(Goal).where(Goal.workspaceId.in_(workspaces_do_usuario))
            )
            .scalars()
            .all()
        }
        criadas_metas = 0
        for modelo in metas_padrao(destino, contas_por_nome):
            if str(modelo["name"]) in nomes_das_metas:
                continue
            db.add(Goal(id=f"goal_{uuid.uuid4().hex[:16]}", **modelo))
            nomes_das_metas.add(str(modelo["name"]))
            criadas_metas += 1
        if criadas_metas:
            criados["goals"] = criadas_metas

    # 5) Dados de referencia (globais, sem dono)
    existentes_inst = set(
        db.execute(select(Institution.id)).scalars().all()
    )
    novas = [item for item in SEED_INSTITUTIONS if item["id"] not in existentes_inst]
    for item in novas:
        db.add(Institution(**item))
    if novas:
        criados["institutions"] = len(novas)

    # 6) Dicionario de palavras-chave (§P12): dado de referencia GLOBAL, como as instituicoes.
    #    Sem ele a categorizacao automatica ficaria sem palavra nenhuma. So entra quando a
    #    tabela esta VAZIA — o usuario pode corrigir/desligar termos sem a rota desfazer.
    if db.query(CategoryKeyword).count() == 0:
        semeadas = palavras_chave_padrao()
        for item in semeadas:
            db.add(CategoryKeyword(**item))
        if semeadas:
            criados["categoryKeywords"] = len(semeadas)

    db.commit()
    return criados


@router.post("/admin/seed")
# 🔄 [FIM: ROTA - ADMIN - RESTAURAR PADROES]
# 🔄 [INÍCIO: ROTA - ADMIN - RUN SEED]
def run_seed(
    payload: dict[str, Any] | None = Body(default=None),
    db: Session = Depends(get_db),
    _: None = Depends(require_operator_key),
) -> dict[str, int]:
    """Semeia os dados de demonstracao nas tabelas vazias (idempotente).

    Nao e funcao do usuario: e operacao de infraestrutura, protegida por `X-Admin-Key`.
    """
    data = payload or {}
    demo = bool(data.get("demo", True))
    return seed_database(db, demo=demo)


@router.post("/admin/import-all")
# 🔄 [FIM: ROTA - ADMIN - RUN SEED]
# 🔄 [INÍCIO: ROTA - ADMIN - IMPORT ALL]
def import_all(
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, int]:
    """Restaura um backup / migra o `localStorage` (formato de `settings.exportAll`).

    Aceita duas formas: `{ "transactions": [...], ... }` ou o envelope completo do
    backup com `data`/`collections`. Com usuario autenticado a importacao e escopada
    (veja `_scoped_insert`); em producao exige autenticacao.
    """
    user_id = user_id_or_anonymous(user_id)

    source = payload.get("data") or payload.get("collections") or payload
    if not isinstance(source, dict):
        raise HTTPException(422, "Payload invalido.")

    # `workspaces` primeiro: os recursos filhos dependem de os workspaces do usuario ja
    # existirem para passarem no escopo de posse.
    ordered = ["workspaces"] + [name for name in source if name != "workspaces"]

    imported: dict[str, int] = {}
    for name in ordered:
        rows = source.get(name)
        if name not in RESOURCES or not isinstance(rows, list):
            continue
        if user_id is None:
            imported[name] = insert_rows(db, name, rows)
        else:
            imported[name] = _scoped_insert(db, name, rows, user_id)
    return imported


@router.post("/admin/reset")
# 🔄 [FIM: ROTA - ADMIN - IMPORT ALL]
# 🔄 [INÍCIO: ROTA - ADMIN - RESET ALL]
def reset_all(
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Apaga TODOS os dados do app (usado pelo botao "Excluir todos os dados").

    - Com usuario: limpa apenas os dados dele — linhas com `userId` dele e linhas dos
      workspaces dele. Dados globais compartilhados (ex.: `institutions`) sao preservados.
    - Sem usuario: limpa tudo **apenas fora de producao** (conveniencia local). Em
      producao a chamada anonima e recusada com 401 (`user_id_or_anonymous`).
    """
    user_id = user_id_or_anonymous(user_id)
    allowed = owned_workspace_ids(db, user_id) if user_id is not None else []

    removed: dict[str, int] = {}
    for name, model in RESOURCES.items():
        columns = {column.name for column in model.__table__.columns}
        statement = delete(model)

        if user_id is not None:
            if "userId" in columns:
                statement = statement.where(model.userId == user_id)
            elif "workspaceId" in columns:
                statement = statement.where(model.workspaceId.in_(allowed))
            else:
                continue  # dado global compartilhado: nao apaga

        removed[name] = int(db.execute(statement).rowcount or 0)

    db.commit()
    return {"removed": removed, "total": sum(removed.values())}


@router.post("/bootstrap")
# 🔄 [FIM: ROTA - ADMIN - RESET ALL]
# 🔄 [INÍCIO: ROTA - ADMIN - BOOTSTRAP]
def bootstrap(
    db: Session = Depends(get_db),
    user: CurrentUser | None = Depends(get_current_user),
) -> dict[str, int]:
    """Primeiro acesso de um usuário: reivindica para ele os registros SEM dono.

    Enquanto o login não existia, os dados viviam sem `userId`. Com o filtro por dono
    ligado, todo esse acervo (incluindo os dados de demonstração) ficaria invisível e o
    app abriria VAZIO no primeiro login. Aqui as linhas com `userId IS NULL` passam a ser
    do usuário.

    Garantias:
    - só toca em linhas **sem dono** — nunca rouba registro de outro usuário;
    - só age se o usuário **ainda não tem workspace** (idempotente: a segunda chamada não
      faz nada), então nunca mistura acervos de quem já usa o sistema.

    Os recursos que herdam o dono do workspace (contas, lançamentos, cartões...) entram
    junto: a posse deles é derivada do workspace, que acabou de ser reivindicado.

    Se, depois disso, o usuário continuar sem workspace, um é criado com o **nome do login**
    (o Google manda `user_metadata.full_name`). Sem workspace nenhum, o app não teria onde
    gravar: toda escrita carrega `workspaceId` e a API exige que o workspace seja do dono —
    era o que fazia o Open Finance responder "Workspace nao pertence ao usuario.".
    """
    user_id = user_id_or_anonymous(user.id if user else None)
    if user_id is None:
        return {}

    ja_tem_workspace = db.execute(
        select(func.count()).select_from(Workspace).where(Workspace.userId == user_id)
    ).scalar()
    if ja_tem_workspace:
        return {}

    reivindicados: dict[str, int] = {}
    for name, model in RESOURCES.items():
        if not _tem_dono_direto(model):
            continue
        resultado = db.execute(
            update(model).where(model.userId.is_(None)).values(userId=user_id)
        )
        reivindicados[name] = int(resultado.rowcount or 0)

    # Sem workspace e sem nada sem dono para adotar (banco novo), cria o workspace inicial
    # com o nome de quem entrou — renomeável depois.
    if not owned_workspace_ids(db, user_id):
        db.add(
            Workspace(
                id=str(uuid.uuid4()),
                name=(user.name if user else "") or "Pessoal",
                type="personal",
                userId=user_id,
            )
        )
        reivindicados["workspaces"] = reivindicados.get("workspaces", 0) + 1

    # Sem categoria nenhuma, toda importacao (extrato ou Open Finance) entraria sem
    # classificacao. Cria o conjunto padrao de receitas e despesas APENAS quando o usuario
    # nao tem nenhuma: quem ja adotou as do seed/demonstracao mantem as suas, e quem apagar
    # depois nao recebe de volta (esta funcao so roda no primeiro acesso).
    ja_tem_categoria = db.execute(
        select(func.count()).select_from(Category).where(Category.userId == user_id)
    ).scalar()
    if not ja_tem_categoria:
        criadas = _criar_categorias_padrao(db, user_id)
        reivindicados["categories"] = reivindicados.get("categories", 0) + criadas

    db.commit()
    return {name: total for name, total in reivindicados.items() if total}


@router.get("/dashboard/summary")
# 🔄 [FIM: ROTA - ADMIN - BOOTSTRAP]
# 🔄 [INÍCIO: ROTA - ADMIN - DASHBOARD SUMMARY]
def dashboard_summary(
    workspaceId: str | None = None,
    month: str | None = None,
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Resumo usado pelos cards do dashboard.

    `month` (`YYYY-MM`) dá PARIDADE DE PERÍODO com o frontend: sem ele o resumo é all-time; com
    ele, receitas/despesas são do mês informado. A classificação vem do espelho
    `domain/finance_rules.py` (mesma regra de `src/lib/financeRules.ts`, §M7) — antes era um
    cálculo inline que podia divergir do frontend.

    `pending` é o previsto de CAIXA em R$ (não mais a contagem de `status == "pending"`):
    pendente/atrasado SEM cartão e SEM transferência (`e_previsto`). `pendingCount` dá a
    quantidade e `pendingItems` diz QUAIS lançamentos entraram no cálculo.

    O payload já traz os números que os CARDS da tela usam, cada um com dono no domínio:
    `balance` (só contas correntes, §Saldo), `patrimonyNet` (§22), `cardOpen` (faturas abertas,
    §11.3) e `movement` (movimentação de patrimônio do mês, §22). Nenhuma regra nova mora aqui —
    o router só MONTA números que já existem no domínio (C3 do plano backend-fonte-unica).
    """
    def _linhas(model: Any) -> list[dict[str, Any]]:
        """Registros AUTORIZADOS (workspace do dono, ou todos os do dono) — mesma regra das rotas."""
        consulta = select(model)
        if workspaceId:
            consulta = consulta.where(model.workspaceId == workspaceId)
        elif user_id is not None:
            consulta = consulta.where(model.workspaceId.in_(owned_workspace_ids(db, user_id)))
        return [row.to_dict() for row in db.execute(consulta).scalars().all()]

    # `todos` guarda a lista INTEIRA: a fatura aberta e a movimentação de patrimônio são
    # snapshots — não podem ser recortados pela janela do mês escolhido.
    todos = _linhas(Transaction)
    transactions = (
        [t for t in todos if str(t.get("date") or "").startswith(month)] if month else todos
    )
    accounts = _linhas(Account)
    cards = _linhas(CreditCard)
    payments = _linhas(CardStatementPayment)
    investimentos = _linhas(Investment)
    itens_de_patrimonio = _linhas(PatrimonyItem)

    # §61: contas `app` com saldo NEGATIVO e SEM ponto de partida ("Ajuste"/"Saldo inicial"). O
    # Dashboard usa isto para AVISAR nos INSIGHTS — o dinheiro que ja' existia antes da janela
    # importada. SOMENTE-LEITURA: NAO cria lancamento (isso e' o `POST /api/lastro/ajustar`).
    alvos = (
        [workspaceId]
        if workspaceId
        else (owned_workspace_ids(db, user_id) if user_id is not None else None)
    )
    contas_sem_ponto_de_partida = contas_sem_lastro(db, workspace_ids=alvos)

    # Fase 5 (plano de lacunas): SAUDE DOS SALDOS — as seis lacunas que o app precisa DENUNCIAR.
    # SOMENTE-LEITURA: a tela usa o `kind` para oferecer a acao (corrigir conta, converter em
    # transferencia, desfazer o lote...). Nada e' criado/corrigido aqui.
    lacunas = lacunas_do_workspace(db, workspace_ids=alvos)

    resumo = totais_do_contrato(transactions)
    income = resumo["receitas"]
    expense = resumo["despesas"]
    # SALDO = soma das contas CORRENTES (§Saldo), pelo dono no dominio (`domain/balances.py`). Antes
    # somava TODAS as contas, divergindo do card do Dashboard (que sempre usou so `checking`).
    balance = saldo_das_contas_correntes(accounts)

    # PATRIMONIO LIQUIDO (§22) e FATURAS ABERTAS (§11.3): donos no dominio; aqui so montamos.
    card_open = faturas_abertas(cards, todos, payments)
    patrimonio = patrimonio_liquido(accounts, investimentos, itens_de_patrimonio, card_open)
    # MOVIMENTACAO DE PATRIMONIO do mes (ou all-time, sem `month`) — neutra no resultado (§22).
    # As CONTAS de investimento entram por TIPO (§22): qualquer conta `investment` que o usuario
    # criar rende aporte/resgate — sem depender de vinculo com meta/item.
    contas_de_investimento = frozenset(
        str(conta.get("id")) for conta in accounts if conta.get("type") == "investment"
    )
    movement = movimentacao_do_mes(todos, month or "", contas_de_investimento)

    # MEDIA MENSAL de DESPESA (§4 da fase 3): fecha com o "Média" da tela de Despesas
    # (`src/lib/totals.ts::totalByType(expenses,'expense') / meses`). É ALL-TIME (independe do `month`):
    # o numerador usa o MESMO contrato (`conta_como_despesa`) e o denominador conta os meses que TEM
    # lançamento de `type == expense` (qualquer status) — espelho de `monthsFromDates`.
    meses_com_despesa = {
        mes_de_competencia(t)
        for t in todos
        if t.get("type") == "expense" and mes_de_competencia(t)
    }
    total_despesa_all_time = sum(
        float(t.get("amount") or 0) for t in todos if conta_como_despesa(t)
    )
    expense_average = (
        round(total_despesa_all_time / len(meses_com_despesa), 2) if meses_com_despesa else 0.0
    )

    # "Pendente" pelo CONTRATO (§M5/§3): previsto de CAIXA = pendente/atrasado SEM cartao e SEM
    # transferencia. Antes contava qualquer `status == "pending"` (incluia cartao e ignorava
    # atrasado), divergindo do frontend. Os itens vao junto para ficar explicito o que entrou.
    pendentes = [t for t in transactions if e_previsto(t)]
    pending = round(sum(float(t.get("amount") or 0) for t in pendentes), 2)
    pending_count = len(pendentes)
    pending_items = [
        {
            "id": t.get("id"),
            "type": t.get("type"),
            "description": t.get("description"),
            "amount": float(t.get("amount") or 0),
            "date": t.get("date"),
            "status": t.get("status"),
        }
        for t in pendentes
    ]

    # §C3/§66: breakdown por CATEGORIA (despesa) e FIXAS x VARIAVEIS do MESMO conjunto `transactions`.
    # `month` ausente = all-time — e o que permite o Dashboard alternar Tudo x Mes SEM o cliente baixar
    # o historico inteiro (a rosca e as fixas/variaveis seguem o recorte).
    by_category: dict[str, float] = {}
    fixed_expense = 0.0
    for _t in transactions:
        if not conta_como_despesa(_t):
            continue
        _valor = float(_t.get('amount') or 0)
        _chave = str(_t.get('categoryId') or '')
        by_category[_chave] = round(by_category.get(_chave, 0.0) + _valor, 2)
        if _t.get('isFixed'):
            fixed_expense += _valor
    fixed_expense = round(fixed_expense, 2)
    variable_expense = round(expense - fixed_expense, 2)

    return {
        "income": income,
        "expense": expense,
        "result": income - expense,
        "byCategory": by_category,
        "fixedExpense": fixed_expense,
        "variableExpense": variable_expense,
        "balance": balance,
        # Numeros dos CARDS, com dono no dominio (C3): patrimonio liquido, faturas abertas e a
        # movimentacao de patrimonio do mes.
        "patrimonyNet": patrimonio["net"],
        "cardOpen": card_open,
        "movement": movement,
        # §61: contas `app` negativas sem ponto de partida — o Dashboard vira um INSIGHT (§Saldo).
        "contasSemLastro": contas_sem_ponto_de_partida,
        # Fase 5: as lacunas de saude dos saldos (lista vazia = tudo saudavel). O Dashboard mostra.
        "lacunas": lacunas,
        "accounts": len(accounts),
        "transactions": len(transactions),
        "pending": pending,
        "pendingCount": pending_count,
        "pendingItems": pending_items,
        # Média mensal de despesa (all-time, §4 da fase 3) — "Média" da tela de Despesas.
        "expenseAverage": expense_average,
        "month": month or "",
    }
# 🔄 [FIM: ROTA - ADMIN - DASHBOARD SUMMARY]
# 🔄 [FIM: ROTA - ADMIN]

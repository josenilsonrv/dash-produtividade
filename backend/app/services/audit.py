# 🔄 [INÍCIO: SERVIÇO - AUDIT]
"""Auditoria das alteracoes em dados financeiros (F3, decisao 11B).

Por que existe: `domain/provenance.py` guarda a ORIGEM do lancamento (de onde ele veio), mas nao
responde "quem alterou o que, quando". A trilha aqui responde.

Regras (decisoes do `docs/prompt-p3-arquitetura-lacunas.md`):

- **11B — so metadados**: quem, quando, recurso, acao, id do registro, origem e resultado. NUNCA
  valor, descricao ou qualquer campo do lancamento: uma copia paralela dos dados seria um passivo
  (LGPD) e um alvo a mais, sem ganho para suporte;
- **leitura nao entra**: GET nunca gera linha (so POST/PUT/PATCH/DELETE em recurso conhecido);
- **falhar ao auditar NAO derruba a requisicao**: a trilha e acessoria; a operacao do usuario e o
  que importa. A falha vira log;
- **11b — retencao de 180 dias**: a poda roda no boot (`podar_auditoria`).

Ponto de coleta UNICO: o middleware `avisar_tempo_real` (`main.py`), que ja intercepta toda escrita
e conhece o usuario (`request.state.user_id`). O cliente nunca escreve na trilha: a tabela fica
fora do CRUD generico (nao esta em `registry.RESOURCES`).
"""
from __future__ import annotations

import json
import logging
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import Request, Response
from sqlalchemy import delete
from sqlalchemy.orm import Session

from ..db import SessionLocal
from ..models import AuditLog
from .realtime import ACOES_POR_METODO

logger = logging.getLogger(__name__)

# Metodo HTTP -> acao auditada. Ausente = nao e escrita (GET/HEAD/OPTIONS ficam de fora).
# O vocabulario e o MESMO do envelope de evento (F4) e vive UMA vez em `services/realtime.py`:
# evento de dominio e trilha de auditoria nomeiam a acao igual.

# Retencao (11b): a trilha nao cresce para sempre.
RETENCAO_DIAS = 180

# Teto do corpo da RESPOSTA que a auditoria olha para achar o id do registro criado. Acima disso
# nao vale o custo: um POST de colecao responde um JSON pequeno (o registro criado).
LIMITE_PARA_LER_O_ALVO = 64 * 1024


# 🔄 [INÍCIO: SERVIÇO - AUDIT - ACAO DO METODO]
def acao_do_metodo(metodo: str) -> str | None:
    """Acao correspondente ao metodo HTTP (ou `None` quando nao e escrita)."""
    return ACOES_POR_METODO.get(metodo.upper())
# 🔄 [FIM: SERVIÇO - AUDIT - ACAO DO METODO]


# 🔄 [INÍCIO: SERVIÇO - AUDIT - RECURSO DO CAMINHO]
def recurso_do_caminho(caminho: str) -> str:
    """Recurso escrito = primeiro segmento depois de `/api/` (vazio fora de `/api` ou no canal)."""
    partes = [parte for parte in caminho.split("/") if parte]
    if len(partes) < 2 or partes[0] != "api" or partes[1] == "ws":
        return ""
    return partes[1][:64]
# 🔄 [FIM: SERVIÇO - AUDIT - RECURSO DO CAMINHO]


# 🔄 [INÍCIO: SERVIÇO - AUDIT - ALVO DO PEDIDO]
def alvo_do_pedido(request: Request) -> str | None:
    """Id do registro afetado, a partir do parametro de caminho (ex.: `{item_id}`).

    Usa o PRIMEIRO parametro: em `/api/imports/{job_id}/confirm/{index}` o alvo e o `job_id`, nao o
    indice da linha. Sem parametro (escrita de colecao, ex.: `PUT /api/categories`), fica nulo.
    """
    for valor in request.path_params.values():
        if isinstance(valor, str) and valor.strip():
            return valor.strip()[:64]
    return None
# 🔄 [FIM: SERVIÇO - AUDIT - ALVO DO PEDIDO]


# 🔄 [INÍCIO: SERVIÇO - AUDIT - DADOS DA RESPOSTA]
def dados_da_resposta(corpo: bytes | None) -> dict[str, Any] | None:
    """Corpo JSON da resposta, quando ele e pequeno e legivel (senao `None`).

    A trilha NAO guarda o corpo — le so os metadados que interessam (`id`/`jobId`/`workspaceId`).
    """
    if not corpo or len(corpo) > LIMITE_PARA_LER_O_ALVO:
        return None
    try:
        dados = json.loads(corpo.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        return None
    return dados if isinstance(dados, dict) else None
# 🔄 [FIM: SERVIÇO - AUDIT - DADOS DA RESPOSTA]


# 🔄 [INÍCIO: SERVIÇO - AUDIT - ALVO DA RESPOSTA]
def alvo_da_resposta(corpo: bytes | None) -> str | None:
    """Id do registro CRIADO/alterado, lido da resposta (POST de colecao nao tem id no caminho)."""
    dados = dados_da_resposta(corpo) or {}
    for chave in ("id", "jobId"):
        valor = dados.get(chave)
        if isinstance(valor, str) and valor.strip():
            return valor.strip()[:64]
    return None
# 🔄 [FIM: SERVIÇO - AUDIT - ALVO DA RESPOSTA]


# 🔄 [INÍCIO: SERVIÇO - AUDIT - WORKSPACE DA RESPOSTA]
def workspace_da_resposta(corpo: bytes | None) -> str | None:
    """Workspace do registro, quando a RESPOSTA o traz.

    Complementa `workspace_do_pedido` no caso mais comum: um `POST /api/transactions` manda o
    `workspaceId` no CORPO do pedido (que a auditoria nao le) e devolve o registro criado, que o
    tem.
    """
    dados = dados_da_resposta(corpo) or {}
    valor = dados.get("workspaceId")
    if isinstance(valor, str) and valor.strip():
        return valor.strip()[:64]
    return None
# 🔄 [FIM: SERVIÇO - AUDIT - WORKSPACE DA RESPOSTA]


# 🔄 [INÍCIO: SERVIÇO - AUDIT - CAPTURAR CORPO]
async def capturar_corpo(resposta: Response) -> tuple[Response, bytes | None]:
    """Bufferiza o corpo da resposta para o middleware poder extrair o `id` do registro criado.

    Devolve uma resposta NOVA com o MESMO corpo (o `Content-Length` e recalculado pelo Starlette,
    entao ele sai do cabecalho copiado). Roda apenas em ESCRITA bem-sucedida — nunca em leitura,
    download ou listagem.
    """
    if not hasattr(resposta, "body_iterator"):
        return resposta, None

    partes = [parte async for parte in resposta.body_iterator]
    corpo = b"".join(partes)
    cabecalhos = {
        chave: valor for chave, valor in resposta.headers.items() if chave.lower() != "content-length"
    }
    nova = Response(
        content=corpo,
        status_code=resposta.status_code,
        headers=cabecalhos,
        media_type=resposta.media_type,
    )
    return nova, corpo
# 🔄 [FIM: SERVIÇO - AUDIT - CAPTURAR CORPO]


# 🔄 [INÍCIO: SERVIÇO - AUDIT - WORKSPACE DO PEDIDO]
def workspace_do_pedido(request: Request, recurso: str) -> str | None:
    """Workspace afetado, QUANDO deriva do PEDIDO (nunca do payload).

    O middleware roda depois da rota: o corpo ja foi consumido, e ler payload para auditar seria
    caro e arriscado. Entao usamos `?workspaceId=`, o parametro de caminho `workspace_id` e, para
    escritas em `workspaces`, o proprio alvo. Fora disso fica nulo — a trilha continua util (autor,
    recurso, acao, id) e o RLS a mantem invisivel para a chave publica.
    """
    por_query = (request.query_params.get("workspaceId") or "").strip()
    if por_query:
        return por_query[:64]

    por_caminho = str(request.path_params.get("workspace_id") or "").strip()
    if por_caminho:
        return por_caminho[:64]

    if recurso == "workspaces":
        return alvo_do_pedido(request)
    return None
# 🔄 [FIM: SERVIÇO - AUDIT - WORKSPACE DO PEDIDO]


# 🔄 [INÍCIO: SERVIÇO - AUDIT - REGISTRAR]
def registrar(
    db: Session,
    *,
    user_id: str | None,
    workspace_id: str | None,
    resource: str,
    action: str,
    target_id: str | None,
    source: str,
    result: str = "ok",
) -> None:
    """Grava UMA linha de auditoria (so metadados).

    Levanta em falha de banco de proposito: quem chama decide o que fazer — o middleware engole e
    segue (auditar e acessorio), enquanto um teste consegue provar o comportamento.
    """
    db.add(
        AuditLog(
            id=str(uuid.uuid4()),
            userId=user_id,
            workspaceId=workspace_id,
            resource=(resource or "")[:64],
            action=(action or "")[:16],
            targetId=target_id,
            at=datetime.now(timezone.utc).isoformat(),
            source=(source or "")[:255],
            result=(result or "ok")[:16],
        )
    )
    db.commit()
# 🔄 [FIM: SERVIÇO - AUDIT - REGISTRAR]


# 🔄 [INÍCIO: SERVIÇO - AUDIT - REGISTRAR ESCRITA]
def registrar_escrita(request: Request, resposta: Response, corpo: bytes | None = None) -> None:
    """Coleta no middleware: decide O QUE auditar e grava. NUNCA levanta excecao.

    - leitura nunca entra (so os metodos de escrita);
    - escrita bem-sucedida entra como `ok`;
    - escrita que FALHOU entra como `error` apenas quando ha usuario autenticado: um atacante
      martelando 401/403 anonimo encheria a tabela sem deixar rastro util;
    - `corpo` (opcional) e o corpo da RESPOSTA de uma escrita bem-sucedida, usado so para achar o
      id do registro criado (`alvo_da_resposta`).
    """
    try:
        recurso = recurso_do_caminho(request.url.path)
        acao = acao_do_metodo(request.method)
        if not recurso or acao is None:
            return

        user_id = getattr(request.state, "user_id", None)
        sucesso = resposta.status_code < 300
        if not sucesso and user_id is None:
            return

        if SessionLocal is None:
            return

        db = SessionLocal()
        try:
            registrar(
                db,
                user_id=user_id,
                workspace_id=workspace_do_pedido(request, recurso) or workspace_da_resposta(corpo),
                resource=recurso,
                action=acao,
                target_id=alvo_do_pedido(request) or alvo_da_resposta(corpo),
                source=f"{request.method} {request.url.path}",
                result="ok" if sucesso else "error",
            )
        finally:
            db.close()
    except Exception:  # noqa: BLE001 - auditar e acessorio: jamais derruba a requisicao
        logger.exception(
            "Auditoria: falha ao registrar a escrita de %s %s (a requisicao segue normalmente).",
            request.method,
            request.url.path,
        )
# 🔄 [FIM: SERVIÇO - AUDIT - REGISTRAR ESCRITA]


# 🔄 [INÍCIO: SERVIÇO - AUDIT - PODAR ANTIGOS]
def podar_antigos(db: Session, dias: int = RETENCAO_DIAS) -> int:
    """Apaga a trilha mais velha que `dias` (11b) e devolve quantas linhas sairam."""
    corte = (datetime.now(timezone.utc) - timedelta(days=dias)).isoformat()
    resultado = db.execute(delete(AuditLog).where(AuditLog.at < corte))
    db.commit()
    return int(resultado.rowcount or 0)
# 🔄 [FIM: SERVIÇO - AUDIT - PODAR ANTIGOS]


# 🔄 [INÍCIO: SERVIÇO - AUDIT - PODAR AUDITORIA]
def podar_auditoria(dias: int = RETENCAO_DIAS) -> int:
    """Poda de boot: o processo sobe com a trilha dentro do prazo. NUNCA derruba o boot."""
    if SessionLocal is None:
        return 0
    try:
        db = SessionLocal()
        try:
            removidas = podar_antigos(db, dias)
        finally:
            db.close()
    except Exception:  # noqa: BLE001 - poda e manutencao, nao pode impedir o servico de subir
        logger.exception("Auditoria: falha ao podar a trilha antiga (o boot segue).")
        return 0

    if removidas:
        logger.info("Auditoria: %s linha(s) mais antigas que %s dias foram removidas.", removidas, dias)
    return removidas
# 🔄 [FIM: SERVIÇO - AUDIT - PODAR AUDITORIA]
# 🔄 [FIM: SERVIÇO - AUDIT]

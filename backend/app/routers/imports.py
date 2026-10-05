# 🔄 [INÍCIO: ROTA - IMPORTS]
"""Importacao de extratos: deduplicacao, conciliacao e desfazer (port de `AppContext`)."""
from __future__ import annotations

import json
import logging
import uuid
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Body, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from ..config import settings
from ..db import get_db
from ..domain.balances import apply_effect, saldo_das_movimentacoes
from ..domain.ignored import (
    origem_do_formato,
    registrar_desfeitos,
    registrar_nao_duplicata,
)
from ..domain.ingest import ingerir_lote
from ..domain.dedup import classify_candidates
from ..domain.lastro import remover_lastro_orfaos
from ..domain.lancamentos import criar as criar_lancamento
from ..domain.pdf import (
    extrair_fragmentos,
    extrair_reguas,
    extrair_texto,
    extrair_texto_layout,
    parse_linhas,
    parse_linhas_fatura,
)
from ..domain.pdf_config import ConfiguracaoInvalida, normalizar_config
from ..domain.pdf_estrutura import (
    agrupar_fragmentos,
    analisar,
    parse_com_configuracao,
    parse_extrato_automatico,
)
from ..domain.pote import aviso_de_movimentacoes_de_pote
from ..models import Account, ImportJob, ImportQueue, Transaction
from ..security import get_current_user_id, owned_workspace_ids
from ..services import storage
from .generic import validate_payload

router = APIRouter(prefix="/api/imports", tags=["importacoes"])

logger = logging.getLogger(__name__)

# Mensagem unica quando o texto do PDF nao rendeu lancamento (antes duplicada no endpoint).
_SEM_LANCAMENTOS = (
    "Nenhum lancamento reconhecido no PDF. Extratos/faturas digitalizados (imagem) "
    "precisam de OCR; nos demais, confira se o texto e selecionavel."
)


# 🔄 [INÍCIO: ROTA - IMPORTS - WORKSPACE OF]
def _workspace_of(payload: dict[str, Any], user_id: str | None, db: Session) -> str | None:
    workspace_id = payload.get("workspaceId")
    if user_id is not None and workspace_id and workspace_id not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, "Workspace nao pertence ao usuario autenticado.")
    return workspace_id
# 🔄 [FIM: ROTA - IMPORTS - WORKSPACE OF]


# 🔄 [INÍCIO: ROTA - IMPORTS - CLEAN ROW]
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
# 🔄 [FIM: ROTA - IMPORTS - CLEAN ROW]


# 🔄 [INÍCIO: ROTA - IMPORTS - CHAVE DO ITEM]
def _chave_do_item(item: dict[str, Any]) -> str:
    """Chave durável de uma linha separada (§R4): o `externalId`, quando existe.

    Sem `externalId` nao ha como lembrar a decisao entre sincronizacoes — nesse caso a linha
    continua sendo decidida a cada vez (melhor perguntar de novo do que gravar errado).
    """
    return str(item.get("externalId") or "").strip()


@router.post("/duplicates-preview")
def duplicates_preview(
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, int]:
    """PREVIA de duplicatas de um lote ANTES de gravar (§2.6).

    O cliente manda as linhas coletadas; o servidor conta quantas ja existem usando o MESMO motor da
    gravacao (`domain/dedup.py::classify_candidates`) sobre os lancamentos AUTORIZADOS. Assim o
    preview deixa de varrer a colecao inteira de `transactions` no navegador (§4 da fase 3).
    """
    workspace_id = payload.get("workspaceId")
    if user_id is not None and workspace_id and workspace_id not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, "Workspace nao pertence ao usuario autenticado.")

    consulta = select(Transaction)
    if workspace_id:
        consulta = consulta.where(Transaction.workspaceId == workspace_id)
    elif user_id is not None:
        consulta = consulta.where(Transaction.workspaceId.in_(owned_workspace_ids(db, user_id)))
    existentes = [linha.to_dict() for linha in db.execute(consulta).scalars().all()]

    candidatos = [c for c in (payload.get("candidates") or []) if isinstance(c, dict)]
    _, duplicatas = classify_candidates(candidatos, existentes)
    return {"duplicates": len(duplicatas)}


@router.post("", status_code=201)
# 🔄 [FIM: ROTA - IMPORTS - CHAVE DO ITEM]
# 🔄 [INÍCIO: ROTA - IMPORTS - IMPORT TRANSACTIONS]
def import_transactions(
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Importa um lote por ARQUIVO pelo mesmo FLUXO das outras origens (§1).

    A coleta (parse + mapeamento + override de categoria) fica no cliente; o TRATAMENTO inteiro
    — deduplicacao, categorizacao final, saldo, `ImportJob` e pareamento — roda em
    `ingerir_lote`, o caminho unico. Possiveis correspondencias NAO entram sozinhas: ficam no
    job para decisao na conciliacao (§44).
    """
    items = payload.get("items") or []
    if not items:
        raise HTTPException(422, "Envie `items` com os lancamentos do extrato.")

    workspace_id = _workspace_of(payload, user_id, db)
    meta = payload.get("meta") or {}

    # DESTINO do lote (§P1): uma CONTA (no proprio item) ou um CARTAO (no topo, §I1). O molde e o
    # fluxo ja sabem ler `cardId`; faltava o HTTP encaminhar. Sem nenhum dos dois o lancamento nao
    # teria onde entrar — nem saldo (conta) nem fatura (cartao) —, entao e 422.
    card_id = str(payload.get("cardId") or "").strip()
    tem_conta = any(str(item.get("accountId") or "").strip() for item in items)
    if not card_id and not tem_conta:
        raise HTTPException(422, "Informe a conta (`accountId` do item) ou o cartao (`cardId`).")
    if card_id:
        # Compra de CARTAO nao tem conta (§I1): a conta so e debitada no pagamento da fatura.
        # Zerar o `accountId` aqui garante que a deduplicacao use o CARTAO como portador (§P2) e
        # que `apply_effect` nao mexa no saldo — dois cartoes com a mesma compra nao colidem.
        items = [{**item, "accountId": ""} for item in items]

    job = ingerir_lote(
        db,
        {
            "workspaceId": workspace_id,
            "cardId": card_id or None,
            "format": meta.get("format"),
            "meta": meta,
            "items": items,
        },
        user_id=user_id,
    )
    if job.job is None:  # nunca acontece com `items` preenchido; rede de seguranca
        raise HTTPException(422, "Nenhum lançamento pôde ser importado.")
    return job.job.to_dict()
# 🔄 [FIM: ROTA - IMPORTS - IMPORT TRANSACTIONS]


# 🔄 [INÍCIO: ROTA - IMPORTS - CONTAGENS DE LINHAS]
def _contagens_de_linhas(ignoradas: int, diagnostico: dict[str, Any]) -> dict[str, Any]:
    """Linhas que ficaram de fora, com os DOIS significados SEPARADOS (§T5).

    `ignored` continua sendo a SOMA (o contrato anterior nao muda). `foraDaTabela`
    (rodape/resumo/legenda repetida) NAO e movimentacao perdida; `naoReconhecidas` (sem data ou
    sem valor) e o que exige acao do usuario. Nos caminhos que nao separam (fatura/legado),
    `naoReconhecidas` recebe o total — a soma nunca mente, apenas nao ha detalhe.
    """
    motivos = {
        str(chave): int(valor) for chave, valor in (diagnostico.get("motivos") or {}).items()
    }
    fora = int(diagnostico.get("foraDaTabela") or 0)
    if "naoReconhecidas" in diagnostico:
        nao = int(diagnostico.get("naoReconhecidas") or 0)
    else:
        nao = max(ignoradas - fora, 0)
    return {
        "ignored": ignoradas,
        "foraDaTabela": fora,
        "naoReconhecidas": nao,
        "motivos": motivos,
    }
# 🔄 [FIM: ROTA - IMPORTS - CONTAGENS DE LINHAS]


# 🔄 [INÍCIO: ROTA - IMPORTS - CONFIG DO FORMULARIO]
def _config_do_formulario(config: str) -> dict[str, Any] | None:
    """`config` (JSON do formulario) -> configuracao VALIDADA. `None` quando nao foi enviada."""
    texto = (config or "").strip()
    if not texto:
        return None
    try:
        bruto = json.loads(texto)
    except json.JSONDecodeError as erro:
        raise HTTPException(422, "Configuracao da estrutura invalida.") from erro
    try:
        return normalizar_config(bruto)
    except ConfiguracaoInvalida as erro:
        raise HTTPException(422, str(erro)) from erro
# 🔄 [FIM: ROTA - IMPORTS - CONFIG DO FORMULARIO]


# 🔄 [INÍCIO: ROTA - IMPORTS - LER PDF]
async def _ler_pdf(file: UploadFile) -> tuple[str, str, list[dict[str, Any]], list[dict[str, Any]]]:
    """Texto simples, texto em MODO LAYOUT, LINHAS POSICIONADAS (x/y) e REGUAS do PDF.

    Os textos sao best-effort; as linhas posicionadas (`visitor_text`) sao o caminho confiavel
    para enxergar colunas e as reguas (`re`/`m`/`l`) dao a grade exata quando o extrato e
    desenhado com linhas.

    ATENCAO: a largura e ESTIMADA por caractere (`space_width`), entao em fonte proporcional ela
    erra — chegando a separar duas colunas por UM espaco (que a leitura por texto nao distingue de
    duas palavras da mesma celula). Para a tabela, o caminho confiavel e `extrair_fragmentos`
    (coordenadas x/y); este texto continua servindo de reserva e para a leitura vertical.
    """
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
    try:
        layout = extrair_texto_layout(conteudo)
    except Exception as erro:  # noqa: BLE001 - sem layout a analise ainda funciona
        logger.info("PDF sem modo layout (%s): %s", file.filename, erro)
        layout = ""
    try:
        posicionado = agrupar_fragmentos(extrair_fragmentos(conteudo))
    except Exception as erro:  # noqa: BLE001 - sem coordenadas resta o texto
        logger.info("PDF sem fragmentos posicionados (%s): %s", file.filename, erro)
        posicionado = []
    try:
        reguas = extrair_reguas(conteudo)
    except Exception as erro:  # noqa: BLE001 - sem reguas a grade e inferida pelo espaco
        logger.info("PDF sem reguas legiveis (%s): %s", file.filename, erro)
        reguas = []
    return texto, layout, posicionado, reguas


@router.post("/pdf/analisar")
# 🔄 [FIM: ROTA - IMPORTS - LER PDF]
# 🔄 [INÍCIO: ROTA - IMPORTS - ANALISAR PDF]
async def analisar_pdf(
    file: UploadFile = File(...),
    workspaceId: str = Form(default=""),
    anoPadrao: int | None = Form(default=None),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Analise ESTRUTURAL do PDF (nao extrai nem grava) — alimenta o configurador opcional.

    Devolve a organizacao detectada, as colunas/elementos com o papel SUGERIDO, uma amostra
    para a tela, a configuracao sugerida, a assinatura do documento (§18) e os avisos. E o
    passo que permite a tela perguntar "Configurar estrutura do extrato?" (§3) sem obrigar
    ninguem a configurar.
    """
    if workspaceId:
        _workspace_of({"workspaceId": workspaceId}, user_id, db)

    texto, layout, posicionado, reguas = await _ler_pdf(file)
    if not (texto.strip() or layout.strip()):
        raise HTTPException(
            422,
            "Nenhum texto no PDF. Se ele for digitalizado (imagem), a importacao precisaria "
            "de OCR.",
        )

    return {
        "fileName": file.filename or "extrato.pdf",
        "chars": len(texto),
        **analisar(texto, layout or None, anoPadrao, posicionado, reguas),
    }


@router.post("/pdf")
# 🔄 [FIM: ROTA - IMPORTS - ANALISAR PDF]
# 🔄 [INÍCIO: ROTA - IMPORTS - PREVIEW PDF]
async def preview_pdf(
    file: UploadFile = File(...),
    workspaceId: str = Form(default=""),
    modo: str = Form(default="extrato"),
    anoPadrao: int | None = Form(default=None),
    cardId: str = Form(default=""),
    config: str = Form(default=""),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Le um **PDF de texto** (extrato ou fatura) e devolve os lancamentos para a tela confirmar.

    Nao grava nada: a confirmacao continua no `POST /api/imports`, com a mesma deduplicacao
    (externalId -> FITID -> hash) e o registro no historico com `format: "PDF"`.

    `modo`:
    - `extrato` (padrao): extrato bancario — `parse_linhas`;
    - `fatura`: fatura de CARTAO — `parse_linhas_fatura` (ignora o resumo e o PAGAMENTO, §P3/§I3),
      usando `anoPadrao` (o ano do CICLO) para datas `dd/mm` sem ano e `cardId` no grupo das
      parcelas (§1.3).

    Configuracao da estrutura (opcional)
    ------------------------------------
    `config` (JSON) e o MODELO do usuario: onde estao a DATA, a DESCRICAO e o VALOR DA
    MOVIMENTACAO, e o que IGNORAR (§5). Ela orienta a leitura e tem prioridade sobre a
    inferencia espacial (§12) — mas o motor continua validando (§13). Sem `config`, o extrator
    tenta a leitura automatica e cai no parser conservador quando nao ha sugestao segura:
    importar NUNCA exige configurar.

    PDF de scanner (imagem) nao tem camada de texto — nesse caso a resposta explica que o
    caminho seria OCR, em vez de devolver uma lista vazia sem motivo.
    """
    if workspaceId:
        _workspace_of({"workspaceId": workspaceId}, user_id, db)

    texto, layout, posicionado, reguas = await _ler_pdf(file)

    if modo.strip().lower() == "fatura":
        lancamentos, ignoradas = parse_linhas_fatura(
            texto, ano_padrao=anoPadrao, card_id=cardId or None
        )
        if not lancamentos:
            raise HTTPException(422, _SEM_LANCAMENTOS)
        return {
            "fileName": file.filename or "extrato.pdf",
            "rows": lancamentos,
            **_contagens_de_linhas(ignoradas, {}),
            "chars": len(texto),
        }

    configuracao = _config_do_formulario(config)
    avisos: list[str] = []
    confianca = "high"
    if configuracao is not None:
        try:
            lancamentos, ignoradas, diagnostico = parse_com_configuracao(
                texto, configuracao, anoPadrao, layout or None, None, posicionado, reguas
            )
        except ConfiguracaoInvalida as erro:
            raise HTTPException(422, str(erro)) from erro
        if diagnostico.get("validations", {}).get("balanceMath") is False:
            confianca = "low"
            avisos.append(
                "Os saldos do PDF nao fecham com os valores configurados: confira a estrutura "
                "antes de importar."
            )
    else:
        analise = analisar(texto, layout or None, anoPadrao, posicionado, reguas)
        automatico = parse_extrato_automatico(
            texto, layout or None, anoPadrao, analise, posicionado, reguas
        )
        if automatico is not None:
            lancamentos, ignoradas, diagnostico, analise = automatico
            confianca = str(analise.get("confidence") or "high")
            avisos = list(analise.get("avisos") or [])
        else:
            lancamentos, ignoradas = parse_linhas(texto, ano_padrao=anoPadrao)
            diagnostico = {"extractionMode": "AUTOMATIC_LEGACY", "organization": None}
            confianca = "low"
            avisos = list(analise.get("avisos") or [])
            if analise.get("ambiguous") or analise.get("suggestedConfig") is None:
                avisos.append(
                    "Nao foi possivel identificar alguns valores com seguranca. "
                    "Configurar a estrutura pode melhorar a precisao."
                )

    if not lancamentos:
        raise HTTPException(422, _SEM_LANCAMENTOS)

    # 🔄 [INÍCIO: ROTA - IMPORTS - HINT DE POTE]
    # Movimentacao de POTE (cofrinho do MP) lida no TEXTO: aviso informativo (nao bloqueia) para o
    # usuario conferir se as DUAS contas (saldo e pote) existem. Dono da deteccao: `domain/pote.py`.
    aviso_pote = aviso_de_movimentacoes_de_pote(texto)
    if aviso_pote:
        avisos.append(aviso_pote)
    # 🔄 [FIM: ROTA - IMPORTS - HINT DE POTE]

    return {
        "fileName": file.filename or "extrato.pdf",
        "rows": lancamentos,
        **_contagens_de_linhas(ignoradas, diagnostico),
        "chars": len(texto),
        "extractionMode": diagnostico.get("extractionMode"),
        "organization": diagnostico.get("organization"),
        "confidence": confianca,
        "avisos": avisos,
        "diagnostics": diagnostico,
    }


# ============ F1: importacao ASSINCRONA (Storage + fila) ============
#
# O caminho SINCRONO (`POST /api/imports`) continua para lotes pequenos. O ASSINCRONO tira o
# trabalho PESADO (dedup sobre o historico + pareamento) de dentro da requisicao (decisao 10A):
# a requisicao so grava o arquivo no Storage e enfileira — nenhum parse/gravacao acontece aqui.
#
# ADAPTACAO DOCUMENTADA: o servidor NAO tem parser de OFX/CSV/Excel (a COLETA e do cliente:
# `src/lib/ofx.ts`, `src/lib/csv.ts`, `read-excel-file`; o PDF tem parser proprio em
# `/api/imports/pdf/*`). Por isso o upload recebe o arquivo ORIGINAL (guardado no bucket privado
# para reprocessar/auditar) JUNTO com os lancamentos JA COLETADOS. O worker baixa o payload e roda
# `ingest.ingerir_lote` — mesmo FLUXO unico, nenhuma regra nova (§4.1).

_FORMATOS_ASSINCRONOS = ("OFX", "CSV", "Excel", "PDF")
# 🔄 [FIM: ROTA - IMPORTS - PREVIEW PDF]


# 🔄 [INÍCIO: ROTA - IMPORTS - ITENS DO FORMULARIO]
def _itens_do_formulario(bruto: str) -> list[dict[str, Any]]:
    """`items` do multipart (JSON) -> lista de candidatos. Falha = 422 legivel."""
    try:
        dados = json.loads(bruto or "[]")
    except json.JSONDecodeError as erro:
        raise HTTPException(422, "Campo `items` nao e um JSON valido.") from erro
    if not isinstance(dados, list) or not dados:
        raise HTTPException(422, "Envie `items` com os lancamentos do extrato.")
    return [item for item in dados if isinstance(item, dict)]
# 🔄 [FIM: ROTA - IMPORTS - ITENS DO FORMULARIO]


# 🔄 [INÍCIO: ROTA - IMPORTS - MENSAGEM ARQUIVO GRANDE]
def _mensagem_arquivo_grande() -> str:
    limite_mb = settings.max_import_bytes / (1024 * 1024)
    return f"Arquivo maior que o limite de {limite_mb:.0f} MB para a importacao assincrona."
# 🔄 [FIM: ROTA - IMPORTS - MENSAGEM ARQUIVO GRANDE]


# 🔄 [INÍCIO: ROTA - IMPORTS - LER UPLOAD]
async def _ler_upload(file: UploadFile) -> bytes:
    """Le o upload RESPEITANDO o teto de tamanho — o excedente nunca e materializado (F6.2).

    `UploadFile.size` ja vem preenchido quando o corpo foi recebido; quando nao vier, a leitura e
    feita em blocos de 1 MB e o limite e checado a cada passo.
    """
    limite = settings.max_import_bytes
    if limite > 0 and file.size is not None and file.size > limite:
        raise HTTPException(413, _mensagem_arquivo_grande())

    blocos: list[bytes] = []
    total = 0
    while True:
        bloco = await file.read(1024 * 1024)
        if not bloco:
            break
        total += len(bloco)
        if limite > 0 and total > limite:
            raise HTTPException(413, _mensagem_arquivo_grande())
        blocos.append(bloco)

    conteudo = b"".join(blocos)
    if not conteudo:
        raise HTTPException(422, "Arquivo vazio.")
    return conteudo


@router.post("/upload", status_code=202)
# 🔄 [FIM: ROTA - IMPORTS - LER UPLOAD]
# 🔄 [INÍCIO: ROTA - IMPORTS - UPLOAD IMPORT]
async def upload_import(
    file: UploadFile = File(...),
    items: str = Form(...),
    workspaceId: str = Form(default=""),
    cardId: str = Form(default=""),
    format: str = Form(default="OFX"),
    fileName: str = Form(default=""),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Enfileira um lote GRANDE: responde imediatamente e o worker processa (F1).

    Devolve `{jobId, status: "pending"}` sem esperar dedup/pareamento — por isso o tempo de
    resposta NAO cresce com o tamanho do lote (`docs/plano-escala-importacao.md` §3.1).
    """
    workspace_id = _workspace_of({"workspaceId": workspaceId}, user_id, db)
    formato = (format or "OFX").strip() or "OFX"
    if formato not in _FORMATOS_ASSINCRONOS:
        raise HTTPException(422, f"Formato nao suportado no envio assincrono: {formato}.")

    candidatos = _itens_do_formulario(items)
    card_id = (cardId or "").strip()
    tem_conta = any(str(item.get("accountId") or "").strip() for item in candidatos)
    if not card_id and not tem_conta:
        raise HTTPException(422, "Informe a conta (`accountId` do item) ou o cartao (`cardId`).")
    if card_id:
        # Compra de CARTAO nao tem conta (§I1): mesma regra do caminho sincrono.
        candidatos = [{**item, "accountId": ""} for item in candidatos]

    conteudo = await _ler_upload(file)
    nome = ((fileName or file.filename or "importacao").strip()) or "importacao"
    job_id = str(uuid.uuid4())

    lote: dict[str, Any] = {
        "workspaceId": workspace_id,
        "cardId": card_id or None,
        "format": formato,
        "meta": {"file": nome, "format": formato},
        "items": candidatos,
    }

    try:
        storage_path = await run_in_threadpool(
            storage.salvar_arquivo,
            conteudo,
            workspace_id=workspace_id,
            job_id=job_id,
            filename=nome,
        )
        # O caminho do ORIGINAL viaja DENTRO do payload: a fila nao duplica a coluna.
        lote["storagePath"] = storage_path
        payload_path = await run_in_threadpool(
            storage.salvar_payload, lote, workspace_id=workspace_id, job_id=job_id
        )
    except storage.StorageIndisponivel as erro:
        raise HTTPException(503, str(erro)) from erro
    except storage.StorageErro as erro:
        raise HTTPException(502, str(erro)) from erro

    agora = datetime.now(timezone.utc).isoformat()
    db.add(
        ImportQueue(
            id=str(uuid.uuid4()),
            jobId=job_id,
            workspaceId=workspace_id,
            userId=user_id,
            status="pending",
            availableAt=agora,
            payloadPath=payload_path,
            createdAt=agora,
        )
    )
    db.commit()
    return {"jobId": job_id, "status": "pending"}


@router.get("/{job_id}/status")
# 🔄 [FIM: ROTA - IMPORTS - UPLOAD IMPORT]
# 🔄 [INÍCIO: ROTA - IMPORTS - IMPORT STATUS]
def import_status(
    job_id: str,
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Estado de um lote ASSINCRONO (F1): `pending|processing|completed|failed|partial`.

    Enquanto o worker nao terminou, o recibo (`ImportJob`) ainda pode NAO existir — o lote esta
    so na fila. Nesse caso o estado vem da propria linha da fila, para a tela ter o que mostrar
    desde o primeiro instante. Mesma autorizacao das demais rotas (dono/workspace).
    """
    job = db.get(ImportJob, job_id)
    if job is not None:
        if user_id is not None and job.workspaceId not in owned_workspace_ids(db, user_id):
            raise HTTPException(403, "Acesso negado.")
        # PROGRESSO (speed/T2): `total` = linhas do lote (`found`) e `processed` = o que ja' saiu do
        # caminho (importados + duplicados + ignorados + possiveis + erros). A tela calcula o %.
        total = int(job.found or 0)
        processed = (
            int(job.imported or 0)
            + int(job.duplicates or 0)
            + int(job.ignored or 0)
            + int(job.possible or 0)
            + int(job.errors or 0)
        )
        return {
            "jobId": job.id,
            "status": job.status or "completed",
            "stage": job.stage or "done",
            "total": total,
            "processed": processed,
            "found": job.found,
            "imported": job.imported,
            "duplicates": job.duplicates,
            "ignored": job.ignored,
            "possible": job.possible or 0,
            "errors": job.errors,
            "error": job.error,
        }

    item = db.execute(select(ImportQueue).where(ImportQueue.jobId == job_id)).scalars().first()
    if item is None:
        raise HTTPException(404, "Importacao nao encontrada.")
    if user_id is not None and item.workspaceId not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, "Acesso negado.")
    return {
        "jobId": job_id,
        "status": item.status,
        # Recibo ainda nao existe (so a linha da fila): a ETAPA e' "queued" ate' o worker comecar.
        "stage": "queued",
        "total": 0,
        "processed": 0,
        "found": 0,
        "imported": 0,
        "duplicates": 0,
        "ignored": 0,
        "possible": 0,
        "errors": 0,
        "error": None,
    }


@router.post("/{job_id}/confirm/{index}")
# 🔄 [FIM: ROTA - IMPORTS - IMPORT STATUS]
# 🔄 [INÍCIO: ROTA - IMPORTS - CONFIRM POSSIBLE ITEM]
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
    # FLUXO ÚNICO (§M3): o item já veio categorizado da prévia (`manual`/`rule`/`provider`…),
    # então a decisão é preservada — a conciliação não reclassifica.
    row = criar_lancamento(
        db,
        data,
        source=origem_do_formato(job.format),
        workspace_id=job.workspaceId,
        import_job_id=job.id,
        reconciled=False,
    )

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
# 🔄 [FIM: ROTA - IMPORTS - CONFIRM POSSIBLE ITEM]
# 🔄 [INÍCIO: ROTA - IMPORTS - DISMISS POSSIBLE ITEM]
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
# 🔄 [FIM: ROTA - IMPORTS - DISMISS POSSIBLE ITEM]
# 🔄 [INÍCIO: ROTA - IMPORTS - UNDO IMPORT]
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
    # Contas do PROVEDOR tocadas pelo lote: o saldo delas e DERIVADO das movimentacoes e precisa
    # ser recalculado depois de remover as linhas (ver o bloco de recalculo abaixo).
    contas_do_provedor: set[str] = set()

    # ANTES de apagar: guarda o `externalId` de cada lancamento — inclusive os ABSORVIDOS por
    # pareamento (`absorbedExternalIds`), que nao existem mais como linha propria. Sem isto o
    # provedor recriaria tudo na proxima sincronizacao, porque a deduplicacao so ve o que existe
    # hoje no banco (o id absorvido sumiu com a perna fundida).
    externos: list[str | None] = []
    for transaction_id in job.transactionIds or []:
        row = db.get(Transaction, transaction_id)
        # So considera o que E do lote: um `ImportJob` apontando para lancamentos de outro lote
        # nao pode registrar os ids deles como desfeitos.
        if row is None or row.importJobId != job.id:
            continue
        externos.append(row.externalId)
        externos.extend(row.absorbedExternalIds or [])
    registrar_desfeitos(db, job.workspaceId, externos, origem_do_formato(job.format))

    for transaction_id in job.transactionIds or []:
        row = db.get(Transaction, transaction_id)
        if row is None:
            continue
        # Remove APENAS o que e do lote: sem esta trava, um lote manipulado apagaria lancamentos
        # de outro lote (sem contar em `removed`).
        if row.importJobId != job.id:
            continue
        # Quem decide o saldo e o `balanceSource` da conta, NUNCA o formato: `adjust_account` ja
        # ignora conta `institution` (o banco manda no valor — Open Finance). Numa conta `app`
        # (manual, arquivo, Mercado Pago) o efeito e revertido normalmente. Um unico caminho.
        apply_effect(db, row.to_dict(), -1)
        contas_do_provedor.update(
            conta_id for conta_id in (row.accountId, row.toAccountId) if conta_id
        )
        db.delete(row)
        removed += 1

    db.delete(job)
    db.flush()

    # RECALCULO DO SALDO DA CONTA DO PROVEDOR (§47/§F1): na conta sincronizada (ex.: Mercado Pago)
    # o numero e a SOMA das movimentacoes, nao um acumulado de `apply_effect` — por isso um residuo
    # antigo (transferencia para a MESMA conta, que e neutra) sobrevivia ao Desfazer e a conta
    # aparecia com valor e ZERO transacoes. Recalcular aqui faz "desfazer importacao" zerar tudo de
    # fato. Conta MANUAL fica de fora: nela o efeito ja foi revertido linha a linha por
    # `apply_effect` (e o CRUD de contas nao deixa o saldo ser digitado).
    for conta_id in contas_do_provedor:
        conta = db.get(Account, conta_id)
        if conta is None or not conta.externalId:
            continue
        if getattr(conta, "balanceSource", "app") != "app":
            continue
        conta.balance = saldo_das_movimentacoes(db, conta.id)

    # LASTRO (§61): o ajuste automatico veio JUNTO com o lote — desfazer leva ele embora. Ele so'
    # sai quando fica ORFAO (sem ele, nenhuma conta tocada fica negativa); se a conta ainda
    # depender do ajuste, ele fica. Vem DEPOIS do recalculo acima: o saldo ja' esta' sem o lote.
    # BLINDADO: uma falha aqui nao pode desfazer o lote que ja' saiu.
    lastros_removidos: list[dict[str, Any]] = []
    try:
        lastros_removidos = remover_lastro_orfaos(db, workspace_ids=[job.workspaceId])
    except Exception:  # noqa: BLE001 - acessorio ao desfazer
        logger.exception("Importacao: falha ao remover o ajuste de lastro orfao; seguindo.")

    db.commit()
    return {"removed": removed, "lastrosRemovidos": len(lastros_removidos)}
# 🔄 [FIM: ROTA - IMPORTS - UNDO IMPORT]
# 🔄 [FIM: ROTA - IMPORTS]

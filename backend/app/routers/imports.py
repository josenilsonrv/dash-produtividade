"""Importacao de extratos: deduplicacao, conciliacao e desfazer (port de `AppContext`)."""
from __future__ import annotations

import json
import logging
import uuid
from typing import Any

from fastapi import APIRouter, Body, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy.orm import Session

from ..db import get_db
from ..domain.balances import apply_effect
from ..domain.ignored import (
    origem_do_formato,
    registrar_desfeitos,
    registrar_nao_duplicata,
)
from ..domain.ingest import ingerir_lote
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
from ..models import ImportJob, Transaction
from ..security import get_current_user_id, owned_workspace_ids
from .generic import validate_payload

router = APIRouter(prefix="/api/imports", tags=["importacoes"])

logger = logging.getLogger(__name__)

# Mensagem unica quando o texto do PDF nao rendeu lancamento (antes duplicada no endpoint).
_SEM_LANCAMENTOS = (
    "Nenhum lancamento reconhecido no PDF. Extratos/faturas digitalizados (imagem) "
    "precisam de OCR; nos demais, confira se o texto e selecionavel."
)


def _workspace_of(payload: dict[str, Any], user_id: str | None, db: Session) -> str | None:
    workspace_id = payload.get("workspaceId")
    if user_id is not None and workspace_id and workspace_id not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, "Workspace nao pertence ao usuario autenticado.")
    return workspace_id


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


def _chave_do_item(item: dict[str, Any]) -> str:
    """Chave durável de uma linha separada (§R4): o `externalId`, quando existe.

    Sem `externalId` nao ha como lembrar a decisao entre sincronizacoes — nesse caso a linha
    continua sendo decidida a cada vez (melhor perguntar de novo do que gravar errado).
    """
    return str(item.get("externalId") or "").strip()


@router.post("", status_code=201)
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


@router.post("/{job_id}/confirm/{index}")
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
        db.delete(row)
        removed += 1

    db.delete(job)
    db.commit()
    return {"removed": removed}

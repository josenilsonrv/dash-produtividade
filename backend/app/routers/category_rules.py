# 🔄 [INÍCIO: ROTA - CATEGORY RULES]
"""Regras de categorizacao persistente por contraparte (§45).

A leitura (`GET /api/categoryRules`) fica no CRUD generico; a ESCRITA vem para ca porque
criar uma regra pode reclassificar lancamentos existentes (`applyNow`) e excluir nao pode
passar pelo CRUD cru.

A regra aponta para `categoryId` (nunca para o nome da categoria): renomear a categoria
nao quebra a regra e nao deixa nome antigo persistido; excluir a categoria roda a cascata
em `routers/categories.py`.
"""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..domain.categorization import (
    LIMITE_DA_CHAVE,
    categoria_por_regra,
    chave,
    decisao_nao_sobrescrivivel,
    texto_da_chave,
    validar_chave,
)
from ..domain.lancamentos import categoria_de_transferencia
from ..models import Account, Category, CategoryRule, Transaction
from ..security import get_current_user_id, owned_workspace_ids

router = APIRouter(prefix="/api/categoryRules", tags=["categoryRules"])

# Teto da reclassificacao retroativa: evita varrer o historico inteiro numa requisicao.
LIMITE_DE_REAPLICACAO = 2000


# 🔄 [INÍCIO: ROTA - CATEGORY RULES - AGORA]
def _agora() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")
# 🔄 [FIM: ROTA - CATEGORY RULES - AGORA]


# 🔄 [INÍCIO: ROTA - CATEGORY RULES - CATEGORIA DO USUARIO]
def _categoria_do_usuario(db: Session, category_id: str, user_id: str | None) -> Category:
    if not category_id:
        raise HTTPException(422, "Informe a categoria da regra.")
    categoria = db.get(Category, category_id)
    if categoria is None:
        raise HTTPException(422, "Categoria nao encontrada.")
    if user_id is not None and categoria.userId not in (None, user_id):
        raise HTTPException(403, "Categoria nao pertence ao usuario.")
    return categoria
# 🔄 [FIM: ROTA - CATEGORY RULES - CATEGORIA DO USUARIO]


# 🔄 [INÍCIO: ROTA - CATEGORY RULES - CONTA DO USUARIO]
def _conta_do_usuario(db: Session, account_id: str, user_id: str | None) -> Account:
    """Conta de DESTINO de uma regra de transferencia (§47): precisa existir e ser do usuario."""
    if not account_id:
        raise HTTPException(422, "Informe a conta de destino.")
    conta = db.get(Account, account_id)
    if conta is None:
        raise HTTPException(422, "Conta de destino nao encontrada.")
    if user_id is not None and conta.workspaceId not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, "Conta de destino nao pertence ao usuario.")
    return conta
# 🔄 [FIM: ROTA - CATEGORY RULES - CONTA DO USUARIO]


# 🔄 [INÍCIO: ROTA - CATEGORY RULES - DO USUARIO]
def _do_usuario(regra: CategoryRule, user_id: str | None) -> None:
    if user_id is not None and regra.userId not in (None, user_id):
        raise HTTPException(403, "Acesso negado.")
# 🔄 [FIM: ROTA - CATEGORY RULES - DO USUARIO]


# 🔄 [INÍCIO: ROTA - CATEGORY RULES - REAPLICAR]
def _reaplicar(db: Session, regra: CategoryRule, user_id: str | None) -> tuple[int, int]:
    """Reclassifica os lancamentos que casam com a regra. Devolve `(reclassificados, ignorados)`.

    E o que faz "categorizar uma vez" valer tambem para o historico. NUNCA sobrescreve:

    - `manual` (escolha do usuario) e `system` (acao de sistema) — §M9/D4;
    - `userEdited` (§50): o que o usuario ASSUMIU (titulo/categoria/tags/notas...) vence a regra,
      igual ao "Reprocessar". `None`/`False` = nunca assumido, continua elegivel.

    `ignorados` conta apenas os que CASARAM com a regra e seriam reclassificados de fato — ruido
    de linhas sem relacao com a regra nao entra na conta.
    """
    if str(regra.type or "") == "transfer":
        # Regra de TRANSFERENCIA (§47) vale para as PROXIMAS importacoes. Converter o historico
        # mudaria o TIPO de lancamentos ja gravados e, com ele, o efeito no saldo — fora do que
        # "aplicar aos anteriores" faz hoje (so reclassifica categoria). Fica para depois.
        return 0, 0
    consulta = select(Transaction)
    if user_id is not None:
        consulta = consulta.where(
            Transaction.workspaceId.in_(owned_workspace_ids(db, user_id))
        )

    regra_dict = regra.to_dict()
    alterados = 0
    ignorados = 0
    for linha in db.execute(consulta).scalars().all():
        if decisao_nao_sobrescrivivel(linha.categorySource) or linha.categoryId == regra.categoryId:
            continue
        if str(regra.type or "both") not in (linha.type, "both"):
            continue
        casou, _ = categoria_por_regra(
            [regra_dict], list(linha.counterparties or []), linha.type, ""
        )
        if not casou:
            continue
        if linha.userEdited:
            ignorados += 1
            continue
        linha.categoryId = regra.categoryId
        linha.categorySource = "rule"
        alterados += 1
        if alterados >= LIMITE_DE_REAPLICACAO:
            break
    return alterados, ignorados


@router.post("", status_code=201)
# 🔄 [FIM: ROTA - CATEGORY RULES - REAPLICAR]
# 🔄 [INÍCIO: ROTA - CATEGORY RULES - CREATE RULE]
def create_rule(
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Cria a regra aprendida uma vez ("sempre categorizar este estabelecimento/pessoa").

    `kind` e `counterpartyId` vem do fator que o usuario escolheu na tela; `source` vazio
    faz a regra valer para TODOS os provedores (MP e Open Finance). Com `applyNow`, os
    lancamentos existentes que casam sao reclassificados.
    """
    # A palavra da regra e ESCOLHA DO USUARIO (aceita uma palavra ou uma frase): o que se cobra
    # e o teto de caracteres — acima dele a chave nunca casaria com a legenda do provedor.
    # Sem esta validacao, um texto maior que a coluna (255) virava erro 500 do banco.
    try:
        pattern = validar_chave(payload.get("pattern"))
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    kind = str(payload.get("kind") or "").strip()
    tipo = str(payload.get("type") or "both")
    to_account_id = str(payload.get("toAccountId") or "").strip() or None
    category_id = str(payload.get("categoryId") or "").strip()
    if tipo == "transfer":
        # Regra de TRANSFERENCIA entre contas proprias (§47): como o dinheiro so mudou de lugar, a
        # categoria e a neutra "Transferencias" (garantida na hora quando nao vier uma). O destino
        # e OPCIONAL — uma ponta so continua sendo transferencia; com destino, o par fica rastreado.
        if to_account_id:
            _conta_do_usuario(db, to_account_id, user_id)
        if not category_id:
            category_id = categoria_de_transferencia(db, user_id=user_id)
    _categoria_do_usuario(db, category_id, user_id)

    match_key = chave(pattern)
    if not match_key:
        raise HTTPException(422, "O nome informado nao tem conteudo utilizavel.")

    existente = db.execute(
        select(CategoryRule).where(
            CategoryRule.matchKey == match_key, CategoryRule.kind == kind
        )
    ).scalars().first()
    if existente is not None:
        _do_usuario(existente, user_id)
        if (
            existente.categoryId != category_id
            or existente.type != tipo
            or (existente.toAccountId or None) != to_account_id
        ):
            existente.categoryId = category_id
            existente.type = tipo
            existente.toAccountId = to_account_id
            existente.updatedAt = _agora()
            db.commit()
            db.refresh(existente)
        return {"rule": existente.to_dict(), "created": False, "applied": 0, "ignored": 0}

    regra = CategoryRule(
        id=str(payload.get("id") or f"rule_{uuid.uuid4().hex[:20]}"),
        userId=user_id,
        kind=kind,
        pattern=pattern,
        matchKey=match_key,
        # Aliases sao AUXILIARES (variantes ja vistas do mesmo nome): os que passam do teto sao
        # descartados — nunca truncados, porque truncar criaria uma variante que ninguem ensinou.
        aliases=[
            texto_da_chave(alias)
            for alias in (payload.get("aliases") or [])
            if alias and len(texto_da_chave(alias)) <= LIMITE_DA_CHAVE
        ],
        counterpartyId=str(payload.get("counterpartyId") or "").strip() or None,
        categoryId=category_id,
        type=tipo,
        toAccountId=to_account_id,
        source=str(payload.get("source") or ""),
        active=True,
        createdAt=_agora(),
        updatedAt=_agora(),
    )
    db.add(regra)

    aplicados, ignorados = (
        _reaplicar(db, regra, user_id) if payload.get("applyNow") else (0, 0)
    )
    db.commit()
    db.refresh(regra)
    return {
        "rule": regra.to_dict(),
        "created": True,
        "applied": aplicados,
        "ignored": ignorados,
    }


@router.put("/{rule_id}")
# 🔄 [FIM: ROTA - CATEGORY RULES - CREATE RULE]
# 🔄 [INÍCIO: ROTA - CATEGORY RULES - UPDATE RULE]
def update_rule(
    rule_id: str,
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Edita uma regra: categoria, tipo, origem, estado (ativa/pausada), nome e destino."""
    regra = db.get(CategoryRule, rule_id)
    if regra is None:
        raise HTTPException(404, "Regra nao encontrada.")
    _do_usuario(regra, user_id)

    if payload.get("categoryId"):
        _categoria_do_usuario(db, str(payload["categoryId"]), user_id)
        regra.categoryId = str(payload["categoryId"])
    if "type" in payload and payload["type"]:
        novo_tipo = str(payload["type"])
        # Virou regra de TRANSFERENCIA (§47) sem categoria propria: usa a neutra "Transferencias".
        if novo_tipo == "transfer" and not regra.categoryId:
            regra.categoryId = categoria_de_transferencia(db, user_id=user_id)
        regra.type = novo_tipo
    if "toAccountId" in payload:
        # Destino e OPCIONAL: `null`/vazio limpa (a regra volta a so converter o tipo).
        novo_destino = str(payload.get("toAccountId") or "").strip() or None
        if novo_destino:
            _conta_do_usuario(db, novo_destino, user_id)
        regra.toAccountId = novo_destino
    if "source" in payload and payload["source"] is not None:
        regra.source = str(payload["source"])
    if "pattern" in payload and payload["pattern"]:
        try:
            novo_pattern = validar_chave(payload["pattern"])
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        regra.pattern = novo_pattern
        regra.matchKey = chave(novo_pattern)
    if "active" in payload and payload["active"] is not None:
        regra.active = bool(payload["active"])

    regra.updatedAt = _agora()
    db.commit()
    db.refresh(regra)
    return regra.to_dict()


@router.delete("/{rule_id}")
# 🔄 [FIM: ROTA - CATEGORY RULES - UPDATE RULE]
# 🔄 [INÍCIO: ROTA - CATEGORY RULES - DELETE RULE]
def delete_rule(
    rule_id: str,
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    regra = db.get(CategoryRule, rule_id)
    if regra is None:
        raise HTTPException(404, "Regra nao encontrada.")
    _do_usuario(regra, user_id)
    db.delete(regra)
    db.commit()
    return {"ok": True}
# 🔄 [FIM: ROTA - CATEGORY RULES - DELETE RULE]
# 🔄 [FIM: ROTA - CATEGORY RULES]

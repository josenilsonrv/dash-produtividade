# 🔄 [INÍCIO: ROTA - PAYROLL]
"""Folha de pagamento sob demanda (§55, R3).

Salario e um ato deliberado: o usuario GERA a folha quando fecha a competencia. Aqui mora a acao
que transforma o cadastro dos colaboradores ativos em lancamentos de custo.

Tres cuidados:

- **Idempotencia por competencia + colaborador** (`folha:<AAAA-MM>:<id>`): gerar duas vezes nao
  paga ninguem em dobro.
- **Encargo por vinculo** (CLT usa o `payrollBurden` do perfil do workspace; MEI/autonomo/PJ = 0):
  o numero vem do perfil tributario, nunca de aliquota inventada.
- **Conta e categoria** caem na padrao do perfil (§48) e na categoria de sistema "Folha de
  pagamento" (R1) quando nao vem no corpo. Sem conta nao ha o que lancar: 422 com mensagem clara.

`preview=true` devolve o que ACONTECERIA sem gravar nada (nem a categoria de sistema).
"""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..domain.defaults import conta_padrao
from ..domain.lancamentos import criar as criar_lancamento
from ..domain.payroll import chave_da_folha, detalhe_do_custo, lancamento_da_folha
from ..domain.system_categories import garantir_categoria_folha
from ..models import Employee, TaxProfile, Transaction
from ..schemas import SCHEMAS_BY_TABLE
from ..security import get_current_user_id, owned_workspace_ids

router = APIRouter(prefix="/api/payroll", tags=["folha"])
SCHEMA_TRANSACTION = SCHEMAS_BY_TABLE["transactions"]


# 🔄 [INÍCIO: ROTA - PAYROLL - VALIDATE TRANSACTION]
def _validate_transaction(payload: dict[str, Any]) -> dict[str, Any]:
    """Valida o lancamento gerado com a mesma regra do CRUD de transacoes."""
    try:
        return SCHEMA_TRANSACTION(**payload).model_dump(exclude_unset=True)
    except ValidationError as exc:
        raise HTTPException(422, exc.errors()) from exc
# 🔄 [FIM: ROTA - PAYROLL - VALIDATE TRANSACTION]


# 🔄 [INÍCIO: ROTA - PAYROLL - PERFIS POR WORKSPACE]
def _perfis_por_workspace(db: Session) -> dict[str, TaxProfile]:
    """Perfil tributario de cada workspace — a fonte do `payrollBurden`."""
    return {
        str(perfil.workspaceId or ""): perfil
        for perfil in db.execute(select(TaxProfile)).scalars().all()
    }


@router.post("/{competencia}/gerar")
# 🔄 [FIM: ROTA - PAYROLL - PERFIS POR WORKSPACE]
# 🔄 [INÍCIO: ROTA - PAYROLL - GERAR FOLHA]
def gerar_folha(
    competencia: str,
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Gera a folha da competencia para os colaboradores ATIVOS.

    `preview=true` devolve `{quantidade, total, itens}` sem gravar; `preview=false` grava todos de
    uma vez (idempotente). Colaborador inativo ou sem salario fica de fora.
    """
    if not competencia:
        raise HTTPException(422, "Informe a competencia (AAAA-MM).")

    vencimento = str(payload.get("vencimento") or "")
    if not vencimento:
        raise HTTPException(422, "Informe a data de vencimento da folha.")

    preview = bool(payload.get("preview"))
    workspace_id = str(payload.get("workspaceId") or "")

    consulta = select(Employee).where(Employee.active.is_(True))
    if workspace_id:
        consulta = consulta.where(Employee.workspaceId == workspace_id)
    elif user_id is not None:
        consulta = consulta.where(Employee.workspaceId.in_(owned_workspace_ids(db, user_id)))
    colaboradores = db.execute(consulta.order_by(Employee.name)).scalars().all()

    # Idempotencia: quem ja tem lancamento nesta competencia nao entra de novo.
    lancados = {
        str(valor)
        for valor in db.execute(
            select(Transaction.externalId).where(Transaction.externalId.like("folha:%"))
        ).scalars().all()
        if valor
    }
    perfis = _perfis_por_workspace(db)

    lancaveis: list[tuple[Employee, TaxProfile | None]] = []
    for colaborador in colaboradores:
        if chave_da_folha(competencia, str(colaborador.id)) in lancados:
            continue
        perfil = perfis.get(str(colaborador.workspaceId or ""))
        _, _, total = detalhe_do_custo(colaborador, perfil)
        if total <= 0:
            continue
        lancaveis.append((colaborador, perfil))

    if not lancaveis:
        return {"quantidade": 0, "total": 0.0, "itens": [], "preview": preview}

    account_id = str(payload.get("accountId") or conta_padrao(db) or "")
    if not account_id:
        raise HTTPException(
            422,
            "Informe a conta da folha ou defina uma conta padrao nas Configuracoes.",
        )

    categoria_informada = str(payload.get("categoryId") or "")

    if preview:
        # PREVIA NAO GRAVA: o savepoint desfaz ate a categoria de sistema recem-criada.
        savepoint = db.begin_nested()
        category_id = categoria_informada or str(garantir_categoria_folha(db, user_id=user_id).id)
        itens: list[dict[str, Any]] = []
        for colaborador, perfil in lancaveis:
            proposta = lancamento_da_folha(
                colaborador,
                perfil,
                competencia=competencia,
                vencimento=vencimento,
                workspace_id=colaborador.workspaceId or "",
                account_id=account_id,
                category_id=category_id,
            )
            if proposta is not None:
                itens.append(proposta)
        savepoint.rollback()
        return {
            "quantidade": len(itens),
            "total": round(sum(float(item["amount"]) for item in itens), 2),
            "itens": itens,
            "preview": True,
        }

    category_id = categoria_informada or str(garantir_categoria_folha(db, user_id=user_id).id)
    # Decisão de categoria: `manual` quando o usuário informou; `system` quando veio da Folha.
    origem_categoria = "manual" if categoria_informada else "system"
    criados: list[dict[str, Any]] = []
    for colaborador, perfil in lancaveis:
        proposta = lancamento_da_folha(
            colaborador,
            perfil,
            competencia=competencia,
            vencimento=vencimento,
            workspace_id=colaborador.workspaceId or "",
            account_id=account_id,
            category_id=category_id,
        )
        if proposta is None:
            continue
        # FLUXO ÚNICO (§M3): categoria de SISTEMA nunca é reclassificada por regra/palavra-chave.
        dados = dict(_validate_transaction(proposta))
        dados["categorySource"] = origem_categoria
        row = criar_lancamento(
            db,
            dados,
            source="payroll",
            workspace_id=colaborador.workspaceId,
            user_id=user_id,
        )
        criados.append(row.to_dict())

    db.commit()
    return {
        "quantidade": len(criados),
        "total": round(sum(float(item["amount"]) for item in criados), 2),
        "itens": criados,
        "preview": False,
    }
# 🔄 [FIM: ROTA - PAYROLL - GERAR FOLHA]
# 🔄 [FIM: ROTA - PAYROLL]

# 🔄 [INÍCIO: ROTA - ANALYTICS]
"""Analytics server-side ADITIVO (F7 — decisao 14B).

O servidor passa a RESPONDER agregacoes; o frontend continua calculando como sempre. Nada foi
removido das telas e `admin.dashboard_summary` nao foi tocado — os endpoints aqui sao uma
segunda forma de ler os MESMOS numeros.

A regra de classificacao NAO e reimplementada: tudo passa por `domain/finance_rules.py`
(espelho de `src/lib/financeRules.ts`), que e a fonte unica. Cada numero destes endpoints tem
teste de paridade contra a regra (`tests/test_analytics.py`), no padrao de
`test_calculos_parity.py` — sem paridade, nao entra.

Contrato equivalente no frontend:
- `/monthly`  ~ `monthlyTotals` / `monthTotals` (competencia: receita paga, despesa por
  competencia, transferencia neutra);
- `/by-category` ~ `totalByCategory`;
- `/previsto` ~ `expectedTotals`;
- `/dre` ~ `buildDre` (`src/lib/dre.ts`, que passa a ser **fallback offline** — §F2).
"""
from __future__ import annotations

from datetime import date
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..domain.dre import build_dre
from ..domain.finance_rules import (
    conta_como_despesa,
    conta_como_receita,
    e_previsto,
    totais as totais_do_contrato,
)
from ..models import Category, CostCenter, Transaction
from ..security import get_current_user_id, owned_workspace_ids

router = APIRouter(prefix="/api/analytics", tags=["analytics"])

MESES_PADRAO = 6
MESES_MAXIMO = 24
TIPOS = ("income", "expense")


# 🔄 [INÍCIO: ROTA - ANALYTICS - MES ATUAL]
def mes_atual() -> str:
    """Mes corrente no formato `YYYY-MM` (fallback quando nao ha dado nenhum)."""
    return date.today().isoformat()[:7]
# 🔄 [FIM: ROTA - ANALYTICS - MES ATUAL]


# 🔄 [INÍCIO: ROTA - ANALYTICS - DESLOCAR MES]
def deslocar_mes(mes: str, delta: int) -> str:
    """Soma `delta` meses a uma chave `YYYY-MM` (delta negativo volta no tempo)."""
    ano, _, numero = mes.partition("-")
    total = int(ano) * 12 + (int(numero) - 1) + delta
    return f"{total // 12:04d}-{total % 12 + 1:02d}"
# 🔄 [FIM: ROTA - ANALYTICS - DESLOCAR MES]


# 🔄 [INÍCIO: ROTA - ANALYTICS - MES ANCORA]
def mes_ancora(transactions: list[dict[str, Any]]) -> str:
    """Mes mais recente com movimento REALIZADO; senao o mais recente; senao o mes atual.

    Mesma ancora de `financialSeries.anchorMonth` (o frontend): a janela acompanha os DADOS e
    nao o relogio — senao lancamentos de um periodo anterior dariam medias zeradas.
    """
    realizado = sorted(
        str(transacao.get("date") or "")[:7]
        for transacao in transactions
        if (conta_como_receita(transacao) or conta_como_despesa(transacao))
        and str(transacao.get("date") or "")
    )
    if realizado:
        return realizado[-1]

    todos = sorted(
        str(transacao.get("date") or "")[:7]
        for transacao in transactions
        if str(transacao.get("date") or "")
    )
    return todos[-1] if todos else mes_atual()
# 🔄 [FIM: ROTA - ANALYTICS - MES ANCORA]


# 🔄 [INÍCIO: ROTA - ANALYTICS - LANCAMENTOS]
def _lancamentos(db: Session, user_id: str | None, workspace_id: str | None) -> list[dict[str, Any]]:
    """Lancamentos autorizados: workspace do dono (403 se nao for) ou todos os do dono.

    Autorizacao IDENTICA as demais rotas (dono/workspace) — a decisao 14B e aditiva em relacao
    ao frontal, nao em relacao a seguranca.
    """
    consulta = select(Transaction)
    if workspace_id:
        if user_id is not None and workspace_id not in owned_workspace_ids(db, user_id):
            raise HTTPException(403, "Workspace nao pertence ao usuario autenticado.")
        consulta = consulta.where(Transaction.workspaceId == workspace_id)
    elif user_id is not None:
        consulta = consulta.where(Transaction.workspaceId.in_(owned_workspace_ids(db, user_id)))
    return [linha.to_dict() for linha in db.execute(consulta).scalars().all()]


@router.get("/monthly")
# 🔄 [FIM: ROTA - ANALYTICS - LANCAMENTOS]
# 🔄 [INÍCIO: ROTA - ANALYTICS - MONTHLY]
def monthly(
    workspaceId: str | None = Query(default=None),
    months: int = Query(default=MESES_PADRAO),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> list[dict[str, Any]]:
    """Ultimos `months` meses de COMPETENCIA: `[{month, income, expense, net}]`.

    Reusa `finance_rules.totais` por mes (a MESMA funcao do `dashboard_summary`) — o recorte e a
    unica coisa nova aqui.
    """
    quantidade = min(max(int(months), 1), MESES_MAXIMO)
    transactions = _lancamentos(db, user_id, workspaceId)
    ancora = mes_ancora(transactions)

    resultado: list[dict[str, Any]] = []
    for indice in range(quantidade - 1, -1, -1):
        chave = deslocar_mes(ancora, -indice)
        do_mes = [
            transacao
            for transacao in transactions
            if str(transacao.get("date") or "").startswith(chave)
        ]
        totais = totais_do_contrato(do_mes)
        resultado.append(
            {
                "month": chave,
                "income": totais["receitas"],
                "expense": totais["despesas"],
                "net": totais["saldo"],
            }
        )
    return resultado


@router.get("/by-category")
# 🔄 [FIM: ROTA - ANALYTICS - MONTHLY]
# 🔄 [INÍCIO: ROTA - ANALYTICS - BY CATEGORY]
def by_category(
    workspaceId: str | None = Query(default=None),
    type: str = Query(default="expense"),
    from_: str | None = Query(default=None, alias="from"),
    to: str | None = Query(default=None),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> list[dict[str, Any]]:
    """Composicao por categoria: `[{categoryId, total}]` pelo CONTRATO.

    `type=income` usa `conta_como_receita`; `type=expense` (padrao) usa `conta_como_despesa`
    (inclui a compra de cartao por competencia, exclui cancelada). `from`/`to` comparam a data
    como string ISO (`YYYY-MM-DD`), o mesmo criterio do resto do projeto.
    """
    tipo = (type or "expense").strip().lower()
    if tipo not in TIPOS:
        raise HTTPException(422, "type deve ser 'income' ou 'expense'.")

    transactions = _lancamentos(db, user_id, workspaceId)

    def entra(transacao: dict[str, Any]) -> bool:
        return conta_como_receita(transacao) if tipo == "income" else conta_como_despesa(transacao)

    acumulado: dict[str, float] = {}
    for transacao in transactions:
        if not entra(transacao):
            continue
        dia = str(transacao.get("date") or "")
        if from_ and dia < from_:
            continue
        if to and dia > to:
            continue
        categoria = str(transacao.get("categoryId") or "")
        acumulado[categoria] = acumulado.get(categoria, 0.0) + float(transacao.get("amount") or 0)

    return [
        {"categoryId": categoria, "total": total}
        for categoria, total in sorted(acumulado.items())
    ]


@router.get("/previsto")
# 🔄 [FIM: ROTA - ANALYTICS - BY CATEGORY]
# 🔄 [INÍCIO: ROTA - ANALYTICS - PREVISTO]
def previsto(
    workspaceId: str | None = Query(default=None),
    month: str | None = Query(default=None),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Previsto: `{income, expense, net}` via `e_previsto` (mesma definicao do frontend).

    `e_previsto` ja deixa de fora cartao e transferencia (o previsto e de CAIXA). Sem `month`, e
    all-time — as duas formas que o Dashboard usa.
    """
    transactions = _lancamentos(db, user_id, workspaceId)
    pendentes = [
        transacao
        for transacao in transactions
        if e_previsto(transacao)
        and (not month or str(transacao.get("date") or "").startswith(month))
    ]
    income = sum(
        float(transacao.get("amount") or 0)
        for transacao in pendentes
        if transacao.get("type") == "income"
    )
    expense = sum(
        float(transacao.get("amount") or 0)
        for transacao in pendentes
        if transacao.get("type") == "expense"
    )
    return {"income": income, "expense": expense, "net": income - expense}
# 🔄 [FIM: ROTA - ANALYTICS - PREVISTO]

# 🔄 [INÍCIO: ROTA - ANALYTICS - CATEGORIAS E CENTROS]
def _categorias(db: Session, user_id: str | None) -> list[dict[str, Any]]:
    """Categorias visiveis para o usuario — MESMA autorizacao do CRUD generico (`userId`)."""
    consulta = select(Category)
    if user_id is not None:
        consulta = consulta.where(Category.userId == user_id)
    return [linha.to_dict() for linha in db.execute(consulta).scalars().all()]


def _centros_de_custo(
    db: Session, user_id: str | None, workspace_id: str | None
) -> list[dict[str, Any]]:
    """Centros de custo do workspace (dono) ou todos os do dono (§49)."""
    consulta = select(CostCenter)
    if workspace_id:
        if user_id is not None and workspace_id not in owned_workspace_ids(db, user_id):
            raise HTTPException(403, "Workspace nao pertence ao usuario autenticado.")
        consulta = consulta.where(CostCenter.workspaceId == workspace_id)
    elif user_id is not None:
        consulta = consulta.where(CostCenter.workspaceId.in_(owned_workspace_ids(db, user_id)))
    return [linha.to_dict() for linha in db.execute(consulta).scalars().all()]
# 🔄 [FIM: ROTA - ANALYTICS - CATEGORIAS E CENTROS]


# 🔄 [INÍCIO: ROTA - ANALYTICS - DRE]
@router.get("/dre")
def dre(
    workspaceId: str | None = Query(default=None),
    month: str | None = Query(default=None),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """DRE de um mes — a MESMA conta de `src/lib/dre.ts` (que passa a ser fallback offline, §F2).

    O calculo mora em `domain/dre.py` (dono unico): este endpoint so monta as ENTRADAS (lancamentos,
    categorias e centros de custo autorizados) e devolve a saida pronta para a tela desenhar. Sem
    `month`, usa o mes-ancora dos dados — o mesmo criterio de `/monthly`.
    """
    transactions = _lancamentos(db, user_id, workspaceId)
    mes = month or mes_ancora(transactions)
    return build_dre(
        mes,
        transactions,
        _categorias(db, user_id),
        _centros_de_custo(db, user_id, workspaceId),
    )
# 🔄 [FIM: ROTA - ANALYTICS - DRE]

# 🔄 [FIM: ROTA - ANALYTICS]

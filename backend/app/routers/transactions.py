# 🔄 [INÍCIO: ROTA - TRANSACTIONS]
"""Transacoes: CRUD com EFEITO NO SALDO das contas (port de `AppContext`).

- Criar/editar/excluir um lancamento pago ajusta o saldo da(s) conta(s).
- Editar reverte o efeito antigo antes de aplicar o novo (evita dupla contagem).
"""
from __future__ import annotations

import logging
import uuid
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from pydantic import ValidationError
from sqlalchemy import String, func, or_, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..domain.balances import assert_pagamento_em_conta_corrente, reconciliar_saldos
from ..domain.dates import today_iso
from ..domain.defaults import conta_padrao
from ..domain.inventory import (
    chave_do_lancamento,
    lancamento_do_movimento,
    natureza_do_movimento,
    valor_do_movimento,
)
from ..domain.installments import (
    antecipar as antecipar_parcelas_dominio,
    cancelar as cancelar_parcelas_dominio,
    criar as criar_parcelamento_dominio,
    editar as editar_parcelas_dominio,
)
from ..domain.lancamentos import (
    atualizar as atualizar_lancamento,
    criar as criar_lancamento,
    remover_lote,
    remover as remover_lancamento,
)
from ..domain.lastro import remover_lastro_orfaos
from ..domain.provenance import INTERNAL_SOURCES, assert_editable
from ..domain.system_categories import garantir_categoria_estoque
from ..models import Account, Category, InventoryMovement, InventoryProduct, Transaction
from ..schemas import SCHEMAS_BY_TABLE
from ..security import get_current_user_id, owned_workspace_ids

router = APIRouter(prefix="/api/transactions", tags=["transactions"])
SCHEMA = SCHEMAS_BY_TABLE["transactions"]

logger = logging.getLogger(__name__)


# 🔄 [INÍCIO: ROTA - TRANSACTIONS - VALIDATE]
def _validate(payload: dict[str, Any]) -> dict[str, Any]:
    try:
        return SCHEMA(**payload).model_dump(exclude_unset=True)
    except ValidationError as exc:
        raise HTTPException(422, exc.errors()) from exc
# 🔄 [FIM: ROTA - TRANSACTIONS - VALIDATE]


# 🔄 [INÍCIO: ROTA - TRANSACTIONS - SCOPED]
def _scoped(db: Session, user_id: str | None):
    statement = select(Transaction)
    if user_id is not None:
        statement = statement.where(Transaction.workspaceId.in_(owned_workspace_ids(db, user_id)))
    return statement
# 🔄 [FIM: ROTA - TRANSACTIONS - SCOPED]


# 🔄 [INÍCIO: ROTA - TRANSACTIONS - SEM CATEGORIA]
def _sem_categoria() -> Any:
    """§64: condicao de "sem categoria" — vazio OU o chute final antigo ("primeira do tipo").

    O `categorySource == "fallback"` e' rede de SEGURANCA para o historico que ainda nao passou pelo
    rebaixamento (`domain/categorization.py::rebaixar_fallback_importado`): com ele, o filtro pega
    tanto a linha NOVA (sem categoria) quanto a ANTIGA (o chute que escondia o lancamento). E' a
    MESMA regua na lista e no `/count`.
    """
    return or_(
        Transaction.categoryId == "",
        Transaction.categoryId.is_(None),
        Transaction.categorySource == "fallback",
    )
# 🔄 [FIM: ROTA - TRANSACTIONS - SEM CATEGORIA]


# 🔄 [INÍCIO: ROTA - TRANSACTIONS - BUSCA EM TODAS AS COLUNAS]
def _busca(termo: str):
    """§65: a BUSCA cobre TODAS as colunas da tela (texto, nomes resolvidos, data e valor).

    Antes casava so a `description`. Agora: descricao + nome ORIGINAL (§53), anotacoes (`notes`), id
    externo, CONTRA-PARTES (JSON — traz o estabelecimento/pessoa), a DATA (`YYYY-MM-DD`), o NOME da
    categoria e o NOME da conta (origem OU destino) — exatamente os valores que a tabela mostra.
    Quando o termo e um NUMERO, casa tambem o VALOR (a coluna e numerica; um `ilike` nela dependeria
    do formato de cada banco). A regua e a MESMA na lista e no `/count`.
    """
    like = f"%{termo}%"
    condicoes = [
        Transaction.description.ilike(like),
        Transaction.originalDescription.ilike(like),
        Transaction.notes.ilike(like),
        Transaction.externalId.ilike(like),
        Transaction.type.ilike(like),
        Transaction.status.ilike(like),
        Transaction.source.ilike(like),
        Transaction.date.ilike(like),
        # Nomes RESOLVIDOS (a tabela mostra o nome, nao o id): categoria e conta (origem/destino).
        Transaction.categoryId.in_(select(Category.id).where(Category.name.ilike(like))),
        Transaction.accountId.in_(select(Account.id).where(Account.name.ilike(like))),
        Transaction.toAccountId.in_(select(Account.id).where(Account.name.ilike(like))),
        # Contra-partes (JSON): o NOME do estabelecimento/pessoa tambem e conteudo da linha.
        func.cast(Transaction.counterparties, String).ilike(like),
    ]
    # A coluna VALOR e numerica: casa por igualdade quando o termo e um numero (aceita virgula).
    for candidato in (termo, termo.replace(",", ".")):
        try:
            condicoes.append(Transaction.amount == float(candidato))
            break
        except ValueError:
            continue
    return or_(*condicoes)
# 🔄 [FIM: ROTA - TRANSACTIONS - BUSCA EM TODAS AS COLUNAS]


# 🔄 [INÍCIO: ROTA - TRANSACTIONS - FILTRAR]
def _filtrar(
    statement: Any,
    *,
    type: str | None = None,
    categoryId: str | None = None,
    semCategoria: bool = False,
    accountId: str | None = None,
    cardId: str | None = None,
    workspaceId: str | None = None,
    status: str | None = None,
    search: str | None = None,
    imported: bool | None = None,
    reconciled: bool | None = None,
    source: str | None = None,
    importJobId: str | None = None,
    goalId: str | None = None,
    investmentId: str | None = None,
    patrimonyItemId: str | None = None,
    from_date: str | None = None,
    to_date: str | None = None,
):
    """§3/§65 — a MESMA régua de filtros da tela de Transações.

    LISTA, `/count` e `/summary` aplicam os filtros por AQUI: assim eles não podem divergir (a
    listagem, o total e os VALORES por categoria/tipo falam SEMPRE do mesmo conjunto). Antes cada
    rota repetia os `if`.
    """
    if type:
        statement = statement.where(Transaction.type == type)
    if categoryId:
        statement = statement.where(Transaction.categoryId == categoryId)
    if semCategoria:
        # §64: "Nao categorizadas" — a fatia que o usuario abre para VERIFICAR e ensinar uma REGRA.
        statement = statement.where(_sem_categoria())
    if accountId:
        # ORIGEM **ou** DESTINO: a MESMA regua de `lib/transactionAccount.ts::pertenceAConta`. Sem
        # isto, filtrar por uma conta que so RECEBE transferencias (o cofrinho) viria vazio.
        statement = statement.where(
            or_(Transaction.accountId == accountId, Transaction.toAccountId == accountId)
        )
    if cardId:
        statement = statement.where(Transaction.cardId == cardId)
    if workspaceId:
        statement = statement.where(Transaction.workspaceId == workspaceId)
    if status:
        statement = statement.where(Transaction.status == status)
    if from_date:
        statement = statement.where(Transaction.date >= from_date)
    if to_date:
        statement = statement.where(Transaction.date <= to_date)
    if search:
        # Busca no SERVIDOR, em TODAS as colunas (§65).
        statement = statement.where(_busca(search))
    if imported is not None:
        # Origem: IMPORTADO (veio de fora) x interno. Mesma definicao de `domain/provenance.py`.
        statement = statement.where(
            Transaction.source.notin_(INTERNAL_SOURCES)
            if imported
            else Transaction.source.in_(INTERNAL_SOURCES)
        )
    if source:
        # Origem EXATA do lancamento (ex.: `stock`): a tela de Estoque le so os que ela gerou.
        statement = statement.where(Transaction.source == source)
    if importJobId:
        # Lote de importacao (§46): o detalhe de um lote le so os lancamentos DELE.
        statement = statement.where(Transaction.importJobId == importJobId)
    if goalId:
        statement = statement.where(Transaction.goalId == goalId)
    if investmentId:
        statement = statement.where(Transaction.investmentId == investmentId)
    if patrimonyItemId:
        # Historico de UMA subcategoria de patrimonio (§22).
        statement = statement.where(Transaction.patrimonyItemId == patrimonyItemId)
    if reconciled is not None:
        # §44: a CONCILIACAO e o estado de um lancamento importado conferido com a base.
        statement = statement.where(Transaction.reconciled == reconciled)
    return statement
# 🔄 [FIM: ROTA - TRANSACTIONS - FILTRAR]


# 🔄 [INÍCIO: ROTA - TRANSACTIONS - PAGO SO EM CONTA CORRENTE]
def _assert_pagamento(db: Session, dados: dict[str, Any]) -> None:
    """§59: PAGO so em CONTA CORRENTE — recusa (422) ANTES de mexer no saldo da conta.

    A regra e do dominio (`balances.assert_pagamento_em_conta_corrente`); aqui ela vira resposta
    HTTP, no MESMO lugar em que os fatos de um lancamento importado sao conferidos (§50).
    """
    try:
        assert_pagamento_em_conta_corrente(db, dados)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
# 🔄 [FIM: ROTA - TRANSACTIONS - PAGO SO EM CONTA CORRENTE]


# 🔄 [INÍCIO: ROTA - TRANSACTIONS - CATEGORIA CHAVE]
@router.get("/today")
# 🔄 [FIM: ROTA - TRANSACTIONS - CATEGORIA CHAVE]
# 🔄 [INÍCIO: ROTA - TRANSACTIONS - TODAY]
def today() -> dict[str, str]:
    """Data de hoje do servidor (usada como referencia para gerar ocorrencias)."""
    return {"today": today_iso()}


# 🔄 [FIM: ROTA - TRANSACTIONS - TODAY]
# 🔄 [INÍCIO: ROTA - TRANSACTIONS - MESES]
@router.get("/months")
def list_months(
    type: str | None = None,
    workspaceId: str | None = Query(None, alias="workspaceId"),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> list[str]:
    """Meses (`YYYY-MM`) com algum lancamento no workspace — para o filtro do EXTRATO (§T3).

    Fatia-por-periodo: a tela monta o seletor de mes por aqui, sem precisar trazer a colecao de
    transacoes INTEIRA so para descobrir quais meses existem. Ja vem do mais novo para o mais antigo.

    Com `type` (ex.: `income`), so entram os meses que TEM lancamento daquele tipo — e o que deixa a
    tela de Receitas listar so os meses com receita sem varrer o historico (§3.2).
    """
    statement = select(Transaction.date)
    if user_id is not None:
        statement = statement.where(Transaction.workspaceId.in_(owned_workspace_ids(db, user_id)))
    if workspaceId:
        statement = statement.where(Transaction.workspaceId == workspaceId)
    if type:
        statement = statement.where(Transaction.type == type)
    meses = {str(data)[:7] for data in db.execute(statement).scalars().all() if data}
    return sorted(meses, reverse=True)
# 🔄 [FIM: ROTA - TRANSACTIONS - MESES]


# 🔄 [INÍCIO: ROTA - TRANSACTIONS - LIST TRANSACTIONS]
@router.get("")
def list_transactions(
    type: str | None = None,
    categoryId: str | None = Query(None, alias="categoryId"),
    accountId: str | None = Query(None, alias="accountId"),
    cardId: str | None = Query(None, alias="cardId"),
    workspaceId: str | None = Query(None, alias="workspaceId"),
    status: str | None = None,
    search: str | None = None,
    imported: bool | None = None,
    reconciled: bool | None = None,
    source: str | None = None,
    importJobId: str | None = None,
    goalId: str | None = None,
    investmentId: str | None = None,
    patrimonyItemId: str | None = None,
    from_date: str | None = Query(None, alias="from"),
    to_date: str | None = Query(None, alias="to"),
    semCategoria: bool = False,
    limit: int | None = Query(None, ge=1, le=1000),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> list[dict[str, Any]]:
    # §3/§65: a MESMA régua de filtros — LISTA, `/count` e `/summary` aplicam por `_filtrar`.
    statement = _filtrar(
        _scoped(db, user_id),
        type=type,
        categoryId=categoryId,
        semCategoria=semCategoria,
        accountId=accountId,
        cardId=cardId,
        workspaceId=workspaceId,
        status=status,
        search=search,
        imported=imported,
        reconciled=reconciled,
        source=source,
        importJobId=importJobId,
        goalId=goalId,
        investmentId=investmentId,
        patrimonyItemId=patrimonyItemId,
        from_date=from_date,
        to_date=to_date,
    )

    # Ordem ESTAVEL para a fatia paginada: data (mais nova primeiro) e, no empate, o id.
    statement = statement.order_by(Transaction.date.desc(), Transaction.id)
    if offset:
        statement = statement.offset(offset)
    if limit is not None:
        statement = statement.limit(limit)
    return [row.to_dict() for row in db.execute(statement).scalars().all()]


@router.get("/count")
# 🔄 [FIM: ROTA - TRANSACTIONS - LIST TRANSACTIONS]
# 🔄 [INÍCIO: ROTA - TRANSACTIONS - COUNT TRANSACTIONS]
def count_transactions(
    type: str | None = None,
    categoryId: str | None = Query(None, alias="categoryId"),
    accountId: str | None = Query(None, alias="accountId"),
    cardId: str | None = Query(None, alias="cardId"),
    workspaceId: str | None = Query(None, alias="workspaceId"),
    status: str | None = None,
    search: str | None = None,
    imported: bool | None = None,
    reconciled: bool | None = None,
    source: str | None = None,
    importJobId: str | None = None,
    goalId: str | None = None,
    investmentId: str | None = None,
    patrimonyItemId: str | None = None,
    from_date: str | None = Query(None, alias="from"),
    to_date: str | None = Query(None, alias="to"),
    semCategoria: bool = False,
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, int]:
    """Total de transacoes com os MESMOS filtros da lista (T3 — fatia paginada).

    Existe para a tela de Lancamentos paginar por fatia sem baixar a colecao inteira so para saber
    "existem mais N". Mesma regua de conta (origem OU destino) e mesma busca da lista.
    """
    statement = _filtrar(
        _scoped(db, user_id),
        type=type,
        categoryId=categoryId,
        semCategoria=semCategoria,
        accountId=accountId,
        cardId=cardId,
        workspaceId=workspaceId,
        status=status,
        search=search,
        imported=imported,
        reconciled=reconciled,
        source=source,
        importJobId=importJobId,
        goalId=goalId,
        investmentId=investmentId,
        patrimonyItemId=patrimonyItemId,
        from_date=from_date,
        to_date=to_date,
    )

    total = db.scalar(select(func.count()).select_from(statement.subquery()))
    return {"total": int(total or 0)}
# 🔄 [FIM: ROTA - TRANSACTIONS - COUNT TRANSACTIONS]


# 🔄 [INÍCIO: ROTA - TRANSACTIONS - SUMMARY]
@router.get("/summary")
def transactions_summary(
    type: str | None = None,
    categoryId: str | None = Query(None, alias="categoryId"),
    accountId: str | None = Query(None, alias="accountId"),
    cardId: str | None = Query(None, alias="cardId"),
    workspaceId: str | None = Query(None, alias="workspaceId"),
    status: str | None = None,
    search: str | None = None,
    imported: bool | None = None,
    reconciled: bool | None = None,
    source: str | None = None,
    importJobId: str | None = None,
    goalId: str | None = None,
    investmentId: str | None = None,
    patrimonyItemId: str | None = None,
    from_date: str | None = Query(None, alias="from"),
    to_date: str | None = Query(None, alias="to"),
    semCategoria: bool = False,
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """§66 — VALORES por TIPO e por CATEGORIA dos lançamentos FILTRADOS (mesma régua da lista).

    A tela de Transações mostra os totais de TODAS as categorias e tipos, atualizados pelos filtros
    (espelho de Despesas/Receitas). Como a lista é PAGINADA, não dá para somar a fatia visível: aqui
    o servidor agrega o conjunto INTEIRO que casa com os filtros. `byType` traz `income`/`expense`/
    `transfer`; `byCategory` é o mapa `categoryId -> total` (`""` = sem categoria, §64).
    """
    statement = _filtrar(
        _scoped(db, user_id),
        type=type,
        categoryId=categoryId,
        semCategoria=semCategoria,
        accountId=accountId,
        cardId=cardId,
        workspaceId=workspaceId,
        status=status,
        search=search,
        imported=imported,
        reconciled=reconciled,
        source=source,
        importJobId=importJobId,
        goalId=goalId,
        investmentId=investmentId,
        patrimonyItemId=patrimonyItemId,
        from_date=from_date,
        to_date=to_date,
    )
    by_type: dict[str, float] = {"income": 0.0, "expense": 0.0, "transfer": 0.0}
    by_category: dict[str, float] = {}
    total = 0
    for linha in db.execute(statement).scalars().all():
        total += 1
        valor = float(linha.amount or 0)
        by_type[linha.type] = round(by_type.get(linha.type, 0.0) + valor, 2)
        chave = str(linha.categoryId or "")
        by_category[chave] = round(by_category.get(chave, 0.0) + valor, 2)
    return {"byType": by_type, "byCategory": by_category, "total": total}
# 🔄 [FIM: ROTA - TRANSACTIONS - SUMMARY]


@router.post("", status_code=201)
# 🔄 [INÍCIO: ROTA - TRANSACTIONS - CREATE TRANSACTION]
def create_transaction(
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    data = _validate(payload)
    data.setdefault("id", payload.get("id") or str(uuid.uuid4()))
    # §53: o NOME ORIGINAL nasce junto com o lancamento e nunca mais muda. Em lancamento
    # importado e a legenda do provedor/arquivo; no digitado a mao, o proprio titulo digitado.
    # E o que a janela de edicao mostra e o que o "Restaurar > resetar dados" devolve.
    data.setdefault("originalDescription", str(data.get("description") or ""))
    if user_id is not None and data.get("workspaceId"):
        if data["workspaceId"] not in owned_workspace_ids(db, user_id):
            raise HTTPException(403, "Workspace nao pertence ao usuario autenticado.")
    if db.get(Transaction, data["id"]) is not None:
        raise HTTPException(409, "Ja existe uma transacao com esse id.")

    # §59: um lancamento PAGO so pode estar numa CONTA CORRENTE — e o que garante que "pago"
    # sempre mexa no Saldo. A recusa vem ANTES de criar: nada e gravado e nenhum saldo se move.
    _assert_pagamento(db, data)

    # FLUXO ÚNICO (§M3): defaults + categorização (M9) + efeito no saldo + proveniência.
    row = criar_lancamento(
        db,
        data,
        source="manual",
        workspace_id=data.get("workspaceId"),
        user_id=user_id,
    )
    db.commit()
    db.refresh(row)
    return row.to_dict()


@router.put("/{transaction_id}")
# 🔄 [FIM: ROTA - TRANSACTIONS - CREATE TRANSACTION]
# 🔄 [INÍCIO: ROTA - TRANSACTIONS - UPDATE TRANSACTION]
def update_transaction(
    transaction_id: str,
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    row = db.get(Transaction, transaction_id)
    if row is None:
        raise HTTPException(404, "Transacao nao encontrada.")
    if user_id is not None and row.workspaceId not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, "Acesso negado.")

    data = _validate(payload)
    data.pop("id", None)

    # §50: lancamento IMPORTADO — os FATOS do extrato (valor, data, conta, cartao) e o VINCULO com
    # a importacao nao se reescrevem; tipo, destino, titulo, categoria e anotacoes sao do usuario.
    # A checagem vem ANTES de reverter o efeito no saldo, senao uma recusa deixaria o saldo pela
    # metade.
    try:
        assert_editable(row, data)
    except ValueError as exc:
        raise HTTPException(409, str(exc)) from exc

    # §59: quem edita pode mover a CONTA ou a SITUACAO — a conferencia usa o resultado final
    # (`row` + o que o payload muda), nunca so o payload. Vem antes de reverter o efeito antigo.
    _assert_pagamento(db, {**row.to_dict(), **data})

    # FLUXO ÚNICO (§M3): reverte o efeito anterior, aplica o novo e cuida da proveniência
    # (`manual` na categoria + `userEdited` — §45/§50).
    atualizar_lancamento(db, row, data)
    db.commit()
    db.refresh(row)
    return row.to_dict()


@router.delete("/{transaction_id}")
# 🔄 [FIM: ROTA - TRANSACTIONS - UPDATE TRANSACTION]
# 🔄 [INÍCIO: ROTA - TRANSACTIONS - DELETE TRANSACTION]
def delete_transaction(
    transaction_id: str,
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, bool]:
    row = db.get(Transaction, transaction_id)
    if row is None:
        raise HTTPException(404, "Transacao nao encontrada.")
    if user_id is not None and row.workspaceId not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, "Acesso negado.")

    remover_lancamento(db, row)
    db.commit()
    return {"ok": True}


@router.post("/bulk-delete")
# 🔄 [FIM: ROTA - TRANSACTIONS - DELETE TRANSACTION]
# 🔄 [INÍCIO: ROTA - TRANSACTIONS - BULK DELETE]
def bulk_delete_transactions(
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """EXCLUSAO EM LOTE: remove VARIOS lancamentos numa UNICA operacao (uma transacao).

    Antes a tela disparava um `DELETE /api/transactions/{id}` por alvo — N requisicoes, N commits e
    N re-bases do saldo (era a demora relatada). Aqui e' o caminho de LOTE: reverte o efeito de cada
    linha (`remover_lote`), remove o lastro orfao e RE-BASEIA as contas `app` do workspace UMA vez
    (`reconciliar_saldos`), tudo num commit. So entram linhas ESCOPADAS ao usuario/workspace (mesma
    trava das demais rotas). Devolve o MESMO contrato do Desfazer importacao.
    """
    ids = [str(item) for item in (payload.get("transactionIds") or []) if str(item).strip()]
    if not ids:
        return {"removed": 0, "lastrosRemovidos": 0, "saldosReconciliados": 0}

    workspace_id = str(payload.get("workspaceId") or "")
    statement = _scoped(db, user_id).where(Transaction.id.in_(ids))
    if workspace_id:
        statement = statement.where(Transaction.workspaceId == workspace_id)
    rows = db.execute(statement).scalars().all()

    workspaces = {str(row.workspaceId) for row in rows if row.workspaceId}
    removidos = remover_lote(db, rows)
    db.flush()

    # LASTRO (§61): o ajuste automatico so' sai quando fica ORFAO (sem ele, nenhuma conta tocada
    # fica negativa) — mesmo comportamento do Desfazer. BLINDADO: uma falha aqui nao pode desfazer a
    # exclusao que ja' saiu.
    lastros_removidos: list[dict[str, Any]] = []
    if workspaces:
        try:
            lastros_removidos = remover_lastro_orfaos(db, workspace_ids=list(workspaces))
        except Exception:  # noqa: BLE001 - acessorio a exclusao
            logger.exception("Exclusao em lote: falha ao remover o lastro orfao; seguindo.")

    # RE-BASE (§F1/§Saldo): numa conta `app` o saldo e' a SOMA dos lancamentos — re-baseia as contas
    # do workspace UMA vez, em vez de recalcular por linha.
    saldos_reconciliados = reconciliar_saldos(db, list(workspaces)) if workspaces else 0

    db.commit()
    return {
        "removed": removidos,
        "lastrosRemovidos": len(lastros_removidos),
        "saldosReconciliados": saldos_reconciliados,
    }
# 🔄 [FIM: ROTA - TRANSACTIONS - BULK DELETE]
@router.patch("/{transaction_id}/reconciliation")
# 🔄 [INÍCIO: ROTA - TRANSACTIONS - SET RECONCILIATION]
def set_reconciliation(
    transaction_id: str,
    reconciled: bool = Body(..., embed=True),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Marca/desmarca a conciliacao de um lancamento (§44)."""
    row = db.get(Transaction, transaction_id)
    if row is None:
        raise HTTPException(404, "Transacao nao encontrada.")
    if user_id is not None and row.workspaceId not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, "Acesso negado.")
    row.reconciled = reconciled
    db.commit()
    db.refresh(row)
    return row.to_dict()


@router.post("/reconcile/pending")
# 🔄 [FIM: ROTA - TRANSACTIONS - SET RECONCILIATION]
# 🔄 [INÍCIO: ROTA - TRANSACTIONS - MARK PENDING AS RECONCILED]
def mark_pending_as_reconciled(
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, int]:
    """Marca como conciliados todos os lancamentos importados ainda pendentes."""
    rows = db.execute(_scoped(db, user_id).where(Transaction.reconciled.is_(False))).scalars().all()
    for row in rows:
        row.reconciled = True
    db.commit()
    return {"reconciled": len(rows)}


@router.post("/from-inventory/{movement_id}")
# 🔄 [FIM: ROTA - TRANSACTIONS - MARK PENDING AS RECONCILED]
# 🔄 [INÍCIO: ROTA - TRANSACTIONS - LANCAR MOVIMENTACAO DE ESTOQUE]
def lancar_movimentacao_de_estoque(
    movement_id: str,
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """§54: grava o lancamento que uma movimentacao de estoque gera.

    Compra (o dinheiro saiu para fora do sistema) vira **custo**; venda vira **receita**. Perda,
    quebra e ajuste mexem na QUANTIDADE, nao no caixa — nesses casos a resposta traz
    `created: false` e o motivo, em vez de criar um lancamento fantasma.

    Idempotente pela chave `estoque:<id>`: chamar de novo devolve o lancamento que ja existe.
    Quem informa a conta e a categoria (a tela usa a conta padrao e sugere uma de estoque).
    """
    movimento = db.get(InventoryMovement, movement_id)
    if movimento is None:
        raise HTTPException(404, "Movimentacao de estoque nao encontrada.")
    if user_id is not None and movimento.workspaceId not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, "Acesso negado.")

    produto = db.get(InventoryProduct, movimento.productId)
    if produto is None:
        raise HTTPException(422, "Movimentacao sem produto: nao ha valor a lancar.")

    # Idempotencia: a chave e a propria movimentacao de estoque.
    existente = db.execute(
        select(Transaction).where(Transaction.externalId == chave_do_lancamento(movimento))
    ).scalars().first()
    if existente is not None:
        return {"created": False, "reason": "ja_lancado", "transaction": existente.to_dict()}

    # Perda, quebra e ajuste mexem na QUANTIDADE, nao no caixa: nem criam lancamento fantasma,
    # nem a categoria de sistema (nao ha o que lancar).
    if natureza_do_movimento(movimento) is None or valor_do_movimento(produto, movimento) <= 0:
        return {"created": False, "reason": "movimento_sem_dinheiro", "transaction": None}

    # Conta: a informada ou a PADRAO do perfil (§48). Sem nenhuma delas nao ha o que lancar —
    # melhor recusar com mensagem clara do que gravar na conta errada.
    account_id = str(payload.get("accountId") or conta_padrao(db) or "")
    if not account_id:
        raise HTTPException(
            422,
            "Informe a conta do lancamento ou defina uma conta padrao nas Configuracoes.",
        )

    # Categoria: a informada ou a categoria de sistema "Estoque", criada na primeira vez (R1).
    category_id = str(payload.get("categoryId") or "")
    if not category_id:
        category_id = str(garantir_categoria_estoque(db, user_id=user_id).id)

    proposta = lancamento_do_movimento(
        produto,
        movimento,
        workspace_id=movimento.workspaceId or "",
        account_id=account_id,
        category_id=category_id,
        subcategory_id=payload.get("subcategoryId"),
        cost_center_id=payload.get("costCenterId"),
    )
    if proposta is None:
        return {"created": False, "reason": "movimento_sem_dinheiro", "transaction": None}

    # FLUXO ÚNICO (§M3): a decisão de categoria do ESTOQUE é de SISTEMA (nunca sobrescrita).
    dados = dict(_validate(proposta))
    dados["categorySource"] = "system"
    row = criar_lancamento(
        db,
        dados,
        source="stock",
        workspace_id=movimento.workspaceId,
        user_id=user_id,
    )
    db.commit()
    db.refresh(row)
    return {"created": True, "reason": "", "transaction": row.to_dict()}


@router.post("/anticipate")
# 🔄 [FIM: ROTA - TRANSACTIONS - LANCAR MOVIMENTACAO DE ESTOQUE]
# 🔄 [INÍCIO: ROTA - TRANSACTIONS - ANTECIPAR PARCELAS]
def antecipar_parcelas(
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Antecipa parcelas (§9/A + Modelo 1): quitação real no ciclo em que ela acontece.

    - Parcela de CARTÃO: a competência vai para o ciclo alvo (padrão: ciclo atual) e o ciclo é
      PAGO uma vez — a parcela fica quitada pelo `CardStatementPayment` (§D1=A). O `status` da
      compra não muda.
    - Parcela SEM cartão: vira PAGA (efeito no caixa) e a data vai para o mês da quitação.

    É o único caminho da tela de Parcelamentos para antecipar — antes ela mandava `status='paid'`
    direto, o que não quitava nada no cartão.
    """
    workspace_id = payload.get("workspaceId")
    if user_id is not None and workspace_id and workspace_id not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, "Workspace nao pertence ao usuario autenticado.")

    ids = [str(item) for item in (payload.get("transactionIds") or [])]
    # §59: quando a antecipacao DEBITA uma conta (o ciclo do cartao e quitado nela), ela tem de ser
    # corrente. Sem conta escolhida nada sai de lugar nenhum — segue como sempre foi.
    if payload.get("accountId"):
        _assert_pagamento(
            db,
            {"status": "paid", "type": "transfer", "accountId": payload.get("accountId")},
        )
    try:
        resultado = antecipar_parcelas_dominio(
            db,
            transaction_ids=ids,
            workspace_id=workspace_id,
            target_month=payload.get("targetMonth"),
            account_id=payload.get("accountId"),
        )
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    db.commit()
    return resultado


@router.post("/installments/cancel")
# 🔄 [FIM: ROTA - TRANSACTIONS - ANTECIPAR PARCELAS]
# 🔄 [INÍCIO: ROTA - TRANSACTIONS - CANCELAR PARCELAS]
def cancelar_parcelas(
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """CANCELA parcelas em aberto (§9/A + Modelo 1) — ação de domínio.

    O `PUT /api/transactions` recusaria (`status` de lançamento importado é FATO, §50 → 409) e a
    tela mostraria "sucesso" até a próxima sincronização. Aqui a mudança é deliberada: no cartão a
    parcela sai do ciclo (fatura/limite/passivo recalculam) e a conta NÃO muda; parcela já quitada
    (paga ou de ciclo pago) não é cancelada.
    """
    workspace_id = payload.get("workspaceId")
    if user_id is not None and workspace_id and workspace_id not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, "Workspace nao pertence ao usuario autenticado.")

    ids = [str(item) for item in (payload.get("transactionIds") or [])]
    try:
        resultado = cancelar_parcelas_dominio(db, transaction_ids=ids, workspace_id=workspace_id)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    db.commit()
    return resultado


@router.post("/installments/edit")
# 🔄 [FIM: ROTA - TRANSACTIONS - CANCELAR PARCELAS]
# 🔄 [INÍCIO: ROTA - TRANSACTIONS - EDITAR PARCELAS]
def editar_parcelas(
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """EDITA parcelas em aberto (descrição e/ou valor) — ação de domínio (§50).

    `descriptionBase` vira `"<base> - Parcela N/M"` no domínio (a composição fica num lugar só) e
    `originalDescription` (§53) nunca é tocada.
    """
    workspace_id = payload.get("workspaceId")
    if user_id is not None and workspace_id and workspace_id not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, "Workspace nao pertence ao usuario autenticado.")

    ids = [str(item) for item in (payload.get("transactionIds") or [])]
    try:
        resultado = editar_parcelas_dominio(
            db,
            transaction_ids=ids,
            workspace_id=workspace_id,
            description_base=payload.get("descriptionBase"),
            amount=payload.get("amount"),
        )
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    db.commit()
    return resultado
# 🔄 [FIM: ROTA - TRANSACTIONS - EDITAR PARCELAS]

@router.post("/installments/create", status_code=201)
# 🔄 [INÍCIO: ROTA - TRANSACTIONS - CRIAR PARCELAMENTO]
def criar_parcelamento(
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """CRIA um parcelamento A MAO (§C/§M3) — acao de DOMINIO.

    O servidor faz a conta: divide o valor (`installments.dividir_em_parcelas`), monta o grupo
    deterministico (`chave_do_grupo`) e grava cada parcela pelo FLUXO UNICO — o MESMO tratamento de
    uma fatura importada. `installments` no corpo e' a QUANTIDADE de parcelas (nao vai para a
    linha); todo o resto do payload e' o lancamento base (descricao, valor TOTAL, data, cartao...).
    """
    workspace_id = payload.get("workspaceId")
    if user_id is not None and workspace_id and workspace_id not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, "Workspace nao pertence ao usuario autenticado.")

    dados = dict(payload)
    try:
        total = int(dados.pop("installments", 0) or 0)
    except (TypeError, ValueError) as exc:
        raise HTTPException(422, "Informe a quantidade de parcelas.") from exc

    try:
        resultado = criar_parcelamento_dominio(
            db,
            dados=dados,
            total_parcelas=total,
            workspace_id=workspace_id,
            user_id=user_id,
        )
    except ValueError as exc:
        # Nada e' gravado (o `commit` so' acontece no fim): descarta o que ficou pela metade.
        db.rollback()
        raise HTTPException(422, str(exc)) from exc
    db.commit()
    return resultado
# 🔄 [FIM: ROTA - TRANSACTIONS - CRIAR PARCELAMENTO]

# 🔄 [FIM: ROTA - TRANSACTIONS]

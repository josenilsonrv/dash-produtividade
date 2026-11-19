# 🔄 [INÍCIO: ROTA - GOALS]
"""Metas/cofrinhos: movimentacoes NAO geram receita nem despesa (port de §18)."""
from __future__ import annotations

import logging
import uuid
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..domain import goals as meta_domain
from ..domain.balances import adjust_account
from ..domain.dates import today_iso
from ..domain.lancamentos import remover as remover_lancamento
from ..domain.patrimony_movements import APORTE, RESGATE
from ..domain.patrimony_movements import registrar as registrar_movimentacao
from ..models import Goal, GoalMovement, Notification, Transaction, Workspace
from ..security import get_current_user_id, owned_workspace_ids, require_operator_key
from ..services import push

router = APIRouter(prefix="/api/goals", tags=["metas"])

logger = logging.getLogger(__name__)


# 🔄 [INÍCIO: ROTA - GOALS - CHECK]
def _check(user_id: str | None, db: Session, workspace_id: str | None) -> None:
    if user_id is not None and workspace_id and workspace_id not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, "Acesso negado.")


# 🔄 [FIM: ROTA - GOALS - CHECK]
# 🔄 [INÍCIO: ROTA - GOALS - PREVISAO]
def _movimentos_da_meta(db: Session, goal_id: str) -> list[GoalMovement]:
    """Historico da meta em ordem de data — a base do ritmo e da data de conclusao."""
    return list(
        db.execute(
            select(GoalMovement)
            .where(GoalMovement.goalId == goal_id)
            .order_by(GoalMovement.date)
        )
        .scalars()
        .all()
    )


def _previsao(db: Session, goal: Goal) -> dict[str, Any]:
    """Previsao da meta pelo espelho de dominio (mesma regra da tela)."""
    return meta_domain.previsao_da_meta(goal, _movimentos_da_meta(db, str(goal.id)))
# 🔄 [FIM: ROTA - GOALS - PREVISAO]


# 🔄 [INÍCIO: ROTA - GOALS - NOTIFICAR]
def _notificar_meta(
    db: Session,
    goal: Goal,
    previsao: dict[str, Any],
    *,
    user_id: str | None,
) -> Notification | None:
    """Cria o aviso da meta UMA vez por situacao/dia e dispara o Web Push.

    - `no_ritmo` so avisa quando e uma RECUPERACAO (antes estava em atencao/atraso): aviso de
      rotina a cada deposito viraria spam;
    - a conclusao usa chave SEM dia (fato unico, nao lembrete diario);
    - qualquer falha aqui e registrada e engolida: o aviso NUNCA derruba a movimentacao.
    """
    situacao = str(previsao.get("situacao") or "")
    destino = user_id
    if destino is None and goal.workspaceId:
        workspace = db.get(Workspace, goal.workspaceId)
        destino = getattr(workspace, "userId", None) if workspace is not None else None

    if situacao == meta_domain.NO_RITMO:
        anteriores = db.execute(
            select(Notification).order_by(Notification.date.desc())
        ).scalars().all()
        anterior = next(
            (
                item
                for item in anteriores
                if str(item.dedupeKey or "").startswith(f"goal:{goal.id}:")
            ),
            None,
        )
        situacao_anterior = str(anterior.dedupeKey or "").split(":")[2] if anterior else ""
        if situacao_anterior in ("", meta_domain.NO_RITMO):
            return None

    chave = meta_domain.chave_da_notificacao(
        goal,
        previsao,
        incluir_dia=situacao not in (meta_domain.CONCLUIDA, meta_domain.CONCLUIDA_ANTECIPADA),
    )
    existente = db.execute(
        select(Notification).where(Notification.dedupeKey == chave)
    ).scalars().first()
    if existente is not None:
        return None

    titulo, mensagem, tipo = meta_domain.mensagem_da_meta(goal, previsao)
    notificacao = Notification(
        id=str(uuid.uuid4()),
        userId=destino,
        title=titulo,
        message=mensagem,
        type=tipo,
        read=False,
        date=today_iso(),
        dedupeKey=chave,
    )
    try:
        db.add(notificacao)
        db.commit()
        db.refresh(notificacao)
    except Exception:  # noqa: BLE001 - aviso nunca derruba o fluxo financeiro
        db.rollback()
        logger.exception("Nao foi possivel registrar a notificacao da meta %s.", goal.id)
        return None

    push.enviar_para_usuario(
        db,
        destino,
        {"title": titulo, "body": mensagem, "tag": chave, "url": "/", "type": tipo},
    )
    return notificacao
# 🔄 [FIM: ROTA - GOALS - NOTIFICAR]
# 🔄 [INÍCIO: ROTA - GOALS - CREATE MOVEMENT]
@router.post("/movements", status_code=201)
def create_movement(
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Deposita ou retira do cofrinho: mexe na META, na CONTA e cria o LANCAMENTO VINCULADO.

    Duas coisas na MESMA transacao (§22/§Saldo):

    1. a META muda de valor — o historico da secao continua sendo o `GoalMovement`;
    2. nasce o LANCAMENTO em Transacoes, vinculado pela meta (`goalId`).

    O efeito no saldo NAO e aplicado aqui na mao: quem aplica e o fluxo unico de lancamentos
    (`balances.apply_effect`, via `patrimony_movements.registrar`) — senao o saldo contaria 2x.
    """
    goal_id = payload.get("goalId")
    goal = db.get(Goal, goal_id) if goal_id else None
    if goal is None:
        raise HTTPException(404, "Meta nao encontrada.")

    amount = float(payload.get("amount") or 0)
    if amount <= 0:
        raise HTTPException(422, "amount deve ser maior que zero.")

    movement_type = payload.get("type") or "deposit"
    account_id = payload.get("accountId")
    workspace_id = payload.get("workspaceId") or goal.workspaceId
    _check(user_id, db, workspace_id)

    try:
        lancamento, goal = registrar_movimentacao(
            db,
            alvo="goal",
            alvo_id=str(goal_id),
            tipo=APORTE if movement_type == "deposit" else RESGATE,
            valor=amount,
            date=str(payload.get("date") or today_iso()),
            account_id=account_id,
            workspace_id=workspace_id,
            user_id=user_id,
        )
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc

    movement = GoalMovement(
        id=str(uuid.uuid4()),
        workspaceId=workspace_id,
        goalId=goal_id,
        type=movement_type,
        amount=amount,
        date=str(payload.get("date") or today_iso()),
        accountId=account_id,
        transactionId=lancamento.id,
    )
    db.add(movement)

    db.commit()
    db.refresh(movement)
    db.refresh(goal)
    # PREVISAO (dias restantes, ritmo, situacao) volta junto: a tela pinta a barra com o numero
    # do SERVIDOR e o mesmo calculo decide o aviso/push da meta.
    previsao = _previsao(db, goal)
    resposta = {
        "movement": movement.to_dict(),
        "goal": goal.to_dict(),
        "transaction": lancamento.to_dict(),
        "forecast": previsao,
    }
    _notificar_meta(db, goal, previsao, user_id=user_id)
    return resposta


@router.delete("/movements/{movement_id}")
# 🔄 [FIM: ROTA - GOALS - CREATE MOVEMENT]
# 🔄 [INÍCIO: ROTA - GOALS - DELETE MOVEMENT]
def delete_movement(
    movement_id: str,
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Desfaz a movimentacao: recompõe a META e apaga o LANCAMENTO vinculado.

    O lancamento e o registro do efeito no saldo, entao apaga-lo ja reverte a conta pelo fluxo
    unico. Movimentacao antiga (sem vinculo, gravada antes desta regra) cai no ajuste direto.
    """
    movement = db.get(GoalMovement, movement_id)
    if movement is None:
        raise HTTPException(404, "Movimentacao nao encontrada.")
    _check(user_id, db, movement.workspaceId)

    goal = db.get(Goal, movement.goalId)
    if goal is not None:
        delta = -movement.amount if movement.type == "deposit" else movement.amount
        goal.currentAmount = max(float(goal.currentAmount or 0) + delta, 0)

    lancamento = db.get(Transaction, movement.transactionId) if movement.transactionId else None
    if lancamento is not None:
        remover_lancamento(db, lancamento)
    elif movement.accountId:
        adjust_account(
            db,
            movement.accountId,
            movement.amount if movement.type == "deposit" else -movement.amount,
        )

    db.delete(movement)
    db.commit()
    resposta: dict[str, Any] = {"ok": True, "goal": goal.to_dict() if goal else None}
    if goal is not None:
        # Desfazer o deposito pode mudar a situacao (ex.: meta que estava concluida volta a
        # atencao) — a previsao acompanha a resposta e o lembrete e reavaliado.
        previsao = _previsao(db, goal)
        resposta["forecast"] = previsao
        _notificar_meta(db, goal, previsao, user_id=user_id)
    return resposta
# 🔄 [FIM: ROTA - GOALS - DELETE MOVEMENT]


# 🔄 [INÍCIO: ROTA - GOALS - LEMBRETES]
def _avaliar_lembretes(
    db: Session,
    metas: list[Goal],
    *,
    user_id: str | None,
) -> dict[str, Any]:
    """Avalia cada meta e entrega o lembrete do dia (sem duplicar o que ja foi avisado)."""
    notificadas = 0
    for goal in metas:
        previsao = _previsao(db, goal)
        if _notificar_meta(db, goal, previsao, user_id=user_id) is not None:
            notificadas += 1
    return {"evaluated": len(metas), "notified": notificadas, "push": push.push_disponivel()}


@router.post("/reminders")
def evaluate_reminders(
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    """Reavalia as metas do DONO (abrir a tela de Metas / voltar ao app).

    Autenticado e escopado: a varredura so enxerga os workspaces do usuario.
    """
    consulta = select(Goal)
    if user_id is not None:
        consulta = consulta.where(Goal.workspaceId.in_(owned_workspace_ids(db, user_id)))
    metas = list(db.execute(consulta).scalars().all())
    return _avaliar_lembretes(db, metas, user_id=user_id)


@router.post("/reminders/all")
def evaluate_all_reminders(
    db: Session = Depends(get_db),
    _: None = Depends(require_operator_key),
) -> dict[str, Any]:
    """Varredura do DIA para todos os donos, chamada pelo cron externo (`X-Admin-Key`).

    E o que faz o aviso chegar com o app FECHADO: o `push` e enviado pelo servidor, nao pela
    tela. Sem cron configurado, o lembrete continua saindo quando a tela de Metas e aberta
    (`POST /api/goals/reminders`) e a cada movimentacao.
    """
    metas = list(db.execute(select(Goal)).scalars().all())
    return _avaliar_lembretes(db, metas, user_id=None)
# 🔄 [FIM: ROTA - GOALS - LEMBRETES]
# 🔄 [FIM: ROTA - GOALS]

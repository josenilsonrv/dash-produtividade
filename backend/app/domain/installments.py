# ⚙️ [INÍCIO: DOMÍNIO - INSTALLMENTS]
"""Ação de domínio: ANTECIPAR parcelas (§9/A + antecipação Modelo 1).

Antecipar é QUITAÇÃO REAL: a parcela é trazida para o CICLO em que a quitação aconteceu e passa a
contar normalmente NAQUELE ciclo.

- Parcela de CARTÃO: a competência vai para o ciclo alvo (padrão: ciclo atual do cartão) e, se o
  ciclo ainda não tiver pagamento, ele é PAGO (um único débito) — as parcelas ficam quitadas pelo
  `CardStatementPayment` (§D1=A). O `status` da compra NUNCA muda (é do provedor).
- Parcela SEM cartão: realiza de verdade (`status='paid'`, com efeito no caixa) e a data vai para o
  ciclo/mês da quitação, para o gráfico reconciliar.

É uma ação de domínio porque muda um FATO (`date`) de lançamento importado — o `PUT` normal
bloquearia (`assert_editable`/§50). O pagamento do ciclo continua sendo UM por ciclo (§D4).
"""
from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import CardStatementPayment, CreditCard, Transaction
from .balances import adjust_account
from .dates import today_iso
from .lancamentos import atualizar as atualizar_lancamento
from .statements import cycle_for_month, reference_month_for_date


# ⚙️ [INÍCIO: DOMÍNIO - INSTALLMENTS - CICLO ALVO]
def _ciclo_alvo(card: CreditCard, target_month: str | None) -> str:
    """Ciclo em que a quitação acontece (padrão: o ciclo ATUAL do cartão)."""
    return target_month or reference_month_for_date(today_iso(), int(card.closingDay or 1))
# ⚙️ [FIM: DOMÍNIO - INSTALLMENTS - CICLO ALVO]


# ⚙️ [INÍCIO: DOMÍNIO - INSTALLMENTS - DATA NO CICLO]
def _data_no_ciclo(card: CreditCard, reference_month: str) -> str:
    """Data dentro do ciclo alvo (a de fechamento mapeia de volta para o mesmo mês)."""
    ciclo = cycle_for_month(reference_month, int(card.closingDay or 1), int(card.dueDay or 1))
    return str(ciclo["closingDate"])
# ⚙️ [FIM: DOMÍNIO - INSTALLMENTS - DATA NO CICLO]


# ⚙️ [INÍCIO: DOMÍNIO - INSTALLMENTS - PAGAR CICLO]
def _pagar_ciclo(
    db: Session, card: CreditCard, reference_month: str, account_id: str | None
) -> dict[str, Any] | None:
    """Paga o ciclo UMA vez (§D4): debita a conta pelo valor em aberto e grava o registro."""
    ja_pago = db.execute(
        select(CardStatementPayment).where(
            CardStatementPayment.cardId == card.id,
            CardStatementPayment.referenceMonth == reference_month,
        )
    ).scalars().first()
    if ja_pago is not None:
        return None  # ciclo já quitado: as parcelas apenas passam a estar nele

    consulta = select(Transaction).where(
        Transaction.cardId == card.id,
        Transaction.type == "expense",
        Transaction.status != "cancelled",
    )
    if card.workspaceId:
        consulta = consulta.where(Transaction.workspaceId == card.workspaceId)
    compras = [
        row
        for row in db.execute(consulta).scalars().all()
        if reference_month_for_date(row.date, int(card.closingDay or 1)) == reference_month
    ]
    open_amount = sum(float(row.amount or 0) for row in compras)
    destino = account_id or card.accountId or None
    if destino:
        adjust_account(db, destino, -open_amount)

    pagamento = CardStatementPayment(
        id=str(uuid.uuid4()),
        workspaceId=card.workspaceId,
        cardId=card.id,
        referenceMonth=reference_month,
        paidAt=today_iso(),
        amount=open_amount,
        accountId=destino,
    )
    db.add(pagamento)
    return pagamento.to_dict()
# ⚙️ [FIM: DOMÍNIO - INSTALLMENTS - PAGAR CICLO]


# ⚙️ [INÍCIO: DOMÍNIO - INSTALLMENTS - ANTECIPAR]
def antecipar(
    db: Session,
    *,
    transaction_ids: list[str],
    workspace_id: str | None = None,
    target_month: str | None = None,
    account_id: str | None = None,
    pagar: bool = True,
) -> dict[str, Any]:
    """Traz as parcelas para o ciclo/mês da quitação e quita (cartão) / realiza (sem cartão)."""
    if not transaction_ids:
        raise ValueError("Informe as parcelas a antecipar.")
    lancamentos = [row for row in (db.get(Transaction, item) for item in transaction_ids) if row]
    if workspace_id is not None:
        lancamentos = [row for row in lancamentos if row.workspaceId == workspace_id]
    if not lancamentos:
        raise ValueError("Nenhuma parcela encontrada.")

    ciclos: dict[tuple[str, str], CreditCard] = {}
    movidas: list[str] = []
    for row in lancamentos:
        if row.cardId:
            card = db.get(CreditCard, row.cardId)
            if card is None:
                raise ValueError("Cartao da parcela nao encontrado.")
            destino = _ciclo_alvo(card, target_month)
            nova_data = _data_no_ciclo(card, destino)
            if row.date != nova_data:
                atualizar_lancamento(db, row, {"date": nova_data})
            ciclos[(card.id, destino)] = card
        else:
            mes = target_month or today_iso()[:7]
            atualizar_lancamento(db, row, {"date": f"{mes}-01", "status": "paid"})
        movidas.append(row.id)

    pagamentos: list[dict[str, Any]] = []
    if pagar:
        for (_, reference_month), card in ciclos.items():
            registro = _pagar_ciclo(db, card, reference_month, account_id)
            if registro is not None:
                pagamentos.append(registro)

    return {"moved": len(movidas), "transactionIds": movidas, "payments": pagamentos}
# ⚙️ [FIM: DOMÍNIO - INSTALLMENTS - ANTECIPAR]


# ⚙️ [INÍCIO: DOMÍNIO - INSTALLMENTS - CICLO PAGO]
def _ciclo_pago(db: Session, row: Transaction) -> bool:
    """O ciclo da parcela de cartão já tem `CardStatementPayment`? (§D1=A)"""
    if not row.cardId:
        return False
    card = db.get(CreditCard, row.cardId)
    if card is None:
        return False
    reference_month = reference_month_for_date(row.date, int(card.closingDay or 1))
    return db.execute(
        select(CardStatementPayment).where(
            CardStatementPayment.cardId == card.id,
            CardStatementPayment.referenceMonth == reference_month,
        )
    ).scalars().first() is not None
# ⚙️ [FIM: DOMÍNIO - INSTALLMENTS - CICLO PAGO]


# ⚙️ [INÍCIO: DOMÍNIO - INSTALLMENTS - PARCELA ESTA QUITADA]
def parcela_esta_quitada(db: Session, row: Transaction) -> bool:
    """Quitada = cartão com o CICLO pago; sem cartão com `status='paid'` (contrato §3)."""
    if not row.cardId:
        return row.status == "paid"
    return _ciclo_pago(db, row)
# ⚙️ [FIM: DOMÍNIO - INSTALLMENTS - PARCELA ESTA QUITADA]


# ⚙️ [INÍCIO: DOMÍNIO - INSTALLMENTS - PARCELA ESTA EM ABERTO]
def parcela_esta_em_aberto(db: Session, row: Transaction) -> bool:
    """Em aberto = não cancelada e não quitada — o único alvo de cancelar/editar."""
    return row.status != "cancelled" and not parcela_esta_quitada(db, row)
# ⚙️ [FIM: DOMÍNIO - INSTALLMENTS - PARCELA ESTA EM ABERTO]


# ⚙️ [INÍCIO: DOMÍNIO - INSTALLMENTS - RESOLVER]
def _resolver(
    db: Session, transaction_ids: list[str], workspace_id: str | None
) -> list[Transaction]:
    linhas = [row for row in (db.get(Transaction, item) for item in transaction_ids) if row]
    if workspace_id is not None:
        linhas = [row for row in linhas if row.workspaceId == workspace_id]
    if not linhas:
        raise ValueError("Nenhuma parcela encontrada.")
    return linhas
# ⚙️ [FIM: DOMÍNIO - INSTALLMENTS - RESOLVER]


# ⚙️ [INÍCIO: DOMÍNIO - INSTALLMENTS - CANCELAR]
def cancelar(
    db: Session,
    *,
    transaction_ids: list[str],
    workspace_id: str | None = None,
) -> dict[str, Any]:
    """CANCELA parcelas EM ABERTO (§9/A + Modelo 1).

    É ação de domínio porque `status` de lançamento importado é FATO (§50) — o `PUT` genérico
    recusaria com 409 (e a tela mostraria "sucesso" até a próxima sincronização). Aqui a mudança é
    deliberada e testada.

    No CARTÃO o cancelamento não mexe no caixa: a parcela sai do ciclo (`card_purchases` filtra
    `status != 'cancelled'`), então fatura/limite/passivo recalculam sozinhos. Parcela já QUITADA
    (paga ou de ciclo pago) NÃO pode ser cancelada.
    """
    if not transaction_ids:
        raise ValueError("Informe as parcelas a cancelar.")
    linhas = _resolver(db, transaction_ids, workspace_id)
    abertas = [row for row in linhas if parcela_esta_em_aberto(db, row)]
    if not abertas:
        raise ValueError("Nenhuma parcela em aberto para cancelar.")

    for row in abertas:
        atualizar_lancamento(db, row, {"status": "cancelled"})

    ignoradas = [row.id for row in linhas if row not in abertas]
    return {"cancelled": len(abertas), "transactionIds": [row.id for row in abertas], "ignored": ignoradas}
# ⚙️ [FIM: DOMÍNIO - INSTALLMENTS - CANCELAR]


# ⚙️ [INÍCIO: DOMÍNIO - INSTALLMENTS - EDITAR]
def editar(
    db: Session,
    *,
    transaction_ids: list[str],
    workspace_id: str | None = None,
    description_base: str | None = None,
    amount: float | None = None,
) -> dict[str, Any]:
    """EDITA parcelas EM ABERTO (descrição e/ou valor), por ação de domínio (§50).

    - `description_base` vira `"<base> - Parcela N/M"` quando a parcela tem número/total (a
      composição fica num lugar só); `originalDescription` (§53) nunca é tocada.
    - `amount` reescreve o valor da parcela: no CARTÃO o novo valor entra no ciclo (a fatura e o
      limite recalculam); sem cartão, altera o previsto/realizado conforme o `status`.
    """
    if not transaction_ids:
        raise ValueError("Informe as parcelas a editar.")
    if description_base is None and amount is None:
        raise ValueError("Informe a descricao ou o valor a editar.")
    base = (description_base or "").strip()
    if description_base is not None and not base:
        raise ValueError("A descricao nao pode ficar vazia.")
    if amount is not None and float(amount) <= 0:
        raise ValueError("O valor da parcela precisa ser maior que zero.")

    linhas = _resolver(db, transaction_ids, workspace_id)
    abertas = [row for row in linhas if parcela_esta_em_aberto(db, row)]
    if not abertas:
        raise ValueError("Nenhuma parcela em aberto para editar.")

    for row in abertas:
        dados: dict[str, Any] = {}
        if description_base is not None:
            if row.installmentNumber and row.installmentTotal:
                dados["description"] = f"{base} - Parcela {row.installmentNumber}/{row.installmentTotal}"
            else:
                dados["description"] = base
        if amount is not None:
            dados["amount"] = float(amount)
        atualizar_lancamento(db, row, dados)

    ignoradas = [row.id for row in linhas if row not in abertas]
    return {"edited": len(abertas), "transactionIds": [row.id for row in abertas], "ignored": ignoradas}
# ⚙️ [FIM: DOMÍNIO - INSTALLMENTS - EDITAR]
# ⚙️ [FIM: DOMÍNIO - INSTALLMENTS]

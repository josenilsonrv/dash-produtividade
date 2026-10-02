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

import re
import unicodedata
import uuid
from collections.abc import Mapping, Sequence
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import CardStatementPayment, CreditCard, Transaction
from .balances import adjust_account, assert_pagamento_em_conta_corrente
from .dates import add_months_iso, today_iso
from .finance_rules import parcela_quitada
from .lancamentos import atualizar as atualizar_lancamento
from .lancamentos import criar as criar_lancamento
from .statements import cycle_for_month, reference_month_for_date


# ⚙️ [INÍCIO: DOMÍNIO - INSTALLMENTS - REGRA DAS PARCELAS]
# Teto de parcelas aceito no lancamento manual (o Mercado Pago informa o total que vier).
LIMITE_DE_PARCELAS = 48
# `PARCELA 03/10` — o mesmo marcador reconhecido na fatura (§1.3).
PARCELA_NO_TEXTO = re.compile(r"\bparcela\s*(\d{1,2})\s*/\s*(\d{1,2})\b", re.IGNORECASE)


def normalizar_descricao(valor: str) -> str:
    """Minusculas sem acento — a MESMA normalizacao da chave do grupo (`pdf._normalizar`)."""
    sem_acento = unicodedata.normalize("NFD", valor or "")
    return "".join(c for c in sem_acento if unicodedata.category(c) != "Mn").lower().strip()


def numero_e_total_de_parcela(descricao: str) -> tuple[int, int] | None:
    """`PARCELA n/m` -> `(n, m)`; `None` quando nao ha marcador VALIDO (§1.3)."""
    achado = PARCELA_NO_TEXTO.search(descricao or "")
    if achado is None:
        return None
    numero, total = int(achado.group(1)), int(achado.group(2))
    if numero < 1 or total < 1 or numero > total:
        return None
    return numero, total


def sem_marcador_de_parcela(descricao: str) -> str:
    """A descricao SEM `PARCELA n/m` — o texto que a compra guarda (igual a fatura importada)."""
    return " ".join(PARCELA_NO_TEXTO.sub(" ", descricao or "").split()).strip(" -.\t")


def chave_do_grupo(card_id: str | None, descricao: str, total: int) -> str:
    """Chave DETERMINISTICA do parcelamento (§1.3): `<cartao>|<descricao normalizada>|<total>`.

    Sendo deterministica, as parcelas criadas a mao e as que vierem DEPOIS no PDF da fatura caem no
    MESMO grupo — e a deduplicacao por portador (conta OU cartao, §56) barra a linha repetida.
    """
    base = sem_marcador_de_parcela(descricao) or descricao
    return f"{(card_id or '').strip()}|{normalizar_descricao(base)}|{int(total)}"


def dividir_em_parcelas(
    valor_total: float,
    total: int,
    data_base: str,
    valor_da_parcela: float | None = None,
) -> list[dict[str, Any]]:
    """Divide um valor em `total` parcelas mes a mes (`[{numero, total, valor, data}]`).

    FONTE UNICA da divisao: usada pelo Mercado Pago (`parcelas_do_pagamento`) e pelo lancamento
    manual de compra parcelada. A soma e SEMPRE igual ao total — a diferenca de arredondamento vai
    para a ULTIMA parcela. `valor_da_parcela` e o valor que o PROVEDOR informou (quando informa).
    """
    if total <= 1 or not data_base or valor_total <= 0:
        return []

    por_parcela = round(float(valor_da_parcela or 0), 2)
    if por_parcela <= 0:
        por_parcela = round(valor_total / total, 2)

    parcelas: list[dict[str, Any]] = []
    acumulado = 0.0
    for numero in range(1, total + 1):
        if numero == total:
            valor = round(valor_total - acumulado, 2)  # absorve o arredondamento
        else:
            valor = por_parcela
        acumulado = round(acumulado + valor, 2)
        parcelas.append(
            {
                "numero": numero,
                "total": total,
                "valor": valor,
                "data": add_months_iso(data_base, numero - 1),
            }
        )
    return parcelas
# ⚙️ [FIM: DOMÍNIO - INSTALLMENTS - REGRA DAS PARCELAS]


# ⚙️ [INÍCIO: DOMÍNIO - INSTALLMENTS - CRIAR]
def criar(
    db: Session,
    *,
    dados: dict[str, Any],
    total_parcelas: int,
    workspace_id: str | None,
    user_id: str | None = None,
) -> dict[str, Any]:
    """CRIA um parcelamento A MAO pelo FLUXO UNICO (§M3) — o MESMO tratamento da fatura importada.

    A conta, as datas, o status e a chave do grupo saem das MESMAS funcoes que a importacao usa:

    - `dividir_em_parcelas`: o valor de cada parcela (a ULTIMA absorve o arredondamento) e as datas
      mes a mes;
    - `chave_do_grupo`: o grupo DETERMINISTICO `<cartao>|<descricao>|<total>` — o MESMO que uma
      importacao posterior do PDF da fatura encontraria (nao nasce um segundo parcelamento);
    - `lancamentos.criar`: defaults, contraparte, categorizacao, proveniencia e efeito no saldo.

    Cada parcela nasce PAGA quando a data ja chegou e PENDENTE quando ainda nao (a regra das
    parcelas, §58). Compra de CARTAO nao tem conta (`accountId` vazio, §I1) e nao move o saldo
    (§D2, garantido pelo `apply_effect`). So' o `source` e' `manual` — a diferenca intencional
    entre o que foi digitado e o que veio de fora (§50).
    """
    if total_parcelas < 2:
        raise ValueError("Informe ao menos 2 parcelas.")
    if total_parcelas > LIMITE_DE_PARCELAS:
        raise ValueError(f"O limite e' de {LIMITE_DE_PARCELAS} parcelas.")

    base = dict(dados)
    valor_total = float(base.get("amount") or 0)
    if valor_total <= 0:
        raise ValueError("O valor da compra precisa ser maior que zero.")
    data_base = str(base.get("date") or "")
    if not data_base:
        raise ValueError("Informe a data da compra.")
    descricao = str(base.get("description") or "").strip()
    if not descricao:
        raise ValueError("Informe a descricao.")

    card_id = str(base.get("cardId") or "").strip()
    if card_id:
        # Compra de CARTAO nao tem conta (§I1): ela so' e' debitada no pagamento da fatura.
        base["accountId"] = ""

    grupo = chave_do_grupo(card_id or None, descricao, total_parcelas)
    hoje = today_iso()

    criados: list[str] = []
    for parcela in dividir_em_parcelas(valor_total, total_parcelas, data_base):
        linha: dict[str, Any] = {
            **base,
            "description": descricao,
            "amount": parcela["valor"],
            "date": parcela["data"],
            "status": "paid" if str(parcela["data"]) <= hoje else "pending",
            "installmentGroup": grupo,
            "installmentNumber": parcela["numero"],
            "installmentTotal": parcela["total"],
        }
        # §59: parcela PAGA fora de compra de cartao exige CONTA CORRENTE — ANTES de gravar.
        if linha["status"] == "paid":
            assert_pagamento_em_conta_corrente(db, linha)
        row = criar_lancamento(
            db, linha, source="manual", workspace_id=workspace_id, user_id=user_id
        )
        criados.append(str(row.id))

    return {"created": len(criados), "transactionIds": criados, "installmentGroup": grupo}
# ⚙️ [FIM: DOMÍNIO - INSTALLMENTS - CRIAR]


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


# ⚙️ [INÍCIO: DOMÍNIO - INSTALLMENTS - PARCELA QUITADA NO CICLO]
def parcela_quitada_no_ciclo(
    transaction: Mapping[str, Any],
    cards: Sequence[Mapping[str, Any]] | None = None,
    payments: Sequence[Mapping[str, Any]] | None = None,
) -> bool:
    """Espelho de `src/lib/installments.ts::parcelaQuitadaNoCiclo` (§9/A + §D1=A).

    Cartão: quitada pelo CICLO (`reference_month_for_date` + `closingDay` e um `CardStatementPayment`
    do ciclo); sem cartão: pelo `status`. Sem o cartão no contexto a parcela fica ABERTA.
    """
    card_id = transaction.get("cardId")
    if not card_id:
        return parcela_quitada(transaction, False)
    card = next((c for c in (cards or []) if c.get("id") == card_id), None)
    if card is None:
        return parcela_quitada(transaction, False)
    reference = reference_month_for_date(
        str(transaction.get("date") or ""), int(card.get("closingDay") or 1)
    )
    ciclo_pago = any(
        p.get("cardId") == card_id and p.get("referenceMonth") == reference
        for p in (payments or [])
    )
    return parcela_quitada(transaction, ciclo_pago)
# ⚙️ [FIM: DOMÍNIO - INSTALLMENTS - PARCELA QUITADA NO CICLO]


# ⚙️ [INÍCIO: DOMÍNIO - INSTALLMENTS - BUILD INSTALLMENT GROUPS]
def build_installment_groups(
    transactions: Sequence[Mapping[str, Any]],
    cards: Sequence[Mapping[str, Any]] | None = None,
    payments: Sequence[Mapping[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    """Agrupa por `installmentGroup` — espelho de `buildInstallmentGroups` (`src/lib/installments.ts`).

    FONTE ÚNICA do parcelamento (tela de Parcelamentos e indicadores do Dashboard): o servidor
    devolve os grupos PRONTOS, do maior saldo devedor para o menor, com `items`/`openItems`.
    """
    agrupado: dict[str, list[Mapping[str, Any]]] = {}
    for transaction in transactions:
        grupo = transaction.get("installmentGroup")
        if grupo:
            agrupado.setdefault(str(grupo), []).append(transaction)

    grupos: list[dict[str, Any]] = []
    for group_id, items in agrupado.items():
        ordenados = sorted(items, key=lambda t: (t.get("installmentNumber") or 0))
        primeiro = ordenados[0]
        total_parcelas = primeiro.get("installmentTotal")
        if total_parcelas is None:
            total_parcelas = len(ordenados)
        quitadas = [i for i in ordenados if parcela_quitada_no_ciclo(i, cards, payments)]
        canceladas = [i for i in ordenados if i.get("status") == "cancelled"]
        abertas = [
            i
            for i in ordenados
            if i.get("status") != "cancelled" and not parcela_quitada_no_ciclo(i, cards, payments)
        ]
        grupos.append(
            {
                "id": group_id,
                "title": re.sub(
                    r"\s*-\s*Parcela.*$",
                    "",
                    str(primeiro.get("description") or "Parcelamento"),
                    flags=re.IGNORECASE,
                ),
                "total": total_parcelas,
                "paid": len(quitadas),
                "cancelled": len(canceladas),
                "monthly": float(primeiro.get("amount") or 0),
                "paidAmount": sum(float(i.get("amount") or 0) for i in quitadas),
                "remaining": sum(float(i.get("amount") or 0) for i in abertas),
                "items": ordenados,
                "openItems": abertas,
            }
        )
    grupos.sort(key=lambda grupo: grupo["remaining"], reverse=True)
    return grupos
# ⚙️ [FIM: DOMÍNIO - INSTALLMENTS - BUILD INSTALLMENT GROUPS]
# ⚙️ [FIM: DOMÍNIO - INSTALLMENTS]

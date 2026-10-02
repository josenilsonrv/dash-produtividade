# 🧪 [INÍCIO: TESTE - STATEMENTS_PARITY]
"""Paridade do motor de faturas com `src/lib/creditCardStatements.ts`."""
from __future__ import annotations

from backend.app.domain.dates import shift_month, today_iso
from backend.app.domain.statements import (
    build_statement,
    card_purchases,
    cycle_for_month,
    faturas_abertas,
    purchases_for_ciclo,
    reference_month_for_date,
    statement_open_amount,
)

CARD = {"id": "card1", "closingDay": 22, "dueDay": 5, "name": "Nubank", "workspaceId": "w1"}


# 🧪 [INÍCIO: TESTE - REFERENCE MONTH FOR DATE]
def test_reference_month_for_date() -> None:
    assert reference_month_for_date("2025-01-22", 22) == "2025-01"  # no dia do fechamento
    assert reference_month_for_date("2025-01-23", 22) == "2025-02"  # depois do fechamento
    assert reference_month_for_date("2025-01-05", 22) == "2025-01"
    assert reference_month_for_date("2025-12-25", 22) == "2026-01"  # vira o ano
# 🧪 [FIM: TESTE - REFERENCE MONTH FOR DATE]


# 🧪 [INÍCIO: TESTE - CYCLE FOR MONTH]
def test_cycle_for_month() -> None:
    cycle = cycle_for_month("2025-02", 22, 29)
    assert cycle["periodStart"] == "2025-01-23"
    assert cycle["closingDate"] == "2025-02-22"
    assert cycle["dueDate"] == "2025-02-28"  # 29/02/2025 nao existe -> ajusta

    # Vencimento no mes seguinte (dueDay <= closingDay)
    outra = cycle_for_month("2025-01", 22, 5)
    assert outra["closingDate"] == "2025-01-22"
    assert outra["dueDate"] == "2025-02-05"
    assert outra["periodStart"] == "2024-12-23"
# 🧪 [FIM: TESTE - CYCLE FOR MONTH]


# 🧪 [INÍCIO: TESTE - SHIFT MONTH]
def test_shift_month() -> None:
    assert shift_month("2025-01", 1) == "2025-02"
    assert shift_month("2025-01", -1) == "2024-12"
    assert shift_month("2025-12", 1) == "2026-01"
# 🧪 [FIM: TESTE - SHIFT MONTH]


# 🧪 [INÍCIO: TESTE - CARD PURCHASES E OPEN AMOUNT]
def test_card_purchases_e_open_amount() -> None:
    transactions = [
        {"id": "t1", "cardId": "card1", "type": "expense", "status": "pending", "amount": 100, "date": "2025-01-10"},
        {"id": "t2", "cardId": "card1", "type": "expense", "status": "paid", "amount": 50, "date": "2025-01-11"},
        {"id": "t3", "cardId": "card1", "type": "expense", "status": "cancelled", "amount": 30, "date": "2025-01-12"},
        {"id": "t4", "cardId": "card1", "type": "income", "status": "pending", "amount": 70, "date": "2025-01-13"},
        {"id": "t5", "cardId": "card2", "type": "expense", "status": "pending", "amount": 40, "date": "2025-01-14"},
    ]
    purchases = card_purchases("card1", transactions)
    assert [item["id"] for item in purchases] == ["t1", "t2"]  # sem cancelada/receita/outro cartao

    # §D1=A/§11.3: sem pagamento registrado, o em aberto e o TOTAL dos ciclos (o `status` da
    # compra nao quita a fatura — t2 veio `paid` do provedor e continua em aberto).
    assert statement_open_amount(CARD, transactions) == 150
# 🧪 [FIM: TESTE - CARD PURCHASES E OPEN AMOUNT]


# 🧪 [INÍCIO: TESTE - OPEN AMOUNT ZERA O CICLO PAGO]
def test_open_amount_zera_o_ciclo_pago() -> None:
    """§11.3: o ciclo com `CardStatementPayment` nao entra no limite usado; o outro entra."""
    transactions = [
        {"id": "t1", "cardId": "card1", "type": "expense", "status": "pending", "amount": 100, "date": "2025-01-10"},
        {"id": "t2", "cardId": "card1", "type": "expense", "status": "pending", "amount": 40, "date": "2025-02-10"},
    ]
    pagamentos = [{"cardId": "card1", "referenceMonth": "2025-01", "amount": 100}]
    # 10/01 e 10/02 caem em ciclos diferentes (fechamento dia 22).
    assert statement_open_amount(CARD, transactions, pagamentos) == 40
# 🧪 [FIM: TESTE - OPEN AMOUNT ZERA O CICLO PAGO]


# 🧪 [INÍCIO: TESTE - PURCHASES FOR CICLO]
def test_purchases_for_ciclo() -> None:
    transactions = [
        {"id": "t1", "cardId": "card1", "type": "expense", "status": "pending", "amount": 100, "date": "2025-01-23"},
        {"id": "t2", "cardId": "card1", "type": "expense", "status": "pending", "amount": 50, "date": "2025-01-20"},
    ]
    ciclo_fevereiro = purchases_for_ciclo(CARD, transactions, "2025-02")
    assert [item["id"] for item in ciclo_fevereiro] == ["t1"]  # 23/01 cai na fatura de fevereiro
# 🧪 [FIM: TESTE - PURCHASES FOR CICLO]


# 🧪 [INÍCIO: TESTE - BUILD STATEMENT STATUS PAGA]
def test_build_statement_status_paga() -> None:
    purchases = [
        {"id": "t1", "type": "expense", "status": "pending", "amount": 100, "date": "2025-01-10"},
    ]
    # §D1=A: quem quita a fatura e o `CardStatementPayment` do ciclo, nao o `status` da compra.
    statement = build_statement(CARD, "2025-01", purchases, {"amount": 100})
    assert statement["total"] == 100
    assert statement["paidAmount"] == 100
    assert statement["openAmount"] == 0
    assert statement["status"] == "paga"
    assert statement["daysOverdue"] == 0  # paga nao tem atraso
    assert statement["label"] == "Janeiro 2025"
    assert statement["cardId"] == "card1"
# 🧪 [FIM: TESTE - BUILD STATEMENT STATUS PAGA]


# 🧪 [INÍCIO: TESTE - COMPRA PAID DO PROVEDOR NAO QUITA A FAT]
def test_compra_paid_do_provedor_nao_quita_a_fatura() -> None:
    """§D1=A: compra `POSTED`/`paid` do provedor NAO deixa a fatura paga (falta o pagamento)."""
    purchases = [
        {"id": "t1", "type": "expense", "status": "paid", "amount": 100, "date": "2025-01-10"},
    ]
    statement = build_statement(CARD, "2025-01", purchases)
    assert statement["total"] == 100
    assert statement["paidAmount"] == 0
    assert statement["openAmount"] == 100
    assert statement["status"] != "paga"
# 🧪 [FIM: TESTE - COMPRA PAID DO PROVEDOR NAO QUITA A FAT]


# 🧪 [INÍCIO: TESTE - PAGAMENTO MENOR QUE O TOTAL DEIXA O RES]
def test_pagamento_menor_que_o_total_deixa_o_resto_em_aberto() -> None:
    purchases = [
        {"id": "t1", "type": "expense", "status": "pending", "amount": 100, "date": "2025-01-10"},
    ]
    statement = build_statement(CARD, "2025-01", purchases, {"amount": 40})
    assert statement["paidAmount"] == 40
    assert statement["openAmount"] == 60
# 🧪 [FIM: TESTE - PAGAMENTO MENOR QUE O TOTAL DEIXA O RES]


# 🧪 [INÍCIO: TESTE - BUILD STATEMENT SEM COMPRAS ESTA ABERTA]
def test_build_statement_sem_compras_esta_aberta() -> None:
    statement = build_statement(CARD, "2025-01", [])
    assert statement["total"] == 0
    assert statement["status"] == "aberta"
    assert statement["daysOverdue"] == 0
# 🧪 [FIM: TESTE - BUILD STATEMENT SEM COMPRAS ESTA ABERTA]


# 🧪 [INÍCIO: TESTE - BUILD STATEMENT VENCIDA NO PASSADO]
def test_build_statement_vencida_no_passado() -> None:
    purchases = [
        {"id": "t1", "type": "expense", "status": "pending", "amount": 100, "date": "2020-01-10"},
    ]
    statement = build_statement(CARD, "2020-01", purchases)
    assert statement["openAmount"] == 100
    assert statement["status"] == "atrasada"  # vencimento 05/02/2020 ja passou
    assert statement["daysOverdue"] > 0  # dias corridos de atraso (§C-status)
# 🧪 [FIM: TESTE - BUILD STATEMENT VENCIDA NO PASSADO]


# 🧪 [INÍCIO: TESTE - BUILD STATEMENT FUTURA ESTA ABERTA]
def test_build_statement_futura_esta_aberta() -> None:
    purchases = [
        {"id": "t1", "type": "expense", "status": "pending", "amount": 100, "date": "2030-01-10"},
    ]
    statement = build_statement(CARD, "2030-01", purchases)
    assert statement["status"] == "aberta"
    assert statement["purchases"][0]["id"] == "t1"
# 🧪 [FIM: TESTE - BUILD STATEMENT FUTURA ESTA ABERTA]


# 🧪 [INÍCIO: TESTE - FATURAS ABERTAS]
def test_faturas_abertas_soma_o_aberto_de_todos_os_cartoes() -> None:
    """O passivo das faturas do resumo/Dashboard (§11.3) e a soma do aberto de cada cartao."""
    outro = {"id": "card2", "closingDay": 10, "dueDay": 20, "workspaceId": "w1"}
    compras = [
        {"cardId": "card1", "type": "expense", "status": "pending", "amount": 100, "date": "2025-01-10"},
        {"cardId": "card2", "type": "expense", "status": "pending", "amount": 40, "date": "2025-01-05"},
        {"cardId": "card2", "type": "expense", "status": "cancelled", "amount": 999, "date": "2025-01-06"},
        {"accountId": "acc1", "type": "expense", "status": "paid", "amount": 777, "date": "2025-01-07"},
    ]
    assert faturas_abertas([CARD, outro], compras) == 140

    # Ciclo pago sai do total (o pagamento zera aquele ciclo, nao a fatura inteira).
    pagamentos = [{"cardId": "card1", "referenceMonth": "2025-01", "amount": 100}]
    assert faturas_abertas([CARD, outro], compras, pagamentos) == 40
    assert faturas_abertas([], compras) == 0
# 🧪 [FIM: TESTE - FATURAS ABERTAS]


# 🧪 [INÍCIO: TESTE - HOJE DO SERVIDOR E ISO]
def test_hoje_do_servidor_e_iso() -> None:
    assert len(today_iso()) == 10
    assert today_iso()[4] == "-" and today_iso()[7] == "-"
# 🧪 [FIM: TESTE - HOJE DO SERVIDOR E ISO]
# 🧪 [FIM: TESTE - STATEMENTS_PARITY]

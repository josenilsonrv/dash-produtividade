# 🧪 [INÍCIO: TESTE - INSTALLMENTS_PARITY]
"""Paridade do motor de parcelamentos com `src/lib/installments.ts`.

Mesmos vetores de `src/lib/installments.test.ts`: o servidor (`domain/installments.py`) devolve os
grupos prontos que a tela de Parcelamentos exibe — fonte única (§9/A: cartão quita pelo CICLO).
"""
from __future__ import annotations

from typing import Any

from backend.app.domain.installments import (
    build_installment_groups,
    chave_do_grupo,
    dividir_em_parcelas,
    parcela_quitada_no_ciclo,
)


def parcela(**over: Any) -> dict[str, Any]:
    """Parcela base do teste (mesmos defaults do `parcela()` do vitest)."""
    base: dict[str, Any] = {
        "id": "t1",
        "type": "expense",
        "description": "Notebook - Parcela 1/10",
        "amount": 300,
        "date": "2025-01-10",
        "categoryId": "cat11",
        "accountId": "acc1",
        "status": "paid",
        "installmentGroup": "inst1",
        "installmentNumber": 1,
        "installmentTotal": 10,
    }
    base.update(over)
    return base


CARTAO: dict[str, Any] = {
    "id": "card1",
    "workspaceId": "w1",
    "name": "Cartão",
    "closingDay": 22,
    "dueDay": 1,
}


def pagamento(reference_month: str, card_id: str = "card1") -> dict[str, Any]:
    return {
        "id": f"p-{reference_month}",
        "workspaceId": "w1",
        "cardId": card_id,
        "referenceMonth": reference_month,
        "amount": 300,
    }


# 🧪 [INÍCIO: TESTE - INSTALLMENTS AGRUPAMENTO]
def test_agrupa_e_calcula_progresso() -> None:
    """Agrupa por `installmentGroup`; sem cartão a quitação é pelo `status` (realização real)."""
    grupos = build_installment_groups(
        [
            parcela(id="a", installmentNumber=1, status="paid"),
            parcela(id="b", installmentNumber=2, status="paid"),
            parcela(id="c", installmentNumber=3, status="pending", date="2025-03-10"),
            parcela(id="d", installmentNumber=4, status="overdue", date="2025-04-10"),
            parcela(id="e", installmentNumber=5, status="cancelled", date="2025-05-10"),
        ]
    )
    assert len(grupos) == 1
    grupo = grupos[0]
    assert grupo["title"] == "Notebook"
    assert grupo["total"] == 10
    assert grupo["paid"] == 2
    assert grupo["cancelled"] == 1
    assert grupo["paidAmount"] == 600
    assert len(grupo["openItems"]) == 2
    assert grupo["remaining"] == 600


def test_ordena_do_maior_saldo_devedor() -> None:
    grupos = build_installment_groups(
        [
            parcela(id="x1", installmentGroup="inst1", installmentNumber=1, amount=100, status="pending"),
            parcela(id="y1", installmentGroup="inst2", installmentNumber=1, amount=900, status="pending"),
        ]
    )
    assert [g["id"] for g in grupos] == ["inst2", "inst1"]


def test_soma_valor_real_de_cada_parcela() -> None:
    """Última parcela ajustada (arredondamento): não pode assumir N × valor da 1ª."""
    grupos = build_installment_groups(
        [
            parcela(id="a", installmentNumber=1, amount=300, status="paid"),
            parcela(id="b", installmentNumber=2, amount=250.5, status="pending"),
        ]
    )
    assert grupos[0]["monthly"] == 300
    assert grupos[0]["remaining"] == 250.5


def test_ignora_lancamentos_sem_grupo() -> None:
    assert build_installment_groups([parcela(installmentGroup=None)]) == []
# 🧪 [FIM: TESTE - INSTALLMENTS AGRUPAMENTO]

# 🧪 [INÍCIO: TESTE - INSTALLMENTS INDICADORES]
def test_sem_parcelamento_saldo_e_comprometimento_zero() -> None:
    grupos = build_installment_groups([])
    assert sum(g["remaining"] for g in grupos) == 0
    assert sum(g["monthly"] for g in grupos if g["remaining"] > 0) == 0


def test_quitado_ou_cancelado_zera_saldo_devedor() -> None:
    grupos = build_installment_groups(
        [
            parcela(id="a", installmentNumber=1, status="paid"),
            parcela(id="b", installmentNumber=2, status="cancelled"),
        ]
    )
    assert sum(g["remaining"] for g in grupos) == 0
    assert sum(g["monthly"] for g in grupos if g["remaining"] > 0) == 0


def test_soma_saldo_e_comprometimento_dos_grupos_ativos() -> None:
    lancamentos = [
        parcela(id="a", installmentGroup="inst1", installmentNumber=1, amount=300, status="paid"),
        parcela(id="b", installmentGroup="inst1", installmentNumber=2, amount=300, status="pending"),
        parcela(id="c", installmentGroup="inst2", installmentNumber=1, amount=150, status="pending"),
        parcela(id="d", installmentGroup="inst2", installmentNumber=2, amount=150, status="pending"),
    ]
    grupos = build_installment_groups(lancamentos)
    assert sum(g["remaining"] for g in grupos) == 600
    assert sum(g["monthly"] for g in grupos if g["remaining"] > 0) == 450
# 🧪 [FIM: TESTE - INSTALLMENTS INDICADORES]


# 🧪 [INÍCIO: TESTE - INSTALLMENTS QUITACAO PELO CICLO]
def test_parcela_do_cartao_quita_so_quando_o_ciclo_e_pago() -> None:
    grupos = build_installment_groups(
        [
            parcela(id="a", installmentNumber=1, date="2025-01-10", cardId="card1"),
            parcela(id="b", installmentNumber=2, date="2025-02-10", cardId="card1"),
        ],
        [CARTAO],
        [pagamento("2025-01")],
    )
    assert grupos[0]["paid"] == 1
    assert grupos[0]["remaining"] == 300
    assert [i["id"] for i in grupos[0]["openItems"]] == ["b"]


def test_status_paid_do_provedor_nao_quita() -> None:
    grupos = build_installment_groups(
        [parcela(id="a", date="2025-03-10", cardId="card1", status="paid")],
        [CARTAO],
        [],
    )
    assert grupos[0]["paid"] == 0
    assert grupos[0]["remaining"] == 300


def test_dia_de_fechamento_decide_o_ciclo() -> None:
    """Fechamento dia 22: a compra de 25/01 cai no ciclo 2025-02 (não em 2025-01)."""
    parcelas = [parcela(id="a", date="2025-01-25", cardId="card1")]
    assert parcela_quitada_no_ciclo(parcelas[0], [CARTAO], [pagamento("2025-01")]) is False
    grupos = build_installment_groups(parcelas, [CARTAO], [pagamento("2025-01")])
    assert grupos[0]["paid"] == 0


def test_sem_o_cartao_no_contexto_a_parcela_fica_aberta() -> None:
    grupos = build_installment_groups(
        [parcela(id="a", cardId="card1")],
        None,
        [pagamento("2025-01")],
    )
    assert grupos[0]["paid"] == 0
    assert grupos[0]["remaining"] == 300
# 🧪 [FIM: TESTE - INSTALLMENTS QUITACAO PELO CICLO]
# 🧪 [INÍCIO: TESTE - DIVISAO E GRUPO PARIDADE COM O NODE]
def test_dividir_em_parcelas_paridade_com_o_node() -> None:
    """Os MESMOS vetores de `dividirEmParcelas` em `src/lib/installments.test.ts` (prévia da tela).

    A divisão é do SERVIDOR (fonte única): o Mercado Pago e o lançamento manual usam ESTA função. A
    soma é sempre o total — a ÚLTIMA parcela absorve a diferença de arredondamento.
    """
    iguais = dividir_em_parcelas(1000, 4, "2026-01-10")
    assert [parcela["valor"] for parcela in iguais] == [250, 250, 250, 250]
    assert [parcela["numero"] for parcela in iguais] == [1, 2, 3, 4]
    assert [parcela["total"] for parcela in iguais] == [4, 4, 4, 4]

    quebradas = dividir_em_parcelas(100, 3, "2026-01-10")
    assert quebradas[0]["valor"] == 33.33
    assert quebradas[2]["valor"] == 33.34  # absorve o centavo
    assert round(sum(parcela["valor"] for parcela in quebradas), 2) == 100

    meses = dividir_em_parcelas(300, 3, "2026-01-10")
    assert [parcela["data"] for parcela in meses] == ["2026-01-10", "2026-02-10", "2026-03-10"]
    assert dividir_em_parcelas(200, 2, "2026-01-31")[1]["data"] == "2026-02-28"

    assert dividir_em_parcelas(100, 1, "2026-01-10") == []
    assert dividir_em_parcelas(0, 3, "2026-01-10") == []
    assert dividir_em_parcelas(100, 3, "") == []


def test_chave_do_grupo_e_a_mesma_da_fatura_importada() -> None:
    """A chave determinística é a MESMA da importação do PDF (`test_pdf.py` usa este formato)."""
    assert chave_do_grupo("card1", "PARCELA 03/10 TV SAMSUNG", 10) == "card1|tv samsung|10"
    # Sem cartão a chave começa vazia (a compra não tem conta, §I1).
    assert chave_do_grupo(None, "Curso", 3) == "|curso|3"
    # Descrição já sem o marcador continua idêntica (idempotente).
    assert chave_do_grupo("card1", "TV SAMSUNG", 10) == "card1|tv samsung|10"
# 🧪 [FIM: TESTE - DIVISAO E GRUPO PARIDADE COM O NODE]
# 🧪 [FIM: TESTE - INSTALLMENTS_PARITY]


# 🧪 [INÍCIO: TESTE - CATEGORIZATION_PARITY]
"""Paridade do alcance de regra com `src/lib/categorizer.ts::alcanceDaRegra` (§45)."""
from __future__ import annotations

from typing import Any

from backend.app.domain.categorization import alcance_da_regra


def tx(
    description: str,
    tipo: str = "expense",
    counterparties: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    return {"description": description, "type": tipo, "counterparties": counterparties or []}


# 🧪 [INÍCIO: TESTE - ALCANCE DA REGRA]
def test_alcance_casa_por_palavra_e_conta_por_tipo() -> None:
    """A palavra casa por contencao com tamanho util ("uber" pega "Uber do Brasil"), nao "99app"."""
    txs = [
        tx("Uber do Brasil"),
        tx("UBER *TRIP"),
        tx("99app"),
        tx("Padaria"),
        tx("Uber", tipo="income"),
    ]
    alcance = alcance_da_regra(txs, "uber")
    assert alcance["total"] == 3
    assert alcance["despesas"] == 2
    assert alcance["receitas"] == 1
    assert alcance["transferencias"] == 0
    assert alcance["nomes"] == ["Uber do Brasil", "UBER *TRIP", "Uber"]


def test_alcance_filtra_por_tipo() -> None:
    txs = [tx("Uber", "expense"), tx("Uber", "income")]
    assert alcance_da_regra(txs, "uber", "expense")["total"] == 1
    assert alcance_da_regra(txs, "uber", "income")["total"] == 1


def test_regra_transferencia_alcanca_qualquer_tipo() -> None:
    txs = [tx("Uber", "expense"), tx("Uber", "income"), tx("Uber", "transfer")]
    assert alcance_da_regra(txs, "uber", "transfer")["total"] == 3
    assert alcance_da_regra(txs, "uber", "transfer")["transferencias"] == 1


def test_prefere_contraparte_e_usa_descricao_de_reserva() -> None:
    txs = [
        tx("PAG*Loja", counterparties=[{"kind": "merchant", "name": "Uber do Brasil"}]),
        tx("Uber"),
    ]
    assert alcance_da_regra(txs, "uber")["total"] == 2


def test_chave_vazia_nao_alcanca_nada() -> None:
    alcance = alcance_da_regra([tx("Uber")], "")
    assert alcance["total"] == 0
    assert alcance["nomes"] == []


def test_lista_de_nomes_tem_teto_de_cinco() -> None:
    txs = [tx(f"Uber {i}") for i in range(8)]
    assert len(alcance_da_regra(txs, "uber")["nomes"]) == 5
# 🧪 [FIM: TESTE - ALCANCE DA REGRA]
# 🧪 [FIM: TESTE - CATEGORIZATION_PARITY]

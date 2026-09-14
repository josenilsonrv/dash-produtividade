"""Paridade do modulo de deduplicacao com `src/lib/importDedup.ts`.

Os valores esperados foram gerados executando a MESMA funcao no Node, garantindo que
o Python e o TypeScript produzam hashes identicos.
"""
from __future__ import annotations

from backend.app.domain.dedup import (
    classify_candidates,
    description_similarity,
    find_duplicate,
    hash_string,
    normalize_text,
    summarize_levels,
    transaction_hash,
)


def test_hash_string_parity_with_node() -> None:
    # Gerados com: node -e "const h=v=>{...djb2...}; console.log(h(v))"
    assert hash_string("hello world") == "3551c8c1"
    assert hash_string("w1|acc1|2025-01-05|8500.00|salario") == "f5273444"
    assert hash_string("alimentacao saude") == "087d8355"
    assert hash_string("") == "00001505"


def test_normalize_text_remove_acentos_e_pontuacao() -> None:
    assert normalize_text("Salário") == "salario"
    assert normalize_text("Pão de Açúcar!!") == "pao de acucar"
    assert normalize_text("  Uber - Viagem   centro  ") == "uber viagem centro"
    assert normalize_text("Alimentação") == "alimentacao"


def test_transaction_hash_usa_o_mesmo_vetor_do_node() -> None:
    transaction = {
        "workspaceId": "w1",
        "accountId": "acc1",
        "date": "2025-01-05",
        "amount": 8500,
        "description": "Salário",
    }
    assert transaction_hash(transaction) == "f5273444"


def test_description_similarity() -> None:
    assert description_similarity("Supermercado Extra", "Supermercado Extra") == 1.0
    assert description_similarity("Supermercado Extra", "Supermercado Pão de Açúcar") == 0.25
    assert description_similarity("", "qualquer coisa") == 0.0


def test_find_duplicate_prioridade_external_id_e_fitid() -> None:
    existing = [
        {"id": "t1", "accountId": "acc1", "date": "2025-01-05", "amount": 10, "description": "A", "externalId": "ext-1"},
        {"id": "t2", "accountId": "acc1", "date": "2025-01-06", "amount": 20, "description": "B", "fitid": "FIT-2"},
    ]

    assert find_duplicate({"externalId": "ext-1", "accountId": "acc1"}, existing) == {
        "level": "externalId",
        "transactionId": "t1",
    }
    assert find_duplicate({"fitid": "FIT-2", "accountId": "acc1"}, existing) == {
        "level": "fitid",
        "transactionId": "t2",
    }


def test_find_duplicate_por_hash_exato() -> None:
    existing = [
        {"id": "t1", "workspaceId": "w1", "accountId": "acc1", "date": "2025-01-05", "amount": 10, "description": "Café"},
    ]
    candidate = {"workspaceId": "w1", "accountId": "acc1", "date": "2025-01-05", "amount": 10, "description": "cafe"}
    assert find_duplicate(candidate, existing) == {"level": "hash", "transactionId": "t1"}


def test_find_duplicate_por_similaridade() -> None:
    existing = [
        {"id": "t1", "accountId": "acc1", "date": "2025-01-05", "amount": 100, "description": "Supermercado Pão de Açúcar"},
    ]
    # Mesmo valor, data proxima e Jaccard >= 0.6 (2 tokens em comum de 3).
    candidate = {"accountId": "acc1", "date": "2025-01-06", "amount": 100, "description": "Supermercado Pão de Açúcar Centro"}
    assert description_similarity(existing[0]["description"], candidate["description"]) >= 0.6
    assert find_duplicate(candidate, existing) == {"level": "similar", "transactionId": "t1"}


def test_find_duplicate_fora_da_janela_ou_valor_diferente() -> None:
    existing = [
        {"id": "t1", "accountId": "acc1", "date": "2025-01-05", "amount": 100, "description": "Supermercado Extra"},
    ]
    fora_da_janela = {"accountId": "acc1", "date": "2025-03-05", "amount": 100, "description": "Supermercado Extra"}
    valor_diferente = {"accountId": "acc1", "date": "2025-01-06", "amount": 999, "description": "Supermercado Extra"}
    assert find_duplicate(fora_da_janela, existing) is None
    assert find_duplicate(valor_diferente, existing) is None


def test_classify_candidates_e_resumo() -> None:
    existing = [
        {"id": "t1", "workspaceId": "w1", "accountId": "acc1", "date": "2025-01-05", "amount": 10, "description": "Café", "fitid": "F1"},
    ]
    candidates = [
        {"workspaceId": "w1", "accountId": "acc1", "date": "2025-01-05", "amount": 10, "description": "Café", "fitid": "F1"},
        {"workspaceId": "w1", "accountId": "acc1", "date": "2025-02-10", "amount": 55, "description": "Livro novo"},
    ]

    unique, duplicates = classify_candidates(candidates, existing)
    assert len(unique) == 1
    assert unique[0]["description"] == "Livro novo"
    assert len(duplicates) == 1
    assert duplicates[0][1]["level"] == "fitid"
    assert summarize_levels(duplicates) == {"externalId": 0, "fitid": 1, "hash": 0, "similar": 0}


def test_importar_o_mesmo_arquivo_duas_vezes_marca_tudo_como_duplicado() -> None:
    rows = [
        {"workspaceId": "w1", "accountId": "acc1", "date": "2025-01-05", "amount": 10, "description": "Café"},
        {"workspaceId": "w1", "accountId": "acc1", "date": "2025-01-06", "amount": 20, "description": "Pão"},
    ]
    # Nada existe ainda -> tudo entra.
    unique, duplicates = classify_candidates(rows, [])
    assert len(unique) == 2 and duplicates == []

    # Simula a base ja contendo o que entrou.
    existing = [{"id": f"t{index}", **row} for index, row in enumerate(unique)]
    unique_again, duplicates_again = classify_candidates(rows, existing)
    assert unique_again == []
    assert len(duplicates_again) == 2

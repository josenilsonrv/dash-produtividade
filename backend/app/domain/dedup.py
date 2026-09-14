"""Deduplicacao de importacoes (port de `src/lib/importDedup.ts`, §43).

Prioridade: External ID -> FITID (OFX) -> Hash -> Similaridade.
O hash djb2 e reproduzido com a semantica exata do JS (`>>> 0` e code units UTF-16),
para que os vetores de teste do TypeScript e do Python coincidam.
"""
from __future__ import annotations

import re
import unicodedata
from collections.abc import Mapping, Sequence
from typing import Any

DUPLICATE_LEVELS = ("externalId", "fitid", "hash", "similar")
SIMILARITY_THRESHOLD = 0.6
SIMILARITY_WINDOW_DAYS = 3

_NON_ALNUM = re.compile(r"[^a-z0-9\s]")
_SPACES = re.compile(r"\s+")


def normalize_text(value: str) -> str:
    """Normaliza texto: minusculas, sem acento, sem pontuacao, espacos unicos."""
    decomposed = unicodedata.normalize("NFD", value.lower())
    without_marks = "".join(char for char in decomposed if unicodedata.category(char) != "Mn")
    return _SPACES.sub(" ", _NON_ALNUM.sub(" ", without_marks)).strip()


def hash_string(value: str) -> str:
    """Hash determinístico djb2 — equivalente exato do JS `hashString`."""
    hash_value = 5381
    units = value.encode("utf-16-le")
    for index in range(0, len(units), 2):
        code_unit = units[index] | (units[index + 1] << 8)
        hash_value = ((hash_value << 5) + hash_value + code_unit) & 0xFFFFFFFF
    return format(hash_value, "x").zfill(8)


def _field(source: Mapping[str, Any], key: str) -> Any:
    return source.get(key)


def transaction_hash(source: Mapping[str, Any]) -> str:
    """Hash do lancamento: workspace + conta + data + valor + descricao normalizada."""
    workspace = _field(source, "workspaceId") or ""
    amount = float(_field(source, "amount") or 0)
    description = str(_field(source, "description") or "")
    return hash_string(
        "|".join(
            [
                str(workspace),
                str(_field(source, "accountId") or ""),
                str(_field(source, "date") or ""),
                f"{amount:.2f}",
                normalize_text(description),
            ]
        )
    )


def _tokens(value: str) -> set[str]:
    return {word for word in normalize_text(value).split(" ") if len(word) > 2}


def description_similarity(a: str, b: str) -> float:
    """Similaridade de Jaccard entre duas descricoes (0 a 1)."""
    tokens_a = _tokens(a)
    tokens_b = _tokens(b)
    if not tokens_a or not tokens_b:
        return 0.0
    intersection = len(tokens_a & tokens_b)
    return intersection / (len(tokens_a) + len(tokens_b) - intersection)


def _same_workspace(a: Mapping[str, Any], b: Mapping[str, Any]) -> bool:
    """Mesmo workspace — impede FITID/ID externo de outro workspace virar "duplicata"."""
    return (a.get("workspaceId") or "") == (b.get("workspaceId") or "")


def find_duplicate(
    candidate: Mapping[str, Any], existing: Sequence[Mapping[str, Any]]
) -> dict[str, str] | None:
    """Procura a melhor correspondencia de um candidato entre os lancamentos existentes."""
    external_id = candidate.get("externalId")
    if external_id:
        for item in existing:
            if (
                item.get("externalId")
                and item["externalId"] == external_id
                and _same_workspace(item, candidate)
            ):
                return {"level": "externalId", "transactionId": str(item.get("id", ""))}

    fitid = candidate.get("fitid")
    if fitid:
        for item in existing:
            if item.get("fitid") and item["fitid"] == fitid and _same_workspace(item, candidate):
                return {"level": "fitid", "transactionId": str(item.get("id", ""))}

    same_account = [
        item
        for item in existing
        if item.get("accountId") == candidate.get("accountId") and _same_workspace(item, candidate)
    ]

    target_hash = transaction_hash(candidate)
    for item in same_account:
        if transaction_hash(item) == target_hash:
            return {"level": "hash", "transactionId": str(item.get("id", ""))}

    from_date = add_days(str(candidate.get("date") or ""), -SIMILARITY_WINDOW_DAYS)
    to_date = add_days(str(candidate.get("date") or ""), SIMILARITY_WINDOW_DAYS)
    candidate_amount = float(candidate.get("amount") or 0)

    best: tuple[str, str, float] | None = None
    for item in same_account:
        item_date = str(item.get("date") or "")
        if item_date < from_date or item_date > to_date:
            continue
        if abs(float(item.get("amount") or 0) - candidate_amount) >= 0.01:
            continue
        score = description_similarity(str(item.get("description") or ""), str(candidate.get("description") or ""))
        if score >= SIMILARITY_THRESHOLD and (best is None or score > best[2]):
            best = ("similar", str(item.get("id", "")), score)

    if best is None:
        return None
    return {"level": best[0], "transactionId": best[1]}


def classify_candidates(
    candidates: Sequence[Mapping[str, Any]], existing: Sequence[Mapping[str, Any]]
) -> tuple[list[Mapping[str, Any]], list[tuple[Mapping[str, Any], dict[str, str]]]]:
    """Separa as linhas novas (`unique`) das ja existentes (`duplicates`)."""
    unique: list[Mapping[str, Any]] = []
    duplicates: list[tuple[Mapping[str, Any], dict[str, str]]] = []
    for candidate in candidates:
        match = find_duplicate(candidate, existing)
        if match:
            duplicates.append((candidate, match))
        else:
            unique.append(candidate)
    return unique, duplicates


def summarize_levels(duplicates: Sequence[tuple[Mapping[str, Any], dict[str, str]]]) -> dict[str, int]:
    """Resumo por nivel, usado no historico de importacao."""
    summary = {level: 0 for level in DUPLICATE_LEVELS}
    for _, match in duplicates:
        summary[match["level"]] = summary.get(match["level"], 0) + 1
    return summary


def add_days(iso: str, days: int) -> str:
    """Soma dias a `YYYY-MM-DD` (import tardio de `domain.dates` para evitar ciclo)."""
    from .dates import add_days_iso

    return add_days_iso(iso, days)

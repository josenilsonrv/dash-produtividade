# ⚙️ [INÍCIO: DOMÍNIO - DEDUP]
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


# ⚙️ [INÍCIO: DOMÍNIO - DEDUP - NORMALIZE TEXT]
def normalize_text(value: str) -> str:
    """Normaliza texto: minusculas, sem acento, sem pontuacao, espacos unicos."""
    decomposed = unicodedata.normalize("NFD", value.lower())
    without_marks = "".join(char for char in decomposed if unicodedata.category(char) != "Mn")
    return _SPACES.sub(" ", _NON_ALNUM.sub(" ", without_marks)).strip()
# ⚙️ [FIM: DOMÍNIO - DEDUP - NORMALIZE TEXT]


# ⚙️ [INÍCIO: DOMÍNIO - DEDUP - HASH STRING]
def hash_string(value: str) -> str:
    """Hash determinístico djb2 — equivalente exato do JS `hashString`."""
    hash_value = 5381
    units = value.encode("utf-16-le")
    for index in range(0, len(units), 2):
        code_unit = units[index] | (units[index + 1] << 8)
        hash_value = ((hash_value << 5) + hash_value + code_unit) & 0xFFFFFFFF
    return format(hash_value, "x").zfill(8)
# ⚙️ [FIM: DOMÍNIO - DEDUP - HASH STRING]


# ⚙️ [INÍCIO: DOMÍNIO - DEDUP - FIELD]
def _field(source: Mapping[str, Any], key: str) -> Any:
    return source.get(key)
# ⚙️ [FIM: DOMÍNIO - DEDUP - FIELD]


# ⚙️ [INÍCIO: DOMÍNIO - DEDUP - PORTADOR]
def _portador(source: Mapping[str, Any]) -> str:
    """Chave do PORTADOR do lancamento: a conta quando existe, senao o cartao (§P2).

    Compra de CARTAO nao tem `accountId`. Sem o `cardId` na chave, dois cartoes diferentes com a
    MESMA data/valor/descricao colidiriam (virariam "duplicata") e a busca por similaridade
    compararia cartoes entre si. Espelhado em `src/lib/importDedup.ts::portador`.
    """
    return str(source.get("accountId") or source.get("cardId") or "")
# ⚙️ [FIM: DOMÍNIO - DEDUP - PORTADOR]


# ⚙️ [INÍCIO: DOMÍNIO - DEDUP - TRANSACTION HASH]
def transaction_hash(source: Mapping[str, Any]) -> str:
    """Hash do lancamento: workspace + portador + data + valor + descricao normalizada."""
    workspace = _field(source, "workspaceId") or ""
    amount = float(_field(source, "amount") or 0)
    description = str(_field(source, "description") or "")
    return hash_string(
        "|".join(
            [
                str(workspace),
                _portador(source),
                str(_field(source, "date") or ""),
                f"{amount:.2f}",
                normalize_text(description),
            ]
        )
    )
# ⚙️ [FIM: DOMÍNIO - DEDUP - TRANSACTION HASH]


# ⚙️ [INÍCIO: DOMÍNIO - DEDUP - TOKENS]
def _tokens(value: str) -> set[str]:
    return {word for word in normalize_text(value).split(" ") if len(word) > 2}
# ⚙️ [FIM: DOMÍNIO - DEDUP - TOKENS]


# ⚙️ [INÍCIO: DOMÍNIO - DEDUP - DESCRIPTION SIMILARITY]
def description_similarity(a: str, b: str) -> float:
    """Similaridade de Jaccard entre duas descricoes (0 a 1)."""
    tokens_a = _tokens(a)
    tokens_b = _tokens(b)
    if not tokens_a or not tokens_b:
        return 0.0
    intersection = len(tokens_a & tokens_b)
    return intersection / (len(tokens_a) + len(tokens_b) - intersection)
# ⚙️ [FIM: DOMÍNIO - DEDUP - DESCRIPTION SIMILARITY]


# ⚙️ [INÍCIO: DOMÍNIO - DEDUP - SAME WORKSPACE]
def _same_workspace(a: Mapping[str, Any], b: Mapping[str, Any]) -> bool:
    """Mesmo workspace — impede FITID/ID externo de outro workspace virar "duplicata"."""
    return (a.get("workspaceId") or "") == (b.get("workspaceId") or "")
# ⚙️ [FIM: DOMÍNIO - DEDUP - SAME WORKSPACE]


# ⚙️ [INÍCIO: DOMÍNIO - DEDUP - FIND DUPLICATE]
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
        if _portador(item) == _portador(candidate) and _same_workspace(item, candidate)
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
# ⚙️ [FIM: DOMÍNIO - DEDUP - FIND DUPLICATE]


# ⚙️ [INÍCIO: DOMÍNIO - DEDUP - CLASSIFY CANDIDATES]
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
# ⚙️ [FIM: DOMÍNIO - DEDUP - CLASSIFY CANDIDATES]


# ⚙️ [INÍCIO: DOMÍNIO - DEDUP - SUMMARIZE LEVELS]
def summarize_levels(duplicates: Sequence[tuple[Mapping[str, Any], dict[str, str]]]) -> dict[str, int]:
    """Resumo por nivel, usado no historico de importacao."""
    summary = {level: 0 for level in DUPLICATE_LEVELS}
    for _, match in duplicates:
        summary[match["level"]] = summary.get(match["level"], 0) + 1
    return summary
# ⚙️ [FIM: DOMÍNIO - DEDUP - SUMMARIZE LEVELS]


# ⚙️ [INÍCIO: DOMÍNIO - DEDUP - RESUMO POR NIVEL]
def resumo_por_nivel(level: str, quantidade: int) -> dict[str, int]:
    """Resumo zerado com UM nivel preenchido.

    Usado pelas sincronizacoes que deduplicam so por `externalId` (Mercado Pago / Open
    Finance): o `ImportJob` delas passa a ter `levels` igual ao das demais origens (§2.5),
    em vez de ficar vazio.
    """
    resumo = {nivel: 0 for nivel in DUPLICATE_LEVELS}
    if quantidade and level in resumo:
        resumo[level] = quantidade
    return resumo
# ⚙️ [FIM: DOMÍNIO - DEDUP - RESUMO POR NIVEL]


# ⚙️ [INÍCIO: DOMÍNIO - DEDUP - ADD DAYS]
def add_days(iso: str, days: int) -> str:
    """Soma dias a `YYYY-MM-DD` (import tardio de `domain.dates` para evitar ciclo)."""
    from .dates import add_days_iso

    return add_days_iso(iso, days)
# ⚙️ [FIM: DOMÍNIO - DEDUP - ADD DAYS]


# ⚙️ [INÍCIO: DOMÍNIO - DEDUP - FIND DUPLICATE ENTRE CONTAS]
def find_duplicate_entre_contas(
    candidate: Mapping[str, Any],
    existing: Sequence[Mapping[str, Any]],
    *,
    ignorados: frozenset[str] = frozenset(),
) -> dict[str, str] | None:
    """Duplicata entre CONTAS diferentes (§R4).

    O comparador normal exige a MESMA conta — e por isso o Mercado Pago e o extrato do banco
    (ou o arquivo e a conta conectada) nunca se enxergavam, mesmo sendo o mesmo dinheiro saindo
    duas vezes. Aqui a comparacao ignora a conta:

    - mesmo `workspaceId`;
    - valor igual (±1 centavo);
    - data a ate 3 dias;
    - descricao compativel (mesma similaridade do dedup normal).

    Duas coisas NAO entram: a propria conta (isso e o dedup normal) e os `externalId` que o
    usuario ja marcou como "nao e duplicata" (`ignorados`).
    """
    if candidate.get("cardId"):
        return None

    chave = str(candidate.get("externalId") or "")
    if chave and chave in ignorados:
        return None

    candidate_date = str(candidate.get("date") or "")
    if not candidate_date:
        return None
    candidate_amount = float(candidate.get("amount") or 0)
    from_date = add_days(candidate_date, -SIMILARITY_WINDOW_DAYS)
    to_date = add_days(candidate_date, SIMILARITY_WINDOW_DAYS)

    best: tuple[str, str, float] | None = None
    for item in existing:
        if not _same_workspace(item, candidate):
            continue
        # Compra de CARTAO fica fora da comparacao CRUZADA (§P2): o portador e o cartao e o dedup
        # normal ja cuida. Sem isto, dois cartoes diferentes com a mesma compra virariam duplicata.
        if item.get("cardId"):
            continue
        # Mesmo portador (conta ou cartao): quem cuida e o dedup normal (nao e duplicata CRUZADA).
        if _portador(item) == _portador(candidate):
            continue
        item_date = str(item.get("date") or "")
        if item_date < from_date or item_date > to_date:
            continue
        if abs(float(item.get("amount") or 0) - candidate_amount) >= 0.01:
            continue
        score = description_similarity(
            str(item.get("description") or ""), str(candidate.get("description") or "")
        )
        if score >= SIMILARITY_THRESHOLD and (best is None or score > best[2]):
            best = ("similar", str(item.get("id", "")), score)

    if best is None:
        return None
    return {"level": best[0], "transactionId": best[1]}
# ⚙️ [FIM: DOMÍNIO - DEDUP - FIND DUPLICATE ENTRE CONTAS]


# ⚙️ [INÍCIO: DOMÍNIO - DEDUP - CLASSIFICAR CANDIDATOS]
def classificar_candidatos(
    candidates: Sequence[Mapping[str, Any]],
    existing: Sequence[Mapping[str, Any]],
    *,
    ignorados: frozenset[str] = frozenset(),
) -> tuple[list[Mapping[str, Any]], list[tuple[Mapping[str, Any], dict[str, str]]]]:
    """`classify_candidates` + a duplicata ENTRE CONTAS (§R4).

    Primeiro roda o dedup normal (externalId/fitid/hash/similaridade na mesma conta); o que
    sobra e comparado com as outras contas. As decisoes de "nao e duplicata" (`ignorados`)
    entram apenas na etapa cruzada — o dedup normal continua valendo para o que e fato.
    """
    unique, duplicates = classify_candidates(candidates, existing)
    novos: list[Mapping[str, Any]] = []
    for candidate in unique:
        match = find_duplicate_entre_contas(candidate, existing, ignorados=ignorados)
        if match:
            duplicates.append((candidate, match))
        else:
            novos.append(candidate)
    return novos, duplicates
# ⚙️ [FIM: DOMÍNIO - DEDUP - CLASSIFICAR CANDIDATOS]


# ⚙️ [INÍCIO: DOMÍNIO - DEDUP - POSSIVEIS ENTRE CONTAS]
def possiveis_entre_contas(
    criados: Sequence[Mapping[str, Any]],
    existentes: Sequence[Mapping[str, Any]],
    *,
    ignorados: frozenset[str] = frozenset(),
) -> list[tuple[Mapping[str, Any], dict[str, str]]]:
    """Pares (criado, match) entre lancamentos RECEM-importados e o resto da base (§R4).

    Usado ao fim das sincronizacoes (Mercado Pago / Open Finance): o que entrou agora e comparado
    com o que ja existia em OUTRAS contas. Mesma conta nao conta (o dedup normal ja cuidou).
    """
    achados: list[tuple[Mapping[str, Any], dict[str, str]]] = []
    for candidate in criados:
        match = find_duplicate_entre_contas(candidate, existentes, ignorados=ignorados)
        if match:
            achados.append((candidate, match))
    return achados
# ⚙️ [FIM: DOMÍNIO - DEDUP - POSSIVEIS ENTRE CONTAS]


# ⚙️ [INÍCIO: DOMÍNIO - DEDUP - ITEM DE CONCILIACAO]
def item_de_conciliacao(transaction: Mapping[str, Any]) -> dict[str, Any]:
    """Linha de conciliacao: o lancamento sem os campos de IDENTIDADE do registro local.

    O item separado ainda NAO e um lancamento da base (vai ganhar id na decisao do usuario), mas
    carrega tudo o que o provedor mandou — inclusive o `externalId`, que e a chave da decisao.
    """
    return {
        chave: valor
        for chave, valor in transaction.items()
        if chave not in ("id", "workspaceId", "importJobId")
    }
# ⚙️ [FIM: DOMÍNIO - DEDUP - ITEM DE CONCILIACAO]
# ⚙️ [FIM: DOMÍNIO - DEDUP]

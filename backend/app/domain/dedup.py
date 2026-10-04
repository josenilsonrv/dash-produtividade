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


# ⚙️ [INÍCIO: DOMÍNIO - DEDUP - CHAVE COMPOSTA]
def _chave(workspace: str, valor: str) -> str:
    """Chave do indice: o WORKSPACE faz parte da identidade (espelho do cliente, §3.2)."""
    return f"{workspace}\u0000{valor}"
# ⚙️ [FIM: DOMÍNIO - DEDUP - CHAVE COMPOSTA]


# ⚙️ [INÍCIO: DOMÍNIO - DEDUP - INDEXAR EXISTENTES]
def _indexar_em(indice: dict[str, Any], itens: Sequence[Mapping[str, Any]], inicio: int) -> None:
    """Anexa `itens` ao indice a partir da posicao `inicio` (preserva a ORDEM da base).

    A `posicao` e' o DESEMPATE do dedup cruzado (`find_duplicate_entre_contas`: empate -> quem
    aparece ANTES na base). Anexar com posicoes CONTINUAS equivale a reindexar a base inteira numa
    passada — e' o que permite REUSAR o MESMO indice entre as paginas de um lote (speed/T2): a
    proxima pagina deduplica sem reler o banco e o resultado nao muda (`test_ingest_fatiado`).
    """
    for deslocamento, item in enumerate(itens):
        posicao = inicio + deslocamento
        workspace = str(item.get("workspaceId") or "")
        external_id = item.get("externalId")
        if external_id:
            indice["by_external_id"].setdefault(_chave(workspace, str(external_id)), []).append(item)
        fitid = item.get("fitid")
        if fitid:
            indice["by_fitid"].setdefault(_chave(workspace, str(fitid)), []).append(item)
        indice["by_hash"].setdefault(transaction_hash(item), []).append(item)
        indice["by_portador"].setdefault(_chave(workspace, _portador(item)), []).append(item)
        cent = round(float(item.get("amount") or 0) * 100)
        indice["by_cent"].setdefault(_chave(workspace, str(cent)), []).append((posicao, item))
    indice["total"] = inicio + len(itens)


def indexar_existentes(existing: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
    """Indice dos lancamentos existentes para a deduplicacao (T1 — §3.2 do plano de escala).

    Espelha `src/lib/importDedup.ts::indexarExistentes`: monta, numa UNICA passada, os mapas por
    `externalId`, `fitid`, `hash`, `portador` e CENTAVO do valor (para a duplicata cruzada). Antes,
    CADA candidato varria a base inteira (`find_duplicate` -> O(candidatos x base)); com o indice a
    busca vira O(candidatos + base). As listas preservam a ORDEM da base, entao o "primeiro
    casamento" continua o mesmo — o RESULTADO da deduplicacao NAO muda (`test_dedup_parity`).

    O campo `total` guarda quantos itens ja entraram, para `acrescentar_ao_indice` continuar as
    posicoes (usado pelo driver do lote fatiado, que mantem UM indice por lote).
    """
    indice: dict[str, Any] = {
        "by_external_id": {},
        "by_fitid": {},
        "by_hash": {},
        "by_portador": {},
        "by_cent": {},
        "total": 0,
    }
    _indexar_em(indice, existing, 0)
    return indice
# ⚙️ [FIM: DOMÍNIO - DEDUP - INDEXAR EXISTENTES]


# ⚙️ [INÍCIO: DOMÍNIO - DEDUP - ACRESCENTAR AO INDICE]
def acrescentar_ao_indice(indice: dict[str, Any], novos: Sequence[Mapping[str, Any]]) -> None:
    """Anexa `novos` a um indice JA montado, em posicoes CONTINUAS (speed/T2).

    Usado pelo driver do lote fatiado (`ingest.ingerir_lote_fatiado`): depois de cada pagina, as
    linhas gravadas entram no MESMO indice, para a pagina seguinte enxergar o que ja' foi importado
    SEM reler a base do banco. Muta o `indice` no lugar (e' o objeto compartilhado do lote).
    """
    _indexar_em(indice, novos, int(indice.get("total") or 0))
# ⚙️ [FIM: DOMÍNIO - DEDUP - ACRESCENTAR AO INDICE]


# ⚙️ [INÍCIO: DOMÍNIO - DEDUP - FIND DUPLICATE]
def find_duplicate(
    candidate: Mapping[str, Any],
    existing: Sequence[Mapping[str, Any]],
    indice: dict[str, Any] | None = None,
) -> dict[str, str] | None:
    """Procura a melhor correspondencia de um candidato entre os lancamentos existentes.

    `indice` (opcional) e o mapa de `indexar_existentes`: quando passado, evita remontar o indice a
    cada chamada (`classify_candidates` usa o MESMO para o lote inteiro). Sem ele, o indice e
    montado uma unica vez aqui. A ORDEM de evidencia e identica (externalId -> fitid -> hash ->
    similaridade) e as listas preservam a ordem da base — o resultado nao muda.
    """
    if indice is None:
        indice = indexar_existentes(existing)
    workspace = str(candidate.get("workspaceId") or "")

    external_id = candidate.get("externalId")
    if external_id:
        hit = indice["by_external_id"].get(_chave(workspace, str(external_id)))
        if hit:
            return {"level": "externalId", "transactionId": str(hit[0].get("id", ""))}

    fitid = candidate.get("fitid")
    if fitid:
        hit = indice["by_fitid"].get(_chave(workspace, str(fitid)))
        if hit:
            return {"level": "fitid", "transactionId": str(hit[0].get("id", ""))}

    same_account = indice["by_portador"].get(_chave(workspace, _portador(candidate)), [])

    target_hash = transaction_hash(candidate)
    for item in indice["by_hash"].get(target_hash, []):
        if _portador(item) == _portador(candidate) and _same_workspace(item, candidate):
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
    candidates: Sequence[Mapping[str, Any]],
    existing: Sequence[Mapping[str, Any]],
    indice: dict[str, Any] | None = None,
) -> tuple[list[Mapping[str, Any]], list[tuple[Mapping[str, Any], dict[str, str]]]]:
    """Separa as linhas novas (`unique`) das ja existentes (`duplicates`).

    O indice de `existing` e montado UMA vez e reaproveitado para todo o lote (`indice` opcional
    para quem quiser compartilhar com a etapa cruzada).
    """
    if indice is None:
        indice = indexar_existentes(existing)
    unique: list[Mapping[str, Any]] = []
    duplicates: list[tuple[Mapping[str, Any], dict[str, str]]] = []
    for candidate in candidates:
        match = find_duplicate(candidate, existing, indice)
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
    indice: dict[str, Any] | None = None,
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

    Indexado (T1): a varredura antes era O(base) por candidato. Agora so os itens do MESMO centavo
    (e vizinhos de ±1) sao visitados — os demais campos continuam exatamente os mesmos, inclusive o
    desempate (vence o de maior score; empate -> o que aparece ANTES na base).
    """
    if candidate.get("cardId"):
        return None

    chave = str(candidate.get("externalId") or "")
    if chave and chave in ignorados:
        return None

    candidate_date = str(candidate.get("date") or "")
    if not candidate_date:
        return None

    if indice is None:
        indice = indexar_existentes(existing)
    workspace = str(candidate.get("workspaceId") or "")
    candidate_amount = float(candidate.get("amount") or 0)
    from_date = add_days(candidate_date, -SIMILARITY_WINDOW_DAYS)
    to_date = add_days(candidate_date, SIMILARITY_WINDOW_DAYS)
    cent = round(candidate_amount * 100)

    # Buckets do centavo (c-1, c, c+1) cobrem a folga de ±1 centavo sem depender do arredondamento
    # de float. Dentro de cada bucket os itens vem na ORDEM da base.
    best: tuple[str, str, float] | None = None
    melhor_posicao: int | None = None
    for delta in (-1, 0, 1):
        for posicao, item in indice["by_cent"].get(_chave(workspace, str(cent + delta)), []):
            # Compra de CARTAO fica fora da comparacao CRUZADA (§P2): o portador e o cartao e o
            # dedup normal ja cuida. Sem isto, dois cartoes diferentes com a mesma compra virariam
            # "duplicata".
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
            if score >= SIMILARITY_THRESHOLD and (
                best is None
                or score > best[2]
                or (score == best[2] and (melhor_posicao is None or posicao < melhor_posicao))
            ):
                best = ("similar", str(item.get("id", "")), score)
                melhor_posicao = posicao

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
    indice: dict[str, Any] | None = None,
) -> tuple[list[Mapping[str, Any]], list[tuple[Mapping[str, Any], dict[str, str]]]]:
    """`classify_candidates` + a duplicata ENTRE CONTAS (§R4).

    Primeiro roda o dedup normal (externalId/fitid/hash/similaridade na mesma conta); o que
    sobra e comparado com as outras contas. As decisoes de "nao e duplicata" (`ignorados`)
    entram apenas na etapa cruzada — o dedup normal continua valendo para o que e fato.

    `indice` (speed/T2) permite ao driver do lote fatiado reusar o MESMO indice entre as paginas:
    quando ausente, ele e' montado de `existing` (comportamento anterior).
    """
    if indice is None:
        indice = indexar_existentes(existing)
    unique, duplicates = classify_candidates(candidates, existing, indice)
    novos: list[Mapping[str, Any]] = []
    for candidate in unique:
        match = find_duplicate_entre_contas(candidate, existing, ignorados=ignorados, indice=indice)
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
    indice = indexar_existentes(existentes)
    achados: list[tuple[Mapping[str, Any], dict[str, str]]] = []
    for candidate in criados:
        match = find_duplicate_entre_contas(candidate, existentes, ignorados=ignorados, indice=indice)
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

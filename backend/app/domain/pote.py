# ⚙️ [INÍCIO: DOMÍNIO - POTE]
"""Detector de movimentacao de POTE no TEXTO do extrato (Fase 1 do plano de lacunas).

Diferente do dominio do PROVEDOR (`domain/mercadopago.py::movimentacao_de_pote`, que le as PONTAS no
JSON da API), aqui lemos a DESCRICAO que aparece no extrato (PDF/OFX/CSV). O Mercado Pago grava a
ida e a volta do dinheiro entre o SALDO da conta e os POTES (os cofrinhos do app do MP — "Reserva",
"Curtição", "Etapa"…) com verbos fixos:

    Dinheiro reservado <n>- <Pote>   -> APORTE  (saldo -> pote), valor NEGATIVO
    Reserva por gastos <n>- <Pote>   -> APORTE
    Reserva programada <n>- <Pote>   -> APORTE
    Dinheiro retirado  <n>- <Pote>   -> RESGATE (pote  -> saldo), valor POSITIVO

O MESMO verbo e' sempre a MESMA direcao (o sinal do valor confirma). Esta e' a tabela UNICA de
sinonimos (Fase 4): quem quiser ensinar um verbo novo mexe SO' aqui.

Modulo PURO: nao importa o dominio do provedor, nao toca banco e nao decide tipo de lancamento — so'
DETECTA e devolve o que a tela precisa para avisar ("Movimentacao de pote detectada (N)").
"""
from __future__ import annotations

import re
from typing import Any

DIRECAO_APORTE = "aporte"
DIRECAO_RESGATE = "resgate"

# Verbos (como aparecem no extrato, SEM acento) -> direcao do dinheiro.
# A ORDEM importa: verbos mais longos antes, para "reserva por gastos" nao ser lido por um verbo
# curto que venha depois. As chaves sao minusculas (o match e' case-insensitive).
VERBOS_DE_POTE: dict[str, str] = {
    "dinheiro reservado": DIRECAO_APORTE,
    "reserva por gastos": DIRECAO_APORTE,
    "reserva programada": DIRECAO_APORTE,
    "dinheiro retirado": DIRECAO_RESGATE,
}

# Nomes de pote que o extrato do Mercado Pago costuma trazer (INFORMATIVO): a deteccao NAO depende
# deles (o nome e' livre, o usuario cria os cofrinhos que quiser), mas entram no hint quando
# aparecem. Guardados sem acento/minusculos para comparacao.
NOMES_DE_POTE_CONHECIDOS = frozenset(
    {"reserva", "curticao", "compras", "etapa", "ferrari", "despesas", "pagamentos"}
)

# O VERBO abre a DESCRICAO — que, na linha do extrato, vem DEPOIS da data (`01-10-2026 ...`). O
# prefixo de data e' opcional para a mesma funcao servir a linha inteira e a descricao isolada.
# `\b` evita casar "reserva" no meio de outra palavra; a descricao fora do inicio NAO conta (uma
# linha de "Pagamento" que cite "reserva" no meio nao e' movimentacao de pote).
_RE_VERBO = re.compile(
    r"^\s*(?:\d{1,2}[-/.]\d{1,2}(?:[-/.]\d{2,4})?\s+)?("
    + "|".join(re.escape(verbo) for verbo in VERBOS_DE_POTE)
    + r")\b",
    re.IGNORECASE,
)
# O indice do pote vem como "5-", "0-", "2-" ANTES do nome (e as vezes aparece sozinho).
_RE_INDICE = re.compile(r"^\d{1,2}\s*[-–]\s*")
# O NOME do pote: palavras (com acento) e, opcionalmente, um indice de 1-2 digitos que NAO esteja
# colado num numero maior — o "ID da operacao" tem 9-12 digitos e nao pode virar parte do nome.
_RE_NOME = re.compile(
    r"^([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ']*(?:\s+[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ']*)*(?:\s+\d{1,2}(?!\d))?)"
)


# ⚙️ [INÍCIO: DOMÍNIO - POTE - DESCRICAO SEM O VERBO]
def _descricao_sem_o_verbo(descricao: str) -> tuple[str, str] | None:
    """Devolve `(direcao, resto)` quando a descricao e' movimentacao de pote; senao `None`."""
    encontrado = _RE_VERBO.match(str(descricao or ""))
    if encontrado is None:
        return None
    verbo = encontrado.group(1).lower()
    return VERBOS_DE_POTE[verbo], str(descricao)[encontrado.end():]
# ⚙️ [FIM: DOMÍNIO - POTE - DESCRICAO SEM O VERBO]


# ⚙️ [INÍCIO: DOMÍNIO - POTE - DIRECAO DA DESCRICAO]
def direcao_da_descricao(descricao: str) -> str | None:
    """`aporte`/`resgate` quando a descricao e' movimentacao de pote; senao `None`.

    APORTE = o dinheiro SAI do saldo e vai para o cofrinho; RESGATE = volta do cofrinho para o saldo.
    """
    achado = _descricao_sem_o_verbo(descricao)
    return achado[0] if achado is not None else None
# ⚙️ [FIM: DOMÍNIO - POTE - DIRECAO DA DESCRICAO]


# ⚙️ [INÍCIO: DOMÍNIO - POTE - NOME DO POTE]
def nome_do_pote(descricao: str) -> str:
    """Nome do pote (cofrinho) citado na descricao; vazio quando nao da' para ler.

    Tolerado o `NOME <n>` (ex.: "Reserva 1", "Etapa 2"): o indice de 1-2 digitos entra no nome,
    mas o ID da operacao (4+ digitos) NAO. Nome quebrado em linha separada (sem texto apos o verbo)
    devolve vazio, sem inventar.
    """
    achado = _descricao_sem_o_verbo(descricao)
    if achado is None:
        return ""
    resto = _RE_INDICE.sub("", achado[1].strip(), count=1).strip()
    nome = _RE_NOME.match(resto)
    return nome.group(1).strip() if nome else ""
# ⚙️ [FIM: DOMÍNIO - POTE - NOME DO POTE]


# ⚙️ [INÍCIO: DOMÍNIO - POTE - CLASSIFICAR]
def classificar(descricao: str) -> dict[str, Any] | None:
    """Descricao -> `{direcao, pote, verbo}` quando e' movimentacao de pote; senao `None`."""
    achado = _descricao_sem_o_verbo(descricao)
    if achado is None:
        return None
    verbo = _RE_VERBO.match(str(descricao or ""))
    return {
        "direcao": achado[0],
        "pote": nome_do_pote(descricao),
        "verbo": verbo.group(1) if verbo else "",
    }
# ⚙️ [FIM: DOMÍNIO - POTE - CLASSIFICAR]


# ⚙️ [INÍCIO: DOMÍNIO - POTE - MOVIMENTACOES DO TEXTO]
def movimentacoes_de_pote(texto: str) -> list[dict[str, Any]]:
    """Todas as movimentacoes de pote reconhecidas no TEXTO (uma por linha que abre com o verbo).

    A linha pode quebrar entre a descricao e o VALOR (o extrato do MP faz isso): o verbo continua
    na linha dele e e' contado UMA vez — o que interessa aqui e' a CONTAGEM e a DIRECAO.
    """
    achados: list[dict[str, Any]] = []
    for linha in str(texto or "").splitlines():
        item = classificar(linha)
        if item is not None:
            achados.append(item)
    return achados
# ⚙️ [FIM: DOMÍNIO - POTE - MOVIMENTACOES DO TEXTO]


# ⚙️ [INÍCIO: DOMÍNIO - POTE - RESUMO]
def resumo_das_movimentacoes_de_pote(texto: str) -> dict[str, Any]:
    """Contagens e nomes para o hint da tela: `{total, aportes, resgates, potes}` (potes ordenados)."""
    achados = movimentacoes_de_pote(texto)
    potes = sorted({str(item["pote"]) for item in achados if item["pote"]})
    return {
        "total": len(achados),
        "aportes": sum(1 for item in achados if item["direcao"] == DIRECAO_APORTE),
        "resgates": sum(1 for item in achados if item["direcao"] == DIRECAO_RESGATE),
        "potes": potes,
    }
# ⚙️ [FIM: DOMÍNIO - POTE - RESUMO]


# ⚙️ [INÍCIO: DOMÍNIO - POTE - ID DA OPERACAO]
# O extrato do Mercado Pago traz uma coluna "ID da operacao": um numero de 9-14 digitos. E' ele que
# torna a reimportacao idempotente (1o nivel do dedup, §43) — sem ele, reenviar o mesmo extrato
# duplica as linhas. O `\b` evita casar um numero colado a outro texto.
_ID_DA_OPERACAO = re.compile(r"\b(\d{9,14})\b")


def id_da_operacao(descricao: str) -> str:
    """O "ID da operacao" (o `externalId`) lido da LINHA do extrato do MP; vazio quando nao ha'.

    Best-effort: a linha do extrato quebra em varias linhas e o id pode vir no meio, entao quem
    chama deve passar a linha INTEIRA (data + descricao + id + valor + saldo).
    """
    achado = _ID_DA_OPERACAO.search(str(descricao or ""))
    return achado.group(1) if achado else ""
# ⚙️ [FIM: DOMÍNIO - POTE - ID DA OPERACAO]


# ⚙️ [INÍCIO: DOMÍNIO - POTE - AVISO]
def aviso_de_movimentacoes_de_pote(texto: str) -> str | None:
    """Frase para a tela avisar (ou `None` quando nao ha movimentacao de pote no texto).

    O aviso NAO bloqueia a importacao: ele explica que sao movimentacoes do PROPRIO titular
    (saldo <-> cofrinho), que so' viram transferencia quando as DUAS contas existem (§60/§47).
    """
    resumo = resumo_das_movimentacoes_de_pote(texto)
    if not resumo["total"]:
        return None
    partes: list[str] = []
    if resumo["aportes"]:
        partes.append(f"{resumo['aportes']} aporte(s)")
    if resumo["resgates"]:
        partes.append(f"{resumo['resgates']} resgate(s)")
    nomes = ", ".join(resumo["potes"])
    detalhe = f" — potes: {nomes}" if nomes else ""
    return (
        f"Movimentacao de pote detectada ({resumo['total']}): "
        + " e ".join(partes)
        + detalhe
        + ". Sao movimentacoes do proprio titular (saldo <-> cofrinho): confira se as duas contas "
        "(saldo e pote) existem para virarem transferencia."
    )
# ⚙️ [FIM: DOMÍNIO - POTE - AVISO]
# ⚙️ [FIM: DOMÍNIO - POTE]

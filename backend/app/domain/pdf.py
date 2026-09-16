"""Leitura de extrato em PDF (texto) para a importacao.

`pypdf` extrai o texto; aqui transformamos as LINHAS em lancamentos. O formato aceito e o
mais comum nos extratos brasileiros:

    04/09     MERCADO SAO JOSE         123,45 D
    05/09/2026  SALARIO              8.500,00 C

As regras sao conservadoras de proposito — nao inventamos lancamento:

- a data precisa estar no INICIO da linha (`dd/mm` ou `dd/mm/aaaa`; sem ano, usa o ano
  recebido, ou o atual);
- o valor precisa estar no FIM da linha, no formato brasileiro (`1.234,56`) ou decimal com
  ponto (`1234.56`), opcionalmente com `R$`, sinal `-` e marcador `D`/`C`;
- linhas de saldo, cabecalhos e rodapes sao ignoradas (contadas como `ignoradas`);
- sem marcador explicito, o tipo vem da descricao (palavras de entrada como "salario",
  "pix recebido") e, na duvida, e despesa.

PDF de scanner (imagem) nao tem camada de texto: a tela avisa que esse caso exigiria OCR.
"""
from __future__ import annotations

import re
import unicodedata
from datetime import date
from io import BytesIO
from typing import Any

from pypdf import PdfReader

# Linha que nao e lancamento (saldo, cabecalho, rodape). A ancora `^` e proposital: a palavra
# so indica resumo/cabecalho quando ABRE a descricao — assim "POSTO TOTAL" (um posto de
# combustivel) continua sendo lancamento, enquanto "SALDO DO DIA" nao. Deliberadamente SEM
# "banco"/"cnpj": aparecem no meio de descricoes legitimas ("PAGAMENTO BANCO XYZ").
NAO_E_LANCAMENTO = re.compile(
    r"^(saldo|total|resumo|extrato|agencia|periodo|pagina|limite|disponivel|bloqueado|"
    r"ouvidoria|sac|gerado em)\b",
    re.IGNORECASE,
)

# Resumo de FATURA do cartao (modo fatura). Vocabulario proprio — nao basta o do extrato: uma
# fatura traz Vencimento, Fechamento, Limite, Pagamento minimo, Encargos, Total da fatura, etc.
# A ancora `^` mantem a regra conservadora: a palavra so indica resumo quando ABRE a descricao.
# `pagamento` cobre "PAGAMENTO", "pagamento minimo" e "pagamento efetuado": a linha de pagamento
# da fatura e IGNORADA (§I3) — o pagamento de verdade e a acao `POST /api/statements/pay`.
NAO_E_LANCAMENTO_FATURA = re.compile(
    r"^(vencimento|fechamento|pagamento|encargos|juros|iof|anuidade|total|saldo|"
    r"compras no brasil|compras no exterior|limite|disponivel|proxima fatura|"
    r"resumo|valor minimo|debitos|creditos)\b",
    re.IGNORECASE,
)

# `PARCELA 03/10` (ou `03/10` apos "PARCELA") — opcional, so no modo fatura (§1.3).
PARCELA = re.compile(r"\bparcela\s*(\d{1,2})\s*/\s*(\d{1,2})\b", re.IGNORECASE)

DATA_NO_INICIO = re.compile(r"^\s*(\d{1,2})[/\-.](\d{1,2})(?:[/\-.](\d{2,4}))?\s*")

_MONTANTE = r"(?:\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2}|\d+\.\d{2})"
VALOR_NO_FIM = re.compile(
    r"(-)?\s*(?:R\$\s*)?(" + _MONTANTE + r")\s*([DC])?\s*$", re.IGNORECASE
)

# Palavras que indicam ENTRADA de dinheiro (receita) quando a linha nao traz marcador.
PALAVRAS_DE_ENTRADA = (
    "salario",
    "provento",
    "pagamento recebido",
    "credito",
    "rendimento",
    "dividendo",
    "estorno",
    "devolucao",
    "deposito",
    "resgate",
    "recebido",
    "recebida",
    "pix recebido",
    "ted recebida",
    "transferencia recebida",
    "bonus",
    "reembolso",
    "cashback",
)


def extrair_texto(conteudo: bytes) -> str:
    """Texto de todas as paginas do PDF (vazio quando o PDF nao tem camada de texto)."""
    leitor = PdfReader(BytesIO(conteudo))
    return "\n".join(pagina.extract_text() or "" for pagina in leitor.pages)


def _normalizar(valor: str) -> str:
    """Minusculas sem acento — a comparacao das palavras-chave nao depende de acentuacao."""
    sem_acento = unicodedata.normalize("NFD", valor or "")
    return "".join(c for c in sem_acento if unicodedata.category(c) != "Mn").lower().strip()


def _para_float(valor: str) -> float:
    """`1.234,56` -> 1234.56 (e tambem aceita `1234.56`)."""
    texto = valor.strip()
    if "," in texto:
        texto = texto.replace(".", "").replace(",", ".")
    return float(texto)


def _data_iso(dia: str, mes: str, ano: str | None, ano_padrao: int) -> str:
    final = ano_padrao
    if ano:
        final = int(ano) if len(ano) == 4 else 2000 + int(ano)
    return f"{final:04d}-{int(mes):02d}-{int(dia):02d}"


def _e_entrada(descricao: str, marcador: str | None, negativo: bool) -> bool:
    """Receita? Marcador `C`/`D` manda; sem ele, decide pela descricao (e `-` = despesa)."""
    if marcador:
        return marcador.upper() == "C"
    if negativo:
        return False
    texto = _normalizar(descricao)
    return any(palavra in texto for palavra in PALAVRAS_DE_ENTRADA)


def _parse_linhas(
    texto: str,
    *,
    ano_padrao: int | None,
    proibidas: re.Pattern[str],
    parcelas: bool = False,
    card_id: str | None = None,
) -> tuple[list[dict[str, Any]], int]:
    """Regras conservadoras COMPARTILHADAS pelo extrato e pela fatura (§I5).

    Cada lancamento sai no formato que a tela de importacao ja usa:
    `{date, description, amount, type}` (mesmo caminho do OFX/CSV).
    """
    ano = ano_padrao or date.today().year
    lancamentos: list[dict[str, Any]] = []
    ignoradas = 0

    for linha in (texto or "").splitlines():
        bruta = " ".join(linha.split())
        if len(bruta) < 8:
            continue

        data = DATA_NO_INICIO.match(bruta)
        valor = VALOR_NO_FIM.search(bruta)
        if data is None or valor is None:
            ignoradas += 1
            continue

        descricao = bruta[data.end() : valor.start()].strip(" -.\t")
        if not descricao or proibidas.search(descricao):
            ignoradas += 1
            continue

        try:
            montante = _para_float(valor.group(2))
        except ValueError:
            ignoradas += 1
            continue
        if montante == 0:
            ignoradas += 1
            continue

        entrada = _e_entrada(descricao, valor.group(3), bool(valor.group(1)))
        item: dict[str, Any] = {
            "date": _data_iso(data.group(1), data.group(2), data.group(3), ano),
            "description": descricao,
            "amount": abs(montante),
            "type": "income" if entrada else "expense",
        }
        if parcelas:
            _marcar_parcela(item, descricao, card_id)
        lancamentos.append(item)

    return lancamentos, ignoradas


def _marcar_parcela(item: dict[str, Any], descricao: str, card_id: str | None) -> None:
    """Reconhece `PARCELA n/m` e marca o parcelamento no item (opcional, §1.3).

    O `installmentGroup` e deterministico (mesmo cartao + mesma descricao sem o marcador + mesmo
    total), para que as parcelas vistas em faturas diferentes caiam no MESMO grupo. Uma fatura so
    traz UMA parcela, entao nao ha como saber aqui a "primeira data" — por isso o grupo nao a usa.
    """
    encontrada = PARCELA.search(descricao)
    if not encontrada:
        return
    numero = int(encontrada.group(1))
    total = int(encontrada.group(2))
    if numero < 1 or total < 1 or numero > total:
        return
    sem_marcador = " ".join(PARCELA.sub(" ", descricao).split()).strip(" -.\t")
    item["description"] = sem_marcador or descricao
    item["installmentNumber"] = numero
    item["installmentTotal"] = total
    item["installmentGroup"] = f"{(card_id or '').strip()}|{_normalizar(item['description'])}|{total}"


def parse_linhas(
    texto: str, ano_padrao: int | None = None
) -> tuple[list[dict[str, Any]], int]:
    """Linhas do EXTRATO bancario -> `(lancamentos, ignoradas)`."""
    return _parse_linhas(texto, ano_padrao=ano_padrao, proibidas=NAO_E_LANCAMENTO)


def parse_linhas_fatura(
    texto: str, ano_padrao: int | None = None, card_id: str | None = None
) -> tuple[list[dict[str, Any]], int]:
    """Linhas da FATURA do cartao -> `(compras, ignoradas)` (§P3).

    Reusa as regras conservadoras do extrato (data no inicio + valor no fim) e troca o vocabulario
    de resumo pelo da fatura (§I5): Vencimento/Fechamento/Limite/Pagamento/Encargos/Total viram
    `ignoradas` — nao despesa. A linha de PAGAMENTO e ignorada (§I3) e, quando a data vem sem ano
    (`dd/mm`), usa o `ano_padrao` — o ano do CICLO —, para uma compra de janeiro nao cair no ciclo
    errado. Parcelas `PARCELA n/m` viram `installmentNumber/Total` + grupo deterministico (§1.3).
    """
    return _parse_linhas(
        texto,
        ano_padrao=ano_padrao,
        proibidas=NAO_E_LANCAMENTO_FATURA,
        parcelas=True,
        card_id=card_id,
    )

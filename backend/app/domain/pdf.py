# ⚙️ [INÍCIO: DOMÍNIO - PDF]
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
from datetime import date
from io import BytesIO
from typing import Any

from pypdf import PdfReader
from pypdf.generic import ContentStream

from .installments import (
    chave_do_grupo,
    numero_e_total_de_parcela,
    normalizar_descricao,
    sem_marcador_de_parcela,
)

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

# O marcador `PARCELA n/m` e a chave DETERMINISTICA do grupo vivem no DOMINIO de parcelas
# (`installments`) — fonte unica com o lancamento manual (§1.3).

DATA_NO_INICIO = re.compile(r"^\s*(\d{1,2})[/\-.](\d{1,2})(?:[/\-.](\d{2,4}))?\s*")

_MONTANTE = r"(?:\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2}|\d+\.\d{2})"
# O valor pode vir com sinal ANTES (`-2,00`), DEPOIS (`2,00-`), entre PARENTESES
# (`(2,00)` — negativo contabil) ou com marcador `D`/`C`. O `para_centavos` logo abaixo ja'
# entende todas essas formas: o regex so' precisa entregar o TOKEN inteiro para ele.
VALOR_NO_FIM = re.compile(
    r"(?:"
    r"\(\s*(?:-\s*)?(?:R\$\s*)?(?:-\s*)?(?:" + _MONTANTE + r")\s*\)"
    r"|(?:-\s*)?(?:R\$\s*)?(?:-\s*)?(?:" + _MONTANTE + r")\s*(?:[DC])?\s*-?"
    r")\s*$",
    re.IGNORECASE,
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


# ⚙️ [INÍCIO: DOMÍNIO - PDF - EXTRAIR TEXTO]
def extrair_texto(conteudo: bytes) -> str:
    """Texto de todas as paginas do PDF (vazio quando o PDF nao tem camada de texto)."""
    leitor = PdfReader(BytesIO(conteudo))
    return "\n".join(pagina.extract_text() or "" for pagina in leitor.pages)
# ⚙️ [FIM: DOMÍNIO - PDF - EXTRAIR TEXTO]


# ⚙️ [INÍCIO: DOMÍNIO - PDF - EXTRAIR TEXTO LAYOUT]
def extrair_texto_layout(conteudo: bytes) -> str:
    """Texto do PDF no modo LAYOUT: preserva o espacamento das colunas.

    E o que permite enxergar a ESTRUTURA (Data | Descricao | Valor | Saldo) sem inventar
    posicoes: `pypdf` mantem os espacos horizontais, entao celulas ficam separadas por 2+ espacos.

    Best-effort: um PDF que nao aceite o modo layout cai no texto simples — a analise continua e
    apenas perde as colunas (organizacao vira LIST/GROUPED_DATE/UNKNOWN).

    ATENCAO: a largura e ESTIMADA por caractere (`space_width`), entao em fonte proporcional ela
    erra — chegando a separar duas colunas por UM espaco (que a leitura por texto nao distingue de
    duas palavras da mesma celula). Para a tabela, o caminho confiavel e `extrair_fragmentos`
    (coordenadas x/y); este texto continua servindo de reserva e para a leitura vertical.
    """
    leitor = PdfReader(BytesIO(conteudo))
    paginas: list[str] = []
    for pagina in leitor.pages:
        try:
            paginas.append(pagina.extract_text(extraction_mode="layout") or "")
        except Exception:  # noqa: BLE001 - modo layout e otimizacao, nunca pre-requisito
            paginas.append(pagina.extract_text() or "")
    return "\n".join(paginas)
# ⚙️ [FIM: DOMÍNIO - PDF - EXTRAIR TEXTO LAYOUT]


# ⚙️ [INÍCIO: DOMÍNIO - PDF - EXTRAIR REGUAS]
def extrair_reguas(conteudo: bytes) -> list[dict[str, Any]]:
    """REGUAS desenhadas no PDF (retangulos e segmentos) — o modo *lattice* dos extratos com grade.

    Os extratos serios desenham a tabela: linha horizontal entre as movimentacoes, vertical entre
    as colunas. Quando existem, elas sao a evidencia MAIS FORTE de onde a tabela comeca e termina
    e de onde estao as colunas — muito melhor que inferir pelo espaco.

    Le os operadores do conteudo (`re`, `m`, `l`, `cm`, `q`/`Q`) e devolve:

    - `{"tipo": "horizontal", "y", "x0", "x1", "page"}`;
    - `{"tipo": "vertical", "x", "y0", "y1", "page"}`.

    Best-effort: conteudo que nao puder ser lido apenas nao acrescenta reguas.
    """
    leitor = PdfReader(BytesIO(conteudo))
    reguas: list[dict[str, Any]] = []
    for indice, pagina in enumerate(leitor.pages):
        try:
            operacoes = ContentStream(pagina.get_contents(), leitor).operations
        except Exception:  # noqa: BLE001 - sem conteudo legivel, segue sem reguas
            continue
        reguas.extend(_reguas_das_operacoes(operacoes, indice))
    return reguas
# ⚙️ [FIM: DOMÍNIO - PDF - EXTRAIR REGUAS]


# ⚙️ [INÍCIO: DOMÍNIO - PDF - REGUAS DAS OPERACOES]
def _reguas_das_operacoes(operacoes: list[Any], pagina: int) -> list[dict[str, Any]]:
    """Operadores do conteudo -> reguas, acompanhando a matriz corrente (`q`/`Q`/`cm`)."""
    identidade = (1.0, 0.0, 0.0, 1.0, 0.0, 0.0)
    pilha: list[tuple[float, ...]] = [identidade]
    matriz = identidade
    ponto: tuple[float, float] | None = None
    reguas: list[dict[str, Any]] = []

    def aplicar(x: float, y: float) -> tuple[float, float]:
        a, b, c, d, e, f = matriz
        return (a * x + c * y + e, b * x + d * y + f)

    def segmento(inicio: tuple[float, float], fim: tuple[float, float]) -> None:
        (x0, y0), (x1, y1) = aplicar(*inicio), aplicar(*fim)
        if abs(y1 - y0) <= 0.6 and abs(x1 - x0) >= 5:
            reguas.append(
                {
                    "tipo": "horizontal",
                    "y": round((y0 + y1) / 2, 2),
                    "x0": round(min(x0, x1), 2),
                    "x1": round(max(x0, x1), 2),
                    "page": pagina,
                }
            )
        elif abs(x1 - x0) <= 0.6 and abs(y1 - y0) >= 5:
            reguas.append(
                {
                    "tipo": "vertical",
                    "x": round((x0 + x1) / 2, 2),
                    "y0": round(min(y0, y1), 2),
                    "y1": round(max(y0, y1), 2),
                    "page": pagina,
                }
            )

    for operandos, operador in operacoes or []:
        try:
            nome = operador.decode("latin-1") if isinstance(operador, bytes) else str(operador)
        except Exception:  # noqa: BLE001
            continue
        if nome == "q":
            pilha.append(matriz)
        elif nome == "Q":
            matriz = pilha.pop() if len(pilha) > 1 else identidade
        elif nome == "cm" and len(operandos) >= 6:
            valores = [float(valor) for valor in operandos[:6]]
            a1, b1, c1, d1, e1, f1 = matriz
            a2, b2, c2, d2, e2, f2 = valores
            matriz = (
                a2 * a1 + b2 * c1,
                a2 * b1 + b2 * d1,
                c2 * a1 + d2 * c1,
                c2 * b1 + d2 * d1,
                e2 * a1 + f2 * c1 + e1,
                e2 * b1 + f2 * d1 + f1,
            )
        elif nome == "m" and len(operandos) >= 2:
            ponto = (float(operandos[0]), float(operandos[1]))
        elif nome == "l" and len(operandos) >= 2 and ponto is not None:
            destino = (float(operandos[0]), float(operandos[1]))
            segmento(ponto, destino)
            ponto = destino
        elif nome == "re" and len(operandos) >= 4:
            x, y, largura, altura = (float(valor) for valor in operandos[:4])
            segmento((x, y), (x + largura, y))
            segmento((x, y + altura), (x + largura, y + altura))
            segmento((x, y), (x, y + altura))
            segmento((x + largura, y), (x + largura, y + altura))
        elif nome in ("S", "s", "f", "F", "f*", "B", "b", "B*", "b*"):
            ponto = None
    return reguas
# ⚙️ [FIM: DOMÍNIO - PDF - REGUAS DAS OPERACOES]


# ⚙️ [INÍCIO: DOMÍNIO - PDF - EXTRAIR FRAGMENTOS]
def extrair_fragmentos(conteudo: bytes) -> list[dict[str, Any]]:
    """Fragmentos de texto COM POSICAO (x/y em unidades PDF), na ordem do documento.

    E a base da deteccao de colunas: `visitor_text` entrega a matriz do texto (`tm`) e a matriz
    corrente do conteudo (`cm`); a posicao real e a composicao das duas. Diferente do modo layout,
    a coordenada NAO depende de estimativa de largura de fonte — e o que impede juntar duas
    colunas quando o espacamento entre elas sai como um unico espaco.

    Cada fragmento: `{page, x, y, text, size}`. A juncao em linhas/celulas acontece em
    `pdf_estrutura.agrupar_fragmentos` (funcao PURA, testavel sem PDF).
    """
    leitor = PdfReader(BytesIO(conteudo))
    fragmentos: list[dict[str, Any]] = []

    def visitante(text: str, cm: Any, tm: Any, _fonte: Any, tamanho: Any, pagina: int) -> None:
        if not text:
            return
        for pedaco in str(text).split("\n"):
            pedaco = pedaco.strip()
            if not pedaco:
                continue
            x = tm[4] * cm[0] + tm[5] * cm[2] + cm[4]
            y = tm[4] * cm[1] + tm[5] * cm[3] + cm[5]
            fragmentos.append(
                {
                    "page": pagina,
                    "x": float(x),
                    "y": float(y),
                    "text": pedaco,
                    "size": float(tamanho or 0.0),
                }
            )

    for indice, pagina in enumerate(leitor.pages):
        try:
            pagina.extract_text(visitor_text=lambda *args, _i=indice: visitante(*args, _i))
        except Exception:  # noqa: BLE001 - pagina que nao aceita o visitante nao derruba o resto
            continue
    return fragmentos
# ⚙️ [FIM: DOMÍNIO - PDF - EXTRAIR FRAGMENTOS]



# ⚙️ [INÍCIO: DOMÍNIO - PDF - NORMALIZAR]
def _normalizar(valor: str) -> str:
    """Minusculas sem acento — a MESMA normalizacao do dominio de parcelas (`installments`)."""
    return normalizar_descricao(valor)
# ⚙️ [FIM: DOMÍNIO - PDF - NORMALIZAR]


# ⚙️ [INÍCIO: DOMÍNIO - PDF - PARA FLOAT]
def _para_float(valor: str) -> float:
    """`1.234,56` -> 1234.56 (e tambem aceita `1234.56`)."""
    texto = valor.strip()
    if "," in texto:
        texto = texto.replace(".", "").replace(",", ".")
    return float(texto)
# ⚙️ [FIM: DOMÍNIO - PDF - PARA FLOAT]


# ⚙️ [INÍCIO: DOMÍNIO - PDF - DATA ISO]
def _data_iso(dia: str, mes: str, ano: str | None, ano_padrao: int) -> str:
    final = ano_padrao
    if ano:
        final = int(ano) if len(ano) == 4 else 2000 + int(ano)
    return f"{final:04d}-{int(mes):02d}-{int(dia):02d}"


# ============ primitivas compartilhadas com a extracao por configuracao ============
#
# A analise estrutural (`pdf_estrutura.py`) e a extracao configurada precisam das MESMAS
# primitivas do parser conservador: normalizar texto, ler dinheiro e ler data. Ficam aqui
# (nucleo) para nao existir uma segunda implementacao.
# ⚙️ [FIM: DOMÍNIO - PDF - DATA ISO]


# ⚙️ [INÍCIO: DOMÍNIO - PDF - NORMALIZAR TEXTO]
def normalizar_texto(valor: str) -> str:
    """Forma canonica publica de `_normalizar` (minusculas, sem acento, sem espaco nas pontas)."""
    return _normalizar(valor)


# Montante no padrao brasileiro ou decimal com ponto — exatamente a regra do `VALOR_NO_FIM`.
MONTANTE = re.compile(r"^(?:\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2}|\d+\.\d{2})$")
# ⚙️ [FIM: DOMÍNIO - PDF - NORMALIZAR TEXTO]


# ⚙️ [INÍCIO: DOMÍNIO - PDF - PARA CENTAVOS]
def para_centavos(valor: str) -> int | None:
    """Valor monetario -> CENTAVOS inteiros com sinal. `None` quando nao e valor monetario.

    Aceita o que os extratos brasileiros usam (§23): `R$ 25,00`, `R$ -25,00`, `-R$ 25,00`,
    `25,00`, `-25,00`, `1.250,00`, `R$ 1.250,00`, `(25,00)` (negativo contabil) e marcador `D`/`C`.
    Espaco NAO SEPARAVEL (`\\xa0`, `\\u202f`...) e normalizado — PDFs usam esses caracteres entre
    `R$` e o numero.

    Inteiro em centavos de proposito: valor de movimentacao nao passa por float binario.
    """
    texto = str(valor or "").strip()
    if not texto:
        return None
    for espaco in ("\xa0", "\u202f", "\u2009", "\u2007", "\u2060"):
        texto = texto.replace(espaco, " ")
    texto = re.sub(r"(?i)\bR\$\s*", "", texto)
    negativo = False
    achado = re.match(r"(?is)^(.+?)\s*([DC])$", texto)
    if achado:
        texto, marcador = achado.group(1).strip(), achado.group(2).upper()
        if marcador == "D":
            negativo = True
    else:
        marcador = ""
    if texto.startswith("(") and texto.endswith(")"):  # negativo contabil: `(25,00)`
        negativo, texto = True, texto[1:-1].strip()
    if texto.startswith("-"):
        negativo, texto = True, texto[1:].strip()
    elif texto.endswith("-"):
        negativo, texto = True, texto[:-1].strip()
    if not MONTANTE.match(texto):
        return None
    corpo = texto.replace(".", "").replace(",", ".") if "," in texto else texto
    centavos = int(round(float(corpo) * 100))
    if marcador == "C":
        negativo = False
    return -centavos if negativo else centavos
# ⚙️ [FIM: DOMÍNIO - PDF - PARA CENTAVOS]


# ⚙️ [INÍCIO: DOMÍNIO - PDF - CENTAVOS PARA REAIS]
def centavos_para_reais(centavos: int) -> float:
    """Centavos -> reais na FRONTEIRA (o pipeline e o banco continuam em float, §34)."""
    return round(centavos / 100, 2)


_MESES = {
    "janeiro": 1,
    "fevereiro": 2,
    "marco": 3,
    "abril": 4,
    "maio": 5,
    "junho": 6,
    "julho": 7,
    "agosto": 8,
    "setembro": 9,
    "outubro": 10,
    "novembro": 11,
    "dezembro": 12,
}

# `15/08/2026`, `15-08-26`, `15.08.2026` — o ano pode faltar (§21).
_DATA_FULL = re.compile(r"^\s*(\d{1,2})[/\-.](\d{1,2})(?:[/\-.](\d{2,4}))?\s*$")
# `13 de Agosto de 2026` (§21) — o ano tambem pode faltar.
_DATA_EXTENSO = re.compile(
    r"^\s*(\d{1,2})\s+de\s+([^\W\d_]+)(?:\s+de\s+(\d{4}))?\s*$", re.IGNORECASE
)


# Data que ABRE a linha: `19 de Junho de 2026 Saldo do dia: R$ 0,00` (extrato do Banco Inter, que
# poe a data e o saldo do dia na MESMA linha). Sem ancorar no fim, ao contrario de `_DATA_*`.
_DATA_FULL_INICIO = re.compile(r"^\s*(\d{1,2})[/\-.]([0-9]{1,2})(?:[/\-.]([0-9]{2,4}))?\b")
_DATA_EXTENSO_INICIO = re.compile(
    r"^\s*(\d{1,2})\s+de\s+([^\W\d_]+)(?:\s+de\s+(\d{4}))?\b", re.IGNORECASE
)
# ⚙️ [FIM: DOMÍNIO - PDF - CENTAVOS PARA REAIS]


# ⚙️ [INÍCIO: DOMÍNIO - PDF - E DATA NO INICIO]
def e_data_no_inicio(valor: str, ano_padrao: int | None = None) -> str | None:
    """Data que ABRE a linha -> `YYYY-MM-DD`; `None` quando a linha nao COMECA com data.

    `e_data` exige que o elemento INTEIRO seja a data (o que evita confundir periodo/geracao com
    movimentacao). O extrato do Banco Inter divide a linha do dia com o saldo: sem esta variante o
    dia nunca abre e TODAS as movimentacoes ficam sem data.
    """
    texto = str(valor or "").strip()
    if not texto:
        return None
    achado = _DATA_EXTENSO_INICIO.match(texto)
    if achado:
        mes = _MESES.get(_normalizar(achado.group(2)))
        if mes:
            ano = int(achado.group(3)) if achado.group(3) else (ano_padrao or date.today().year)
            return f"{ano:04d}-{mes:02d}-{int(achado.group(1)):02d}"
        return None
    achado = _DATA_FULL_INICIO.match(texto)
    if achado:
        return _data_iso(
            achado.group(1), achado.group(2), achado.group(3), ano_padrao or date.today().year
        )
    return None


# Data em QUALQUER posicao da linha. A primeira linha de dia do Inter traz a legenda ANTES da
# data (`Valor  Saldo por transacao19 de Junho de 2026 Saldo do dia: ...`).
_DATA_FULL_BUSCA = re.compile(r"(\d{1,2})[/\-.]([0-9]{1,2})(?:[/\-.]([0-9]{2,4}))?\b")
_DATA_EXTENSO_BUSCA = re.compile(
    r"(\d{1,2})\s+de\s+([^\W\d_]+)(?:\s+de\s+(\d{4}))?\b", re.IGNORECASE
)
# ⚙️ [FIM: DOMÍNIO - PDF - E DATA NO INICIO]


# ⚙️ [INÍCIO: DOMÍNIO - PDF - E DATA NA LINHA]
def e_data_na_linha(valor: str, ano_padrao: int | None = None) -> str | None:
    """PRIMEIRA data em qualquer posicao da linha -> `YYYY-MM-DD`; `None` se nao houver.

    Usado so em linhas de dia/legenda (nunca em linha de movimentacao): a legenda do Inter vem
    grudada na data da primeira linha do dia, entao a data nao esta no INICIO.
    """
    texto = str(valor or "").strip()
    if not texto:
        return None
    achado = _DATA_EXTENSO_BUSCA.search(texto)
    if achado:
        mes = _MESES.get(_normalizar(achado.group(2)))
        if mes:
            ano = int(achado.group(3)) if achado.group(3) else (ano_padrao or date.today().year)
            return f"{ano:04d}-{mes:02d}-{int(achado.group(1)):02d}"
    achado = _DATA_FULL_BUSCA.search(texto)
    if achado:
        return _data_iso(
            achado.group(1), achado.group(2), achado.group(3), ano_padrao or date.today().year
        )
    return None
# ⚙️ [FIM: DOMÍNIO - PDF - E DATA NA LINHA]


# ⚙️ [INÍCIO: DOMÍNIO - PDF - E DATA]
def e_data(valor: str, ano_padrao: int | None = None) -> str | None:
    """Texto de UMA celula/linha -> `YYYY-MM-DD` quando for data; `None` quando nao for.

    Reconhece os formatos de §21. A data PRECISA ocupar o elemento inteiro: e o que evita
    confundir data da movimentacao com periodo do extrato, data de geracao ou data institucional.
    """
    texto = str(valor or "").strip()
    if not texto:
        return None
    achado = _DATA_FULL.match(texto)
    if achado:
        return _data_iso(achado.group(1), achado.group(2), achado.group(3), ano_padrao or date.today().year)
    achado = _DATA_EXTENSO.match(texto)
    if achado:
        mes = _MESES.get(_normalizar(achado.group(2)))
        if mes:
            ano = int(achado.group(3)) if achado.group(3) else (ano_padrao or date.today().year)
            return f"{ano:04d}-{mes:02d}-{int(achado.group(1)):02d}"
    return None
# ⚙️ [FIM: DOMÍNIO - PDF - E DATA]


# ⚙️ [INÍCIO: DOMÍNIO - PDF - MARCADOR DO VALOR]
_MARCADOR_NO_VALOR = re.compile(r"([DC])\s*\)?\s*-?\s*$", re.IGNORECASE)


def _marcador_do_valor(texto: str) -> str | None:
    """Marcador `D`/`C` que fecha o token do valor (quando existe)."""
    achado = _MARCADOR_NO_VALOR.search(str(texto or ""))
    return achado.group(1).upper() if achado else None
# ⚙️ [FIM: DOMÍNIO - PDF - MARCADOR DO VALOR]


# ⚙️ [INÍCIO: DOMÍNIO - PDF - E ENTRADA]
def _e_entrada(descricao: str, marcador: str | None, negativo: bool) -> bool:
    """Receita? Marcador `C`/`D` manda; sem ele, decide pela descricao (e `-` = despesa)."""
    if marcador:
        return marcador.upper() == "C"
    if negativo:
        return False
    texto = _normalizar(descricao)
    return any(palavra in texto for palavra in PALAVRAS_DE_ENTRADA)
# ⚙️ [FIM: DOMÍNIO - PDF - E ENTRADA]


# ⚙️ [INÍCIO: DOMÍNIO - PDF - PARSE LINHAS]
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

        centavos = para_centavos(valor.group(0))
        if centavos is None or centavos == 0:
            ignoradas += 1
            continue

        entrada = _e_entrada(descricao, _marcador_do_valor(valor.group(0)), centavos < 0)
        item: dict[str, Any] = {
            "date": _data_iso(data.group(1), data.group(2), data.group(3), ano),
            "description": descricao,
            "amount": centavos_para_reais(abs(centavos)),
            "type": "income" if entrada else "expense",
        }
        if parcelas:
            _marcar_parcela(item, descricao, card_id)
        lancamentos.append(item)

    return lancamentos, ignoradas
# ⚙️ [FIM: DOMÍNIO - PDF - PARSE LINHAS]


# ⚙️ [INÍCIO: DOMÍNIO - PDF - MARCAR PARCELA]
def _marcar_parcela(item: dict[str, Any], descricao: str, card_id: str | None) -> None:
    """Reconhece `PARCELA n/m` e marca o parcelamento no item (opcional, §1.3).

    O `installmentGroup` e deterministico (mesmo cartao + mesma descricao sem o marcador + mesmo
    total), para que as parcelas vistas em faturas diferentes caiam no MESMO grupo. Uma fatura so
    traz UMA parcela, entao nao ha como saber aqui a "primeira data" — por isso o grupo nao a usa.
    """
    achado = numero_e_total_de_parcela(descricao)
    if achado is None:
        return
    numero, total = achado
    item["description"] = sem_marcador_de_parcela(descricao) or descricao
    item["installmentNumber"] = numero
    item["installmentTotal"] = total
    item["installmentGroup"] = chave_do_grupo(card_id, descricao, total)
# ⚙️ [FIM: DOMÍNIO - PDF - MARCAR PARCELA]


# ⚙️ [INÍCIO: DOMÍNIO - PDF - PARSE LINHAS]
def parse_linhas(
    texto: str, ano_padrao: int | None = None
) -> tuple[list[dict[str, Any]], int]:
    """Linhas do EXTRATO bancario -> `(lancamentos, ignoradas)`."""
    return _parse_linhas(texto, ano_padrao=ano_padrao, proibidas=NAO_E_LANCAMENTO)
# ⚙️ [FIM: DOMÍNIO - PDF - PARSE LINHAS]


# ⚙️ [INÍCIO: DOMÍNIO - PDF - PARSE LINHAS FATURA]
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
# ⚙️ [FIM: DOMÍNIO - PDF - PARSE LINHAS FATURA]
# ⚙️ [FIM: DOMÍNIO - PDF]

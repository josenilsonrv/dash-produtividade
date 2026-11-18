# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA]
"""Analise estrutural do extrato em PDF e extracao orientada pela configuracao do usuario.

Evolucao do MESMO extrator de `pdf.py` (nao existe um segundo extrator): aqui vive a camada
que ENXERGA a estrutura do documento para (a) a extracao automatica deixar de confundir saldo
com valor da movimentacao e (b) o usuario poder informar, opcionalmente, onde estao a DATA, a
DESCRICAO e o VALOR.

Camadas (plano `unificacao-importacao` §4/§12):

- **coleta** — este modulo, com o modelo (receita de leitura) do usuario quando existir;
- **molde** — `ingest.normalizar`, intocado: recebe `{date, description, amount, type}`.

Regras que valem nos DOIS modos (§2/§12/§13):
- a configuracao do usuario tem PRIORIDADE sobre inferencia espacial;
- o motor semantico continua validando o resultado da configuracao;
- `amount` e a VARIACAO da movimentacao; saldo e ESTADO e nunca vira `amount` (§14).

PURO de proposito (sem PDF, sem banco, sem rede): recebe TEXTO.
"""
from __future__ import annotations

import re
from typing import Any

from .pdf import (
    NAO_E_LANCAMENTO,
    centavos_para_reais,
    e_data,
    e_data_na_linha,
    e_data_no_inicio,
    normalizar_texto,
    para_centavos,
)
from .pdf_config import (
    MODE_COLUMNS,
    MODE_LINES,
    ORG_GROUPED_DATE,
    ORG_LIST,
    ORG_MULTILINE,
    ORG_TABLE,
    ORG_UNKNOWN,
    ROLE_AMOUNT,
    ROLE_DATE,
    ROLE_DESCRIPTION,
    ROLE_IGNORE,
    ConfiguracaoInvalida,
    assinatura_do_documento,
    resolver_config,
)

# Rotulos conhecidos de cabecalho (§6/§9). Nao e obrigatorio que o texto seja exatamente este:
# o usuario define a FUNCAO do elemento. Serve para SUGERIR e para classificar valores.
ROTULOS_DATA = ("data", "date", "dia", "dt")
ROTULOS_DESCRICAO = ("descri", "histor", "memo", "lanc", "detalh", "estabelec", "titulo")
ROTULOS_VALOR = (
    "valor",
    "amount",
    "value",
    "movim",
    "valor lanc",
    "vlr",
    # Colunas SEPARADAS de movimentacao (extrato/fatura com debito e credito lado a lado). Sem
    # estes rotulos, a 2a coluna de dinheiro caia em `UNKNOWN` e era rebaixada a `BALANCE` — as
    # linhas do "outro lado" (o credito, tipicamente) eram perdidas (§recall).
    "debito",
    "credito",
    "entrada",
    "saida",
    "lancamento",
)
# Colunas cujo ROTULO define o SINAL do valor: em muitos extratos o valor vem SEM sinal e e a
# COLUNA que diz se a movimentacao e entrada ou saida.
ROTULOS_DEBITO = ("debito", "saida")
ROTULOS_CREDITO = ("credito", "entrada")
# Rotulos que uma LEGENDA de tabela PRECISA ter (data/descricao/valor). Bloco de RESUMO de saldo
# no topo ("Saldo total | Saldo disponivel: | Saldo bloqueado:", do Banco Inter) tem varias celulas
# que o vocabulario conhece e passava por legenda — ancorando colunas FANTASMA no lugar da tabela.
ROTULOS_DE_LEGENDA = ROTULOS_DATA + ROTULOS_DESCRICAO + ROTULOS_VALOR
ROTULOS_SALDO = ("saldo", "balance", "disponivel")
ROTULOS_RESUMO = (
    "total",
    "resumo",
    "periodo",
    "period",
    "agencia",
    "conta",
    "cpf",
    "cnpj",
    "ouvidoria",
    "sac",
    "telefone",
    "endereco",
    "limite",
    "encargo",
    "juros",
    "iof",
    "vencimento",
    "fechamento",
    "pagina",
    "gerado",
    "emitido",
    "extrato",
)
ROTULOS_DOCUMENTO = ("id", "documento", "doc", "autentic", "protocolo", "referencia", "n doc")

# Classificacao de valor monetario (§15). SO `TRANSACTION_AMOUNT` pode virar `amount`.
AMOUNT = "TRANSACTION_AMOUNT"
BALANCE = "BALANCE"
TOTAL_ENTRADAS = "TOTAL_ENTRIES"
TOTAL_SAIDAS = "TOTAL_OUTFLOWS"
SUMMARY = "SUMMARY_VALUE"
UNKNOWN_VALUE = "UNKNOWN"

# Teto da amostra enviada para a tela do configurador (§6). Nao vai o PDF inteiro.
LIMITE_AMOSTRA = 12

# Valores de exemplo por COLUNA na tela do configurador (§T7): com varias colunas de dinheiro sem
# rotulo claro, e a lista de valores que permite ao usuario decidir qual e a movimentacao.
LIMITE_AMOSTRA_COLUNA = 5

# Teto do detalhamento do que ficou de fora (§T5). Acima disso a TELA nao teria como mostrar os
# motivos agregados — o corte antigo (20) escondia a maior parte dos descartes.
LIMITE_IGNORADOS = 200

_SEPARADOR = re.compile(r"[ \t]{2,}|\t+")
_PEDACO = re.compile(r"[^ \t]+(?:[ \t][^ \t]+)*")

# Tolerancias do modo TEXTO (as posicoes sao caracteres). No modo POSICIONADO (x/y do PDF) as
# tolerancias sao relativas ao tamanho da fonte — ver `agrupar_fragmentos`.
TOLERANCIA_CARACTERE = 3.0
DISTANCIA_CARACTERE = 8.0


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - CELULAS]
def celulas(linha: str) -> list[dict[str, Any]]:
    """Celulas de UMA linha de LAYOUT: `[{pos, text, fim}]` (`pos`/`fim` em caracteres).

    Espaco simples NAO separa: `R$ 10,00` e uma celula so. Ressalva conhecida: quando o modo
    layout estima um unico espaco entre DUAS colunas, elas saem juntas — por isso a tabela usa
    `agrupar_fragmentos` (x/y reais) e este texto fica como reserva.
    """
    if not linha:
        return []
    return [
        {"pos": float(achado.start()), "text": achado.group(0).strip(), "fim": float(achado.end())}
        for achado in _PEDACO.finditer(linha)
        if achado.group(0).strip()
    ]
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - CELULAS]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - LARGURA ESTIMADA]
def _largura_estimada(texto: str, tamanho: float) -> float:
    """Largura aproximada de um trecho em unidades PDF (~0,3 em por caractere).

    A estimativa e DELIBERADAMENTE conservadora: superestimar a largura come o vao real entre
    duas colunas e faz juntar celulas (o defeito que a leitura por coordenadas veio resolver).
    Subestimar, no pior caso, cria uma coluna a mais — e o agrupamento de inicios vizinhos
    resolve isso na hora de detectar as colunas.
    """
    return len(texto) * max(tamanho, 1.0) * 0.3
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - LARGURA ESTIMADA]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - CELULAS DA LINHA]
def _celulas_da_linha(fragmentos: list[dict[str, Any]], base: float) -> list[dict[str, Any]]:
    """Fragmentos de UMA linha (por x) -> celulas: vao grande separa coluna, espaco fino junta."""
    limite = max(2.0, base * 0.7)
    celulas: list[dict[str, Any]] = []
    for fragmento in sorted(fragmentos, key=lambda item: float(item.get("x") or 0)):
        texto = str(fragmento.get("text") or "").strip()
        if not texto:
            continue
        x = float(fragmento.get("x") or 0)
        tamanho = float(fragmento.get("size") or base)
        fim = x + _largura_estimada(texto, tamanho)
        if not celulas:
            celulas.append({"pos": x, "text": texto, "fim": fim})
            continue
        anterior = celulas[-1]
        vao = x - float(anterior["fim"])
        if vao > limite:
            celulas.append({"pos": x, "text": texto, "fim": fim})
        else:
            separador = " " if vao > max(0.6, tamanho * 0.15) else ""
            anterior["text"] = f"{anterior['text']}{separador}{texto}"
            anterior["fim"] = fim
    return [{"pos": celula["pos"], "text": celula["text"], "fim": celula["fim"]} for celula in celulas]
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - CELULAS DA LINHA]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - MESMA LINHA]
def _mesma_linha(
    linha: dict[str, Any], y: float, tamanho: float, tolerancia: float
) -> bool:
    """O fragmento pertence a linha atual?

    Duas evidencias: a BASELINE na mesma altura (tolerancia estreita) ou as FAIXAS verticais dos
    textos se sobrepondo — e o que mantem data e valor na MESMA linha quando a fonte de um deles e
    menor (baselines diferentes por alguns pontos), sem juntar duas movimentacoes vizinhas.
    """
    if abs(float(linha["y"]) - y) <= tolerancia:
        return True
    topo = float(linha["y"]) + float(linha.get("size") or 0) * 0.8
    return y <= topo and y + tamanho * 0.8 >= float(linha["y"])
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - MESMA LINHA]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - AGRUPAR FRAGMENTOS]
def agrupar_fragmentos(
    fragmentos: list[dict[str, Any]], tolerancia_y: float | None = None
) -> list[dict[str, Any]]:
    """Fragmentos com x/y -> LINHAS posicionadas: `[{page, y, size, cells:[{pos, text}]}]`.

    Agrupa por pagina e por `y` (tolerancia proporcional ao tamanho da fonte), ordena cada linha
    por `x` e junta fragmentos vizinhos em celulas. E PURA de proposito: o teste injeta
    fragmentos (inclusive de duas colunas com pouco espaco entre elas) sem precisar de PDF.
    """
    por_pagina: dict[Any, list[dict[str, Any]]] = {}
    for fragmento in fragmentos or []:
        if str(fragmento.get("text") or "").strip():
            por_pagina.setdefault(fragmento.get("page", 0), []).append(fragmento)

    linhas: list[dict[str, Any]] = []
    for pagina, lista in por_pagina.items():
        tamanhos = [float(item.get("size") or 0) for item in lista if item.get("size")]
        base = sorted(tamanhos)[len(tamanhos) // 2] if tamanhos else 10.0
        # Tolerancia ESTREITA de proposito: fragmentos da MESMA linha visual compartilham a
        # baseline; folgar aqui juntaria duas movimentacoes numa linha so (o que o usuario ve
        # como "linhas grudadas").
        tolerancia = tolerancia_y if tolerancia_y is not None else max(1.5, base * 0.4)
        atual: dict[str, Any] | None = None
        for fragmento in sorted(
            lista, key=lambda item: (-float(item.get("y") or 0), float(item.get("x") or 0))
        ):
            y = float(fragmento.get("y") or 0)
            tamanho = float(fragmento.get("size") or base)
            if atual is None or not _mesma_linha(atual, y, tamanho, tolerancia):
                atual = {"page": pagina, "y": y, "size": tamanho or base, "fragmentos": []}
                linhas.append(atual)
            atual["fragmentos"].append(fragmento)

    resultado: list[dict[str, Any]] = []
    for linha in linhas:
        celulas_da_linha = _celulas_da_linha(linha["fragmentos"], linha["size"])
        if celulas_da_linha:
            resultado.append(
                {
                    "page": linha["page"],
                    "y": linha["y"],
                    "size": linha["size"],
                    "cells": celulas_da_linha,
                }
            )
    return resultado
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - AGRUPAR FRAGMENTOS]



# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - INTERVALO DA CELULA]
def _intervalo_da_celula(celula: dict[str, Any], base: float) -> tuple[float, float]:
    """Intervalo `[inicio, fim]` de uma celula (usa `fim` quando existe; senao estima)."""
    inicio = float(celula["pos"])
    fim = celula.get("fim")
    if fim is None:
        return inicio, inicio + _largura_estimada(str(celula.get("text") or ""), base)
    return inicio, max(float(fim), inicio)
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - INTERVALO DA CELULA]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - BANDAS POR PROJECAO]
def bandas_por_projecao(
    linhas_celulas: list[list[dict[str, Any]]], base: float, vazio_minimo: float
) -> list[dict[str, float]]:
    """COLUNAS por PROJECAO no eixo X — a tecnica classica do modo *stream*.

    Projeta os intervalos das celulas e corta onde NAO passa nada: o "corredor" vazio entre duas
    colunas e o separador. Vantagem sobre agrupar inicios: um numero alinhado a direita (que
    comeca depois do cabecalho) e um texto longo continuam caindo na MESMA banda, porque o que
    conta e a sobreposicao, nao o ponto de partida.

    Devolve `[{start, end}]` em ordem, ja sem corredores e sem faixas vazias.
    """
    intervalos = [
        _intervalo_da_celula(celula, base)
        for linha in linhas_celulas
        for celula in linha
        if str(celula.get("text") or "").strip()
    ]
    if not intervalos:
        return []
    esquerda = min(inicio for inicio, _ in intervalos)
    direita = max(fim for _, fim in intervalos)
    largura = int(direita - esquerda) + 2
    if largura <= 0 or largura > 200_000:  # sanidade (PDF com coordenada absurda)
        return []
    ocupado = [False] * largura
    for inicio, fim in intervalos:
        for posicao in range(max(0, int(inicio - esquerda)), min(largura, int(fim - esquerda) + 1)):
            ocupado[posicao] = True

    bandas: list[dict[str, float]] = []
    faixa: list[int] | None = None
    vazios = 0
    for posicao, cheio in enumerate(ocupado):
        if cheio:
            if faixa is None:
                faixa = [posicao, posicao]
            else:
                faixa[1] = posicao
            vazios = 0
            continue
        if faixa is not None:
            vazios += 1
            if vazios >= vazio_minimo:
                bandas.append({"start": esquerda + faixa[0], "end": esquerda + faixa[1] + 1})
                faixa = None
    if faixa is not None:
        bandas.append({"start": esquerda + faixa[0], "end": esquerda + faixa[1] + 1})
    return [banda for banda in bandas if banda["end"] > banda["start"]]
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - BANDAS POR PROJECAO]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - BANDA DA CELULA]
def _banda_da_celula(
    celula: dict[str, Any], bandas: list[dict[str, float]], base: float, tolerancia: float
) -> int | None:
    """Indice da coluna da celula: MAIOR SOBREPOSICAO; sem sobreposicao, a banda mais proxima."""
    if not bandas:
        return None
    inicio, fim = _intervalo_da_celula(celula, base)
    melhor = None
    melhor_sobreposicao = 0.0
    for indice, banda in enumerate(bandas):
        sobreposicao = min(fim, banda["end"]) - max(inicio, banda["start"])
        if sobreposicao > melhor_sobreposicao:
            melhor, melhor_sobreposicao = indice, sobreposicao
    if melhor is not None:
        return melhor
    indice = min(
        range(len(bandas)),
        key=lambda posicao: min(
            abs(inicio - bandas[posicao]["start"]), abs(inicio - bandas[posicao]["end"])
        ),
    )
    distancia = min(abs(inicio - bandas[indice]["start"]), abs(inicio - bandas[indice]["end"]))
    return indice if distancia <= tolerancia else None
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - BANDA DA CELULA]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - BANDA LIVRE MAIS PROXIMA]
def _banda_livre_mais_proxima(
    celula: dict[str, Any],
    bandas: list[dict[str, float]],
    base: float,
    ocupadas: set[int],
) -> int | None:
    """Banda LIVRE mais adequada para uma celula que disputou uma banda ja ocupada.

    Duas celulas da MESMA linha podem apontar para a MESMA banda quando o alinhamento real esta
    um pouco deslocado (um valor longo comeca um pouco a esquerda da coluna). Antes a segunda era
    simplesmente descartada — e com ela a movimentacao: no extrato do Mercado Pago a ultima linha
    (`R$ -3.000,00`) caia na banda do ID, ja ocupada, e sumia. Agora ela ocupa a banda livre com
    maior sobreposicao; sem sobreposicao, a mais proxima dentro da folga.
    """
    inicio, fim = _intervalo_da_celula(celula, base)
    livres = [indice for indice in range(len(bandas)) if indice not in ocupadas]
    if not livres:
        return None
    melhor: int | None = None
    melhor_sobreposicao = 0.0
    for indice in livres:
        banda = bandas[indice]
        sobreposicao = min(fim, banda["end"]) - max(inicio, banda["start"])
        if sobreposicao > melhor_sobreposicao:
            melhor, melhor_sobreposicao = indice, sobreposicao
    if melhor is not None:
        return melhor
    mais_proxima = min(
        livres,
        key=lambda indice: min(
            abs(inicio - bandas[indice]["start"]), abs(inicio - bandas[indice]["end"])
        ),
    )
    distancia = min(
        abs(inicio - bandas[mais_proxima]["start"]), abs(inicio - bandas[mais_proxima]["end"])
    )
    return mais_proxima if distancia <= max(base * 1.5, 1.0) else None
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - BANDA LIVRE MAIS PROXIMA]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - MAPEAR LINHA]
def mapear_linha(
    linha: list[dict[str, Any]],
    bandas: list[dict[str, float]],
    base: float = 1.0,
    tolerancia: float = DISTANCIA_CARACTERE,
) -> dict[int, str]:
    """Celulas da linha -> `{indice_da_coluna: texto}` (por cobertura, com fallback posicional).

    Uma celula NUNCA e descartada por a banda estar tomada: ela vai para a banda livre mais
    adequada. Descartar em silencio apagava movimentacao (ver `_banda_livre_mais_proxima`).
    """
    mapa: dict[int, str] = {}
    for celula in linha:
        indice = _banda_da_celula(celula, bandas, base, tolerancia)
        if indice is not None and indice in mapa:
            indice = _banda_livre_mais_proxima(celula, bandas, base, set(mapa))
        if indice is not None and indice not in mapa:
            mapa[indice] = celula["text"]
    if not mapa and len(linha) == len(bandas):
        return {posicao: celula["text"] for posicao, celula in enumerate(linha)}
    return mapa
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - MAPEAR LINHA]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - BANDAS POR REGUAS]
def bandas_por_reguas(reguas: list[dict[str, Any]] | None) -> list[dict[str, float]]:
    """COLUNAS pelas REGUAS VERTICAIS do PDF — o modo *lattice* (Camelot) dos extratos com grade.

    Regua curta (que nao atravessa a tabela) NAO vira coluna: fica so a que cobre ao menos metade
    da altura das reguas (evita criar coluna a partir de um traco decorativo).
    """
    verticais = [regua for regua in (reguas or []) if str(regua.get("tipo")) == "vertical"]
    if len(verticais) < 3:
        return []
    alturas = [abs(float(r.get("y1", 0)) - float(r.get("y0", 0))) for r in verticais]
    minimo = max(alturas) * 0.5
    xis = sorted(
        float(regua["x"])
        for regua, altura in zip(verticais, alturas)
        if altura >= minimo
    )
    unicos: list[float] = []
    for x in xis:
        if not unicos or x - unicos[-1] > 2.0:
            unicos.append(x)
    if len(unicos) < 3:
        return []
    return [{"start": unicos[i], "end": unicos[i + 1]} for i in range(len(unicos) - 1)]
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - BANDAS POR REGUAS]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - REGIAO HORIZONTAL]
def regiao_horizontal(reguas: list[dict[str, Any]] | None, margem: float = 0.0) -> tuple[float, float] | None:
    """Faixa vertical da TABELA segundo as reguas HORIZONTAIS: `(y_minimo, y_maximo)`.

    O que fica acima da primeira regua e abaixo da ultima (cabecalho do banco, rodape, resumo em
    bloco separado) nao pertence a tabela.
    """
    horizontais = [regua for regua in (reguas or []) if str(regua.get("tipo")) == "horizontal"]
    if len(horizontais) < 2:
        return None
    alturas = [float(regua["y"]) for regua in horizontais]
    return min(alturas) - margem, max(alturas) + margem
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - REGIAO HORIZONTAL]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - BANDAS DA LEGENDA]
def _bandas_da_legenda(
    cabecalho: list[dict[str, Any]],
    referencia: list[list[dict[str, Any]]],
    base: float,
    vazio_minimo: float,
) -> list[dict[str, float]]:
    """COLUNAS ancoradas na LEGENDA — o ajuste que a projecao sozinha nao faz.

    Cada celula da legenda abre uma coluna, que vai ATE a proxima: e o que mantem o rotulo
    (`Valor`, alinhado a esquerda) e o valor (`10,60`, alinhado a DIREITA, bem mais a direita) na
    MESMA coluna. O inicio de cada faixa desce ate o texto mais a esquerda que ainda pertence a
    ela (o que respeita a coluna anterior pelo `vazio_minimo`), e a ultima faixa termina na borda
    direita do texto.
    """
    ancoras = sorted(float(celula["pos"]) for celula in cabecalho)
    if len(ancoras) < 2:
        return []
    bandas: list[dict[str, float]] = []
    for indice, ancora in enumerate(ancoras):
        esquerda = ancoras[indice - 1] + vazio_minimo if indice > 0 else ancora
        inicio = ancora
        for linha in referencia:
            for celula in linha:
                posicao = float(celula["pos"])
                if esquerda <= posicao <= ancora and posicao < inicio:
                    inicio = posicao
        bandas.append(
            {
                "start": inicio,
                "end": ancoras[indice + 1] if indice + 1 < len(ancoras) else inicio + 1.0,
            }
        )
    ultima = bandas[-1]
    ultima["end"] = max(
        (
            _intervalo_da_celula(celula, base)[1]
            for linha in referencia
            for celula in linha
            if float(celula["pos"]) >= ultima["start"]
        ),
        default=ultima["start"] + 1.0,
    )
    return bandas
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - BANDAS DA LEGENDA]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - TOLERANCIA DE CASAMENTO]
def _tolerancia_de_casamento(bandas: list[dict[str, float]], base: float) -> float:
    """Folga para casar uma celula que nao sobrepoe nenhuma banda (metade da menor coluna)."""
    larguras = [banda["end"] - banda["start"] for banda in bandas]
    return max(base, min(larguras) * 0.5) if larguras else max(base, 1.0)
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - TOLERANCIA DE CASAMENTO]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - BANDAS DAS COLUNAS]
def _bandas_das_colunas(colunas: list[dict[str, Any]]) -> list[dict[str, float]]:
    """Reconstroi as bandas a partir das colunas da analise (`startX`/`endX`)."""
    bandas: list[dict[str, float]] = []
    for posicao, coluna in enumerate(colunas):
        inicio = float(coluna.get("startX", 0))
        fim = coluna.get("endX")
        if fim is None:
            seguinte = colunas[posicao + 1].get("startX") if posicao + 1 < len(colunas) else None
            fim = float(seguinte) if seguinte is not None else inicio + 1.0
        bandas.append({"start": inicio, "end": max(float(fim), inicio + 1.0)})
    return bandas
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - BANDAS DAS COLUNAS]




# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - TIPO DO TEXTO]
def tipo_do_texto(valor: str, ano_padrao: int | None = None) -> str:
    """`date` | `money` | `empty` | `text` — o TIPO de um elemento (§9/§10)."""
    texto = str(valor or "").strip()
    if not texto:
        return "empty"
    if e_data(texto, ano_padrao) is not None:
        return "date"
    if para_centavos(texto) is not None:
        return "money"
    return "text"
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - TIPO DO TEXTO]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - TIPO DA COLUNA]
def _tipo_da_coluna(valores: list[str], ano_padrao: int | None = None) -> str:
    """Tipo dominante de uma coluna (>= 60% das celulas preenchidas)."""
    preenchidos = [valor for valor in valores if str(valor or "").strip()]
    if not preenchidos:
        return "empty"
    total = len(preenchidos)
    datas = sum(1 for valor in preenchidos if e_data(valor, ano_padrao) is not None)
    dinheiro = sum(1 for valor in preenchidos if para_centavos(valor) is not None)
    if datas / total >= 0.6:
        return "date"
    if dinheiro / total >= 0.6:
        return "money"
    return "text"
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - TIPO DA COLUNA]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - ROTULADO]
def _rotulado(header: str, rotulos: tuple[str, ...]) -> bool:
    """O cabecalho casa algum rotulo conhecido? (comparacao sem acento, por conteudo)."""
    texto = normalizar_texto(header)
    return bool(texto) and any(rotulo in texto for rotulo in rotulos)
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - ROTULADO]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - VALIDAR CONTINUIDADE]
def validar_continuidade(valores_amount: list[int | None], valores_saldo: list[int | None]) -> bool:
    """`saldo_anterior + amount = saldo_atual` (§16).

    Aceita as duas convencoes do mundo real: coluna de valor COM sinal e coluna de valor
    SEMPRE positiva (o sinal e descoberto pela equacao). Serve para IDENTIFICAR a coluna de
    movimentacao — o saldo nunca substitui o `amount`.
    """
    pares = [
        (amount, saldo)
        for amount, saldo in zip(valores_amount, valores_saldo)
        if amount is not None and saldo is not None
    ]
    if len(pares) < 3:
        return False
    acertos = 0
    for posicao in range(1, len(pares)):
        anterior = pares[posicao - 1][1]
        atual = pares[posicao][1]
        movimento = pares[posicao][0]
        if anterior + movimento == atual or anterior - movimento == atual:
            acertos += 1
    return acertos / (len(pares) - 1) >= 0.6
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - VALIDAR CONTINUIDADE]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - PARECE ROTULO]
def _parece_rotulo(texto: str) -> bool:
    """Celula de LEGENDA: texto curto e SEM numero (rotulo pode nao estar no vocabulario).

    Legenda de banco sempre tem rotulo sem digito (`Data`, `Valor (R$)`, `Dependencia Origem`);
    movimento e resumo trazem numero ou data.
    """
    limpo = str(texto or "").strip()
    return bool(limpo) and len(limpo) <= 40 and not any(caractere.isdigit() for caractere in limpo)
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - PARECE ROTULO]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - E LEGENDA PARCIAL]
def _e_legenda_parcial(linha: list[dict[str, Any]]) -> bool:
    """Legenda com ao menos DOIS rotulos conhecidos e nenhuma celula que pareca data/dinheiro.

    Rede para cabecalhos fora do vocabulario (`Dependencia Origem`, `Canal`, `Lancamento`):
    continua ancorando o corpo no TOPO do documento em vez de cair na pontuacao e eleger a
    legenda de uma pagina do meio (§recall). Movimento e resumo ficam de fora sozinhos — eles
    SEMPRE tem data ou valor.
    """
    textos = [str(celula.get("text") or "").strip() for celula in linha]
    if len([texto for texto in textos if texto]) < 2:
        return False
    if any(tipo_do_texto(texto) in ("date", "money") for texto in textos if texto):
        return False
    if not all(_parece_rotulo(texto) for texto in textos if texto):
        return False
    # Precisa apontar data/descricao/valor: um bloco de resumo de saldo tambem e feito de rotulos.
    if not any(_rotulado(texto, ROTULOS_DE_LEGENDA) for texto in textos if texto):
        return False
    conhecidos = sum(
        1
        for texto in textos
        if _rotulado(
            texto,
            ROTULOS_DATA
            + ROTULOS_DESCRICAO
            + ROTULOS_VALOR
            + ROTULOS_SALDO
            + ROTULOS_DOCUMENTO,
        )
    )
    return conhecidos >= 2
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - E LEGENDA PARCIAL]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - INDICE DO CABECALHO]
def _indice_do_cabecalho(
    linhas: list[str],
    linhas_celulas: list[list[dict[str, Any]]],
    tolerancia: float = TOLERANCIA_CARACTERE,
) -> int:
    """Linha de LEGENDA: a que MELHOR explica as colunas das linhas seguintes (§6).

    Pontua cada candidata:

    - **rotulos conhecidos** (`data`, `descricao`, `valor`, `saldo`, `id`...) — cada celula que
      casa vale 1 ponto;
    - **alinhamento**: quantas das proximas linhas comecam numa `x` proxima das celulas dela —
      e o que distingue a legenda de um titulo solto (ex.: `Periodo: 01/09 a 30/09/2026`);
    - **nunca** pode ter data nem valor em nenhuma celula (legenda e texto).

    Devolve `-1` quando nenhuma candidata se sustenta (tabela sem cabecalho).
    """
    # A PRIMEIRA linha que e SO rotulos conhecidos e a legenda. Extratos REPETEM a legenda no
    # topo de CADA pagina (13 paginas no extrato do Mercado Pago), e escolher pela pontuacao
    # elegia a legenda de uma pagina do MEIO — tudo o que vinha ANTES era descartado como se
    # estivesse "acima da legenda": paginas inteiras perdidas, sem contar em `ignoradas`. A
    # legenda e o LIMITE do corpo; as repeticoes seguintes sao tratadas por `_e_legenda`.
    for posicao, linha in enumerate(linhas_celulas):
        if len(linha) >= 2 and _e_legenda(linha):
            return posicao

    # LEGENDA COM COLUNA DESCONHECIDA (outros bancos): o vocabulario nao cobre todo cabecalho do
    # mercado — `Dependencia Origem` (Banco do Brasil), `Lancamento`, `Canal`... Exigir "todos os
    # rotulos conhecidos" empurrava esses extratos de volta para a pontuacao, com o MESMO risco de
    # ancorar numa pagina do meio. Aqui vale a evidencia mais fraca: ao menos DOIS rotulos
    # conhecidos e nenhuma celula com cara de data/valor (movimento nunca casa).
    for posicao, linha in enumerate(linhas_celulas):
        if _e_legenda_parcial(linha):
            return posicao

    melhor = -1
    melhor_pontos = 0
    for posicao, linha in enumerate(linhas_celulas):
        if len(linha) < 2:
            continue
        tipos = {tipo_do_texto(celula["text"]) for celula in linha}
        if "date" in tipos or "money" in tipos:
            continue
        # Resumo de saldo tambem e uma linha de rotulos: nao pode virar legenda (idem acima).
        if not any(_rotulado(celula["text"], ROTULOS_DE_LEGENDA) for celula in linha):
            continue
        pontos = sum(
            1
            for celula in linha
            if _rotulado(
                celula["text"],
                ROTULOS_DATA
                + ROTULOS_DESCRICAO
                + ROTULOS_VALOR
                + ROTULOS_SALDO
                + ROTULOS_DOCUMENTO,
            )
        )
        inicios = [float(celula["pos"]) for celula in linha]
        alinhadas = 0
        for seguinte in linhas_celulas[posicao + 1 : posicao + 21]:
            if len(seguinte) < 2:
                continue
            if any(
                abs(float(celula["pos"]) - inicio) <= tolerancia
                for celula in seguinte
                for inicio in inicios
            ):
                alinhadas += 1
        if alinhadas == 0:
            continue
        pontos += alinhadas
        if pontos > melhor_pontos:
            melhor, melhor_pontos = posicao, pontos
    return melhor
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - INDICE DO CABECALHO]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - ENCAIXA]
def _encaixa(
    linha: list[dict[str, Any]], bandas: list[dict[str, float]], base: float, casamento: float
) -> bool:
    """A linha pertence a tabela? Todas as celulas na mesma grade (ou ao menos duas).

    Uma linha com MAIS celulas que colunas (duas movimentacoes na mesma baseline, comum em
    relatorios) continua valendo: le-se o que casa — melhor ler do que descartar.
    """
    if not linha or not bandas:
        return False
    if len(linha) > len(bandas) * 2:
        return False
    mapeados = mapear_linha(linha, bandas, base, casamento)
    return len(mapeados) == len(linha) or len(mapeados) >= 2
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - ENCAIXA]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - LINHAS QUE ENCAIXAM]
def linhas_que_encaixam(
    linhas_celulas: list[list[dict[str, Any]]],
    bandas: list[dict[str, float]],
    casamento: float,
    base: float = 1.0,
    comeca_em: int = 0,
) -> set[int]:
    """TODAS as linhas na mesma grade da tabela — sem cortar na primeira que nao encaixa.

    A EXTRACAO nao usa mais este filtro (ela le tudo o que esta abaixo da legenda, para nao
    perder movimentacao); ele fica como EVIDENCIA: quantas linhas do documento estao na grade da
    tabela (observabilidade de §29 e amostra da analise).
    """
    return {
        posicao
        for posicao in range(max(comeca_em, 0), len(linhas_celulas))
        if linhas_celulas[posicao]
        and _encaixa(linhas_celulas[posicao], bandas, base, casamento)
    }
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - LINHAS QUE ENCAIXAM]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - CORPO DA TABELA]
def corpo_da_tabela(
    linhas_celulas: list[list[dict[str, Any]]],
    bandas: list[dict[str, float]],
    casamento: float,
    base: float = 1.0,
    comeca_em: int = 0,
    toleradas: int = 2,
) -> list[int]:
    """Indices das linhas do CORPO da tabela (§6): abaixo da legenda e na mesma grade.

    Termina na primeira sequencia de `toleradas` linhas que NAO encaixam nas colunas — e o que
    deixa de fora rodape, resumo e qualquer bloco alheio a tabela (antes ou depois dela).
    """
    corpo: list[int] = []
    sem_encaixe = 0
    for posicao in range(max(comeca_em, 0), len(linhas_celulas)):
        linha = linhas_celulas[posicao]
        if not linha:
            continue
        if _encaixa(linha, bandas, base, casamento):
            corpo.append(posicao)
            sem_encaixe = 0
            continue
        sem_encaixe += 1
        if sem_encaixe >= toleradas:
            break
    return corpo
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - CORPO DA TABELA]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - SINAL DO VALOR]
def _sinal_do_valor(header: str) -> int:
    """`-1`/`+1` quando o ROTULO da coluna define o sinal; `0` = o sinal vem do proprio valor.

    Em muitos extratos a coluna de DEBITO traz o valor positivo e a de CREDITO tambem — sem esta
    regra, um debito viraria `income`. O sinal explicito no texto (`-R$ 50,00`) continua valendo
    quando a coluna nao tem rotulo de lado.
    """
    if _rotulado(header, ROTULOS_DEBITO):
        return -1
    if _rotulado(header, ROTULOS_CREDITO):
        return 1
    return 0
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - SINAL DO VALOR]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - CLASSIFICAR VALOR]
def _classificar_valor(header: str, valores: list[str]) -> str:
    """Classificacao inicial de TODO valor monetario (§15)."""
    problema = f"{normalizar_texto(header)} {normalizar_texto(' '.join(valores[:5]))}"
    if _rotulado(header, ROTULOS_SALDO):
        return BALANCE
    # TOTAIS ANTES dos rotulos genericos de valor: "Total de saidas" casa "saida" (rotulo de
    # movimentacao), mas e RESUMO — quem decide e a ordem das evidencias.
    if any(palavra in problema for palavra in ("total de entrada", "entradas", "creditos")):
        return TOTAL_ENTRADAS
    if any(palavra in problema for palavra in ("total de saida", "saidas", "debitos")):
        return TOTAL_SAIDAS
    if _rotulado(header, ROTULOS_VALOR):
        return AMOUNT
    if _rotulado(header, ROTULOS_RESUMO):
        return SUMMARY
    return UNKNOWN_VALUE
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - CLASSIFICAR VALOR]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - DETECTAR ORGANIZACAO]
def detectar_organizacao(linhas: list[str], linhas_celulas: list[list[dict[str, Any]]]) -> str:
    """Organizacao aparente do documento (§8) — inferida, nunca exigida do usuario."""
    com_colunas = [linha for linha in linhas_celulas if len(linha) >= 2]
    if len(com_colunas) >= 2:
        return ORG_TABLE

    tipos = [tipo_do_texto(linha) for linha in linhas if linha.strip()]
    tem_data_isolada = any(tipo == "date" for tipo in tipos)
    tem_valor = "money" in tipos
    tem_texto = "text" in tipos

    if tem_data_isolada and tem_valor:
        # Data agrupadora (§21): uma data seguida de MAIS DE UMA movimentacao (descricao+valor).
        agrupadas = 0
        for posicao, tipo in enumerate(tipos):
            if tipo != "date":
                continue
            movimentos = 0
            anterior = None
            for seguinte in tipos[posicao + 1 :]:
                if seguinte == "date":
                    break
                if seguinte == "money" and anterior == "text":
                    movimentos += 1
                anterior = seguinte
            if movimentos >= 2:
                agrupadas += 1
        return ORG_GROUPED_DATE if agrupadas >= 1 else ORG_MULTILINE

    if tem_data_isolada and tem_texto:
        return ORG_MULTILINE

    # Uma linha = um lancamento (data ... valor), sem colunas separadas: e o formato do parser
    # conservador (`04/09  MERCADO SAO JOSE  123,45 D`).
    if any(e_data(linha, 2020) is not None for linha in linhas):
        return ORG_LIST

    return ORG_UNKNOWN
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - DETECTAR ORGANIZACAO]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - SUGESTAO POR TIPO]
def _sugestao_por_tipo(tipo: str, header: str = "") -> str:
    """Papel sugerido para um elemento, olhando o cabecalho e o TIPO dos valores (§5/§9)."""
    if _rotulado(header, ROTULOS_SALDO) or _rotulado(header, ROTULOS_RESUMO):
        return ROLE_IGNORE
    if _rotulado(header, ROTULOS_DATA):
        return ROLE_DATE
    if _rotulado(header, ROTULOS_DESCRICAO):
        return ROLE_DESCRIPTION
    if _rotulado(header, ROTULOS_VALOR):
        return ROLE_AMOUNT
    if _rotulado(header, ROTULOS_DOCUMENTO):
        return ROLE_IGNORE
    if tipo == "date":
        return ROLE_DATE
    if tipo == "money":
        return ROLE_AMOUNT
    if tipo == "text":
        return ROLE_DESCRIPTION
    return ROLE_IGNORE
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - SUGESTAO POR TIPO]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - DINHEIRO]
def _dinheiro(valores: list[str]) -> list[int | None]:
    return [para_centavos(valor) for valor in valores]
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - DINHEIRO]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - VAGAS]
def _vagas(linhas: list[str]) -> list[str]:
    """Linhas do texto SIMPLES (espacos normalizados) — leitura vertical/por linha."""
    return [" ".join(linha.split()) for linha in linhas if linha.strip()]
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - VAGAS]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - LINHAS LAYOUT]
def _linhas_layout(texto: str) -> list[str]:
    """Linhas do texto em MODO LAYOUT.

    Nao colapsa espacos internos (eles SAO o separador de coluna) e nao remove a indentacao a
    esquerda (ela deslocaria o inicio das colunas de umas linhas em relacao as outras).
    """
    return [linha.rstrip() for linha in (texto or "").splitlines() if linha.strip()]
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - LINHAS LAYOUT]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - BLOCOS]
def _blocos(linhas: list[str], ano_padrao: int | None) -> list[dict[str, Any]]:
    """Agrupa as linhas em blocos por DATA AGRUPADORA (§21).

    Uma linha que E so uma data abre um bloco novo; as linhas seguintes pertencem a ele ate a
    proxima data isolada. Sem essa leitura, varias movimentacoes herdam a mesma data.
    """
    blocos: list[dict[str, Any]] = []
    atual: dict[str, Any] | None = None
    for linha in linhas:
        data = e_data(linha, ano_padrao)
        if data is not None:
            if atual and atual["linhas"]:
                blocos.append(atual)
            atual = {"date": data, "linhas": [linha]}
            continue
        if atual is None:
            atual = {"date": None, "linhas": []}
        atual["linhas"].append(linha)
    if atual and atual["linhas"]:
        blocos.append(atual)
    return blocos
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - BLOCOS]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - TIPO DO ELEMENTO]
def _tipo_do_elemento(texto: str, ano_padrao: int | None = None) -> str:
    """Tipo de um ELEMENTO da leitura vertical (§10).

    Uma linha rotulada (`Saldo: R$ 950,00`) conta como VALOR, para poder ser reconhecida como
    saldo/resumo e ignorada — senao ela entraria na descricao da movimentacao seguinte.
    """
    tipo = tipo_do_texto(texto, ano_padrao)
    if tipo == "text" and valor_em_texto(texto) is not None:
        if _rotulado(texto, ROTULOS_SALDO + ROTULOS_RESUMO):
            return "money"
    return tipo
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - TIPO DO ELEMENTO]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - SUGESTAO DAS LINHAS]
def _sugestao_das_linhas(bloco: dict[str, Any], ano_padrao: int | None) -> list[dict[str, Any]]:
    """Elementos de UM bloco -> sugestao de papel por posicao (§10).

    O primeiro valor monetario DEPOIS de uma descricao e a MOVIMENTACAO; valores seguidos sem
    nova descricao (saldo) sao IGNORADOS. Isso vale para varias movimentacoes sob a mesma data
    agrupadora, porque o padrao se repete a cada registro.
    """
    elementos: list[dict[str, Any]] = []
    achou_valor = False
    for posicao, texto in enumerate(bloco.get("linhas") or []):
        tipo = _tipo_do_elemento(texto, ano_padrao)
        if tipo == "date":
            papel = ROLE_DATE
        elif tipo == "money":
            papel = ROLE_AMOUNT if not achou_valor else ROLE_IGNORE
            achou_valor = True
        elif tipo == "text":
            papel = ROLE_DESCRIPTION
            achou_valor = False
        else:
            papel = ROLE_IGNORE
        elementos.append({"order": posicao, "text": texto, "tipo": tipo, "sugestao": papel})
    return elementos
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - SUGESTAO DAS LINHAS]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - ANALISAR]
def analisar(
    texto: str,
    texto_layout: str | None = None,
    ano_padrao: int | None = None,
    posicionado: list[dict[str, Any]] | None = None,
    reguas: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Analise estrutural do PDF para o configurador (§6/§8) e para a extracao automatica.

    Devolve SEMPRE o mesmo formato: organizacao detectada, colunas (quando ha tabela),
    elementos (quando a leitura e por linhas), amostra para a tela, configuracao SUGERIDA,
    assinatura do documento e avisos/confianca.

    `posicionado` (x/y reais, de `pdf.extrair_fragmentos` + `agrupar_fragmentos`) e o caminho
    CONFIRMAVEL da tabela; `reguas` (linhas/retangulos desenhados no PDF) refinam a grade —
    colunas pelas verticais e faixa da tabela pelas horizontais. Sem coordenadas a leitura cai no
    texto do modo layout (estimativa de largura, que erra em fonte proporcional).
    """
    if posicionado:
        linhas_posicionadas = list(posicionado)
        faixa = regiao_horizontal(reguas)
        if faixa is not None:
            minimo, maximo = faixa
            filtradas = [
                linha
                for linha in linhas_posicionadas
                if minimo <= float(linha.get("y") or 0) <= maximo
            ]
            if len(filtradas) >= 2:
                linhas_posicionadas = filtradas
        linhas_celulas = [list(linha.get("cells") or []) for linha in linhas_posicionadas]
        linhas = ["  ".join(celula["text"] for celula in cells) for cells in linhas_celulas]
        tamanhos = [float(linha.get("size") or 0) for linha in linhas_posicionadas if linha.get("size")]
        base = sorted(tamanhos)[len(tamanhos) // 2] if tamanhos else 10.0
        vazio_minimo = max(3.0, base * 1.2)
    else:
        linhas = _linhas_layout(texto_layout or texto or "")
        linhas_celulas = [celulas(linha) for linha in linhas]
        base = 1.0
        vazio_minimo = 2.0

    organization = detectar_organizacao(linhas, linhas_celulas)
    if organization == ORG_TABLE:
        return _analisar_tabela(
            linhas, linhas_celulas, organization, ano_padrao, base, vazio_minimo, reguas
        )
    return _analisar_por_linhas(texto or texto_layout or "", organization, ano_padrao)
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - ANALISAR]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - ROTULO DA COLUNA]
def _rotulo_da_coluna(coluna: dict[str, Any]) -> str:
    return str(coluna.get("header") or "").strip() or f"Coluna {int(coluna['index']) + 1}"
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - ROTULO DA COLUNA]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - ANALISAR TABELA]
def _analisar_tabela(
    linhas: list[str],
    linhas_celulas: list[list[dict[str, Any]]],
    organization: str,
    ano_padrao: int | None,
    base: float = 1.0,
    vazio_minimo: float = 2.0,
    reguas: list[dict[str, float]] | None = None,
) -> dict[str, Any]:
    """Leitura de TABELA: legenda, corpo, colunas e classificacao dos valores (§6/§9/§14)."""
    # 1) A LEGENDA primeiro: e ela que define as colunas (e o que fica de fora).
    cabecalho_em = _indice_do_cabecalho(linhas, linhas_celulas, base)
    if cabecalho_em >= 0:
        referencia = [
            linha
            for linha in linhas_celulas[cabecalho_em : cabecalho_em + 16]
            if len(linha) >= 2
        ]
    else:
        referencia = [linha for linha in linhas_celulas if len(linha) >= 2]

    # 2) As COLUNAS, em ordem de evidencia: reguas verticais ("lattice") -> LEGENDA (ancora cada
    #    coluna) -> projecao no eixo X ("stream", corta nos corredores vazios).
    bandas = bandas_por_reguas(reguas) if reguas else []
    if not bandas and cabecalho_em >= 0:
        bandas = _bandas_da_legenda(
            linhas_celulas[cabecalho_em], referencia, base, vazio_minimo
        )
    if not bandas:
        bandas = bandas_por_projecao(referencia, base, vazio_minimo)
    casamento = _tolerancia_de_casamento(bandas, base)

    # 3) O CORPO: so o que esta ABAIXO da legenda e na mesma grade da tabela.
    corpo_em = corpo_da_tabela(linhas_celulas, bandas, casamento, base, cabecalho_em + 1)
    dados = [linhas_celulas[posicao] for posicao in corpo_em]

    cabecalho = (
        mapear_linha(linhas_celulas[cabecalho_em], bandas, base, casamento)
        if cabecalho_em >= 0
        else {}
    )
    valores = [mapear_linha(linha, bandas, base, casamento) for linha in dados]

    colunas: list[dict[str, Any]] = []
    for indice, banda in enumerate(bandas):
        celulas_coluna = [linha.get(indice, "") for linha in valores]
        header = cabecalho.get(indice, "")
        tipo = _tipo_da_coluna(celulas_coluna, ano_padrao)
        ordinal = sum(1 for anterior in colunas if anterior.get("tipo") == tipo)
        colunas.append(
            {
                "index": indice,
                "header": header,
                "startX": banda["start"],
                "endX": banda["end"],
                "tipo": tipo,
                "ordinal": ordinal,
                "classificacao": _classificar_valor(header, celulas_coluna) if tipo == "money" else "",
                "amostra": [valor for valor in celulas_coluna if valor][:LIMITE_AMOSTRA_COLUNA],
                "sugestao": _sugestao_por_tipo(tipo, header),
            }
        )

    avisos, ambiguous = _classificar_colunas_de_dinheiro(colunas, valores, avisos=list())
    _resolver_data_e_descricao(colunas)

    sugestao = _montar_config(colunas, None, organization, ano_padrao)
    resultado = _resultado(
        organization, colunas, [], valores, sugestao, avisos, ambiguous, ano_padrao, dados
    )
    resultado["headerRow"] = cabecalho_em
    resultado["bodyRows"] = len(dados)
    return resultado
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - ANALISAR TABELA]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - CLASSIFICAR COLUNAS DE DINHEIRO]
def _classificar_colunas_de_dinheiro(
    colunas: list[dict[str, Any]], valores: list[dict[str, Any]], avisos: list[str]
) -> tuple[list[str], bool]:
    """Decide QUAL valor monetario e a MOVIMENTACAO e quais sao saldo/resumo (§14/§15/§16).

    Ordem de evidencia: rotulo do cabecalho -> continuidade matematica dos saldos -> unicidade.
    ``amount`` nunca recebe um saldo: na duvida, a extracao fica ambigua (a tela sugere
    configurar a estrutura, §28) em vez de escolher arbitrariamente.
    """
    ambiguous = False
    dinheiro = [coluna for coluna in colunas if coluna["tipo"] == "money"]
    por_rotulo = [coluna for coluna in dinheiro if coluna["classificacao"] == AMOUNT]
    escolhido: dict[str, Any] | None = por_rotulo[0] if por_rotulo else None

    if escolhido is None:
        candidatos = [
            coluna
            for coluna in dinheiro
            if coluna["classificacao"] not in (BALANCE, SUMMARY, TOTAL_ENTRADAS, TOTAL_SAIDAS)
        ]
        for candidato in candidatos:
            for saldo in dinheiro:
                if saldo["index"] == candidato["index"]:
                    continue
                if validar_continuidade(
                    _dinheiro([linha.get(candidato["index"], "") for linha in valores]),
                    _dinheiro([linha.get(saldo["index"], "") for linha in valores]),
                ):
                    escolhido = candidato
                    saldo["classificacao"] = BALANCE
                    break
            if escolhido is not None:
                break
        if escolhido is None and len(candidatos) == 1:
            escolhido = candidatos[0]
        if escolhido is None and dinheiro:
            escolhido = candidatos[0] if candidatos else dinheiro[0]
            ambiguous = True

    if escolhido is not None:
        escolhido["classificacao"] = AMOUNT
        for coluna in dinheiro:
            if coluna["index"] != escolhido["index"] and coluna["classificacao"] in ("", UNKNOWN_VALUE):
                coluna["classificacao"] = BALANCE
    for coluna in dinheiro:
        if coluna["classificacao"] == BALANCE:
            coluna["sugestao"] = ROLE_IGNORE
            avisos.append(
                f'A coluna "{_rotulo_da_coluna(coluna)}" foi reconhecida como SALDO: '
                "ela nao entra como valor da movimentacao."
            )
    return avisos, ambiguous
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - CLASSIFICAR COLUNAS DE DINHEIRO]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - RESOLVER DATA E DESCRICAO]
def _resolver_data_e_descricao(colunas: list[dict[str, Any]]) -> None:
    """Uma DATA e UMA DESCRICAO sugeridas; o resto dos candidatos vira IGNORAR (§5)."""
    data_col = next((c for c in colunas if c["sugestao"] == ROLE_DATE), None)
    for coluna in colunas:
        if data_col is not None and coluna["index"] != data_col["index"] and coluna["sugestao"] == ROLE_DATE:
            coluna["sugestao"] = ROLE_IGNORE

    descricao = next((c for c in colunas if c["sugestao"] == ROLE_DESCRIPTION and c["header"]), None)
    if descricao is None:
        textos = [c for c in colunas if c["tipo"] == "text" and c["sugestao"] == ROLE_DESCRIPTION]
        descricao = max(textos, key=lambda c: len(set(c["amostra"])), default=None)
    for coluna in colunas:
        if descricao is not None and coluna["index"] == descricao["index"]:
            coluna["sugestao"] = ROLE_DESCRIPTION
        elif coluna["sugestao"] == ROLE_DESCRIPTION:
            coluna["sugestao"] = ROLE_IGNORE
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - RESOLVER DATA E DESCRICAO]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - ANALISAR POR LINHAS]
def _analisar_por_linhas(
    texto: str, organization: str, ano_padrao: int | None
) -> dict[str, Any]:
    """Leitura VERTICAL: blocos por data agrupadora, com os elementos sugeridos por posicao.

    `LIST` (data + descricao + valor na MESMA linha) nem precisa de configuracao: o parser
    conservador ja le esse formato — a analise apenas informa isso.
    """
    linhas = _vagas(texto.splitlines())
    avisos: list[str] = []
    if organization == ORG_LIST:
        avisos.append(
            "Este extrato segue o formato data + descricao + valor na mesma linha: "
            "a extracao automatica ja le esse layout."
        )
        return _resultado(organization, [], [], [], None, avisos, False, ano_padrao, [])

    blocos = _blocos(linhas, ano_padrao)
    elementos = _sugestao_das_linhas(blocos[0], ano_padrao) if blocos else []
    sugestao = _montar_config([], elementos, organization, ano_padrao)
    if organization == ORG_GROUPED_DATE:
        avisos.append(
            "A data aparece uma vez e vale para as movimentacoes seguintes (data agrupadora)."
        )
    return _resultado(organization, [], elementos, [], sugestao, avisos, False, ano_padrao, [])
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - ANALISAR POR LINHAS]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - MONTAR CONFIG]
def _montar_config(
    colunas: list[dict[str, Any]],
    elementos: list[dict[str, Any]] | None,
    organization: str,
    ano_padrao: int | None,
) -> dict[str, Any] | None:
    """Configuracao SUGERIDA (nunca obrigatoria) na forma que a extracao consome (§5).

    Devolve `None` quando a sugestao nao fecha o contrato (1 data + 1 valor + descricao): nesse
    caso a tela mostra apenas "Continuar automaticamente" e o motor automatico decide.
    """
    if colunas:
        itens = [
            {
                "index": coluna["index"],
                "role": coluna["sugestao"],
                "header": coluna["header"],
                "tipo": coluna["tipo"],
                "ordinal": coluna["ordinal"],
            }
            for coluna in colunas
        ]
        papeis = [item["role"] for item in itens]
        if papeis.count(ROLE_DATE) != 1 or ROLE_AMOUNT not in papeis or ROLE_DESCRIPTION not in papeis:
            return None
        return {
            "version": 1,
            "organization": organization,
            "mode": MODE_COLUMNS,
            "columns": itens,
            "lines": [],
            "groupDate": False,
            "signature": "",
        }

    if elementos:
        itens = [{"order": item["order"], "role": item["sugestao"]} for item in elementos]
        papeis = [item["role"] for item in itens]
        if papeis.count(ROLE_DATE) != 1 or ROLE_AMOUNT not in papeis or ROLE_DESCRIPTION not in papeis:
            return None
        return {
            "version": 1,
            "organization": organization,
            "mode": MODE_LINES,
            "columns": [],
            "lines": itens,
            "groupDate": organization == ORG_GROUPED_DATE,
            "signature": "",
        }

    return None
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - MONTAR CONFIG]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - RESULTADO]
def _resultado(
    organization: str,
    colunas: list[dict[str, Any]],
    elementos: list[dict[str, Any]],
    valores: list[dict[str, Any]],
    sugestao: dict[str, Any] | None,
    avisos: list[str],
    ambiguous: bool,
    ano_padrao: int | None,
    dados: list[list[dict[str, Any]]],
) -> dict[str, Any]:
    """Resposta unica da analise (mesma forma para tabela e para leitura vertical)."""
    headers = [coluna["header"] for coluna in colunas]
    tipos = [coluna["tipo"] for coluna in colunas]
    signature = assinatura_do_documento(organization, headers, tipos)
    if sugestao is not None:
        sugestao["signature"] = signature

    amostra: list[list[str]] = []
    if colunas:
        for linha in valores[:LIMITE_AMOSTRA]:
            amostra.append([linha.get(indice, "") for indice in range(len(colunas))])

    if ambiguous:
        avisos.append(
            "Nao foi possivel identificar alguns valores com seguranca. "
            "Configurar a estrutura pode melhorar a precisao."
        )
    return {
        "organization": organization,
        "confidence": "low" if (ambiguous or sugestao is None) else "high",
        "ambiguous": ambiguous,
        "columns": colunas,
        "lines": elementos,
        "sample": amostra,
        "linhas": len(dados),
        "suggestedConfig": sugestao,
        "avisos": avisos,
        "signature": signature,
        "anoPadrao": ano_padrao,
    }


# ============ extracao (configurada pelo usuario OU inferida) ============

_MONTANTE_NO_TEXTO = r"(?:\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2}|\d+\.\d{2})"

# O token INTEIRO do valor: sinal antes (`-2,00`), parenteses contabeis (`(2,00)`), menos no
# fim (`2,00-`) e marcador `D`/`C`. O `para_centavos` ja' entende todos — basta o match incluir
# o token completo (antes, `(2,00)` casava so' `2,00` e virava +2,00).
_VALOR_NO_TEXTO = re.compile(
    r"(?:"
    r"\(\s*(?:-\s*)?(?:R\$\s*)?(?:-\s*)?(?:" + _MONTANTE_NO_TEXTO + r")\s*\)"
    r"|(?:-\s*)?(?:R\$\s*)?(?:-\s*)?(?:" + _MONTANTE_NO_TEXTO + r")\s*(?:[DC])?\s*-?"
    r")",
    re.IGNORECASE,
)
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - RESULTADO]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - VALOR EM TEXTO]
def valor_em_texto(texto: str) -> int | None:
    """Ultimo valor monetario de um texto com rotulo (`Saldo: R$ 950,00` -> 95000)."""
    achados = list(_VALOR_NO_TEXTO.finditer(texto or ""))
    for achado in reversed(achados):
        centavos = para_centavos(achado.group(0))
        if centavos is not None:
            return centavos
    return None
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - VALOR EM TEXTO]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - PADRAO DE REGISTRO]
def _padrao_de_registro(config: dict[str, Any]) -> list[str]:
    """Papeis da leitura vertical, na ordem, SEM a data (a data e tratada pelo tipo).

    O padrao se REPETE a cada registro: e o que permite ler varias movimentacoes sob a mesma
    data agrupadora sem exigir que o usuario descreva cada linha do documento (§21).
    """
    itens = sorted(config.get("lines") or [], key=lambda item: int(item.get("order", 0)))
    return [item["role"] for item in itens if item["role"] != ROLE_DATE]
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - PADRAO DE REGISTRO]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - ITEM]
def _item(date_iso: str, descricao: str, centavos: int) -> dict[str, Any]:
    """Contrato da COLETA (o molde continua recebendo `{date, description, amount, type}`)."""
    return {
        "date": date_iso,
        "description": descricao.strip(" -\t") or "Lançamento importado",
        "amount": centavos_para_reais(abs(centavos)),
        "type": "income" if centavos > 0 else "expense",
    }
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - ITEM]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - PARSE COM CONFIGURACAO]
def parse_com_configuracao(
    texto: str,
    config: dict[str, Any],
    ano_padrao: int | None = None,
    texto_layout: str | None = None,
    analise: dict[str, Any] | None = None,
    posicionado: list[dict[str, Any]] | None = None,
    reguas: list[dict[str, Any]] | None = None,
) -> tuple[list[dict[str, Any]], int, dict[str, Any]]:
    """Extracao orientada pela configuracao (ou pela sugestao automatica) -> lancamentos.

    A configuracao tem PRIORIDADE sobre inferencias espaciais (§12), mas o motor semantico
    continua validando: data reconhecivel, valor nao nulo, descricao presente — e o saldo
    continua servindo de validador, nunca de `amount` (§13/§16).

    Devolve `(lancamentos, ignoradas, diagnostico)` com a observabilidade de §29.
    """
    analise = analise or analisar(texto, texto_layout, ano_padrao, posicionado, reguas)
    if config.get("mode") == MODE_LINES:
        return _extrair_por_linhas(texto, config, analise, ano_padrao)
    return _extrair_por_colunas(texto_layout or texto, config, analise, ano_padrao, posicionado)
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - PARSE COM CONFIGURACAO]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - DIAGNOSTICO]
def _diagnostico(
    modo: str,
    organization: str,
    selecionado: dict[str, Any] | None,
    ignorados: list[dict[str, str]],
    validacoes: dict[str, Any],
    ignoradas: int = 0,
) -> dict[str, Any]:
    """Observabilidade da extracao (§29) com a contagem HONESTA do que ficou de fora (§T5).

    `ignoradas` e separado em duas contagens, porque significam coisas diferentes para quem le a
    tela: **fora da tabela** (rodape/resumo/legenda repetida) NAO e movimentacao perdida;
    **nao reconhecidas** (sem data ou sem valor) e o que exige acao do usuario. `ignored` continua
    sendo a SOMA, entao o contrato anterior nao quebra.
    """
    motivos: dict[str, int] = {}
    for item in ignorados:
        motivo = str(item.get("reason") or "")
        motivos[motivo] = motivos.get(motivo, 0) + 1
    # Cada linha de rodape/resumo registrada corresponde a UM incremento de `ignoradas`.
    fora = motivos.get("REPEATED_HEADER", 0) + motivos.get("SUMMARY_OR_FOOTER", 0)
    return {
        "extractionMode": modo,
        "organization": organization,
        "selected": selecionado,
        "ignoredCandidates": ignorados[:LIMITE_IGNORADOS],
        "ignoradas": ignoradas,
        "foraDaTabela": fora,
        "naoReconhecidas": max(ignoradas - fora, 0),
        "motivos": motivos,
        "validations": validacoes,
    }
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - DIAGNOSTICO]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - E RESUMO]
def _e_resumo(descricao: str) -> bool:
    """A descricao ABRE com vocabulario de resumo/cabecalho (§25)?

    Ancorado no INICIO de proposito (mesma regra do parser conservador): `SALDO FINAL` e resumo,
    `POSTO TOTAL` (comercio) e movimentacao.
    """
    return bool(NAO_E_LANCAMENTO.search(str(descricao or "").strip()))
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - E RESUMO]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - TEXTO UTIL]
def _texto_util(texto: str) -> bool:
    """Tem conteudo de descricao de verdade? (evita guardar `2 de 5`, `-`, numeros soltos)."""
    limpo = str(texto or "").strip()
    return len(limpo) >= 3 and any(caractere.isalpha() for caractere in limpo)
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - TEXTO UTIL]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - E LEGENDA]
def _e_legenda(celulas_linha: list[dict[str, Any]]) -> bool:
    """A linha e uma LEGENDA repetida (todos os elementos sao rotulos conhecidos)?"""
    textos = [celula["text"].strip() for celula in celulas_linha if celula["text"].strip()]
    if len(textos) < 2:
        return False
    # Bloco so de SALDO/RESUMO/DOCUMENTO NAO e legenda de tabela (ver ROTULOS_DE_LEGENDA): sem
    # isto, o resumo de saldos do topo virava a "legenda" e as colunas nasciam erradas.
    if not any(_rotulado(texto, ROTULOS_DE_LEGENDA) for texto in textos):
        return False
    return all(
        _rotulado(
            texto,
            ROTULOS_DATA
            + ROTULOS_DESCRICAO
            + ROTULOS_VALOR
            + ROTULOS_SALDO
            + ROTULOS_DOCUMENTO,
        )
        for texto in textos
    )
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - E LEGENDA]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - DIVIDIR LINHA DOBRADA]
def _dividir_linha_dobrada(
    celulas_linha: list[dict[str, Any]],
    bandas: list[dict[str, float]],
    base: float,
    casamento: float,
) -> list[list[dict[str, Any]]]:
    """Duas movimentacoes na MESMA linha visual -> duas linhas logicas (§recall).

    Pagina em duas colunas (ou relatorio que imprime a mesma tabela duas vezes por faixa) entrega
    as duas movimentacoes na mesma baseline. Sem dividir, `mapear_linha` guarda so a PRIMEIRA
    celula de cada coluna e a segunda movimentacao desaparecia — sem contar em `ignoradas` e sem
    aparecer no diagnostico (o pior tipo de perda: a silenciosa).

    A divisao e por BANDA, nao por "metade da lista": no layout de duas movimentacoes por linha
    as celulas se INTERCALAM em x (a data da 2a vem antes da descricao da 1a). Quando cada banda
    tem EXATAMENTE duas celulas, a k-esima ocorrencia de cada banda forma a k-esima linha logica.
    Qualquer outra distribuicao (banda com 1 ou 3 celulas, celula fora das bandas) devolve `[]` —
    e quem chama registra o motivo em vez de descartar em silencio.
    """
    if len(bandas) < 2 or len(celulas_linha) < 2 * len(bandas):
        return []
    por_banda: dict[int, list[dict[str, Any]]] = {}
    for celula in celulas_linha:
        indice = _banda_da_celula(celula, bandas, base, casamento)
        if indice is None:
            return []
        por_banda.setdefault(indice, []).append(celula)
    if len(por_banda) != len(bandas):
        return []
    repeticoes = {len(celulas_da_banda) for celulas_da_banda in por_banda.values()}
    if repeticoes != {2}:
        return []
    return [
        [por_banda[indice][ocorrencia] for indice in range(len(bandas))]
        for ocorrencia in range(2)
    ]
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - DIVIDIR LINHA DOBRADA]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - EXPANDIR LINHAS DOBRADAS]
def _expandir_linhas_dobradas(
    linhas: list[list[dict[str, Any]]],
    bandas: list[dict[str, float]],
    base: float,
    casamento: float,
    comeca_em: int,
    ignorados: list[dict[str, str]],
) -> list[list[dict[str, Any]]]:
    """Divide as linhas DOBRADAS do corpo; o que nao puder ser dividido vira diagnostico.

    A linha que PARECE dobrada (celulas demais para o numero de colunas) mas nao tem a evidencia
    necessaria entra como `ROW_NOT_SPLIT`: se houver movimentacao ali, o usuario precisa saber.
    """
    resultado: list[list[dict[str, Any]]] = []
    for posicao, linha in enumerate(linhas):
        if posicao >= comeca_em and linha and len(bandas) >= 2 and len(linha) >= 2 * len(bandas):
            metades = _dividir_linha_dobrada(linha, bandas, base, casamento)
            if metades:
                resultado.extend(metades)
                continue
            ignorados.append(
                {
                    "raw": " ".join(celula["text"] for celula in linha),
                    "reason": "ROW_NOT_SPLIT",
                }
            )
        resultado.append(linha)
    return resultado
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - EXPANDIR LINHAS DOBRADAS]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - EXTRAIR POR COLUNAS]
def _extrair_por_colunas(
    texto_layout: str,
    config: dict[str, Any],
    analise: dict[str, Any],
    ano_padrao: int | None,
    posicionado: list[dict[str, Any]] | None = None,
) -> tuple[list[dict[str, Any]], int, dict[str, Any]]:
    """Leitura de TABELA: a coluna marcada pelo usuario manda, inclusive contra o saldo (§12)."""
    colunas = analise.get("columns") or []
    mapa = resolver_config(colunas, config)
    indice_data = next(iter(mapa.get(ROLE_DATE) or []), None)
    indices_desc = mapa.get(ROLE_DESCRIPTION) or []
    indices_valor = mapa.get(ROLE_AMOUNT) or []
    if indice_data is None or not indices_valor:
        # Mensagem ACIONAVEL (§T6): diz ONDE olhar no configurador, em vez de só "nao casa".
        raise ConfiguracaoInvalida(
            "A estrutura configurada nao casa com este PDF: confira a coluna da DATA e a do "
            "VALOR DA MOVIMENTACAO na tabela lida (as legendas podem estar em outra posicao)."
        )
    # Coluna de valor de RESERVA: a que a analise classificou como movimentacao. Serve de rede
    # quando a linha nao tem valor na coluna escolhida pelo usuario (estrutura um pouco diferente
    # em alguma pagina) — melhor ler a movimentacao do que perde-la.
    reserva_valor = next(
        (c["index"] for c in colunas if c.get("classificacao") == AMOUNT), None
    )

    bandas = _bandas_das_colunas(colunas)
    tamanhos = [float(linha.get("size") or 0) for linha in (posicionado or []) if linha.get("size")]
    base = sorted(tamanhos)[len(tamanhos) // 2] if tamanhos else 1.0
    casamento = _tolerancia_de_casamento(bandas, base)
    # Caminho CONFIRMAVEL: as celulas vem com x/y reais. Sem ele, cai no texto do modo layout.
    celulas_das_linhas = (
        [list(linha.get("cells") or []) for linha in posicionado]
        if posicionado
        else [celulas(linha) for linha in _linhas_layout(texto_layout)]
    )
    # A EXTRACAO le TUDO o que esta ABAIXO DA LEGENDA (§6): exigir a grade exata descartaria
    # movimentacao de pagina com estrutura deslocada — e o que importa aqui e nao perder lancamento.
    # O que separa resumo/rodape e a guarda de vocabulario (§25), nao a geometria.
    comeca_em = max(int(analise.get("headerRow", -1)) + 1, 0)

    lancamentos: list[dict[str, Any]] = []
    ignoradas = 0
    ignorados: list[dict[str, str]] = []
    selecionado: dict[str, Any] | None = None
    data_corrente = ""
    descricoes_pendentes: list[str] = []
    valores_amount: list[int | None] = []
    valores_saldo: list[int | None] = []
    coluna_saldo = next((c["index"] for c in colunas if c.get("classificacao") == BALANCE), None)
    # H3: uma linha visual com DUAS movimentacoes vira duas linhas logicas antes de ler as colunas.
    celulas_das_linhas = _expandir_linhas_dobradas(
        celulas_das_linhas, bandas, base, casamento, comeca_em, ignorados
    )
    # Sinal por COLUNA (debito x credito): em muitos extratos o valor vem sem sinal e e o rotulo
    # da coluna que diz se a movimentacao e entrada ou saida.
    sinal_das_colunas = {
        int(coluna["index"]): _sinal_do_valor(str(coluna.get("header") or ""))
        for coluna in colunas
    }

    for posicao, celulas_linha in enumerate(celulas_das_linhas):
        if not celulas_linha or posicao < comeca_em:
            continue
        mapa_linha = mapear_linha(celulas_linha, bandas, base, casamento)
        texto_data = mapa_linha.get(indice_data, "")
        data = e_data(texto_data, ano_padrao)

        descricao = " ".join(
            texto for indice in indices_desc if (texto := mapa_linha.get(indice))
        ).strip()
        # Varias colunas de valor (ex.: debito/credito): vale a primeira que tiver conteudo.
        texto_valor = ""
        centavos = None
        indice_valor: int | None = None
        for indice in indices_valor:
            texto_valor = mapa_linha.get(indice, "")
            centavos = valor_em_texto(texto_valor)
            if centavos:
                indice_valor = indice
                break
        if (centavos is None or centavos == 0) and reserva_valor is not None:
            texto_reserva = mapa_linha.get(reserva_valor, "")
            centavos = valor_em_texto(texto_reserva)
            if centavos:
                texto_valor = texto_reserva
                indice_valor = reserva_valor
        if centavos is None or centavos == 0:
            # ULTIMO recurso: qualquer coluna de DINHEIRO que nao seja saldo/resumo. Numa pagina com
            # estrutura deslocada, ler a movimentacao na coluna que a analise apontou e melhor do
            # que perde-la (§recall) — e o motivo fica registrado no diagnostico.
            for coluna in colunas:
                if coluna.get("tipo") != "money" or coluna["index"] in indices_valor:
                    continue
                if coluna.get("classificacao") in (BALANCE, SUMMARY, TOTAL_ENTRADAS, TOTAL_SAIDAS):
                    continue
                candidato = mapa_linha.get(coluna["index"], "")
                centavos = valor_em_texto(candidato)
                if centavos:
                    texto_valor = candidato
                    indice_valor = int(coluna["index"])
                    ignorados.append({"raw": candidato, "reason": "ROW_FALLBACK_COLUMN"})
                    break

        # O SINAL pode vir da COLUNA (debito x credito) quando o valor nao traz sinal no texto.
        sinal = sinal_das_colunas.get(indice_valor, 0) if indice_valor is not None else 0
        if sinal and centavos:
            centavos = abs(centavos) * sinal

        if data:
            data_corrente = data
        if centavos is None or centavos == 0:
            texto_da_linha = " ".join(celula["text"] for celula in celulas_linha)
            if _e_legenda(celulas_linha) or _e_legenda_parcial(celulas_linha):
                # Legenda repetida (outra pagina): nao e movimentacao NEM continuacao de texto. A
                # regra tolerante cobre o cabecalho do banco com coluna fora do vocabulario, para o
                # diagnostico dizer "cabecalho repetido" em vez de "rodape".
                ignoradas += 1
                ignorados.append({"raw": texto_da_linha, "reason": "REPEATED_HEADER"})
                continue
            # Rodape/resumo SEM valor (ex.: "Pagina 2 de 5", "Saldo bloqueado"): e "fora da
            # tabela", NAO uma movimentacao nao reconhecida. E o MESMO vocabulario que ja impede
            # esta linha de entrar no buffer de descricao (§25) — a contagem passa a concordar.
            if _rotulado(texto_da_linha, ROTULOS_SALDO + ROTULOS_RESUMO + ROTULOS_DOCUMENTO):
                ignoradas += 1
                ignorados.append({"raw": texto_da_linha, "reason": "SUMMARY_OR_FOOTER"})
                continue
            # CONTINUACAO da descricao (movimentacao quebrada em varias linhas, §22/§26). O
            # extrato do Mercado Pago quebra a descricao em 2-3 linhas que vem ANTES da linha do
            # valor. Esse texto NAO e perda: ele entra na descricao da proxima movimentacao — por
            # isso a linha sai da contagem (era ela que inflava o "linhas ficaram de fora").
            if descricao and _texto_util(descricao) and len(descricoes_pendentes) < 5:
                descricoes_pendentes.append(descricao)
                continue
            # Sem data, sem valor e sem texto aproveitavel (ex.: "1/13", "Página 2 de 5"): e
            # rodape/ruido do documento, nao uma movimentacao que nao deu para ler.
            if texto_data or texto_valor or descricao:
                ignoradas += 1
                motivo = "NOT_A_TRANSACTION_VALUE" if texto_valor else "SUMMARY_OR_FOOTER"
                ignorados.append({"raw": texto_valor or texto_da_linha, "reason": motivo})
            continue
        if not data_corrente:
            ignoradas += 1
            ignorados.append(
                {
                    "raw": " ".join(celula["text"] for celula in celulas_linha),
                    "reason": "WITHOUT_DATE",
                }
            )
            continue
        if not descricao:
            # Sem texto na coluna de descricao: se a linha fala de saldo/total/rodape, ela NAO e
            # movimentacao (§25) — e o caso de `Saldo final`, `Total de entradas`, `SAC`.
            texto_da_linha = " ".join(celula["text"] for celula in celulas_linha)
            if _rotulado(texto_da_linha, ROTULOS_SALDO + ROTULOS_RESUMO + ROTULOS_DOCUMENTO):
                ignoradas += 1
                ignorados.append({"raw": texto_da_linha, "reason": "SUMMARY_OR_FOOTER"})
                continue
            # Sem descricao NAO se perde a movimentacao (o contrato garante o campo): usa o texto
            # pendente da linha anterior ou o rotulo padrao do molde (§22).
            descricao = " ".join(descricoes_pendentes).strip()
        elif _e_resumo(descricao):
            # O resumo pode cair DENTRO da coluna de descricao (`Saldo final`, `Total de entradas`):
            # ele continua sendo resumo e nao vira movimentacao (§25).
            ignoradas += 1
            ignorados.append({"raw": descricao, "reason": "SUMMARY_OR_FOOTER"})
            continue
        if descricoes_pendentes:
            descricao = " ".join([*descricoes_pendentes, descricao]).strip()
            descricoes_pendentes = []

        item = _item(data_corrente, descricao, centavos)
        lancamentos.append(item)
        selecionado = selecionado or {
            "date": item["date"],
            "description": item["description"],
            "amount": texto_valor,
        }
        valores_amount.append(centavos)
        if coluna_saldo is not None:
            valores_saldo.append(valor_em_texto(mapa_linha.get(coluna_saldo, "")))
        for coluna in colunas:
            if coluna.get("classificacao") in (BALANCE, SUMMARY, TOTAL_ENTRADAS, TOTAL_SAIDAS):
                texto = mapa_linha.get(coluna["index"])
                if texto:
                    ignorados.append({"raw": texto, "reason": f"IGNORED/{coluna['classificacao']}"})

    validacoes: dict[str, Any] = {"lines": len(celulas_das_linhas)}
    if coluna_saldo is not None:
        validacoes["balanceMath"] = validar_continuidade(valores_amount, valores_saldo)
    return (
        lancamentos,
        ignoradas,
        _diagnostico(
            "USER_CONFIGURED",
            str(analise.get("organization") or ORG_UNKNOWN),
            selecionado,
            ignorados,
            validacoes,
            ignoradas,
        ),
    )
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - EXTRAIR POR COLUNAS]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - EXTRAIR POR LINHAS]
def _extrair_por_linhas(
    texto: str,
    config: dict[str, Any],
    analise: dict[str, Any],
    ano_padrao: int | None,
) -> tuple[list[dict[str, Any]], int, dict[str, Any]]:
    """Leitura VERTICAL: o padrao de papeis se repete a cada registro (§10/§21)."""
    padrao = _padrao_de_registro(config)
    if not padrao:
        raise ConfiguracaoInvalida(
            "A estrutura configurada nao tem elementos suficientes para ler este PDF."
        )

    linhas = _vagas(texto.splitlines())
    lancamentos: list[dict[str, Any]] = []
    ignoradas = 0
    ignorados: list[dict[str, str]] = []
    selecionado: dict[str, Any] | None = None
    data_corrente = ""
    descricoes: list[str] = []
    posicao = 0

    for linha in linhas:
        data = e_data(linha, ano_padrao)
        if data:
            data_corrente = data
            # A data so REINICIA o registro quando nao ha descricao pendente: assim um documento
            # em que a data vem DEPOIS da descricao (ou uma data agrupadora no meio) continua
            # valido. Com descricoes pendentes, a data apenas atualiza o registro atual (§21).
            if not descricoes:
                posicao = 0
            continue

        papel = padrao[posicao % len(padrao)]
        tipo = _tipo_do_elemento(linha, ano_padrao)

        if papel == ROLE_AMOUNT:
            centavos = valor_em_texto(linha)
            if centavos is None or centavos == 0:
                ignoradas += 1
                ignorados.append({"raw": linha, "reason": "NOT_A_TRANSACTION_VALUE"})
                continue
            if not data_corrente:
                # Sem data NENHUMA (nem herdada) nao ha como lancar; o resto e movimentacao.
                ignoradas += 1
                ignorados.append({"raw": linha, "reason": "WITHOUT_DATE"})
                descricoes = []
                posicao = 0
                continue
            texto_descricao = " ".join(descricoes).strip()
            if texto_descricao and _e_resumo(texto_descricao):
                ignoradas += 1
                ignorados.append({"raw": texto_descricao, "reason": "SUMMARY_OR_FOOTER"})
                descricoes = []
                posicao = 0
                continue
            # Descricao vazia NAO descarta a movimentacao (o molde garante o campo, §22).
            item = _item(data_corrente, texto_descricao, centavos)
            lancamentos.append(item)
            selecionado = selecionado or {
                "date": item["date"],
                "description": item["description"],
                "amount": linha,
            }
            descricoes = []
            posicao = 0
            continue

        if papel == ROLE_DESCRIPTION and tipo != "money":
            descricoes.append(linha)
            posicao += 1
            continue

        ignoradas += 1
        ignorados.append(
            {
                "raw": linha,
                "reason": "VALUE_IN_DESCRIPTION" if tipo == "money" else "USER_MARKED_AS_IGNORE",
            }
        )
        if papel == ROLE_IGNORE:
            posicao += 1

    return (
        lancamentos,
        ignoradas,
        _diagnostico(
            "USER_CONFIGURED",
            str(analise.get("organization") or ORG_UNKNOWN),
            selecionado,
            ignorados,
            {"lines": len(linhas)},
            ignoradas,
        ),
    )
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - EXTRAIR POR LINHAS]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - EXTRAIR POR DIA AGRUPADO]
def _extrair_por_dia_agrupado(
    texto: str, ano_padrao: int | None
) -> tuple[list[dict[str, Any]], int, dict[str, Any]]:
    """Data AGRUPADA com a data dividindo a linha com o saldo do dia (§recall de outros bancos).

    Layout do Banco Inter: `19 de Junho de 2026 Saldo do dia: R$ 0,00` abre o dia e as linhas
    seguintes trazem `descricao ... valor` (o valor no FIM). A leitura por TABELA nao da conta: a
    "legenda" (`Valor`, `Saldo por transacao`) fica na MESMA linha da primeira data e as colunas
    projetadas nao separam descricao de valor — o resultado era ZERO movimentacao.

    Rede de seguranca CONSERVADORA (so roda quando a extracao estruturada nao produz nada): exige
    data ja vista, valor no FIM da linha e nenhuma cara de saldo/resumo.
    """
    linhas = _vagas(texto.splitlines())
    lancamentos: list[dict[str, Any]] = []
    ignoradas = 0
    ignorados: list[dict[str, str]] = []
    selecionado: dict[str, Any] | None = None
    data_corrente = ""
    for linha in linhas:
        if not linha:
            continue
        # 1) Linha de DIA: abre o dia e NAO e movimentacao. A primeira do extrato traz a LEGENDA
        #    antes da data (`Valor  Saldo por transacao19 de Junho de 2026 Saldo do dia: ...`),
        #    entao a data nao esta no inicio — e sem abrir o dia as movimentacoes ficam sem data.
        data = e_data_no_inicio(linha, ano_padrao)
        if data is None and _rotulado(linha, ROTULOS_SALDO):
            data = e_data_na_linha(linha, ano_padrao)
        if data:
            data_corrente = data
            continue
        achados = list(_VALOR_NO_TEXTO.finditer(linha))
        if not achados:
            continue
        ultimo = achados[-1]
        centavos = para_centavos(ultimo.group(0))
        if not centavos:
            continue
        descricao = linha[: ultimo.start()].strip(" -\t")
        if not _texto_util(descricao):
            continue
        # 2) Saldo/resumo NAO e movimentacao. A checagem usa o ROTULO DE SALDO (palavra longa) e o
        #    resumo ANCORADO no inicio da descricao: a busca por `id`/`doc` de ROTULOS_DOCUMENTO
        #    casaria "recebIDo" (substring!) e ENGOLIA as entradas do extrato.
        if _rotulado(descricao, ROTULOS_SALDO) or _e_resumo(descricao):
            continue
        if not data_corrente:
            ignoradas += 1
            ignorados.append({"raw": linha, "reason": "WITHOUT_DATE"})
            continue
        item = _item(data_corrente, descricao, centavos)
        lancamentos.append(item)
        selecionado = selecionado or {
            "date": item["date"],
            "description": item["description"],
            "amount": ultimo.group(0),
        }
    return (
        lancamentos,
        ignoradas,
        _diagnostico(
            "AUTOMATIC_GROUPED",
            ORG_GROUPED_DATE,
            selecionado,
            ignorados,
            {"lines": len(linhas), "grouped": True},
            ignoradas,
        ),
    )
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - EXTRAIR POR DIA AGRUPADO]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - PARSE EXTRATO AUTOMATICO]
def parse_extrato_automatico(
    texto: str,
    texto_layout: str | None = None,
    ano_padrao: int | None = None,
    analise: dict[str, Any] | None = None,
    posicionado: list[dict[str, Any]] | None = None,
    reguas: list[dict[str, Any]] | None = None,
) -> tuple[list[dict[str, Any]], int, dict[str, Any], dict[str, Any]] | None:
    """Extracao AUTOMATICA usando a MESMA analise/motor — sem o usuario configurar nada (§20).

    A analise sugere os papeis (rotulos, tipos, continuidade de saldo) e o motor de extracao
    roda igual ao modo configurado: um caminho so, dois jeitos de orientar (§34).

    Devolve `None` quando nao ha sugestao segura — o chamador cai no parser conservador, de
    modo que nenhum PDF que hoje funciona deixe de funcionar.
    """
    analise = analise or analisar(texto, texto_layout, ano_padrao, posicionado, reguas)
    sugestao = analise.get("suggestedConfig")
    if not sugestao:
        return _resultado_por_dia_agrupado(texto, ano_padrao, analise)
    try:
        lancamentos, ignoradas, diagnostico = parse_com_configuracao(
            texto, sugestao, ano_padrao, texto_layout, analise, posicionado, reguas
        )
    except ConfiguracaoInvalida:
        return _resultado_por_dia_agrupado(texto, ano_padrao, analise)
    if not lancamentos:
        return _resultado_por_dia_agrupado(texto, ano_padrao, analise)
    diagnostico["extractionMode"] = "AUTOMATIC"
    return lancamentos, ignoradas, diagnostico, analise
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - PARSE EXTRATO AUTOMATICO]


# ⚙️ [INÍCIO: DOMÍNIO - PDF ESTRUTURA - RESULTADO POR DIA AGRUPADO]
def _resultado_por_dia_agrupado(
    texto: str, ano_padrao: int | None, analise: dict[str, Any]
) -> tuple[list[dict[str, Any]], int, dict[str, Any], dict[str, Any]] | None:
    """Rede de seguranca para a data agrupada (ver `_extrair_por_dia_agrupado`).

    So entra quando a extracao estruturada nao produziu NADA — nenhum PDF que hoje funciona fica
    pior, e um layout que hoje devolvia zero movimentacao passa a ser lido.
    """
    lancamentos, ignoradas, diagnostico = _extrair_por_dia_agrupado(texto, ano_padrao)
    if not lancamentos:
        return None
    return lancamentos, ignoradas, diagnostico, analise
# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA - RESULTADO POR DIA AGRUPADO]







# ⚙️ [FIM: DOMÍNIO - PDF ESTRUTURA]

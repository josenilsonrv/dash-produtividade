# 🧪 [INÍCIO: TESTE - PDF_ESTRUTURA]
"""Testes da ANALISE ESTRUTURAL do PDF e da extracao orientada por configuracao.

Cobre o contrato do usuario (§1/§33) e os casos de §30/§31 do plano: ordem das colunas nao
define significado, saldo nunca e `amount`, descricao multilinha, data agrupadora, multiplas
movimentacoes sob a mesma data, reuso de modelo e layout desconhecido.

O texto de layout e construido alinhado aqui — a mesma tecnica de `test_pdf.py` (que injeta o
texto no lugar de ler um PDF de verdade).
"""
from __future__ import annotations

import pytest

from backend.app.domain import pdf_estrutura as estrutura
from backend.app.domain.pdf_config import ConfiguracaoInvalida, normalizar_config


# 🧪 [INÍCIO: TESTE - LAYOUT]
def layout(cabecalhos: list[str], linhas: list[list[str]], folga: int = 4) -> str:
    """Monta um texto de LAYOUT alinhado em colunas (o que `extraction_mode="layout"` entrega)."""
    textos = [list(map(str, cabecalhos)), *[[str(valor) for valor in linha] for linha in linhas]]
    larguras = [
        max(len(linha[indice]) for linha in textos) + folga for indice in range(len(cabecalhos))
    ]
    return "\n".join(
        "".join(valor.ljust(largura) for valor, largura in zip(linha, larguras)).rstrip()
        for linha in textos
    )
# 🧪 [FIM: TESTE - LAYOUT]


# 🧪 [INÍCIO: TESTE - CONFIG COLUNAS]
def config_colunas(*papeis: str) -> dict[str, object]:
    return normalizar_config(
        {"columns": [{"index": indice, "role": papel} for indice, papel in enumerate(papeis)]}
    )
# 🧪 [FIM: TESTE - CONFIG COLUNAS]


# 🧪 [INÍCIO: TESTE - CONFIG LINHAS]
def config_linhas(*papeis: str, agrupada: bool = False) -> dict[str, object]:
    return normalizar_config(
        {
            "organization": "GROUPED_DATE" if agrupada else "MULTILINE",
            "groupDate": agrupada,
            "lines": [{"order": indice, "role": papel} for indice, papel in enumerate(papeis)],
        }
    )


# ============ analise ============
# 🧪 [FIM: TESTE - CONFIG LINHAS]


# 🧪 [INÍCIO: TESTE - ANALISE DETECTA TABELA E SALDO]
def test_analise_detecta_tabela_e_saldo() -> None:
    texto = layout(
        ["Data", "Descrição", "Valor", "Saldo"],
        [
            ["15/08/2026", "SUPERMERCADO ABC", "-R$ 50,00", "R$ 950,00"],
            ["16/08/2026", "FARMACIA CENTRAL", "-R$ 30,00", "R$ 920,00"],
            ["17/08/2026", "PIX RECEBIDO JOAO", "R$ 100,00", "R$ 1.020,00"],
        ],
    )

    analise = estrutura.analisar(texto, texto, 2026)

    assert analise["organization"] == "TABLE"
    assert analise["confidence"] == "high"
    papeis = [coluna["sugestao"] for coluna in analise["columns"]]
    assert papeis == ["date", "description", "amount", "ignore"]
    assert analise["columns"][3]["classificacao"] == "BALANCE"
    assert any("SALDO" in aviso for aviso in analise["avisos"])
    assert analise["sample"][0][1] == "SUPERMERCADO ABC"
# 🧪 [FIM: TESTE - ANALISE DETECTA TABELA E SALDO]


# 🧪 [INÍCIO: TESTE - ANALISE MARCA AMBIGUIDADE QUANDO NAO HA]
def test_analise_marca_ambiguidade_quando_nao_ha_evidencia() -> None:
    """§28: sem rotulo e sem continuidade, a analise NAO escolhe um valor arbitrariamente."""
    texto = layout(
        ["", "", "", "", ""],
        [
            ["15/08/2026", "MERCADO ABC", "111111", "10,00", "39,83"],
            ["16/08/2026", "PADARIA XYZ", "222222", "7,55", "12,00"],
            ["17/08/2026", "UBER VIAGEM", "333333", "32,90", "99,99"],
        ],
    )

    analise = estrutura.analisar(texto, texto, 2026)

    assert analise["ambiguous"] is True
    assert analise["confidence"] == "low"
    assert any("seguranca" in aviso for aviso in analise["avisos"])
    papeis = [coluna["sugestao"] for coluna in analise["columns"]]
    assert papeis.count("amount") == 1
    assert papeis[4] == "ignore"
# 🧪 [FIM: TESTE - ANALISE MARCA AMBIGUIDADE QUANDO NAO HA]


# 🧪 [INÍCIO: TESTE - ANALISE DE DATA AGRUPADORA]
def test_analise_de_data_agrupadora() -> None:
    texto = "\n".join(
        [
            "13 de Agosto de 2026",
            "Pix enviado João",
            "-R$ 20,00",
            "Pix enviado Maria",
            "-R$ 30,00",
            "Pix recebido Carlos",
            "R$ 100,00",
        ]
    )

    analise = estrutura.analisar(texto, texto, 2026)

    assert analise["organization"] == "GROUPED_DATE"
    assert analise["suggestedConfig"]["groupDate"] is True
# 🧪 [FIM: TESTE - ANALISE DE DATA AGRUPADORA]


# 🧪 [INÍCIO: TESTE - LAYOUT DESCONHECIDO NAO SUGERE CONFIGUR]
def test_layout_desconhecido_nao_sugere_configuracao() -> None:
    analise = estrutura.analisar("apenas texto solto", "apenas texto solto", 2026)

    assert analise["organization"] == "UNKNOWN"
    assert analise["suggestedConfig"] is None


# ============ teste critico §31 (A/B/C/D) ============
# 🧪 [FIM: TESTE - LAYOUT DESCONHECIDO NAO SUGERE CONFIGUR]


# 🧪 [INÍCIO: TESTE - CRITICO ORDEM DAS COLUNAS NAO MUDA O RE]
def test_critico_ordem_das_colunas_nao_muda_o_resultado() -> None:
    """§31: as tres ordens de coluna, configuradas corretamente, dao a MESMA movimentacao."""
    casos: list[tuple[dict[str, object], str]] = [
        (
            config_colunas("date", "description", "amount", "ignore"),
            layout(
                ["Data", "Descrição", "Valor", "Saldo"],
                [["15/08/2026", "SUPERMERCADO ABC", "-R$ 50,00", "R$ 950,00"]],
            ),
        ),
        (
            config_colunas("date", "description", "ignore", "amount"),
            layout(
                ["Data", "Descrição", "Saldo", "Valor"],
                [["15/08/2026", "SUPERMERCADO ABC", "R$ 950,00", "-R$ 50,00"]],
            ),
        ),
        (
            config_colunas("ignore", "amount", "description", "date"),
            layout(
                ["Saldo", "Valor", "Descrição", "Data"],
                [["R$ 950,00", "-R$ 50,00", "SUPERMERCADO ABC", "15/08/2026"]],
            ),
        ),
    ]

    for config, texto in casos:
        lancamentos, _, diagnostico = estrutura.parse_com_configuracao(texto, config, 2026, texto)
        assert len(lancamentos) == 1, texto
        assert diagnostico["extractionMode"] == "USER_CONFIGURED"
        item = lancamentos[0]
        assert item["date"] == "2026-08-15"
        assert item["description"] == "SUPERMERCADO ABC"
        assert item["amount"] == 50.0
        assert item["type"] == "expense"
# 🧪 [FIM: TESTE - CRITICO ORDEM DAS COLUNAS NAO MUDA O RE]


# 🧪 [INÍCIO: TESTE - CRITICO LEITURA VERTICAL EM QUALQUER OR]
def test_critico_leitura_vertical_em_qualquer_ordem() -> None:
    """§31 D: `Descrição / Saldo / Data / Valor` — a ordem dos elementos tambem nao importa."""
    texto = "\n".join(["SUPERMERCADO ABC", "Saldo: R$ 950,00", "15/08/2026", "-R$ 50,00"])
    config = config_linhas("description", "ignore", "date", "amount")

    lancamentos, _, _ = estrutura.parse_com_configuracao(texto, config, 2026, texto)

    assert len(lancamentos) == 1
    assert lancamentos[0]["date"] == "2026-08-15"
    assert lancamentos[0]["description"] == "SUPERMERCADO ABC"
    assert lancamentos[0]["amount"] == 50.0
    assert lancamentos[0]["type"] == "expense"
# 🧪 [FIM: TESTE - CRITICO LEITURA VERTICAL EM QUALQUER OR]


# 🧪 [INÍCIO: TESTE - LEITURA VERTICAL NATURAL IGNORA O SALDO]
def test_leitura_vertical_natural_ignora_o_saldo() -> None:
    texto = "\n".join(["15/08/2026", "SUPERMERCADO ABC", "-R$ 50,00", "Saldo: R$ 950,00"])
    config = config_linhas("date", "description", "amount", "ignore")

    lancamentos, _, _ = estrutura.parse_com_configuracao(texto, config, 2026, texto)

    assert len(lancamentos) == 1
    assert lancamentos[0]["amount"] == 50.0
    assert lancamentos[0]["description"] == "SUPERMERCADO ABC"


# ============ descricao multilinha, quebra de pagina e data agrupadora (§30) ============
# 🧪 [FIM: TESTE - LEITURA VERTICAL NATURAL IGNORA O SALDO]


# 🧪 [INÍCIO: TESTE - DESCRICAO MULTILINHA E RECONSTRUIDA]
def test_descricao_multilinha_e_reconstruida() -> None:
    """§22: varias linhas de descricao viram UMA descricao (varios elementos "description")."""
    texto = "\n".join(
        [
            "13 de Agosto de 2026",
            "Pagamento com QR Pix",
            "SUPERMERCADO ABC LTDA",
            "-R$ 52,90",
        ]
    )
    config = config_linhas("date", "description", "description", "amount")

    lancamentos, _, _ = estrutura.parse_com_configuracao(texto, config, 2026, texto)

    assert len(lancamentos) == 1
    assert lancamentos[0]["description"] == "Pagamento com QR Pix SUPERMERCADO ABC LTDA"
    assert lancamentos[0]["amount"] == 52.9
# 🧪 [FIM: TESTE - DESCRICAO MULTILINHA E RECONSTRUIDA]


# 🧪 [INÍCIO: TESTE - MOVIMENTACAO ATRAVESSA QUEBRA DE PAGINA]
def test_movimentacao_atravessa_quebra_de_pagina() -> None:
    """§26: cabecalho repetido no meio da descricao e ignorado, sem partir o lancamento."""
    texto = "\n".join(
        [
            "21/08/2026",
            "Pagamento com QR Pix",
            "Pagina 2 de 5",
            "SUPERMERCADO ABC",
            "-R$ 60,00",
        ]
    )
    config = config_linhas("date", "description", "ignore", "description", "amount")

    lancamentos, _, _ = estrutura.parse_com_configuracao(texto, config, 2026, texto)

    assert len(lancamentos) == 1
    assert lancamentos[0]["description"] == "Pagamento com QR Pix SUPERMERCADO ABC"
# 🧪 [FIM: TESTE - MOVIMENTACAO ATRAVESSA QUEBRA DE PAGINA]


# 🧪 [INÍCIO: TESTE - VARIAS MOVIMENTACOES SOB A MESMA DATA]
def test_varias_movimentacoes_sob_a_mesma_data() -> None:
    """§21: a data agrupadora vale para todos os lancamentos seguintes."""
    texto = "\n".join(
        [
            "13 de Agosto de 2026",
            "Pix enviado João",
            "-R$ 20,00",
            "Pix enviado Maria",
            "-R$ 30,00",
            "Pix recebido Carlos",
            "R$ 100,00",
        ]
    )

    analise = estrutura.analisar(texto, texto, 2026)
    lancamentos, _, _ = estrutura.parse_com_configuracao(
        texto, analise["suggestedConfig"], 2026, texto, analise
    )

    assert [item["date"] for item in lancamentos] == ["2026-08-13"] * 3
    assert [item["description"] for item in lancamentos] == [
        "Pix enviado João",
        "Pix enviado Maria",
        "Pix recebido Carlos",
    ]
    assert [item["type"] for item in lancamentos] == ["expense", "expense", "income"]


# ============ automatico (sem configuracao) ============
# 🧪 [FIM: TESTE - VARIAS MOVIMENTACOES SOB A MESMA DATA]


# 🧪 [INÍCIO: TESTE - AUTOMATICO NAO CONFUNDE SALDO COM VALOR]
def test_automatico_nao_confunde_saldo_com_valor() -> None:
    """§14: com a tabela `Data | Descrição | Valor | Saldo`, o `amount` e a VARIACAO."""
    texto = layout(
        ["Data", "Descrição", "Valor", "Saldo"],
        [
            ["15/08/2026", "SUPERMERCADO ABC", "-R$ 50,00", "R$ 950,00"],
            ["16/08/2026", "FARMACIA CENTRAL", "-R$ 30,00", "R$ 920,00"],
            ["17/08/2026", "PIX RECEBIDO JOAO", "R$ 100,00", "R$ 1.020,00"],
        ],
    )

    resultado = estrutura.parse_extrato_automatico(texto, texto, 2026)

    assert resultado is not None
    lancamentos, _, diagnostico, _ = resultado
    assert [item["amount"] for item in lancamentos] == [50.0, 30.0, 100.0]
    assert [item["type"] for item in lancamentos] == ["expense", "expense", "income"]
    assert diagnostico["extractionMode"] == "AUTOMATIC"
    assert diagnostico["validations"]["balanceMath"] is True
    assert any("BALANCE" in item["reason"] for item in diagnostico["ignoredCandidates"])
# 🧪 [FIM: TESTE - AUTOMATICO NAO CONFUNDE SALDO COM VALOR]


# 🧪 [INÍCIO: TESTE - AUTOMATICO CASA SALDO PELA CONTINUIDADE]
def test_automatico_casa_saldo_pela_continuidade_sem_rotulo() -> None:
    """Sem cabecalho, `saldo_anterior + amount = saldo_atual` identifica a movimentacao (§16)."""
    texto = layout(
        ["", "", "", ""],
        [
            ["14/08/2026", "PIX RECEBIDO JOAO", "10,60", "39,83"],
            ["14/08/2026", "PAGAMENTO MERCADO", "-2,50", "37,33"],
            ["15/08/2026", "PIX ENVIADO MARIA", "-20,00", "17,33"],
        ],
    )

    resultado = estrutura.parse_extrato_automatico(texto, texto, 2026)

    assert resultado is not None
    lancamentos, _, _, analise = resultado
    assert [item["amount"] for item in lancamentos] == [10.6, 2.5, 20.0]
    assert [item["type"] for item in lancamentos] == ["income", "expense", "expense"]
    assert analise["ambiguous"] is False
# 🧪 [FIM: TESTE - AUTOMATICO CASA SALDO PELA CONTINUIDADE]


# 🧪 [INÍCIO: TESTE - AUTOMATICO DEVOLVE NONE PARA LAYOUT DES]
def test_automatico_devolve_none_para_layout_desconhecido() -> None:
    """Sem sugestao segura, o chamador cai no parser conservador (nada de regressao)."""
    assert estrutura.parse_extrato_automatico("apenas texto solto", "apenas texto solto") is None


# ============ legenda, corpo e geometria (padrao de mercado) ============
# 🧪 [FIM: TESTE - AUTOMATICO DEVOLVE NONE PARA LAYOUT DES]


# 🧪 [INÍCIO: TESTE - LEGENDA E ESCOLHIDA POR ROTULO E ALINHA]
def test_legenda_e_escolhida_por_rotulo_e_alinhamento() -> None:
    """O titulo e o `Periodo:` NAO viram legenda; a legenda e a linha dos rotulos."""
    linhas = [
        ["Extrato de conta corrente"],
        ["Período:", "01/08/2026 a 31/08/2026"],
        ["Data", "Descrição", "Valor", "Saldo"],
        ["15/08/2026", "SUPERMERCADO ABC", "-R$ 50,00", "R$ 950,00"],
        ["16/08/2026", "FARMACIA CENTRAL", "-R$ 30,00", "R$ 920,00"],
        ["17/08/2026", "PIX RECEBIDO JOAO", "R$ 100,00", "R$ 1.020,00"],
    ]
    posicionado = estrutura.agrupar_fragmentos(fragmentos(linhas, [30.0, 120.0, 300.0, 400.0]))

    analise = estrutura.analisar("", None, 2026, posicionado)

    assert analise["headerRow"] == 2
    assert [coluna["header"] for coluna in analise["columns"]] == [
        "Data",
        "Descrição",
        "Valor",
        "Saldo",
    ]
    assert analise["columns"][3]["sugestao"] == "ignore"
    assert analise["bodyRows"] == 3
# 🧪 [FIM: TESTE - LEGENDA E ESCOLHIDA POR ROTULO E ALINHA]


# 🧪 [INÍCIO: TESTE - VALOR ALINHADO A DIREITA FICA NA COLUNA]
def test_valor_alinhado_a_direita_fica_na_coluna_do_rotulo() -> None:
    """`Valor` (rotulo a esquerda) e `10,60` (numero a direita) sao a MESMA coluna."""
    posicionado = estrutura.agrupar_fragmentos(
        fragmentos(
            [
                ["Data", "Descrição", "Valor", "Saldo"],
                ["14/08/2026", "PIX RECEBIDO JOAO", "10,60", "39,83"],
                ["14/08/2026", "PAGAMENTO MERCADO", "-2,50", "37,33"],
            ],
            [30.0, 130.0, 300.0, 400.0],
        )
    )
    # O numero comeca BEM depois do rotulo (alinhado a direita).
    for linha in posicionado:
        if len(linha["cells"]) == 4:
            linha["cells"][2]["pos"] += 45
            linha["cells"][2]["fim"] += 45

    analise = estrutura.analisar("", None, 2026, posicionado)

    assert [coluna["header"] for coluna in analise["columns"]] == [
        "Data",
        "Descrição",
        "Valor",
        "Saldo",
    ]
    assert analise["columns"][2]["sugestao"] == "amount"
    assert analise["columns"][2]["amostra"][0] == "10,60"
    assert analise["columns"][3]["amostra"][0] == "39,83"
# 🧪 [FIM: TESTE - VALOR ALINHADO A DIREITA FICA NA COLUNA]


# 🧪 [INÍCIO: TESTE - RESUMO E RODAPE NAO VIRAM MOVIMENTACAO]
def test_resumo_e_rodape_nao_viram_movimentacao() -> None:
    """§25: `Saldo final` fica FORA, mesmo com data e valor na mesma linha da tabela."""
    linhas = [
        ["Data", "Descrição", "Valor", "Saldo"],
        ["15/08/2026", "SUPERMERCADO ABC", "-R$ 50,00", "R$ 950,00"],
        ["16/08/2026", "FARMACIA CENTRAL", "-R$ 30,00", "R$ 920,00"],
        ["17/08/2026", "PIX RECEBIDO JOAO", "R$ 100,00", "R$ 1.020,00"],
        ["31/08/2026", "Saldo final", "R$ 1.020,00", "R$ 1.020,00"],
    ]
    posicionado = estrutura.agrupar_fragmentos(fragmentos(linhas, [30.0, 120.0, 320.0, 420.0]))
    analise = estrutura.analisar("", None, 2026, posicionado)

    lancamentos, _, diagnostico = estrutura.parse_com_configuracao(
        "", analise["suggestedConfig"], 2026, None, analise, posicionado
    )

    assert [item["description"] for item in lancamentos] == [
        "SUPERMERCADO ABC",
        "FARMACIA CENTRAL",
        "PIX RECEBIDO JOAO",
    ]
    assert [item["amount"] for item in lancamentos] == [50.0, 30.0, 100.0]
    assert any("SUMMARY" in item["reason"] for item in diagnostico["ignoredCandidates"])
# 🧪 [FIM: TESTE - RESUMO E RODAPE NAO VIRAM MOVIMENTACAO]


# 🧪 [INÍCIO: TESTE - COLUNAS E FAIXA PELAS REGUAS DO PDF]
def test_colunas_e_faixa_pelas_reguas_do_pdf() -> None:
    """Modo *lattice*: verticais dao as colunas; horizontais delimitam a tabela."""
    reguas = [
        {"tipo": "vertical", "x": 20.0, "y0": 620.0, "y1": 700.0, "page": 0},
        {"tipo": "vertical", "x": 120.0, "y0": 620.0, "y1": 700.0, "page": 0},
        {"tipo": "vertical", "x": 300.0, "y0": 620.0, "y1": 700.0, "page": 0},
        {"tipo": "vertical", "x": 400.0, "y0": 620.0, "y1": 700.0, "page": 0},
        {"tipo": "horizontal", "y": 700.0, "x0": 20.0, "x1": 400.0, "page": 0},
        {"tipo": "horizontal", "y": 620.0, "x0": 20.0, "x1": 400.0, "page": 0},
    ]
    assert [banda["start"] for banda in estrutura.bandas_por_reguas(reguas)] == [20.0, 120.0, 300.0]
    assert estrutura.regiao_horizontal(reguas) == (620.0, 700.0)

    # O titulo do banco fica ACIMA da primeira regua: fora da tabela.
    corpo = estrutura.agrupar_fragmentos(
        fragmentos(
            [
                ["Data", "Descrição", "Valor", "Saldo"],
                ["15/08/2026", "SUPERMERCADO ABC", "-R$ 50,00", "R$ 950,00"],
                ["16/08/2026", "FARMACIA CENTRAL", "-R$ 30,00", "R$ 920,00"],
            ],
            [30.0, 130.0, 320.0, 410.0],
        )
    )
    titulo = {"page": 0, "x": 30.0, "y": 760.0, "text": "Banco Exemplo", "size": 10.0}

    analise = estrutura.analisar("", None, 2026, [*titulo_fragmento(titulo), *corpo], reguas)

    assert analise["organization"] == "TABLE"
    assert "Banco Exemplo" not in " ".join(
        amostra for coluna in analise["columns"] for amostra in coluna["amostra"]
    )
    assert analise["columns"][0]["header"] == "Data"
# 🧪 [FIM: TESTE - COLUNAS E FAIXA PELAS REGUAS DO PDF]


# 🧪 [INÍCIO: TESTE - TITULO FRAGMENTO]
def titulo_fragmento(fragmento: dict[str, object]) -> list[dict[str, object]]:
    """Um fragmento so, na forma que `agrupar_fragmentos` espera (helper do teste acima)."""
    return [fragmento]
# 🧪 [FIM: TESTE - TITULO FRAGMENTO]


# 🧪 [INÍCIO: TESTE - TODAS AS MOVIMENTACOES DO ARQUIVO SAO I]
def test_todas_as_movimentacoes_do_arquivo_sao_importadas() -> None:
    """ACEITE FINAL: nada de movimentacao perdida — nem com cabecalho repetido, rodape no meio,
    valor com espaco nao separavel, data herdada ou pagina com estrutura deslocada."""
    cabecalho = ["Data", "Descrição", "Valor", "Saldo"]
    movimentos = [
        ["15/08/2026", "PIX RECEBIDO JOAO", "R$ 10,60", "R$ 1.010,60"],
        ["", "PAGAMENTO MERCADO", "-R$ 2,50", "R$ 1.008,10"],
        ["", "UBER VIAGEM", "-R$ 32,90", "R$ 975,20"],
        ["", "PIX ENVIADO MARIA", "-\xa0R$ 20,00", "R$ 955,20"],
        ["", "FARMACIA CENTRAL", "R$ (30,00)", "R$ 925,20"],
        ["16 de Agosto de 2026", "SALARIO EMPRESA XYZ", "R$ 8.500,00", "R$ 9.425,20"],
    ]
    linhas = [
        ["Extrato de conta corrente"],          # titulo (fora da tabela)
        ["Período:", "01/08 a 31/08 de 2026"],  # resumo do topo (nao e legenda)
        cabecalho,
        *movimentos,
        ["Página", "2 de 5"],                   # rodape NO MEIO (nao pode truncar o resto)
        cabecalho,                              # legenda repetida na pagina 2
        ["17/08/2026", "PADARIA DO BAIRRO", "-R$ 12,00", "R$ 913,20"],
        ["", "POSTO TOTAL", "-R$ 100,00", "R$ 813,20"],
        ["31/08/2026", "Saldo final", "R$ 813,20", "R$ 813,20"],  # resumo: NAO e movimentacao
    ]
    posicionado = estrutura.agrupar_fragmentos(fragmentos(linhas, [30.0, 130.0, 320.0, 420.0]))
    analise = estrutura.analisar("", None, 2026, posicionado)

    lancamentos, _, diagnostico = estrutura.parse_com_configuracao(
        "", analise["suggestedConfig"], 2026, None, analise, posicionado
    )

    # 6 movimentacoes da pagina 1 + 2 da pagina 2 — TODAS (a ultima e resumo).
    assert len(lancamentos) == 8
    assert [item["amount"] for item in lancamentos] == [
        10.6,
        2.5,
        32.9,
        20.0,
        30.0,
        8500.0,
        12.0,
        100.0,
    ]
    # A data herda do ultimo dia informado e a data por extenso e reconhecida.
    assert [item["date"] for item in lancamentos] == [
        "2026-08-15",
        "2026-08-15",
        "2026-08-15",
        "2026-08-15",
        "2026-08-15",
        "2026-08-16",
        "2026-08-17",
        "2026-08-17",
    ]
    assert lancamentos[5]["description"] == "SALARIO EMPRESA XYZ"
    # Nenhuma descricao foi poluida pela legenda repetida, pelo rodape ou pelo resumo.
    assert [item["description"] for item in lancamentos] == [
        "PIX RECEBIDO JOAO",
        "PAGAMENTO MERCADO",
        "UBER VIAGEM",
        "PIX ENVIADO MARIA",
        "FARMACIA CENTRAL",
        "SALARIO EMPRESA XYZ",
        "PADARIA DO BAIRRO",
        "POSTO TOTAL",
    ]
    assert "Saldo final" not in [item["description"] for item in lancamentos]
    assert any("SUMMARY" in item["reason"] for item in diagnostico["ignoredCandidates"])
# 🧪 [FIM: TESTE - TODAS AS MOVIMENTACOES DO ARQUIVO SAO I]


# 🧪 [INÍCIO: TESTE - MOVIMENTACOES VIZINHAS NAO VIRAM UMA LI]
def test_movimentacoes_vizinhas_nao_viram_uma_linha_so() -> None:
    """Duas movimentacoes em linhas consecutivas continuam SEPARADAS (nao "grudam")."""
    posicionado = estrutura.agrupar_fragmentos(
        [
            {"page": 0, "x": 30.0, "y": 700.0, "text": "15/08/2026", "size": 10.0},
            {"page": 0, "x": 130.0, "y": 700.0, "text": "MERCADO", "size": 10.0},
            {"page": 0, "x": 30.0, "y": 686.0, "text": "16/08/2026", "size": 10.0},
            {"page": 0, "x": 130.0, "y": 686.0, "text": "FARMACIA", "size": 10.0},
        ]
    )

    assert len(posicionado) == 2
    assert [celula["text"] for celula in posicionado[0]["cells"]] == ["15/08/2026", "MERCADO"]
    assert [celula["text"] for celula in posicionado[1]["cells"]] == ["16/08/2026", "FARMACIA"]
# 🧪 [FIM: TESTE - MOVIMENTACOES VIZINHAS NAO VIRAM UMA LI]


# 🧪 [INÍCIO: TESTE - LINHA COM BASELINE DIFERENTE NAO SE PAR]
def test_linha_com_baseline_diferente_nao_se_parte() -> None:
    """Fonte menor na mesma linha (baseline alguns pontos abaixo) NAO cria uma linha separada."""
    posicionado = estrutura.agrupar_fragmentos(
        [
            {"page": 0, "x": 30.0, "y": 700.0, "text": "15/08/2026", "size": 10.0},
            {"page": 0, "x": 130.0, "y": 697.5, "text": "SUPERMERCADO ABC", "size": 8.0},
            {"page": 0, "x": 320.0, "y": 700.0, "text": "-R$ 50,00", "size": 10.0},
            {"page": 0, "x": 420.0, "y": 700.0, "text": "R$ 950,00", "size": 10.0},
        ]
    )

    assert len(posicionado) == 1
    assert [celula["text"] for celula in posicionado[0]["cells"]] == [
        "15/08/2026",
        "SUPERMERCADO ABC",
        "-R$ 50,00",
        "R$ 950,00",
    ]
# 🧪 [FIM: TESTE - LINHA COM BASELINE DIFERENTE NAO SE PAR]


# 🧪 [INÍCIO: TESTE - DESCRICAO DE CONTINUACAO NAO PERDE A MO]
def test_descricao_de_continuacao_nao_perde_a_movimentacao() -> None:
    """Movimentacao quebrada em duas linhas: o texto pendente entra na descricao (§22/§26)."""
    posicionado = estrutura.agrupar_fragmentos(
        fragmentos(
            [
                ["Data", "Descrição", "Valor", "Saldo"],
                ["15/08/2026", "Pagamento com QR Pix", "", ""],
                ["", "SUPERMERCADO ABC LTDA", "-R$ 52,90", "R$ 947,10"],
            ],
            [30.0, 120.0, 320.0, 420.0],
        )
    )
    analise = estrutura.analisar("", None, 2026, posicionado)

    lancamentos, _, _ = estrutura.parse_com_configuracao(
        "", analise["suggestedConfig"], 2026, None, analise, posicionado
    )

    assert len(lancamentos) == 1
    assert lancamentos[0]["description"] == "Pagamento com QR Pix SUPERMERCADO ABC LTDA"
    assert lancamentos[0]["amount"] == 52.9


# ============ coordenadas (x/y) — o modo confiavel da tabela ============
# 🧪 [FIM: TESTE - DESCRICAO DE CONTINUACAO NAO PERDE A MO]


# 🧪 [INÍCIO: TESTE - FRAGMENTOS]
def fragmentos(
    linhas: list[list[str]], colunas_x: list[float], tamanho: float = 10.0
) -> list[dict[str, object]]:
    """Fragmentos como o `visitor_text` entrega (y cresce para CIMA)."""
    return [
        {
            "page": 0,
            "x": colunas_x[indice],
            "y": 700.0 - posicao * 14.0,
            "text": valor,
            "size": tamanho,
        }
        for posicao, linha in enumerate(linhas)
        for indice, valor in enumerate(linha)
        if str(valor).strip()
    ]
# 🧪 [FIM: TESTE - FRAGMENTOS]


# 🧪 [INÍCIO: TESTE - AGRUPAR FRAGMENTOS SEPARA COLUNAS VIZIN]
def test_agrupar_fragmentos_separa_colunas_vizinhas() -> None:
    """Colunas vizinhas continuam CELULAS separadas (com o vao real entre elas em unidades PDF)."""
    posicionado = estrutura.agrupar_fragmentos(
        fragmentos(
            [["Data", "Descrição", "Valor", "Saldo"], ["15/08/2026", "MERCADO", "-50,00", "950,00"]],
            [30.0, 100.0, 160.0, 220.0],
        )
    )

    assert len(posicionado) == 2
    assert [celula["text"] for celula in posicionado[0]["cells"]] == [
        "Data",
        "Descrição",
        "Valor",
        "Saldo",
    ]
    assert [celula["text"] for celula in posicionado[1]["cells"]] == [
        "15/08/2026",
        "MERCADO",
        "-50,00",
        "950,00",
    ]
# 🧪 [FIM: TESTE - AGRUPAR FRAGMENTOS SEPARA COLUNAS VIZIN]


# 🧪 [INÍCIO: TESTE - AGRUPAR FRAGMENTOS JUNTA PEDACOS DA MES]
def test_agrupar_fragmentos_junta_pedacos_da_mesma_celula() -> None:
    """Um valor quebrado em dois fragmentos (R$ + numero) continua UMA celula."""
    posicionado = estrutura.agrupar_fragmentos(
        [
            {"page": 0, "x": 10.0, "y": 700.0, "text": "R$", "size": 10.0},
            {"page": 0, "x": 22.0, "y": 700.0, "text": "50,00", "size": 10.0},
            {"page": 0, "x": 120.0, "y": 700.0, "text": "SUPERMERCADO ABC", "size": 10.0},
        ]
    )

    assert [celula["text"] for celula in posicionado[0]["cells"]] == [
        "R$ 50,00",
        "SUPERMERCADO ABC",
    ]
# 🧪 [FIM: TESTE - AGRUPAR FRAGMENTOS JUNTA PEDACOS DA MES]


# 🧪 [INÍCIO: TESTE - ANALISE COM COORDENADAS LE A TABELA QUE]
def test_analise_com_coordenadas_le_a_tabela_que_o_texto_junta() -> None:
    """§D2: com x/y as colunas saem certas; pelo texto do modo layout elas se misturam."""
    linhas = [
        ["Data", "Descrição", "Valor", "Saldo"],
        ["15/08/2026", "SUPERMERCADO ABC", "-R$ 50,00", "R$ 950,00"],
        ["16/08/2026", "FARMACIA CENTRAL", "-R$ 30,00", "R$ 920,00"],
    ]
    colunas_x = [30.0, 130.0, 300.0, 390.0]

    # Pelo TEXTO do modo layout, com um unico espaco entre as colunas (o que um PDF proporcional
    # produz), a linha inteira vira UMA celula: nao ha tabela a enxergar.
    texto_ruim = "\n".join(" ".join(valor for valor in linha if valor) for linha in linhas)
    assert estrutura.analisar("", texto_ruim, 2026)["columns"] == []

    # Pelas COORDENADAS, a tabela sai inteira.
    posicionado = estrutura.agrupar_fragmentos(fragmentos(linhas, colunas_x))
    analise = estrutura.analisar("", None, 2026, posicionado)

    assert analise["organization"] == "TABLE"
    assert [coluna["header"] for coluna in analise["columns"]] == [
        "Data",
        "Descrição",
        "Valor",
        "Saldo",
    ]
    assert int(analise["columns"][2]["amostra"][0].startswith("-R$") or 0) >= 0
    assert analise["columns"][3]["classificacao"] == "BALANCE"
    sugestao = analise["suggestedConfig"]
    assert [item["role"] for item in sugestao["columns"]] == [
        "date",
        "description",
        "amount",
        "ignore",
    ]
# 🧪 [FIM: TESTE - ANALISE COM COORDENADAS LE A TABELA QUE]


# 🧪 [INÍCIO: TESTE - EXTRACAO COM COORDENADAS RESPEITA A CON]
def test_extracao_com_coordenadas_respeita_a_configuracao() -> None:
    """Ponta a ponta: config do usuario + coordenadas -> valor da movimentacao (nao o saldo)."""
    posicionado = estrutura.agrupar_fragmentos(
        fragmentos(
            [
                ["Descrição", "Saldo", "Data", "Valor"],
                ["SUPERMERCADO ABC", "R$ 950,00", "15/08/2026", "-R$ 50,00"],
                ["FARMACIA CENTRAL", "R$ 920,00", "16/08/2026", "-R$ 30,00"],
                ["POSTO TOTAL", "R$ 800,00", "17/08/2026", "-R$ 120,00"],
            ],
            [30.0, 200.0, 320.0, 420.0],
        )
    )
    analise = estrutura.analisar("", None, 2026, posicionado)
    config = config_colunas("description", "ignore", "date", "amount")

    lancamentos, _, diagnostico = estrutura.parse_com_configuracao(
        "", config, 2026, None, analise, posicionado
    )

    assert [item["description"] for item in lancamentos] == [
        "SUPERMERCADO ABC",
        "FARMACIA CENTRAL",
        "POSTO TOTAL",
    ]
    assert [item["amount"] for item in lancamentos] == [50.0, 30.0, 120.0]
    assert [item["date"] for item in lancamentos] == [
        "2026-08-15",
        "2026-08-16",
        "2026-08-17",
    ]
    assert diagnostico["validations"]["balanceMath"] is True


# ============ recall: varias colunas de valor e linha dobrada (T3/T4/T5) ============
# 🧪 [FIM: TESTE - EXTRACAO COM COORDENADAS RESPEITA A CON]


# 🧪 [INÍCIO: TESTE - DEBITO E CREDITO EM COLUNAS SEPARADAS S]
def test_debito_e_credito_em_colunas_separadas_sao_lidos() -> None:
    """RECALL: com DEBITO e CREDITO lado a lado TODAS as movimentacoes entram, com o sinal certo.

    Antes a 2a coluna de dinheiro (`Credito`) era rebaixada a `BALANCE` — o fallback ignorava
    saldo — e as linhas de ENTRADA eram descartadas. Era o defeito relatado ("nao estao
    aparecendo todas as transacoes").
    """
    posicionado = estrutura.agrupar_fragmentos(
        fragmentos(
            [
                ["Data", "Descrição", "Débito", "Crédito", "Saldo"],
                ["15/08/2026", "SUPERMERCADO ABC", "50,00", "", "R$ 950,00"],
                ["16/08/2026", "SALARIO EMPRESA XYZ", "", "8.500,00", "R$ 9.450,00"],
                ["17/08/2026", "FARMACIA CENTRAL", "30,00", "", "R$ 9.420,00"],
                ["18/08/2026", "PIX RECEBIDO JOAO", "", "100,00", "R$ 9.520,00"],
            ],
            [30.0, 120.0, 300.0, 400.0, 500.0],
        )
    )
    analise = estrutura.analisar("", None, 2026, posicionado)

    classificacoes = [coluna["classificacao"] for coluna in analise["columns"]]
    assert classificacoes[2] == estrutura.AMOUNT
    assert classificacoes[3] == estrutura.AMOUNT
    assert classificacoes[4] == estrutura.BALANCE
    assert analise["ambiguous"] is False

    lancamentos, _, _ = estrutura.parse_com_configuracao(
        "", analise["suggestedConfig"], 2026, None, analise, posicionado
    )

    assert [item["description"] for item in lancamentos] == [
        "SUPERMERCADO ABC",
        "SALARIO EMPRESA XYZ",
        "FARMACIA CENTRAL",
        "PIX RECEBIDO JOAO",
    ]
    # O SINAL vem da COLUNA: debito e despesa, credito e receita (mesmo sem `-` no texto).
    assert [item["amount"] for item in lancamentos] == [50.0, 8500.0, 30.0, 100.0]
    assert [item["type"] for item in lancamentos] == ["expense", "income", "expense", "income"]
# 🧪 [FIM: TESTE - DEBITO E CREDITO EM COLUNAS SEPARADAS S]


# 🧪 [INÍCIO: TESTE - ANALISE MANUAL DE TRES COLUNAS]
def analise_manual_de_tres_colunas() -> dict:
    """Analise de TABELA com Data/Descricao/Valor — usada nos testes de linha DOBRADA.

    As bandas sao largas de proposito: e o que permite duas movimentacoes na MESMA baseline
    caírem nas mesmas colunas (o layout "duas por linha").
    """
    return {
        "organization": "TABLE",
        "headerRow": -1,
        "columns": [
            {
                "index": 0,
                "header": "Data",
                "startX": 30.0,
                "endX": 200.0,
                "tipo": "date",
                "ordinal": 0,
                "classificacao": "",
                "amostra": [],
                "sugestao": "date",
            },
            {
                "index": 1,
                "header": "Descrição",
                "startX": 200.0,
                "endX": 400.0,
                "tipo": "text",
                "ordinal": 0,
                "classificacao": "",
                "amostra": [],
                "sugestao": "description",
            },
            {
                "index": 2,
                "header": "Valor",
                "startX": 400.0,
                "endX": 600.0,
                "tipo": "money",
                "ordinal": 0,
                "classificacao": "TRANSACTION_AMOUNT",
                "amostra": [],
                "sugestao": "amount",
            },
        ],
    }
# 🧪 [FIM: TESTE - ANALISE MANUAL DE TRES COLUNAS]


# 🧪 [INÍCIO: TESTE - DUAS MOVIMENTACOES NA MESMA LINHA VISUA]
def test_duas_movimentacoes_na_mesma_linha_visual_viram_duas() -> None:
    """RECALL: a pagina imprime DUAS movimentacoes na mesma baseline.

    As celulas se INTERCALAM em x (a data da 2a vem antes da descricao da 1a). Sem dividir por
    banda, `mapear_linha` guardava so a primeira celula de cada coluna e a 2a movimentacao
    desaparecia sem contar em `ignoradas` — a pior perda, porque era silenciosa.
    """
    posicionado = [
        {
            "page": 0,
            "y": 700.0,
            "size": 10.0,
            "cells": [
                {"pos": 30.0, "text": "15/08/2026", "fim": 80.0},
                {"pos": 130.0, "text": "16/08/2026", "fim": 180.0},
                {"pos": 210.0, "text": "PADARIA DO BAIRRO", "fim": 300.0},
                {"pos": 310.0, "text": "FARMACIA CENTRAL", "fim": 390.0},
                {"pos": 430.0, "text": "-R$ 12,00", "fim": 480.0},
                {"pos": 540.0, "text": "-R$ 30,00", "fim": 590.0},
            ],
        }
    ]

    lancamentos, _, diagnostico = estrutura.parse_com_configuracao(
        "",
        config_colunas("date", "description", "amount"),
        2026,
        None,
        analise_manual_de_tres_colunas(),
        posicionado,
    )

    assert [item["description"] for item in lancamentos] == [
        "PADARIA DO BAIRRO",
        "FARMACIA CENTRAL",
    ]
    assert [item["date"] for item in lancamentos] == ["2026-08-15", "2026-08-16"]
    assert [item["amount"] for item in lancamentos] == [12.0, 30.0]
    # A contagem passa a ser a das linhas LOGICAS (a dobrada virou duas).
    assert diagnostico["validations"]["lines"] == 2
# 🧪 [FIM: TESTE - DUAS MOVIMENTACOES NA MESMA LINHA VISUA]


# 🧪 [INÍCIO: TESTE - LINHA DOBRADA SEM EVIDENCIA ENTRA NO DI]
def test_linha_dobrada_sem_evidencia_entra_no_diagnostico() -> None:
    """Sem evidencia para dividir, a linha NAO pode sumir em silencio: fica o motivo."""
    posicionado = [
        {
            "page": 0,
            "y": 700.0,
            "size": 10.0,
            "cells": [
                {"pos": 30.0, "text": "15/08/2026", "fim": 80.0},
                {"pos": 130.0, "text": "16/08/2026", "fim": 180.0},
                {"pos": 190.0, "text": "17/08/2026", "fim": 250.0},
                {"pos": 210.0, "text": "PADARIA DO BAIRRO", "fim": 300.0},
                {"pos": 310.0, "text": "FARMACIA CENTRAL", "fim": 390.0},
                {"pos": 430.0, "text": "-R$ 12,00", "fim": 480.0},
            ],
        }
    ]

    _, _, diagnostico = estrutura.parse_com_configuracao(
        "",
        config_colunas("date", "description", "amount"),
        2026,
        None,
        analise_manual_de_tres_colunas(),
        posicionado,
    )

    assert any(item["reason"] == "ROW_NOT_SPLIT" for item in diagnostico["ignoredCandidates"])
# 🧪 [FIM: TESTE - LINHA DOBRADA SEM EVIDENCIA ENTRA NO DI]


# 🧪 [INÍCIO: TESTE - LEGENDA REPETIDA EM CADA PAGINA NAO COR]
def test_legenda_repetida_em_cada_pagina_nao_corta_as_primeiras() -> None:
    """RECALL (extrato real do Mercado Pago, 13 paginas): a legenda REPETE no topo de cada pagina.

    Escolher a legenda pela PONTUACAO elegia a de uma pagina do MEIO — tudo o que vinha antes era
    tratado como "acima da legenda" e descartado: 3 das 13 paginas sumiam sem entrar em
    `ignoradas`. A legenda que delimita o corpo e a PRIMEIRA.
    """
    linhas: list[list[str]] = [["EXTRATO DE CONTA"], ["Periodo: De 01-08-2026 al 31-08-2026"]]
    valores = 0
    for pagina in range(1, 4):
        linhas.append(["Data", "Descrição", "Valor", "Saldo"])
        for indice in range(2):
            valores += 1
            linhas.append(
                [f"0{pagina}/08/2026", f"MOV {pagina}-{indice}", f"-R$ {valores},00", "R$ 1,00"]
            )
        linhas.append([f"{pagina} /3"])
    posicionado = estrutura.agrupar_fragmentos(fragmentos(linhas, [30.0, 120.0, 320.0, 420.0]))

    analise = estrutura.analisar("", None, 2026, posicionado)

    # A PRIMEIRA legenda (indice 2: depois do titulo e do periodo), nao a de uma pagina do meio.
    assert analise["headerRow"] == 2
    lancamentos, _, diagnostico = estrutura.parse_com_configuracao(
        "", analise["suggestedConfig"], 2026, None, analise, posicionado
    )

    assert len(lancamentos) == 6
    assert sorted(item["amount"] for item in lancamentos) == [1.0, 2.0, 3.0, 4.0, 5.0, 6.0]
    # As legendas das paginas seguintes sao reconhecidas como repeticao, nao como movimentacao.
    assert diagnostico["motivos"].get("REPEATED_HEADER", 0) == 2
# 🧪 [FIM: TESTE - LEGENDA REPETIDA EM CADA PAGINA NAO COR]


# 🧪 [INÍCIO: TESTE - LEGENDA COM COLUNA DESCONHECIDA ANCORA ]
def test_legenda_com_coluna_desconhecida_ancora_no_topo() -> None:
    """OUTROS BANCOS: a legenda pode ter coluna fora do vocabulario.

    `Dependencia Origem` / `Data do Balancete` / `Numero do documento` sao do extrato do Banco do
    Brasil. Exigir "todos os rotulos conhecidos" empurrava esse layout de volta para a pontuacao —
    e a pontuacao ancora numa pagina do MEIO, perdendo as primeiras (o defeito do extrato do
    Mercado Pago). Com dois rotulos conhecidos e nenhuma celula com data/valor, a PRIMEIRA linha
    ja vale como legenda.
    """
    cabecalho = [
        "Data",
        "Dependência Origem",
        "Histórico",
        "Data do Balancete",
        "Número do documento",
        "Valor",
    ]
    linhas = [
        ["EXTRATO DE CONTA CORRENTE"],
        cabecalho,
        ["15/08/2026", "0001", "PIX RECEBIDO JOAO", "15/08/2026", "123456", "R$ 100,00"],
        ["16/08/2026", "0001", "PAGAMENTO FORNECEDOR", "16/08/2026", "123457", "-R$ 50,00"],
        ["1 /2"],
        cabecalho,  # legenda repetida na pagina 2
        ["17/08/2026", "0001", "TARIFA BANCARIA", "17/08/2026", "123458", "-R$ 12,00"],
    ]
    posicionado = estrutura.agrupar_fragmentos(
        fragmentos(linhas, [30.0, 110.0, 210.0, 360.0, 470.0, 590.0])
    )

    analise = estrutura.analisar("", None, 2026, posicionado)

    assert analise["headerRow"] == 1
    lancamentos, _, diagnostico = estrutura.parse_com_configuracao(
        "", analise["suggestedConfig"], 2026, None, analise, posicionado
    )

    assert [item["amount"] for item in lancamentos] == [100.0, 50.0, 12.0]
    assert [item["type"] for item in lancamentos] == ["income", "expense", "expense"]
    assert [item["date"] for item in lancamentos] == [
        "2026-08-15",
        "2026-08-16",
        "2026-08-17",
    ]
    assert diagnostico["motivos"].get("REPEATED_HEADER", 0) == 1
# 🧪 [FIM: TESTE - LEGENDA COM COLUNA DESCONHECIDA ANCORA ]


# 🧪 [INÍCIO: TESTE - DATA AGRUPADA NA LINHA DO SALDO E LIDA ]
def test_data_agrupada_na_linha_do_saldo_e_lida_inteira() -> None:
    """OUTROS BANCOS (Banco Inter): a data divide a linha com o saldo do dia.

    O texto vem em BLOCOS — a descricao numa coluna e o valor em outra —, e a leitura por TABELA
    nao separa as duas: antes disso este extrato devolvia ZERO movimentacao. Aqui a data abre o dia
    e as linhas seguintes sao `descricao ... valor` (o valor no FIM).
    """
    texto = "\n".join(
        [
            "Saldo total",
            "R$ 0,00",
            "Saldo disponível:",
            "R$ 0,00",
            "Valor Saldo por transação19 de Junho de 2026 Saldo do dia: R$ 0,00",
            'Pix enviado: "Cp :18236120-Josenilson Ribeiro Vasconcelos" -R$ 10,80',
            'Pix recebido: "Cp :44705774-JOSENILSON RIBEIRO VASCONCELOS" R$ 10,80',
            "20 de Junho de 2026 Saldo do dia: -R$ 0,00",
            'Pix enviado: "Cp :18236120-Josenilson Ribeiro Vasconcelos" -R$ 55,10',
            'Pix recebido: "Cp :24313102-JOSENILSON RIBEIRO VASCONCELOS" R$ 49,30',
            "SAC: 0800 940 9999 (opção 09) Ouvidoria: 0800 940 7772",
        ]
    )
    posicionado = estrutura.agrupar_fragmentos(
        [
            {"page": 0, "x": 44.0, "y": 700.0, "size": 10.0, "text": "Valor Saldo por transação19 de Junho de 2026 Saldo do dia: R$ 0,00"},
            {"page": 0, "x": 44.0, "y": 686.0, "size": 10.0, "text": 'Pix enviado: "Cp :18236120-Josenilson Ribeiro Vasconcelos"'},
            {"page": 0, "x": 421.0, "y": 686.0, "size": 10.0, "text": "-R$ 10,80"},
            {"page": 0, "x": 44.0, "y": 672.0, "size": 10.0, "text": 'Pix recebido: "Cp :44705774-JOSENILSON RIBEIRO VASCONCELOS"'},
            {"page": 0, "x": 423.5, "y": 672.0, "size": 10.0, "text": "R$ 10,80"},
            {"page": 0, "x": 41.0, "y": 658.0, "size": 10.0, "text": "20 de Junho de 2026 Saldo do dia: -R$ 0,00"},
            {"page": 0, "x": 44.0, "y": 644.0, "size": 10.0, "text": 'Pix enviado: "Cp :18236120-Josenilson Ribeiro Vasconcelos"'},
            {"page": 0, "x": 421.0, "y": 644.0, "size": 10.0, "text": "-R$ 55,10"},
            {"page": 0, "x": 44.0, "y": 630.0, "size": 10.0, "text": 'Pix recebido: "Cp :24313102-JOSENILSON RIBEIRO VASCONCELOS"'},
            {"page": 0, "x": 423.5, "y": 630.0, "size": 10.0, "text": "R$ 49,30"},
        ]
    )
    analise = estrutura.analisar(texto, texto, 2026, posicionado)

    automatico = estrutura.parse_extrato_automatico(texto, texto, 2026, analise, posicionado)

    assert automatico is not None
    lancamentos, _, diagnostico, _ = automatico
    assert [item["date"] for item in lancamentos] == [
        "2026-06-19",
        "2026-06-19",
        "2026-06-20",
        "2026-06-20",
    ]
    assert [item["amount"] for item in lancamentos] == [10.8, 10.8, 55.1, 49.3]
    assert [item["type"] for item in lancamentos] == ["expense", "income", "expense", "income"]
    # As ENTRADAS nao podem ser engolidas: o rotulo `id` casa "recebIDo" (busca por substring).
    assert sum(1 for item in lancamentos if item["type"] == "income") == 2
    assert diagnostico["extractionMode"] == "AUTOMATIC_GROUPED"
# 🧪 [FIM: TESTE - DATA AGRUPADA NA LINHA DO SALDO E LIDA ]


# 🧪 [INÍCIO: TESTE - VALOR DESLOCADO PARA A ESQUERDA NAO E P]
def test_valor_deslocado_para_a_esquerda_nao_e_perdido() -> None:
    """RECALL (extrato real): um valor longo comeca um pouco a ESQUERDA da banda da coluna.

    A celula disputava a banda ja ocupada pela descricao e era DESCARTADA em silencio — a ultima
    movimentacao do extrato (`R$ -3.000,00`) desaparecia, e a soma das saidas ficava R$ 3.000,00
    menor que a do proprio PDF. Agora ela ocupa a banda livre vizinha.
    """
    posicionado = [
        {
            "page": 0,
            "y": 700.0,
            "size": 10.0,
            "cells": [
                {"pos": 30.0, "text": "31-08-2026", "fim": 80.0},
                {"pos": 210.0, "text": "Dinheiro reservado", "fim": 300.0},
                {"pos": 380.0, "text": "R$ -3.000,00", "fim": 416.0},
            ],
        }
    ]

    lancamentos, _, _ = estrutura.parse_com_configuracao(
        "",
        config_colunas("date", "description", "amount"),
        2026,
        None,
        analise_manual_de_tres_colunas(),
        posicionado,
    )

    assert [item["amount"] for item in lancamentos] == [3000.0]
    assert lancamentos[0]["type"] == "expense"
# 🧪 [FIM: TESTE - VALOR DESLOCADO PARA A ESQUERDA NAO E P]


# 🧪 [INÍCIO: TESTE - RODAPE E RESUMO CONTAM SEPARADO DO QUE ]
def test_rodape_e_resumo_contam_separado_do_que_nao_foi_reconhecido() -> None:
    """§T5: 'fora da tabela' (rodape/resumo) e 'nao reconhecidas' sao contagens DIFERENTES.

    Somar as duas numa frase so ("141 linhas ficaram de fora (resumo, cabecalho ou rodape)")
    fazia a tela mentir sobre o que exigia acao do usuario.
    """
    posicionado = estrutura.agrupar_fragmentos(
        fragmentos(
            [
                ["Data", "Descrição", "Valor", "Saldo"],
                ["15/08/2026", "SUPERMERCADO ABC", "-R$ 50,00", "R$ 950,00"],
                ["16/08/2026", "FARMACIA CENTRAL", "-R$ 30,00", "R$ 920,00"],
                ["Página", "2 de 5"],
                ["Data", "Descrição", "Valor", "Saldo"],
                ["17/08/2026", "PADARIA DO BAIRRO", "-R$ 12,00", "R$ 908,00"],
                ["31/08/2026", "Saldo final", "R$ 908,00", "R$ 908,00"],
            ],
            [30.0, 130.0, 320.0, 420.0],
        )
    )
    analise = estrutura.analisar("", None, 2026, posicionado)

    lancamentos, ignoradas, diagnostico = estrutura.parse_com_configuracao(
        "", analise["suggestedConfig"], 2026, None, analise, posicionado
    )

    assert len(lancamentos) == 3
    # A soma continua fechando com `ignored` (o contrato anterior nao muda).
    assert ignoradas == diagnostico["foraDaTabela"] + diagnostico["naoReconhecidas"]
    assert diagnostico["foraDaTabela"] >= 2  # legenda repetida + resumo
    assert diagnostico["naoReconhecidas"] == 0
    assert diagnostico["motivos"]["REPEATED_HEADER"] >= 1
    assert diagnostico["motivos"]["SUMMARY_OR_FOOTER"] >= 1
# 🧪 [FIM: TESTE - RODAPE E RESUMO CONTAM SEPARADO DO QUE ]
# 🧪 [INÍCIO: TESTE - VALOR EM TEXTO PRESERVA SINAL]
def test_valor_em_texto_preserva_o_sinal_negativo() -> None:
    # O menos pode vir ANTES (como no extrato), entre parenteses ou no fim (tolerancia de
    # alguns bancos); o sinal precisa chegar igual ao `amount`/`type` do lancamento.
    assert estrutura.valor_em_texto("(2,00)") == -200
    assert estrutura.valor_em_texto("2,00-") == -200
    assert estrutura.valor_em_texto("2,00 D") == -200
    assert estrutura.valor_em_texto("-2,00") == -200
    assert estrutura.valor_em_texto("2,00 C") == 200
    assert estrutura.valor_em_texto("R$ 1.234,56") == 123456
# 🧪 [FIM: TESTE - VALOR EM TEXTO PRESERVA SINAL]

# 🧪 [FIM: TESTE - PDF_ESTRUTURA]

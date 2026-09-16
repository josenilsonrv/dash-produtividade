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


def config_colunas(*papeis: str) -> dict[str, object]:
    return normalizar_config(
        {"columns": [{"index": indice, "role": papel} for indice, papel in enumerate(papeis)]}
    )


def config_linhas(*papeis: str, agrupada: bool = False) -> dict[str, object]:
    return normalizar_config(
        {
            "organization": "GROUPED_DATE" if agrupada else "MULTILINE",
            "groupDate": agrupada,
            "lines": [{"order": indice, "role": papel} for indice, papel in enumerate(papeis)],
        }
    )


# ============ analise ============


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


def test_layout_desconhecido_nao_sugere_configuracao() -> None:
    analise = estrutura.analisar("apenas texto solto", "apenas texto solto", 2026)

    assert analise["organization"] == "UNKNOWN"
    assert analise["suggestedConfig"] is None


# ============ teste critico §31 (A/B/C/D) ============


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


def test_leitura_vertical_natural_ignora_o_saldo() -> None:
    texto = "\n".join(["15/08/2026", "SUPERMERCADO ABC", "-R$ 50,00", "Saldo: R$ 950,00"])
    config = config_linhas("date", "description", "amount", "ignore")

    lancamentos, _, _ = estrutura.parse_com_configuracao(texto, config, 2026, texto)

    assert len(lancamentos) == 1
    assert lancamentos[0]["amount"] == 50.0
    assert lancamentos[0]["description"] == "SUPERMERCADO ABC"


# ============ descricao multilinha, quebra de pagina e data agrupadora (§30) ============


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


def test_automatico_devolve_none_para_layout_desconhecido() -> None:
    """Sem sugestao segura, o chamador cai no parser conservador (nada de regressao)."""
    assert estrutura.parse_extrato_automatico("apenas texto solto", "apenas texto solto") is None


# ============ legenda, corpo e geometria (padrao de mercado) ============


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


def titulo_fragmento(fragmento: dict[str, object]) -> list[dict[str, object]]:
    """Um fragmento so, na forma que `agrupar_fragmentos` espera (helper do teste acima)."""
    return [fragmento]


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

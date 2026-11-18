# 🧪 [INÍCIO: TESTE - PDF]
"""Testes da leitura de extrato em PDF: parser puro + endpoint de previa.

O endpoint NAO grava nada (quem grava e o `POST /api/imports`, com a deduplicacao): aqui
garantimos que o PDF vira lancamentos na forma esperada e que os casos ruins explicam o
motivo (arquivo ilegivel, sem lancamentos, workspace de outro dono).
"""
from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient

from backend.app.domain import pdf
from backend.app.routers import imports

EXTRATO = """\
Banco Exemplo S.A. - Extrato de conta corrente
Periodo: 01/09/2026 a 30/09/2026

04/09     MERCADO SAO JOSE           123,45 D
05/09/2026 SALARIO EMPRESA XYZ     8.500,00 C
06/09     PIX RECEBIDO CLIENTE       1.200,00
07/09     UBER VIAGEM                  -32,90
SALDO DO DIA                        3.100,00
Total de entradas                   9.700,00
"""


# ============ parser ============


# 🧪 [INÍCIO: TESTE - PARSE LINHAS LE EXTRATO BRASILEIRO]
def test_parse_linhas_le_extrato_brasileiro() -> None:
    lancamentos, ignoradas = pdf.parse_linhas(EXTRATO, ano_padrao=2026)

    assert [item["description"] for item in lancamentos] == [
        "MERCADO SAO JOSE",
        "SALARIO EMPRESA XYZ",
        "PIX RECEBIDO CLIENTE",
        "UBER VIAGEM",
    ]
    # Cabecalho, periodo, saldo e total nao viram lancamento.
    assert ignoradas >= 3
# 🧪 [FIM: TESTE - PARSE LINHAS LE EXTRATO BRASILEIRO]


# 🧪 [INÍCIO: TESTE - PARSE LINHAS DEFINE DATA VALOR E TIPO]
def test_parse_linhas_define_data_valor_e_tipo() -> None:
    lancamentos, _ = pdf.parse_linhas(EXTRATO, ano_padrao=2026)

    mercado = lancamentos[0]
    assert mercado["date"] == "2026-09-04"  # dia/mes sem ano usa o ano informado
    assert mercado["amount"] == 123.45
    assert mercado["type"] == "expense"  # marcador D

    salario = lancamentos[1]
    assert salario["date"] == "2026-09-05"  # ano explicito
    assert salario["amount"] == 8500.0
    assert salario["type"] == "income"  # marcador C

    pix = lancamentos[2]
    assert pix["type"] == "income"  # sem marcador: decide pela descricao ("pix recebido")

    uber = lancamentos[3]
    assert uber["amount"] == 32.9
    assert uber["type"] == "expense"  # sinal negativo
# 🧪 [FIM: TESTE - PARSE LINHAS DEFINE DATA VALOR E TIPO]


# 🧪 [INÍCIO: TESTE - PARSE LINHAS IGNORA SALDO E CABECALHO]
def test_parse_linhas_ignora_saldo_e_cabecalho() -> None:
    lancamentos, ignoradas = pdf.parse_linhas(
        "extrato de conta\nSALDO ANTERIOR 1.000,00\n10/09  PADARIA 25,00\n",
        ano_padrao=2026,
    )

    assert [item["description"] for item in lancamentos] == ["PADARIA"]
    assert ignoradas == 2
# 🧪 [FIM: TESTE - PARSE LINHAS IGNORA SALDO E CABECALHO]


# 🧪 [INÍCIO: TESTE - PARSE LINHAS IGNORA SALDO COM DATA MAS ]
def test_parse_linhas_ignora_saldo_com_data_mas_nao_o_comercio() -> None:
    """`SALDO DO DIA` (resumo) sai; `POSTO TOTAL` (comercio) fica — a ancora e no inicio."""
    lancamentos, ignoradas = pdf.parse_linhas(
        "04/09  SALDO DO DIA           3.100,00\n"
        "10/09  POSTO TOTAL 100,00\n"
        "11/09  TOTAL DE ENTRADAS      500,00\n",
        ano_padrao=2026,
    )

    assert [item["description"] for item in lancamentos] == ["POSTO TOTAL"]
    assert ignoradas == 2
# 🧪 [FIM: TESTE - PARSE LINHAS IGNORA SALDO COM DATA MAS ]


# 🧪 [INÍCIO: TESTE - PARSE LINHAS SEM ANO USA O ANO DE HOJE]
def test_parse_linhas_sem_ano_usa_o_ano_de_hoje() -> None:
    lancamentos, _ = pdf.parse_linhas("10/09  PADARIA 25,00")

    assert len(lancamentos) == 1
    assert lancamentos[0]["date"].endswith("-09-10")
# 🧪 [FIM: TESTE - PARSE LINHAS SEM ANO USA O ANO DE HOJE]


# 🧪 [INÍCIO: TESTE - PARSE LINHAS ACEITA VALOR COM PONTO DEC]
def test_parse_linhas_aceita_valor_com_ponto_decimal() -> None:
    lancamentos, _ = pdf.parse_linhas("11/09  ASSINATURA 29.90")

    assert lancamentos[0]["amount"] == 29.9


# ============ endpoint ============
# 🧪 [FIM: TESTE - PARSE LINHAS ACEITA VALOR COM PONTO DEC]


# 🧪 [INÍCIO: TESTE - ENDPOINT PDF DEVOLVE OS LANCAMENTOS]
def test_endpoint_pdf_devolve_os_lancamentos(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    client.post("/api/workspaces", json={"id": "wPDF", "name": "PDF", "type": "personal"})
    monkeypatch.setattr(imports, "extrair_texto", lambda _conteudo: EXTRATO)

    resposta = client.post(
        "/api/imports/pdf",
        data={"workspaceId": "wPDF"},
        files={"file": ("extrato.pdf", b"%PDF-1.4 conteudo", "application/pdf")},
    )

    assert resposta.status_code == 200, resposta.text
    corpo = resposta.json()
    assert corpo["fileName"] == "extrato.pdf"
    assert len(corpo["rows"]) == 4
    assert corpo["rows"][0]["description"] == "MERCADO SAO JOSE"
    assert corpo["ignored"] >= 3
    assert corpo["chars"] > 0
# 🧪 [FIM: TESTE - ENDPOINT PDF DEVOLVE OS LANCAMENTOS]


# 🧪 [INÍCIO: TESTE - ENDPOINT PDF RESPEITA O DONO DO WORKSPA]
def test_endpoint_pdf_respeita_o_dono_do_workspace(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    client.post(
        "/api/workspaces",
        json={"id": "wDoA", "name": "Do A", "type": "personal"},
        headers={"X-User-Id": "user-a"},
    )
    monkeypatch.setattr(imports, "extrair_texto", lambda _conteudo: EXTRATO)

    resposta = client.post(
        "/api/imports/pdf",
        data={"workspaceId": "wDoA"},
        files={"file": ("extrato.pdf", b"%PDF-1.4", "application/pdf")},
        headers={"X-User-Id": "user-b"},
    )

    assert resposta.status_code == 403, resposta.text
# 🧪 [FIM: TESTE - ENDPOINT PDF RESPEITA O DONO DO WORKSPA]


# 🧪 [INÍCIO: TESTE - ENDPOINT PDF SEM LANCAMENTOS EXPLICA O ]
def test_endpoint_pdf_sem_lancamentos_explica_o_motivo(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(imports, "extrair_texto", lambda _conteudo: "apenas texto solto")

    resposta = client.post(
        "/api/imports/pdf", files={"file": ("x.pdf", b"%PDF-1.4", "application/pdf")}
    )

    assert resposta.status_code == 422, resposta.text
    assert "OCR" in resposta.text
# 🧪 [FIM: TESTE - ENDPOINT PDF SEM LANCAMENTOS EXPLICA O ]


# 🧪 [INÍCIO: TESTE - ENDPOINT PDF ILEGIVEL RESPONDE 422]
def test_endpoint_pdf_ilegivel_responde_422(client: TestClient) -> None:
    """Bytes que nao sao PDF: mensagem clara em vez de erro cru (e o caso do scanner)."""
    resposta = client.post(
        "/api/imports/pdf", files={"file": ("scan.pdf", b"nao sou um pdf", "application/pdf")}
    )

    assert resposta.status_code == 422, resposta.text
    assert "OCR" in resposta.text



# ============ modo FATURA (§P3) ============

FATURA = """\
Fatura do cartao Nubank
Vencimento: 10/10/2026
Fechamento: 03/10/2026

04/09     MERCADO SAO JOSE           123,45
05/09     PAGAMENTO EFETUADO       1.000,00
06/09     PARCELA 03/10 TV SAMSUNG   250,00
07/08     FARMACIA CENTRAL            45,90
Limite disponivel                    5.000,00
Total desta fatura                   2.500,00
Encargos                                 0,00
"""
# 🧪 [FIM: TESTE - ENDPOINT PDF ILEGIVEL RESPONDE 422]


# 🧪 [INÍCIO: TESTE - PARSE LINHAS FATURA IGNORA O RESUMO E O]
def test_parse_linhas_fatura_ignora_o_resumo_e_o_pagamento() -> None:
    """Só as COMPRAS saem: Vencimento/Fechamento/Limite/Total/Encargos e PAGAMENTO são ignorados."""
    compras, ignoradas = pdf.parse_linhas_fatura(FATURA, ano_padrao=2026, card_id="card1")

    assert [item["description"] for item in compras] == [
        "MERCADO SAO JOSE",
        "TV SAMSUNG",
        "FARMACIA CENTRAL",
    ]
    # Fatura, Vencimento, Fechamento, PAGAMENTO, Limite, Total e Encargos.
    assert ignoradas >= 5
# 🧪 [FIM: TESTE - PARSE LINHAS FATURA IGNORA O RESUMO E O]


# 🧪 [INÍCIO: TESTE - PARSE LINHAS FATURA USA O ANO DO CICLO ]
def test_parse_linhas_fatura_usa_o_ano_do_ciclo_em_dd_mm() -> None:
    compras, _ = pdf.parse_linhas_fatura(FATURA, ano_padrao=2026, card_id="card1")

    assert compras[0]["date"] == "2026-09-04"
    # 07/08 do ciclo de 2026 — NÃO o ano corrente.
    assert compras[2]["date"] == "2026-08-07"
# 🧪 [FIM: TESTE - PARSE LINHAS FATURA USA O ANO DO CICLO ]


# 🧪 [INÍCIO: TESTE - PARSE LINHAS FATURA RECONHECE PARCELA]
def test_parse_linhas_fatura_reconhece_parcela() -> None:
    compras, _ = pdf.parse_linhas_fatura(FATURA, ano_padrao=2026, card_id="card1")
    parcela = compras[1]

    assert parcela["description"] == "TV SAMSUNG"  # o marcador sai da descrição
    assert parcela["installmentNumber"] == 3
    assert parcela["installmentTotal"] == 10
    # Grupo determinístico: cartão + descrição normalizada + total (mesmo nas faturas seguintes).
    assert parcela["installmentGroup"] == "card1|tv samsung|10"
# 🧪 [FIM: TESTE - PARSE LINHAS FATURA RECONHECE PARCELA]


# 🧪 [INÍCIO: TESTE - PARSE LINHAS FATURA SEM PARCELA NAO GAN]
def test_parse_linhas_fatura_sem_parcela_nao_ganha_campos() -> None:
    compras, _ = pdf.parse_linhas_fatura(FATURA, ano_padrao=2026, card_id="card1")

    assert "installmentNumber" not in compras[0]
    assert "installmentGroup" not in compras[0]


# ============ extracao configuravel (§3/§5/§12/§14) ============
# 🧪 [FIM: TESTE - PARSE LINHAS FATURA SEM PARCELA NAO GAN]


# 🧪 [INÍCIO: TESTE - TABELA]
def _tabela(cabecalhos: list[str], linhas: list[list[str]]) -> str:
    """Texto de LAYOUT alinhado em colunas (o que `extraction_mode="layout"` entrega)."""
    textos = [list(map(str, cabecalhos)), *[[str(valor) for valor in linha] for linha in linhas]]
    larguras = [
        max(len(linha[indice]) for linha in textos) + 4 for indice in range(len(cabecalhos))
    ]
    return "\n".join(
        "".join(valor.ljust(largura) for valor, largura in zip(linha, larguras)).rstrip()
        for linha in textos
    )


TABELA_COM_SALDO = _tabela(
    ["Data", "Descrição", "Valor", "Saldo"],
    [
        ["15/08/2026", "SUPERMERCADO ABC", "-R$ 50,00", "R$ 950,00"],
        ["16/08/2026", "FARMACIA CENTRAL", "-R$ 30,00", "R$ 920,00"],
        ["17/08/2026", "PIX RECEBIDO JOAO", "R$ 100,00", "R$ 1.020,00"],
    ],
)

CONFIG_VALOR_E_SALDO = {
    "organization": "TABLE",
    "mode": "columns",
    "columns": [
        {"index": 0, "role": "date", "header": "Data"},
        {"index": 1, "role": "description", "header": "Descrição"},
        {"index": 2, "role": "amount", "header": "Valor"},
        {"index": 3, "role": "ignore", "header": "Saldo"},
    ],
}
# 🧪 [FIM: TESTE - TABELA]


# 🧪 [INÍCIO: TESTE - PDF COM TABELA]
def _pdf_com_tabela(monkeypatch: pytest.MonkeyPatch, texto: str) -> None:
    monkeypatch.setattr(imports, "extrair_texto", lambda _conteudo: texto)
    monkeypatch.setattr(imports, "extrair_texto_layout", lambda _conteudo: texto)
# 🧪 [FIM: TESTE - PDF COM TABELA]


# 🧪 [INÍCIO: TESTE - ENDPOINT PDF ANALISAR DEVOLVE A ESTRUTU]
def test_endpoint_pdf_analisar_devolve_a_estrutura(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """§3/§6: a analise alimenta o configurador sem extrair nem gravar."""
    client.post("/api/workspaces", json={"id": "wAn", "name": "Analise", "type": "personal"})
    _pdf_com_tabela(monkeypatch, TABELA_COM_SALDO)

    resposta = client.post(
        "/api/imports/pdf/analisar",
        data={"workspaceId": "wAn", "anoPadrao": "2026"},
        files={"file": ("extrato.pdf", b"%PDF-1.4", "application/pdf")},
    )

    assert resposta.status_code == 200, resposta.text
    corpo = resposta.json()
    assert corpo["organization"] == "TABLE"
    assert corpo["suggestedConfig"]["columns"][3]["role"] == "ignore"
    assert corpo["signature"]
    assert corpo["sample"][0][1] == "SUPERMERCADO ABC"
    assert any("SALDO" in aviso for aviso in corpo["avisos"])
# 🧪 [FIM: TESTE - ENDPOINT PDF ANALISAR DEVOLVE A ESTRUTU]


# 🧪 [INÍCIO: TESTE - ENDPOINT PDF ANALISAR RESPEITA O DONO]
def test_endpoint_pdf_analisar_respeita_o_dono(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    client.post(
        "/api/workspaces",
        json={"id": "wAnDono", "name": "Dono", "type": "personal"},
        headers={"X-User-Id": "user-a"},
    )
    _pdf_com_tabela(monkeypatch, TABELA_COM_SALDO)

    resposta = client.post(
        "/api/imports/pdf/analisar",
        data={"workspaceId": "wAnDono"},
        files={"file": ("extrato.pdf", b"%PDF-1.4", "application/pdf")},
        headers={"X-User-Id": "user-b"},
    )

    assert resposta.status_code == 403, resposta.text
# 🧪 [FIM: TESTE - ENDPOINT PDF ANALISAR RESPEITA O DONO]


# 🧪 [INÍCIO: TESTE - FRAGMENTOS DE]
def _fragmentos_de(linhas: list[list[str]], colunas_x: list[float]) -> list[dict]:
    return [
        {"page": 0, "x": colunas_x[indice], "y": 700.0 - posicao * 14.0, "text": valor, "size": 10.0}
        for posicao, linha in enumerate(linhas)
        for indice, valor in enumerate(linha)
        if str(valor).strip()
    ]
# 🧪 [FIM: TESTE - FRAGMENTOS DE]


# 🧪 [INÍCIO: TESTE - ENDPOINT PDF USA AS COORDENADAS QUANDO ]
def test_endpoint_pdf_usa_as_coordenadas_quando_o_texto_junta_as_colunas(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """O texto do modo layout junta as colunas; as coordenadas (x/y) entregam a tabela certa."""
    client.post("/api/workspaces", json={"id": "wCoord", "name": "Coordenadas", "type": "personal"})
    linhas = [
        ["Data", "Descrição", "Valor", "Saldo"],
        ["15/08/2026", "SUPERMERCADO ABC", "-R$ 50,00", "R$ 950,00"],
        ["16/08/2026", "FARMACIA CENTRAL", "-R$ 30,00", "R$ 920,00"],
        ["17/08/2026", "PIX RECEBIDO JOAO", "R$ 100,00", "R$ 1.020,00"],
    ]
    # Texto SEM os separadores de coluna (o que um PDF proporcional produz no modo layout).
    texto_junto = "\n".join(" ".join(valor for valor in linha if valor) for linha in linhas)
    monkeypatch.setattr(imports, "extrair_texto", lambda _conteudo: texto_junto)
    monkeypatch.setattr(imports, "extrair_texto_layout", lambda _conteudo: texto_junto)
    monkeypatch.setattr(
        imports, "extrair_fragmentos", lambda _conteudo: _fragmentos_de(linhas, [30.0, 130.0, 300.0, 390.0])
    )

    analise = client.post(
        "/api/imports/pdf/analisar",
        data={"workspaceId": "wCoord", "anoPadrao": "2026"},
        files={"file": ("extrato.pdf", b"%PDF-1.4", "application/pdf")},
    ).json()

    assert [coluna["header"] for coluna in analise["columns"]] == [
        "Data",
        "Descrição",
        "Valor",
        "Saldo",
    ]
    assert analise["columns"][3]["sugestao"] == "ignore"

    previa = client.post(
        "/api/imports/pdf",
        data={"workspaceId": "wCoord", "anoPadrao": "2026"},
        files={"file": ("extrato.pdf", b"%PDF-1.4", "application/pdf")},
    ).json()

    assert [row["amount"] for row in previa["rows"]] == [50.0, 30.0, 100.0]
    assert [row["date"] for row in previa["rows"]] == [
        "2026-08-15",
        "2026-08-16",
        "2026-08-17",
    ]
# 🧪 [FIM: TESTE - ENDPOINT PDF USA AS COORDENADAS QUANDO ]


# 🧪 [INÍCIO: TESTE - ENDPOINT PDF AUTOMATICO NAO CONFUNDE SA]
def test_endpoint_pdf_automatico_nao_confunde_saldo_com_valor(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """§14: sem configuracao, o Valor continua sendo a movimentacao e o Saldo e ignorado."""
    client.post("/api/workspaces", json={"id": "wAuto", "name": "Auto", "type": "personal"})
    _pdf_com_tabela(monkeypatch, TABELA_COM_SALDO)

    resposta = client.post(
        "/api/imports/pdf",
        data={"workspaceId": "wAuto", "anoPadrao": "2026"},
        files={"file": ("extrato.pdf", b"%PDF-1.4", "application/pdf")},
    )

    assert resposta.status_code == 200, resposta.text
    corpo = resposta.json()
    assert [row["amount"] for row in corpo["rows"]] == [50.0, 30.0, 100.0]
    assert [row["type"] for row in corpo["rows"]] == ["expense", "expense", "income"]
    assert corpo["extractionMode"] == "AUTOMATIC"
# 🧪 [FIM: TESTE - ENDPOINT PDF AUTOMATICO NAO CONFUNDE SA]


# 🧪 [INÍCIO: TESTE - ENDPOINT PDF SEPARA AS CONTAGENS DO QUE]
def test_endpoint_pdf_separa_as_contagens_do_que_ficou_de_fora(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """§T5: a resposta mantem `ignored` (SOMA) e ganha o detalhe por SIGNIFICADO.

    A tela podia dizer "141 linhas ficaram de fora (resumo, cabecalho ou rodape)" misturando
    rodape de verdade com movimentacao nao reconhecida. Agora a resposta separa as duas.
    """
    client.post("/api/workspaces", json={"id": "wFora", "name": "Fora", "type": "personal"})
    linhas = [
        ["Data", "Descrição", "Valor", "Saldo"],
        ["15/08/2026", "SUPERMERCADO ABC", "-R$ 50,00", "R$ 950,00"],
        ["16/08/2026", "FARMACIA CENTRAL", "-R$ 30,00", "R$ 920,00"],
        ["Página", "2 de 5"],
        ["Data", "Descrição", "Valor", "Saldo"],
        ["17/08/2026", "PADARIA DO BAIRRO", "-R$ 12,00", "R$ 908,00"],
        ["31/08/2026", "Saldo final", "R$ 908,00", "R$ 908,00"],
    ]
    texto_junto = "\n".join(" ".join(valor for valor in linha if valor) for linha in linhas)
    monkeypatch.setattr(imports, "extrair_texto", lambda _conteudo: texto_junto)
    monkeypatch.setattr(imports, "extrair_texto_layout", lambda _conteudo: texto_junto)
    monkeypatch.setattr(
        imports,
        "extrair_fragmentos",
        lambda _conteudo: _fragmentos_de(linhas, [30.0, 130.0, 320.0, 420.0]),
    )

    resposta = client.post(
        "/api/imports/pdf",
        data={"workspaceId": "wFora", "anoPadrao": "2026"},
        files={"file": ("extrato.pdf", b"%PDF-1.4", "application/pdf")},
    )

    assert resposta.status_code == 200, resposta.text
    corpo = resposta.json()
    assert len(corpo["rows"]) == 3
    assert corpo["ignored"] == corpo["foraDaTabela"] + corpo["naoReconhecidas"]
    assert corpo["foraDaTabela"] >= 2  # legenda repetida + rodape/resumo
    assert corpo["naoReconhecidas"] == 0
    assert corpo["motivos"]["REPEATED_HEADER"] >= 1
# 🧪 [FIM: TESTE - ENDPOINT PDF SEPARA AS CONTAGENS DO QUE]


# 🧪 [INÍCIO: TESTE - ENDPOINT PDF CONFIGURACAO TEM PRIORIDAD]
def test_endpoint_pdf_configuracao_tem_prioridade(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """§12: o que o usuario marcou como VALOR manda, mesmo com o saldo na ultima coluna."""
    client.post("/api/workspaces", json={"id": "wCfg", "name": "Config", "type": "personal"})
    _pdf_com_tabela(monkeypatch, TABELA_COM_SALDO)

    resposta = client.post(
        "/api/imports/pdf",
        data={
            "workspaceId": "wCfg",
            "anoPadrao": "2026",
            "config": json.dumps(CONFIG_VALOR_E_SALDO),
        },
        files={"file": ("extrato.pdf", b"%PDF-1.4", "application/pdf")},
    )

    assert resposta.status_code == 200, resposta.text
    corpo = resposta.json()
    assert [row["amount"] for row in corpo["rows"]] == [50.0, 30.0, 100.0]
    assert corpo["rows"][0]["date"] == "2026-08-15"
    assert corpo["extractionMode"] == "USER_CONFIGURED"
    assert corpo["diagnostics"]["validations"]["balanceMath"] is True
    assert corpo["confidence"] == "high"
# 🧪 [FIM: TESTE - ENDPOINT PDF CONFIGURACAO TEM PRIORIDAD]


# 🧪 [INÍCIO: TESTE - ENDPOINT PDF CONFIGURACAO INVALIDA RESP]
def test_endpoint_pdf_configuracao_invalida_responde_422(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    _pdf_com_tabela(monkeypatch, TABELA_COM_SALDO)
    invalida = {
        "columns": [
            {"index": 0, "role": "date"},
            {"index": 1, "role": "date"},
            {"index": 2, "role": "amount"},
        ]
    }

    resposta = client.post(
        "/api/imports/pdf",
        data={"config": json.dumps(invalida)},
        files={"file": ("extrato.pdf", b"%PDF-1.4", "application/pdf")},
    )

    assert resposta.status_code == 422, resposta.text
    assert "DATA" in resposta.text

    client.post("/api/workspaces", json={"id": "wFat", "name": "Fat", "type": "personal"})
    monkeypatch.setattr(imports, "extrair_texto", lambda _conteudo: FATURA)

    resposta = client.post(
        "/api/imports/pdf",
        data={"workspaceId": "wFat", "modo": "fatura", "anoPadrao": "2026", "cardId": "card1"},
        files={"file": ("fatura.pdf", b"%PDF-1.4 conteudo", "application/pdf")},
    )

    assert resposta.status_code == 200, resposta.text
    corpo = resposta.json()
    assert [row["description"] for row in corpo["rows"]] == [
        "MERCADO SAO JOSE",
        "TV SAMSUNG",
        "FARMACIA CENTRAL",
    ]
    assert corpo["rows"][1]["installmentNumber"] == 3
    assert corpo["ignored"] >= 5
# 🧪 [FIM: TESTE - ENDPOINT PDF CONFIGURACAO INVALIDA RESP]
# 🧪 [INÍCIO: TESTE - PDF SINAL NEGATIVO]
def test_parse_linhas_preserva_o_sinal_negativo_do_extrato() -> None:
    texto = "\n".join(
        [
            "15/01/2026 PIX ENVIADO (2,00)",
            "15/01/2026 TARIFA 3,50-",
            "15/01/2026 PIX RECEBIDO 2,00 C",
            "15/01/2026 PIX ENVIADO -4,25",
            "15/01/2026 COMPRA 5,00 D",
        ]
    )

    lancamentos, ignoradas = pdf.parse_linhas(texto, ano_padrao=2026)

    assert ignoradas == 0
    assert [(item["amount"], item["type"]) for item in lancamentos] == [
        (2.0, "expense"),
        (3.5, "expense"),
        (2.0, "income"),
        (4.25, "expense"),
        (5.0, "expense"),
    ]
# 🧪 [FIM: TESTE - PDF SINAL NEGATIVO]

# 🧪 [FIM: TESTE - PDF]

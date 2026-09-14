"""Testes da leitura de extrato em PDF: parser puro + endpoint de previa.

O endpoint NAO grava nada (quem grava e o `POST /api/imports`, com a deduplicacao): aqui
garantimos que o PDF vira lancamentos na forma esperada e que os casos ruins explicam o
motivo (arquivo ilegivel, sem lancamentos, workspace de outro dono).
"""
from __future__ import annotations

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


def test_parse_linhas_ignora_saldo_e_cabecalho() -> None:
    lancamentos, ignoradas = pdf.parse_linhas(
        "extrato de conta\nSALDO ANTERIOR 1.000,00\n10/09  PADARIA 25,00\n",
        ano_padrao=2026,
    )

    assert [item["description"] for item in lancamentos] == ["PADARIA"]
    assert ignoradas == 2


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


def test_parse_linhas_sem_ano_usa_o_ano_de_hoje() -> None:
    lancamentos, _ = pdf.parse_linhas("10/09  PADARIA 25,00")

    assert len(lancamentos) == 1
    assert lancamentos[0]["date"].endswith("-09-10")


def test_parse_linhas_aceita_valor_com_ponto_decimal() -> None:
    lancamentos, _ = pdf.parse_linhas("11/09  ASSINATURA 29.90")

    assert lancamentos[0]["amount"] == 29.9


# ============ endpoint ============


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


def test_endpoint_pdf_sem_lancamentos_explica_o_motivo(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(imports, "extrair_texto", lambda _conteudo: "apenas texto solto")

    resposta = client.post(
        "/api/imports/pdf", files={"file": ("x.pdf", b"%PDF-1.4", "application/pdf")}
    )

    assert resposta.status_code == 422, resposta.text
    assert "OCR" in resposta.text


def test_endpoint_pdf_ilegivel_responde_422(client: TestClient) -> None:
    """Bytes que nao sao PDF: mensagem clara em vez de erro cru (e o caso do scanner)."""
    resposta = client.post(
        "/api/imports/pdf", files={"file": ("scan.pdf", b"nao sou um pdf", "application/pdf")}
    )

    assert resposta.status_code == 422, resposta.text
    assert "OCR" in resposta.text

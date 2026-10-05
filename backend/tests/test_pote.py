# 🧪 [INÍCIO: TESTE - POTE]
"""DETECTOR de movimentacao de pote no TEXTO do extrato (Fase 1 do plano de lacunas).

As frases sao LITERAIS dos extratos reais do Mercado Pago (agosto/setembro/outubro) — o mesmo
formato que o `preview_pdf` recebe. O aporte SAI do saldo (valor negativo) e o resgate VOLTA
(valor positivo); o verbo e' sempre o mesmo para a mesma direcao.
"""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from backend.app.domain.pote import (
    DIRECAO_APORTE,
    DIRECAO_RESGATE,
    NOMES_DE_POTE_CONHECIDOS,
    VERBOS_DE_POTE,
    aviso_de_movimentacoes_de_pote,
    classificar,
    direcao_da_descricao,
    id_da_operacao,
    movimentacoes_de_pote,
    nome_do_pote,
    resumo_das_movimentacoes_de_pote,
)


# 🧪 [INÍCIO: TESTE - POTE - DIRECAO POR VERBO]
def test_verbos_de_aporte() -> None:
    """Os tres verbos de APORTE (saldo -> pote) — os valores reais vinham NEGATIVOS."""
    assert direcao_da_descricao("Dinheiro reservado 0- Etapa 1  174363389997") == DIRECAO_APORTE
    assert direcao_da_descricao("Reserva por gastos 5- Reserva  181855025088") == DIRECAO_APORTE
    assert direcao_da_descricao("Reserva programada 4- Curtição  176612234569") == DIRECAO_APORTE


def test_verbo_de_resgate() -> None:
    """O verbo de RESGATE (pote -> saldo) — os valores reais vinham POSITIVOS."""
    assert direcao_da_descricao("Dinheiro retirado 5- Reserva  177996952094") == DIRECAO_RESGATE
    assert direcao_da_descricao("Dinheiro retirado 0- Etapa 1  177222524029") == DIRECAO_RESGATE
    assert direcao_da_descricao("Dinheiro retirado Etapa 2  177589981311") == DIRECAO_RESGATE
# 🧪 [FIM: TESTE - POTE - DIRECAO POR VERBO]


# 🧪 [INÍCIO: TESTE - POTE - NAO E POTE]
def test_pagamento_comum_nao_e_pote() -> None:
    """Linhas comuns do extrato NAO sao movimentacao de pote."""
    assert direcao_da_descricao("Pagamento Deepseerwea  180848409795") is None
    assert direcao_da_descricao("Pagamento com Pix  Panificadora 3 Flores Ltda") is None
    assert direcao_da_descricao("Pix enviado Jose Vanildo Vidal") is None
    assert classificar("Data Descrição ID da operação Valor Saldo") is None
    # "reserva" no MEIO de uma frase de outra natureza nao abre a linha -> nao conta.
    assert direcao_da_descricao("Pagamento Reserva por gastos extra") is None
# 🧪 [FIM: TESTE - POTE - NAO E POTE]


# 🧪 [INÍCIO: TESTE - POTE - NOME DO POTE]
def test_nome_do_pote_com_e_sem_indice() -> None:
    """O nome do cofrinho e' lido; o indice de 1-2 digitos entra, o ID da operacao NAO."""
    assert nome_do_pote("Dinheiro retirado 4- Curtição  176815996109") == "Curtição"
    assert nome_do_pote("Dinheiro retirado 5- Reserva  177996952094") == "Reserva"
    assert nome_do_pote("Dinheiro retirado Etapa 2  177589981311") == "Etapa 2"
    assert nome_do_pote("Dinheiro reservado Reserva 1  176598012102") == "Reserva 1"
    # O ID da operacao (9-12 digitos) nunca vira parte do nome.
    assert nome_do_pote("Reserva por gastos 5- Reserva  181029989705") == "Reserva"


def test_nome_vazio_quando_a_linha_quebrou() -> None:
    """A descricao pode quebrar antes do nome: devolve vazio, sem inventar."""
    assert nome_do_pote("Reserva por gastos 5-") == ""
    assert direcao_da_descricao("Reserva por gastos 5-") == DIRECAO_APORTE
# 🧪 [FIM: TESTE - POTE - NOME DO POTE]


# 🧪 [INÍCIO: TESTE - POTE - RESUMO E AVISO]
TEXTO_REAL = """1/2
EXTRATO DE CONTA
Saldo inicial: R$ 13,74
DETALHE DOS MOVIMENTOS
Data Descrição ID da operação Valor Saldo
01-10-2026 Pagamento Deepseerwea 180848409795 R$ -11,36 R$ 2,38
01-10-2026 Reserva por gastos 5- Reserva 181855025088 R$ -1,00 R$ 1,38
02-10-2026 Dinheiro retirado 4- Curtição 180932853109 R$ 12,00 R$ 13,38
02-10-2026 Pagamento Deepseerwea 181939255370 R$ -11,43 R$ 1,95
02-10-2026 Dinheiro retirado 5- Reserva 180989938973 R$ 3,00 R$ 11,95
02-10-2026 Dinheiro retirado 0- Etapa 1 182037372502 R$ 12,00 R$ 12,52
02-10-2026 Reserva por gastos 5- Reserva 181029989705 R$ -1,00 R$ 0,09
Saldo final: R$ 0,09
"""


def test_resumo_do_texto_real() -> None:
    """Conta aportes/resgates e junta os nomes dos potes do extrato de outubro."""
    resumo = resumo_das_movimentacoes_de_pote(TEXTO_REAL)
    assert resumo["total"] == 5
    assert resumo["aportes"] == 2  # duas "Reserva por gastos"
    assert resumo["resgates"] == 3  # Curtição, Reserva, Etapa 1
    assert resumo["potes"] == ["Curtição", "Etapa 1", "Reserva"]


def test_aviso_do_texto_real() -> None:
    """O aviso resume a contagem e cita os potes; nao bloqueia, so' orienta."""
    aviso = aviso_de_movimentacoes_de_pote(TEXTO_REAL)
    assert aviso is not None
    assert "Movimentacao de pote detectada (5)" in aviso
    assert "2 aporte(s)" in aviso
    assert "3 resgate(s)" in aviso
    assert "Reserva" in aviso


def test_texto_sem_pote_nao_avisa() -> None:
    """Sem movimentacao de pote, nao ha lista nem aviso."""
    sem_pote = "01-10-2026 Pagamento Deepseerwea 180848409795 R$ -11,36 R$ 2,38"
    assert movimentacoes_de_pote(sem_pote) == []
    assert aviso_de_movimentacoes_de_pote(sem_pote) is None
    assert resumo_das_movimentacoes_de_pote("") == {
        "total": 0,
        "aportes": 0,
        "resgates": 0,
        "potes": [],
    }
# 🧪 [FIM: TESTE - POTE - RESUMO E AVISO]


# 🧪 [INÍCIO: TESTE - POTE - TABELA UNICA DE SINONIMOS]
def test_tabela_unica_de_sinonimos() -> None:
    """Fase 4: `VERBOS_DE_POTE` e' a fonte UNICA — todo verbo mapeia para uma direcao valida.

    Quem quiser ensinar um verbo novo (outro cofrinho/provedor) mexe SO' nessa tabela; nenhuma
    outra parte do codigo repete a lista de verbos.
    """
    assert set(VERBOS_DE_POTE.values()) <= {DIRECAO_APORTE, DIRECAO_RESGATE}
    assert VERBOS_DE_POTE["dinheiro reservado"] == DIRECAO_APORTE
    assert VERBOS_DE_POTE["reserva por gastos"] == DIRECAO_APORTE
    assert VERBOS_DE_POTE["reserva programada"] == DIRECAO_APORTE
    assert VERBOS_DE_POTE["dinheiro retirado"] == DIRECAO_RESGATE
    # Os cofrinhos que aparecem nos extratos reais estao catalogados (nome livre, o set e' dica).
    assert {"reserva", "curticao", "etapa", "ferrari"} <= NOMES_DE_POTE_CONHECIDOS
# 🧪 [FIM: TESTE - POTE - TABELA UNICA DE SINONIMOS]


# 🧪 [INÍCIO: TESTE - POTE - ID DA OPERACAO]
def test_id_da_operacao_do_extrato() -> None:
    """Fase 6: o `externalId` (dedup) e' o "ID da operacao" de 9-14 digitos da linha do extrato."""
    assert (
        id_da_operacao("01-10-2026 Reserva por gastos 5- Reserva 181855025088 R$ -1,00 R$ 1,38")
        == "181855025088"
    )
    assert id_da_operacao("01-10-2026 Pagamento Deepseerwea 180848409795 R$ -11,36") == "180848409795"
    # Sem id (linha sem a coluna, ou numero curto demais) -> vazio, sem inventar.
    assert id_da_operacao("02-10-2026 Dinheiro retirado 4- Curtição") == ""
    assert id_da_operacao("Reserva 1 com valor 12") == ""
# 🧪 [FIM: TESTE - POTE - ID DA OPERACAO]


# 🧪 [INÍCIO: TESTE - POTE - HINT NO PREVIEW PDF]
def test_preview_pdf_avisa_movimentacao_de_pote(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """O `POST /api/imports/pdf` (extrato) anexa o hint de pote em `avisos` (Fase 1)."""
    from backend.app.routers import imports as router_imports

    client.post("/api/workspaces", json={"id": "wPote", "name": "Pote", "type": "personal"})
    texto = (
        "01-10-2026 Pagamento Deepseerwea 11,36 D\n"
        "01-10-2026 Reserva por gastos 5- Reserva 1,00 D\n"
        "02-10-2026 Dinheiro retirado 4- Curtição 12,00 C\n"
    )
    # Mesmo truque do `test_pdf.py`: injeta o TEXTO no lugar da leitura do `pypdf`.
    monkeypatch.setattr(router_imports, "extrair_texto", lambda _conteudo: texto)
    monkeypatch.setattr(router_imports, "extrair_texto_layout", lambda _conteudo: texto)

    resposta = client.post(
        "/api/imports/pdf",
        data={"workspaceId": "wPote", "anoPadrao": "2026"},
        files={"file": ("extrato.pdf", b"%PDF-1.4", "application/pdf")},
    )

    assert resposta.status_code == 200, resposta.text
    avisos = resposta.json()["avisos"]
    assert any("Movimentacao de pote detectada (2)" in aviso for aviso in avisos)
# 🧪 [FIM: TESTE - POTE - HINT NO PREVIEW PDF]
# 🧪 [FIM: TESTE - POTE]

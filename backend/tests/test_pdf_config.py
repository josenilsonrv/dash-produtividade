# 🧪 [INÍCIO: TESTE - PDF_CONFIG]
"""Testes do MODELO de extracao do PDF (configuracao da estrutura).

O modelo e a RECEITA DE LEITURA (coleta); o MOLDE (`ingest.normalizar`) nao e tocado por ele
(plano `unificacao-importacao` §12). Aqui garantimos validacao, assinatura e a resolucao da
configuracao salva contra as colunas detectadas (§11/§19).
"""
from __future__ import annotations

import pytest

from backend.app.domain import pdf_config as config


def _colunas(*papeis: str) -> list[dict[str, object]]:
    return [{"index": indice, "role": papel, "header": ""} for indice, papel in enumerate(papeis)]


def test_normaliza_papeis_modo_e_organizacao() -> None:
    normalizada = config.normalizar_config(
        {"organization": "table", "columns": _colunas("date", "description", "amount", "ignore")}
    )

    assert normalizada["organization"] == config.ORG_TABLE
    assert normalizada["mode"] == config.MODE_COLUMNS
    assert normalizada["version"] == config.VERSAO


def test_modo_lines_e_inferido_quando_ha_elementos() -> None:
    normalizada = config.normalizar_config(
        {
            "organization": "multiline",
            "lines": [
                {"order": 0, "role": "date"},
                {"order": 1, "role": "description"},
                {"order": 2, "role": "amount"},
            ],
        }
    )

    assert normalizada["mode"] == config.MODE_LINES
    assert normalizada["organization"] == config.ORG_MULTILINE


def test_exige_exatamente_uma_data() -> None:
    with pytest.raises(config.ConfiguracaoInvalida):
        config.normalizar_config(
            {"columns": _colunas("date", "date", "description", "amount")}
        )


def test_exige_valor_da_movimentacao() -> None:
    with pytest.raises(config.ConfiguracaoInvalida):
        config.normalizar_config({"columns": _colunas("date", "description", "ignore")})


def test_exige_descricao() -> None:
    with pytest.raises(config.ConfiguracaoInvalida):
        config.normalizar_config({"columns": _colunas("date", "amount", "ignore")})


def test_papel_desconhecido_e_recusado() -> None:
    with pytest.raises(config.ConfiguracaoInvalida):
        config.normalizar_config({"columns": _colunas("date", "descricao", "amount")})


def test_configuracao_vazia_e_recusada() -> None:
    with pytest.raises(config.ConfiguracaoInvalida):
        config.normalizar_config({})
    with pytest.raises(config.ConfiguracaoInvalida):
        config.normalizar_config("nao e dict")


def test_user_marked_ignore_nao_vira_campo() -> None:
    """IGNORAR existe para excluir saldo/ID: o contrato final tem so date/description/amount."""
    normalizada = config.normalizar_config(
        {"columns": _colunas("date", "description", "ignore", "amount", "ignore")}
    )

    papeis = [item["role"] for item in normalizada["columns"]]
    assert papeis.count(config.ROLE_IGNORE) == 2
    assert papeis.count(config.ROLE_AMOUNT) == 1


def test_assinatura_e_estavel_e_ignora_posicao() -> None:
    """§18/§19: a assinatura vem de organizacao + cabecalhos + tipos, nao da posicao."""
    uma = config.assinatura_do_documento(
        config.ORG_TABLE, ["Data", "Descrição", "Valor"], ["date", "text", "money"]
    )
    outra = config.assinatura_do_documento(
        config.ORG_TABLE, ["Data", "Descrição", "Valor"], ["date", "text", "money"]
    )
    assert uma == outra
    assert uma != config.assinatura_do_documento(
        config.ORG_TABLE, ["Data", "Saldo"], ["date", "money"]
    )


def test_assinatura_ignora_acento_e_caixa() -> None:
    sem_acento = config.assinatura_do_documento(config.ORG_TABLE, ["descricao", "valor"])
    com_acento = config.assinatura_do_documento(config.ORG_TABLE, ["Descrição", "Valor"])
    assert sem_acento == com_acento


# ============ resolucao do modelo salvo (reuso, §19) ============


def _detectadas(*cabecalhos: str) -> list[dict[str, object]]:
    return [
        {"index": indice, "header": cabecalho, "tipo": "text"}
        for indice, cabecalho in enumerate(cabecalhos)
    ]


def test_resolve_por_cabecalho_nao_por_posicao() -> None:
    """A posicao pode mudar entre extratos: o cabecalho continua resolvendo o papel (§11)."""
    salva = config.normalizar_config(
        {
            "columns": [
                {"index": 0, "role": "date", "header": "Data"},
                {"index": 1, "role": "description", "header": "Descrição"},
                {"index": 3, "role": "amount", "header": "Valor"},
                {"index": 4, "role": "ignore", "header": "Saldo"},
            ]
        }
    )

    # O mesmo extrato, mas com as colunas deslocadas (uma coluna nova no inicio).
    detectadas = _detectadas("Agência", "Data", "Descrição", "Valor", "Saldo")
    mapa = config.resolver_config(detectadas, salva)

    assert mapa["date"] == [1]
    assert mapa["description"] == [2]
    assert mapa["amount"] == [3]
    assert mapa["ignore"] == [4]


def test_resolve_por_posicao_quando_nao_ha_cabecalho() -> None:
    salva = config.normalizar_config(
        {
            "columns": [
                {"index": 0, "role": "date"},
                {"index": 1, "role": "description"},
                {"index": 3, "role": "amount"},
            ]
        }
    )

    mapa = config.resolver_config([{"index": indice} for indice in range(5)], salva)

    assert mapa["date"] == [0]
    assert mapa["amount"] == [3]


def test_resolve_por_tipo_e_ordinal() -> None:
    """Sem cabecalho (ou com rotulo diferente), a 1a coluna de dinheiro continua sendo o VALOR."""
    salva = config.normalizar_config(
        {
            "columns": [
                {"index": 0, "role": "date", "header": "Col A", "tipo": "date", "ordinal": 0},
                {"index": 1, "role": "description", "header": "Col B"},
                {"index": 3, "role": "amount", "header": "Col C", "tipo": "money", "ordinal": 0},
                {"index": 4, "role": "ignore", "header": "Col D", "tipo": "money", "ordinal": 1},
            ]
        }
    )
    detectadas = [
        {"index": 0, "header": "Histórico", "tipo": "text", "ordinal": 0},
        {"index": 1, "header": "Data", "tipo": "date", "ordinal": 0},
        {"index": 2, "header": "Detalhe", "tipo": "text", "ordinal": 1},
        {"index": 3, "header": "", "tipo": "money", "ordinal": 1},
        {"index": 4, "header": "", "tipo": "money", "ordinal": 0},
    ]

    mapa = config.resolver_config(detectadas, salva)

    assert mapa["amount"] == [4]
    assert mapa["ignore"] == [3]


def test_modelo_incompativel_nao_inventa_papeis() -> None:
    """§19: sem casar nada, a resolucao NAO devolve posicao arbitraria para o valor."""
    salva = config.normalizar_config(
        {"columns": [{"index": 9, "role": "date"}, {"index": 8, "role": "description"}, {"index": 7, "role": "amount"}]}
    )

    mapa = config.resolver_config([{"index": indice} for indice in range(3)], salva)

    assert mapa["amount"] == []
    assert mapa["date"] == []
# 🧪 [FIM: TESTE - PDF_CONFIG]

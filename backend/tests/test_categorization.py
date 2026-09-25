# 🧪 [INÍCIO: TESTE - CATEGORIZATION]
"""Categorizacao persistente (§45): matching puro e contrato canonico MP <-> Open Finance.

Sem banco e sem rede: testa o que decide a categorizacao (fatores de contraparte e a
regra aprendida) e garante que os DOIS provedores produzem o mesmo formato — o que faz
uma regra aprendida no Mercado Pago valer no Open Finance.
"""
from __future__ import annotations

from backend.app.domain import categorization, mercadopago, naming, openfinance
from backend.app.domain.seed import SEED_CATEGORY_KEYWORDS

CATEGORIAS = [
    {"id": "c1", "name": "Transporte", "type": "expense"},
    {"id": "c2", "name": "Alimentação", "type": "expense"},
    {"id": "c3", "name": "Salário", "type": "income"},
]


# 🧪 [INÍCIO: TESTE - REGRA]
def _regra(**overrides: object) -> dict[str, object]:
    base = {
        "kind": "merchant",
        "pattern": "Uber do Brasil",
        "matchKey": "uber do brasil",
        "aliases": [],
        "categoryId": "c1",
        "type": "expense",
        "source": "",
        "active": True,
    }
    base.update(overrides)
    return base
# 🧪 [FIM: TESTE - REGRA]


# 🧪 [INÍCIO: TESTE - FATOR]
def _fator(kind: str, nome: str, source: str = "mercadopago") -> dict[str, str]:
    return {"kind": kind, "name": nome, "source": source, "confidence": "high"}


# ============ contrato canonico (MP e OF) ============
# 🧪 [FIM: TESTE - FATOR]


# 🧪 [INÍCIO: TESTE - TEST CONTRATO CANONICO TEM O MESMO FORMATO N]
def test_contrato_canonico_tem_o_mesmo_formato_nos_dois_provedores() -> None:
    do_mp = mercadopago.contrapartes_do_pagamento(
        {
            "id": 1,
            "payer_id": 123,
            "collector": {"id": 999},
            "payment_type_id": "credit_card",
            "additional_info": {"items": [{"title": "Uber do Brasil"}]},
        },
        "123",
    )
    do_of = openfinance.contrapartes_da_transacao(
        {
            "id": "t1",
            "amount": -20,
            "type": "DEBIT",
            "description": "PIX",
            "merchant": {"name": "Uber do Brasil"},
        }
    )

    assert do_mp[0]["kind"] == do_of[0]["kind"] == "merchant"
    assert do_mp[0]["name"] == do_of[0]["name"] == "Uber do Brasil"
    for fator in [*do_mp, *do_of]:
        assert {"kind", "name", "source", "confidence"} <= set(fator)
        assert set(fator) <= {"kind", "name", "id", "source", "confidence"}
# 🧪 [FIM: TESTE - TEST CONTRATO CANONICO TEM O MESMO FORMATO N]


# 🧪 [INÍCIO: TESTE - TEST REGRA CASA MESMO COM A LEGENDA DIFERENT]
def test_regra_casa_mesmo_com_a_legenda_diferente() -> None:
    """A legenda evolui ("UBER *TRIP BRASIL"), a regra continua casando."""
    casou, usada = categorization.categoria_por_regra(
        [_regra()], [_fator("merchant", "UBER *TRIP BRASIL")], "expense", "mercadopago"
    )
    assert casou == "c1"
    assert usada is not None and usada["categoryId"] == "c1"
# 🧪 [FIM: TESTE - TEST REGRA CASA MESMO COM A LEGENDA DIFERENT]


# 🧪 [INÍCIO: TESTE - TEST REGRA CASA POR IDENTIDADE ESTAVEL]
def test_regra_casa_por_identidade_estavel() -> None:
    regra = _regra(matchKey="", pattern="Loja", counterpartyId="12345678000199")
    fator = {"kind": "merchant", "name": "Loja Totalmente Diferente", "id": "12345678000199"}
    casou, _ = categorization.categoria_por_regra([regra], [fator], "expense", "")
    assert casou == "c1"
# 🧪 [FIM: TESTE - TEST REGRA CASA POR IDENTIDADE ESTAVEL]


# 🧪 [INÍCIO: TESTE - TEST REGRA CASA FATOR UNKNOWN QUANDO O PROVE]
def test_regra_casa_fator_unknown_quando_o_provedor_omite_o_campo() -> None:
    """Sem o campo estruturado, o `unknown` (a propria legenda) ainda casa a regra."""
    casou, _ = categorization.categoria_por_regra(
        [_regra()], [_fator("unknown", "Uber do Brasil * Viagem")], "expense", "mercadopago"
    )
    assert casou == "c1"
# 🧪 [FIM: TESTE - TEST REGRA CASA FATOR UNKNOWN QUANDO O PROVE]


# 🧪 [INÍCIO: TESTE - TEST REGRA NAO ATRAVESSA O TIPO]
def test_regra_nao_atravessa_o_tipo() -> None:
    """Uma regra de despesa nao pode categorizar uma receita."""
    casou, _ = categorization.categoria_por_regra(
        [_regra(type="income")], [_fator("merchant", "Uber do Brasil")], "expense", ""
    )
    assert casou == ""
# 🧪 [FIM: TESTE - TEST REGRA NAO ATRAVESSA O TIPO]


# 🧪 [INÍCIO: TESTE - TEST REGRA ACEITA QUALQUER PROVEDOR QUANDO A]
def test_regra_aceita_qualquer_provedor_quando_a_origem_e_vazia() -> None:
    casou, _ = categorization.categoria_por_regra(
        [_regra(source="")],
        [_fator("merchant", "Uber do Brasil", source="openfinance")],
        "expense",
        "openfinance",
    )
    assert casou == "c1"

    restrita, _ = categorization.categoria_por_regra(
        [_regra(source="mercadopago")],
        [_fator("merchant", "Uber do Brasil", source="openfinance")],
        "expense",
        "openfinance",
    )
    assert restrita == ""
# 🧪 [FIM: TESTE - TEST REGRA ACEITA QUALQUER PROVEDOR QUANDO A]


# 🧪 [INÍCIO: TESTE - TEST APRENDER ALIAS GUARDA VARIANTES SEM REP]
def test_aprender_alias_guarda_variantes_sem_repetir() -> None:
    aliases = categorization.aprender_alias(_regra(), ["UBER *TRIP", "Uber do Brasil", "uber   *trip"])
    assert aliases == ["uber trip"]
# 🧪 [FIM: TESTE - TEST APRENDER ALIAS GUARDA VARIANTES SEM REP]


# 🧪 [INÍCIO: TESTE - TEST PRIORIDADE DO FATOR E ESTABELECIMENTO A]
def test_prioridade_do_fator_e_estabelecimento_antes_de_instituicao() -> None:
    regra = _regra(kind="institution", pattern="Nubank", matchKey="nubank")
    fatores = [_fator("merchant", "Padaria"), _fator("institution", "Nubank")]
    casou, _ = categorization.categoria_por_regra([regra], fatores, "expense", "")
    assert casou == "c1"


# ============ tratamento de nomes (naming compartilhado) ============
# 🧪 [FIM: TESTE - TEST PRIORIDADE DO FATOR E ESTABELECIMENTO A]


# 🧪 [INÍCIO: TESTE - TEST DE PARA DE BANCO POR CODIGO]
def test_de_para_de_banco_por_codigo() -> None:
    assert naming.instituicao_por_codigo("260") == "Nubank"
    assert naming.instituicao_por_codigo("1") == "Banco do Brasil"
    assert naming.instituicao_por_codigo("999") == ""
# 🧪 [FIM: TESTE - TEST DE PARA DE BANCO POR CODIGO]


# 🧪 [INÍCIO: TESTE - TEST PALAVRAS CHAVE COMPARTILHADAS VALEM PAR]
def test_palavras_chave_compartilhadas_valem_para_os_dois() -> None:
    assert mercadopago.categoria_por_nome(SEED_CATEGORY_KEYWORDS, "Uber do Brasil", "expense", CATEGORIAS) == "c1"
    assert openfinance.categoria_por_nome("Food and drink", "expense", CATEGORIAS) == "c2"
    assert naming.categoria_por_palavra_chave(SEED_CATEGORY_KEYWORDS, "Salário mensal", "income", CATEGORIAS) == "c3"
# 🧪 [FIM: TESTE - TEST PALAVRAS CHAVE COMPARTILHADAS VALEM PAR]


# 🧪 [INÍCIO: TESTE - TEST PALAVRA CHAVE SOBREVIVE AO RENAME DA CA]
def test_palavra_chave_sobrevive_ao_rename_da_categoria() -> None:
    """§48: a resolucao prefere a CHAVE estavel — renomear nao quebra o heuristico embutido."""
    renomeada = [{"id": "c9", "name": "Comidas", "categoryKey": "alimentacao", "type": "expense"}]
    assert naming.categoria_por_palavra_chave(SEED_CATEGORY_KEYWORDS, "Supermercado Extra", "expense", renomeada) == "c9"

    # Categoria anterior a coluna (sem chave) continua resolvendo pelo NOME.
    por_nome = [{"id": "c2", "name": "Alimentação", "type": "expense"}]
    assert naming.categoria_por_palavra_chave(SEED_CATEGORY_KEYWORDS, "Supermercado Extra", "expense", por_nome) == "c2"

    # E a categoria do BANCO (Open Finance) segue a mesma regra.
    assert (
        openfinance.categoria_do_banco("groceries", "expense", renomeada) == "c9"
    )
# 🧪 [FIM: TESTE - TEST PALAVRA CHAVE SOBREVIVE AO RENAME DA CA]


# 🧪 [INÍCIO: TESTE - TEST DESCRICAO DO OF USA ESTABELECIMENTO E C]
def test_descricao_do_of_usa_estabelecimento_e_cai_no_meio_de_pagamento() -> None:
    assert (
        openfinance.descricao_da_transacao(
            {"description": "  * PROV *   COMPRA  ", "merchant": {"name": "Uber do Brasil"}}
        )
        == "Uber do Brasil"
    )
    assert (
        openfinance.descricao_da_transacao(
            {"description": "  Pix   enviado  ", "paymentData": {"paymentMethod": "PIX"}}
        )
        == "Pix enviado"
    )
    assert openfinance.descricao_da_transacao({"paymentData": {"paymentMethod": "TED"}}) == "TED"
# 🧪 [FIM: TESTE - TEST DESCRICAO DO OF USA ESTABELECIMENTO E C]


# 🧪 [INÍCIO: TESTE - TEST OF TROCA PESSOA POR INSTITUICAO EM TRAN]
def test_of_troca_pessoa_por_instituicao_em_transferencia_do_proprio_titular() -> None:
    """Pix do dono da conta para outro banco: o nome nao ajuda, a INSTITUICAO ajuda."""
    transacao = {
        "id": "t2",
        "amount": 100,
        "type": "DEBIT",
        "description": "Pix enviado",
        "paymentData": {
            "payer": {"name": "Eu Mesmo", "documentNumber": {"value": "111"}},
            "receiver": {
                "name": "Eu Mesmo",
                "documentNumber": {"value": "111"},
                "routingNumber": "260",
            },
        },
    }

    fatores = openfinance.contrapartes_da_transacao(transacao, "Nubank")
    kinds = [fator["kind"] for fator in fatores]

    assert "institution" in kinds
    assert "person" not in kinds
    assert any(fator["name"] == "Nubank" for fator in fatores)
# 🧪 [FIM: TESTE - TEST OF TROCA PESSOA POR INSTITUICAO EM TRAN]


# 🧪 [INÍCIO: TESTE - TEST OF USA PESSOA QUANDO O PIX E DE TERCEIR]
def test_of_usa_pessoa_quando_o_pix_e_de_terceiro() -> None:
    transacao = {
        "id": "t3",
        "amount": -50,
        "type": "CREDIT",
        "description": "Pix recebido",
        "paymentData": {"payer": {"name": "Maria Souza", "documentNumber": {"value": "222"}}},
    }

    fatores = openfinance.contrapartes_da_transacao(transacao)
    assert fatores[0]["kind"] == "person"
    assert fatores[0]["name"] == "Maria Souza"
    assert fatores[0]["id"] == "222"
# 🧪 [FIM: TESTE - TEST OF USA PESSOA QUANDO O PIX E DE TERCEIR]


# 🧪 [INÍCIO: TESTE - TEST MP NAO APRENDE PESSOA EM TRANSFERENCIA ]
def test_mp_nao_aprende_pessoa_em_transferencia_interna() -> None:
    """Transferencia entre contas do usuario: a pessoa e o titular, entao vira instituicao."""
    fatores = mercadopago.contrapartes_do_pagamento(
        {
            "id": 7,
            "payer_id": 999,
            "collector": {"id": 123},
            "operation_type": "money_transfer",
            "payment_type_id": "account_money",
            "point_of_interaction": {
                "transaction_data": {
                    "bank_info": {"collector": {"financial_institution": "Nubank"}}
                }
            },
        },
        "123",
    )

    kinds = [fator["kind"] for fator in fatores]
    assert "person" not in kinds
    assert any(fator["name"] == "Nubank" for fator in fatores)
# 🧪 [FIM: TESTE - TEST MP NAO APRENDE PESSOA EM TRANSFERENCIA ]

# 🧪 [FIM: TESTE - CATEGORIZATION]

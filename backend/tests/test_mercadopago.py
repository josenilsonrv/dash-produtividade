# 🧪 [INÍCIO: TESTE - MERCADOPAGO]
"""Testes do Mercado Pago: mapeamento puro, cliente (token/paginacao), gate do dono e sync.

O gate e o ponto mais sensivel: a funcao e PESSOAL e as credenciais sao globais no
`backend/.env`. Se qualquer usuario passasse, ele traria a conta do dono para o workspace
dele. Por isso os testes cobrem explicitamente o "nao dono recebe 403".
"""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from backend.app.config import settings
from backend.app.domain import mercadopago
from backend.app.domain.provenance import TAG_TRANSFERENCIA_INTERNA
from backend.app.domain.seed import SEED_CATEGORY_KEYWORDS
from backend.app.models import Account, Transaction
from backend.app.routers import mercadopago as mercadopago_router
from backend.app.services import mercadopago as mercadopago_service
from backend.app.services.mercadopago import MercadoPagoClient, MercadoPagoError


# ============ mapeamento (puro) ============


# 🧪 [INÍCIO: TESTE - VALOR DO PAGAMENTO DESCONTA O ESTORNO]
def test_valor_do_pagamento_desconta_o_estorno() -> None:
    assert mercadopago.valor_do_pagamento({"transaction_amount": 100.5}) == 100.5
    assert (
        mercadopago.valor_do_pagamento(
            {"transaction_amount": 100.0, "transaction_amount_refunded": 30.0}
        )
        == 70.0
    )
    assert mercadopago.valor_do_pagamento({}) == 0.0
# 🧪 [FIM: TESTE - VALOR DO PAGAMENTO DESCONTA O ESTORNO]


# 🧪 [INÍCIO: TESTE - DATA ISO VIRA DATA SIMPLES]
def test_data_iso_vira_data_simples() -> None:
    assert mercadopago.data_iso_para_date("2026-07-23T00:00:00.000Z") == "2026-07-23"
    assert mercadopago.data_iso_para_date(None) == ""
# 🧪 [FIM: TESTE - DATA ISO VIRA DATA SIMPLES]


# 🧪 [INÍCIO: TESTE - ID EXTERNO DO USUARIO TEM PREFIXO]
def test_id_externo_do_usuario_tem_prefixo() -> None:
    """O prefixo evita colisao com ids de outros provedores (ex.: Pluggy)."""
    assert mercadopago.external_id_do_usuario("123") == "mp:123"
# 🧪 [FIM: TESTE - ID EXTERNO DO USUARIO TEM PREFIXO]


# 🧪 [INÍCIO: TESTE - STATUS DO PAGAMENTO IGNORA OS QUE NAO A]
def test_status_do_pagamento_ignora_os_que_nao_aconteceram() -> None:
    """§58: o que o provedor manda para importar entra PAGO/RECEBIDO — inclusive `pending`."""
    assert mercadopago.status_do_pagamento("approved") == "paid"
    assert mercadopago.status_do_pagamento("pending") == "paid"
    assert mercadopago.status_do_pagamento("in_process") == "paid"
    assert mercadopago.status_do_pagamento("authorized") == "paid"
    # Rejeitado/cancelado/estornado NAO entra no extrato.
    assert mercadopago.status_do_pagamento("rejected") is None
    assert mercadopago.status_do_pagamento("cancelled") is None
    assert mercadopago.status_do_pagamento("refunded") is None
    assert mercadopago.status_do_pagamento("charged_back") is None
# 🧪 [FIM: TESTE - STATUS DO PAGAMENTO IGNORA OS QUE NAO A]


# 🧪 [INÍCIO: TESTE - DESCRICAO DO PAGAMENTO]
def test_descricao_do_pagamento() -> None:
    """O nome do lancamento e o mais informativo que o provedor oferecer, sem sufixo tecnico."""
    assert mercadopago.descricao_do_pagamento({"description": "Pix recebido"}) == "Pix recebido"
    # O nome do estabelecimento/item ganha da descricao generica.
    assert (
        mercadopago.descricao_do_pagamento(
            {
                "description": "Compra via QR Code",
                "additional_info": {"items": [{"title": "Uber do Brasil"}]},
            }
        )
        == "Uber do Brasil"
    )
    # Sem descricao nem item, um rotulo CURTO do meio de pagamento (nada de "(pix)").
    assert (
        mercadopago.descricao_do_pagamento(
            {"payment_type_id": "bank_transfer", "payment_method_id": "pix"}
        )
        == "Pix"
    )
    assert (
        mercadopago.descricao_do_pagamento(
            {"payment_type_id": "credit_card", "payment_method_id": "master"}
        )
        == "Cartão Mastercard"
    )
    assert (
        mercadopago.descricao_do_pagamento({"payment_type_id": "credit_card"})
        == "Cartão de crédito"
    )
    assert mercadopago.descricao_do_pagamento({}) == "Mercado Pago"
# 🧪 [FIM: TESTE - DESCRICAO DO PAGAMENTO]


# 🧪 [INÍCIO: TESTE - DESCRICAO DO PAGAMENTO LIMPA E LIMITA O]
def test_descricao_do_pagamento_limpa_e_limita_o_texto() -> None:
    """Nome de item vem com espacos repetidos e pode ser longo: o titulo tem de ficar legivel."""
    descricao = mercadopago.descricao_do_pagamento(
        {"description": "  Loja   do   Povo  \n Filial 2  " + "x" * 300}
    )
    assert descricao.startswith("Loja do Povo Filial 2")
    assert len(descricao) == mercadopago.LIMITE_DA_DESCRICAO
    assert "\n" not in descricao
# 🧪 [FIM: TESTE - DESCRICAO DO PAGAMENTO LIMPA E LIMITA O]


# 🧪 [INÍCIO: TESTE - PARCELAS DO PAGAMENTO DIVIDE E FECHA A ]
def test_parcelas_do_pagamento_divide_e_fecha_a_conta() -> None:
    """Compra parcelada: parcelas mes a mes e soma EXATA do total (arredondamento na ultima)."""
    parcelas = mercadopago.parcelas_do_pagamento(
        {"transaction_amount": 1000, "installments": 12, "installment_amount": 83.33},
        "2026-07-10",
    )

    assert [p["numero"] for p in parcelas] == list(range(1, 13))
    assert parcelas[0]["data"] == "2026-07-10"
    assert parcelas[1]["data"] == "2026-08-10"
    assert parcelas[-1]["data"] == "2027-06-10"
    assert round(sum(p["valor"] for p in parcelas), 2) == 1000.0
    assert parcelas[-1]["valor"] == round(1000 - 83.33 * 11, 2)
# 🧪 [FIM: TESTE - PARCELAS DO PAGAMENTO DIVIDE E FECHA A ]


# 🧪 [INÍCIO: TESTE - PARCELAS DO PAGAMENTO SEM PARCELAMENTO]
def test_parcelas_do_pagamento_sem_parcelamento() -> None:
    assert mercadopago.parcelas_do_pagamento({"transaction_amount": 100}, "2026-07-10") == []
    assert (
        mercadopago.parcelas_do_pagamento(
            {"transaction_amount": 100, "installments": 1}, "2026-07-10"
        )
        == []
    )
    # Sem data base nao ha como distribuir as parcelas.
    assert (
        mercadopago.parcelas_do_pagamento(
            {"transaction_amount": 1000, "installments": 3}, ""
        )
        == []
    )
# 🧪 [FIM: TESTE - PARCELAS DO PAGAMENTO SEM PARCELAMENTO]


# 🧪 [INÍCIO: TESTE - TRANSACOES DO PAGAMENTO PARCELADO]
def test_transacoes_do_pagamento_parcelado() -> None:
    """Um lancamento por parcela, ligados pelo grupo — e o que a tela de Parcelamentos le."""
    hoje = "2026-07-20"
    transacoes = mercadopago.transacoes_do_pagamento(
        {
            "id": 77,
            "description": "Notebook",
            "transaction_amount": 3000,
            "installments": 3,
            "installment_amount": 1000,
            "date_created": "2026-06-15T10:00:00.000-03:00",
            "status": "approved",
            "payer_id": 123,
            "collector": {"id": 999},
        },
        workspace_id="w1",
        account_id="acc1",
        category_id="cat11",
        user_id="123",
        hoje=hoje,
    )

    assert [t["externalId"] for t in transacoes] == ["mp-77-1", "mp-77-2", "mp-77-3"]
    assert {t["installmentGroup"] for t in transacoes} == {"mp-77"}
    assert [t["installmentNumber"] for t in transacoes] == [1, 2, 3]
    assert [t["installmentTotal"] for t in transacoes] == [3, 3, 3]
    assert transacoes[0]["description"] == "Notebook - Parcela 1/3"
    # Parcela de junho e de julho ja venceram; a de agosto ainda nao.
    assert [t["status"] for t in transacoes] == ["paid", "paid", "pending"]
    assert [t["date"] for t in transacoes] == ["2026-06-15", "2026-07-15", "2026-08-15"]
    assert round(sum(t["amount"] for t in transacoes), 2) == 3000.0
# 🧪 [FIM: TESTE - TRANSACOES DO PAGAMENTO PARCELADO]


# 🧪 [INÍCIO: TESTE - TRANSACOES DO PAGAMENTO SIMPLES MANTEM ]
def test_transacoes_do_pagamento_simples_mantem_o_id_antigo() -> None:
    """Sem parcelamento, nada muda no contrato: um lancamento com `externalId` `mp-<id>`."""
    transacoes = mercadopago.transacoes_do_pagamento(
        {"id": 55, "transaction_amount": 50, "status": "approved", "payer_id": 123, "collector": {"id": 999}},
        workspace_id="w1",
        account_id="acc1",
        category_id="cat1",
        user_id="123",
        hoje="2026-07-20",
    )

    assert len(transacoes) == 1
    assert transacoes[0]["externalId"] == "mp-55"
    # Sem parcelamento o lancamento nao ganha metadados de parcelamento.
    assert "installmentGroup" not in transacoes[0]
# 🧪 [FIM: TESTE - TRANSACOES DO PAGAMENTO SIMPLES MANTEM ]


# 🧪 [INÍCIO: TESTE - CATEGORIA POR PALAVRA CHAVE]
def test_categoria_por_palavra_chave() -> None:
    categorias = [
        {"id": "c1", "name": "Salário", "type": "income"},
        {"id": "c2", "name": "Alimentação", "type": "expense"},
    ]
    assert mercadopago.categoria_por_nome(SEED_CATEGORY_KEYWORDS, "Salário mensal", "income", categorias) == "c1"
    assert mercadopago.categoria_por_nome(SEED_CATEGORY_KEYWORDS, "Supermercado Extra", "expense", categorias) == "c2"
# 🧪 [FIM: TESTE - CATEGORIA POR PALAVRA CHAVE]


# 🧪 [INÍCIO: TESTE - CATEGORIA DESCONHECIDA CAI NA PRIMEIRA ]
def test_categoria_desconhecida_cai_na_primeira_do_tipo() -> None:
    """`categoryId` e obrigatorio no nosso banco, entao precisa de um fallback."""
    categorias = [
        {"id": "c1", "name": "Salário", "type": "income"},
        {"id": "c2", "name": "Lazer", "type": "expense"},
    ]
    assert mercadopago.categoria_por_nome(SEED_CATEGORY_KEYWORDS, "Pagamento recebido", "expense", categorias) == "c2"
    assert mercadopago.categoria_por_nome(SEED_CATEGORY_KEYWORDS, "Qualquer", "expense", []) == ""
# 🧪 [FIM: TESTE - CATEGORIA DESCONHECIDA CAI NA PRIMEIRA ]


# 🧪 [INÍCIO: TESTE - MAPEAR CONTA COMECA SEM SALDO]
def test_mapear_conta_comeca_sem_saldo() -> None:
    """A API nao devolve o saldo: quem calcula e a sincronizacao, pelas movimentacoes.

    `balance` NAO entra nos campos da conta de proposito: eles sao aplicados em TODA
    sincronizacao (`setattr` na conta existente), entao um `balance: 0` aqui zerava o saldo a
    cada sync — e, se o recalculo seguinte falhasse, o zero ficava gravado. Na criacao, o default
    da coluna `Account.balance` cuida disso.
    """
    campos = mercadopago.mapear_conta("123", "w1")
    assert campos["externalId"] == "mp:123"
    assert "balance" not in campos
    assert campos["institution"] == "Mercado Pago"
    assert campos["type"] == "checking"
    assert "id" not in campos  # o id local e da sincronizacao
# 🧪 [FIM: TESTE - MAPEAR CONTA COMECA SEM SALDO]


# 🧪 [INÍCIO: TESTE - DIRECAO DO PAGAMENTO PELO PAPEL DO USUA]
def test_direcao_do_pagamento_pelo_papel_do_usuario() -> None:
    """Valor vem sempre positivo; quem diz a direcao e o papel do usuario no pagamento."""
    recebido = {"payer_id": 999, "collector": {"id": 123}}
    pago = {"payer_id": 123, "collector": {"id": 999}}
    assert mercadopago.direcao_do_pagamento(recebido, "123") == "income"
    assert mercadopago.direcao_do_pagamento(pago, "123") == "expense"
# 🧪 [FIM: TESTE - DIRECAO DO PAGAMENTO PELO PAPEL DO USUA]


# 🧪 [INÍCIO: TESTE - ID DO PAGADOR LE O OBJETO PAYER]
def test_id_do_pagador_le_o_objeto_payer() -> None:
    """Em `partition_transfer` o pagador vem só no objeto `payer` — sem isso virava despesa."""
    assert mercadopago.id_do_pagador({"payer_id": 123}) == "123"
    assert mercadopago.id_do_pagador({"payer": {"id": 999}}) == "999"
    assert mercadopago.id_do_pagador({}) == ""
# 🧪 [FIM: TESTE - ID DO PAGADOR LE O OBJETO PAYER]


# 🧪 [INÍCIO: TESTE - REPASSE DE TERCEIRO VIRA RECEITA]
def test_repasse_de_terceiro_vira_receita() -> None:
    """O recebedor nao vem no resultado; se o pagador NAO somos nos, o dinheiro entrou."""
    repasse = {"payer": {"id": 999}, "operation_type": "partition_transfer"}
    assert mercadopago.direcao_do_pagamento(repasse, "123") == "income"
# 🧪 [FIM: TESTE - REPASSE DE TERCEIRO VIRA RECEITA]


# 🧪 [INÍCIO: TESTE - TRANSFERENCIA INTERNA E RECONHECIDA PEL]
def test_transferencia_interna_e_reconhecida_pelos_dois_sinais() -> None:
    """`money_transfer` (entre contas MP) e Pix recebido de banco (carga da carteira)."""
    assert mercadopago.eh_transferencia_interna(
        {"operation_type": "money_transfer"}, "123"
    )
    assert mercadopago.eh_transferencia_interna(
        {"payment_type_id": "bank_transfer", "collector_id": 123, "payer": {"id": 999}}, "123"
    )
    # Pagamento comum nao e transferencia.
    assert not mercadopago.eh_transferencia_interna(
        {"payment_type_id": "credit_card", "payer_id": 123}, "123"
    )
    # Pix ENVIADO (saida) tambem nao: so a entrada carrega a carteira.
    assert not mercadopago.eh_transferencia_interna(
        {"payment_type_id": "bank_transfer", "payer_id": 123, "collector_id": 999}, "123"
    )
# 🧪 [FIM: TESTE - TRANSFERENCIA INTERNA E RECONHECIDA PEL]


# 🧪 [INÍCIO: TESTE - POTE DO MP DECIDE APORTE E RESGATE]
def _pagamento_de_pote(origem: str, destino: str) -> dict[str, Any]:
    """Pagamento `partition_transfer` entre o SALDO e um POTE do MESMO titular (o dono)."""
    return {
        "operation_type": "partition_transfer",
        "payment_type_id": "account_money",
        "payer": {"id": 252981991},
        "collector_id": 252981991,
        "amounts": {
            "payer": {"transaction_source": {"sources": [{"partitions": [{"partition": origem}]}]}},
            "collector": {"transaction_destination": {"fund_partition": destino}},
        },
    }


def test_pote_do_mp_decide_aporte_e_resgate() -> None:
    """Saldo <-> POTE do MP: pagador e recebedor são o MESMO titular (o dinheiro só muda de lugar).

    Ler por papel caía no default `expense`: o RESGATE virava saída de dinheiro e o APORTE,
    entrada — e o saldo da conta ia para o lado errado. A PONTA em `amounts` é quem decide.
    """
    aporte = _pagamento_de_pote("available", "available_for_pots")
    resgate = _pagamento_de_pote("available_for_pots", "available")

    assert mercadopago.movimentacao_de_pote(aporte) == "aporte"
    assert mercadopago.movimentacao_de_pote(resgate) == "resgate"
    # Sem `amounts` (contrato antigo) ou entre a MESMA partição, não é movimentação de pote.
    assert mercadopago.movimentacao_de_pote({}) is None
    assert mercadopago.movimentacao_de_pote({"amounts": {}}) is None
    assert (
        mercadopago.movimentacao_de_pote(
            _pagamento_de_pote("available_for_pots", "available_for_pots")
        )
        is None
    )

    # A direção é o efeito SOBRE A CONTA: o aporte tira do saldo; o resgate devolve.
    assert mercadopago.direcao_do_pagamento(aporte, "252981991") == "expense"
    assert mercadopago.direcao_do_pagamento(resgate, "252981991") == "income"

    # E é movimentação do próprio titular — não é receita nem despesa.
    assert mercadopago.eh_transferencia_interna(aporte, "252981991")
    assert mercadopago.eh_transferencia_interna(resgate, "252981991")
# 🧪 [FIM: TESTE - POTE DO MP DECIDE APORTE E RESGATE]


# 🧪 [INÍCIO: TESTE - REGRA DE TRANSFERENCIA ORIENTA APORTE E RESGATE]
def test_regra_de_transferencia_orienta_aporte_e_resgate() -> None:
    """Regra ensinada com as DUAS pontas (par simétrico): a direção decide qual é a origem.

    É o que faz o MESMO par ("Economias" / "Mercado Pago") servir para os dois sentidos: o
    aporte sai da conta do provedor para o pote; o resgate volta do pote para a conta.
    `Mercado Pago` aqui é a conta que ENTRA no Saldo (checking) e `Economias`, o pote (investment).
    """
    from backend.app.domain.categorization import aplicar_regra_de_transferencia

    regra = {"type": "transfer", "accountId": "accEco", "toAccountId": "accMP"}
    aporte = {"type": "expense", "accountId": "accMP", "toAccountId": None}
    resgate = {"type": "income", "accountId": "accMP", "toAccountId": None}

    aplicar_regra_de_transferencia(aporte, regra)
    aplicar_regra_de_transferencia(resgate, regra)

    assert (aporte["type"], aporte["accountId"], aporte["toAccountId"]) == (
        "transfer",
        "accMP",
        "accEco",
    )
    assert (resgate["type"], resgate["accountId"], resgate["toAccountId"]) == (
        "transfer",
        "accEco",
        "accMP",
    )
# 🧪 [FIM: TESTE - REGRA DE TRANSFERENCIA ORIENTA APORTE E RESGATE]



# 🧪 [INÍCIO: TESTE - ID DO COLETOR ACEITA OBJETO ID SIMPLES ]
def test_id_do_coletor_aceita_objeto_id_simples_e_collector_id() -> None:
    """O Mercado Pago varia o formato de `collector`; a direcao nao pode depender disso."""
    assert mercadopago.id_do_coletor({"collector": {"id": 123}}) == "123"
    assert mercadopago.id_do_coletor({"collector": 123}) == "123"
    assert mercadopago.id_do_coletor({"collector_id": 123}) == "123"
    assert mercadopago.id_do_coletor({}) == ""
    assert mercadopago.direcao_do_pagamento({"collector": 123, "payer_id": 999}, "123") == "income"
# 🧪 [FIM: TESTE - ID DO COLETOR ACEITA OBJETO ID SIMPLES ]


# 🧪 [INÍCIO: TESTE - MAPEAR PAGAMENTO SEM DECIDIR O ID]
def test_mapear_pagamento_sem_decidir_o_id() -> None:
    campos = mercadopago.mapear_pagamento(
        {
            "id": 55,
            "description": "Mercado",
            "transaction_amount": 50,
            "date_created": "2026-07-20T10:00:00.000-03:00",
            "status": "approved",
            "payer_id": 123,
            "collector": {"id": 999},
        },
        workspace_id="w1",
        account_id="acc1",
        category_id="cat2",
        user_id="123",
    )
    assert campos["type"] == "expense"
    assert campos["amount"] == 50
    assert campos["date"] == "2026-07-20"
    assert campos["externalId"] == "mp-55"
    assert campos["categoryId"] == "cat2"
    assert campos["status"] == "paid"
    assert campos["cardId"] is None

# ============ cliente (token e paginacao, sem rede) ============
# 🧪 [FIM: TESTE - MAPEAR PAGAMENTO SEM DECIDIR O ID]


# 🧪 [INÍCIO: TESTE - TOKEN ESTATICO DO PAINEL E USADO DIRETO]
def test_token_estatico_do_painel_e_usado_direto() -> None:
    cliente = MercadoPagoClient("https://api.mercadopago.com", access_token="token-do-painel")
    assert cliente.access_token() == "token-do-painel"
# 🧪 [FIM: TESTE - TOKEN ESTATICO DO PAINEL E USADO DIRETO]


# 🧪 [INÍCIO: TESTE - CLIENT CREDENTIALS EMITE E CACHEIA]
def test_client_credentials_emite_e_cacheia(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Emitir token a cada chamada seria desperdicio (e ha limite por aplicacao)."""
    cliente = MercadoPagoClient(
        "https://api.mercadopago.com", client_id="id", client_secret="secret"
    )
    chamadas: list[int] = []

    def falso_emitir() -> Any:
        chamadas.append(1)
        return mercadopago_service._Token(
            "token-emitido", datetime.now(timezone.utc) + timedelta(hours=1)
        )

    monkeypatch.setattr(cliente, "_emitir_token", falso_emitir)

    assert cliente.access_token() == "token-emitido"
    assert cliente.access_token() == "token-emitido"
    assert len(chamadas) == 1
# 🧪 [FIM: TESTE - CLIENT CREDENTIALS EMITE E CACHEIA]


# 🧪 [INÍCIO: TESTE - SEM CREDENCIAIS O TOKEN LEVANTA]
def test_sem_credenciais_o_token_levanta() -> None:
    cliente = MercadoPagoClient("https://api.mercadopago.com")

    with pytest.raises(MercadoPagoError):
        cliente.access_token()
# 🧪 [FIM: TESTE - SEM CREDENCIAIS O TOKEN LEVANTA]


# 🧪 [INÍCIO: TESTE - FORMATO DATA EXIGE ISO COMPLETO]
def test_formato_data_exige_iso_completo() -> None:
    """A API recusa `YYYY-MM-DD` com \"Invalid date parameter\"."""
    assert mercadopago_service.formato_data("2026-08-15") == "2026-08-15T00:00:00.000-03:00"
    assert (
        mercadopago_service.formato_data("2026-08-15", fim_do_dia=True)
        == "2026-08-15T23:59:59.999-03:00"
    )
# 🧪 [FIM: TESTE - FORMATO DATA EXIGE ISO COMPLETO]


# 🧪 [INÍCIO: TESTE - FORMATO DATA NORMALIZA O INSTANTE PARA ]
def test_formato_data_normaliza_o_instante_para_milissegundos() -> None:
    """"Ultima hora" precisa do instante exato — e com 3 casas, que e o que a API aceita.

    `isoformat()` do Python gera MICROssegundos; sem cortar, o Mercado Pago responde
    "Params Error: Invalid date parameter".
    """
    assert (
        mercadopago_service.formato_data("2026-09-16T14:30:00.123456-03:00")
        == "2026-09-16T14:30:00.123-03:00"
    )
    assert (
        mercadopago_service.formato_data("2026-09-16T14:30:00-03:00")
        == "2026-09-16T14:30:00.000-03:00"
    )
    # Com hora, `fim_do_dia` nao se aplica — senao "ultima hora" viraria o dia inteiro.
    assert (
        mercadopago_service.formato_data("2026-09-16T14:30:00.123456-03:00", fim_do_dia=True)
        == "2026-09-16T14:30:00.123-03:00"
    )
# 🧪 [FIM: TESTE - FORMATO DATA NORMALIZA O INSTANTE PARA ]


# 🧪 [INÍCIO: TESTE - LIST PAYMENTS MANDA O INSTANTE QUANDO A]
def test_list_payments_manda_o_instante_quando_a_janela_tem_hora(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A busca curta nao pode virar "o dia inteiro": os limites vao com hora."""
    cliente = MercadoPagoClient("https://api.mercadopago.com", access_token="t")
    capturado: dict[str, Any] = {}

    def falso_pedir(
        metodo: str, caminho: str, *, token: str, json: Any = None, params: Any = None
    ) -> Any:
        capturado.update(params or {})
        return {"results": []}

    monkeypatch.setattr(cliente, "_pedir", falso_pedir)

    cliente.list_payments(
        "123", "2026-09-16T13:30:00.987654-03:00", "2026-09-16T14:30:00.987654-03:00"
    )

    # Microssegundos viram milissegundos: e o formato que a API aceita.
    assert capturado["begin_date"] == "2026-09-16T13:30:00.987-03:00"
    assert capturado["end_date"] == "2026-09-16T14:30:00.987-03:00"
# 🧪 [FIM: TESTE - LIST PAYMENTS MANDA O INSTANTE QUANDO A]


# 🧪 [INÍCIO: TESTE - SYNC ACEITA JANELA EM HORAS]
def test_sync_aceita_janela_em_horas(
    client: TestClient,
    mercadopago_ligado: None,
    mercadopago_falsa: MercadoPagoFalsa,
) -> None:
    """A janela CURTA ("ultima hora") e aceita e relatada no resumo."""
    _base(client)

    resposta = client.post("/api/mercadopago/sync", json={"workspaceId": "wMP", "hours": 1})

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["hours"] == 1
    assert resposta.json()["days"] == 0
# 🧪 [FIM: TESTE - SYNC ACEITA JANELA EM HORAS]


# 🧪 [INÍCIO: TESTE - SYNC JANELA EM HORAS TEM PRIORIDADE SOB]
def test_sync_janela_em_horas_tem_prioridade_sobre_dias(
    client: TestClient,
    mercadopago_ligado: None,
    mercadopago_falsa: MercadoPagoFalsa,
) -> None:
    """`hours` vence `days` — e o que garante "ultima hora" mesmo se os dois vierem."""
    _base(client)

    resposta = client.post(
        "/api/mercadopago/sync", json={"workspaceId": "wMP", "hours": 2, "days": 365}
    )

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["hours"] == 2
    assert resposta.json()["days"] == 0
# 🧪 [FIM: TESTE - SYNC JANELA EM HORAS TEM PRIORIDADE SOB]


# 🧪 [INÍCIO: TESTE - SYNC TRAZ DE VOLTA O QUE FOI DESFEITO]
def test_sync_traz_de_volta_o_que_foi_desfeito(
    client: TestClient,
    mercadopago_ligado: None,
    mercadopago_falsa: MercadoPagoFalsa,
) -> None:
    """`trazerDeVolta` e o UNICO caminho que reverte o desfazer (so a acao manual pede)."""
    _base(client)
    client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})
    lote = client.get("/api/importJobs").json()[0]
    assert len(client.get("/api/transactions").json()) == 3

    # Desfazer: os `externalId` ficam bloqueados — a importacao seguinte PULA os tres.
    assert client.post(f"/api/imports/{lote['id']}/undo").json()["removed"] == 3
    sem_retorno = client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"}).json()
    assert sem_retorno["transactionsCreated"] == 0
    assert sem_retorno["transactionsIgnored"] == 3
    assert sem_retorno["transactionsRestored"] == 0
    assert client.get("/api/transactions").json() == []

    # "Trazer de volta": libera os desfeitos e recria.
    com_retorno = client.post(
        "/api/mercadopago/sync", json={"workspaceId": "wMP", "trazerDeVolta": True}
    ).json()

    assert com_retorno["transactionsRestored"] == 3
    assert com_retorno["transactionsCreated"] == 3
    assert com_retorno["transactionsIgnored"] == 0
    assert {t["externalId"] for t in client.get("/api/transactions").json()} == {
        "mp-1",
        "mp-2",
        "mp-4",
    }
# 🧪 [FIM: TESTE - SYNC TRAZ DE VOLTA O QUE FOI DESFEITO]


# 🧪 [INÍCIO: TESTE - REGRA DE TRANSFERENCIA NO MERCADO PAGO]
def _conta_por_id(client: TestClient, account_id: str) -> dict[str, Any]:
    for conta in client.get("/api/accounts").json():
        if conta["id"] == account_id:
            return conta
    raise AssertionError(f"conta {account_id} nao encontrada")


def _pagamento_transferencia() -> dict[str, Any]:
    """Pix ENVIADO (despesa) com nome de estabelecimento determinístico, para a regra casar."""
    return {
        "id": 700,
        "description": "Pix enviado",
        "transaction_amount": 200,
        "date_created": "2026-07-10T00:00:00.000-03:00",
        "status": "approved",
        "payer_id": 12345,
        "collector": {"id": 999},
        "additional_info": {"items": [{"title": "Pix enviado"}]},
    }


def _pagamento_transferencia_recebida() -> dict[str, Any]:
    """Pix RECEBIDO (entrada na carteira) com a MESMA legenda: só a DIREÇÃO muda.

    É o espelho do `_pagamento_transferencia`: o provedor diz que o dinheiro ENTROU na conta dele,
    então ela é o DESTINO do par ensinado (e o cofrinho, a origem).
    """
    return {
        "id": 701,
        "description": "Pix enviado",
        "transaction_amount": 300,
        "date_created": "2026-07-11T00:00:00.000-03:00",
        "status": "approved",
        "payer_id": 999,
        "collector": {"id": 12345},
        "additional_info": {"items": [{"title": "Pix enviado"}]},
    }


def _regra_de_transferencia(
    client: TestClient, destino: str, origem: str | None = None
) -> dict[str, Any]:
    resposta = client.post(
        "/api/categoryRules",
        json={
            "kind": "merchant",
            "pattern": "Pix enviado",
            "type": "transfer",
            "toAccountId": destino,
            # §47: a regra pode ENSINAR a origem (o sync aplica o par nas DUAS pontas).
            "accountId": origem,
            "applyNow": False,
        },
    )
    assert resposta.status_code == 201, resposta.text
    return resposta.json()["rule"]


def test_regra_de_transferencia_vira_transferencia_com_destino(
    client: TestClient,
    mercadopago_ligado: None,
    mercadopago_falsa: MercadoPagoFalsa,
) -> None:
    """§47: o lancamento do provedor que casa com a regra nasce `transfer` com a conta de destino."""
    _base(client)
    client.post(
        "/api/accounts",
        json={
            "id": "accDest",
            "workspaceId": "wMP",
            "name": "Conta Corrente",
            "type": "checking",
            "balance": 0,
        },
    )
    mercadopago_falsa.pagamentos = [_pagamento_transferencia()]
    regra = _regra_de_transferencia(client, "accDest")

    resposta = client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})
    assert resposta.status_code == 200, resposta.text

    linha = _por_external_id(client, "mp-700")
    assert linha["type"] == "transfer"
    assert linha["toAccountId"] == "accDest"
    assert linha["categoryId"] == regra["categoryId"]
    assert linha["categorySource"] == "rule"
    # A conta de destino (conta corrente) recebe o valor — a logica de fluxo.
    assert _conta_por_id(client, "accDest")["balance"] == 200.0


# 🧪 [INÍCIO: TESTE - CENARIO COFRINHO INVESTIMENTO REFLETE A REALIDADE]
def test_cenario_cofrinho_investimento_saldo_reflete_a_realidade(
    client: TestClient,
    mercadopago_ligado: None,
    mercadopago_falsa: MercadoPagoFalsa,
) -> None:
    """Cenario do usuario: recebe 2.000 em setembro e aplica 3.000 no cofrinho (uma CONTA do tipo
    investimento chamada "Economias"); o dinheiro que JA existia (3.000 de agosto) entra como
    LANCAMENTO "Saldo inicial" (nunca como campo da conta).

    A realidade que o sistema tem de refletir:
    - saldo da conta do MP = 2.000 (3.000 de agosto + 2.000 - 3.000 do aporte);
    - "Economias" (investimento) = 3.000, entrando no Patrimonio;
    - o aporte NAO conta como despesa (ele virou `transfer`).

    Este teste e' o DIAGNOSTICO do motor: se ele falhar, o recalcado do saldo
    (`balances.saldo_das_movimentacoes`) esta descartando o ponto de partida.
    """
    _base(client)
    # O "cofrinho" e' uma CONTA do tipo investimento (entra no Patrimonio, §22).
    client.post(
        "/api/accounts",
        json={
            "id": "accEco",
            "workspaceId": "wMP",
            "name": "Economias",
            "institution": "Corretora",
            "type": "investment",
        },
    )
    # Categoria de sistema "Saldo inicial" (receita) — espelho de `src/lib/openingBalance.ts`.
    client.post(
        "/api/categories",
        json={
            "id": "cSaldo",
            "name": "Saldo inicial",
            "type": "income",
            "categoryKey": "saldo-inicial",
        },
    )
    # Regra permanente (§47): o Pix do cofrinho vira transferencia PARA a conta "Economias".
    client.post(
        "/api/categoryRules",
        json={
            "kind": "merchant",
            "pattern": "Pix Cofrinho",
            "type": "transfer",
            "toAccountId": "accEco",
            "applyNow": False,
        },
    )
    # Setembro: recebe 2.000 (collector = nos) e aplica 3.000 (payer = nos -> saida).
    mercadopago_falsa.pagamentos = [
        {
            "id": 900,
            "description": "Salário",
            "transaction_amount": 2000,
            "date_created": "2026-09-05T00:00:00.000-03:00",
            "status": "approved",
            "payer_id": 999,
            "collector": {"id": 12345},
        },
        {
            "id": 901,
            "description": "Pix Cofrinho",
            "transaction_amount": 3000,
            "date_created": "2026-09-10T00:00:00.000-03:00",
            "status": "approved",
            "payer_id": 12345,
            "collector": {"id": 999},
            "additional_info": {"items": [{"title": "Pix Cofrinho"}]},
        },
    ]

    resposta = client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})
    assert resposta.status_code == 200, resposta.text

    # A pix do cofrinho virou transferencia para "Economias" (NAO e' despesa).
    linha = _por_external_id(client, "mp-901")
    assert linha["type"] == "transfer"
    assert linha["toAccountId"] == "accEco"

    conta_mp = _conta_mp(client)

    # Os 3.000 que JA existiam (agosto) entram como LANCAMENTO "Saldo inicial" na conta do MP.
    saldo_inicial = client.post(
        "/api/transactions",
        json={
            "id": "tSaldo",
            "workspaceId": "wMP",
            "type": "income",
            "description": "Saldo inicial",
            "amount": 3000,
            "date": "2026-08-01",
            "accountId": conta_mp["id"],
            "categoryId": "cSaldo",
            "categorySource": "system",
            "status": "paid",
            "tags": [],
        },
    )
    assert saldo_inicial.status_code in (200, 201), saldo_inicial.text

    # O saldo do MP reflete a realidade: 3.000 (agosto) + 2.000 - 3.000 = 2.000.
    assert _conta_mp(client)["balance"] == 2000.0
    # "Economias" recebeu o aporte: 3.000.
    assert _conta_por_id(client, "accEco")["balance"] == 3000.0

    # Sincronizar de novo NAO muda nada (idempotente: o destino nao credita de novo).
    client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})
    assert _conta_mp(client)["balance"] == 2000.0
    assert _conta_por_id(client, "accEco")["balance"] == 3000.0
# 🧪 [FIM: TESTE - CENARIO COFRINHO INVESTIMENTO REFLETE A REALIDADE]


# 🧪 [INÍCIO: TESTE - REGRA PERMANENTE APLICADA AO HISTORICO REFLETE A REALIDADE]
def test_regra_permanente_aplicada_ao_historico_reflete_a_realidade(
    client: TestClient,
    mercadopago_ligado: None,
    mercadopago_falsa: MercadoPagoFalsa,
) -> None:
    """Caminho do usuario: sincroniza, DEPOIS cria a regra permanente com `applyNow`.

    O lancamento do cofrinho ja' entrou como despesa; ao criar a regra (§47) o motor o converte em
    transferencia para "Economias", reacerta o saldo e credita o destino. O numero final tem de ser
    o mesmo do cenario "regra antes do sync": MP = 2.000 e Economias = 3.000.
    """
    _base(client)
    client.post(
        "/api/accounts",
        json={
            "id": "accEco",
            "workspaceId": "wMP",
            "name": "Economias",
            "institution": "Corretora",
            "type": "investment",
        },
    )
    client.post(
        "/api/categories",
        json={
            "id": "cSaldo",
            "name": "Saldo inicial",
            "type": "income",
            "categoryKey": "saldo-inicial",
        },
    )
    mercadopago_falsa.pagamentos = [
        {
            "id": 900,
            "description": "Salário",
            "transaction_amount": 2000,
            "date_created": "2026-09-05T00:00:00.000-03:00",
            "status": "approved",
            "payer_id": 999,
            "collector": {"id": 12345},
        },
        {
            "id": 901,
            "description": "Pix Cofrinho",
            "transaction_amount": 3000,
            "date_created": "2026-09-10T00:00:00.000-03:00",
            "status": "approved",
            "payer_id": 12345,
            "collector": {"id": 999},
            "additional_info": {"items": [{"title": "Pix Cofrinho"}]},
        },
    ]

    # 1) Sincroniza SEM regra: o Pix entra como despesa.
    resposta = client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})
    assert resposta.status_code == 200, resposta.text
    assert _por_external_id(client, "mp-901")["type"] == "expense"

    # 2) Registra o ponto de partida (o dinheiro que JA existia) como LANCAMENTO.
    conta_mp = _conta_mp(client)
    client.post(
        "/api/transactions",
        json={
            "id": "tSaldo",
            "workspaceId": "wMP",
            "type": "income",
            "description": "Saldo inicial",
            "amount": 3000,
            "date": "2026-08-01",
            "accountId": conta_mp["id"],
            "categoryId": "cSaldo",
            "categorySource": "system",
            "status": "paid",
            "tags": [],
        },
    )

    # 3) Cria a regra permanente por nome, aplicando aos lancamentos anteriores.
    criada = client.post(
        "/api/categoryRules",
        json={
            "kind": "merchant",
            "pattern": "Pix Cofrinho",
            "type": "transfer",
            "toAccountId": "accEco",
            "applyNow": True,
        },
    )
    assert criada.status_code == 201, criada.text
    assert criada.json()["applied"] >= 1

    # O Pix virou transferencia e o saldo reflete a realidade.
    linha = _por_external_id(client, "mp-901")
    assert linha["type"] == "transfer"
    assert linha["toAccountId"] == "accEco"
    assert _conta_mp(client)["balance"] == 2000.0
    assert _conta_por_id(client, "accEco")["balance"] == 3000.0
# 🧪 [FIM: TESTE - REGRA PERMANENTE APLICADA AO HISTORICO REFLETE A REALIDADE]


# 🧪 [INÍCIO: TESTE - SYNC SINALIZA SALDO SEM PONTO DE PARTIDA]
def test_sync_sinaliza_saldo_sem_ponto_de_partida(
    client: TestClient,
    mercadopago_ligado: None,
    mercadopago_falsa: MercadoPagoFalsa,
) -> None:
    """Sem o lancamento "Saldo inicial", o sync SINALIZA quando o saldo fica negativo.

    O saldo de uma conta `app` e' o resultado das movimentacoes; se a janela importada nao cobre o
    dinheiro que JA existia, o numero fica negativo sem justificativa. O resumo sinaliza
    (`saldoSemPontoDePartida`) para a tela orientar a registrar o ponto de partida (um LANCAMENTO).
    Com o lancamento registrado, a sinalizacao some.
    """
    _base(client)
    mercadopago_falsa.pagamentos = [
        {
            "id": 901,
            "description": "Pix Cofrinho",
            "transaction_amount": 3000,
            "date_created": "2026-09-10T00:00:00.000-03:00",
            "status": "approved",
            "payer_id": 12345,
            "collector": {"id": 999},
        },
    ]

    # So' a saida foi importada: saldo -3.000 e sem "Saldo inicial" -> sinaliza.
    primeira = client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"}).json()
    assert primeira["saldoSemPontoDePartida"] is True
    assert _conta_mp(client)["balance"] == -3000.0

    # Registra o ponto de partida como LANCAMENTO (nunca um campo da conta).
    client.post(
        "/api/categories",
        json={
            "id": "cSaldo",
            "name": "Saldo inicial",
            "type": "income",
            "categoryKey": "saldo-inicial",
        },
    )
    conta_mp = _conta_mp(client)
    client.post(
        "/api/transactions",
        json={
            "id": "tSaldo",
            "workspaceId": "wMP",
            "type": "income",
            "description": "Saldo inicial",
            "amount": 3000,
            "date": "2026-08-01",
            "accountId": conta_mp["id"],
            "categoryId": "cSaldo",
            "categorySource": "system",
            "status": "paid",
            "tags": [],
        },
    )

    # Com o ponto de partida, o saldo zera e a sinalizacao some.
    segunda = client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"}).json()
    assert segunda["saldoSemPontoDePartida"] is False
    assert _conta_mp(client)["balance"] == 0.0
# 🧪 [FIM: TESTE - SYNC SINALIZA SALDO SEM PONTO DE PARTIDA]


def test_trazer_de_volta_recria_como_transferencia(
    client: TestClient,
    mercadopago_ligado: None,
    mercadopago_falsa: MercadoPagoFalsa,
) -> None:
    """O \"trazer de volta\" recria o lancamento desfeito JA como `transfer` (o bug relatado)."""
    _base(client)
    client.post(
        "/api/accounts",
        json={
            "id": "accDest",
            "workspaceId": "wMP",
            "name": "Conta Corrente",
            "type": "checking",
            "balance": 0,
        },
    )
    mercadopago_falsa.pagamentos = [_pagamento_transferencia()]
    _regra_de_transferencia(client, "accDest")

    primeira = client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})
    assert primeira.status_code == 200, primeira.text
    lote = client.get("/api/importJobs").json()[0]
    assert client.post(f"/api/imports/{lote['id']}/undo").json()["removed"] == 1

    com_retorno = client.post(
        "/api/mercadopago/sync",
        json={"workspaceId": "wMP", "trazerDeVolta": True},
    )
    assert com_retorno.status_code == 200, com_retorno.text
    assert com_retorno.json()["transactionsRestored"] == 1

    linha = _por_external_id(client, "mp-700")
    assert linha["type"] == "transfer"
    assert linha["toAccountId"] == "accDest"
    assert _conta_por_id(client, "accDest")["balance"] == 200.0
# 🧪 [FIM: TESTE - REGRA DE TRANSFERENCIA NO MERCADO PAGO]


# 🧪 [INÍCIO: TESTE - TRANSFERENCIA PARA A MESMA CONTA SOMA NO SALDO]
def test_transferencia_para_a_mesma_conta_soma_no_saldo(
    client: TestClient,
    mercadopago_ligado: None,
    mercadopago_falsa: MercadoPagoFalsa,
) -> None:
    """§47: destino = origem → vale a ponta de DESTINO: o valor ENTRA na conta (o Desfazer tira).

    Caso real (resgate do cofrinho do Mercado Pago, que nao e' uma conta do app): a ponta de destino
    e' a propria conta, e o valor tem que aparecer no saldo dela.
    """
    _base(client)
    mercadopago_falsa.pagamentos = []
    client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})  # cria a conta sincronizada
    conta = _conta_mp(client)
    _regra_de_transferencia(client, conta["id"])  # destino = a PROPRIA conta
    mercadopago_falsa.pagamentos = [_pagamento_transferencia()]

    assert client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"}).status_code == 200

    linha = _por_external_id(client, "mp-700")
    assert linha["type"] == "transfer"
    assert linha["toAccountId"] == conta["id"]
    # A ponta de DESTINO vale: o valor SOMA na conta (checking, entra no Saldo).
    assert _conta_por_id(client, conta["id"])["balance"] == 200.0

    lote = client.get("/api/importJobs").json()[0]
    assert client.post(f"/api/imports/{lote['id']}/undo").json()["removed"] == 1
    # E o Desfazer tira o valor: nada de residuo com ZERO transacoes.
    assert client.get("/api/transactions").json() == []
    assert _conta_por_id(client, conta["id"])["balance"] == 0.0
# 🧪 [FIM: TESTE - TRANSFERENCIA PARA A MESMA CONTA SOMA NO SALDO]


# 🧪 [INÍCIO: TESTE - REGRA DE TRANSFERENCIA ACERTA AS DUAS PONTAS NO SYNC]
def test_regra_de_transferencia_acerta_as_duas_pontas_no_sync(
    client: TestClient,
    mercadopago_ligado: None,
    mercadopago_falsa: MercadoPagoFalsa,
) -> None:
    """§47: o par ensinado e' SIMETRICO — a DIRECAO do lancamento decide onde o valor ENTRA.

    Caso do usuario: um Pix ENVIADO (o dinheiro SAIU da carteira do Mercado Pago) numa regra que
    ensina o par "Economias"/"Mercado Pago" chega ao COFRINHO — Economias recebe +200 e a carteira
    paga -200. E' o reconhecimento AUTOMATICO do sentido: o valor entra na conta em que ele
    realmente entrou, sem reensinar a regra (e a origem e' debitada de verdade — era o furo do
    sync, que so' creditava o destino).
    """
    _base(client)
    client.post(
        "/api/accounts",
        json={
            "id": "accEco",
            "workspaceId": "wMP",
            "name": "Economias",
            "type": "investment",
            "balance": 0,
        },
    )
    mercadopago_falsa.pagamentos = []
    client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})  # cria a conta sincronizada
    conta = _conta_mp(client)
    _regra_de_transferencia(client, conta["id"], origem="accEco")
    mercadopago_falsa.pagamentos = [_pagamento_transferencia()]

    assert client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"}).status_code == 200

    linha = _por_external_id(client, "mp-700")
    assert linha["type"] == "transfer"
    # O dinheiro saiu da CARTEIRA (origem) e entrou no COFRINHO (destino): o par virou pelo sentido.
    assert linha["accountId"] == conta["id"]
    assert linha["toAccountId"] == "accEco"
    assert _conta_por_id(client, "accEco")["balance"] == 200.0
    assert _conta_por_id(client, conta["id"])["balance"] == -200.0
# 🧪 [FIM: TESTE - REGRA DE TRANSFERENCIA ACERTA AS DUAS PONTAS NO SYNC]


# 🧪 [INÍCIO: TESTE - MESMO PAR, DIRECAO INVERSA, ORIENTA PELA DIRECAO DO IMPORT]
def test_regra_de_transferencia_orienta_pela_direcao_do_import(
    client: TestClient,
    mercadopago_ligado: None,
    mercadopago_falsa: MercadoPagoFalsa,
) -> None:
    """§47: o MESMO par ensinado, com um Pix RECEBIDO, faz o caminho inverso (o cofrinho paga).

    E' o caso dos 157 "Saldo Mercado Pago" (dinheiro que saiu do cofrinho para a carteira): a
    leitura do provedor diz que o dinheiro ENTROU na carteira — ela e' o DESTINO e o cofrinho, a
    ORIGEM. Nada muda na regra: so' o sentido de cada lancamento sincronizado.
    """
    _base(client)
    client.post(
        "/api/accounts",
        json={
            "id": "accEco",
            "workspaceId": "wMP",
            "name": "Economias",
            "type": "investment",
            "balance": 0,
        },
    )
    mercadopago_falsa.pagamentos = []
    client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})
    conta = _conta_mp(client)
    _regra_de_transferencia(client, conta["id"], origem="accEco")
    mercadopago_falsa.pagamentos = [_pagamento_transferencia_recebida()]

    assert client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"}).status_code == 200

    linha = _por_external_id(client, "mp-701")
    assert linha["type"] == "transfer"
    # O dinheiro entrou na CARTEIRA (destino) e saiu do COFRINHO (origem): a leitura foi literal.
    assert linha["accountId"] == "accEco"
    assert linha["toAccountId"] == conta["id"]
    assert _conta_por_id(client, "accEco")["balance"] == -300.0
    assert _conta_por_id(client, conta["id"])["balance"] == 300.0
# 🧪 [FIM: TESTE - MESMO PAR, DIRECAO INVERSA, ORIENTA PELA DIRECAO DO IMPORT]


# 🧪 [INÍCIO: TESTE - DESFAZER RECALCULA O SALDO DA CONTA DO PROVEDOR]
def test_desfazer_recalcula_o_saldo_da_conta_do_provedor(
    client: TestClient,
    db_session: Session,
    mercadopago_ligado: None,
    mercadopago_falsa: MercadoPagoFalsa,
) -> None:
    """§F1: o saldo da conta do provedor e DERIVADO das movimentacoes — o Desfazer recomputa.

    Regressao do relato: sobrava 114,80 na conta do Mercado Pago mesmo com ZERO transacoes, porque
    o Desfazer so revertia o efeito da linha (`apply_effect`).
    """
    _base(client)
    client.post(
        "/api/accounts",
        json={
            "id": "accDest",
            "workspaceId": "wMP",
            "name": "Conta Corrente",
            "type": "checking",
            "balance": 0,
        },
    )
    mercadopago_falsa.pagamentos = [_pagamento_transferencia()]
    _regra_de_transferencia(client, "accDest")
    assert client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"}).status_code == 200
    conta = _conta_mp(client)

    # Residuo legado: o saldo da conta do provedor fica "sujo" (foi o que o bug deixou gravado).
    suja = db_session.get(Account, conta["id"])
    assert suja is not None
    suja.balance = 114.80
    db_session.commit()

    lote = client.get("/api/importJobs").json()[0]
    assert client.post(f"/api/imports/{lote['id']}/undo").json()["removed"] == 1

    # O Desfazer recomputa: sem movimentacoes, a conta do provedor vai a ZERO de verdade.
    db_session.expire_all()
    assert db_session.get(Account, conta["id"]).balance == 0.0
# 🧪 [FIM: TESTE - DESFAZER RECALCULA O SALDO DA CONTA DO PROVEDOR]


# 🧪 [INÍCIO: TESTE - PAGAMENTOS PAGINAM POR OFFSET]
def test_pagamentos_paginam_por_offset(monkeypatch: pytest.MonkeyPatch) -> None:
    """O Mercado Pago usa `offset`/`limit` (nao o cursor da Pluggy) e exige datas ISO."""
    cliente = MercadoPagoClient("https://api.mercadopago.com", access_token="t")
    chamadas: list[dict[str, object]] = []
    pagina_cheia = [
        {"id": indice} for indice in range(mercadopago_service.TAMANHO_DA_PAGINA)
    ]
    paginas = [{"results": pagina_cheia}, {"results": [{"id": 999}]}]

    def falso_pedir(
        metodo: str,
        caminho: str,
        *,
        token: str,
        json: dict[str, object] | None = None,
        params: dict[str, object] | None = None,
    ) -> dict[str, object]:
        chamadas.append({"caminho": caminho, "params": params or {}})
        return paginas[len(chamadas) - 1]

    monkeypatch.setattr(cliente, "_pedir", falso_pedir)

    pagamentos = cliente.list_payments("123", begin_date="2026-01-01", end_date="2026-01-31")

    assert len(pagamentos) == mercadopago_service.TAMANHO_DA_PAGINA + 1
    assert chamadas[0]["caminho"] == "/v1/payments/search"
    assert chamadas[0]["params"]["offset"] == 0
    assert chamadas[1]["params"]["offset"] == mercadopago_service.TAMANHO_DA_PAGINA
    assert chamadas[0]["params"]["range"] == "date_created"
    assert chamadas[0]["params"]["begin_date"] == "2026-01-01T00:00:00.000-03:00"
    assert chamadas[0]["params"]["end_date"] == "2026-01-31T23:59:59.999-03:00"


# ============ gate do dono (config pura) ============
# 🧪 [FIM: TESTE - PAGAMENTOS PAGINAM POR OFFSET]


# 🧪 [INÍCIO: TESTE - LIGAR]
def _ligar(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "mercadopago_enabled", True)
    monkeypatch.setattr(settings, "mercadopago_client_id", "client-id")
    monkeypatch.setattr(settings, "mercadopago_client_secret", "client-secret")
    monkeypatch.setattr(settings, "mercadopago_access_token", "")
# 🧪 [FIM: TESTE - LIGAR]


# 🧪 [INÍCIO: TESTE - GATE DESLIGADO NEGA]
def test_gate_desligado_nega(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "mercadopago_enabled", False)
    monkeypatch.setattr(settings, "mercadopago_owner_user_ids", "")
    monkeypatch.setattr(settings, "mercadopago_owner_emails", "")

    assert settings.is_mercadopago_owner("dono", "dono@exemplo.com") is False
# 🧪 [FIM: TESTE - GATE DESLIGADO NEGA]


# 🧪 [INÍCIO: TESTE - GATE CASA POR ID OU EMAIL]
def test_gate_casa_por_id_ou_email(monkeypatch: pytest.MonkeyPatch) -> None:
    _ligar(monkeypatch)
    monkeypatch.setattr(settings, "mercadopago_owner_user_ids", "dono-1")
    monkeypatch.setattr(settings, "mercadopago_owner_emails", "eu@exemplo.com")

    assert settings.is_mercadopago_owner("dono-1", "") is True
    assert settings.is_mercadopago_owner("", "EU@exemplo.com") is True
    assert settings.is_mercadopago_owner("outro", "outro@exemplo.com") is False
# 🧪 [FIM: TESTE - GATE CASA POR ID OU EMAIL]


# 🧪 [INÍCIO: TESTE - GATE SEM DONO EM PRODUCAO NEGA TODOS]
def test_gate_sem_dono_em_producao_nega_todos(monkeypatch: pytest.MonkeyPatch) -> None:
    """Seguro por padrao: a versao comercializada nunca expoe a funcao por esquecimento."""
    _ligar(monkeypatch)
    monkeypatch.setattr(settings, "mercadopago_owner_user_ids", "")
    monkeypatch.setattr(settings, "mercadopago_owner_emails", "")
    monkeypatch.setattr(settings, "app_env", "production")

    assert settings.is_mercadopago_owner("qualquer", "qualquer@exemplo.com") is False
# 🧪 [FIM: TESTE - GATE SEM DONO EM PRODUCAO NEGA TODOS]


# 🧪 [INÍCIO: TESTE - GATE SEM DONO EM DEV LIBERA]
def test_gate_sem_dono_em_dev_libera(monkeypatch: pytest.MonkeyPatch) -> None:
    _ligar(monkeypatch)
    monkeypatch.setattr(settings, "mercadopago_owner_user_ids", "")
    monkeypatch.setattr(settings, "mercadopago_owner_emails", "")
    monkeypatch.setattr(settings, "app_env", "development")

    assert settings.is_mercadopago_owner("qualquer", "qualquer@exemplo.com") is True


# ============ endpoints (Mercado Pago simulado) ============
# 🧪 [FIM: TESTE - GATE SEM DONO EM DEV LIBERA]


# 🧪 [INÍCIO: TESTE - MERCADO PAGO FALSA]
class MercadoPagoFalsa:
    """Dublê do cliente: mesma superfície usada pelo router, sem rede."""

    def __init__(self) -> None:
        self.perfil: dict[str, object] = {"id": 12345}
        # Recebido (collector = nos), pago (payer = nos) e um recusado (deve ser ignorado).
        self.pagamentos: list[dict[str, object]] = [
            {
                "id": 1,
                "description": "Salário",
                "transaction_amount": 8500,
                "date_created": "2026-07-05T00:00:00.000-03:00",
                "status": "approved",
                "payer_id": 999,
                "collector": {"id": 12345},
            },
            {
                "id": 2,
                "description": "Supermercado Extra",
                "transaction_amount": 320.5,
                "date_created": "2026-07-06T00:00:00.000-03:00",
                "status": "approved",
                "payer_id": 12345,
                "collector": {"id": 999},
            },
            {
                "id": 3,
                "description": "Compra recusada",
                "transaction_amount": 100,
                "date_created": "2026-07-07T00:00:00.000-03:00",
                "status": "rejected",
                "payer_id": 12345,
                "collector": {"id": 999},
            },
            {
                # Repasse recebido: o pagador vem so no objeto `payer` (sem `collector`).
                "id": 4,
                "transaction_amount": 1000,
                "date_created": "2026-07-08T00:00:00.000-03:00",
                "status": "approved",
                "payer": {"id": 999},
                "operation_type": "partition_transfer",
                "payment_type_id": "account_money",
                "payment_method_id": "account_money",
            },
        ]
        self.erro: Exception | None = None
        # Erro ESPECIFICO do `get_payment`: permite testar o 404 do webhook sem derrubar o
        # `/users/me` (que vem antes e usa `erro`).
        self.erro_pagamento: Exception | None = None
        # Detalhe por id, usado pelo webhook (`/v1/payments/{id}`).
        self.detalhes: dict[str, dict[str, object]] = {}

    def get_payment(self, payment_id: str) -> dict[str, object]:
        if self.erro_pagamento:
            raise self.erro_pagamento
        if self.erro:
            raise self.erro
        return dict(self.detalhes.get(str(payment_id), {}))

    def get_user(self) -> dict[str, object]:
        if self.erro:
            raise self.erro
        return self.perfil

    def list_payments(
        self,
        user_id: str,
        begin_date: str | None = None,
        end_date: str | None = None,
        limite_paginas: int = 10,
    ) -> list[dict[str, object]]:
        if self.erro:
            raise self.erro
        return self.pagamentos


@pytest.fixture
# 🧪 [FIM: TESTE - MERCADO PAGO FALSA]
# 🧪 [INÍCIO: TESTE - MERCADOPAGO FALSA]
def mercadopago_falsa(monkeypatch: pytest.MonkeyPatch) -> MercadoPagoFalsa:
    falsa = MercadoPagoFalsa()
    monkeypatch.setattr(mercadopago_router, "_cliente", lambda: falsa)
    return falsa


@pytest.fixture
# 🧪 [FIM: TESTE - MERCADOPAGO FALSA]
# 🧪 [INÍCIO: TESTE - MERCADOPAGO LIGADO]
def mercadopago_ligado(monkeypatch: pytest.MonkeyPatch) -> None:
    """Funcao ligada, configurada e sem dono fixo (dev) — cenario do dono local."""
    _ligar(monkeypatch)
    monkeypatch.setattr(settings, "mercadopago_owner_user_ids", "")
    monkeypatch.setattr(settings, "mercadopago_owner_emails", "")
    monkeypatch.setattr(settings, "app_env", "development")
# 🧪 [FIM: TESTE - MERCADOPAGO LIGADO]


# 🧪 [INÍCIO: TESTE - BASE]
def _base(client: TestClient, headers: dict[str, str] | None = None) -> None:
    cabecalhos = headers or {}
    client.post(
        "/api/workspaces",
        json={"id": "wMP", "name": "Mercado Pago", "type": "personal"},
        headers=cabecalhos,
    )
    client.post(
        "/api/categories",
        json={"id": "cSal", "name": "Salário", "type": "income"},
        headers=cabecalhos,
    )
    client.post(
        "/api/categories",
        json={"id": "cAli", "name": "Alimentação", "type": "expense"},
        headers=cabecalhos,
    )
# 🧪 [FIM: TESTE - BASE]


# 🧪 [INÍCIO: TESTE - CONTA MP]
def _conta_mp(client: TestClient) -> dict[str, Any]:
    """A conta SINCRONIZADA do Mercado Pago no workspace do teste (e' a que tem `externalId`)."""
    contas = [
        a
        for a in client.get("/api/accounts").json()
        if a["workspaceId"] == "wMP" and a.get("externalId")
    ]
    assert contas, "a conta sincronizada deveria existir"
    return contas[0]
# 🧪 [FIM: TESTE - CONTA MP]


# 🧪 [INÍCIO: TESTE - POR EXTERNAL ID]
def _por_external_id(client: TestClient, external_id: str) -> dict[str, Any]:
    """O lancamento do provedor (identidade `mp-<id>`)."""
    for lancamento in client.get("/api/transactions").json():
        if lancamento["externalId"] == external_id:
            return lancamento
    raise AssertionError(f"lancamento {external_id} nao encontrado")
# 🧪 [FIM: TESTE - POR EXTERNAL ID]


# 🧪 [INÍCIO: TESTE - STATUS DESLIGADO NAO E DONO]
def test_status_desligado_nao_e_dono(client: TestClient) -> None:
    corpo = client.get("/api/mercadopago/status").json()
    assert corpo == {"enabled": False, "configured": False, "isOwner": False}
# 🧪 [FIM: TESTE - STATUS DESLIGADO NAO E DONO]


# 🧪 [INÍCIO: TESTE - STATUS LIGADO MARCA O DONO]
def test_status_ligado_marca_o_dono(client: TestClient, mercadopago_ligado: None) -> None:
    corpo = client.get("/api/mercadopago/status").json()
    assert corpo["enabled"] is True
    assert corpo["isOwner"] is True
# 🧪 [FIM: TESTE - STATUS LIGADO MARCA O DONO]


# 🧪 [INÍCIO: TESTE - SYNC DESLIGADO RESPONDE 404]
def test_sync_desligado_responde_404(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Desligada, a funcao nem revela que existe."""
    # A precondicao e DITA aqui (nao presumida do ambiente): no build do deploy a funcao pode
    # estar ligada, e ai quem responde e o gate do dono (403) em vez do 404.
    monkeypatch.setattr(settings, "mercadopago_enabled", False)

    resposta = client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})
    assert resposta.status_code == 404
# 🧪 [FIM: TESTE - SYNC DESLIGADO RESPONDE 404]


# 🧪 [INÍCIO: TESTE - SYNC TRAZ PAGAMENTOS E CALCULA O SALDO]
def test_sync_traz_pagamentos_e_calcula_o_saldo(
    client: TestClient, mercadopago_ligado: None, mercadopago_falsa: MercadoPagoFalsa
) -> None:
    _base(client)

    resumo = client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"}).json()

    assert resumo["accountsCreated"] == 1
    # O pagamento recusado NAO entra (nao aconteceu). Entram o recebido, o pago e o repasse.
    assert resumo["transactionsCreated"] == 3

    contas = [a for a in client.get("/api/accounts").json() if a["workspaceId"] == "wMP"]
    assert contas[0]["externalId"] == "mp:12345"
    # O saldo e a soma das movimentacoes (8500 + 1000 recebidos - 320.5 pago).
    assert contas[0]["balance"] == 9179.5

    lancamentos = {str(t["externalId"]): t for t in client.get("/api/transactions").json()}
    assert set(lancamentos) == {"mp-1", "mp-2", "mp-4"}
    assert lancamentos["mp-1"]["type"] == "income"
    assert lancamentos["mp-1"]["amount"] == 8500
    assert lancamentos["mp-1"]["categoryId"] == "cSal"
    assert lancamentos["mp-2"]["type"] == "expense"
    assert lancamentos["mp-2"]["amount"] == 320.5
    assert lancamentos["mp-2"]["categoryId"] == "cAli"
    assert lancamentos["mp-4"]["type"] == "income"
    assert lancamentos["mp-4"]["description"] == "Saldo Mercado Pago"
    assert lancamentos["mp-1"]["accountId"] == contas[0]["id"]

    jobs = [j for j in client.get("/api/importJobs").json() if j["workspaceId"] == "wMP"]
    assert jobs[0]["format"] == "Mercado Pago"
    assert jobs[0]["imported"] == 3
# 🧪 [FIM: TESTE - SYNC TRAZ PAGAMENTOS E CALCULA O SALDO]


# 🧪 [INÍCIO: TESTE - SYNC DE NOVO NAO DUPLICA]
def test_sync_de_novo_nao_duplica(
    client: TestClient, mercadopago_ligado: None, mercadopago_falsa: MercadoPagoFalsa
) -> None:
    """Idempotencia por `externalId`: sincronizar de novo atualiza o saldo, nao duplica."""
    _base(client)

    client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})
    segunda = client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"}).json()

    assert segunda["transactionsCreated"] == 0
    assert segunda["transactionsSkipped"] == 3
    assert segunda["transactionsIgnored"] == 0
    assert segunda["accountsUpdated"] == 1
    assert segunda["accountsCreated"] == 0
    assert len(client.get("/api/transactions").json()) == 3
# 🧪 [FIM: TESTE - SYNC DE NOVO NAO DUPLICA]


# 🧪 [INÍCIO: TESTE - SYNC NAO REESCREVE A ORGANIZACAO DA CONTA]
def test_sync_nao_reescreve_a_organizacao_da_conta(
    client: TestClient, mercadopago_ligado: None, mercadopago_falsa: MercadoPagoFalsa
) -> None:
    """O nome que o usuario deu a conta sobrevive a sincronizacao (§50/§F3).

    Antes o `setattr` de TODO o mapeamento reescrevia a conta a cada `POST /api/mercadopago/sync`:
    um nome renomeado voltava a ser "Mercado Pago" (e a cor/icone/tipo tambem).
    """
    _base(client)
    client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})
    conta = _conta_mp(client)

    # O usuario ajusta a conta pelo formulario — e' o que e' DELE.
    ajuste = client.put(
        f"/api/accounts/{conta['id']}",
        json={"name": "Carteira MP", "color": "#22c55e", "type": "digital"},
    )
    assert ajuste.status_code == 200, ajuste.text

    client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})

    depois = _conta_mp(client)
    assert depois["name"] == "Carteira MP"
    assert depois["color"] == "#22c55e"
    assert depois["type"] == "digital"
    # O que e' do PROVEDOR continua sendo atualizado: a identidade que liga ao Mercado Pago.
    assert depois["externalId"] == "mp:12345"
    # E o saldo continua sendo recalculado pelo servidor (nao foi congelado pelo ajuste).
    assert depois["balance"] == 9179.5
# 🧪 [FIM: TESTE - SYNC NAO REESCREVE A ORGANIZACAO DA CONTA]


# 🧪 [INÍCIO: TESTE - SYNC RECONCILIA O STATUS DO PAGAMENTO J]
def test_sync_reconcilia_o_status_do_pagamento_ja_importado(
    client: TestClient, mercadopago_ligado: None, mercadopago_falsa: MercadoPagoFalsa
) -> None:
    """§58: `authorized` (pending_capture) entra PAGO — a captura nao segura a contabilizacao.

    Cenario real (visto em producao): um pagamento no CARTAO DE DEBITO do Mercado Pago nasce
    `authorized` e so vira `approved` na CAPTURA, dias depois. Antes o lancamento ficava
    "Pendente" para sempre — fora do Total (que conta o realizado, §3) e fora do saldo, mesmo com
    o dinheiro ja tendo saido. Agora a SINCRONIZACAO conta o que veio do extrato; o ESTORNO e que
    devolve o saldo.
    """
    _base(client)
    pagamento: dict[str, object] = {
        "id": 77,
        "description": "Compra no debito",
        "transaction_amount": 10.92,
        "date_created": "2026-09-15T20:56:28.000-04:00",
        "status": "authorized",
        "payer_id": 12345,  # o dono paga -> despesa
        "collector_id": 999,
        "payment_type_id": "account_money",
    }
    mercadopago_falsa.pagamentos = [pagamento]

    primeiro = client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"}).json()
    assert primeiro["transactionsCreated"] == 1
    assert primeiro["statusUpdated"] == 0
    assert _por_external_id(client, "mp-77")["status"] == "paid"
    assert _conta_mp(client)["balance"] == -10.92  # ja conta: nao espera a captura

    # Sem mudanca no provedor, a reconciliacao nao "conta" nada.
    segundo = client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"}).json()
    assert segundo["statusUpdated"] == 0
    assert _conta_mp(client)["balance"] == -10.92

    # ESTORNO no provedor: o lancamento sai do realizado e o saldo volta.
    pagamento["status"] = "refunded"
    terceiro = client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"}).json()
    assert terceiro["statusUpdated"] == 1
    assert _por_external_id(client, "mp-77")["status"] == "cancelled"
    assert _conta_mp(client)["balance"] == 0
# 🧪 [FIM: TESTE - SYNC RECONCILIA O STATUS DO PAGAMENTO J]


# 🧪 [INÍCIO: TESTE - RECONCILIACAO DE STATUS NAO ADIANTA PAR]
def test_reconciliacao_de_status_nao_adianta_parcela_futura(
    client: TestClient, mercadopago_ligado: None, mercadopago_falsa: MercadoPagoFalsa
) -> None:
    """Parcelado: a compra esta `approved`, mas a parcela que ainda nao venceu segue PENDENTE.

    A reconciliacao usa a MESMA regra da criacao (por parcela): tratar `approved` como "todas
    pagas" adiantaria dinheiro que ainda nao saiu — inflaria o saldo e apagaria os Parcelamentos
    Futuros. Este teste falha se alguem "simplificar" a regra para o status do pagamento.
    """
    _base(client)
    base = (date.today() - timedelta(days=10)).isoformat()
    mercadopago_falsa.pagamentos = [
        {
            "id": 101,
            "description": "Compra parcelada",
            "transaction_amount": 300,
            "installment_amount": 100,
            "installments": 3,
            "date_created": f"{base}T12:00:00.000-03:00",
            "status": "approved",
            "payer_id": 12345,
            "collector_id": 999,
        }
    ]

    client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})

    # A 1a parcela venceu (paga); as duas seguintes ainda nao.
    assert _por_external_id(client, "mp-101-1")["status"] == "paid"
    assert _por_external_id(client, "mp-101-2")["status"] == "pending"
    assert _por_external_id(client, "mp-101-3")["status"] == "pending"

    # Sincronizar de novo nao "adianta" nada: o alvo por PARCELA ja e o que esta gravado.
    segundo = client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"}).json()
    assert segundo["statusUpdated"] == 0
    assert _por_external_id(client, "mp-101-2")["status"] == "pending"
# 🧪 [FIM: TESTE - RECONCILIACAO DE STATUS NAO ADIANTA PAR]


# 🧪 [INÍCIO: TESTE - SYNC CANCELA O LANCAMENTO QUANDO O PROV]
def test_sync_cancela_o_lancamento_quando_o_provedor_estorna(
    client: TestClient, mercadopago_ligado: None, mercadopago_falsa: MercadoPagoFalsa
) -> None:
    """Estorno/cancelamento no provedor tira o lancamento do realizado e devolve o saldo."""
    _base(client)
    pagamento: dict[str, object] = {
        "id": 88,
        "description": "Compra estornada",
        "transaction_amount": 50,
        "date_created": "2026-09-10T10:00:00.000-04:00",
        "status": "approved",
        "payer_id": 12345,
        "collector_id": 999,
    }
    mercadopago_falsa.pagamentos = [pagamento]

    client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})
    assert _por_external_id(client, "mp-88")["status"] == "paid"
    assert _conta_mp(client)["balance"] == -50

    pagamento["status"] = "refunded"
    segundo = client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"}).json()

    assert segundo["statusUpdated"] == 1
    assert _por_external_id(client, "mp-88")["status"] == "cancelled"
    assert _conta_mp(client)["balance"] == 0  # o valor voltou
# 🧪 [FIM: TESTE - SYNC CANCELA O LANCAMENTO QUANDO O PROV]


# 🧪 [INÍCIO: TESTE - RECONCILIACAO DE STATUS NAO TOCA LANCAM]
def test_reconciliacao_de_status_nao_toca_lancamento_de_outra_origem(
    client: TestClient,
    db_session: Session,
    mercadopago_ligado: None,
    mercadopago_falsa: MercadoPagoFalsa,
) -> None:
    """So linhas `source="mercadopago"` sao reconciliadas — arquivo/manual nunca.

    O `externalId` do provedor e a identidade do dedup: se uma linha de ARQUIVO carregasse o
    mesmo id, mexer nela seria reescrever o extrato importado — o que nao pode acontecer.
    """
    _base(client)
    db_session.add(
        Transaction(
            id="tArquivo",
            workspaceId="wMP",
            type="expense",
            description="Veio do extrato em PDF",
            amount=10.92,
            date="2026-09-15",
            accountId="",
            status="pending",
            source="pdf",
            externalId="mp-77",
        )
    )
    db_session.commit()

    mercadopago_falsa.pagamentos = [
        {
            "id": 77,
            "description": "Compra no debito",
            "transaction_amount": 10.92,
            "date_created": "2026-09-15T20:56:28.000-04:00",
            "status": "approved",
            "payer_id": 12345,
            "collector_id": 999,
        }
    ]
    resumo = client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"}).json()

    assert resumo["statusUpdated"] == 0
    assert _por_external_id(client, "mp-77")["status"] == "pending"
# 🧪 [FIM: TESTE - RECONCILIACAO DE STATUS NAO TOCA LANCAM]


# 🧪 [INÍCIO: TESTE - REGRA PERSISTENTE CATEGORIZA A PROXIMA ]
def test_regra_persistente_categoriza_a_proxima_compra(
    client: TestClient, mercadopago_ligado: None, mercadopago_falsa: MercadoPagoFalsa
) -> None:
    """Categorizar UMA vez vira regra: a proxima compra do mesmo estabelecimento entra certa.

    E o pedido do usuario: a legenda do provedor muda, mas o estabelecimento e o mesmo — a
    regra aprendida tem de sobreviver a isso (aqui o provedor ate OMITE o nome estruturado
    na segunda compra, entao a regra casa pelo fator `unknown`).
    """
    _base(client)
    mercadopago_falsa.pagamentos = [
        {
            "id": 10,
            "transaction_amount": 30,
            "date_created": "2026-07-10T00:00:00.000-03:00",
            "status": "approved",
            "payer_id": 12345,
            "collector": {"id": 999},
            "payment_type_id": "credit_card",
            "description": "Compra via QR Code",
            "additional_info": {"items": [{"title": "Uber do Brasil"}]},
        }
    ]
    client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})

    # O usuario categoriza como Transporte e marca "categorizacao permanente".
    client.post("/api/categories", json={"id": "cTra", "name": "Transporte", "type": "expense"})
    criada = client.post(
        "/api/categoryRules",
        json={
            "kind": "merchant",
            "pattern": "Uber do Brasil",
            "categoryId": "cTra",
            "type": "expense",
            "source": "",
            "applyNow": True,
        },
    )
    assert criada.status_code == 201, criada.text
    assert criada.json()["applied"] == 1

    # Proxima compra: legenda diferente e SEM o nome estruturado do estabelecimento.
    mercadopago_falsa.pagamentos = [
        {
            "id": 11,
            "transaction_amount": 25,
            "date_created": "2026-07-11T00:00:00.000-03:00",
            "status": "approved",
            "payer_id": 12345,
            "collector": {"id": 999},
            "payment_type_id": "credit_card",
            "description": "Uber do Brasil * Viagem",
        }
    ]
    client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})

    novo = next(
        t for t in client.get("/api/transactions").json() if t["externalId"] == "mp-11"
    )
    assert novo["categoryId"] == "cTra"
    assert novo["categorySource"] == "rule"
    # O fator veio como `unknown` (provedor omitiu o nome estruturado) — e mesmo assim casou.
    assert novo["counterparties"][0]["kind"] == "unknown"
    assert novo["counterparties"][0]["name"] == "Uber do Brasil * Viagem"
# 🧪 [FIM: TESTE - REGRA PERSISTENTE CATEGORIZA A PROXIMA ]


# 🧪 [INÍCIO: TESTE - SINCRONIZACAO GRAVA A ORIGEM E O LOTE]
def test_sincronizacao_grava_a_origem_e_o_lote(
    client: TestClient, mercadopago_ligado: None, mercadopago_falsa: MercadoPagoFalsa
) -> None:
    """Trilha de ponta a ponta (§46): origem, lote e pendencia de conferencia no lancamento."""
    _base(client)
    mercadopago_falsa.pagamentos = [
        {
            "id": 60,
            "transaction_amount": 40,
            "date_created": "2026-07-13T00:00:00.000-03:00",
            "status": "approved",
            "payer_id": 12345,
            "collector": {"id": 999},
            "payment_type_id": "credit_card",
            "description": "Padaria",
        }
    ]

    client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})

    jobs = [j for j in client.get("/api/importJobs").json() if j["workspaceId"] == "wMP"]
    lancamento = client.get("/api/transactions").json()[0]

    assert lancamento["source"] == "mercadopago"
    assert lancamento["importJobId"] == jobs[0]["id"]
    assert lancamento["reconciled"] is False
    assert "importado" in lancamento["tags"]
    assert jobs[0]["transactionIds"] == [lancamento["id"]]
# 🧪 [FIM: TESTE - SINCRONIZACAO GRAVA A ORIGEM E O LOTE]


# 🧪 [INÍCIO: TESTE - CARGA DE CARTEIRA E RECEITA E SOMA NO S]
def test_carga_de_carteira_e_receita_e_soma_no_saldo(
    client: TestClient, mercadopago_ligado: None, mercadopago_falsa: MercadoPagoFalsa
) -> None:
    """Ponta unica (§47): o Pix que carrega a carteira e RECEITA e soma no saldo.

    O outro lado e um banco externo que o app nao conhece — sem as duas pontas nao ha como
    tratar como `transfer` (o que anularia a entrada). O valor entra e fica identificavel
    pela categoria "Transferências".
    """
    _base(client)
    mercadopago_falsa.pagamentos = [
        {
            "id": 81,
            "transaction_amount": 200,
            "date_created": "2026-07-11T00:00:00.000-03:00",
            "status": "approved",
            "payer_id": 999,
            "collector": 12345,
            "payment_type_id": "bank_transfer",
        }
    ]

    client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})

    lancamento = client.get("/api/transactions").json()[0]
    conta = [a for a in client.get("/api/accounts").json() if a["workspaceId"] == "wMP"][0]

    assert lancamento["type"] == "income"
    assert lancamento["accountId"] == conta["id"]
    assert conta["balance"] == 200.0
# 🧪 [FIM: TESTE - CARGA DE CARTEIRA E RECEITA E SOMA NO S]


# 🧪 [INÍCIO: TESTE - DESFAZER IMPORTACAO NAO DEIXA O EXTRATO]
def test_desfazer_importacao_nao_deixa_o_extrato_voltar(
    client: TestClient, mercadopago_ligado: None, mercadopago_falsa: MercadoPagoFalsa
) -> None:
    """O DESFEZER prevalece: o extrato continua no provedor, mas nao volta sozinho.

    Era o bug relatado: desfazer apagava os lancamentos no app e, na sincronizacao seguinte,
    eles reapareciam — a deduplicacao so comparava com o que existia no banco naquele momento.
    """
    _base(client)
    client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})
    job = [j for j in client.get("/api/importJobs").json() if j["workspaceId"] == "wMP"][0]

    conta = [a for a in client.get("/api/accounts").json() if a["workspaceId"] == "wMP"][0]
    assert conta["balance"] == 9179.5  # soma das movimentacoes importadas

    desfeito = client.post(f"/api/imports/{job['id']}/undo")
    assert desfeito.status_code == 200, desfeito.text
    assert desfeito.json()["removed"] == 3

    # P1: a conta e `app` (o Mercado Pago nao manda no saldo), entao desfazer REVERTE o efeito.
    assert client.get(f"/api/accounts/{conta['id']}").json()["balance"] == 0.0

    # Sincronizar de novo traz os MESMOS pagamentos do provedor: nenhum pode ser recriado.
    novamente = client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"}).json()
    assert novamente["transactionsCreated"] == 0
    # Sao os DESFEITOS (escolha do usuario), e nao duplicatas — o resumo diz isso.
    assert novamente["transactionsIgnored"] == 3
    assert novamente["transactionsSkipped"] == 0

    lancamentos = [t for t in client.get("/api/transactions").json() if t["workspaceId"] == "wMP"]
    assert lancamentos == []

    # A recusa fica registrada por workspace + externalId (e alimenta o diagnostico).
    ignorados = {i["externalId"] for i in client.get("/api/ignoredMovements").json()}
    assert ignorados == {"mp-1", "mp-2", "mp-4"}
# 🧪 [FIM: TESTE - DESFAZER IMPORTACAO NAO DEIXA O EXTRATO]


# 🧪 [INÍCIO: TESTE - SYNC NAO DEIXA O EXTRATO PARCELADO ACHA]
def test_sync_nao_deixa_o_extrato_parcelado_achatado(
    client: TestClient, mercadopago_ligado: None, mercadopago_falsa: MercadoPagoFalsa
) -> None:
    """Compra em 3x vira 3 lancamentos: o mes da compra nao engole o gasto inteiro.

    Antes a compra parcelada entrava como UMA despesa no mes da compra (o extrato ficava
    "achatado" e a tela de Parcelamentos nao via nada). O saldo passa a contar apenas as
    parcelas ja vencidas.
    """
    _base(client)
    mercadopago_falsa.pagamentos = [
        {
            "id": 90,
            "description": "Notebook",
            "transaction_amount": 3000,
            "installments": 3,
            "installment_amount": 1000,
            "date_created": "2020-01-10T10:00:00.000-03:00",
            "status": "approved",
            "payer_id": 12345,
            "collector": {"id": 999},
        }
    ]

    resumo = client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"}).json()
    assert resumo["transactionsCreated"] == 3

    lancamentos = [t for t in client.get("/api/transactions").json() if t["workspaceId"] == "wMP"]
    assert len(lancamentos) == 3
    assert {t["installmentGroup"] for t in lancamentos} == {"mp-90"}
    assert sorted(t["installmentNumber"] for t in lancamentos) == [1, 2, 3]
    # Datas antigas (2020): as 3 parcelas ja venceram -> todas pagas e contam no saldo.
    assert {t["status"] for t in lancamentos} == {"paid"}
    assert round(sum(t["amount"] for t in lancamentos), 2) == 3000.0

    contas = [a for a in client.get("/api/accounts").json() if a["workspaceId"] == "wMP"]
    assert contas[0]["balance"] == -3000.0
# 🧪 [FIM: TESTE - SYNC NAO DEIXA O EXTRATO PARCELADO ACHA]


# 🧪 [INÍCIO: TESTE - SYNC SUBSTITUI O LANCAMENTO UNICO DAS P]
def test_sync_substitui_o_lancamento_unico_das_parcelas(
    client: TestClient, mercadopago_ligado: None, mercadopago_falsa: MercadoPagoFalsa
) -> None:
    """Quem importou o formato antigo (compra inteira num lancamento) nao fica duplicado.

    O lancamento unico e SUBSTITUIDO pelo conjunto de parcelas: a soma do extrato continua
    igual — muda so a distribuicao no tempo (que e o ponto do conserto).
    """
    _base(client)
    # Primeiro sync sem pagamentos: e o que cria a conta da carteira.
    mercadopago_falsa.pagamentos = []
    client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})
    conta = next(a for a in client.get("/api/accounts").json() if a["workspaceId"] == "wMP")

    # Formato antigo ja gravado (mesmo `externalId` que o pagamento teria sozinho).
    client.post(
        "/api/transactions",
        json={
            "id": "antigo1",
            "workspaceId": "wMP",
            "type": "expense",
            "description": "Notebook",
            "amount": 3000,
            "date": "2020-01-10",
            "categoryId": "cAli",
            "accountId": conta["id"],
            "status": "paid",
            "tags": [],
            "externalId": "mp-90",
        },
    )
    mercadopago_falsa.pagamentos = [
        {
            "id": 90,
            "description": "Notebook",
            "transaction_amount": 3000,
            "installments": 3,
            "installment_amount": 1000,
            "date_created": "2020-01-10T10:00:00.000-03:00",
            "status": "approved",
            "payer_id": 12345,
            "collector": {"id": 999},
        }
    ]

    client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})

    lancamentos = [t for t in client.get("/api/transactions").json() if t["workspaceId"] == "wMP"]
    assert "antigo1" not in {t["id"] for t in lancamentos}
    assert len(lancamentos) == 3
    assert round(sum(t["amount"] for t in lancamentos), 2) == 3000.0
# 🧪 [FIM: TESTE - SYNC SUBSTITUI O LANCAMENTO UNICO DAS P]


# 🧪 [INÍCIO: TESTE - SYNC CONTA O QUE VEIO DO EXTRATO NO SALDO]
def test_sync_conta_o_que_veio_do_extrato_no_saldo(
    client: TestClient, mercadopago_ligado: None, mercadopago_falsa: MercadoPagoFalsa
) -> None:
    """§58: o que veio de sincronizacao entra PAGO — inclusive um pagamento `in_process`.

    Antes ele ficava "Pendente" (fora das Despesas e fora do saldo) ate o provedor capturar: o
    usuario via o dinheiro sair da carteira e o app nao contabilizava.
    """
    _base(client)
    mercadopago_falsa.pagamentos = [
        {
            "id": 91,
            "description": "Assinatura",
            "transaction_amount": 50,
            "date_created": "2026-07-01T10:00:00.000-03:00",
            "status": "in_process",
            "payer_id": 12345,
            "collector": {"id": 999},
        }
    ]

    resumo = client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"}).json()

    assert resumo["transactionsCreated"] == 1
    lancamentos = [t for t in client.get("/api/transactions").json() if t["workspaceId"] == "wMP"]
    assert lancamentos[0]["status"] == "paid"
    assert _conta_mp(client)["balance"] == -50.0
# 🧪 [FIM: TESTE - SYNC CONTA O QUE VEIO DO EXTRATO NO SALDO]


# 🧪 [INÍCIO: TESTE - JANELA DE DIAS RESPEITA O PEDIDO E O TE]
def test_janela_de_dias_respeita_o_pedido_e_o_teto() -> None:
    """`days` deixa buscar um historico maior; sem valor valido vale o padrao do servidor.

    A janela era FIXA (`MERCADOPAGO_BEGIN_DAYS`), e um lancamento mais antigo nao existia para
    o app — a leitura era "os dados vem incompletos".
    """
    padrao = max(1, settings.mercadopago_begin_days)

    assert mercadopago_router._janela_de_dias(365) == 365
    assert mercadopago_router._janela_de_dias("180") == 180
    # Pedido absurdo/zerado nao pode varrer a conta inteira.
    assert mercadopago_router._janela_de_dias(0) == 1
    assert mercadopago_router._janela_de_dias(999999) == mercadopago_router.LIMITE_DE_DIAS
    assert mercadopago_router._janela_de_dias(None) == padrao
    assert mercadopago_router._janela_de_dias("abc") == padrao
# 🧪 [FIM: TESTE - JANELA DE DIAS RESPEITA O PEDIDO E O TE]


# 🧪 [INÍCIO: TESTE - LIMITE DE PAGINAS CRESCE COM A JANELA]
def test_limite_de_paginas_cresce_com_a_janela() -> None:
    """O teto de paginas acompanha a janela pedida.

    Antes eram 10 paginas fixas (500 pagamentos) no cliente: numa janela de meses a busca travava
    no 500o (ordenacao do mais NOVO para o mais ANTIGO) e o mais antigo nao vinha.
    """
    # Buscas CURTAS (janela em horas = 0): o piso de 10 basta.
    assert mercadopago_router._limite_de_paginas(0) == 10
    assert mercadopago_router._limite_de_paginas(30) == 30
    assert mercadopago_router._limite_de_paginas(365) == 365
    # Teto duro: uma requisicao errada nao varre a conta inteira.
    assert mercadopago_router._limite_de_paginas(9999) == mercadopago_router.LIMITE_DE_PAGINAS
# 🧪 [FIM: TESTE - LIMITE DE PAGINAS CRESCE COM A JANELA]


# 🧪 [INÍCIO: TESTE - SYNC BUSCA O PERIODO PEDIDO]
def test_sync_busca_o_periodo_pedido(
    client: TestClient, mercadopago_ligado: None, mercadopago_falsa: MercadoPagoFalsa
) -> None:
    """O periodo escolhido na tela chega ate a API do Mercado Pago."""
    _base(client)
    pedidos: list[tuple[str | None, str | None]] = []
    original = mercadopago_falsa.list_payments

    def espiao(
        user_id: str,
        begin_date: str | None = None,
        end_date: str | None = None,
        limite_paginas: int = 10,
    ) -> list[dict[str, Any]]:
        pedidos.append((begin_date, end_date))
        return original(user_id, begin_date, end_date, limite_paginas)

    mercadopago_falsa.list_payments = espiao  # type: ignore[method-assign]

    resumo = client.post(
        "/api/mercadopago/sync", json={"workspaceId": "wMP", "days": 365}
    ).json()

    assert resumo["days"] == 365
    assert len(pedidos) == 1
    inicio, _fim = pedidos[0]
    assert inicio == (date.today() - timedelta(days=365)).isoformat()
# 🧪 [FIM: TESTE - SYNC BUSCA O PERIODO PEDIDO]


# 🧪 [INÍCIO: TESTE - SYNC NEGADO PARA QUEM NAO E DONO]
def test_sync_negado_para_quem_nao_e_dono(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, mercadopago_falsa: MercadoPagoFalsa
) -> None:
    """O ponto mais sensivel: as credenciais sao globais, entao outro usuario nao pode usar."""
    _ligar(monkeypatch)
    monkeypatch.setattr(settings, "mercadopago_owner_user_ids", "dono-1")
    monkeypatch.setattr(settings, "mercadopago_owner_emails", "")

    resposta = client.post(
        "/api/mercadopago/sync",
        json={"workspaceId": "wMP"},
        headers={"X-User-Id": "outro"},
    )

    assert resposta.status_code == 403, resposta.text
# 🧪 [FIM: TESTE - SYNC NEGADO PARA QUEM NAO E DONO]


# 🧪 [INÍCIO: TESTE - SYNC PERMITIDO PARA O DONO CONFIGURADO]
def test_sync_permitido_para_o_dono_configurado(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, mercadopago_falsa: MercadoPagoFalsa
) -> None:
    _ligar(monkeypatch)
    monkeypatch.setattr(settings, "mercadopago_owner_user_ids", "dono-1")
    monkeypatch.setattr(settings, "mercadopago_owner_emails", "")

    _base(client, headers={"X-User-Id": "dono-1"})

    resposta = client.post(
        "/api/mercadopago/sync",
        json={"workspaceId": "wMP"},
        headers={"X-User-Id": "dono-1"},
    )

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["transactionsCreated"] == 3
# 🧪 [FIM: TESTE - SYNC PERMITIDO PARA O DONO CONFIGURADO]


# 🧪 [INÍCIO: TESTE - ERRO DO PROVEDOR VIRA 502]
def test_erro_do_provedor_vira_502(
    client: TestClient, mercadopago_ligado: None, mercadopago_falsa: MercadoPagoFalsa
) -> None:
    _base(client)
    mercadopago_falsa.erro = MercadoPagoError("O Mercado Pago recusou a chamada.")

    resposta = client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})

    assert resposta.status_code == 502, resposta.text
# 🧪 [FIM: TESTE - ERRO DO PROVEDOR VIRA 502]


# 🧪 [INÍCIO: TESTE - WORKSPACE DE OUTRO USUARIO E RECUSADO]
def test_workspace_de_outro_usuario_e_recusado(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, mercadopago_falsa: MercadoPagoFalsa
) -> None:
    _ligar(monkeypatch)
    monkeypatch.setattr(settings, "mercadopago_owner_user_ids", "dono-1")
    monkeypatch.setattr(settings, "mercadopago_owner_emails", "")

    # Workspace criado para OUTRO usuario; o dono tenta sincronizar nele.
    client.post(
        "/api/workspaces",
        json={"id": "wAlheio", "name": "Alheio", "type": "personal"},
        headers={"X-User-Id": "outro"},
    )

    resposta = client.post(
        "/api/mercadopago/sync",
        json={"workspaceId": "wAlheio"},
        headers={"X-User-Id": "dono-1"},
    )

    assert resposta.status_code == 403, resposta.text


# ============ transferencia interna ============
# 🧪 [FIM: TESTE - WORKSPACE DE OUTRO USUARIO E RECUSADO]


# 🧪 [INÍCIO: TESTE - CARGA DE CARTEIRA]
def _carga_de_carteira(pagamento_id: int) -> dict[str, object]:
    """Pix RECEBIDO de banco — e assim que a carteira e carregada a partir de outra conta."""
    return {
        "id": pagamento_id,
        "transaction_amount": 500,
        "date_created": "2026-07-10T00:00:00.000-03:00",
        "status": "approved",
        "collector_id": 12345,
        "payer": {"id": 888},
        "operation_type": "regular_payment",
        "payment_type_id": "bank_transfer",
        "payment_method_id": "pix",
    }
# 🧪 [FIM: TESTE - CARGA DE CARTEIRA]


# 🧪 [INÍCIO: TESTE - CARGA DE CARTEIRA ENTRA COMO TRANSFEREN]
def test_carga_de_carteira_entra_como_transferencia(
    client: TestClient, mercadopago_ligado: None, mercadopago_falsa: MercadoPagoFalsa
) -> None:
    """A transferencia ganha a categoria propria — criada na hora e editavel pelo usuario."""
    _base(client)
    mercadopago_falsa.pagamentos = [_carga_de_carteira(77)]

    resumo = client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"}).json()

    assert resumo["transactionsCreated"] == 1

    categorias = client.get("/api/categories").json()
    transferencia = [c for c in categorias if c["name"] == "Transferências"]
    assert len(transferencia) == 1, categorias
    # Criada pelo sync, também nasce com a chave estável (§48).
    assert transferencia[0]["categoryKey"] == "transferencias"

    lancamento = client.get("/api/transactions").json()[0]
    conta = [a for a in client.get("/api/accounts").json() if a["workspaceId"] == "wMP"][0]
    # §47: com UMA ponta so, o lancamento e RECEITA (nao `transfer`) e a categoria
    # "Transferências" serve de marca para o usuario identificar e reclassificar.
    assert lancamento["type"] == "income"
    assert lancamento["accountId"] == conta["id"]
    assert lancamento["categoryId"] == transferencia[0]["id"]
    assert conta["balance"] == 500.0
# 🧪 [FIM: TESTE - CARGA DE CARTEIRA ENTRA COMO TRANSFEREN]


# 🧪 [INÍCIO: TESTE - MONEY TRANSFER TAMBEM VIRA TRANSFERENCI]
def test_money_transfer_tambem_vira_transferencia(
    client: TestClient, mercadopago_ligado: None, mercadopago_falsa: MercadoPagoFalsa
) -> None:
    _base(client)
    mercadopago_falsa.pagamentos = [
        {
            "id": 78,
            "transaction_amount": 300,
            "date_created": "2026-07-11T00:00:00.000-03:00",
            "status": "approved",
            "payer_id": 12345,
            "collector_id": 999,
            "operation_type": "money_transfer",
            "payment_type_id": "account_money",
            "payment_method_id": "account_money",
        }
    ]

    client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})

    categorias = client.get("/api/categories").json()
    transferencia = [c for c in categorias if c["name"] == "Transferências"]
    lancamento = client.get("/api/transactions").json()[0]
    assert lancamento["categoryId"] == transferencia[0]["id"]


# ============ webhook (tempo real) ============
# 🧪 [FIM: TESTE - MONEY TRANSFER TAMBEM VIRA TRANSFERENCI]


# 🧪 [INÍCIO: TESTE - WEBHOOK IMPORTA O PAGAMENTO]
def test_webhook_importa_o_pagamento(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    mercadopago_ligado: None,
    mercadopago_falsa: MercadoPagoFalsa,
) -> None:
    """A notificacao traz o pagamento novo para o workspace sem esperar o proximo sync."""
    # Este teste e sobre o PAYLOAD, nao sobre o segredo: sem zerar aqui, um
    # `MERCADOPAGO_WEBHOOK_SECRET` vindo do host faria o POST abaixo virar 401 (o caso do
    # segredo tem teste proprio: `test_webhook_exige_segredo_quando_configurado`).
    monkeypatch.setattr(settings, "mercadopago_webhook_secret", "")
    _base(client)
    # O primeiro sync cria a conta (o webhook so atualiza conta ja sincronizada).
    mercadopago_falsa.pagamentos = []
    client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})

    mercadopago_falsa.detalhes["99"] = {
        "id": 99,
        "description": "Compra nova",
        "transaction_amount": 42,
        "date_created": "2026-07-12T00:00:00.000-03:00",
        "status": "approved",
        "payer_id": 12345,
        "collector_id": 999,
        "payment_type_id": "credit_card",
    }

    resposta = client.post(
        "/api/mercadopago/webhook",
        json={"action": "payment.created", "type": "payment", "data": {"id": 99}},
    )

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["imported"] == 1
    lancamentos = {t["externalId"] for t in client.get("/api/transactions").json()}
    assert "mp-99" in lancamentos
# 🧪 [FIM: TESTE - WEBHOOK IMPORTA O PAGAMENTO]


# 🧪 [INÍCIO: TESTE - WEBHOOK RECONCILIA O STATUS DO PAGAMENT]
def test_webhook_reconcilia_o_status_do_pagamento_existente(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    mercadopago_ligado: None,
    mercadopago_falsa: MercadoPagoFalsa,
) -> None:
    """A notificacao pode ser justamente a MUDANCA de status (estorno) do pagamento ja no extrato.

    §58: o pagamento ja entra PAGO (o `authorized` do provedor nao segura a contabilizacao); a
    notificacao de ESTORNO e que o tira do realizado.
    """
    monkeypatch.setattr(settings, "mercadopago_webhook_secret", "")
    _base(client)
    # O primeiro sync cria a conta (o webhook so atualiza conta ja sincronizada).
    mercadopago_falsa.pagamentos = []
    client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})

    pagamento = _pagamento_detalhado(77, hora="2026-09-15T20:56:28.000-04:00")
    pagamento["status"] = "authorized"
    mercadopago_falsa.detalhes["77"] = pagamento

    primeira = client.post("/api/mercadopago/webhook", json={"data": {"id": 77}}).json()
    assert primeira["imported"] == 1
    assert primeira["statusUpdated"] == 0
    assert _por_external_id(client, "mp-77")["status"] == "paid"

    # O provedor ESTORNOU: o webhook reclasifica e o saldo volta.
    pagamento["status"] = "refunded"
    segunda = client.post("/api/mercadopago/webhook", json={"data": {"id": 77}}).json()

    assert segunda["imported"] == 0  # ja existia
    assert segunda["statusUpdated"] == 1
    assert _por_external_id(client, "mp-77")["status"] == "cancelled"
    assert _conta_mp(client)["balance"] == 0
# 🧪 [FIM: TESTE - WEBHOOK RECONCILIA O STATUS DO PAGAMENT]


# 🧪 [INÍCIO: TESTE - SYNC NAO SOBRESCREVE A SITUACAO ASSUMID]
def test_sync_nao_sobrescreve_a_situacao_assumida_pelo_usuario(
    client: TestClient, mercadopago_ligado: None, mercadopago_falsa: MercadoPagoFalsa
) -> None:
    """O que o usuario corrigiu (`userEdited`) vence o provedor — inclusive a SITUACAO (§50).

    O status saiu da lista de FATOS: o dono do dado pode corrigir "pendente -> pago" (ou o
    inverso) e a marca `userEdited` e o que impede a proxima sincronizacao de desfazer.
    """
    _base(client)
    pagamento: dict[str, object] = {
        "id": 77,
        "description": "Compra no debito",
        "transaction_amount": 10.92,
        "date_created": "2026-09-15T20:56:28.000-04:00",
        "status": "approved",
        "payer_id": 12345,
        "collector_id": 999,
    }
    mercadopago_falsa.pagamentos = [pagamento]
    client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})
    assert _por_external_id(client, "mp-77")["status"] == "paid"

    # O usuario corrige a situacao (o que marca `userEdited`).
    linha = _por_external_id(client, "mp-77")
    corrigido = client.put(f"/api/transactions/{linha['id']}", json={"status": "pending"})
    assert corrigido.status_code == 200, corrigido.text
    assert corrigido.json()["userEdited"] is True

    # O provedor continua dizendo `approved`: a sincronizacao NAO desfaz a escolha do usuario.
    segundo = client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"}).json()
    assert segundo["statusUpdated"] == 0
    assert _por_external_id(client, "mp-77")["status"] == "pending"
# 🧪 [FIM: TESTE - SYNC NAO SOBRESCREVE A SITUACAO ASSUMID]


# 🧪 [INÍCIO: TESTE - OPERADOR RODA A SINCRONIZACAO POR CHAVE]
def test_operador_roda_a_sincronizacao_por_chave_de_admin(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    mercadopago_ligado: None,
    mercadopago_falsa: MercadoPagoFalsa,
) -> None:
    """O cron/operador reconcilia o status SEM dono logado (`X-Admin-Key`).

    E o que resolve um lancamento que o provedor aprovou DEPOIS da importacao sem depender de
    alguem entrar no app — e o gancho para automatizar a importacao por cron.
    """
    monkeypatch.setattr(settings, "admin_api_key", "chave-do-operador")
    _base(client)
    pagamento: dict[str, object] = {
        "id": 77,
        "description": "Compra no debito",
        "transaction_amount": 10.92,
        "date_created": "2026-09-15T20:56:28.000-04:00",
        "status": "authorized",
        "payer_id": 12345,
        "collector_id": 999,
    }
    mercadopago_falsa.pagamentos = [pagamento]
    client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})
    # §58: entra PAGO desde a importacao (o `authorized` nao segura a contabilizacao).
    assert _por_external_id(client, "mp-77")["status"] == "paid"
    assert _conta_mp(client)["balance"] == -10.92

    # Sem a chave de operador, nao roda.
    assert client.post("/api/admin/mercadopago-sync").status_code == 401

    # O provedor ESTORNOU: o operador roda a importacao e o status e reconciliado.
    pagamento["status"] = "refunded"
    resposta = client.post(
        "/api/admin/mercadopago-sync", headers={"X-Admin-Key": "chave-do-operador"}
    )

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["statusUpdated"] == 1
    assert _por_external_id(client, "mp-77")["status"] == "cancelled"
    assert _conta_mp(client)["balance"] == 0
# 🧪 [FIM: TESTE - OPERADOR RODA A SINCRONIZACAO POR CHAVE]


# 🧪 [INÍCIO: TESTE - OPERADOR SEM CONTA SINCRONIZADA EXPLICA]
def test_operador_sem_conta_sincronizada_explica_o_caminho(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    mercadopago_ligado: None,
    mercadopago_falsa: MercadoPagoFalsa,
) -> None:
    """Sem conta do Mercado Pago no app, o operador nao escolhe workspace no escuro."""
    monkeypatch.setattr(settings, "admin_api_key", "chave-do-operador")
    _base(client)

    resposta = client.post(
        "/api/admin/mercadopago-sync", headers={"X-Admin-Key": "chave-do-operador"}
    )

    assert resposta.status_code == 409
    assert "Importar do Mercado Pago" in resposta.json()["detail"]
# 🧪 [FIM: TESTE - OPERADOR SEM CONTA SINCRONIZADA EXPLICA]


# 🧪 [INÍCIO: TESTE - WEBHOOK DESLIGADO RESPONDE 404]
def test_webhook_desligado_responde_404(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "mercadopago_enabled", False)

    resposta = client.post("/api/mercadopago/webhook", json={"data": {"id": 1}})
    assert resposta.status_code == 404
# 🧪 [FIM: TESTE - WEBHOOK DESLIGADO RESPONDE 404]


# 🧪 [INÍCIO: TESTE - WEBHOOK EXIGE SEGREDO QUANDO CONFIGURAD]
def test_webhook_exige_segredo_quando_configurado(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    mercadopago_ligado: None,
    mercadopago_falsa: MercadoPagoFalsa,
) -> None:
    monkeypatch.setattr(settings, "mercadopago_webhook_secret", "segredo-123")

    sem_segredo = client.post("/api/mercadopago/webhook", json={"data": {"id": 1}})
    assert sem_segredo.status_code == 401

    com_segredo = client.post(
        "/api/mercadopago/webhook?secret=segredo-123", json={"data": {"id": 1}}
    )
    # Sem conta sincronizada o corpo e ignorado — mas o segredo foi aceito.
    assert com_segredo.status_code == 200
    assert com_segredo.json() == {"ignored": True}
# 🧪 [FIM: TESTE - WEBHOOK EXIGE SEGREDO QUANDO CONFIGURAD]


# 🧪 [INÍCIO: TESTE - WEBHOOK IGNORA QUANDO NAO HA CONTA SINC]
def test_webhook_ignora_quando_nao_ha_conta_sincronizada(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    mercadopago_ligado: None,
    mercadopago_falsa: MercadoPagoFalsa,
) -> None:
    """Endpoint publico: nada e criado a partir do corpo sem uma conta que ja seja nossa."""
    # Idem `test_webhook_importa_o_pagamento`: o alvo e o corpo, nao o segredo do host.
    monkeypatch.setattr(settings, "mercadopago_webhook_secret", "")
    _base(client)

    resposta = client.post(
        "/api/mercadopago/webhook",
        json={"action": "payment.created", "data": {"id": 123456}},
    )

    assert resposta.status_code == 200
    assert resposta.json() == {"ignored": True}


# ============ hora do lancamento + Historico (documentacao) ============
# 🧪 [FIM: TESTE - WEBHOOK IGNORA QUANDO NAO HA CONTA SINC]


# 🧪 [INÍCIO: TESTE - MAPEAR PAGAMENTO GUARDA A HORA]
def test_mapear_pagamento_guarda_a_hora() -> None:
    """`date` continua sendo o dia; `occurredAt` preserva o INSTANTE (com hora)."""
    campos = mercadopago.mapear_pagamento(
        {
            "id": 7,
            "description": "Padaria",
            "transaction_amount": 12,
            "date_created": "2026-07-20T14:32:07.000-03:00",
            "status": "approved",
            "payer_id": 123,
            "collector": {"id": 999},
        },
        workspace_id="w1",
        account_id="acc1",
        category_id="cat2",
        user_id="123",
    )

    assert campos["date"] == "2026-07-20"
    assert campos["occurredAt"] == "2026-07-20T14:32:07.000-03:00"
# 🧪 [FIM: TESTE - MAPEAR PAGAMENTO GUARDA A HORA]


# 🧪 [INÍCIO: TESTE - MAPEAR PAGAMENTO SEM DATA NAO INVENTA H]
def test_mapear_pagamento_sem_data_nao_inventa_hora() -> None:
    campos = mercadopago.mapear_pagamento(
        {
            "id": 8,
            "transaction_amount": 5,
            "status": "approved",
            "payer_id": 123,
            "collector": {"id": 999},
        },
        workspace_id="w1",
        account_id="acc1",
        category_id="cat2",
        user_id="123",
    )

    assert campos["occurredAt"] == ""
# 🧪 [FIM: TESTE - MAPEAR PAGAMENTO SEM DATA NAO INVENTA H]


# 🧪 [INÍCIO: TESTE - PAGAMENTO DETALHADO]
def _pagamento_detalhado(payment_id: int, *, hora: str) -> dict[str, object]:
    return {
        "id": payment_id,
        "description": "Compra nova",
        "transaction_amount": 42,
        "date_created": hora,
        "status": "approved",
        "payer_id": 12345,
        "collector_id": 999,
        "payment_type_id": "credit_card",
    }
# 🧪 [FIM: TESTE - PAGAMENTO DETALHADO]


# 🧪 [INÍCIO: TESTE - WEBHOOK NAO CRIA LINHA ATE ATUALIZAR O ]
def test_webhook_nao_cria_linha_ate_atualizar_o_historico(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    mercadopago_ligado: None,
    mercadopago_falsa: MercadoPagoFalsa,
) -> None:
    """O tempo real cria a TRANSACAO; a LINHA do Historico nasce na acao "Atualizar historico"."""
    monkeypatch.setattr(settings, "mercadopago_webhook_secret", "")
    _base(client)
    # O primeiro import cria a conta (o webhook so atualiza conta ja sincronizada).
    mercadopago_falsa.pagamentos = []
    client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})

    mercadopago_falsa.detalhes["77"] = _pagamento_detalhado(
        77, hora="2026-07-12T09:15:00.000-03:00"
    )
    client.post("/api/mercadopago/webhook", json={"data": {"id": 77}})

    criada = next(
        t for t in client.get("/api/transactions").json() if t["externalId"] == "mp-77"
    )
    # Chegou com a HORA e SEM lote: a linha do Historico e criada depois, pela acao.
    assert criada["occurredAt"] == "2026-07-12T09:15:00.000-03:00"
    assert not criada.get("importJobId")
    assert [j for j in client.get("/api/importJobs").json() if j["format"] == "Mercado Pago"] == []

    resposta = client.post("/api/mercadopago/historico", json={"workspaceId": "wMP"})
    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["documented"] == 1

    lotes = [j for j in client.get("/api/importJobs").json() if j["format"] == "Mercado Pago"]
    assert len(lotes) == 1
    assert lotes[0]["transactionIds"] == [criada["id"]]

    documentada = next(
        t for t in client.get("/api/transactions").json() if t["externalId"] == "mp-77"
    )
    assert documentada["importJobId"] == lotes[0]["id"]
# 🧪 [FIM: TESTE - WEBHOOK NAO CRIA LINHA ATE ATUALIZAR O ]


# 🧪 [INÍCIO: TESTE - HISTORICO SEM PENDENTES NAO CRIA LINHA]
def test_historico_sem_pendentes_nao_cria_linha(
    client: TestClient,
    mercadopago_ligado: None,
    mercadopago_falsa: MercadoPagoFalsa,
) -> None:
    """O Historico nao acumula linhas vazias: sem transacao pendente, nada e criado."""
    _base(client)
    mercadopago_falsa.pagamentos = []
    client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})

    resposta = client.post("/api/mercadopago/historico", json={"workspaceId": "wMP"})

    assert resposta.status_code == 200
    assert resposta.json() == {"documented": 0, "jobId": None}
    assert [j for j in client.get("/api/importJobs").json() if j["format"] == "Mercado Pago"] == []
# 🧪 [FIM: TESTE - HISTORICO SEM PENDENTES NAO CRIA LINHA]


# 🧪 [INÍCIO: TESTE - IMPORTAR PREENCHE A HORA DOS LANCAMENTO]
def test_importar_preenche_a_hora_dos_lancamentos_existentes(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    db_session: Session,
    mercadopago_ligado: None,
    mercadopago_falsa: MercadoPagoFalsa,
) -> None:
    """Quem foi gravado quando a hora era descartada ganha `occurredAt` na importacao.

    E o que faz a acao "Importar do Mercado Pago" tambem CONSERTAR o acervo antigo: casa pelo
    `externalId` e so preenche o que esta vazio.
    """
    monkeypatch.setattr(settings, "mercadopago_webhook_secret", "")
    _base(client)
    client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})

    # Simula o lancamento ANTIGO: existe, mas sem hora (o campo nao existia na epoca).
    antiga = db_session.query(Transaction).filter(Transaction.externalId == "mp-1").one()
    antiga.occurredAt = None
    db_session.commit()

    client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})

    db_session.expire_all()
    atualizada = db_session.query(Transaction).filter(Transaction.externalId == "mp-1").one()
    assert atualizada.occurredAt == "2026-07-05T00:00:00.000-03:00"
# 🧪 [FIM: TESTE - IMPORTAR PREENCHE A HORA DOS LANCAMENTO]


# 🧪 [INÍCIO: TESTE - STATUS INFORMA O TEMPO REAL]
def test_status_informa_o_tempo_real(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    mercadopago_ligado: None,
) -> None:
    """A tela precisa saber se o webhook esta configurado (selo \"Tempo real ativo\")."""
    monkeypatch.setattr(settings, "mercadopago_webhook_secret", "segredo-123")
    com_segredo = client.get("/api/mercadopago/status").json()
    assert com_segredo["webhookConfigured"] is True
    assert "lastWebhookAt" in com_segredo

    monkeypatch.setattr(settings, "mercadopago_webhook_secret", "")
    sem_segredo = client.get("/api/mercadopago/status").json()
    assert sem_segredo["webhookConfigured"] is False
# 🧪 [FIM: TESTE - STATUS INFORMA O TEMPO REAL]


# 🧪 [INÍCIO: TESTE - WEBHOOK CRIA A CONTA QUANDO O DONO E RE]
def test_webhook_cria_a_conta_quando_o_dono_e_resolvivel(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    mercadopago_falsa: MercadoPagoFalsa,
) -> None:
    """Tempo real desde a PRIMEIRA transacao: com o dono resolvivel, o webhook cria a conta.

    E o que dispensa o import manual no primeiro uso. Depende de `MERCADOPAGO_OWNER_USER_IDS` e
    de UM workspace para esses ids (veja `_workspace_do_dono`).
    """
    _ligar(monkeypatch)
    monkeypatch.setattr(settings, "mercadopago_owner_user_ids", "dono-1")
    monkeypatch.setattr(settings, "mercadopago_owner_emails", "")
    monkeypatch.setattr(settings, "mercadopago_webhook_secret", "")
    # Workspace do dono — `X-User-Id` e o caminho de desenvolvimento (AUTH_ENABLED=false).
    client.post(
        "/api/workspaces",
        json={"id": "wDono", "name": "Dono", "type": "personal"},
        headers={"X-User-Id": "dono-1"},
    )
    mercadopago_falsa.detalhes["55"] = _pagamento_detalhado(
        55, hora="2026-07-15T08:00:00.000-03:00"
    )

    resposta = client.post("/api/mercadopago/webhook", json={"data": {"id": 55}})

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["imported"] == 1
    contas = client.get("/api/accounts").json()
    assert any(str(conta.get("externalId") or "").startswith("mp:") for conta in contas)
# 🧪 [FIM: TESTE - WEBHOOK CRIA A CONTA QUANDO O DONO E RE]


# 🧪 [INÍCIO: TESTE - CLIENTE PRESERVA O STATUS HTTP NO ERRO]
def test_cliente_preserva_o_status_http_no_erro(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """O webhook decide pelo STATUS (404 = nao existe); o cliente precisa preserva-lo."""
    cliente = MercadoPagoClient("https://api.mercadopago.com", access_token="t")
    cliente_real = httpx.Client  # capturado ANTES do patch (senao a fabrica chama a si mesma)

    def fabrica(**kwargs: Any) -> httpx.Client:
        return cliente_real(
            transport=httpx.MockTransport(
                lambda _pedido: httpx.Response(404, json={"message": "nao encontrado"})
            ),
            **kwargs,
        )

    monkeypatch.setattr(mercadopago_service.httpx, "Client", fabrica)

    with pytest.raises(MercadoPagoError) as capturado:
        cliente.get_payment("123")

    assert capturado.value.status == 404
# 🧪 [FIM: TESTE - CLIENTE PRESERVA O STATUS HTTP NO ERRO]


# 🧪 [INÍCIO: TESTE - WEBHOOK 404 DO PROVEDOR NAO PEDE REENVI]
def test_webhook_404_do_provedor_nao_pede_reenvio(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    mercadopago_ligado: None,
    mercadopago_falsa: MercadoPagoFalsa,
) -> None:
    """Id que nao existe (o "Simular" do painel manda um): 200, para o MP PARAR de reenviar."""
    monkeypatch.setattr(settings, "mercadopago_webhook_secret", "")
    mercadopago_falsa.erro_pagamento = MercadoPagoError(
        "Recurso nao encontrado no Mercado Pago.", status=404
    )

    resposta = client.post(
        "/api/mercadopago/webhook",
        json={"action": "payment.updated", "type": "payment", "data": {"id": "123456"}},
    )

    assert resposta.status_code == 200, resposta.text
    assert resposta.json() == {"ignored": True}
# 🧪 [FIM: TESTE - WEBHOOK 404 DO PROVEDOR NAO PEDE REENVI]


# 🧪 [INÍCIO: TESTE - WEBHOOK FALHA TEMPORARIA PEDE REENVIO]
def test_webhook_falha_temporaria_pede_reenvio(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    mercadopago_ligado: None,
    mercadopago_falsa: MercadoPagoFalsa,
) -> None:
    """Falha de rede/5xx NAO e "nao existe": mantem 502 para o Mercado Pago tentar de novo."""
    monkeypatch.setattr(settings, "mercadopago_webhook_secret", "")
    mercadopago_falsa.erro_pagamento = MercadoPagoError(
        "Nao foi possivel falar com o Mercado Pago: timeout"
    )

    resposta = client.post("/api/mercadopago/webhook", json={"data": {"id": "123456"}})

    assert resposta.status_code == 502


# ============ marca da transferencia interna (§47) e rastro da decisao (§46) ============
# 🧪 [FIM: TESTE - WEBHOOK FALHA TEMPORARIA PEDE REENVIO]


# 🧪 [INÍCIO: TESTE - TRANSFERENCIA INTERNA LEVA A MARCA E O ]
def test_transferencia_interna_leva_a_marca_e_o_tipo_fica_ajustavel(
    client: TestClient, mercadopago_ligado: None, mercadopago_falsa: MercadoPagoFalsa
) -> None:
    """§47: a coleta marca a transferencia entre contas proprias — e so o TIPO dela e ajustavel."""
    _base(client)
    mercadopago_falsa.pagamentos = [_carga_de_carteira(79)]

    client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})

    lancamento = next(
        t for t in client.get("/api/transactions").json() if t["externalId"] == "mp-79"
    )
    assert TAG_TRANSFERENCIA_INTERNA in lancamento["tags"]

    resposta = client.put(f"/api/transactions/{lancamento['id']}", json={"type": "expense"})

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["type"] == "expense"
# 🧪 [FIM: TESTE - TRANSFERENCIA INTERNA LEVA A MARCA E O ]


# 🧪 [INÍCIO: TESTE - PAGAMENTO COMUM NAO RECEBE A MARCA]
def test_pagamento_comum_nao_recebe_a_marca(
    client: TestClient, mercadopago_ligado: None, mercadopago_falsa: MercadoPagoFalsa
) -> None:
    """A marca e so da transferencia interna: uma compra continua SEM ela.

    O TIPO, porem, e do usuario em QUALQUER importado (§50) — nao e a marca que libera isso. O que
    a marca continua dizendo e outra coisa: que o PAREAMENTO (§52) pode tratar o lancamento como
    movimentacao entre contas do proprio titular.
    """
    _base(client)
    mercadopago_falsa.pagamentos = [
        {
            "id": 80,
            "transaction_amount": 40,
            "date_created": "2026-07-13T00:00:00.000-03:00",
            "status": "approved",
            "payer_id": 12345,
            "collector": {"id": 999},
            "payment_type_id": "credit_card",
            "description": "Padaria",
        }
    ]

    client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})

    lancamento = next(
        t for t in client.get("/api/transactions").json() if t["externalId"] == "mp-80"
    )
    assert TAG_TRANSFERENCIA_INTERNA not in lancamento["tags"]

    ajustado = client.put(f"/api/transactions/{lancamento['id']}", json={"type": "income"})
    assert ajustado.status_code == 200, ajustado.text
    assert ajustado.json()["type"] == "income"
    # A marca continua ausente: ajustar o tipo nao transforma a compra em transferencia interna.
    assert TAG_TRANSFERENCIA_INTERNA not in (ajustado.json()["tags"] or [])
# 🧪 [FIM: TESTE - PAGAMENTO COMUM NAO RECEBE A MARCA]


# 🧪 [INÍCIO: TESTE - RASTRO DISTINGUE PALAVRA CHAVE DE FALLB]
def test_rastro_distingue_palavra_chave_de_fallback(
    client: TestClient, mercadopago_ligado: None, mercadopago_falsa: MercadoPagoFalsa
) -> None:
    """§46: "primeira do tipo" (fallback) NAO se chama "palavras-chave".

    Antes tudo saia como `keyword` e o Historico mostrava "Palavras-chave" mesmo quando palavra
    nenhuma tinha casado (o caso do "Deepseerwea" que caiu na primeira categoria do tipo).
    """
    _base(client)
    client.post("/api/categories", json={"id": "cTra", "name": "Transporte", "type": "expense"})
    mercadopago_falsa.pagamentos = [
        {
            # Casa a palavra "uber" do dicionario semeado (§P12).
            "id": 90,
            "transaction_amount": 20,
            "date_created": "2026-07-10T00:00:00.000-03:00",
            "status": "approved",
            "payer_id": 12345,
            "collector": {"id": 999},
            "payment_type_id": "credit_card",
            "additional_info": {"items": [{"title": "Uber do Brasil"}]},
        },
        {
            # Nao casa palavra nenhuma: fica SEM CATEGORIA (§64) — o "primeira do tipo" deixou de existir.
            "id": 91,
            "transaction_amount": 15,
            "date_created": "2026-07-11T00:00:00.000-03:00",
            "status": "approved",
            "payer_id": 12345,
            "collector": {"id": 999},
            "payment_type_id": "credit_card",
            "description": "Zzzz",
        },
    ]

    client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})

    por_id = {t["externalId"]: t for t in client.get("/api/transactions").json()}
    assert por_id["mp-90"]["categorySource"] == "keyword"
    assert por_id["mp-90"]["categoryId"] == "cTra"
    # §64: nada casou -> SEM CATEGORIA (nao ha mais "primeira do tipo").
    assert por_id["mp-91"]["categorySource"] == ""
    assert por_id["mp-91"]["categoryId"] == ""
# 🧪 [FIM: TESTE - RASTRO DISTINGUE PALAVRA CHAVE DE FALLB]


# 🧪 [INÍCIO: TESTE - TRANSFERENCIA INTERNA TEM RASTRO PROPRI]
def test_transferencia_interna_tem_rastro_proprio(
    client: TestClient, mercadopago_ligado: None, mercadopago_falsa: MercadoPagoFalsa
) -> None:
    """A categoria "Transferencias" nao vem de palavra-chave nem de fallback: foi IDENTIFICADA."""
    _base(client)
    mercadopago_falsa.pagamentos = [_carga_de_carteira(92)]

    client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})

    lancamento = next(
        t for t in client.get("/api/transactions").json() if t["externalId"] == "mp-92"
    )
    assert lancamento["categorySource"] == "detected"


def test_sync_isola_um_pagamento_que_falha_na_preparacao(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    mercadopago_ligado: None,
    mercadopago_falsa: MercadoPagoFalsa,
) -> None:
    """Um pagamento que estoura na preparacao NAO derruba o lote com 500.

    Era o "Erro interno no servidor" que aparecia ao sincronizar certos periodos: um registro
    estranho do provedor estourava a preparacao do LOTE inteiro. Agora o servidor tenta o lote e,
    se falhar, ISOLA pagamento por pagamento: os bons entram, o ruim vira `transactionsErrored`
    no resumo (e o traceback fica no log). Este teste trava esse comportamento.
    """
    _base(client)
    mercadopago_falsa.pagamentos = [
        _pagamento_detalhado(93, hora="2026-07-12T09:15:00.000-03:00"),
        _pagamento_detalhado(94, hora="2026-07-12T10:15:00.000-03:00"),
    ]

    original = mercadopago_router.transacoes_do_pagamento

    def falha_no_93(pagamento: dict[str, object], *args: object, **kwargs: object) -> object:
        if str(pagamento.get("id")) == "93":
            raise ValueError("registro estranho do provedor")
        return original(pagamento, *args, **kwargs)

    monkeypatch.setattr(mercadopago_router, "transacoes_do_pagamento", falha_no_93)

    resposta = client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["transactionsErrored"] == 1
    ids = {t["externalId"] for t in client.get("/api/transactions").json()}
    assert "mp-94" in ids
    assert "mp-93" not in ids
# 🧪 [FIM: TESTE - TRANSFERENCIA INTERNA TEM RASTRO PROPRI]


# 🧪 [INÍCIO: TESTE - SYNC ISOLA UMA LINHA QUE FALHA NA GRAVA]
def test_sync_isola_uma_linha_que_falha_na_gravacao(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    mercadopago_ligado: None,
    mercadopago_falsa: MercadoPagoFalsa,
) -> None:
    """Linha que estoura na GRAVACAO (erro de BANCO) nao derruba o lote nem vira 500.

    No Postgres um erro de SQL ABORTA a transacao inteira: sem SAVEPOINT (`begin_nested`), a
    linha ruim levaria junto as boas e a requisicao viraria "Erro interno no servidor". Aqui
    travamos o comportamento: a boa entra, a ruim e contada em `transactionsErrored` e a
    resposta e 200.
    """
    _base(client)
    mercadopago_falsa.pagamentos = [
        _pagamento_detalhado(95, hora="2026-07-13T09:00:00.000-03:00"),
        _pagamento_detalhado(96, hora="2026-07-13T10:00:00.000-03:00"),
    ]

    from backend.app.domain import ingest as ingest_domain

    original = ingest_domain.criar_lancamento

    def falha_no_95(db: Session, dados: dict[str, Any], **kwargs: Any) -> Transaction:
        if str(dados.get("externalId")) == "mp-95":
            raise IntegrityError("INSERT INTO transactions", {}, Exception("registro invalido"))
        return original(db, dados, **kwargs)

    monkeypatch.setattr(ingest_domain, "criar_lancamento", falha_no_95)

    resposta = client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"})

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["transactionsErrored"] == 1
    ids = {t["externalId"] for t in client.get("/api/transactions").json()}
    assert "mp-96" in ids
    assert "mp-95" not in ids
# 🧪 [FIM: TESTE - SYNC ISOLA UMA LINHA QUE FALHA NA GRAVA]


# 🧪 [INÍCIO: TESTE - SYNC NAO ZERA O SALDO DA CONTA EXISTENT]
def test_sync_nao_zera_o_saldo_da_conta_existente(
    client: TestClient,
    mercadopago_ligado: None,
    mercadopago_falsa: MercadoPagoFalsa,
) -> None:
    """Sincronizar de novo NAO pode zerar o saldo da conta ja sincronizada.

    Regressao real: `mapear_conta` devolvia `balance=0` e esses campos sao aplicados em TODA
    sincronizacao. Se o recalculo do saldo (a etapa seguinte) falhasse, o zero ficava gravado — e
    a carteira aparecia com R$ 0,00 sem nenhuma movimentacao que justificasse.
    """
    _base(client)
    primeiro = client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"}).json()
    assert primeiro["transactionsCreated"] == 3
    saldo = _conta_mp(client)["balance"]
    assert saldo != 0  # ha lancamentos pagos, entao o saldo nao pode ser zero

    # Segunda passada: nada novo. O saldo tem de continuar o MESMO (nao pode ser zerado).
    segundo = client.post("/api/mercadopago/sync", json={"workspaceId": "wMP"}).json()
    assert segundo["transactionsCreated"] == 0
    assert _conta_mp(client)["balance"] == saldo
# 🧪 [FIM: TESTE - SYNC NAO ZERA O SALDO DA CONTA EXISTENT]
# 🧪 [FIM: TESTE - MERCADOPAGO]

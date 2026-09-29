# ⚙️ [INÍCIO: DOMÍNIO - OPENFINANCE]
"""Mapeamento dos dados da Pluggy para o nosso contrato (puro e testavel).

A Pluggy devolve valor COM sinal (debito negativo) e data em ISO com hora; o nosso contrato
usa `type` + valor positivo e `date` como `YYYY-MM-DD`. A traducao fica aqui, isolada da
rede — por isso da para testar o mapeamento sem tocar na API.
"""
from __future__ import annotations

from typing import Any

from .categorization import FONTE_OPENFINANCE, contraparte, contrapartes_unicas
from .naming import id_da_categoria, instituicao_por_codigo, rotulo_do_metodo, texto_limpo
from .provenance import TAG_TRANSFERENCIA_INTERNA

# subtype da Pluggy -> `type` do nosso Account
TIPOS_DE_CONTA = {
    "CHECKING_ACCOUNT": "checking",
    "SAVINGS_ACCOUNT": "savings",
    "INVESTMENT": "investment",
    "CREDIT_CARD": "credit",
}

# Categoria da Pluggy -> nome das nossas categorias (as do seed, em pt-BR). O banco ja
# categoriza, entao aproveitar isso e melhor do que recalcular do zero.
CATEGORIAS_POR_NOME = {
    "salary": "Salário",
    "salary - bonus": "Salário",
    "income": "Salário",
    "freelance": "Freelance",
    "housing": "Moradia",
    "utilities": "Moradia",
    "food": "Alimentação",
    "food and drink": "Alimentação",
    "groceries": "Alimentação",
    "restaurant": "Alimentação",
    "transport": "Transporte",
    "health": "Saúde",
    "education": "Educação",
    "entertainment": "Lazer",
    "leisure": "Lazer",
    "shopping": "Compras",
    "taxes": "Impostos",
    "investments": "Investimentos",
}

# status do item na Pluggy -> status do nosso OpenFinanceConnection
STATUS_DA_CONEXAO = {
    "UPDATED": "connected",
    "UPDATING": "connecting",
    "WAITING_USER_INPUT": "connecting",
    "WAITING_USER_ACTION": "connecting",
    "LOGIN_ERROR": "error",
    "OUTDATED": "expired",
    "DELETED": "revoked",
}

# status da transacao na Pluggy -> status do nosso Transaction.
#
# §58: o que veio de SINCRONIZACAO entra PAGO/RECEBIDO — a linha do extrato e o registro de algo que
# ACONTECEU. O `PENDING` da Pluggy (transacao ainda nao liquidada) nao segura a contabilizacao:
# antes o lancamento ficava "Pendente", fora das Despesas (`conta_como_despesa` exige pago ou
# cartao) e fora do saldo. Parcela FUTURA de compra parcelada continua pendente, porque ali o
# dinheiro ainda nao saiu.
STATUS_DA_TRANSACAO = {"POSTED": "paid", "PENDING": "paid"}

# Cores para as contas criadas (a Pluggy nao manda cor). Deterministico de proposito: a
# mesma conta recebe sempre a mesma cor, sem depender de aleatoriedade.
PALETA = ["#8b5cf6", "#f97316", "#22c55e", "#06b6d4", "#ec4899", "#facc15"]


# ⚙️ [INÍCIO: DOMÍNIO - OPENFINANCE - VALOR E TIPO]
def valor_e_tipo(amount: float | None) -> tuple[float, str]:
    """A Pluggy manda o valor com sinal; o nosso contrato usa tipo + valor positivo."""
    valor = float(amount or 0)
    return (abs(valor), "expense" if valor < 0 else "income")
# ⚙️ [FIM: DOMÍNIO - OPENFINANCE - VALOR E TIPO]


# ⚙️ [INÍCIO: DOMÍNIO - OPENFINANCE - DATA ISO PARA DATE]
def data_iso_para_date(valor: str | None) -> str:
    """`2026-07-23T00:00:00.000Z` -> `2026-07-23` (o nosso contrato guarda so a data)."""
    return (valor or "")[:10]
# ⚙️ [FIM: DOMÍNIO - OPENFINANCE - DATA ISO PARA DATE]


# ⚙️ [INÍCIO: DOMÍNIO - OPENFINANCE - DIA DE]
def dia_de(data_iso: str | None) -> int:
    """Dia do mes de uma data ISO (fechamento/vencimento do cartao)."""
    texto = data_iso_para_date(data_iso)
    try:
        return int(texto[8:10])
    except ValueError:
        return 0
# ⚙️ [FIM: DOMÍNIO - OPENFINANCE - DIA DE]


# ⚙️ [INÍCIO: DOMÍNIO - OPENFINANCE - TIPO DA CONTA]
def tipo_da_conta(subtype: str | None) -> str:
    return TIPOS_DE_CONTA.get((subtype or "").upper(), "checking")
# ⚙️ [FIM: DOMÍNIO - OPENFINANCE - TIPO DA CONTA]


# ⚙️ [INÍCIO: DOMÍNIO - OPENFINANCE - STATUS DA CONEXAO]
def status_da_conexao(status: str | None) -> str:
    return STATUS_DA_CONEXAO.get((status or "").upper(), "connecting")
# ⚙️ [FIM: DOMÍNIO - OPENFINANCE - STATUS DA CONEXAO]


# ⚙️ [INÍCIO: DOMÍNIO - OPENFINANCE - NOME DA CONTA]
def nome_da_conta(conta: dict[str, Any]) -> str:
    return str(conta.get("marketingName") or conta.get("name") or "Conta")
# ⚙️ [FIM: DOMÍNIO - OPENFINANCE - NOME DA CONTA]


# ⚙️ [INÍCIO: DOMÍNIO - OPENFINANCE - COR PARA]
def cor_para(chave: str) -> str:
    return PALETA[sum(ord(caractere) for caractere in chave) % len(PALETA)]
# ⚙️ [FIM: DOMÍNIO - OPENFINANCE - COR PARA]


# ⚙️ [INÍCIO: DOMÍNIO - OPENFINANCE - CATEGORIA POR NOME]
def categoria_por_nome(
    categoria: str | None,
    tipo: str,
    categorias: list[dict[str, Any]],
) -> str:
    """Categoria da Pluggy -> id da nossa categoria.

    Sem correspondencia, cai na primeira categoria do mesmo tipo (despesa ou receita),
    porque `categoryId` e obrigatorio no nosso banco.
    """
    alvo = CATEGORIAS_POR_NOME.get((categoria or "").strip().lower())
    if alvo:
        for item in categorias:
            if str(item.get("name")) == alvo:
                return str(item.get("id") or "")

    for item in categorias:
        if str(item.get("type")) in (tipo, "both"):
            return str(item.get("id") or "")

    return ""
# ⚙️ [FIM: DOMÍNIO - OPENFINANCE - CATEGORIA POR NOME]


# ⚙️ [INÍCIO: DOMÍNIO - OPENFINANCE - MAPEAR CONTA]
def mapear_conta(
    conta: dict[str, Any],
    workspace_id: str,
    instituicao: str,
) -> dict[str, Any]:
    """Pluggy `/accounts` -> campos do nosso `Account` (sem `id`: quem decide e a sincronizacao)."""
    external_id = str(conta.get("id") or "")
    return {
        "workspaceId": workspace_id,
        "name": nome_da_conta(conta),
        "institution": instituicao,
        "type": tipo_da_conta(conta.get("subtype")),
        "balance": float(conta.get("balance") or 0),
        "color": cor_para(instituicao or external_id),
        "icon": "wallet",
        "currency": str(conta.get("currencyCode") or "BRL"),
        "externalId": external_id,
        # §48: o saldo desta conta vem da INSTITUICAO — o app nao soma lancamentos nela.
        "balanceSource": "institution",
    }
# ⚙️ [FIM: DOMÍNIO - OPENFINANCE - MAPEAR CONTA]


# ⚙️ [INÍCIO: DOMÍNIO - OPENFINANCE - MAPEAR CARTAO]
def mapear_cartao(
    conta: dict[str, Any],
    workspace_id: str,
    instituicao: str,
) -> dict[str, Any]:
    """Conta do tipo CREDIT -> nosso `CreditCard`.

    O ciclo da fatura vem do proprio banco (`balanceCloseDate`/`balanceDueDate`), que e o
    que o app usa para calcular fatura e vencimento.
    """
    credito = conta.get("creditData") or {}
    external_id = str(conta.get("id") or "")
    numero = str(conta.get("number") or "")
    return {
        "workspaceId": workspace_id,
        "name": nome_da_conta(conta),
        "bank": instituicao,
        "brand": str(credito.get("brand") or "").title() or "Outra",
        "limit": float(credito.get("creditLimit") or 0),
        "closingDay": dia_de(credito.get("balanceCloseDate")),
        "dueDay": dia_de(credito.get("balanceDueDate")),
        "last4": numero[-4:] if numero else "",
        "color": cor_para(instituicao or external_id),
        "externalId": external_id,
    }
# ⚙️ [FIM: DOMÍNIO - OPENFINANCE - MAPEAR CARTAO]


# ⚙️ [INÍCIO: DOMÍNIO - OPENFINANCE - MAPEAR TRANSACAO]
def mapear_transacao(
    transacao: dict[str, Any],
    *,
    workspace_id: str,
    account_id: str,
    category_id: str,
    card_id: str | None = None,
    instituicao: str = "",
    counterparties: list[dict[str, Any]] | None = None,
    category_source: str = "",
) -> dict[str, Any]:
    """Pluggy `/transactions` -> campos do nosso `Transaction`.

    O `externalId` e o id da Pluggy: e ele que torna a sincronizacao idempotente (o dedup
    do backend usa `externalId` como primeiro nivel), entao rodar o sync duas vezes nao
    duplica lancamento.

    Atencao ao saldo: quem manda no saldo da conta e a INSTITUICAO (o `balance` que a
    Pluggy devolve). Por isso a transacao importada nao ajusta o saldo — diferente do
    lancamento criado a mao no app.

    A `description` passa pelo MESMO tratamento do Mercado Pago (`descricao_da_transacao`):
    nome do estabelecimento, legenda do provedor e rotulo do meio de pagamento.

    Movimentacao entre contas do proprio titular NAO vira `transfer` aqui: o app ainda nao
    pareia as duas pernas (§47), entao o padrao e o de PONTA UNICA — receita/despesa,
    identificavel pela categoria. O pareamento (`eh_transferencia_propria` +
    `transferGroupId`) e o passo que transforma as duas pernas em `transfer`.
    """
    valor, tipo = valor_e_tipo(transacao.get("amount"))
    return {
        "workspaceId": workspace_id,
        "type": tipo,
        "description": descricao_da_transacao(transacao, instituicao),
        # §53: a legenda ORIGINAL do banco fica guardada — o titulo pode mudar, o nome de
        # origem nao (serve para exibir na edicao e para o "Restaurar").
        "originalDescription": descricao_da_transacao(transacao, instituicao),
        "amount": valor,
        "date": data_iso_para_date(transacao.get("date")),
        "categoryId": category_id,
        "accountId": account_id,
        "cardId": card_id,
        "status": STATUS_DA_TRANSACAO.get(str(transacao.get("status") or "").upper(), "paid"),
        "externalId": str(transacao.get("id") or ""),
        # §47: quando pagador e recebedor sao o PROPRIO titular, a marca deixa o TIPO ajustavel
        # depois — a ponta unica entra como receita/despesa por falta da outra conta.
        "tags": ["importado"]
        + ([TAG_TRANSFERENCIA_INTERNA] if eh_transferencia_propria(transacao) else []),
        "isFixed": False,
        "counterparties": counterparties or [],
        "categorySource": category_source,
        # Trilha de ponta a ponta (§46): a origem do lancamento.
        "source": "openfinance",
        "reconciled": False,
    }
# ⚙️ [FIM: DOMÍNIO - OPENFINANCE - MAPEAR TRANSACAO]


# ⚙️ [INÍCIO: DOMÍNIO - OPENFINANCE - NOME DO ESTABELECIMENTO]
def nome_do_estabelecimento(transacao: dict[str, Any]) -> str:
    """Nome do estabelecimento (`merchant`), quando o provedor manda o objeto."""
    merchant = transacao.get("merchant")
    if not isinstance(merchant, dict):
        return ""
    return texto_limpo(merchant.get("name") or merchant.get("businessName"))
# ⚙️ [FIM: DOMÍNIO - OPENFINANCE - NOME DO ESTABELECIMENTO]


# ⚙️ [INÍCIO: DOMÍNIO - OPENFINANCE - IDENTIDADE DO ESTABELECIMENTO]
def _identidade_do_estabelecimento(transacao: dict[str, Any]) -> str:
    """CNPJ do estabelecimento — identidade estavel, quando existe."""
    merchant = transacao.get("merchant")
    if not isinstance(merchant, dict):
        return ""
    return str(merchant.get("cnpj") or merchant.get("document") or "").strip()
# ⚙️ [FIM: DOMÍNIO - OPENFINANCE - IDENTIDADE DO ESTABELECIMENTO]


# ⚙️ [INÍCIO: DOMÍNIO - OPENFINANCE - DADOS DE PAGAMENTO]
def _dados_de_pagamento(transacao: dict[str, Any]) -> dict[str, Any]:
    dados = transacao.get("paymentData")
    return dados if isinstance(dados, dict) else {}
# ⚙️ [FIM: DOMÍNIO - OPENFINANCE - DADOS DE PAGAMENTO]


# ⚙️ [INÍCIO: DOMÍNIO - OPENFINANCE - ROTULO DO MEIO]
def _rotulo_do_meio(transacao: dict[str, Any]) -> str:
    """Rotulo curto do meio de pagamento, a partir do `paymentData` da Pluggy."""
    dados = _dados_de_pagamento(transacao)
    for chave in ("paymentMethod", "method"):
        rotulo = rotulo_do_metodo(dados.get(chave))
        if rotulo:
            return rotulo
    return ""
# ⚙️ [FIM: DOMÍNIO - OPENFINANCE - ROTULO DO MEIO]


# ⚙️ [INÍCIO: DOMÍNIO - OPENFINANCE - DESCRICAO DA TRANSACAO]
def descricao_da_transacao(transacao: dict[str, Any], instituicao: str = "") -> str:
    """Nome do lancamento, do mais informativo para o mais generico (igual ao Mercado Pago).

    1. o **nome do estabelecimento** (`merchant.name/businessName`);
    2. a **descricao** que o provedor mandou (limpa de espacos/quebras);
    3. a **descricao bruta** (`descriptionRaw`);
    4. um **rotulo curto do meio de pagamento** ("Pix", "TED");
    5. o nome da **instituicao** (ultimo recurso, nunca vazio na pratica).
    """
    texto = (
        nome_do_estabelecimento(transacao)
        or texto_limpo(transacao.get("description"))
        or texto_limpo(transacao.get("descriptionRaw"))
        or _rotulo_do_meio(transacao)
    )
    return texto or texto_limpo(instituicao) or "Lançamento"
# ⚙️ [FIM: DOMÍNIO - OPENFINANCE - DESCRICAO DA TRANSACAO]


# ⚙️ [INÍCIO: DOMÍNIO - OPENFINANCE - DOCUMENTO DE]
def _documento_de(lado: dict[str, Any]) -> str:
    documento = lado.get("documentNumber")
    if isinstance(documento, dict):
        return str(documento.get("value") or "").strip()
    return str(documento or "").strip()
# ⚙️ [FIM: DOMÍNIO - OPENFINANCE - DOCUMENTO DE]


# ⚙️ [INÍCIO: DOMÍNIO - OPENFINANCE - NOME DE]
def _nome_de(lado: dict[str, Any]) -> str:
    return texto_limpo(lado.get("name"))
# ⚙️ [FIM: DOMÍNIO - OPENFINANCE - NOME DE]


# ⚙️ [INÍCIO: DOMÍNIO - OPENFINANCE - MESMO TITULAR]
def _mesmo_titular(dados: dict[str, Any]) -> bool:
    """Pagador e recebedor sao a MESMA pessoa (transferencia entre contas proprias)."""
    pagador = dados.get("payer")
    recebedor = dados.get("receiver")
    if not isinstance(pagador, dict) or not isinstance(recebedor, dict):
        return False
    doc_pagador = _documento_de(pagador)
    doc_recebedor = _documento_de(recebedor)
    if doc_pagador and doc_recebedor and doc_pagador == doc_recebedor:
        return True
    nome_pagador = _nome_de(pagador)
    nome_recebedor = _nome_de(recebedor)
    return bool(nome_pagador) and nome_pagador == nome_recebedor
# ⚙️ [FIM: DOMÍNIO - OPENFINANCE - MESMO TITULAR]


# ⚙️ [INÍCIO: DOMÍNIO - OPENFINANCE - LADO CONTRARIO]
def _lado_contrario(transacao: dict[str, Any]) -> dict[str, Any]:
    """Lado que NAO e a nossa conta: quem recebeu (saida) ou quem pagou (entrada)."""
    dados = _dados_de_pagamento(transacao)
    tipo = str(transacao.get("type") or "").upper()
    lado = dados.get("receiver") if tipo == "DEBIT" else dados.get("payer")
    return lado if isinstance(lado, dict) else {}
# ⚙️ [FIM: DOMÍNIO - OPENFINANCE - LADO CONTRARIO]


# ⚙️ [INÍCIO: DOMÍNIO - OPENFINANCE - EH TRANSFERENCIA PROPRIA]
def eh_transferencia_propria(transacao: dict[str, Any]) -> bool:
    """Movimentacao entre contas do PROPRIO titular (§47).

    O pagador e o recebedor sao a mesma pessoa (documento ou nome), entao nao e receita
    nem despesa: o dinheiro apenas mudou de conta. Aqui o saldo NAO depende disso (quem
    manda no saldo de uma conta sincronizada e a instituicao), mas os TOTAIS sim — sem esta
    marcacao, uma transferencia entre contas proprias inflaria receita e despesa.
    """
    return _mesmo_titular(_dados_de_pagamento(transacao))
# ⚙️ [FIM: DOMÍNIO - OPENFINANCE - EH TRANSFERENCIA PROPRIA]


# ⚙️ [INÍCIO: DOMÍNIO - OPENFINANCE - CONTRAPARTES DA TRANSACAO]
def contrapartes_da_transacao(
    transacao: dict[str, Any], instituicao: str = ""
) -> list[dict[str, Any]]:
    """Fatores de contraparte da transacao do Open Finance (§45).

    Mesmo contrato canonico do Mercado Pago: `merchant` (estabelecimento), `person`
    (pessoa) e `institution` (banco). Em transferencia entre contas do PROPRIO titular, a
    pessoa e substituida pela INSTITUICAO (via `routingNumber`): o nome nao discrimina.
    """
    fatores: list[dict[str, Any] | None] = [
        contraparte(
            "merchant",
            nome_do_estabelecimento(transacao),
            id=_identidade_do_estabelecimento(transacao),
            source=FONTE_OPENFINANCE,
        )
    ]

    dados = _dados_de_pagamento(transacao)
    if dados and _mesmo_titular(dados):
        lado = _lado_contrario(transacao)
        banco = instituicao_por_codigo(lado.get("routingNumber"))
        fatores.append(
            contraparte(
                "institution",
                banco,
                id=lado.get("routingNumber"),
                source=FONTE_OPENFINANCE,
                confidence="high" if banco else "low",
            )
        )
    else:
        lado = _lado_contrario(transacao)
        fatores.append(
            contraparte(
                "person",
                _nome_de(lado),
                id=_documento_de(lado),
                source=FONTE_OPENFINANCE,
            )
        )
        # Sem nome de pessoa, o banco da contraparte ainda ajuda (o codigo vem sempre).
        fatores.append(
            contraparte(
                "institution",
                instituicao_por_codigo(lado.get("routingNumber")),
                id=lado.get("routingNumber"),
                source=FONTE_OPENFINANCE,
                confidence="low",
            )
        )

    encontrados = contrapartes_unicas(fatores)
    if encontrados:
        return encontrados

    return contrapartes_unicas(
        [
            contraparte(
                "unknown",
                descricao_da_transacao(transacao, instituicao),
                source=FONTE_OPENFINANCE,
                confidence="low",
            )
        ]
    )
# ⚙️ [FIM: DOMÍNIO - OPENFINANCE - CONTRAPARTES DA TRANSACAO]


# ⚙️ [INÍCIO: DOMÍNIO - OPENFINANCE - CATEGORIA DO BANCO]
def categoria_do_banco(
    categoria: str | None,
    tipo: str,
    categorias: list[dict[str, Any]],
) -> str:
    """Categoria que a Pluggy mandou -> id da nossa (ou `""` quando nao ha correspondencia).

    Diferente de `categoria_por_nome`, NAO cai na primeira do tipo: devolver `""` e o que
    permite o chamador tentar o fallback compartilhado antes disso.
    """
    alvo = CATEGORIAS_POR_NOME.get((categoria or "").strip().lower())
    if alvo:
        return id_da_categoria(alvo, categorias)
    return ""
# ⚙️ [FIM: DOMÍNIO - OPENFINANCE - CATEGORIA DO BANCO]

# ⚙️ [FIM: DOMÍNIO - OPENFINANCE]

"""Mapeamento dos dados do Mercado Pago para o nosso contrato (puro e testavel).

O Mercado Pago devolve valor COM sinal (debito negativo) e data em ISO com hora; o nosso
contrato usa `type` + valor positivo e `date` como `YYYY-MM-DD`. A traducao fica aqui,
isolada da rede — por isso da para testar o mapeamento sem tocar na API.

Idempotencia: cada movimentacao guarda o id do Mercado Pago em `externalId`, que e o
primeiro nivel do dedup (§43). Rodar a sincronizacao de novo nao duplica o extrato.
"""
from __future__ import annotations

from typing import Any

PALETA = ["#0ea5e9", "#22c55e", "#f97316", "#8b5cf6", "#ec4899", "#facc15"]
COR_MERCADO_PAGO = "#0ea5e9"

# Palavras no historico/descricao -> nome das nossas categorias (as do seed, em pt-BR). O
# Mercado Pago nao categoriza como a Pluggy, entao o melhor palpite vem do texto.
PALAVRAS_POR_CATEGORIA = {
    "salario": "Salário",
    "salário": "Salário",
    "proventos": "Salário",
    "rendimento": "Investimentos",
    "supermercado": "Alimentação",
    "mercado": "Alimentação",
    "restaurante": "Alimentação",
    "ifood": "Alimentação",
    "posto": "Transporte",
    "combustivel": "Transporte",
    "combustível": "Transporte",
    "uber": "Transporte",
    "farmacia": "Saúde",
    "farmácia": "Saúde",
    "aluguel": "Moradia",
    "energia": "Moradia",
    "agua": "Moradia",
    "internet": "Moradia",
    "netflix": "Lazer",
    "spotify": "Lazer",
    "cinema": "Lazer",
    "amazon": "Compras",
    "mercado livre": "Compras",
    "imposto": "Impostos",
}

# payment_type_id do Mercado Pago -> rotulo para o lancamento
TIPOS_DE_PAGAMENTO = {
    "account_money": "Saldo Mercado Pago",
    "credit_card": "Cartão de crédito",
    "debit_card": "Cartão de débito",
    "ticket": "Boleto",
    "bank_transfer": "Transferência/Pix",
    "atm": "Caixa eletrônico",
    "digital_wallet": "Carteira digital",
    "voucher": "Voucher",
}

# status do pagamento -> status do nosso Transaction
STATUS_DO_PAGAMENTO = {
    "approved": "paid",
    "pending": "pending",
    "in_process": "pending",
    "authorized": "pending",
}

# Pagamentos que NAO entram no extrato: nao aconteceram, foram desfeitos ou estao em disputa.
STATUS_IGNORADOS = {"rejected", "cancelled", "refunded", "charged_back", "in_mediation"}


def data_iso_para_date(valor: str | None) -> str:
    """`2026-07-23T00:00:00.000-03:00` -> `2026-07-23` (o nosso contrato guarda so a data)."""
    return (valor or "")[:10]


def external_id_do_usuario(user_id: str) -> str:
    """Id da conta sincronizada: `mp:<id do usuario no Mercado Pago>`.

    O prefixo evita colisao com ids de outros provedores de sincronizacao (ex.: Pluggy).
    """
    return f"mp:{user_id}"


def external_id_do_pagamento(pagamento: dict[str, Any]) -> str:
    """Id do pagamento no nosso banco: `mp-<id>` (o id do Mercado Pago e numerico)."""
    return f"mp-{pagamento.get('id')}"


def valor_do_pagamento(pagamento: dict[str, Any]) -> float:
    """Valor liquido do pagamento (bruto menos estornado), sempre positivo."""
    bruto = float(pagamento.get("transaction_amount") or 0)
    estornado = float(pagamento.get("transaction_amount_refunded") or 0)
    return round(bruto - estornado, 2)


def status_do_pagamento(status: str | None) -> str | None:
    """Status do nosso `Transaction` — ou `None` quando o pagamento NAO deve ser importado."""
    chave = (status or "").strip().lower()
    if chave in STATUS_IGNORADOS:
        return None
    return STATUS_DO_PAGAMENTO.get(chave, "paid")


def descricao_do_pagamento(pagamento: dict[str, Any]) -> str:
    """Descricao do lancamento: a do Mercado Pago quando existe; senao, o meio de pagamento."""
    texto = str(pagamento.get("description") or "").strip()
    if texto:
        return texto
    tipo = TIPOS_DE_PAGAMENTO.get(str(pagamento.get("payment_type_id") or "").strip().lower())
    metodo = str(pagamento.get("payment_method_id") or "").strip()
    if tipo and metodo:
        return f"{tipo} ({metodo})"
    return tipo or metodo or "Mercado Pago"


def id_do_coletor(pagamento: dict[str, Any]) -> str:
    """Id de quem RECEBEU o pagamento.

    O Mercado Pago ora devolve `collector` como objeto (`{"id": ...}`), ora como id simples, e
    o detalhe do pagamento usa `collector_id` — aceitamos as tres formas para a direcao nao
    depender do formato da resposta.
    """
    coletor = pagamento.get("collector")
    if isinstance(coletor, dict):
        return str(coletor.get("id") or "")
    if coletor not in (None, ""):
        return str(coletor)
    return str(pagamento.get("collector_id") or "")


def id_do_pagador(pagamento: dict[str, Any]) -> str:
    """Id de quem PAGOU.

    Atencao: no `payments/search` o pagador nem sempre vem no campo plano `payer_id` — em
    `partition_transfer` (repasse de pagamento) ele vem só dentro do objeto `payer`. Ler os
    dois evita classificar entrada de dinheiro como despesa.
    """
    direto = pagamento.get("payer_id")
    if direto not in (None, ""):
        return str(direto)
    pagador = pagamento.get("payer")
    if isinstance(pagador, dict):
        return str(pagador.get("id") or "")
    return str(pagador or "")


def direcao_do_pagamento(pagamento: dict[str, Any], user_id: str) -> str:
    """Receita ou despesa: compara o pagador e o recebedor com o NOSSO usuario.

    No Mercado Pago o valor vem sempre positivo; quem diz a direcao e o papel do usuario:

    - somos o **recebedor** (`collector`) e nao o pagador -> entrada;
    - somos o **pagador** -> saida;
    - existe pagador e NAO somos nos (caso dos `partition_transfer`, em que o recebedor nao
      vem no resultado) -> entrada.
    """
    coletor = id_do_coletor(pagamento)
    pagador = id_do_pagador(pagamento)

    if coletor and coletor == user_id and pagador != user_id:
        return "income"
    if pagador and pagador == user_id and coletor != user_id:
        return "expense"
    if pagador and pagador != user_id:
        return "income"
    return "expense"


def cor_para(chave: str) -> str:
    return PALETA[sum(ord(caractere) for caractere in chave) % len(PALETA)]


def categoria_por_nome(
    descricao: str | None,
    tipo: str,
    categorias: list[dict[str, Any]],
) -> str:
    """Descricao do movimento -> id da nossa categoria.

    Procura uma palavra conhecida no texto; sem correspondencia, cai na primeira categoria
    do mesmo tipo (despesa ou receita), porque `categoryId` e obrigatorio no nosso banco.
    """
    texto = (descricao or "").strip().lower()
    alvo = ""
    if texto:
        for palavra, nome in PALAVRAS_POR_CATEGORIA.items():
            if palavra in texto:
                alvo = nome
                break

    if alvo:
        for item in categorias:
            if str(item.get("name")) == alvo:
                return str(item.get("id") or "")

    for item in categorias:
        if str(item.get("type")) in (tipo, "both"):
            return str(item.get("id") or "")
    return ""


# Nome da categoria usada para movimentacao entre contas do proprio usuario. E uma categoria
# NORMAL (pode ser renomeada/reclassificada/excluida) — existe para marcar a transferencia sem
# inventar um tipo novo, deixando o usuario reclassificar depois.
CATEGORIA_TRANSFERENCIA = "Transferências"


def eh_transferencia_interna(pagamento: dict[str, Any], user_id: str) -> bool:
    """Movimentacao entre contas do proprio usuario (nao e receita nem despesa).

    Dois sinais que a API oferece:

    - `operation_type == "money_transfer"`: transferencia entre contas Mercado Pago;
    - Pix **recebido** de banco (`bank_transfer`): e assim que a carteira e carregada a partir
      de outra conta. Como o app nao tem a conta de origem para montar uma transferencia de
      verdade, o lancamento entra com a categoria "Transferencias", que o usuario pode trocar.
    """
    operacao = str(pagamento.get("operation_type") or "").strip().lower()
    if operacao == "money_transfer":
        return True
    tipo = str(pagamento.get("payment_type_id") or "").strip().lower()
    return tipo == "bank_transfer" and direcao_do_pagamento(pagamento, user_id) == "income"


def mapear_conta(user_id: str, workspace_id: str) -> dict[str, Any]:
    """Conta do Mercado Pago -> campos do nosso `Account` (sem `id` e **sem saldo**).

    O saldo NAO vem da API: os endpoints de conta (`/users/{id}/mercadopago_account/...`)
    sao recusados para a maioria das aplicacoes. Quem define o saldo e a sincronizacao, a
    partir das movimentacoes importadas.
    """
    return {
        "workspaceId": workspace_id,
        "name": "Mercado Pago",
        "institution": "Mercado Pago",
        "type": "checking",
        "balance": 0.0,
        "color": COR_MERCADO_PAGO,
        "icon": "wallet",
        "currency": "BRL",
        "externalId": external_id_do_usuario(user_id),
    }


def mapear_pagamento(
    pagamento: dict[str, Any],
    *,
    workspace_id: str,
    account_id: str,
    category_id: str,
    user_id: str,
) -> dict[str, Any]:
    """Pagamento do Mercado Pago -> campos do nosso `Transaction`.

    O `externalId` (`mp-<id>`) e o que torna a sincronizacao idempotente.
    """
    return {
        "workspaceId": workspace_id,
        "type": direcao_do_pagamento(pagamento, user_id),
        "description": descricao_do_pagamento(pagamento),
        "amount": valor_do_pagamento(pagamento),
        "date": data_iso_para_date(
            pagamento.get("date_approved") or pagamento.get("date_created")
        ),
        "categoryId": category_id,
        "accountId": account_id,
        "cardId": None,
        "status": status_do_pagamento(pagamento.get("status")) or "paid",
        "externalId": external_id_do_pagamento(pagamento),
        "tags": [],
        "isFixed": False,
    }

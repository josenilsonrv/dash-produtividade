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

# status do movimento no Mercado Pago -> status do nosso Transaction
STATUS_DO_MOVIMENTO = {
    "approved": "paid",
    "processed": "paid",
    "completed": "paid",
    "released": "paid",
    "pending": "pending",
    "in_process": "pending",
    "authorized": "pending",
}


def valor_e_tipo(amount: float | None) -> tuple[float, str]:
    """O Mercado Pago manda o valor com sinal; o nosso contrato usa tipo + valor positivo."""
    valor = float(amount or 0)
    return (abs(valor), "expense" if valor < 0 else "income")


def data_iso_para_date(valor: str | None) -> str:
    """`2026-07-23T00:00:00.000Z` -> `2026-07-23` (o nosso contrato guarda so a data)."""
    return (valor or "")[:10]


def external_id_do_usuario(user_id: str) -> str:
    """Id da conta sincronizada no nosso banco: `mp:<id do usuario no Mercado Pago>`.

    O prefixo evita colisao com ids de outros provedores de sincronizacao (ex.: Pluggy).
    """
    return f"mp:{user_id}"


def valor_do_saldo(balance: dict[str, Any] | None) -> float:
    """Saldo da conta, aceitando os nomes que o Mercado Pago usa.

    `available_balance` e o valor disponivel (o que o app mostra); `total_amount` e o total.
    """
    dados = balance or {}
    for chave in ("available_balance", "total_amount", "balance"):
        if dados.get(chave) is not None:
            try:
                return float(dados[chave])
            except (TypeError, ValueError):
                continue
    return 0.0


def status_do_movimento(status: str | None) -> str:
    return STATUS_DO_MOVIMENTO.get((status or "").strip().lower(), "paid")


def descricao_do_movimento(movimento: dict[str, Any]) -> str:
    texto = (
        movimento.get("description")
        or movimento.get("detail")
        or movimento.get("type")
        or ""
    )
    return str(texto).strip() or "Lançamento"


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


def mapear_conta(
    user_id: str,
    balance: dict[str, Any] | None,
    workspace_id: str,
) -> dict[str, Any]:
    """Conta do Mercado Pago -> campos do nosso `Account` (sem `id`: quem decide e o sync)."""
    return {
        "workspaceId": workspace_id,
        "name": "Mercado Pago",
        "institution": "Mercado Pago",
        "type": "checking",
        "balance": valor_do_saldo(balance),
        "color": COR_MERCADO_PAGO,
        "icon": "wallet",
        "currency": "BRL",
        "externalId": external_id_do_usuario(user_id),
    }


def mapear_transacao(
    movimento: dict[str, Any],
    *,
    workspace_id: str,
    account_id: str,
    category_id: str,
) -> dict[str, Any]:
    """Movimento do Mercado Pago -> campos do nosso `Transaction`.

    O `externalId` e o id do movimento: e ele que torna a sincronizacao idempotente.

    Atencao ao saldo: quem manda no saldo da conta e o proprio Mercado Pago (o endpoint de
    saldo). Por isso a transacao importada nao ajusta o saldo — diferente do lancamento
    criado a mao no app.
    """
    valor, tipo = valor_e_tipo(movimento.get("amount"))
    return {
        "workspaceId": workspace_id,
        "type": tipo,
        "description": descricao_do_movimento(movimento),
        "amount": valor,
        "date": data_iso_para_date(movimento.get("date_created") or movimento.get("date")),
        "categoryId": category_id,
        "accountId": account_id,
        "cardId": None,
        "status": status_do_movimento(movimento.get("status")),
        "externalId": str(movimento.get("id") or ""),
        "tags": [],
        "isFixed": False,
    }

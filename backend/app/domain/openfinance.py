"""Mapeamento dos dados da Pluggy para o nosso contrato (puro e testavel).

A Pluggy devolve valor COM sinal (debito negativo) e data em ISO com hora; o nosso contrato
usa `type` + valor positivo e `date` como `YYYY-MM-DD`. A traducao fica aqui, isolada da
rede — por isso da para testar o mapeamento sem tocar na API.
"""
from __future__ import annotations

from typing import Any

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

# status da transacao na Pluggy -> status do nosso Transaction
STATUS_DA_TRANSACAO = {"POSTED": "paid", "PENDING": "pending"}

# Cores para as contas criadas (a Pluggy nao manda cor). Deterministico de proposito: a
# mesma conta recebe sempre a mesma cor, sem depender de aleatoriedade.
PALETA = ["#8b5cf6", "#f97316", "#22c55e", "#06b6d4", "#ec4899", "#facc15"]


def valor_e_tipo(amount: float | None) -> tuple[float, str]:
    """A Pluggy manda o valor com sinal; o nosso contrato usa tipo + valor positivo."""
    valor = float(amount or 0)
    return (abs(valor), "expense" if valor < 0 else "income")


def data_iso_para_date(valor: str | None) -> str:
    """`2026-07-23T00:00:00.000Z` -> `2026-07-23` (o nosso contrato guarda so a data)."""
    return (valor or "")[:10]


def dia_de(data_iso: str | None) -> int:
    """Dia do mes de uma data ISO (fechamento/vencimento do cartao)."""
    texto = data_iso_para_date(data_iso)
    try:
        return int(texto[8:10])
    except ValueError:
        return 0


def tipo_da_conta(subtype: str | None) -> str:
    return TIPOS_DE_CONTA.get((subtype or "").upper(), "checking")


def status_da_conexao(status: str | None) -> str:
    return STATUS_DA_CONEXAO.get((status or "").upper(), "connecting")


def nome_da_conta(conta: dict[str, Any]) -> str:
    return str(conta.get("marketingName") or conta.get("name") or "Conta")


def cor_para(chave: str) -> str:
    return PALETA[sum(ord(caractere) for caractere in chave) % len(PALETA)]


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
    }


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


def mapear_transacao(
    transacao: dict[str, Any],
    *,
    workspace_id: str,
    account_id: str,
    category_id: str,
    card_id: str | None = None,
) -> dict[str, Any]:
    """Pluggy `/transactions` -> campos do nosso `Transaction`.

    O `externalId` e o id da Pluggy: e ele que torna a sincronizacao idempotente (o dedup
    do backend usa `externalId` como primeiro nivel), entao rodar o sync duas vezes nao
    duplica lancamento.

    Atencao ao saldo: quem manda no saldo da conta e a INSTITUICAO (o `balance` que a
    Pluggy devolve). Por isso a transacao importada nao ajusta o saldo — diferente do
    lancamento criado a mao no app.
    """
    valor, tipo = valor_e_tipo(transacao.get("amount"))
    return {
        "workspaceId": workspace_id,
        "type": tipo,
        "description": str(transacao.get("description") or "Lançamento"),
        "amount": valor,
        "date": data_iso_para_date(transacao.get("date")),
        "categoryId": category_id,
        "accountId": account_id,
        "cardId": card_id,
        "status": STATUS_DA_TRANSACAO.get(str(transacao.get("status") or "").upper(), "paid"),
        "externalId": str(transacao.get("id") or ""),
        "tags": [],
        "isFixed": False,
    }

# ⚙️ [INÍCIO: DOMÍNIO - PATRIMONY MOVEMENTS]
"""MOVIMENTACAO DE PATRIMONIO (§Saldo / §22).

Toda movimentacao de uma SUBcategoria (meta, investimento ou item de patrimonio) tem duas metades,
na MESMA transacao:

1. a **subcategoria** muda de valor (o cofrinho engorda, o investimento recebe o aporte);
2. nasce um **LANCAMENTO VINCULADO** — `transfer` quando o dinheiro so mudou de lugar
   (aporte/resgate: NEUTRO em receitas/despesas, so mexe Saldo/Patrimonio) ou `income` no
   **rendimento**, que e ganho real e entra em Receitas com a categoria escolhida.

O lancamento e o que da RASTRO: ele aparece em Transacoes, no historico da subcategoria e na linha
"Movimentacao de patrimonio do mes" do Dashboard. Sem ele, o dinheiro sairia da conta sem historia.

O EFEITO NO SALDO nao e feito aqui na mao: quem aplica e o fluxo unico de lancamentos
(`balances.apply_effect`, via `lancamentos.criar`) — senao o saldo contaria duas vezes.
"""
from __future__ import annotations

from collections.abc import Iterable, Mapping
from typing import Any

from sqlalchemy.orm import Session

from ..models import Goal, Investment, PatrimonyItem, Transaction
from .dates import today_iso
from .lancamentos import categoria_de_transferencia
from .lancamentos import criar as criar_lancamento

# ============ TIPOS DE MOVIMENTACAO ============
APORTE = "aporte"
RESGATE = "resgate"
RENDIMENTO = "rendimento"
TIPOS = (APORTE, RESGATE, RENDIMENTO)

# Alvos aceitos -> (campo de VINCULO no lancamento, entidade).
ALVO_POR_CHAVE: dict[str, tuple[str, Any]] = {
    "goal": ("goalId", Goal),
    "investment": ("investmentId", Investment),
    "patrimonyItem": ("patrimonyItemId", PatrimonyItem),
}

# Alvos -> a COLUNA de valor que a movimentacao mexe (cada subcategoria tem a sua).
CAMPO_DE_VALOR: dict[str, str] = {
    "goal": "currentAmount",
    "investment": "currentValue",
    "patrimonyItem": "amount",
}

# Titulo do lancamento por tipo: e por ele que a movimentacao se reconhece na lista.
ROTULO_DO_TIPO = {APORTE: "Aporte", RESGATE: "Resgate", RENDIMENTO: "Rendimento"}


# ⚙️ [INÍCIO: DOMÍNIO - PATRIMONY MOVEMENTS - TITULO]
def titulo_do_lancamento(tipo: str, nome: str) -> str:
    """`<Tipo> — <subcategoria>` (ex.: "Aporte — CDB Inter")."""
    return f"{ROTULO_DO_TIPO.get(tipo, tipo.capitalize())} — {nome or 'subcategoria'}"
# ⚙️ [FIM: DOMÍNIO - PATRIMONY MOVEMENTS - TITULO]


# ⚙️ [INÍCIO: DOMÍNIO - PATRIMONY MOVEMENTS - NOVO VALOR]
def novo_valor(tipo: str, valor: float, valor_atual: float) -> float:
    """Valor da subcategoria DEPOIS da movimentacao (nunca abaixo de zero).

    - aporte: entra dinheiro -> sobe;
    - resgate: sai dinheiro -> desce;
    - rendimento: o valor aplicado RENDEU -> sobe (o dinheiro continua aplicado).
    """
    if tipo == APORTE or tipo == RENDIMENTO:
        return max(valor_atual + valor, 0.0)
    return max(valor_atual - valor, 0.0)
# ⚙️ [FIM: DOMÍNIO - PATRIMONY MOVEMENTS - NOVO VALOR]


# ⚙️ [INÍCIO: DOMÍNIO - PATRIMONY MOVEMENTS - TIPO INVERSO]
def tipo_inverso(tipo: str) -> str:
    """Tipo que DESFAZ a movimentacao no VALOR da subcategoria.

    `aporte` e `rendimento` SOMAM ao valor; `resgate` SUBTRAI. O inverso, portanto, e o `resgate`
    para os dois primeiros e o `aporte` para o ultimo: desfazer um rendimento e REDUZIR o valor,
    como um resgate (nao existe "rendimento negativo").

    Espelhar pelo SINAL do efeito (e nao pelo rotulo) e o que evita o erro de desfazer um
    rendimento somando de novo.
    """
    return RESGATE if tipo in (APORTE, RENDIMENTO) else APORTE
# ⚙️ [FIM: DOMÍNIO - PATRIMONY MOVEMENTS - TIPO INVERSO]


# ⚙️ [INÍCIO: DOMÍNIO - PATRIMONY MOVEMENTS - REGISTRAR]
def registrar(
    db: Session,
    *,
    alvo: str,
    alvo_id: str,
    tipo: str,
    valor: float,
    date: str | None = None,
    account_id: str | None = None,
    category_id: str | None = None,
    workspace_id: str | None = None,
    user_id: str | None = None,
) -> tuple[Transaction, Any]:
    """Registra a movimentacao: mexe na subcategoria e cria o LANCAMENTO VINCULADO.

    Devolve `(lancamento, subcategoria)`. Levanta `ValueError` quando o pedido nao faz sentido
    (alvo/tipo desconhecido, valor <= 0, rendimento sem categoria ou subcategoria inexistente).
    """
    if alvo not in ALVO_POR_CHAVE:
        raise ValueError("Alvo de movimentacao invalido.")
    if tipo not in TIPOS:
        raise ValueError("Tipo de movimentacao invalido.")
    if valor <= 0:
        raise ValueError("O valor da movimentacao deve ser maior que zero.")
    # RENDIMENTO e receita: exige categoria ANTES de qualquer mutacao. Sem isso, um pedido
    # recusado ja teria mexido no valor da subcategoria (recusa nao pode deixar nada pela metade).
    if tipo == RENDIMENTO and not category_id:
        raise ValueError("Escolha a categoria do rendimento.")

    campo_vinculo, entidade = ALVO_POR_CHAVE[alvo]
    alvo_row = db.get(entidade, alvo_id)
    if alvo_row is None:
        raise ValueError("Subcategoria de patrimonio nao encontrada.")

    # INVESTIMENTO: `amount` e o valor APLICADO (o principal) e `currentValue` e o valor de hoje.
    # O rendimento mexe SO no `currentValue`; aporte/resgate mexem nos dois.
    campo_valor = CAMPO_DE_VALOR[alvo]
    atualizado = novo_valor(tipo, valor, float(getattr(alvo_row, campo_valor) or 0))
    if alvo == "investment":
        alvo_row.currentValue = atualizado
        if tipo != RENDIMENTO:
            principal = float(alvo_row.amount or 0) + (valor if tipo == APORTE else -valor)
            alvo_row.amount = max(principal, 0.0)
    elif alvo == "goal":
        alvo_row.currentAmount = atualizado
    else:
        alvo_row.amount = atualizado

    nome = str(getattr(alvo_row, "name", "") or "")
    dados: dict[str, Any] = {
        "type": "income" if tipo == RENDIMENTO else "transfer",
        "description": titulo_do_lancamento(tipo, nome),
        "amount": valor,
        "date": str(date or today_iso()),
        "status": "paid",
        "tags": [],
        "isFixed": False,
        campo_vinculo: alvo_id,
    }

    if tipo == RENDIMENTO:
        # GANHO REAL: entra em Receitas com a categoria do usuario. O dinheiro NAO passou pela
        # conta — o valor rendeu e continua aplicado —, entao nao ha conta nesta ponta.
        dados["categoryId"] = category_id
        dados["categorySource"] = "manual"
        dados["accountId"] = ""
    else:
        # Dinheiro que so mudou de lugar. A ponta que E CONTA vai no lado certo: o aporte DEBITA a
        # conta (origem) e o resgate a CREDITA (destino) — a outra ponta e a subcategoria.
        dados["categoryId"] = categoria_de_transferencia(db, user_id=user_id)
        dados["categorySource"] = "system"
        if tipo == APORTE:
            dados["accountId"] = str(account_id or "")
            dados["toAccountId"] = ""
        else:
            dados["accountId"] = ""
            dados["toAccountId"] = str(account_id or "")

    lancamento = criar_lancamento(
        db,
        dados,
        source="manual",
        workspace_id=workspace_id or getattr(alvo_row, "workspaceId", None),
    )
    return lancamento, alvo_row
# ⚙️ [FIM: DOMÍNIO - PATRIMONY MOVEMENTS - REGISTRAR]


# ⚙️ [INÍCIO: DOMÍNIO - PATRIMONY MOVEMENTS - TIPO DA MOVIMENTACAO]
def eh_movimentacao(
    transaction: Mapping[str, Any],
    contas_de_investimento: frozenset[str] | None = None,
) -> bool:
    """Movimentacao de patrimonio: tem vinculo com uma SUBcategoria OU toca uma CONTA `investment`.

    O lado por CONTA (§22) e' o que faz a regra valer para QUALQUER conta que o usuario criar como
    "Investimento" — sem depender de uma conta especifica nem de vinculo com meta/item.
    """
    if (
        transaction.get("goalId")
        or transaction.get("investmentId")
        or transaction.get("patrimonyItemId")
    ):
        return True
    if not contas_de_investimento or transaction.get("type") != "transfer":
        return False
    origem = str(transaction.get("accountId") or "")
    destino = str(transaction.get("toAccountId") or "")
    return origem in contas_de_investimento or (bool(destino) and destino in contas_de_investimento)


def tipo_da_movimentacao(
    transaction: Mapping[str, Any],
    contas_de_investimento: frozenset[str] | None = None,
) -> str:
    """Tipo derivado do PROPRIO lancamento (espelho de `tipoDaMovimentacao` do front).

    - Vincular (meta/investimento/item): `transfer` com conta de ORIGEM = **aporte** (o dinheiro
      saiu da conta); sem origem = **resgate** (entrou). `income` = **rendimento**.
    - CONTA `investment`: quem e' o investimento define a direcao — se a conta de investimento e' a
      ORIGEM, o dinheiro SAIU dela (**resgate**); se e' o DESTINO, ENTROU (**aporte**).

    Qualquer outro lancamento devolve `""`.
    """
    vinculada = bool(
        transaction.get("goalId")
        or transaction.get("investmentId")
        or transaction.get("patrimonyItemId")
    )
    origem = str(transaction.get("accountId") or "")
    destino = str(transaction.get("toAccountId") or "")
    toca_investimento = bool(
        contas_de_investimento
        and transaction.get("type") == "transfer"
        and (
            origem in contas_de_investimento
            or (bool(destino) and destino in contas_de_investimento)
        )
    )
    if not vinculada and not toca_investimento:
        return ""
    if transaction.get("type") == "income":
        return RENDIMENTO if vinculada else ""
    if transaction.get("type") != "transfer":
        return ""
    if toca_investimento and contas_de_investimento:
        return RESGATE if origem in contas_de_investimento else APORTE
    return APORTE if transaction.get("accountId") else RESGATE
# ⚙️ [FIM: DOMÍNIO - PATRIMONY MOVEMENTS - TIPO DA MOVIMENTACAO]


# ⚙️ [INÍCIO: DOMÍNIO - PATRIMONY MOVEMENTS - MOVIMENTACAO DO MES]
def movimentacao_do_mes(
    transactions: Iterable[Mapping[str, Any]],
    mes: str,
    contas_de_investimento: frozenset[str] | None = None,
) -> dict[str, float]:
    """Resumo do mes: quanto se moveu entre a CONTA e o PATRIMONIO (+ rendimentos).

    O RENDIMENTO nao entra no `liquido` — ele nao passou pelo caixa e ja aparece em RECEITAS.
    E a linha "Movimentacao de patrimonio do mes" do Dashboard (paridade com
    `movimentacaoPatrimonioDoMes` de `src/lib/patrimonyMovements.ts`).
    """
    aportes = 0.0
    resgates = 0.0
    rendimentos = 0.0
    for transacao in transactions:
        if not str(transacao.get("date") or "").startswith(mes):
            continue
        valor = float(transacao.get("amount") or 0)
        tipo = tipo_da_movimentacao(transacao, contas_de_investimento)
        if tipo == APORTE:
            aportes += valor
        elif tipo == RESGATE:
            resgates += valor
        elif tipo == RENDIMENTO:
            rendimentos += valor

    return {
        "aportes": round(aportes, 2),
        "resgates": round(resgates, 2),
        "liquido": round(aportes - resgates, 2),
        "rendimentos": round(rendimentos, 2),
    }
# ⚙️ [FIM: DOMÍNIO - PATRIMONY MOVEMENTS - MOVIMENTACAO DO MES]
# ⚙️ [FIM: DOMÍNIO - PATRIMONY MOVEMENTS]

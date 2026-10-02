# ⚙️ [INÍCIO: DOMÍNIO - FINANCE RULES]
"""ESPELHO de `src/lib/financeRules.ts` — a classificação única (§M1/M7).

A regra é a MESMA dos dois lados: mudar aqui exige mudar lá na MESMA fase (paridade provada em
`tests/test_calculos_parity.py`). As decisões do contrato §3:

- `conta_como_receita`: `income` pago **ou** crédito sem contrapartida (§47: origem = destino — o
  valor ENTROU na conta vindo de fora do app);
- `conta_como_despesa`: `expense` pago **ou** compra de cartão (competência), nunca cancelada;
- `efeito_no_caixa`: só PAGO e SEM cartão move a conta (transferência é neutra no total);
- `e_previsto`: pendente/atrasado SEM cartão e que não seja transferência;
- `esta_na_fatura`: compra de cartão não cancelada;
- `mes_de_competencia`: mês da `date`;
- `parcela_quitada`: pelo ciclo (cartão) ou pelo `status` (sem cartão); cancelada nunca.
"""
from __future__ import annotations

from collections.abc import Mapping
from typing import Any


# ⚙️ [INÍCIO: DOMÍNIO - FINANCE RULES - IS PAID]
def is_paid(transaction: Mapping[str, Any]) -> bool:
    """Lançamento já PAGO — a definição única de "aconteceu" (§M5)."""
    return transaction.get("status") == "paid"
# ⚙️ [FIM: DOMÍNIO - FINANCE RULES - IS PAID]


# ⚙️ [INÍCIO: DOMÍNIO - FINANCE RULES - IS EXPECTED]
def is_expected(transaction: Mapping[str, Any]) -> bool:
    """Lançamento que ainda não aconteceu (`pending`/`overdue`)."""
    return transaction.get("status") in ("pending", "overdue")
# ⚙️ [FIM: DOMÍNIO - FINANCE RULES - IS EXPECTED]


# ⚙️ [INÍCIO: DOMÍNIO - FINANCE RULES - CREDITO SEM CONTRAPARTIDA]
def credito_sem_contrapartida(transaction: Mapping[str, Any]) -> bool:
    """CRÉDITO SEM CONTRAPARTIDA (§47): a transferência com a MESMA conta nas duas pontas.

    A outra ponta não é uma conta do app (resgate do cofrinho, dinheiro que veio de fora): o valor
    ENTRA na conta e não existe despesa do outro lado para cancelar — é um INFLUXO real, e é por isso
    que ele conta como RECEITA (fonte única com `src/lib/financeRules.ts::creditoSemContrapartida`).
    """
    if transaction.get("type") != "transfer":
        return False
    origem = str(transaction.get("accountId") or "")
    return bool(origem) and origem == str(transaction.get("toAccountId") or "")
# ⚙️ [FIM: DOMÍNIO - FINANCE RULES - CREDITO SEM CONTRAPARTIDA]


# ⚙️ [INÍCIO: DOMÍNIO - FINANCE RULES - CONTA COMO RECEITA]
def conta_como_receita(transaction: Mapping[str, Any]) -> bool:
    """RECEITA do resultado: `income` pago ou CRÉDITO SEM CONTRAPARTIDA (§47).

    Contar o crédito sem contrapartida como receita é o que faz a EQUIVALÊNCIA do produto fechar: o
    Saldo (§Saldo — soma das contas correntes) = receitas - despesas, independente das movimentações,
    porque o §59 garante que as duas pontas do resultado estão numa conta corrente e todo o dinheiro
    que entra numa delas é receita.
    """
    if not is_paid(transaction):
        return False
    return transaction.get("type") == "income" or credito_sem_contrapartida(transaction)
# ⚙️ [FIM: DOMÍNIO - FINANCE RULES - CONTA COMO RECEITA]


# ⚙️ [INÍCIO: DOMÍNIO - FINANCE RULES - CONTA COMO DESPESA]
def conta_como_despesa(transaction: Mapping[str, Any]) -> bool:
    if transaction.get("type") != "expense" or transaction.get("status") == "cancelled":
        return False
    return is_paid(transaction) or bool(transaction.get("cardId"))
# ⚙️ [FIM: DOMÍNIO - FINANCE RULES - CONTA COMO DESPESA]


# ⚙️ [INÍCIO: DOMÍNIO - FINANCE RULES - EFEITO NO CAIXA]
def efeito_no_caixa(transaction: Mapping[str, Any]) -> float:
    if not is_paid(transaction) or transaction.get("cardId"):
        return 0.0
    amount = float(transaction.get("amount") or 0)
    if transaction.get("type") == "income":
        return amount
    if transaction.get("type") == "expense":
        return -amount
    if credito_sem_contrapartida(transaction):
        return amount
    return 0.0
# ⚙️ [FIM: DOMÍNIO - FINANCE RULES - EFEITO NO CAIXA]


# ⚙️ [INÍCIO: DOMÍNIO - FINANCE RULES - E PREVISTO]
def e_previsto(transaction: Mapping[str, Any]) -> bool:
    if transaction.get("type") == "transfer":
        return False
    return is_expected(transaction) and not transaction.get("cardId")
# ⚙️ [FIM: DOMÍNIO - FINANCE RULES - E PREVISTO]


# ⚙️ [INÍCIO: DOMÍNIO - FINANCE RULES - ESTA NA FATURA]
def esta_na_fatura(transaction: Mapping[str, Any]) -> bool:
    return (
        transaction.get("type") == "expense"
        and bool(transaction.get("cardId"))
        and transaction.get("status") != "cancelled"
    )
# ⚙️ [FIM: DOMÍNIO - FINANCE RULES - ESTA NA FATURA]


# ⚙️ [INÍCIO: DOMÍNIO - FINANCE RULES - MES DE COMPETENCIA]
def mes_de_competencia(transaction: Mapping[str, Any]) -> str:
    return str(transaction.get("date") or "")[:7]
# ⚙️ [FIM: DOMÍNIO - FINANCE RULES - MES DE COMPETENCIA]


# ⚙️ [INÍCIO: DOMÍNIO - FINANCE RULES - PARCELA QUITADA]
def parcela_quitada(transaction: Mapping[str, Any], ciclo_pago: bool) -> bool:
    if transaction.get("status") == "cancelled":
        return False
    if transaction.get("cardId"):
        return bool(ciclo_pago)
    return is_paid(transaction)
# ⚙️ [FIM: DOMÍNIO - FINANCE RULES - PARCELA QUITADA]


# ⚙️ [INÍCIO: DOMÍNIO - FINANCE RULES - CLASSIFICACAO]
# CLASSIFICAÇÃO ÚNICA (§C-status): o MESMO vocabulário — `aberta`, `pendente`, `atrasada`, `paga`
# (e `cancelada`) — para a FATURA, para a COMPRA de cartão e para qualquer LANÇAMENTO, venha ele de
# sincronização, de importação de arquivo ou de digitação manual. Antes cada tela tinha o seu
# vocabulário ("Fechada"/"Vencida" na fatura, "Atrasado" no lançamento, "A receber" nas métricas) e
# a mesma situação aparecia com três nomes diferentes.
CLASSIFICACAO_LABEL: dict[str, str] = {
    "aberta": "Aberta",
    "pendente": "Pendente",
    "atrasada": "Atrasada",
    "paga": "Paga",
    "cancelada": "Cancelada",
}


# ⚙️ [INÍCIO: DOMÍNIO - FINANCE RULES - CLASSIFICACAO DA FATURA]
def classificacao_da_fatura(
    *,
    total: float,
    open_amount: float,
    closing_date: str,
    due_date: str,
    hoje: str,
) -> str:
    """Classificação do CICLO da fatura: `aberta` -> `pendente` -> `atrasada` -> `paga`.

    - `paga`: existe pagamento que zerou o em aberto — quem manda e' o `CardStatementPayment` do
      ciclo (§D1=A), NUNCA o `status` das compras;
    - `aberta`: o ciclo ainda nao fechou (ou nao ha nada a pagar nele);
    - `pendente`: ja fechou e ainda nao venceu — fechada e' "pendente" (nada foi pago);
    - `atrasada`: passou do vencimento sem pagamento.
    """
    if total > 0 and open_amount == 0:
        return "paga"
    if total == 0:
        return "aberta"
    if hoje > due_date:
        return "atrasada"
    if hoje > closing_date:
        return "pendente"
    return "aberta"
# ⚙️ [FIM: DOMÍNIO - FINANCE RULES - CLASSIFICACAO DA FATURA]


# ⚙️ [INÍCIO: DOMÍNIO - FINANCE RULES - CLASSIFICACAO DO LANCAMENTO]
def classificacao_do_lancamento(
    transaction: Mapping[str, Any], *, ciclo: str | None = None
) -> str:
    """Classificação de um LANÇAMENTO — a MESMA escala da fatura.

    - `cancelada` nunca entra em nada;
    - compra de CARTÃO (`cardId`) herda a classificacao do CICLO (`ciclo`), quando o chamador a
      conhece: a compra fica `pendente` enquanto a fatura nao for paga e vira `paga` quando for —
      sem reescrever o `status` que veio do provedor (§50). O ciclo `aberta` conta como `pendente`
      (a compra nao esta "aberta": nada foi pago ainda);
    - sem cartao e sem ciclo: `paga` (`paid`), `atrasada` (`overdue`) ou `pendente`.
    """
    if transaction.get("status") == "cancelled":
        return "cancelada"
    if transaction.get("cardId") and ciclo:
        return "pendente" if ciclo == "aberta" else ciclo
    status = transaction.get("status")
    if status == "paid":
        return "paga"
    if status == "overdue":
        return "atrasada"
    return "pendente"
# ⚙️ [FIM: DOMÍNIO - FINANCE RULES - CLASSIFICACAO DO LANCAMENTO]
# ⚙️ [FIM: DOMÍNIO - FINANCE RULES - CLASSIFICACAO]


# ⚙️ [INÍCIO: DOMÍNIO - FINANCE RULES - TOTAIS]
def totais(transactions: list[Mapping[str, Any]]) -> dict[str, float]:
    """Receitas/despesas/saldo pelo CONTRATO — base do `dashboard_summary` (paridade de período)."""
    receitas = sum(float(t.get("amount") or 0) for t in transactions if conta_como_receita(t))
    despesas = sum(float(t.get("amount") or 0) for t in transactions if conta_como_despesa(t))
    return {"receitas": receitas, "despesas": despesas, "saldo": receitas - despesas}


__all__ = [
    "is_paid",
    "is_expected",
    "conta_como_receita",
    "conta_como_despesa",
    "credito_sem_contrapartida",
    "efeito_no_caixa",
    "e_previsto",
    "esta_na_fatura",
    "mes_de_competencia",
    "parcela_quitada",
    "CLASSIFICACAO_LABEL",
    "classificacao_da_fatura",
    "classificacao_do_lancamento",
    "totais",
]
# ⚙️ [FIM: DOMÍNIO - FINANCE RULES - TOTAIS]
# ⚙️ [FIM: DOMÍNIO - FINANCE RULES]

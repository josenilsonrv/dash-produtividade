# ⚙️ [INÍCIO: DOMÍNIO - BALANCES]
"""Efeito dos lancamentos pagos nos saldos das contas — FONTE UNICA (§F1).

O frontend NAO calcula mais este efeito: ao escrever um lancamento ele recarrega as contas e
exibe o numero que o servidor devolveu (`docs/plano-backend-fonte-unica.md`). Por isso nao ha
mais espelho em `AppContext.applyEffect` — quem decidir mudar a regra, muda AQUI.

Regras:
- `income`  pago: soma o valor na conta.
- `expense` pago: subtrai o valor da conta.
- `transfer` pago: subtrai da origem e soma no destino.
- Status diferente de `paid` nao altera saldo.
- Compra de CARTAO (`cardId`): NAO altera saldo — o dinheiro sai no pagamento da fatura (§D2).
- Conta cujo saldo vem da INSTITUICAO (`balanceSource == "institution"`): nao e ajustada (§48).
"""
from __future__ import annotations

from collections.abc import Iterable, Mapping
from typing import Any

from sqlalchemy.orm import Session

from ..models import Account


# ⚙️ [INÍCIO: DOMÍNIO - BALANCES - ADJUST ACCOUNT]
def adjust_account(db: Session, account_id: str | None, delta: float) -> None:
    """Ajusta o saldo de uma conta somando `delta`.

    Conta cujo saldo vem da INSTITUICAO (Open Finance) NAO e ajustada por aqui (§48): quem
    manda no valor e o banco. Sem esta trava, mover/editar/apagar um lancamento de uma conta
    sincronizada mexia num saldo que o app nao calcula — e a conta divergia ate a proxima
    sincronizacao.
    """
    if not account_id or delta == 0:
        return
    account = db.get(Account, account_id)
    if account is None:
        return
    if getattr(account, "balanceSource", "app") == "institution":
        return
    account.balance = float(account.balance or 0) + delta
# ⚙️ [FIM: DOMÍNIO - BALANCES - ADJUST ACCOUNT]


# ⚙️ [INÍCIO: DOMÍNIO - BALANCES - APPLY EFFECT]
def apply_effect(db: Session, transaction: Mapping[str, Any], sign: int = 1) -> None:
    """Aplica (`sign=1`) ou reverte (`sign=-1`) o efeito de um lancamento nos saldos."""
    if transaction.get("status") != "paid":
        return

    # §D2 (regra de ouro): uma compra no CARTAO nao movimenta a conta. Ela e uma despesa do
    # cartao e entra na fatura do ciclo; a conta e debitada UMA vez, no pagamento da fatura
    # (`POST /api/statements/pay`). Sem esta trava, a mesma compra seria debitada duas vezes
    # (na compra "paga" e, de novo, na fatura).
    if transaction.get("cardId"):
        return

    kind = transaction.get("type")
    amount = float(transaction.get("amount") or 0)

    if kind == "income":
        adjust_account(db, transaction.get("accountId"), sign * amount)
    elif kind == "expense":
        adjust_account(db, transaction.get("accountId"), -sign * amount)
    elif kind == "transfer":
        adjust_account(db, transaction.get("accountId"), -sign * amount)
        adjust_account(db, transaction.get("toAccountId"), sign * amount)
# ⚙️ [FIM: DOMÍNIO - BALANCES - APPLY EFFECT]


# ⚙️ [INÍCIO: DOMÍNIO - BALANCES - CLEAR EFFECT]
def clear_effect(db: Session, transaction: Mapping[str, Any]) -> None:
    """Reverte o efeito de um lancamento (usado ao editar/excluir)."""
    apply_effect(db, transaction, -1)
# ⚙️ [FIM: DOMÍNIO - BALANCES - CLEAR EFFECT]


# ⚙️ [INÍCIO: DOMÍNIO - BALANCES - CREDITAR DESTINO DAS TRANSFERENCIAS]
def creditar_destino_das_transferencias(db: Session, transaction_ids: Iterable[str]) -> int:
    """Credita a conta de DESTINO dos lancamentos que a REGRA converteu em transferencia (§47).

    O provedor importa SEM aplicar saldo na origem: a conta do Mercado Pago e recalculada por
    `saldo_das_movimentacoes` e a do Open Finance vem da instituicao. O DESTINO, porem, e uma conta
    do usuario (conta corrente) e recebe o valor — e a logica de fluxo (o dinheiro entrou nele).

    Passam SO os lancamentos que a REGRA de transferencia criou (`categorySource == "rule"`, com
    `toAccountId` e sem `transferGroupId`): o par fundido pelo pareamento (§52) se acerta sozinho e
    nao e tocado aqui. `adjust_account` respeita a conta cujo saldo vem da instituicao (§48) e a
    origem nao e mexida, entao sincronizar de novo nao duplica nada.
    """
    from ..models import Transaction

    creditados = 0
    for identificador in transaction_ids:
        linha = db.get(Transaction, identificador)
        if linha is None:
            continue
        if linha.type != "transfer" or not linha.toAccountId:
            continue
        # Transferencia para a MESMA conta (§47): neutra — nao ha o que creditar (o debito e o
        # credito se cancelam). Sem isto a conta ficava com +valor e o "Desfazer" nao zerava.
        if linha.toAccountId == linha.accountId:
            continue
        if linha.categorySource != "rule" or linha.transferGroupId:
            continue
        if linha.status != "paid" or linha.cardId:
            continue
        adjust_account(db, linha.toAccountId, float(linha.amount or 0))
        creditados += 1
    return creditados
# ⚙️ [FIM: DOMÍNIO - BALANCES - CREDITAR DESTINO DAS TRANSFERENCIAS]


# ⚙️ [INÍCIO: DOMÍNIO - BALANCES - SALDO DAS MOVIMENTACOES]
def saldo_das_movimentacoes(db: Session, account_id: str) -> float:
    """Saldo da conta somando as movimentacoes JA REALIZADAS (receitas menos despesas).

    Usado onde a fonte nao expoe o saldo da conta (o Mercado Pago recusa o endpoint de conta),
    entao o valor mostrado e o resultado das movimentacoes que estao no app. Recalcular do zero
    mantem o valor estavel mesmo rodando a sincronizacao de novo.

    Entram apenas as PAGAS: pendente/atrasado ainda nao saiu da conta — e, com o parcelamento,
    isso e o que separa "parcela que ja venceu" de "parcela futura".

    Compra de CARTAO (`cardId`) fica FORA (§D2): ela nao movimenta a conta — o dinheiro sai no
    pagamento da fatura. Sem isso, uma compra de cartao "paga" derrubaria o saldo duas vezes
    (uma aqui e outra na fatura).

    Transferencia entre contas do proprio usuario (§47) conta pelos DOIS lados: se a conta e a
    ORIGEM, o valor sai; se e o DESTINO, entra. Sem isso, uma carga de carteira ficaria negativa
    no extrato (o dinheiro entrou e o saldo cairia).
    """
    from sqlalchemy import or_, select

    from ..models import Transaction

    linhas = db.execute(
        select(Transaction).where(
            or_(Transaction.accountId == account_id, Transaction.toAccountId == account_id)
        )
    ).scalars().all()
    total = 0.0
    for linha in linhas:
        if linha.status != "paid":
            continue
        if linha.cardId:
            continue
        valor = float(linha.amount or 0)
        if linha.type == "income":
            total += valor
        elif linha.type == "expense":
            total -= valor
        elif linha.type == "transfer":
            # Transferencia para a MESMA conta (§47): o debito e o credito sao da mesma conta e se
            # cancelam — neutra. Sem esta trava, guardar/resgatar na propria corrente inflava o
            # saldo (e o "Desfazer" nao tinha como reverter: o efeito nunca foi aplicado).
            if linha.accountId == account_id and linha.toAccountId == account_id:
                continue
            total += valor if linha.toAccountId == account_id else -valor
    return round(total, 2)
# ⚙️ [FIM: DOMÍNIO - BALANCES - SALDO DAS MOVIMENTACOES]


# ⚙️ [INÍCIO: DOMÍNIO - BALANCES - SALDO DAS CONTAS CORRENTES]
# Tipo de conta que representa a CONTA CORRENTE: a base do Saldo (§Saldo).
TIPO_CONTA_CORRENTE = "checking"


def _campo(account: Mapping[str, Any] | Account, nome: str) -> Any:
    """Le um campo tanto de um dict (resposta/to_dict) quanto de uma linha ORM."""
    if isinstance(account, Mapping):
        return account.get(nome)
    return getattr(account, nome, None)


def saldo_das_contas_correntes(accounts: Iterable[Mapping[str, Any] | Account]) -> float:
    """SALDO = soma dos saldos das contas CORRENTES, acumulado (§Saldo).

    O dono do numero e o SERVIDOR (antes o frontend somava por conta propria). Poupanca, carteira
    digital, dinheiro e investimento NAO entram no Saldo — eles compõem o PATRIMONIO. Consequencia
    direta: transferir da corrente para a poupanca REDUZ o Saldo.

    Mesma definicao e mesmo arredondamento (2 casas) do modulo `src/lib/saldo.ts`, que passa a ser
    apenas EXIBICAO/fallback offline.
    """
    total = 0.0
    for account in accounts:
        if _campo(account, "type") != TIPO_CONTA_CORRENTE:
            continue
        total += float(_campo(account, "balance") or 0)
    return round(total, 2)
# ⚙️ [FIM: DOMÍNIO - BALANCES - SALDO DAS CONTAS CORRENTES]
# ⚙️ [FIM: DOMÍNIO - BALANCES]

# ⚙️ [INÍCIO: DOMÍNIO - DIVERGENCE]
"""Diagnostico de divergencia de saldo (§51).

O saldo de uma conta do Open Finance vem do BANCO. O app guarda a ultima foto que ele mandou
(`balanceAnchor` + `balanceAnchorDate`) e, a cada nova foto, reconstroi o que esperava:

    esperado = ancora + efeito dos lancamentos pagos registrados DEPOIS da ancora
    divergencia = saldo novo do banco - esperado

Zero (dentro da tolerancia) significa: o extrato do app fecha com o banco. Diferente de zero
significa furo — lancamento que nao foi importado, ou que entrou duas vezes (importacao feita
antes da trava do §48). Antes isso ficava INVISIVEL: a tela mostrava o saldo do banco e ninguem
sabia que a reconstrucao do app nao batia.
"""
from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Account, Transaction

# Centavo de folga: arredondamento de float nao e divergencia.
TOLERANCIA = 0.01


# ⚙️ [INÍCIO: DOMÍNIO - DIVERGENCE - EFEITO NO SALDO]
def _efeito_no_saldo(transaction: Transaction, account_id: str) -> float:
    """Quanto um lancamento pago move o saldo DESTA conta (mesma regra de `apply_effect`)."""
    if transaction.status != "paid":
        return 0.0
    # §D2: compra de CARTAO nao move a conta — o dinheiro sai no pagamento da fatura.
    # Sem esta trava o diagnostico acusava divergencia FALSA em conta com cartao (o
    # formulario manual exige `accountId` mesmo no cartao, entao o caso e alcancavel).
    if transaction.cardId:
        return 0.0
    amount = float(transaction.amount or 0)
    if transaction.type == "income":
        return amount if transaction.accountId == account_id else 0.0
    if transaction.type == "expense":
        return -amount if transaction.accountId == account_id else 0.0
    if transaction.type == "transfer":
        # Origem e DESTINO na MESMA conta (§47): vale a ponta de DESTINO — o valor entra na conta.
        # Mesma regra de `apply_effect`/`saldo_das_movimentacoes`.
        if transaction.accountId and transaction.accountId == transaction.toAccountId:
            return amount if transaction.toAccountId == account_id else 0.0
        efeito = 0.0
        if transaction.accountId == account_id:
            efeito -= amount
        if transaction.toAccountId == account_id:
            efeito += amount
        return efeito
    return 0.0
# ⚙️ [FIM: DOMÍNIO - DIVERGENCE - EFEITO NO SALDO]


# ⚙️ [INÍCIO: DOMÍNIO - DIVERGENCE - MOVIMENTOS APOS A ANCORA]
def movimentos_apos_a_ancora(db: Session, account: Account) -> float:
    """Efeito somado dos lancamentos pagos com data POSTERIOR a ancora.

    O dia da ancora fica de fora de proposito: o saldo que o banco mandou ja inclui o movimento
    daquele dia, entao incluir de novo contaria duas vezes.
    """
    statement = select(Transaction).where(
        Transaction.workspaceId == account.workspaceId,
        (Transaction.accountId == account.id) | (Transaction.toAccountId == account.id),
    )
    if account.balanceAnchorDate:
        statement = statement.where(Transaction.date > account.balanceAnchorDate)
    linhas = db.execute(statement).scalars().all()
    return round(sum(_efeito_no_saldo(row, account.id) for row in linhas), 2)
# ⚙️ [FIM: DOMÍNIO - DIVERGENCE - MOVIMENTOS APOS A ANCORA]


# ⚙️ [INÍCIO: DOMÍNIO - DIVERGENCE - SALDO ESPERADO]
def saldo_esperado(db: Session, account: Account) -> float | None:
    """O que o app espera encontrar. `None` quando nao ha ancora: nada a comparar ainda."""
    if account.balanceAnchor is None:
        return None
    return round(float(account.balanceAnchor) + movimentos_apos_a_ancora(db, account), 2)
# ⚙️ [FIM: DOMÍNIO - DIVERGENCE - SALDO ESPERADO]


# ⚙️ [INÍCIO: DOMÍNIO - DIVERGENCE - FECHA]
def fecha(valor: float | None) -> bool:
    """A conta fecha? `None` = ainda nao conferida (nao e o mesmo que 'esta certa')."""
    return valor is not None and abs(valor) <= TOLERANCIA
# ⚙️ [FIM: DOMÍNIO - DIVERGENCE - FECHA]


# ⚙️ [INÍCIO: DOMÍNIO - DIVERGENCE - CONCILIAR]
def conciliar(db: Session, account: Account, novo_saldo: float, data: str) -> float | None:
    """Confere a nova foto do banco ANTES de gravar e devolve a divergencia encontrada.

    A comparacao usa a ancora ANTERIOR (com os movimentos que o app registrou desde ela) contra
    o saldo que o banco acaba de informar. Depois a foto nova passa a ser a ancora.
    """
    esperado = saldo_esperado(db, account)
    encontrada = None if esperado is None else round(float(novo_saldo) - esperado, 2)

    account.balanceAnchor = float(novo_saldo)
    account.balanceAnchorDate = data
    account.balanceCheckedAt = data
    account.balanceDivergence = encontrada
    account.balance = float(novo_saldo)
    return encontrada
# ⚙️ [FIM: DOMÍNIO - DIVERGENCE - CONCILIAR]
# ⚙️ [FIM: DOMÍNIO - DIVERGENCE]

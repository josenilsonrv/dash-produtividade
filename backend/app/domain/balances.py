# ⚙️ [INÍCIO: DOMÍNIO - BALANCES]
"""Efeito dos lancamentos pagos nos saldos das contas — FONTE UNICA (§F1).

O frontend NAO calcula mais este efeito: ao escrever um lancamento ele recarrega as contas e
exibe o numero que o servidor devolveu (`docs/plano-backend-fonte-unica.md`). Por isso nao ha
mais espelho em `AppContext.applyEffect` — quem decidir mudar a regra, muda AQUI.

Regras:
- `income`  pago: soma o valor na conta.
- `expense` pago: subtrai o valor da conta.
- `transfer` pago: subtrai da origem e soma no destino. RESGATE/APLICAÇÃO com as duas pontas na
  MESMA conta é NEUTRO (nada muda: o dinheiro só mudou de pote dentro do mesmo lugar rastreado).
- Status diferente de `paid` nao altera saldo.
- Compra de CARTAO (`cardId`): NAO altera saldo — o dinheiro sai no pagamento da fatura (§D2).
- Conta cujo saldo vem da INSTITUICAO (`balanceSource == "institution"`): nao e ajustada (§48).
- PAGO so em CONTA CORRENTE (§59): DESPESA, RECEITA e TRANSFERENCIA fora das correntes sao
  RECUSADAS na escrita. E o que mantem a EQUIVALENCIA do produto (Saldo = receitas - despesas): as
  duas pontas do resultado passam por conta corrente, e o credito sem contrapartida (§47) conta como
  RECEITA — dinheiro nenhum entra ou sai do Saldo por fora do resultado.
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


# ⚙️ [INÍCIO: DOMÍNIO - BALANCES - TRANSFERENCIA NEUTRA]
def transferencia_neutra(transaction: Mapping[str, Any]) -> bool:
    """RESGATE/APLICAÇÃO com as DUAS PONTAS na MESMA conta: movimentação NEUTRA.

    O dinheiro mudou de "pote" dentro do MESMO lugar rastreado (o cofrinho do provedor que o app
    não tem como conta separada): ele NÃO entrou nem saiu da conta e NÃO é receita. É o oposto do
    §47 — lá, a transferência COMUM com origem = destino é um crédito sem contrapartida (conta
    como RECEITA); por isso a decisão é explícita e depende da SEMÂNTICA gravada em `tags`
    (`resgate`/`aplicacao`), ensinada pela Conciliação e pelas regras permanentes (§45).

    Sem a tag, a regra do §47 continua valendo (inclusive nas regras já ensinadas).
    """
    if str(transaction.get("type") or "") != "transfer":
        return False
    origem = str(transaction.get("accountId") or "")
    destino = str(transaction.get("toAccountId") or "")
    if not origem or origem != destino:
        return False
    tags = transaction.get("tags") or []
    return "resgate" in tags or "aplicacao" in tags
# ⚙️ [FIM: DOMÍNIO - BALANCES - TRANSFERENCIA NEUTRA]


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
        origem = transaction.get("accountId")
        destino = transaction.get("toAccountId")
        # RESGATE/APLICAÇÃO com as duas pontas na MESMA conta: NEUTRO (nada entra, nada sai).
        # Antes de o §47 valer, porque ali a mesma conta é crédito sem contrapartida (receita).
        if transferencia_neutra(transaction):
            return
        # Origem e DESTINO na MESMA conta (§47): vale a ponta de DESTINO — o valor ENTRA na conta e
        # nada e debitado dela (a outra ponta nao e uma conta do app). E o que faz a transferencia
        # "somar na conta corrente correspondente". `saldo_das_movimentacoes` segue a MESMA regra.
        if origem and origem == destino:
            adjust_account(db, destino, sign * amount)
            return
        adjust_account(db, origem, -sign * amount)
        adjust_account(db, destino, sign * amount)
# ⚙️ [FIM: DOMÍNIO - BALANCES - APPLY EFFECT]


# ⚙️ [INÍCIO: DOMÍNIO - BALANCES - CLEAR EFFECT]
def clear_effect(db: Session, transaction: Mapping[str, Any]) -> None:
    """Reverte o efeito de um lancamento (usado ao editar/excluir)."""
    apply_effect(db, transaction, -1)
# ⚙️ [FIM: DOMÍNIO - BALANCES - CLEAR EFFECT]


# ⚙️ [INÍCIO: DOMÍNIO - BALANCES - ACERTAR CONTAS DAS TRANSFERENCIAS]
def acertar_contas_das_transferencias(db: Session, transaction_ids: Iterable[str]) -> int:
    """Acerta as DUAS pontas dos lancamentos que a REGRA converteu em transferencia (§47).

    O valor SAI da ORIGEM e ENTRA no DESTINO — a MESMA regra de `apply_effect` (inclusive o caso
    origem = destino, que credita so a ponta de destino: credito sem contrapartida). As duas pontas
    podem ser contas do usuario (o cofrinho e a carteira, por exemplo).

    O provedor importa SEM aplicar saldo (`aplicar_saldo=False`), mas isso nao pode deixar a ORIGEM
    de fora: sem debita-la, uma conta `app` (o cofrinho) acumulava credito a cada sincronizacao e o
    extrato dela mentia. `adjust_account` ignora a conta cujo saldo vem da INSTITUICAO (§48) e a
    conta recalculada pelo provedor apenas recebe o efeito aqui e e' sobrescrita pelo recalculo
    logo depois (`saldo_das_movimentacoes`) — sem dupla contagem.

    Passam SO os lancamentos que a REGRA de transferencia criou (`categorySource == "rule"`, com
    `toAccountId` e sem `transferGroupId`): o par fundido pelo pareamento (§52) se acerta sozinho e
    nao e tocado aqui.
    """
    from ..models import Transaction

    acertados = 0
    for identificador in transaction_ids:
        linha = db.get(Transaction, identificador)
        if linha is None:
            continue
        if linha.type != "transfer" or not linha.toAccountId:
            continue
        if linha.categorySource != "rule" or linha.transferGroupId:
            continue
        if linha.status != "paid" or linha.cardId:
            continue
        apply_effect(db, linha.to_dict(), 1)
        acertados += 1
    return acertados
# ⚙️ [FIM: DOMÍNIO - BALANCES - ACERTAR CONTAS DAS TRANSFERENCIAS]


# ⚙️ [INÍCIO: DOMÍNIO - BALANCES - TEM SALDO INICIAL]
def tem_saldo_inicial(db: Session, account_id: str) -> bool:
    """A conta JA tem o PONTO DE PARTIDA registrado como LANCAMENTO?

    O "Saldo inicial" nao e' campo da conta: e' um LANCAMENTO de receita na categoria de sistema
    `saldo-inicial` (`src/lib/openingBalance.ts`, espelho em `domain/system_categories.py`).
    Enquanto ele nao existir, o saldo de uma conta cujo valor o app calcula (Mercado Pago) e' so' o
    resultado das movimentacoes que o app tem. Como o provedor busca apenas a JANELA pedida, o
    dinheiro que JA estava na conta antes dela nao aparece — e o numero pode ficar NEGATIVO sem
    nenhum lancamento que justifique.

    E' o gatilho da salvaguarda do sync: com o saldo negativo e SEM este lancamento, o resumo
    sinaliza (`saldoSemPontoDePartida`) para a tela orientar o usuario a registrar o ponto de
    partida — em vez de gravar o negativo calado.
    """
    from sqlalchemy import select

    from ..models import Category, Transaction
    from .system_categories import CHAVE_SALDO_INICIAL

    categoria_ids = (
        db.execute(select(Category.id).where(Category.categoryKey == CHAVE_SALDO_INICIAL))
        .scalars()
        .all()
    )
    if not categoria_ids:
        return False
    achou = db.execute(
        select(Transaction.id)
        .where(
            Transaction.accountId == account_id,
            Transaction.categoryId.in_(list(categoria_ids)),
        )
        .limit(1)
    ).first()
    return achou is not None
# ⚙️ [FIM: DOMÍNIO - BALANCES - TEM SALDO INICIAL]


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
            # §Resgate: par idêntico marcado como resgate/aplicação é NEUTRO (não soma nem subtrai).
            if transferencia_neutra(
                {
                    "type": linha.type,
                    "accountId": linha.accountId,
                    "toAccountId": linha.toAccountId,
                    "tags": linha.tags,
                }
            ):
                continue
            total += valor if linha.toAccountId == account_id else -valor
    return round(total, 2)
# ⚙️ [FIM: DOMÍNIO - BALANCES - SALDO DAS MOVIMENTACOES]


# ⚙️ [INÍCIO: DOMÍNIO - BALANCES - RECONCILIAR SALDOS]
def reconciliar_saldos(db: Session, workspace_ids: Iterable[str] | None = None) -> int:
    """RE-BASEIA o saldo das contas `app` pela SOMA dos lancamentos — cura o "drift".

    O saldo de uma conta `app` E' a soma dos lancamentos (`saldo_das_movimentacoes`) mantida por
    efeito. Quando um caminho mexe nas REFERENCIAS sem reajustar o saldo (ex.: EXCLUIR uma conta de
    destino, limpando o `toAccountId` das transferencias que apontavam para ela), o campo `balance`
    fica desalinhado dos lancamentos: nasce um RESIDUO ORFAO (uma conta negativa sem nenhum lancamento
    que a explique) e os numeros da tela mentem. Aqui o valor volta a ser o canonico.

    Contas cujo saldo vem da INSTITUICAO (Open Finance) NAO entram: quem manda no saldo delas e' o
    banco (§48). Sem `workspace_ids`, considera todas as contas. Devolve quantas foram ajustadas.
    """
    from sqlalchemy import select

    consulta = select(Account)
    if workspace_ids is not None:
        ids = [str(identificador) for identificador in workspace_ids if identificador]
        if not ids:
            return 0
        consulta = consulta.where(Account.workspaceId.in_(ids))

    ajustadas = 0
    for conta in db.execute(consulta).scalars().all():
        if getattr(conta, "balanceSource", "app") == "institution":
            continue
        novo = saldo_das_movimentacoes(db, conta.id)
        if round(float(conta.balance or 0), 2) != novo:
            conta.balance = novo
            ajustadas += 1
    return ajustadas
# ⚙️ [FIM: DOMÍNIO - BALANCES - RECONCILIAR SALDOS]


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


# ⚙️ [INÍCIO: DOMÍNIO - BALANCES - PAGO SO EM CONTA CORRENTE]
# §59 — PAGO/RECEBIDO so em CONTA CORRENTE. "Pago" e o que mexe no Saldo (§Saldo/§F1), e o Saldo e a
# soma das contas CORRENTES. Um lancamento pago numa conta que NAO entra no Saldo (poupanca, carteira
# digital, dinheiro, investimento) — ou sem conta nenhuma — movimenta dinheiro que o Saldo nunca ve:
# a despesa aparece no Resultado e o dinheiro parece ter saido do nada. Cobre:
# - DESPESA: a conta que pagou tem de ser corrente;
# - RECEITA: a conta que recebeu tem de ser corrente — MESMO criterio da despesa, e e o que faz o
#   Saldo (as correntes) fechar com receitas - despesas, independente das movimentacoes;
# - TRANSFERENCIA: pelo menos UMA das pontas (origem ou destino) — sem ponta corrente o dinheiro anda
#   sem o Saldo sentir (e o caso do pagamento da fatura, §D2).
# Fica DE FORA a COMPRA NO CARTAO (`cardId`), que e fato do extrato e nao sai de conta nenhuma (§D2).
#
# Conta DESCONHECIDA (id que nao existe no banco) nao bloqueia: nao ha tipo para conferir e, sozinha,
# a linha nao move saldo nenhum — a checagem de referencia e outra historia.
def eh_conta_corrente(conta: Mapping[str, Any] | Account | None) -> bool:
    """Esta conta e CONTA CORRENTE (a que entra no Saldo, §Saldo)?"""
    return conta is not None and _campo(conta, "type") == TIPO_CONTA_CORRENTE


def contas_do_lancamento(db: Session, transaction: Mapping[str, Any]) -> dict[str, Account]:
    """As contas CITADAS pelo lancamento (`accountId`/`toAccountId`), por id."""
    ids = [
        str(transaction.get(chave))
        for chave in ("accountId", "toAccountId")
        if transaction.get(chave)
    ]
    if not ids:
        return {}
    return {str(conta.id): conta for conta in db.query(Account).filter(Account.id.in_(ids)).all()}


def motivo_de_pagamento_invalido(
    transaction: Mapping[str, Any],
    contas: Mapping[str, Mapping[str, Any] | Account],
) -> str | None:
    """Por que este lancamento NAO pode estar PAGO — `None` quando esta tudo certo (§59)."""
    if str(transaction.get("status") or "") != "paid":
        return None
    # Compra de CARTAO (§D2): fato do extrato, nao sai de conta nenhuma — a unica excecao que sobra.
    # A RECEITA entrou na regra (rendimento/proventos PASSAM por conta corrente, do mesmo modo que a
    # despesa): sem isso o Saldo nao fecharia com receitas - despesas.
    if transaction.get("cardId"):
        return None
    rotulo = "RECEBIDO" if transaction.get("type") == "income" else "PAGO"

    origem = str(transaction.get("accountId") or "")
    if transaction.get("type") == "transfer":
        destino = str(transaction.get("toAccountId") or "")
        pontas = [
            conta for conta in (contas.get(origem), contas.get(destino)) if conta is not None
        ]
        if any(eh_conta_corrente(conta) for conta in pontas):
            return None
        if not pontas and (origem or destino):
            return None  # contas desconhecidas: nao ha tipo para conferir
        return (
            "Transferencia PAGA precisa de uma CONTA CORRENTE em uma das pontas (origem ou "
            "destino): sem ela o dinheiro anda sem o Saldo sentir (§59)."
        )

    if not origem:
        return (
            f"Lancamento {rotulo} precisa de uma CONTA CORRENTE (§59): escolha a conta de onde o "
            "dinheiro saiu/entrou ou marque o lancamento como Pendente."
        )
    conta = contas.get(origem)
    if conta is None or eh_conta_corrente(conta):
        return None
    nome = str(_campo(conta, "name") or origem)
    return (
        f'{rotulo} so em CONTA CORRENTE (§59): "{nome}" nao entra no Saldo — escolha a conta corrente '
        "ou marque o lancamento como Pendente."
    )


def assert_pagamento_em_conta_corrente(db: Session, transaction: Mapping[str, Any]) -> None:
    """Levanta `ValueError` quando um lancamento PAGO esta fora das contas correntes (§59).

    Chamado pelos caminhos de ESCRITA do HTTP, sempre ANTES de mexer no saldo (quem traduz o erro em
    **422** e a rota): `routers/transactions.py` (criar/editar/antecipar) e `routers/statements.py`
    (pagamento de fatura). O formulario espelha a regra (`src/lib/saldo.ts`) so para avisar antes de
    enviar — quem decide continua sendo o servidor.
    """
    motivo = motivo_de_pagamento_invalido(transaction, contas_do_lancamento(db, transaction))
    if motivo:
        raise ValueError(motivo)
# ⚙️ [FIM: DOMÍNIO - BALANCES - PAGO SO EM CONTA CORRENTE]
# ⚙️ [FIM: DOMÍNIO - BALANCES]

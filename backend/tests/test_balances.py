# 🧪 [INÍCIO: TESTE - BALANCES]
"""SALDO no servidor — paridade com `src/lib/saldo.ts` (§Saldo / §F1).

O Saldo (soma das contas `checking`, acumulado de todos os meses) passou a ser calculado e
gravado no BACKEND: o frontend nao soma mais por conta propria no caminho principal
(`docs/plano-backend-fonte-unica.md`). Os casos abaixo sao os MESMOS do `src/lib/saldo.test.ts`,
para as duas definicoes nao divergirem enquanto o `saldo.ts` existir como exibicao/fallback.
"""
from __future__ import annotations

from types import SimpleNamespace

from sqlalchemy.orm import Session

from backend.app.domain.balances import (
    TIPO_CONTA_CORRENTE,
    apply_effect,
    motivo_de_pagamento_invalido,
    saldo_das_contas_correntes,
    saldo_das_movimentacoes,
)
from backend.app.models import Account, Transaction


# 🧪 [INÍCIO: TESTE - CONTA DE TESTE]
def _conta(account_id: str, tipo: str, saldo: float) -> dict:
    return {"id": account_id, "type": tipo, "balance": saldo}
# 🧪 [FIM: TESTE - CONTA DE TESTE]


# 🧪 [INÍCIO: TESTE - SO CONTA CORRENTE]
def test_ignora_poupanca_carteira_dinheiro_e_investimento() -> None:
    contas = [
        _conta("a", "checking", 1000),
        _conta("b", "savings", 999999),
        _conta("c", "digital", 999999),
        _conta("d", "cash", 999999),
        _conta("e", "investment", 999999),
    ]
    assert saldo_das_contas_correntes(contas) == 1000


def test_soma_todas_as_contas_correntes() -> None:
    contas = [_conta("a", "checking", 1000), _conta("b", "checking", 250.5)]
    assert saldo_das_contas_correntes(contas) == 1250.5


def test_sem_conta_corrente_o_saldo_e_zero() -> None:
    assert saldo_das_contas_correntes([_conta("a", "savings", 500)]) == 0
    assert saldo_das_contas_correntes([]) == 0


def test_aceita_conta_corrente_negativa_cheque_especial() -> None:
    contas = [_conta("a", "checking", 100), _conta("b", "checking", -250)]
    assert saldo_das_contas_correntes(contas) == -150


def test_arredonda_a_duas_casas_ruido_de_ponto_flutuante() -> None:
    contas = [_conta("a", "checking", 0.1), _conta("b", "checking", 0.2)]
    assert saldo_das_contas_correntes(contas) == 0.3


def test_le_tanto_dict_quanto_linha_orm() -> None:
    """A funcao serve para a resposta (`to_dict`) e para a linha do banco."""
    linhas = [
        SimpleNamespace(id="a", type="checking", balance=300),
        SimpleNamespace(id="b", type="savings", balance=9999),
    ]
    assert saldo_das_contas_correntes(linhas) == 300


def test_saldo_nulo_conta_como_zero() -> None:
    assert saldo_das_contas_correntes([_conta("a", "checking", None)]) == 0
    assert saldo_das_contas_correntes([{"id": "a", "type": "checking"}]) == 0
# 🧪 [FIM: TESTE - SO CONTA CORRENTE]


# 🧪 [INÍCIO: TESTE - TIPO DA CONTA CORRENTE]
def test_tipo_da_conta_corrente_e_checking() -> None:
    """O tipo base do Saldo e `checking` — o mesmo do frontend (`TIPO_CONTA_CORRENTE`)."""
    assert TIPO_CONTA_CORRENTE == "checking"
# 🧪 [FIM: TESTE - TIPO DA CONTA CORRENTE]


# 🧪 [INÍCIO: TESTE - TRANSFERENCIA PARA A MESMA CONTA]
def test_transferencia_para_a_mesma_conta_entra_no_saldo(db_session: Session) -> None:
    """§47: origem = destino → vale a ponta de DESTINO (o valor ENTRA na conta; o inverso sai).

    A MESMA regra em `apply_effect` e em `saldo_das_movimentacoes` — era essa divergencia que
    deixava valor preso na conta depois do Desfazer.
    """
    db_session.add(
        Account(
            id="acc1", workspaceId="w1", name="Conta", type=TIPO_CONTA_CORRENTE,
            balance=0, currency="BRL",
        )
    )
    db_session.add(
        Transaction(
            id="t1", workspaceId="w1", type="transfer", description="Resgate", amount=200,
            date="2026-09-10", accountId="acc1", toAccountId="acc1", status="paid",
            tags=[], isFixed=False,
        )
    )
    db_session.commit()

    # A ponta de destino e' a propria conta: o valor entra no calculo do saldo dela.
    assert saldo_das_movimentacoes(db_session, "acc1") == 200.0

    linha = db_session.get(Transaction, "t1").to_dict()
    apply_effect(db_session, linha, 1)
    assert db_session.get(Account, "acc1").balance == 200.0
    apply_effect(db_session, linha, -1)
    assert db_session.get(Account, "acc1").balance == 0.0
# 🧪 [FIM: TESTE - TRANSFERENCIA PARA A MESMA CONTA]


# 🧪 [INÍCIO: TESTE - PAGO RECEBIDO SO EM CONTA CORRENTE]
def test_receita_paga_fora_da_conta_corrente_e_recusada() -> None:
    """§59 vale para os DOIS lados do resultado: a receita segue o criterio da despesa.

    Sem isso, uma receita numa conta que nao entra no Saldo (poupanca, investimento) ficaria no
    Resultado sem estar no Saldo — e a equivalencia (Saldo = receitas - despesas) nao fecharia.
    """
    contas = {
        "poup": {"id": "poup", "type": "savings", "name": "Poupanca"},
        "cc": {"id": "cc", "type": TIPO_CONTA_CORRENTE, "name": "Conta Corrente"},
    }
    motivo = motivo_de_pagamento_invalido(
        {"type": "income", "status": "paid", "accountId": "poup"}, contas
    )
    assert motivo is not None
    assert motivo.startswith("RECEBIDO")
    assert "CONTA CORRENTE" in motivo

    assert (
        motivo_de_pagamento_invalido(
            {"type": "income", "status": "paid", "accountId": "cc"}, contas
        )
        is None
    )
    # Sem conta nenhuma tambem recusa, e com o mesmo vocabulario do PAGO.
    sem_conta = motivo_de_pagamento_invalido(
        {"type": "income", "status": "paid", "accountId": ""}, contas
    )
    assert sem_conta is not None and sem_conta.startswith("Lancamento RECEBIDO")

    # Pendente nao mexe no Saldo: qualquer conta serve.
    assert (
        motivo_de_pagamento_invalido(
            {"type": "income", "status": "pending", "accountId": "poup"}, contas
        )
        is None
    )
    # Compra de cartao segue fora da regra (§D2).
    assert (
        motivo_de_pagamento_invalido(
            {"type": "expense", "status": "paid", "accountId": "poup", "cardId": "card1"}, contas
        )
        is None
    )
# 🧪 [FIM: TESTE - PAGO RECEBIDO SO EM CONTA CORRENTE]
# 🧪 [FIM: TESTE - BALANCES]

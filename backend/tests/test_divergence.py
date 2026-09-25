# 🧪 [INÍCIO: TESTE - DIVERGENCE]
"""§51: diagnostico de divergencia de saldo.

O saldo de uma conta sincronizada vem do banco. O app guarda a foto que o banco mandou (a
ancora) e, a cada foto nova, reconstroi o que esperava — a diferenca vira o diagnostico.
"""
from __future__ import annotations

import pytest
from sqlalchemy.orm import Session

from backend.app.domain.divergence import (
    conciliar,
    fecha,
    movimentos_apos_a_ancora,
    saldo_esperado,
)
from backend.app.models import Account, Transaction


# 🧪 [INÍCIO: TESTE - CONTA]
def _conta(db: Session, account_id: str = "acc1") -> Account:
    conta = Account(
        id=account_id,
        workspaceId="w1",
        name="Conta Corrente",
        institution="Nubank",
        type="checking",
        balance=0,
        color="#8b5cf6",
        icon="wallet",
        currency="BRL",
        balanceSource="institution",
    )
    db.add(conta)
    db.flush()
    return conta
# 🧪 [FIM: TESTE - CONTA]


# 🧪 [INÍCIO: TESTE - LANCAMENTO]
def _lancamento(db: Session, tx_id: str, **campos: object) -> Transaction:
    dados: dict[str, object] = {
        "workspaceId": "w1",
        "type": "expense",
        "description": "Movimento",
        "amount": 100,
        "date": "2026-09-02",
        "accountId": "acc1",
        "status": "paid",
    }
    dados.update(campos)
    row = Transaction(id=tx_id, **dados)  # type: ignore[arg-type]
    db.add(row)
    db.flush()
    return row
# 🧪 [FIM: TESTE - LANCAMENTO]


# 🧪 [INÍCIO: TESTE - TEST PRIMEIRA FOTO DO BANCO NAO ACUSA DIVERG]
def test_primeira_foto_do_banco_nao_acusa_divergencia(db_session: Session) -> None:
    """Na primeira sincronizacao nao ha ancora antiga: nada a comparar."""
    conta = _conta(db_session)

    assert conciliar(db_session, conta, 3400, "2026-09-01") is None
    assert conta.balance == 3400
    assert conta.balanceAnchor == 3400
    assert conta.balanceAnchorDate == "2026-09-01"
    # `None` = ainda nao conferido — diferente de "esta certo" (nao inventamos um zero).
    assert conta.balanceDivergence is None
# 🧪 [FIM: TESTE - TEST PRIMEIRA FOTO DO BANCO NAO ACUSA DIVERG]


# 🧪 [INÍCIO: TESTE - TEST DIVERGENCIA APARECE QUANDO O BANCO NAO ]
def test_divergencia_aparece_quando_o_banco_nao_bate(db_session: Session) -> None:
    """Ancora 3400 + saida de 250 = esperado 3150; o banco manda 3100 -> furo de -50."""
    conta = _conta(db_session)
    conciliar(db_session, conta, 3400, "2026-09-01")
    _lancamento(db_session, "tx1", amount=250, type="expense", date="2026-09-02")

    assert saldo_esperado(db_session, conta) == 3150.0
    assert movimentos_apos_a_ancora(db_session, conta) == -250.0

    divergencia = conciliar(db_session, conta, 3100, "2026-09-05")
    assert divergencia == -50.0
    assert conta.balanceDivergence == -50.0
    assert conta.balanceCheckedAt == "2026-09-05"
    assert fecha(conta.balanceDivergence) is False
# 🧪 [FIM: TESTE - TEST DIVERGENCIA APARECE QUANDO O BANCO NAO ]


# 🧪 [INÍCIO: TESTE - TEST CONTA QUE FECHA NAO ACUSA NADA]
def test_conta_que_fecha_nao_acusa_nada(db_session: Session) -> None:
    """Mesmo cenario, banco mandando o valor esperado: diagnostico limpo."""
    conta = _conta(db_session)
    conciliar(db_session, conta, 3400, "2026-09-01")
    _lancamento(db_session, "tx1", amount=250, type="expense", date="2026-09-02")

    assert conciliar(db_session, conta, 3150, "2026-09-05") == 0.0
    assert fecha(conta.balanceDivergence) is True
# 🧪 [FIM: TESTE - TEST CONTA QUE FECHA NAO ACUSA NADA]


# 🧪 [INÍCIO: TESTE - TEST MOVIMENTO NO DIA DA ANCORA NAO CONTA DU]
def test_movimento_no_dia_da_ancora_nao_conta_duas_vezes(db_session: Session) -> None:
    """O saldo que o banco mandou ja inclui o movimento do dia: a data da ancora fica fora."""
    conta = _conta(db_session)
    conciliar(db_session, conta, 3400, "2026-09-01")
    _lancamento(db_session, "txMesmoDia", amount=500, type="expense", date="2026-09-01")
    _lancamento(db_session, "txDepois", amount=100, type="expense", date="2026-09-02")

    assert movimentos_apos_a_ancora(db_session, conta) == -100.0
    assert saldo_esperado(db_session, conta) == 3300.0
# 🧪 [FIM: TESTE - TEST MOVIMENTO NO DIA DA ANCORA NAO CONTA DU]


# 🧪 [INÍCIO: TESTE - TEST TRANSFERENCIA MEXE AS DUAS PONTAS]
def test_transferencia_mexe_as_duas_pontas(db_session: Session) -> None:
    """Numa transferencia entre contas, cada ponta reconstroi o proprio efeito."""
    origem = _conta(db_session, "acc1")
    destino = _conta(db_session, "acc2")
    conciliar(db_session, origem, 1000, "2026-09-01")
    conciliar(db_session, destino, 500, "2026-09-01")
    _lancamento(
        db_session,
        "txTransf",
        type="transfer",
        amount=300,
        date="2026-09-02",
        accountId="acc1",
        toAccountId="acc2",
    )

    assert movimentos_apos_a_ancora(db_session, origem) == -300.0
    assert movimentos_apos_a_ancora(db_session, destino) == 300.0
# 🧪 [FIM: TESTE - TEST TRANSFERENCIA MEXE AS DUAS PONTAS]


# 🧪 [INÍCIO: TESTE - TEST LANCAMENTO NAO PAGO NAO ENTRA NA RECONS]
def test_lancamento_nao_pago_nao_entra_na_reconstrucao(db_session: Session) -> None:
    """Pendente nao move saldo, entao nao pode mover o esperado."""
    conta = _conta(db_session)
    conciliar(db_session, conta, 1000, "2026-09-01")
    _lancamento(db_session, "txPendente", amount=999, status="pending")

    assert movimentos_apos_a_ancora(db_session, conta) == 0.0
# 🧪 [FIM: TESTE - TEST LANCAMENTO NAO PAGO NAO ENTRA NA RECONS]


# 🧪 [INÍCIO: TESTE - TEST COMPRA NO CARTAO NAO MOVE A CONTA]
def test_compra_no_cartao_nao_move_a_conta(db_session: Session) -> None:
    """§D2 (C1): compra de CARTAO nao move a conta — mesmo 'paga' e com `accountId`.

    O formulario manual EXIGE `accountId` mesmo no cartao, entao o caso e alcancavel: sem a trava
    de `cardId` o diagnostico acusava divergencia FALSA (-100) numa conta que estava certa.
    """
    conta = _conta(db_session)
    conciliar(db_session, conta, 1000, "2026-09-01")
    _lancamento(db_session, "txCartao", amount=100, accountId="acc1", cardId="card1")

    assert movimentos_apos_a_ancora(db_session, conta) == 0.0
    assert saldo_esperado(db_session, conta) == 1000.0
    # O banco manda o MESMO saldo: nao ha divergencia a acusar.
    assert conciliar(db_session, conta, 1000, "2026-09-05") == 0.0
    assert fecha(conta.balanceDivergence) is True
# 🧪 [FIM: TESTE - TEST COMPRA NO CARTAO NAO MOVE A CONTA]


# 🧪 [INÍCIO: TESTE - TEST CENTAVO DE ARREDONDAMENTO NAO E DIVERGE]
def test_centavo_de_arredondamento_nao_e_divergencia() -> None:
    """Tolerancia de um centavo: float nao pode virar alarme falso."""
    assert fecha(0.0) is True
    assert fecha(0.01) is True
    assert fecha(-0.01) is True
    assert fecha(0.02) is False
    assert fecha(None) is False  # nao conferido nao e "esta certo"


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(pytest.main([__file__, "-q"]))
# 🧪 [FIM: TESTE - TEST CENTAVO DE ARREDONDAMENTO NAO E DIVERGE]
# 🧪 [FIM: TESTE - DIVERGENCE]

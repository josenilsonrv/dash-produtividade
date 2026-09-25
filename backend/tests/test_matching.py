# 🧪 [INÍCIO: TESTE - MATCHING]
"""§52: pareamento das duas pontas.

Duas pernas soltas (saida numa conta, entrada em outra) viram UMA transferencia — sem mexer no
saldo, sem reimportar a perna absorvida e sem decidir nos casos ambiguos.
"""
from __future__ import annotations

from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.domain.divergence import conciliar, movimentos_apos_a_ancora
from backend.app.domain.matching import candidatos_de_pareamento, parear, parear_workspace
from backend.app.models import Account, Transaction

DIA = "2026-09-10"
VESPERA = (date.fromisoformat(DIA) - timedelta(days=1)).isoformat()


# 🧪 [INÍCIO: TESTE - CONTA]
def _conta(db: Session, account_id: str) -> Account:
    conta = Account(
        id=account_id,
        workspaceId="w1",
        name=f"Conta {account_id}",
        institution="Banco",
        type="checking",
        balance=1000,
        color="#8b5cf6",
        icon="wallet",
        currency="BRL",
        balanceSource="institution",
    )
    db.add(conta)
    db.flush()
    conciliar(db, conta, 1000, VESPERA)  # ancora: e dela que a reconstrucao parte
    return conta
# 🧪 [FIM: TESTE - CONTA]


# 🧪 [INÍCIO: TESTE - PERNA]
def _perna(
    db: Session,
    tx_id: str,
    *,
    kind: str,
    account: str,
    amount: float = 100,
    dia: str = DIA,
    source: str = "openfinance",
    external_id: str | None = None,
    user_edited: bool = False,
) -> Transaction:
    row = Transaction(
        id=tx_id,
        workspaceId="w1",
        type=kind,
        description="Pix",
        amount=amount,
        date=dia,
        accountId=account,
        status="paid",
        source=source,
        externalId=external_id or f"ext-{tx_id}",
        userEdited=user_edited,
    )
    db.add(row)
    db.flush()
    return row
# 🧪 [FIM: TESTE - PERNA]


# 🧪 [INÍCIO: TESTE - TIPOS]
def _tipos(db: Session) -> list[str]:
    return [row.type for row in db.execute(select(Transaction)).scalars().all()]
# 🧪 [FIM: TESTE - TIPOS]


# 🧪 [INÍCIO: TESTE - TEST PAR VIRA UMA TRANSFERENCIA]
def test_par_vira_uma_transferencia(db_session: Session) -> None:
    """Saida e entrada do mesmo valor viram UMA transferencia, com origem e destino."""
    _conta(db_session, "acc1")
    _conta(db_session, "acc2")
    saida = _perna(db_session, "txSai", kind="expense", account="acc1")
    _perna(db_session, "txEntra", kind="income", account="acc2")

    canonica = parear(db_session, saida)

    assert canonica is not None
    assert canonica.type == "transfer"
    assert canonica.accountId == "acc1"
    assert canonica.toAccountId == "acc2"
    assert canonica.transferGroupId
    # O id da perna absorvida fica registrado: sem isso a sincronizacao a reimportaria.
    assert canonica.absorbedExternalIds == ["ext-txEntra"]
    assert db_session.get(Transaction, "txEntra") is None
# 🧪 [FIM: TESTE - TEST PAR VIRA UMA TRANSFERENCIA]


# 🧪 [INÍCIO: TESTE - TEST SALDO NAO MUDA COM O PAREAMENTO]
def test_saldo_nao_muda_com_o_pareamento(db_session: Session) -> None:
    """O ponto do pareamento e o TOTAL, nao o saldo: os efeitos continuam os mesmos."""
    acc1 = _conta(db_session, "acc1")
    acc2 = _conta(db_session, "acc2")
    saida = _perna(db_session, "txSai", kind="expense", account="acc1")
    _perna(db_session, "txEntra", kind="income", account="acc2")

    antes = (movimentos_apos_a_ancora(db_session, acc1), movimentos_apos_a_ancora(db_session, acc2))
    assert antes == (-100.0, 100.0)

    parear(db_session, saida)

    depois = (movimentos_apos_a_ancora(db_session, acc1), movimentos_apos_a_ancora(db_session, acc2))
    assert depois == antes  # continua saindo 100 de uma e entrando 100 na outra
    # E nao sobrou receita/despesa inflando os totais: so a transferencia.
    assert _tipos(db_session) == ["transfer"]
# 🧪 [FIM: TESTE - TEST SALDO NAO MUDA COM O PAREAMENTO]


# 🧪 [INÍCIO: TESTE - TEST NAO PAREIA QUANDO HA EMPATE]
def test_nao_pareia_quando_ha_empate(db_session: Session) -> None:
    """Dois candidatos igualmente bons: o app nao escolhe — quem decide e o usuario."""
    _conta(db_session, "acc1")
    _conta(db_session, "acc2")
    _conta(db_session, "acc3")
    saida = _perna(db_session, "txSai", kind="expense", account="acc1")
    _perna(db_session, "txA", kind="income", account="acc2")
    _perna(db_session, "txB", kind="income", account="acc3")

    assert len(candidatos_de_pareamento(db_session, saida)) == 2
    assert parear(db_session, saida) is None
    assert db_session.get(Transaction, "txSai").type == "expense"
# 🧪 [FIM: TESTE - TEST NAO PAREIA QUANDO HA EMPATE]


# 🧪 [INÍCIO: TESTE - TEST NAO PAREIA LANCAMENTO ASSUMIDO PELO USU]
def test_nao_pareia_lancamento_assumido_pelo_usuario(db_session: Session) -> None:
    """§50: se o usuario assumiu a perna, o reprocesso nao mexe nela."""
    _conta(db_session, "acc1")
    _conta(db_session, "acc2")
    saida = _perna(db_session, "txSai", kind="expense", account="acc1")
    _perna(db_session, "txEntra", kind="income", account="acc2", user_edited=True)

    assert parear(db_session, saida) is None
    assert db_session.get(Transaction, "txEntra") is not None
# 🧪 [FIM: TESTE - TEST NAO PAREIA LANCAMENTO ASSUMIDO PELO USU]


# 🧪 [INÍCIO: TESTE - TEST NAO PAREIA LANCAMENTO DIGITADO A MAO]
def test_nao_pareia_lancamento_digitado_a_mao(db_session: Session) -> None:
    """Mesmo valor, mas um lado foi digitado: nao ha relacao comprovada."""
    _conta(db_session, "acc1")
    _conta(db_session, "acc2")
    saida = _perna(db_session, "txSai", kind="expense", account="acc1")
    _perna(db_session, "txEntra", kind="income", account="acc2", source="manual")

    assert parear(db_session, saida) is None
# 🧪 [FIM: TESTE - TEST NAO PAREIA LANCAMENTO DIGITADO A MAO]


# 🧪 [INÍCIO: TESTE - TEST VALOR OU DATA FORA DA JANELA NAO PAREIA]
def test_valor_ou_data_fora_da_janela_nao_pareia(db_session: Session) -> None:
    """Valor diferente ou dias demais entre as pernas nao e a mesma transferencia."""
    _conta(db_session, "acc1")
    _conta(db_session, "acc2")
    _conta(db_session, "acc3")
    saida = _perna(db_session, "txSai", kind="expense", account="acc1")
    _perna(db_session, "txValor", kind="income", account="acc2", amount=250)
    _perna(
        db_session,
        "txLonge",
        kind="income",
        account="acc3",
        dia=(date.fromisoformat(DIA) + timedelta(days=10)).isoformat(),
    )

    assert candidatos_de_pareamento(db_session, saida) == []
    assert parear(db_session, saida) is None
# 🧪 [FIM: TESTE - TEST VALOR OU DATA FORA DA JANELA NAO PAREIA]


# 🧪 [INÍCIO: TESTE - TEST PAREAR WORKSPACE CONTA OS PARES]
def test_parear_workspace_conta_os_pares(db_session: Session) -> None:
    """Roda no workspace inteiro (lancamentos antigos inclusive) e devolve quantos fundiu."""
    _conta(db_session, "acc1")
    _conta(db_session, "acc2")
    _perna(db_session, "txSai", kind="expense", account="acc1")
    _perna(db_session, "txEntra", kind="income", account="acc2")

    assert parear_workspace(db_session, "w1") == 1
    # Rodar de novo nao faz nada: o par ja virou transferencia.
    assert parear_workspace(db_session, "w1") == 0
# 🧪 [FIM: TESTE - TEST PAREAR WORKSPACE CONTA OS PARES]
# 🧪 [FIM: TESTE - MATCHING]

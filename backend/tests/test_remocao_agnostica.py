# 🧪 [INÍCIO: TESTE - REMOCAO_AGNOSTICA]
"""Fase 1 — remocao de lote AGNOSTICA a fonte (§11) e o `saldo_das_movimentacoes` extraido.

O desfazer decide o saldo pelo `balanceSource` da conta — nunca pelo formato do lote — e remove
APENAS os lancamentos que pertencem ao lote. O MESMO teste roda por origem (arquivo, Mercado
Pago, Open Finance) para provar que existe um caminho unico de remocao.
"""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from backend.app.domain.balances import saldo_das_movimentacoes
from backend.app.domain.matching import parear
from backend.app.models import Account, ImportJob, Transaction
from backend.tests.conftest import semear_ponto_de_partida


# 🧪 [INÍCIO: TESTE - CONTA]
def _conta(
    db: Session,
    account_id: str,
    *,
    balance: float = 1000.0,
    balance_source: str = "app",
) -> Account:
    conta = Account(
        id=account_id,
        workspaceId="w1",
        name=account_id,
        type="checking",
        balance=balance,
        balanceSource=balance_source,
        currency="BRL",
    )
    db.add(conta)
    db.flush()
    return conta
# 🧪 [FIM: TESTE - CONTA]


# 🧪 [INÍCIO: TESTE - LANCAMENTO]
def _lancamento(
    db: Session,
    tx_id: str,
    *,
    job_id: str,
    account: str,
    kind: str = "expense",
    amount: float = 200.0,
    external_id: str | None = None,
    to_account: str | None = None,
) -> Transaction:
    row = Transaction(
        id=tx_id,
        workspaceId="w1",
        importJobId=job_id,
        type=kind,
        description=tx_id,
        amount=amount,
        date="2026-09-10",
        accountId=account,
        toAccountId=to_account,
        status="paid",
        source="ofx",
        externalId=external_id or f"ext-{tx_id}",
    )
    db.add(row)
    db.flush()
    return row
# 🧪 [FIM: TESTE - LANCAMENTO]


# 🧪 [INÍCIO: TESTE - LOTE]
def _lote(db: Session, job_id: str, formato: str, tx_ids: list[str]) -> ImportJob:
    job = ImportJob(
        id=job_id,
        workspaceId="w1",
        file="extrato",
        format=formato,
        date="2026-09-10",
        found=len(tx_ids),
        imported=len(tx_ids),
        transactionIds=tx_ids,
    )
    db.add(job)
    db.flush()
    return job



@pytest.mark.parametrize(
    ("formato", "balance_source", "saldo_apos"),
    [
        # Conta `app`: o valor entra/sai pelo app — desfazer REVERTE o efeito.
        ("OFX", "app", 1000.0),
        ("CSV", "app", 1000.0),
        ("Excel", "app", 1000.0),
        ("PDF", "app", 1000.0),
        # Mercado Pago: conta `app` — era o bug P1 (o `if` por formato impedia a reversao).
        ("Mercado Pago", "app", 1000.0),
        # Open Finance: conta `institution` — o banco manda; desfazer NAO mexe no saldo.
        ("Open Finance", "institution", 800.0),
    ],
)
# 🧪 [FIM: TESTE - LOTE]
# 🧪 [INÍCIO: TESTE - REMOCAO DECIDE O SALDO PELO BALANCE SOU]
def test_remocao_decide_o_saldo_pelo_balance_source(
    client: TestClient,
    db_session: Session,
    formato: str,
    balance_source: str,
    saldo_apos: float,
) -> None:
    """O saldo segue o `balanceSource`, nao o formato: o mesmo caminho para as tres origens."""
    _conta(db_session, "acc-x", balance=800.0, balance_source=balance_source)
    _lancamento(db_session, "tx1", job_id="job1", account="acc-x", external_id="ext-1")
    _lote(db_session, "job1", formato, ["tx1"])
    db_session.commit()
    if balance_source == "app":
        # O dinheiro que JA existia na conta entra como LANCAMENTO de "Saldo inicial" (§F1): o
        # Desfazer RE-BASEIA a conta `app` pela SOMA dos lancamentos, entao o ponto de partida tem
        # de ser um lancamento — o saldo da conta `institution` continua sendo a foto do banco.
        semear_ponto_de_partida("acc-x", 1000.0)
        db_session.expire_all()

    desfeito = client.post("/api/imports/job1/undo")

    assert desfeito.status_code == 200, desfeito.text
    assert desfeito.json()["removed"] == 1
    assert client.get("/api/accounts/acc-x").json()["balance"] == saldo_apos
    # Nenhum lancamento do LOTE continua na lista. O ponto de partida (§F1) e outro lancamento: ele
    # e a receita que explica o dinheiro que JA existia na conta `app` — e o que o saldo preserva.
    restantes = {item["id"] for item in client.get("/api/transactions?workspaceId=w1").json()}
    assert "tx1" not in restantes

    # O `externalId` vai para `ignoredMovements` (o provedor nao recria o que foi desfeito).
    ignorados = {i["externalId"] for i in client.get("/api/ignoredMovements").json()}
    assert "ext-1" in ignorados
# 🧪 [FIM: TESTE - REMOCAO DECIDE O SALDO PELO BALANCE SOU]


# 🧪 [INÍCIO: TESTE - UNDO REMOVE APENAS LANCAMENTOS DO LOTE]
def test_undo_remove_apenas_lancamentos_do_lote(client: TestClient, db_session: Session) -> None:
    """P2: um lote que aponta para lancamento de OUTRO lote nao pode apaga-lo."""
    _conta(db_session, "acc-x", balance=600.0)
    _lancamento(db_session, "txLote", job_id="job1", account="acc-x", external_id="ext-lote")
    _lancamento(db_session, "txAlheio", job_id="job2", account="acc-x", external_id="ext-alheio")
    # O lote foi manipulado para incluir um lancamento que NAO e dele.
    _lote(db_session, "job1", "OFX", ["txLote", "txAlheio"])
    db_session.commit()
    semear_ponto_de_partida("acc-x", 1000.0)
    db_session.expire_all()

    desfeito = client.post("/api/imports/job1/undo")

    assert desfeito.json()["removed"] == 1  # so o que era do lote
    assert db_session.get(Transaction, "txAlheio") is not None
    assert db_session.get(Transaction, "txLote") is None
    # O efeito revertido e SO o do lancamento do lote (o alheio continua no saldo).
    assert client.get("/api/accounts/acc-x").json()["balance"] == 800.0
# 🧪 [FIM: TESTE - UNDO REMOVE APENAS LANCAMENTOS DO LOTE]


# 🧪 [INÍCIO: TESTE - UNDO REGISTRA O EXTERNAL ID ABSORVIDO]
def test_undo_registra_o_external_id_absorvido(client: TestClient, db_session: Session) -> None:
    """P4: a perna absorvida pelo pareamento tambem entra em `ignoredMovements`."""
    _conta(db_session, "accA", balance=1000.0)
    _conta(db_session, "accB", balance=1000.0)
    saida = _lancamento(
        db_session,
        "txSai",
        job_id="job1",
        account="accA",
        kind="expense",
        amount=100.0,
        external_id="ext-sai",
    )
    _lancamento(
        db_session,
        "txEntra",
        job_id="job1",
        account="accB",
        kind="income",
        amount=100.0,
        external_id="ext-entra",
    )
    # O par vira uma transferencia: a perna de entrada e absorvida (e seu id fica registrado).
    canonica = parear(db_session, saida)
    assert canonica is not None
    assert canonica.absorbedExternalIds == ["ext-entra"]
    _lote(db_session, "job1", "Open Finance", [canonica.id])
    db_session.commit()

    client.post("/api/imports/job1/undo")

    ignorados = {i["externalId"] for i in client.get("/api/ignoredMovements").json()}
    assert {"ext-sai", "ext-entra"} <= ignorados
# 🧪 [FIM: TESTE - UNDO REGISTRA O EXTERNAL ID ABSORVIDO]


# 🧪 [INÍCIO: TESTE - UNDO DUAS VEZES NAO MUDA NADA NA SEGUND]
def test_undo_duas_vezes_nao_muda_nada_na_segunda(
    client: TestClient, db_session: Session
) -> None:
    """Idempotencia: desfazer de novo nao encontra mais o lote (404), sem efeito colateral."""
    _conta(db_session, "acc-x", balance=800.0)
    _lancamento(db_session, "tx1", job_id="job1", account="acc-x")
    _lote(db_session, "job1", "OFX", ["tx1"])
    db_session.commit()
    semear_ponto_de_partida("acc-x", 1000.0)
    db_session.expire_all()

    assert client.post("/api/imports/job1/undo").json()["removed"] == 1
    assert client.post("/api/imports/job1/undo").status_code == 404
    assert client.get("/api/accounts/acc-x").json()["balance"] == 1000.0
# 🧪 [FIM: TESTE - UNDO DUAS VEZES NAO MUDA NADA NA SEGUND]


# 🧪 [INÍCIO: TESTE - UNDO RE-BASEIA O RESIDUO DA CONTA MANUAL]
def test_undo_re_baseia_o_residuo_da_conta_manual(client: TestClient, db_session: Session) -> None:
    """Regressao do relato: sobrava valor numa conta `app` com ZERO transacoes depois do Desfazer.

    O caso real: a conta "Economias" (cofrinho) ficou com R$ 3.593,76 e nenhum lancamento. Ela e
    `app` e NAO tem `externalId` (foi criada a mao), entao ficava de FORA do recalculo do Desfazer
    — que so re-baseava conta vinda de PROVEDOR. Reverter linha a linha devolve so o efeito do
    lote: um residuo anterior (reparo de historico, conversao de regra) sobrevivia e a conta
    aparecia com valor e ZERO transacoes. Como o saldo de uma conta `app` E a soma dos lancamentos
    (§F1), o Desfazer re-baseia — sem lancamento, nao ha de onde tirar valor.
    """
    _conta(db_session, "accEco", balance=3593.76)  # residuo SEM lancamento que o explique
    _lancamento(db_session, "tx1", job_id="job1", account="accEco", amount=200.0)
    _lote(db_session, "job1", "Mercado Pago", ["tx1"])
    db_session.commit()

    desfeito = client.post("/api/imports/job1/undo")

    assert desfeito.status_code == 200, desfeito.text
    assert desfeito.json()["removed"] == 1
    assert desfeito.json()["saldosReconciliados"] == 1
    assert client.get("/api/transactions?workspaceId=w1").json() == []
    # ZERO transacoes: a conta nao pode continuar mostrando valor nenhum.
    assert client.get("/api/accounts/accEco").json()["balance"] == 0.0
# 🧪 [FIM: TESTE - UNDO RE-BASEIA O RESIDUO DA CONTA MANUAL]


# 🧪 [INÍCIO: TESTE - IMPORTJOBS E SOMENTE LEITURA NO CRUD GE]
def test_importjobs_e_somente_leitura_no_crud_generico(client: TestClient) -> None:
    """P3: o recibo nao pode ser forjado/apagado pelo CRUD generico (so a leitura fica)."""
    criado = client.post(
        "/api/importJobs",
        json={"id": "jobX", "workspaceId": "w1", "file": "x", "format": "OFX", "date": "2026-09-10"},
    )
    assert criado.status_code == 405
    assert client.get("/api/importJobs").status_code == 200
# 🧪 [FIM: TESTE - IMPORTJOBS E SOMENTE LEITURA NO CRUD GE]


# 🧪 [INÍCIO: TESTE - SALDO DAS MOVIMENTACOES EXTRAIDO]
def test_saldo_das_movimentacoes_extraido(db_session: Session) -> None:
    """P9: o calculo saiu do router e continua valendo (pago, transferencia pelos dois lados)."""
    _conta(db_session, "accA")
    _conta(db_session, "accB")
    _lancamento(db_session, "inc", job_id="j", account="accA", kind="income", amount=100.0)
    _lancamento(db_session, "exp", job_id="j", account="accA", kind="expense", amount=30.0)
    # Pendente NAO entra no saldo.
    pendente = _lancamento(db_session, "pend", job_id="j", account="accA", kind="expense", amount=99.0)
    pendente.status = "pending"
    # Transferencia conta pelos DOIS lados: sai de A, entra em B.
    _lancamento(
        db_session,
        "trf",
        job_id="j",
        account="accA",
        kind="transfer",
        amount=50.0,
        to_account="accB",
    )
    db_session.commit()

    assert saldo_das_movimentacoes(db_session, "accA") == 20.0
    assert saldo_das_movimentacoes(db_session, "accB") == 50.0
    assert saldo_das_movimentacoes(db_session, "inexistente") == 0.0
# 🧪 [FIM: TESTE - SALDO DAS MOVIMENTACOES EXTRAIDO]

# 🧪 [FIM: TESTE - REMOCAO_AGNOSTICA]

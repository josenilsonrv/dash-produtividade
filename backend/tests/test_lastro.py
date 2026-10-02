# 🧪 [INÍCIO: TESTE - LASTRO]
"""AJUSTE DE LASTRO (§61): o lancamento que explica o dinheiro que JA existia na conta.

O saldo de uma conta `app` e' a soma dos lancamentos. Quando uma movimentacao REAL saiu dela sem o
app ter visto o dinheiro entrar (a janela importada comeca depois), o saldo fica NEGATIVO sem nada
que o explique — foi o caso dos Potes do Mercado Pago (§60). O app cria o ajuste com a categoria de
sistema "Ajuste" e, numa conta que NAO entra no Saldo (o Pote/investimento), cria o PAR (receita na
conta corrente + transferencia), que e' o que o §59 exige.
"""
from __future__ import annotations

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from backend.app.domain.balances import apply_effect
from backend.app.domain.lancamentos import remover
from backend.app.domain.lastro import (
    DESCRICAO_AJUSTE,
    ajustar_contas_sem_lastro,
    ajustar_lastro_da_conta,
    conta_ja_tem_lastro,
    remover_lastro_orfaos,
)
from backend.app.domain.system_categories import CHAVE_AJUSTE
from backend.app.models import Account, Category, ImportJob, Transaction


# 🧪 [INÍCIO: TESTE - LASTRO - CONTA]
def _conta(db: Session, account_id: str, tipo: str, balance: float) -> Account:
    conta = Account(
        id=account_id,
        workspaceId="w1",
        name=account_id,
        type=tipo,
        balance=balance,
        balanceSource="app",
        currency="BRL",
    )
    db.add(conta)
    db.flush()
    return conta
# 🧪 [FIM: TESTE - LASTRO - CONTA]


# 🧪 [INÍCIO: TESTE - LASTRO - LANCAMENTOS DA CONTA]
def _lancamentos(db: Session, account_id: str) -> list[Transaction]:
    """Os lancamentos que TOCAM a conta (origem OU destino — o par do §59 entra em ambos)."""
    return [
        linha
        for linha in db.query(Transaction).all()
        if linha.accountId == account_id or linha.toAccountId == account_id
    ]
# 🧪 [FIM: TESTE - LASTRO - LANCAMENTOS DA CONTA]


# 🧪 [INÍCIO: TESTE - CONTA CORRENTE NEGATIVA RECEBE O AJUSTE]
def test_conta_corrente_negativa_recebe_o_ajuste(db_session: Session) -> None:
    """Conta corrente e' o caso simples: UMA receita de ajuste, na propria conta."""
    conta = _conta(db_session, "accCC", "checking", -300.0)

    resultado = ajustar_lastro_da_conta(db_session, conta)

    assert resultado is not None
    assert resultado["valor"] == 300.0
    assert resultado["par"] is False
    linhas = _lancamentos(db_session, "accCC")
    assert len(linhas) == 1
    assert (linhas[0].type, linhas[0].status) == ("income", "paid")
    assert linhas[0].description == DESCRICAO_AJUSTE
    assert linhas[0].categorySource == "system"
    assert conta.balance == 0.0
# 🧪 [FIM: TESTE - CONTA CORRENTE NEGATIVA RECEBE O AJUSTE]


# 🧪 [INÍCIO: TESTE - POTE NEGATIVO RECEBE O PAR]
def test_conta_de_investimento_negativa_recebe_o_par(db_session: Session) -> None:
    """O Pote nao entra no Saldo: a receita passa pela CONTA CORRENTE e a transferencia leva ao Pote."""
    corrente = _conta(db_session, "accCC", "checking", 0.0)
    pote = _conta(db_session, "accEco", "investment", -339.96)

    resultado = ajustar_lastro_da_conta(db_session, pote)

    assert resultado is not None
    assert resultado["par"] is True
    receitas = [linha for linha in _lancamentos(db_session, "accCC") if linha.type == "income"]
    assert len(receitas) == 1
    assert receitas[0].amount == 339.96
    assert receitas[0].accountId == "accCC"
    transferencias = [linha for linha in _lancamentos(db_session, "accEco") if linha.type == "transfer"]
    assert len(transferencias) == 1
    assert (transferencias[0].accountId, transferencias[0].toAccountId) == ("accCC", "accEco")

    # O Pote zera e a corrente de PASSAGEM volta a zero (a receita sai dela na transferencia).
    assert pote.balance == 0.0
    assert corrente.balance == 0.0
# 🧪 [FIM: TESTE - POTE NEGATIVO RECEBE O PAR]


# 🧪 [INÍCIO: TESTE - O AJUSTE E UNICO POR CONTA]
def test_nao_cria_ajuste_duas_vezes(db_session: Session) -> None:
    """Idempotencia: com o lastro ja' dado, o app NAO mexe — a decisao passa a ser do usuario."""
    conta = _conta(db_session, "accCC", "checking", -100.0)

    assert ajustar_lastro_da_conta(db_session, conta) is not None
    assert conta_ja_tem_lastro(db_session, "accCC") is True

    assert ajustar_lastro_da_conta(db_session, conta) is None
    assert len(_lancamentos(db_session, "accCC")) == 1
# 🧪 [FIM: TESTE - O AJUSTE E UNICO POR CONTA]


# 🧪 [INÍCIO: TESTE - CONTA POSITIVA NAO RECEBE AJUSTE]
def test_conta_positiva_nao_recebe_ajuste(db_session: Session) -> None:
    conta = _conta(db_session, "accCC", "checking", 250.0)

    assert ajustar_lastro_da_conta(db_session, conta) is None
    assert _lancamentos(db_session, "accCC") == []
# 🧪 [FIM: TESTE - CONTA POSITIVA NAO RECEBE AJUSTE]


# 🧪 [INÍCIO: TESTE - SO AS CONTAS NEGATIVAS RECEBEM AJUSTE]
def test_ajustar_contas_sem_lastro_pega_so_as_negativas(db_session: Session) -> None:
    _conta(db_session, "accOk", "checking", 10.0)
    _conta(db_session, "accCC", "checking", 0.0)
    _conta(db_session, "accPote", "investment", -50.0)

    resultados = ajustar_contas_sem_lastro(db_session, workspace_ids=["w1"])

    assert [item["accountId"] for item in resultados] == ["accPote"]
    assert db_session.get(Account, "accPote").balance == 0.0
    assert db_session.get(Account, "accOk").balance == 10.0
# 🧪 [FIM: TESTE - SO AS CONTAS NEGATIVAS RECEBEM AJUSTE]


# 🧪 [INÍCIO: TESTE - CATEGORIA DO AJUSTE E DE SISTEMA]
def test_categoria_do_ajuste_e_de_sistema(db_session: Session) -> None:
    """A categoria e' a de SISTEMA "Ajuste" (§R1) — nome igual de usuario nunca e' a mesma."""
    conta = _conta(db_session, "accCC", "checking", -10.0)

    ajustar_lastro_da_conta(db_session, conta)

    linha = _lancamentos(db_session, "accCC")[0]
    categoria = db_session.get(Category, linha.categoryId)
    assert categoria is not None
    assert categoria.categoryKey == CHAVE_AJUSTE
    assert categoria.type == "income"
# 🧪 [FIM: TESTE - CATEGORIA DO AJUSTE E DE SISTEMA]
# 🧪 [INÍCIO: TESTE - ROTA DE AJUSTE DE LASTRO]
def test_rota_ajusta_a_conta_negativa_do_workspace(
    client: TestClient, db_session: Session
) -> None:
    """`POST /api/lastro/ajustar`: cria o ajuste do workspace e nao repete na segunda chamada.

    E' a rota que o app chama DEPOIS do sync (o sync so' SINALIZA) — o ajuste entra como
    LANCAMENTO, que e' o que aparece na tela de Transacoes.
    """
    client.post("/api/workspaces", json={"id": "wL", "name": "Lastro", "type": "personal"})
    client.post(
        "/api/accounts",
        json={"id": "accCC", "workspaceId": "wL", "name": "Corrente", "type": "checking"},
    )
    client.post(
        "/api/accounts",
        json={"id": "accPote", "workspaceId": "wL", "name": "Pote", "type": "investment"},
    )
    # O CRUD de contas DESCARTA `balance` (§F1): o saldo negativo e' posto pela sessao, como o
    # recalculo do provedor faz.
    pote = db_session.get(Account, "accPote")
    assert pote is not None
    pote.balance = -250.0
    db_session.commit()

    resposta = client.post("/api/lastro/ajustar", json={"workspaceId": "wL"})

    assert resposta.status_code == 200, resposta.text
    corpo = resposta.json()
    assert corpo["ajustados"] == 1
    assert corpo["detalhes"][0]["accountId"] == "accPote"
    assert corpo["detalhes"][0]["par"] is True

    # O Pote zera e o ajuste entra como LANCAMENTO (a receita na corrente + a transferencia).
    assert client.get("/api/accounts/accPote").json()["balance"] == 0.0
    ajustes = [
        item
        for item in client.get("/api/transactions").json()
        if item["description"] == DESCRICAO_AJUSTE
    ]
    assert len(ajustes) == 2

    # Idempotente: com o lastro dado, a segunda chamada nao cria nada.
    segunda = client.post("/api/lastro/ajustar", json={"workspaceId": "wL"})
    assert segunda.json()["ajustados"] == 0
# 🧪 [FIM: TESTE - ROTA DE AJUSTE DE LASTRO]
# 🧪 [INÍCIO: TESTE - LOTE E LANCAMENTO IMPORTADO]
def _lote(db: Session, job_id: str, formato: str, tx_ids: list[str]) -> ImportJob:
    job = ImportJob(
        id=job_id,
        workspaceId="w1",
        file="extrato",
        format=formato,
        date="2026-10-01",
        found=len(tx_ids),
        imported=len(tx_ids),
        transactionIds=tx_ids,
    )
    db.add(job)
    db.flush()
    return job


def _lancamento(
    db: Session,
    tx_id: str,
    *,
    account: str,
    to_account: str | None = None,
    job_id: str | None = None,
    kind: str = "transfer",
    amount: float = 339.96,
    com_efeito: bool = True,
) -> Transaction:
    """Lancamento IMPORTADO (o resgate do Pote, no caso real) — com o efeito no saldo."""
    row = Transaction(
        id=tx_id,
        workspaceId="w1",
        importJobId=job_id,
        type=kind,
        description=tx_id,
        amount=amount,
        date="2026-10-01",
        accountId=account,
        toAccountId=to_account,
        status="paid",
        source="mercadopago",
    )
    db.add(row)
    db.flush()
    if com_efeito:
        apply_effect(db, row.to_dict(), 1)
    return row
# 🧪 [FIM: TESTE - LOTE E LANCAMENTO IMPORTADO]


# 🧪 [INÍCIO: TESTE - SEM A CAUSA O AJUSTE SOME]
def test_sem_a_causa_do_negativo_o_ajuste_some(db_session: Session) -> None:
    """O ajuste existe para explicar o NEGATIVO: sem a causa (o resgate importado), ele some junto."""
    _conta(db_session, "accMP", "checking", 0.0)
    pote = _conta(db_session, "accEco", "investment", 0.0)
    resgate = _lancamento(db_session, "txResgate", account="accEco", to_account="accMP")
    assert pote.balance == -339.96

    assert ajustar_lastro_da_conta(db_session, pote) is not None
    assert pote.balance == 0.0

    # DESFAZER da importacao (sem a rota): o resgate sai e o ajuste fica ORFAO.
    remover(db_session, resgate)
    assert pote.balance == 339.96

    removidos = remover_lastro_orfaos(db_session, workspace_ids=["w1"])

    assert len(removidos) == 2  # a receita na conta corrente + a transferencia para o Pote
    assert pote.balance == 0.0
    assert db_session.get(Account, "accMP").balance == 0.0
    assert not conta_ja_tem_lastro(db_session, "accEco")
# 🧪 [FIM: TESTE - SEM A CAUSA O AJUSTE SOME]


# 🧪 [INÍCIO: TESTE - AJUSTE NECESSARIO NAO E REMOVIDO]
def test_ajuste_necessario_nao_e_removido(db_session: Session) -> None:
    """Se a conta continua NEGATIVA sem o ajuste, ele nao e' orfao — o app nao mexe."""
    _conta(db_session, "accMP", "checking", 0.0)
    pote = _conta(db_session, "accEco", "investment", 0.0)
    _lancamento(db_session, "txResgate", account="accEco", to_account="accMP", amount=500.0)
    assert ajustar_lastro_da_conta(db_session, pote) is not None

    # Mais um resgate do Pote: ele volta a precisar do lastro.
    _lancamento(db_session, "txExtra", account="accEco", to_account="accMP", amount=200.0)

    assert remover_lastro_orfaos(db_session, workspace_ids=["w1"]) == []
    # O do ajuste + os dois resgates do Pote.
    assert len(_lancamentos(db_session, "accEco")) == 3
# 🧪 [FIM: TESTE - AJUSTE NECESSARIO NAO E REMOVIDO]


# 🧪 [INÍCIO: TESTE - UNDO LEVA O AJUSTE JUNTO]
def test_undo_leva_o_ajuste_de_lastro_junto(client: TestClient, db_session: Session) -> None:
    """O caso real: o ajuste foi criado COM a importacao e NAO pertence a lote nenhum — o Desfazer
    do lote leva ele junto, senao sobraria "dinheiro do nada" no Pote (§61)."""
    _conta(db_session, "accMP", "checking", 0.0)
    pote = _conta(db_session, "accEco", "investment", 0.0)
    _lote(db_session, "jobL", "Mercado Pago", ["txResgate"])
    _lancamento(db_session, "txResgate", account="accEco", to_account="accMP", job_id="jobL")

    # O app da' lastro logo depois do sync (o par receita + transferencia).
    assert ajustar_lastro_da_conta(db_session, pote) is not None
    assert pote.balance == 0.0
    db_session.commit()

    resposta = client.post("/api/imports/jobL/undo")

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["lastrosRemovidos"] == 2
    # O ajuste SUMIU junto com o lote: o Pote zera de verdade e nao sobra receita orfa.
    assert client.get("/api/accounts/accEco").json()["balance"] == 0.0
    assert client.get("/api/accounts/accMP").json()["balance"] == 0.0
    orfaos = [
        item
        for item in client.get("/api/transactions").json()
        if item["description"] == DESCRICAO_AJUSTE
    ]
    assert orfaos == []
# 🧪 [FIM: TESTE - UNDO LEVA O AJUSTE JUNTO]
# 🧪 [FIM: TESTE - LASTRO]

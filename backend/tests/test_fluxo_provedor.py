# 🧪 [INÍCIO: TESTE - FLUXO_PROVEDOR]
"""Fase 2 — o TRATAMENTO compartilhado (`ingerir_candidatos`) para as tres origens.

O arquivo entra pelo molde (`normalizar`); o provedor (Open Finance / Mercado Pago) entrega os
candidatos JA formalizados pelo adaptador. Dai em diante o caminho e o MESMO: categorizar,
criar, saldo, parear, recibo. Estes testes provam isso no proveniente do provedor.
"""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from backend.app.domain.ingest import ingerir_candidatos, normalizar
from backend.app.models import Account, Category, Transaction


# 🧪 [INÍCIO: TESTE - CONTA]
def _conta(db: Session, account_id: str, *, balance: float = 1000.0) -> Account:
    conta = Account(
        id=account_id,
        workspaceId="w1",
        name=account_id,
        type="checking",
        balance=balance,
        balanceSource="app",
        currency="BRL",
    )
    db.add(conta)
    db.flush()
    return conta
# 🧪 [FIM: TESTE - CONTA]


# 🧪 [INÍCIO: TESTE - CANDIDATO]
def _candidato(
    tx_id: str,
    *,
    account: str,
    kind: str,
    amount: float = 100.0,
    external_id: str | None = None,
    source: str = "openfinance",
    category_id: str = "",
    category_source: str = "",
    description: str = "Pix",
    to_account: str | None = None,
) -> dict:
    """Candidato como o adaptador de um provedor entrega (campos ja identificados)."""
    return {
        "id": tx_id,
        "workspaceId": "w1",
        "type": kind,
        "description": description,
        "originalDescription": description,
        "amount": amount,
        "date": "2026-09-10",
        "accountId": account,
        "toAccountId": to_account,
        "status": "paid",
        "tags": [],
        "source": source,
        "externalId": external_id or f"ext-{tx_id}",
        "categoryId": category_id,
        "categorySource": category_source,
        "counterparties": [],
    }
# 🧪 [FIM: TESTE - CANDIDATO]


# 🧪 [INÍCIO: TESTE - INGERIR]
def _ingerir(db: Session, candidatos: list[dict], **extra):
    parametros = {
        "workspace_id": "w1",
        "arquivo": "Provedor — hoje",
        "formato": "Open Finance",
        "source": "openfinance",
        "deduplicar": False,
        "aplicar_saldo": False,
    }
    parametros.update(extra)
    return ingerir_candidatos(db, candidatos, **parametros)


# ============ MOLDE: mesma forma, qualquer que seja o formato da fonte ============


@pytest.mark.parametrize(
    "entrada",
    [
        # Linha de arquivo (OFX/CSV/PDF): sinal no valor.
        {"date": "2026-09-10", "amount": -25, "description": "Uber do Brasil"},
        # Pluggy: ISO com hora/fuso.
        {"date": "2026-09-10T03:00:00.000Z", "amount": -25, "description": "Uber do Brasil"},
        # Provedor que ja manda tipo e status do provedor.
        {
            "date": "2026-09-10",
            "amount": 25,
            "description": "Uber do Brasil",
            "type": "expense",
            "status": "POSTED",
        },
    ],
)
# 🧪 [FIM: TESTE - INGERIR]
# 🧪 [INÍCIO: TESTE - TEST MOLDE PRODUZ A MESMA FORMA]
def test_molde_produz_a_mesma_forma(entrada: dict) -> None:
    candidato = normalizar(entrada, source="ofx")
    assert (
        candidato["date"],
        candidato["amount"],
        candidato["type"],
        candidato["description"],
        candidato["status"],
        candidato["originalDescription"],
    ) == ("2026-09-10", 25.0, "expense", "Uber do Brasil", "paid", "Uber do Brasil")


# ============ FLUXO do provedor ============
# 🧪 [FIM: TESTE - TEST MOLDE PRODUZ A MESMA FORMA]


# 🧪 [INÍCIO: TESTE - TEST PROVEDOR CRIA PAREIA E NAO AJUSTA SALDO]
def test_provedor_cria_pareia_e_nao_ajusta_saldo(db_session: Session) -> None:
    """Ponta dupla de provedor vira `transfer` (P5) e o saldo NAO e ajustado pelo lancamento."""
    _conta(db_session, "accA")
    _conta(db_session, "accB")
    resultado = _ingerir(
        db_session,
        [
            _candidato("sai", account="accA", kind="expense", external_id="ext-sai"),
            _candidato("entra", account="accB", kind="income", external_id="ext-entra"),
        ],
    )

    assert len(resultado.criados) == 2
    assert resultado.pareados == 1
    transferencias = [t for t in db_session.query(Transaction).all() if t.type == "transfer"]
    assert len(transferencias) == 1
    assert transferencias[0].accountId == "accA"
    assert transferencias[0].toAccountId == "accB"
    # Quem manda no saldo de conta sincronizada e a instituicao: nada foi ajustado aqui.
    assert db_session.get(Account, "accA").balance == 1000.0
    assert db_session.get(Account, "accB").balance == 1000.0
# 🧪 [FIM: TESTE - TEST PROVEDOR CRIA PAREIA E NAO AJUSTA SALDO]


# 🧪 [INÍCIO: TESTE - TEST COMPRA DE CARTAO DO PROVEDOR NAO AJUSTA]
def test_compra_de_cartao_do_provedor_nao_ajusta_o_saldo(db_session: Session) -> None:
    """§D2: compra no CARTAO nao movimenta a conta — ela entra na fatura, paga depois.

    O provedor manda a compra com `accountId=""` e `cardId` preenchido. Mesmo com
    `aplicar_saldo=True`, o `apply_effect` a ignora: sem isso, a compra seria debitada agora e
    de novo no pagamento da fatura (debito duplo).
    """
    _conta(db_session, "acc1", balance=1000.0)
    candidato = _candidato("cartao", account="", kind="expense", amount=250.0, external_id="ext-cartao")
    candidato["cardId"] = "card1"

    _ingerir(db_session, [candidato], aplicar_saldo=True)

    linha = db_session.query(Transaction).one()
    assert linha.cardId == "card1"
    assert db_session.get(Account, "acc1").balance == 1000.0
# 🧪 [FIM: TESTE - TEST COMPRA DE CARTAO DO PROVEDOR NAO AJUSTA]


# 🧪 [INÍCIO: TESTE - TEST PROVEDOR RESPEITA A CATEGORIA DO ADAPTA]
def test_provedor_respeita_a_categoria_do_adaptador(db_session: Session) -> None:
    """O fluxo NAO recategoriza o que o adaptador ja decidiu (regra/provedor)."""
    _conta(db_session, "acc1")
    db_session.add(
        Category(
            id="cTra",
            userId=None,
            name="Transporte",
            type="expense",
            color="#000000",
            icon="car",
            categoryKey="transporte",
        )
    )
    db_session.flush()

    _ingerir(
        db_session,
        [
            _candidato(
                "t1",
                account="acc1",
                kind="expense",
                category_id="cTra",
                category_source="provider",
            )
        ],
    )

    row = db_session.query(Transaction).one()
    assert row.categoryId == "cTra"
    assert row.categorySource == "provider"
# 🧪 [FIM: TESTE - TEST PROVEDOR RESPEITA A CATEGORIA DO ADAPTA]


# 🧪 [INÍCIO: TESTE - TEST PROVEDOR REMOVE O FORMATO ANTIGO]
def test_provedor_remove_o_formato_antigo(db_session: Session) -> None:
    """Formato antigo do MP (compra inteira num lancamento) e substituido pelas parcelas."""
    _conta(db_session, "acc1")
    db_session.add(
        Transaction(
            id="antigo",
            workspaceId="w1",
            type="expense",
            description="Compra 3x",
            amount=300,
            date="2026-09-01",
            accountId="acc1",
            status="paid",
            source="mercadopago",
            externalId="mp-9",
        )
    )
    db_session.commit()

    resultado = _ingerir(
        db_session,
        [_candidato("p1", account="acc1", kind="expense", external_id="mp-9-1")],
        remover=["antigo"],
        formato="Mercado Pago",
        source="mercadopago",
    )

    assert db_session.get(Transaction, "antigo") is None
    assert len(resultado.criados) == 1
# 🧪 [FIM: TESTE - TEST PROVEDOR REMOVE O FORMATO ANTIGO]


# 🧪 [INÍCIO: TESTE - TEST FOUND E O NUMERO DE CANDIDATOS CONSIDER]
def test_found_e_o_numero_de_candidatos_considerados(db_session: Session) -> None:
    """§2.5: `found` = candidatos considerados (criados + pulados + ignorados), em toda origem."""
    _conta(db_session, "acc1")
    resultado = _ingerir(
        db_session,
        [_candidato("a", account="acc1", kind="expense")],
        pulados=2,
        ignorados=1,
    )

    job = resultado.job
    assert job is not None
    assert job.found == len(resultado.criados) + 2 + 1 == 4
    assert job.duplicates == 2
    assert job.ignored == 1
    assert job.levels == {"externalId": 2, "fitid": 0, "hash": 0, "similar": 0}
# 🧪 [FIM: TESTE - TEST FOUND E O NUMERO DE CANDIDATOS CONSIDER]


# 🧪 [INÍCIO: TESTE - TEST PROVEDOR SEM LANCAMENTO NOVO NAO GERA R]
def test_provedor_sem_lancamento_novo_nao_gera_recibo(db_session: Session) -> None:
    """`exigir_criados` (tempo real): sem lancamento novo, nao polui o Historico."""
    resultado = _ingerir(db_session, [], exigir_criados=True)
    assert resultado.job is None
    assert resultado.criados == []
# 🧪 [FIM: TESTE - TEST PROVEDOR SEM LANCAMENTO NOVO NAO GERA R]


# 🧪 [INÍCIO: TESTE - TEST MOLDE E FLUXO COMPARTILHADOS ENTRE ARQU]
def test_molde_e_fluxo_compartilhados_entre_arquivo_e_provedor(
    client: TestClient, db_session: Session
) -> None:
    """O MESMO fato (arquivo) e o candidato (provedor) saem com a mesm forma canonica."""
    criado = client.post(
        "/api/accounts",
        json={"id": "acc1", "workspaceId": "w1", "name": "Conta", "balance": 1000},
    )
    assert criado.status_code == 201, criado.text
    client.post(
        "/api/imports",
        json={
            "workspaceId": "w1",
            "items": [
                {
                    "type": "expense",
                    "description": "Uber do Brasil",
                    "amount": 25,
                    "date": "2026-09-10",
                    "accountId": "acc1",
                    "status": "paid",
                    "tags": [],
                }
            ],
            "meta": {"file": "extrato.ofx", "format": "OFX"},
        },
    )
    por_arquivo = client.get("/api/transactions?workspaceId=w1").json()[0]

    _ingerir(
        db_session,
        [
            _candidato(
                "provedor",
                account="acc1",
                kind="expense",
                amount=25,
                description="Uber do Brasil",
                external_id="ext-uber",
            )
        ],
    )
    por_provedor = (
        db_session.query(Transaction)
        .filter(Transaction.externalId == "ext-uber")
        .one()
    )

    assert por_provedor.type == por_arquivo["type"] == "expense"
    assert por_provedor.amount == por_arquivo["amount"] == 25.0
    assert por_provedor.description == por_arquivo["description"] == "Uber do Brasil"
    assert por_provedor.status == por_arquivo["status"] == "paid"
# 🧪 [FIM: TESTE - TEST MOLDE E FLUXO COMPARTILHADOS ENTRE ARQU]

# 🧪 [FIM: TESTE - FLUXO_PROVEDOR]

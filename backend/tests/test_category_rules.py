# 🧪 [INÍCIO: TESTE - CATEGORY_RULES]
"""Regras de categorizacao persistente (§45): criar/reaplicar, rename e cascata.

Cobre o que a tela promete ao usuario: categorizar UMA vez e a regra valer para o
historico e para as proximas sincronizacoes — sem nunca sobrescrever a escolha manual.
"""
from __future__ import annotations

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from backend.app.domain.balances import saldo_das_contas_correntes, saldo_das_movimentacoes
from backend.app.domain.categorization import (
    LIMITE_DA_CHAVE,
    carregar_contexto,
    categorizar,
    registrar_aliases,
)
from backend.app.domain.lancamentos import criar as criar_lancamento
from backend.app.models import Account, Budget, Category, CategoryRule, Transaction, Workspace


# 🧪 [INÍCIO: TESTE - SEED]
def _seed(db: Session, *, categoria_source: str = "keyword") -> None:
    db.add(Workspace(id="w1", name="Pessoal", type="personal", userId=None))
    for cid, nome in (("cat1", "Transporte"), ("cat2", "Alimentação")):
        db.add(
            Category(
                id=cid,
                userId=None,
                name=nome,
                icon="car",
                color="#6366f1",
                type="expense",
                subcategories=[],
            )
        )
    db.add(
        Transaction(
            id="t1",
            workspaceId="w1",
            type="expense",
            description="Uber do Brasil",
            amount=30,
            date="2026-07-01",
            categoryId="cat2",
            accountId="acc1",
            status="paid",
            tags=[],
            isFixed=False,
            categorySource=categoria_source,
            counterparties=[
                {
                    "kind": "merchant",
                    "name": "Uber do Brasil",
                    "source": "mercadopago",
                    "confidence": "high",
                }
            ],
        )
    )
    db.commit()
# 🧪 [FIM: TESTE - SEED]


# 🧪 [INÍCIO: TESTE - CRIAR REGRA]
def _criar_regra(client: TestClient, **overrides: object) -> object:
    payload: dict[str, object] = {
        "kind": "merchant",
        "pattern": "Uber do Brasil",
        "categoryId": "cat1",
        "type": "expense",
        "source": "",
        "applyNow": True,
    }
    payload.update(overrides)
    return client.post("/api/categoryRules", json=payload)
# 🧪 [FIM: TESTE - CRIAR REGRA]


# 🧪 [INÍCIO: TESTE - REGISTRAR ALIASES APRENDE A VARIANTE E ]
def test_registrar_aliases_aprende_a_variante_e_persiste(db_session: Session) -> None:
    """O match melhora com o tempo: a variante vista fica guardada na regra (§45)."""
    db_session.add(
        CategoryRule(
            id="r1",
            userId=None,
            kind="merchant",
            pattern="Uber do Brasil",
            matchKey="uber do brasil",
            aliases=[],
            categoryId="cat1",
            type="expense",
            source="",
            active=True,
            createdAt="",
            updatedAt="",
        )
    )
    db_session.commit()

    regra = {"id": "r1", "kind": "merchant", "matchKey": "uber do brasil", "aliases": []}
    fator = [{"kind": "merchant", "name": "UBER *TRIP BRASIL"}]

    assert registrar_aliases(db_session, regra, fator) is True
    assert regra["aliases"] == ["uber trip brasil"]
    assert db_session.get(CategoryRule, "r1").aliases == ["uber trip brasil"]

    # Idempotente: rodar de novo com a mesma legenda nao muda nada.
    assert registrar_aliases(db_session, regra, fator) is False

    # Fator de OUTRO tipo nao entra no alias (a instituicao nao polui a regra de loja).
    assert registrar_aliases(db_session, regra, [{"kind": "institution", "name": "Nubank"}]) is False
# 🧪 [FIM: TESTE - REGISTRAR ALIASES APRENDE A VARIANTE E ]


# 🧪 [INÍCIO: TESTE - CRIAR REGRA RECLASSIFICA O HISTORICO]
def test_criar_regra_reclassifica_o_historico(client: TestClient, db_session: Session) -> None:
    _seed(db_session)

    resposta = _criar_regra(client)

    assert resposta.status_code == 201, resposta.text
    dados = resposta.json()
    assert dados["created"] is True
    assert dados["applied"] == 1
    assert dados["rule"]["matchKey"] == "uber do brasil"

    lancamento = client.get("/api/transactions").json()[0]
    assert lancamento["categoryId"] == "cat1"
    assert lancamento["categorySource"] == "rule"
# 🧪 [FIM: TESTE - CRIAR REGRA RECLASSIFICA O HISTORICO]


# 🧪 [INÍCIO: TESTE - APPLY NOW NAO SOBRESCREVE CATEGORIA MAN]
def test_apply_now_nao_sobrescreve_categoria_manual(
    client: TestClient, db_session: Session
) -> None:
    _seed(db_session, categoria_source="manual")

    resposta = _criar_regra(client)

    assert resposta.json()["applied"] == 0
    assert client.get("/api/transactions").json()[0]["categoryId"] == "cat2"
# 🧪 [FIM: TESTE - APPLY NOW NAO SOBRESCREVE CATEGORIA MAN]


# 🧪 [INÍCIO: TESTE - REGRA REPETIDA APENAS APONTA PARA A NOV]
def test_regra_repetida_apenas_aponta_para_a_nova_categoria(
    client: TestClient, db_session: Session
) -> None:
    _seed(db_session)

    _criar_regra(client)
    segunda = _criar_regra(client, categoryId="cat2")

    assert segunda.json()["created"] is False
    regras = client.get("/api/categoryRules").json()
    assert len(regras) == 1
    assert regras[0]["categoryId"] == "cat2"
# 🧪 [FIM: TESTE - REGRA REPETIDA APENAS APONTA PARA A NOV]


# 🧪 [INÍCIO: TESTE - RENOMEAR CATEGORIA MANTEM A REGRA NO ME]
def test_renomear_categoria_mantem_a_regra_no_mesmo_id(
    client: TestClient, db_session: Session
) -> None:
    """Renomear nao deixa "nome anterior" persistido: a regra aponta para o categoryId."""
    _seed(db_session)
    _criar_regra(client)

    resposta = client.put("/api/categories/cat1", json={"name": "Mobilidade"})

    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["name"] == "Mobilidade"
    regra = client.get("/api/categoryRules").json()[0]
    assert regra["categoryId"] == "cat1"
    assert regra["pattern"] == "Uber do Brasil"
# 🧪 [FIM: TESTE - RENOMEAR CATEGORIA MANTEM A REGRA NO ME]


# 🧪 [INÍCIO: TESTE - EXCLUIR CATEGORIA REMOVE REGRAS E ORCAM]
def test_excluir_categoria_remove_regras_e_orcamentos(
    client: TestClient, db_session: Session
) -> None:
    _seed(db_session)
    db_session.add(
        Budget(id="b1", workspaceId="w1", categoryId="cat1", amount=100, period="monthly")
    )
    db_session.commit()
    _criar_regra(client)

    resposta = client.delete("/api/categories/cat1")

    assert resposta.status_code == 200, resposta.text
    cascata = resposta.json()["cascade"]
    assert cascata["categoryRules"] == 1
    assert cascata["budgets"] == 1
    assert cascata["transactions"] == 1

    assert client.get("/api/categoryRules").json() == []
    assert client.get("/api/budgets").json() == []
    assert client.get("/api/transactions").json()[0]["categoryId"] == ""
    assert [item["id"] for item in client.get("/api/categories").json()] == ["cat2"]
# 🧪 [FIM: TESTE - EXCLUIR CATEGORIA REMOVE REGRAS E ORCAM]


# 🧪 [INÍCIO: TESTE - REGRA SEM CATEGORIA VALIDA E RECUSADA]
def test_regra_sem_categoria_valida_e_recusada(client: TestClient, db_session: Session) -> None:
    _seed(db_session)

    resposta = _criar_regra(client, categoryId="inexistente")

    assert resposta.status_code == 422, resposta.text
# 🧪 [FIM: TESTE - REGRA SEM CATEGORIA VALIDA E RECUSADA]


# 🧪 [INÍCIO: TESTE - REGRA DE OUTRO USUARIO NAO PODE SER EXC]
def test_regra_de_outro_usuario_nao_pode_ser_excluida(
    client: TestClient, db_session: Session
) -> None:
    db_session.add(
        CategoryRule(
            id="r1",
            userId="user-a",
            kind="merchant",
            pattern="Uber",
            matchKey="uber",
            aliases=[],
            categoryId="cat1",
            type="expense",
            source="",
            active=True,
            createdAt="",
            updatedAt="",
        )
    )
    db_session.commit()

    resposta = client.delete("/api/categoryRules/r1", headers={"X-User-Id": "user-b"})

    assert resposta.status_code == 403, resposta.text
# 🧪 [FIM: TESTE - REGRA DE OUTRO USUARIO NAO PODE SER EXC]


# 🧪 [INÍCIO: TESTE - PALAVRA DA REGRA ACEITA PALAVRA SIMPLES]
def test_palavra_da_regra_aceita_palavra_simples_e_frase(
    client: TestClient, db_session: Session
) -> None:
    """A chave e a ESCOLHA DO USUARIO: palavra simples (Netflix) ou frase — sem bloqueio.

    O antigo bloqueio de "nome generico" barrava nomes de uma palavra (Netflix, Uber, iFood) e
    rotulos do proprio app; agora a tela mostra o ALCANCE e o usuario decide.
    """
    _seed(db_session)

    simples = _criar_regra(client, pattern="Netflix", kind="unknown")
    assert simples.status_code == 201, simples.text
    assert simples.json()["rule"]["matchKey"] == "netflix"

    # Frase com espacos repetidos: o texto e LIMPO (uma linha), nunca truncado.
    frase = _criar_regra(client, pattern="  saldo   mercado pago ", kind="unknown")
    assert frase.status_code == 201, frase.text
    assert frase.json()["rule"]["pattern"] == "saldo mercado pago"
    assert frase.json()["rule"]["matchKey"] == "saldo mercado pago"
# 🧪 [FIM: TESTE - PALAVRA DA REGRA ACEITA PALAVRA SIMPLES]


# 🧪 [INÍCIO: TESTE - PALAVRA DA REGRA RECUSA FRASE LONGA SEM]
def test_palavra_da_regra_recusa_frase_longa_sem_estourar_o_banco(
    client: TestClient, db_session: Session
) -> None:
    """Acima do teto a resposta e 422 explicando — antes a coluna estourava (500 do banco)."""
    _seed(db_session)

    resposta = _criar_regra(client, pattern="p" * (LIMITE_DA_CHAVE + 1))

    assert resposta.status_code == 422, resposta.text
    assert str(LIMITE_DA_CHAVE) in resposta.text
    assert client.get("/api/categoryRules").json() == []
# 🧪 [FIM: TESTE - PALAVRA DA REGRA RECUSA FRASE LONGA SEM]


# 🧪 [INÍCIO: TESTE - PALAVRA DA REGRA NO LIMITE E ACEITA]
def test_palavra_da_regra_no_limite_e_aceita(client: TestClient, db_session: Session) -> None:
    """O teto e INCLUSIVO: exatamente `LIMITE_DA_CHAVE` caracteres entram."""
    _seed(db_session)

    resposta = _criar_regra(client, pattern="p" * LIMITE_DA_CHAVE)

    assert resposta.status_code == 201, resposta.text
    assert len(resposta.json()["rule"]["pattern"]) == LIMITE_DA_CHAVE
# 🧪 [FIM: TESTE - PALAVRA DA REGRA NO LIMITE E ACEITA]


# 🧪 [INÍCIO: TESTE - PALAVRA DA REGRA VAZIA E RECUSADA]
def test_palavra_da_regra_vazia_e_recusada(client: TestClient, db_session: Session) -> None:
    """Sem palavra nao ha regra: a resposta explica o que falta."""
    _seed(db_session)

    resposta = _criar_regra(client, pattern="   ")

    assert resposta.status_code == 422, resposta.text
# 🧪 [FIM: TESTE - PALAVRA DA REGRA VAZIA E RECUSADA]


# 🧪 [INÍCIO: TESTE - EDITAR REGRA TAMBEM VALIDA O TAMANHO]
def test_editar_regra_tambem_valida_o_tamanho(client: TestClient, db_session: Session) -> None:
    """A edicao passa pela MESMA validacao da criacao (nada de gravar pelo PUT)."""
    _seed(db_session)
    criada = _criar_regra(client).json()["rule"]

    resposta = client.put(
        f"/api/categoryRules/{criada['id']}",
        json={"pattern": "p" * (LIMITE_DA_CHAVE + 1)},
    )
    assert resposta.status_code == 422, resposta.text

    # E a palavra continua a anterior: a recusa nao deixou nada pela metade.
    atual = client.get("/api/categoryRules").json()[0]
    assert atual["pattern"] == "Uber do Brasil"
# 🧪 [FIM: TESTE - EDITAR REGRA TAMBEM VALIDA O TAMANHO]

# 🧪 [INÍCIO: TESTE - REGRA GUARDA A CONTA DE DESTINO]
def test_regra_guarda_a_conta_de_destino(db_session: Session) -> None:
    """A coluna `toAccountId` (§47) persiste e sai no `to_dict` que a API devolve.

    E o dado que faz a proxima importacao do mesmo nome entrar como transferencia apontando
    para esta conta — sem ele, "guardar o destino" nao teria onde ficar.
    """
    db_session.add(
        CategoryRule(
            id="r-transfer",
            userId=None,
            kind="institution",
            pattern="Pix recebido",
            matchKey="pix recebido",
            aliases=[],
            categoryId="cat1",
            type="transfer",
            toAccountId="acc-destino",
            source="",
            active=True,
            createdAt="",
            updatedAt="",
        )
    )
    db_session.commit()

    regra = db_session.get(CategoryRule, "r-transfer")
    assert regra is not None
    assert regra.type == "transfer"
    assert regra.toAccountId == "acc-destino"
    assert regra.to_dict()["toAccountId"] == "acc-destino"


def test_regra_de_categoria_normal_tem_destino_nulo(db_session: Session) -> None:
    """Sem transferencia ensinada, `toAccountId` fica nulo — a regra nao inventa destino."""
    db_session.add(
        CategoryRule(
            id="r-cat",
            userId=None,
            kind="merchant",
            pattern="Uber",
            matchKey="uber",
            aliases=[],
            categoryId="cat1",
            type="expense",
            source="",
            active=True,
            createdAt="",
            updatedAt="",
        )
    )
    db_session.commit()

    assert db_session.get(CategoryRule, "r-cat").toAccountId is None
# 🧪 [FIM: TESTE - REGRA GUARDA A CONTA DE DESTINO]


# 🧪 [INÍCIO: TESTE - REGRA DE TRANSFERENCIA GUARDA O DESTINO]
def _seed_contas(db: Session) -> None:
    """As contas do cenario — cada uma com o SEU tipo (§59: so a corrente entra no Saldo).

    `acc-origem` e' `checking` de proposito: os lancamentos PAGOS que estes testes criam pela API so
    podem existir numa CONTA CORRENTE (§59). `acc-destino` e' a carteira (digital) e `acc-outra` e' a
    poupanca; quando o cenario precisa do destino corrente, o teste troca o tipo na mao.
    """
    for cid, nome, tipo in (
        ("acc-origem", "Conta corrente", "checking"),
        ("acc-destino", "Carteira MP", "digital"),
        ("acc-outra", "Poupanca", "savings"),
    ):
        db.add(
            Account(
                id=cid,
                workspaceId="w1",
                name=nome,
                institution="MP",
                type=tipo,
                balance=0,
                color="#0ea5e9",
                icon="wallet",
                currency="BRL",
            )
        )
    db.commit()


def test_regra_de_transferencia_guarda_destino_e_categoria_neutra(
    client: TestClient, db_session: Session
) -> None:
    """§47: ensinar a transferencia guarda o destino e usa a categoria neutra "Transferencias"."""
    _seed(db_session)
    _seed_contas(db_session)

    resposta = client.post(
        "/api/categoryRules",
        json={
            "kind": "institution",
            "pattern": "Pix recebido",
            "type": "transfer",
            "toAccountId": "acc-destino",
        },
    )

    assert resposta.status_code == 201, resposta.text
    regra = resposta.json()["rule"]
    assert regra["type"] == "transfer"
    assert regra["toAccountId"] == "acc-destino"
    assert regra["categoryId"], "a categoria neutra deveria ter sido resolvida"


def test_regra_de_transferencia_recusa_conta_inexistente(
    client: TestClient, db_session: Session
) -> None:
    """O destino precisa existir: sem isso a regra apontaria para uma conta fantasma."""
    _seed(db_session)

    resposta = client.post(
        "/api/categoryRules",
        json={
            "kind": "institution",
            "pattern": "Pix XPTO",
            "type": "transfer",
            "toAccountId": "acc-fantasma",
        },
    )

    assert resposta.status_code == 422, resposta.text
    assert client.get("/api/categoryRules").json() == []


def test_regra_de_categoria_normal_nao_tem_destino(
    client: TestClient, db_session: Session
) -> None:
    """A coluna e especifica da transferencia: a regra de categoria normal fica sem destino."""
    _seed(db_session)

    regra = _criar_regra(client).json()["rule"]

    assert regra["toAccountId"] is None


def test_editar_regra_define_e_limpa_o_destino(
    client: TestClient, db_session: Session
) -> None:
    """O destino e editavel e `null`/vazio LIMPA (a regra volta a so converter o tipo)."""
    _seed(db_session)
    _seed_contas(db_session)
    criada = client.post(
        "/api/categoryRules",
        json={
            "kind": "institution",
            "pattern": "Pix recebido",
            "type": "transfer",
            "toAccountId": "acc-destino",
        },
    ).json()["rule"]

    trocada = client.put(
        f"/api/categoryRules/{criada['id']}", json={"toAccountId": "acc-outra"}
    )
    assert trocada.status_code == 200, trocada.text
    assert trocada.json()["toAccountId"] == "acc-outra"

    limpa = client.put(f"/api/categoryRules/{criada['id']}", json={"toAccountId": None})
    assert limpa.status_code == 200, limpa.text
    assert limpa.json()["toAccountId"] is None
# 🧪 [FIM: TESTE - REGRA DE TRANSFERENCIA GUARDA O DESTINO]


# 🧪 [INÍCIO: TESTE - REGRA DE TRANSFERENCIA NA IMPORTACAO]
def _criar_regra_de_transferencia(
    client: TestClient, db_session: Session
) -> dict[str, object]:
    _seed(db_session)
    _seed_contas(db_session)
    resposta = client.post(
        "/api/categoryRules",
        json={
            "kind": "institution",
            "pattern": "Pix recebido",
            "type": "transfer",
            "toAccountId": "acc-destino",
        },
    )
    assert resposta.status_code == 201, resposta.text
    return resposta.json()["rule"]


def test_categorizar_aplica_tipo_e_destino_da_regra(
    client: TestClient, db_session: Session
) -> None:
    """A proxima importacao do mesmo nome entra como transferencia apontando para o destino (§47)."""
    regra = _criar_regra_de_transferencia(client, db_session)
    candidate: dict[str, object] = {
        "type": "income",
        "description": "Pix recebido",
        "source": "openfinance",
        "counterparties": [{"kind": "institution", "name": "Pix recebido"}],
    }

    categorizar(
        db_session,
        candidate,
        contexto=carregar_contexto(db_session, user_id=None, workspace_id="w1"),
    )

    assert candidate["type"] == "transfer"
    assert candidate["toAccountId"] == "acc-destino"
    assert candidate["categoryId"] == regra["categoryId"]
    assert candidate["categorySource"] == "rule"


def test_importacao_com_regra_de_transferencia_nasce_transferencia(
    client: TestClient, db_session: Session
) -> None:
    """Ponta unica que casou com a regra e gravada como `transfer` — o par fica rastreado."""
    _criar_regra_de_transferencia(client, db_session)

    linha = criar_lancamento(
        db_session,
        {
            "type": "income",
            "description": "Pix recebido",
            "amount": 250,
            "date": "2026-09-01",
            "accountId": "acc-origem",
            "counterparties": [{"kind": "institution", "name": "Pix recebido"}],
        },
        source="openfinance",
        workspace_id="w1",
        contexto=carregar_contexto(db_session, user_id=None, workspace_id="w1"),
    )

    assert linha.type == "transfer"
    assert linha.toAccountId == "acc-destino"
    assert linha.categorySource == "rule"


def test_regra_de_categoria_nao_toca_tipo_nem_destino(
    client: TestClient, db_session: Session
) -> None:
    """A regra normal continua so decidindo a categoria — nao vira transferencia."""
    _seed(db_session)
    _criar_regra(client)
    candidate: dict[str, object] = {
        "type": "expense",
        "description": "Uber do Brasil",
        "source": "openfinance",
        "counterparties": [{"kind": "merchant", "name": "Uber do Brasil"}],
    }

    categorizar(
        db_session,
        candidate,
        contexto=carregar_contexto(db_session, user_id=None, workspace_id="w1"),
    )

    assert candidate["type"] == "expense"
    assert "toAccountId" not in candidate
# 🧪 [FIM: TESTE - REGRA DE TRANSFERENCIA NA IMPORTACAO]


# 🧪 [INÍCIO: TESTE - REGRA DE TRANSFERENCIA CONVERTE O HISTORICO]
def _saldo(db: Session, account_id: str) -> float:
    """Saldo da conta LIDO DO BANCO (o `expire_all` descarta o cache da sessao do teste)."""
    db.expire_all()
    conta = db.get(Account, account_id)
    assert conta is not None, f"conta {account_id} nao existe"
    return conta.balance


def _lancamento(client: TestClient, *, tipo: str, valor: float = 100, nome: str = "Pix recebido") -> None:
    """Cria um lancamento pela API (o efeito no saldo e' aplicado pelo SERVIDOR).

    Id proprio (`t-pix`) porque o `_seed` ja' cria um `t1` (Uber) direto no banco.
    """
    resposta = client.post(
        "/api/transactions",
        json={
            "id": "t-pix",
            "workspaceId": "w1",
            "type": tipo,
            "description": nome,
            "amount": valor,
            "date": "2026-07-01",
            "categoryId": "cat1",
            # Nao e' decisao do usuario (`manual`/`system`): a regra nao sobrescreve essas (§M9).
            "categorySource": "fallback",
            "accountId": "acc-origem",
            "status": "paid",
            "tags": [],
            "isFixed": False,
        },
    )
    assert resposta.status_code == 201, resposta.text


def _regra_de_transferencia(client: TestClient, *, apply_now: bool = True) -> dict[str, object]:
    resposta = client.post(
        "/api/categoryRules",
        json={
            "kind": "institution",
            "pattern": "Pix recebido",
            "type": "transfer",
            "toAccountId": "acc-destino",
            "applyNow": apply_now,
        },
    )
    assert resposta.status_code == 201, resposta.text
    return resposta.json()
# 🧪 [FIM: TESTE - REGRA DE TRANSFERENCIA CONVERTE O HISTORICO]


# 🧪 [INÍCIO: TESTE - CONVERTE DESPESA ANTERIOR E ACERTA O SALDO]
def test_regra_de_transferencia_converte_despesa_e_acerta_o_saldo(
    client: TestClient, db_session: Session
) -> None:
    """§47: ensinar o destino converte os lancamentos ANTERIORES do mesmo nome E o SALDO.

    Caso limpo: o que entrou como DESPESA numa conta que nao e' a corrente era, na verdade, uma
    transferencia para ela. A origem ja' estava debitada (a despesa), entao converte-la NAO muda o
    saldo dela — e o destino passa a receber o credito, que e' o que faltava.
    """
    _seed(db_session)
    _seed_contas(db_session)
    _lancamento(client, tipo="expense")

    assert _saldo(db_session, "acc-origem") == -100  # a despesa debitou a origem
    assert _saldo(db_session, "acc-destino") == 0

    dados = _regra_de_transferencia(client)

    assert dados["applied"] == 1
    linha = client.get("/api/transactions/t-pix").json()
    assert linha["type"] == "transfer"
    assert linha["toAccountId"] == "acc-destino"
    assert linha["categoryId"] == dados["rule"]["categoryId"]

    # A origem SEGUE debitada (era o sentido do lancamento) e o destino recebe o credito.
    assert _saldo(db_session, "acc-origem") == -100
    assert _saldo(db_session, "acc-destino") == 100
# 🧪 [FIM: TESTE - CONVERTE DESPESA ANTERIOR E ACERTA O SALDO]


# 🧪 [INÍCIO: TESTE - MOVER O DESTINO NAO DEIXA RESIDUO]
def _transferencia(client: TestClient, *, valor: float = 100) -> None:
    """Cria uma TRANSFERENCIA pela API (origem -> destino), com o efeito aplicado pelo SERVIDOR."""
    resposta = client.post(
        "/api/transactions",
        json={
            "id": "t-transf",
            "workspaceId": "w1",
            "type": "transfer",
            "description": "Pix Cofrinho",
            "amount": valor,
            "date": "2026-07-02",
            "categoryId": "cat1",
            "categorySource": "fallback",
            "accountId": "acc-origem",
            "toAccountId": "acc-destino",
            "status": "paid",
            "tags": [],
            "isFixed": False,
        },
    )
    assert resposta.status_code == 201, resposta.text


def test_mover_o_destino_da_transferencia_nao_deixa_residuo(
    client: TestClient, db_session: Session
) -> None:
    """Mover o DESTINO das transferencias de mesma nomenclatura + regra permanente NAO deixa residuo.

    Cenario do usuario: transferencias com o mesmo nome cujo DESTINO era uma conta (ex.: "Conta
    Corrente"). Ao trocar o destino para OUTRA conta e criar a regra (`applyNow`), a ORIGEM fica
    INALTERADA, o destino ANTIGO perde o credito e o NOVO destino recebe o valor.

    Partindo de um saldo CONSISTENTE (`balance == soma dos lancamentos`), o procedimento e' SIMETRICO
    (`_converter_para_transferencia` reverte o efeito ANTIGO e aplica o NOVO): NAO sobra residuo
    orfao (§47). Se o saldo ja' estivesse desalinhado ANTES (ex.: conta de destino excluida no meio),
    ai' sim a reversao subtrai uma perna que nunca foi somada — e' o unico jeito de nascer o residuo.
    """
    _seed(db_session)
    _seed_contas(db_session)
    _transferencia(client, valor=100)

    assert _saldo(db_session, "acc-origem") == -100
    assert _saldo(db_session, "acc-destino") == 100

    resposta = client.post(
        "/api/categoryRules",
        json={
            "kind": "institution",
            "pattern": "Pix Cofrinho",
            "type": "transfer",
            "toAccountId": "acc-outra",
            "applyNow": True,
        },
    )
    assert resposta.status_code == 201, resposta.text
    assert resposta.json()["applied"] == 1

    linha = client.get("/api/transactions/t-transf").json()
    assert linha["type"] == "transfer"
    assert linha["toAccountId"] == "acc-outra"

    # A ORIGEM segue debitada; o destino ANTIGO volta a 0; o NOVO destino recebe o credito.
    assert _saldo(db_session, "acc-origem") == -100
    assert _saldo(db_session, "acc-destino") == 0
    assert _saldo(db_session, "acc-outra") == 100

    # SEM RESIDUO: em TODAS as contas o saldo guardado == a soma dos lancamentos.
    for conta in ("acc-origem", "acc-destino", "acc-outra"):
        assert _saldo(db_session, conta) == saldo_das_movimentacoes(db_session, conta)
# 🧪 [FIM: TESTE - MOVER O DESTINO NAO DEIXA RESIDUO]


# 🧪 [INÍCIO: TESTE - REGRA DE TRANSFERENCIA ENSINA A CONTA DE ORIGEM]
def test_regra_de_transferencia_ensina_a_conta_de_origem(
    client: TestClient, db_session: Session
) -> None:
    """§47: a regra tambem ensina a conta de ORIGEM — o historico de mesma nomenclatura passa a ter
    essa origem e o SALDO e' reacertado (a conta antiga devolve, a nova recebe)."""
    _seed(db_session)
    _seed_contas(db_session)
    _lancamento(client, tipo="expense")  # despesa de 100 em `acc-origem`

    assert _saldo(db_session, "acc-origem") == -100

    resposta = client.post(
        "/api/categoryRules",
        json={
            "kind": "institution",
            "pattern": "Pix recebido",
            "type": "transfer",
            "accountId": "acc-destino",  # ENSINA a origem
            "toAccountId": "acc-outra",
            "applyNow": True,
        },
    )
    assert resposta.status_code == 201, resposta.text
    dados = resposta.json()
    assert dados["applied"] == 1
    assert dados["rule"]["accountId"] == "acc-destino"

    linha = client.get("/api/transactions/t-pix").json()
    assert linha["type"] == "transfer"
    assert linha["accountId"] == "acc-destino"
    assert linha["toAccountId"] == "acc-outra"

    # A conta ANTIGA devolve o efeito; a NOVA origem e' debitada; o destino recebe o credito.
    assert _saldo(db_session, "acc-origem") == 0
    assert _saldo(db_session, "acc-destino") == -100
    assert _saldo(db_session, "acc-outra") == 100
    # SEM RESIDUO: em TODAS as contas o saldo guardado == a soma dos lancamentos.
    for conta in ("acc-origem", "acc-destino", "acc-outra"):
        assert _saldo(db_session, conta) == saldo_das_movimentacoes(db_session, conta)
# 🧪 [FIM: TESTE - REGRA DE TRANSFERENCIA ENSINA A CONTA DE ORIGEM]


# 🧪 [INÍCIO: TESTE - CONVERTE RECEITA ANTERIOR E ACERTA O SALDO]
def test_regra_de_transferencia_converte_receita_e_acerta_o_saldo(
    client: TestClient, db_session: Session
) -> None:
    """O caso ASSIMETRICO, documentado: `income` que era transferencia perde o sinal anterior.

    A mesma troca de leitura vale para a receita: ela deixa de somar na origem e passa a ser uma
    SAIDA dela para o destino (`-` na origem, `+` no destino) — identico ao que a regra faz nas
    IMPORTACOES futuras. Sem reverter o efeito antigo, o valor ficaria contado dos dois jeitos.
    """
    _seed(db_session)
    _seed_contas(db_session)
    _lancamento(client, tipo="income")

    assert _saldo(db_session, "acc-origem") == 100

    _regra_de_transferencia(client)

    assert _saldo(db_session, "acc-origem") == -100
    assert _saldo(db_session, "acc-destino") == 100
# 🧪 [FIM: TESTE - CONVERTE RECEITA ANTERIOR E ACERTA O SALDO]


# 🧪 [INÍCIO: TESTE - TRANSFERENCIA PARA A CONTA CORRENTE SOBE O SALDO]
def test_transferencia_para_a_conta_corrente_sobe_o_saldo(
    client: TestClient, db_session: Session
) -> None:
    """O DESTINO (conta corrente) RECEBE o valor — e o Saldo (§Saldo) sobe.

    E' a expectativa do usuario ao ensinar "isto foi uma transferencia para a conta corrente": a
    conversao nao pode deixar o numero parado. A conta corrente e' `checking` (a unica que entra no
    Saldo) e e' ela o destino da regra.
    """
    _seed(db_session)
    _seed_contas(db_session)
    # A conta de destino passa a ser uma CONTA CORRENTE (entra no Saldo, §Saldo).
    destino = db_session.get(Account, "acc-destino")
    assert destino is not None
    destino.type = "checking"
    db_session.commit()

    _lancamento(client, tipo="expense")
    assert _saldo(db_session, "acc-destino") == 0

    dados = _regra_de_transferencia(client)

    assert dados["applied"] == 1
    # A corrente RECEBEU o credito e o Saldo acompanhou.
    assert _saldo(db_session, "acc-destino") == 100
    db_session.expire_all()
    conta = db_session.get(Account, "acc-destino")
    assert conta is not None
    assert saldo_das_contas_correntes([conta]) == 100
# 🧪 [FIM: TESTE - TRANSFERENCIA PARA A CONTA CORRENTE SOBE O SALDO]


# 🧪 [INÍCIO: TESTE - CONVERSAO DE TRANSFERENCIA CRAVA O DESTINO]
def test_conversao_de_transferencia_crava_o_destino_ate_no_assumido(
    client: TestClient, db_session: Session
) -> None:
    """§47 x §50: cravar o DESTINO e' uma DECLARACAO — vence o `userEdited` e pega TODAS.

    Diferente da CATEGORIA (que respeita o que o usuario assumiu), a regra de TRANSFERENCIA
    declara "estas linhas sao movimentacoes para esta conta": tipo e destino passam a ser os
    ensinados — inclusive no lancamento ja' editado. O que o usuario escreveu a mao (titulo,
    anotacoes) continua intacto: a conversao so' troca tipo/destino/categoria.
    """
    _seed(db_session)
    _seed_contas(db_session)
    _lancamento(client, tipo="expense")
    client.put("/api/transactions/t-pix", json={"notes": "conferido"})
    db_session.expire_all()
    assert db_session.get(Transaction, "t-pix").userEdited is True

    dados = _regra_de_transferencia(client)

    assert dados["applied"] == 1
    assert dados["ignored"] == 0
    linha = client.get("/api/transactions/t-pix").json()
    assert linha["type"] == "transfer"
    assert linha["toAccountId"] == "acc-destino"
    assert linha["notes"] == "conferido"
    assert _saldo(db_session, "acc-destino") == 100
# 🧪 [FIM: TESTE - CONVERSAO DE TRANSFERENCIA CRAVA O DESTINO]


# 🧪 [INÍCIO: TESTE - REGRA JA EXISTENTE TAMBEM APLICA AOS ANTERIORES]
def test_regra_ja_existente_tambem_aplica_aos_anteriores(
    client: TestClient, db_session: Session
) -> None:
    """Ensinar de novo (regra que ja' existia) tambem converte o historico.

    Antes a rota atualizava a regra e retornava cedo com `applied: 0`: o usuario ensinava a conta
    de destino numa regra ja' existente e NADA acontecia com os lancamentos anteriores.
    """
    _seed(db_session)
    _seed_contas(db_session)
    _lancamento(client, tipo="expense")

    primeira = _regra_de_transferencia(client, apply_now=False)
    assert primeira["created"] is True
    assert primeira["applied"] == 0
    assert client.get("/api/transactions/t-pix").json()["type"] == "expense"

    # Mesma regra (mesmo `matchKey` + `kind`): agora pedindo para aplicar aos anteriores.
    segunda = _regra_de_transferencia(client)

    assert segunda["created"] is False
    assert segunda["applied"] == 1
    assert client.get("/api/transactions/t-pix").json()["type"] == "transfer"
    assert _saldo(db_session, "acc-destino") == 100
# 🧪 [FIM: TESTE - REGRA JA EXISTENTE TAMBEM APLICA AOS ANTERIORES]


# 🧪 [INÍCIO: TESTE - EDITAR REGRA REAPLICA AO HISTORICO]
def test_editar_regra_reaplica_ao_historico(client: TestClient, db_session: Session) -> None:
    """§47: editar o DESTINO de uma regra existente reaplica (`applyNow`) — antes nada acontecia.

    O lancamento do nome ja' existe; trocar a conta de destino da regra e pedir `applyNow` tem de
    cravar o novo destino nos anteriores. Antes o PUT so' atualizava a regra.
    """
    _seed(db_session)
    _seed_contas(db_session)
    _lancamento(client, tipo="expense")

    criada = _regra_de_transferencia(client, apply_now=False)
    assert criada["applied"] == 0
    assert client.get("/api/transactions/t-pix").json()["type"] == "expense"

    editada = client.put(
        f"/api/categoryRules/{criada['rule']['id']}",
        json={"toAccountId": "acc-destino", "applyNow": True},
    )
    assert editada.status_code == 200, editada.text
    assert editada.json()["applied"] == 1
    linha = client.get("/api/transactions/t-pix").json()
    assert linha["type"] == "transfer"
    assert linha["toAccountId"] == "acc-destino"
    assert _saldo(db_session, "acc-destino") == 100
# 🧪 [FIM: TESTE - EDITAR REGRA REAPLICA AO HISTORICO]


# 🧪 [INÍCIO: TESTE - REGRA DE TRANSFERENCIA AVISA ORIGEM IGUAL AO DESTINO]
def test_regra_de_transferencia_avisa_origem_igual_ao_destino(
    client: TestClient, db_session: Session
) -> None:
    """§47: origem = destino NAO neutraliza — o servidor AVISA (nunca bloqueia).

    A transferencia com a MESMA conta nas duas pontas e um CREDITO SEM CONTRAPARTIDA: o valor ENTRA
    na conta e conta como RECEITA, somando no Saldo. E o formato legitimo do dinheiro que entrou de
    FORA do app (resgate do cofrinho, carga da carteira) — por isso a rota aceita e AVISA; quem quer
    neutralidade escolhe OUTRA conta de destino, e o aviso desaparece.
    """
    _seed(db_session)
    _seed_contas(db_session)

    mesma = client.post(
        "/api/categoryRules",
        json={
            "kind": "institution",
            "pattern": "Saldo Mercado Pago",
            "type": "transfer",
            "accountId": "acc-origem",
            "toAccountId": "acc-origem",  # a MESMA conta nas duas pontas
            "applyNow": False,
        },
    )
    assert mesma.status_code == 201, mesma.text
    aviso = mesma.json()["warning"]
    assert aviso and "RECEITA" in aviso

    # Destino em OUTRA conta: a transferencia e' neutra de verdade e o aviso sai do payload.
    sem_aviso = client.put(
        f"/api/categoryRules/{mesma.json()['rule']['id']}",
        json={"toAccountId": "acc-outra"},
    )
    assert sem_aviso.status_code == 200, sem_aviso.text
    assert sem_aviso.json()["warning"] is None
# 🧪 [FIM: TESTE - REGRA DE TRANSFERENCIA AVISA ORIGEM IGUAL AO DESTINO]



# 🧪 [INÍCIO: TESTE - REGRA DE RESGATE COM SEMANTICA]
def test_regra_de_resgate_grava_a_semantica_e_aplica_as_tags(
    client: TestClient, db_session: Session
) -> None:
    """§45: a SEMANTICA ensinada (Resgate/Aplicacao) vive na regra e chega nas proximas importacoes.

    O par ensinado aqui e' `acc-outra -> acc-destino` (pote -> carteira) e a importacao chega como
    `income` na carteira: a orientacao devolve o par correto e o lancamento ja' nasce CONCLUIDO.
    """
    _seed(db_session)
    _seed_contas(db_session)

    resposta = _criar_regra(
        client,
        kind="institution",
        pattern="Saldo Mercado Pago",
        type="transfer",
        transferKind="resgate",
        accountId="acc-outra",
        toAccountId="acc-destino",
        applyNow=False,
    )
    assert resposta.status_code == 201, resposta.text
    assert resposta.json()["rule"]["transferKind"] == "resgate"

    candidate: dict[str, object] = {
        "type": "income",
        "description": "Saldo Mercado Pago",
        "source": "mercadopago",
        "accountId": "acc-destino",
        "counterparties": [{"kind": "institution", "name": "Saldo Mercado Pago"}],
    }
    categorizar(
        db_session,
        candidate,
        contexto=carregar_contexto(db_session, user_id=None, workspace_id="w1"),
    )

    assert candidate["type"] == "transfer"
    assert "resgate" in candidate["tags"]
    assert (candidate["accountId"], candidate["toAccountId"]) == ("acc-outra", "acc-destino")
    # A regra resolveu TUDO: o item nao volta para a Triagem (§44).
    assert candidate["conciliationStage"] == "concluido"
    assert candidate["reconciled"] is True


def test_regra_de_resgate_com_a_mesma_conta_avisa_que_e_neutra(
    client: TestClient, db_session: Session
) -> None:
    """Par identico com semantica NAO e' credito sem contrapartida: o aviso diz que fica NEUTRO."""
    _seed(db_session)
    _seed_contas(db_session)

    resposta = _criar_regra(
        client,
        kind="institution",
        pattern="Saldo Mercado Pago",
        type="transfer",
        transferKind="aplicacao",
        accountId="acc-destino",
        toAccountId="acc-destino",
        applyNow=False,
    )
    assert resposta.status_code == 201, resposta.text
    assert "NEUTRO" in (resposta.json()["warning"] or "")


def test_regra_aprendida_de_uma_despesa_orienta_a_importacao_futura(
    client: TestClient, db_session: Session
) -> None:
    """O par ensinado vale no MESMO sentido da linha que o ensinou (nao inverte na importacao)."""
    _seed(db_session)
    _seed_contas(db_session)

    resposta = _criar_regra(
        client,
        kind="institution",
        pattern="Saldo Mercado Pago",
        type="transfer",
        accountId="acc-origem",
        toAccountId="acc-outra",
        applyNow=False,
    )
    assert resposta.status_code == 201, resposta.text

    candidate: dict[str, object] = {
        "type": "expense",
        "description": "Saldo Mercado Pago",
        "source": "mercadopago",
        "accountId": "acc-origem",
        "counterparties": [{"kind": "institution", "name": "Saldo Mercado Pago"}],
    }
    categorizar(
        db_session,
        candidate,
        contexto=carregar_contexto(db_session, user_id=None, workspace_id="w1"),
    )

    assert (candidate["accountId"], candidate["toAccountId"]) == ("acc-origem", "acc-outra")


def test_regra_de_resgate_no_historico_zera_o_saldo_e_marca_a_etiqueta(
    client: TestClient, db_session: Session
) -> None:
    """`applyNow` de uma regra de Resgate com o par identico: reverte o efeito antigo e fica NEUTRO."""
    _seed(db_session)
    _seed_contas(db_session)
    _lancamento(client, tipo="income")  # +100 em acc-origem (entrou como receita)
    assert _saldo(db_session, "acc-origem") == 100

    resposta = _criar_regra(
        client,
        kind="institution",
        pattern="Pix recebido",
        type="transfer",
        transferKind="resgate",
        accountId="acc-origem",
        toAccountId="acc-origem",
        applyNow=True,
    )
    assert resposta.status_code == 201, resposta.text
    assert resposta.json()["applied"] == 1

    linha = client.get("/api/transactions/t-pix").json()
    assert linha["type"] == "transfer"
    assert "resgate" in linha["tags"]
    # O credito de +100 sai e o par identico nao soma nada: a conta volta ao zero.
    assert _saldo(db_session, "acc-origem") == 0


def test_importacao_com_regra_completa_nasce_concluida(
    client: TestClient, db_session: Session
) -> None:
    """A permanencia vale de verdade: o importado ja' entra `conciliado` (§44)."""
    _seed(db_session)
    _seed_contas(db_session)
    assert _criar_regra(client, applyNow=False).status_code == 201

    linha = criar_lancamento(
        db_session,
        {
            "type": "expense",
            "description": "Uber do Brasil",
            "amount": 30,
            "date": "2026-09-01",
            "accountId": "acc-origem",
            "counterparties": [{"kind": "merchant", "name": "Uber do Brasil"}],
        },
        source="openfinance",
        workspace_id="w1",
        contexto=carregar_contexto(db_session, user_id=None, workspace_id="w1"),
    )

    assert linha.categorySource == "rule"
    assert linha.conciliationStage == "concluido"
    assert linha.reconciled is True
# 🧪 [FIM: TESTE - REGRA DE RESGATE COM SEMANTICA]
# 🧪 [FIM: TESTE - CATEGORY_RULES]

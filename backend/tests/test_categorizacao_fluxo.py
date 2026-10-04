# 🧪 [INÍCIO: TESTE - CATEGORIZACAO_FLUXO]
"""Decisão de categoria NA ORIGEM (§M9/D1-D6) — coleta → fluxo → categorização.

Cobre as duas quebras da auditoria de ponta a ponta:

1. a decisão declarada na origem (`manual`/`system`) **não** é reclassificada pelo fluxo;
2. `system` é não sobrescritível na regra retroativa (e no reprocessamento).

E prova o que NÃO pode quebrar: o importado (sem decisão) **continua** sendo categorizado pela
cadeia quando casa uma REGRA; sem regra nem palavra-chave, ele entra SEM CATEGORIA (§64) — o chute
final ("primeira do tipo") deixou de existir, para o lançamento aparecer no filtro "Não categorizadas".
"""
from __future__ import annotations

from fastapi.testclient import TestClient

_CATEGORIAS = (("cat1", "Transporte"), ("cat2", "Alimentação"), ("cat3", "Folha de pagamento"))


# 🧪 [INÍCIO: TESTE - PREPARAR]
def _preparar(client: TestClient) -> None:
    client.post("/api/workspaces", json={"id": "w1", "name": "Pessoal", "type": "personal"})
    for cid, nome in _CATEGORIAS:
        resposta = client.post(
            "/api/categories",
            json={"id": cid, "name": nome, "type": "expense", "subcategories": []},
        )
        assert resposta.status_code in (200, 201), resposta.text
# 🧪 [FIM: TESTE - PREPARAR]


# 🧪 [INÍCIO: TESTE - REGRA]
def _regra(client: TestClient, **campos: object) -> dict:
    payload: dict[str, object] = {
        "kind": "merchant",
        "pattern": "Uber do Brasil",
        "categoryId": "cat1",
        "type": "expense",
    }
    payload.update(campos)
    resposta = client.post("/api/categoryRules", json=payload)
    assert resposta.status_code in (200, 201), resposta.text
    return resposta.json()
# 🧪 [FIM: TESTE - REGRA]


# 🧪 [INÍCIO: TESTE - LANCAMENTO]
def _lancamento(client: TestClient, **campos: object) -> dict:
    payload: dict[str, object] = {
        "workspaceId": "w1",
        "type": "expense",
        "description": "Uber do Brasil",
        "amount": 30,
        "date": "2026-07-01",
        "accountId": "acc1",
        "status": "paid",
        "tags": [],
    }
    payload.update(campos)
    resposta = client.post("/api/transactions", json=payload)
    assert resposta.status_code == 201, resposta.text
    return resposta.json()
# 🧪 [FIM: TESTE - LANCAMENTO]


# 🧪 [INÍCIO: TESTE - POR ID]
def _por_id(client: TestClient, identificador: str) -> dict:
    linhas = client.get("/api/transactions?workspaceId=w1").json()
    return next(linha for linha in linhas if linha["id"] == identificador)
# 🧪 [FIM: TESTE - POR ID]


# 🧪 [INÍCIO: TESTE - CATEGORIA PRESENTE SEM SOURCE VIRA MANU]
def test_categoria_presente_sem_source_vira_manual_e_nao_e_reclassificada(client: TestClient) -> None:
    """A TRAVA (§D3): categoria presente = decisão. Mesmo sem rótulo, a escolha é do usuário."""
    _preparar(client)
    _regra(client)  # "Uber do Brasil" -> cat1

    # Payload "antigo" do frontend: categoria escolhida, sem `categorySource`.
    criado = _lancamento(client, categoryId="cat2")
    assert criado["categoryId"] == "cat2"
    assert criado["categorySource"] == "manual"
# 🧪 [FIM: TESTE - CATEGORIA PRESENTE SEM SOURCE VIRA MANU]


# 🧪 [INÍCIO: TESTE - DECISAO MANUAL EXPLICITA E PRESERVADA]
def test_decisao_manual_explicita_e_preservada(client: TestClient) -> None:
    _preparar(client)
    _regra(client)
    criado = _lancamento(client, categoryId="cat2", categorySource="manual")
    assert criado["categoryId"] == "cat2"
    assert criado["categorySource"] == "manual"
# 🧪 [FIM: TESTE - DECISAO MANUAL EXPLICITA E PRESERVADA]


# 🧪 [INÍCIO: TESTE - DECISAO DE SISTEMA E PRESERVADA]
def test_decisao_de_sistema_e_preservada(client: TestClient) -> None:
    """Folha/estoque/lucros/recebíveis: a categoria de SISTEMA é intocável (§D1/D4)."""
    _preparar(client)
    _regra(client)
    criado = _lancamento(
        client,
        source="payroll",
        categoryId="cat3",
        categorySource="system",
    )
    assert criado["categoryId"] == "cat3"
    assert criado["categorySource"] == "system"
# 🧪 [FIM: TESTE - DECISAO DE SISTEMA E PRESERVADA]


# 🧪 [INÍCIO: TESTE - IMPORTADO SEM DECISAO CONTINUA SENDO CA]
def test_importado_sem_decisao_continua_sendo_categorizado(client: TestClient) -> None:
    """O que NÃO pode quebrar: quem chega sem decisão passa pela cadeia normalmente."""
    _preparar(client)
    _regra(client)

    # O que o provedor manda: fator estruturado (`merchant`).
    do_provedor = _lancamento(
        client,
        source="openfinance",
        counterparties=[{"kind": "merchant", "name": "Uber do Brasil"}],
    )
    assert do_provedor["categoryId"] == "cat1"
    assert do_provedor["categorySource"] == "rule"

    # RELAÇÃO molde ⇄ manual: sem fator estruturado, o construtor canônico cria
    # `{kind:'unknown', name: descrição}` — e a MESMA regra casa (o `unknown` é aceito por regra
    # de `merchant`, §categorization.categoria_por_regra).
    do_arquivo = _lancamento(client, source="ofx")
    assert do_arquivo["categoryId"] == "cat1"
    assert do_arquivo["categorySource"] == "rule"
# 🧪 [FIM: TESTE - IMPORTADO SEM DECISAO CONTINUA SENDO CA]


# 🧪 [INÍCIO: TESTE - IMPORTADO SEM REGRA FICA SEM CATEGORIA]
def test_importado_sem_regra_nem_palavra_fica_sem_categoria(client: TestClient) -> None:
    """§64: o chute final ("primeira do tipo") deixou de categorizar — sem regra/palavra, fica VAZIO.

    E' o que deixa o lançamento de fora visível no filtro "Não categorizadas" da tela de Transações
    para o usuário ensinar uma REGRA PERMANENTE (§45). Origem INTERNA (manual) não muda: lá a
    categoria é escolhida pelo usuário.
    """
    _preparar(client)
    criado = _lancamento(
        client,
        source="ofx",
        description="Estabelecimento XPTO sem palavra-chave 12345",
    )
    assert criado["categoryId"] == ""
    assert criado["categorySource"] == ""
# 🧪 [FIM: TESTE - IMPORTADO SEM REGRA FICA SEM CATEGORIA]


# 🧪 [INÍCIO: TESTE - REGRA RETROATIVA NAO SOBRESCREVE MANUAL]
def test_regra_retroativa_nao_sobrescreve_manual_nem_system(client: TestClient) -> None:
    """Criar a regra com `applyNow` reclassifica o AUTOMÁTICO — nunca a decisão já tomada."""
    _preparar(client)
    manual = _lancamento(client, categoryId="cat2", categorySource="manual")
    sistema = _lancamento(client, source="payroll", categoryId="cat3", categorySource="system")
    automatico = _lancamento(client, source="openfinance", categoryId="cat2", categorySource="keyword")

    _regra(client, applyNow=True)  # "Uber do Brasil" -> cat1

    assert _por_id(client, manual["id"])["categoryId"] == "cat2"
    assert _por_id(client, sistema["id"])["categoryId"] == "cat3"
    assert _por_id(client, automatico["id"])["categoryId"] == "cat1"
# 🧪 [FIM: TESTE - REGRA RETROATIVA NAO SOBRESCREVE MANUAL]


# 🧪 [INÍCIO: TESTE - REPROCESSAR NAO TOCA DECISOES DE MANUAL]
def test_reprocessar_nao_toca_decisoes_de_manual_e_system(client: TestClient) -> None:
    """O mesmo vale no "Reprocessar lançamentos" (§D4)."""
    _preparar(client)
    manual = _lancamento(client, categoryId="cat2", categorySource="manual")
    sistema = _lancamento(client, source="payroll", categoryId="cat3", categorySource="system")
    automatico = _lancamento(client, source="openfinance", categoryId="cat2", categorySource="keyword")
    _regra(client, applyNow=False)  # regra criada SEM reaplicar — quem reaplica é o reprocessamento

    resposta = client.post("/api/maintenance/reprocess", json={"workspaceId": "w1"})
    assert resposta.status_code == 200, resposta.text

    assert _por_id(client, manual["id"])["categoryId"] == "cat2"
    assert _por_id(client, sistema["id"])["categoryId"] == "cat3"
    assert _por_id(client, automatico["id"])["categoryId"] == "cat1"
# 🧪 [FIM: TESTE - REPROCESSAR NAO TOCA DECISOES DE MANUAL]


# 🧪 [INÍCIO: TESTE - EDITAR TITULO]
def _editar_titulo(client: TestClient, identificador: str, titulo: str) -> dict:
    """Edita SÓ o título (§50 permite) — isso liga `userEdited` sem mexer na categoria."""
    resposta = client.put(f"/api/transactions/{identificador}", json={"description": titulo})
    assert resposta.status_code == 200, resposta.text
    return resposta.json()
# 🧪 [FIM: TESTE - EDITAR TITULO]


# 🧪 [INÍCIO: TESTE - REGRA RETROATIVA PULA O EDITADO E RECLA]
def test_regra_retroativa_pula_o_editado_e_reclassifica_o_resto(client: TestClient) -> None:
    """§50: o que o usuário ASSUMIU vence a regra; o resto continua sendo reclassificado.

    O lançamento editado é IGNORADO (e contado), e o irmão — nunca tocado — é reclassificado.
    """
    _preparar(client)
    editado = _lancamento(client, source="openfinance", categoryId="cat2", categorySource="keyword")
    intocado = _lancamento(client, source="openfinance", categoryId="cat2", categorySource="keyword")

    assumido = _editar_titulo(client, editado["id"], "Uber do Brasil — cliente X")
    assert assumido["userEdited"] is True
    assert assumido["categorySource"] == "keyword"  # editar o título NÃO é decidir a categoria
    # A contraparte continua a mesma: a regra alcançaria este lançamento.
    assert assumido["counterparties"][0]["name"] == "Uber do Brasil"

    resposta = _regra(client, applyNow=True)
    assert resposta["applied"] == 1
    assert resposta["ignored"] == 1

    assert _por_id(client, editado["id"])["categoryId"] == "cat2"  # respeitado
    assert _por_id(client, intocado["id"])["categoryId"] == "cat1"  # reclassificado
# 🧪 [FIM: TESTE - REGRA RETROATIVA PULA O EDITADO E RECLA]


# 🧪 [INÍCIO: TESTE - REPROCESSAR PULA O ASSUMIDO E RECLASSIF]
def test_reprocessar_pula_o_assumido_e_reclassifica_o_resto(client: TestClient) -> None:
    """Mesmo critério no "Reprocessar": `userEdited` vence, e os antigos (`False`) são elegíveis."""
    _preparar(client)
    editado = _lancamento(client, source="openfinance", categoryId="cat2", categorySource="keyword")
    antigo = _lancamento(client, source="openfinance", categoryId="cat2", categorySource="keyword")
    _editar_titulo(client, editado["id"], "Uber do Brasil — cliente Y")
    _regra(client, applyNow=False)  # quem reaplica é o reprocessamento

    resposta = client.post("/api/maintenance/reprocess", json={"workspaceId": "w1"})
    assert resposta.status_code == 200, resposta.text
    corpo = resposta.json()
    assert corpo["recategorizados"] == 1
    assert corpo["ignorados"] == 1

    assert _por_id(client, editado["id"])["categoryId"] == "cat2"
    # `userEdited` é NOT NULL com default False (migração) → o "antigo" é elegível, como o usuário quer.
    assert _por_id(client, antigo["id"])["categoryId"] == "cat1"
# 🧪 [FIM: TESTE - REPROCESSAR PULA O ASSUMIDO E RECLASSIF]
# 🧪 [FIM: TESTE - CATEGORIZACAO_FLUXO]

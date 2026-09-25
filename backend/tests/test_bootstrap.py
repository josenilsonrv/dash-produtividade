# 🧪 [INÍCIO: TESTE - BOOTSTRAP]
"""Testes do bootstrap de primeiro acesso (`POST /api/bootstrap`).

Contexto: enquanto o login não existia, os dados viviam sem `userId`. Com o filtro por
dono ligado, esse acervo (incluindo os dados de demonstração) ficaria invisível e o app
abriria VAZIO no primeiro login.

O que estes testes garantem: o primeiro acesso adota o que está sem dono, **não rouba**
nada de outro usuário, é idempotente e é recusado para chamada anônima em produção.
"""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from backend.app.config import settings


# 🧪 [INÍCIO: TESTE - SEM DONO]
def _sem_dono(client: TestClient) -> None:
    """Cria dados como o app fazia antes do login: sem `X-User-Id` (dono NULL)."""
    client.post("/api/workspaces", json={"id": "wAntigo", "name": "Antigo", "type": "personal"})
    client.post("/api/accounts", json={"id": "accAntiga", "workspaceId": "wAntigo", "name": "Conta"})
    client.post("/api/categories", json={"id": "catAntiga", "name": "Moradia", "type": "expense"})
# 🧪 [FIM: TESTE - SEM DONO]


# 🧪 [INÍCIO: TESTE - TEST BOOTSTRAP ADOTA OS DADOS SEM DONO]
def test_bootstrap_adota_os_dados_sem_dono(client: TestClient) -> None:
    _sem_dono(client)

    # Antes: o acervo existe, mas o usuário autenticado não enxerga nada.
    assert client.get("/api/workspaces", headers={"X-User-Id": "user-a"}).json() == []

    reivindicados = client.post("/api/bootstrap", headers={"X-User-Id": "user-a"}).json()

    assert reivindicados["workspaces"] == 1
    assert reivindicados["categories"] == 1
    # Contas herdam o dono do workspace, então não aparecem na contagem — mas ficam visíveis.
    assert client.get("/api/workspaces", headers={"X-User-Id": "user-a"}).json()[0]["id"] == "wAntigo"
    assert client.get("/api/accounts", headers={"X-User-Id": "user-a"}).json()[0]["id"] == "accAntiga"
    assert client.get("/api/categories", headers={"X-User-Id": "user-a"}).json()[0]["id"] == "catAntiga"
# 🧪 [FIM: TESTE - TEST BOOTSTRAP ADOTA OS DADOS SEM DONO]


# 🧪 [INÍCIO: TESTE - TEST BOOTSTRAP NAO ROUBA DADOS DE OUTRO USUA]
def test_bootstrap_nao_rouba_dados_de_outro_usuario(client: TestClient) -> None:
    client.post(
        "/api/workspaces",
        json={"id": "wB", "name": "Do B", "type": "personal"},
        headers={"X-User-Id": "user-b"},
    )
    _sem_dono(client)

    reivindicados = client.post("/api/bootstrap", headers={"X-User-Id": "user-a"}).json()

    assert reivindicados.get("workspaces") == 1  # só o sem dono
    do_b = client.get("/api/workspaces", headers={"X-User-Id": "user-b"}).json()
    assert [w["id"] for w in do_b] == ["wB"]
    meus = client.get("/api/workspaces", headers={"X-User-Id": "user-a"}).json()
    assert [w["id"] for w in meus] == ["wAntigo"]
# 🧪 [FIM: TESTE - TEST BOOTSTRAP NAO ROUBA DADOS DE OUTRO USUA]


# 🧪 [INÍCIO: TESTE - TEST BOOTSTRAP E IDEMPOTENTE]
def test_bootstrap_e_idempotente(client: TestClient) -> None:
    _sem_dono(client)

    assert client.post("/api/bootstrap", headers={"X-User-Id": "user-a"}).json() != {}

    # Segunda chamada: o usuário já tem workspace, então nada é reivindicado de novo.
    assert client.post("/api/bootstrap", headers={"X-User-Id": "user-a"}).json() == {}
# 🧪 [FIM: TESTE - TEST BOOTSTRAP E IDEMPOTENTE]


# 🧪 [INÍCIO: TESTE - TEST BOOTSTRAP NAO MEXE EM QUEM JA TEM DADOS]
def test_bootstrap_nao_mexe_em_quem_ja_tem_dados(client: TestClient) -> None:
    """Quem já tem workspace próprio não recebe o acervo sem dono (não mistura contas)."""
    client.post(
        "/api/workspaces",
        json={"id": "wMeu", "name": "Meu", "type": "personal"},
        headers={"X-User-Id": "user-a"},
    )
    _sem_dono(client)

    assert client.post("/api/bootstrap", headers={"X-User-Id": "user-a"}).json() == {}

    meus = client.get("/api/workspaces", headers={"X-User-Id": "user-a"}).json()
    assert [w["id"] for w in meus] == ["wMeu"]
# 🧪 [FIM: TESTE - TEST BOOTSTRAP NAO MEXE EM QUEM JA TEM DADOS]


# 🧪 [INÍCIO: TESTE - TEST BOOTSTRAP RECUSA ANONIMO EM PRODUCAO]
def test_bootstrap_recusa_anonimo_em_producao(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "app_env", "production")
    _sem_dono(client)

    response = client.post("/api/bootstrap")

    assert response.status_code == 401, response.text
    assert client.get("/api/workspaces").json() != []  # nada foi reivindicado
# 🧪 [FIM: TESTE - TEST BOOTSTRAP RECUSA ANONIMO EM PRODUCAO]


# 🧪 [INÍCIO: TESTE - TEST BOOTSTRAP CRIA WORKSPACE COM O NOME DO ]
def test_bootstrap_cria_workspace_com_o_nome_do_usuario(client: TestClient) -> None:
    """Banco novo (sem seed): em vez de abrir sem workspace, cria um com o nome do login.

    Sem isso o usuário ficava sem nenhum workspace, e toda escrita — que carrega
    `workspaceId` — era recusada com 403 ("Workspace nao pertence ao usuario.").
    """
    reivindicados = client.post(
        "/api/bootstrap",
        headers={"X-User-Id": "user-a", "X-User-Name": "Maria Silva"},
    ).json()

    assert reivindicados["workspaces"] == 1
    assert reivindicados["categories"] == 13  # conjunto padrao de receitas e despesas
    workspaces = client.get("/api/workspaces", headers={"X-User-Id": "user-a"}).json()
    assert len(workspaces) == 1
    assert workspaces[0]["name"] == "Maria Silva"
    assert workspaces[0]["type"] == "personal"
# 🧪 [FIM: TESTE - TEST BOOTSTRAP CRIA WORKSPACE COM O NOME DO ]


# 🧪 [INÍCIO: TESTE - TEST BOOTSTRAP SEM NOME USA PESSOAL]
def test_bootstrap_sem_nome_usa_pessoal(client: TestClient) -> None:
    """Login sem nome no perfil (ex.: e-mail/senha) ainda ganha um workspace utilizável."""
    client.post("/api/bootstrap", headers={"X-User-Id": "user-a"})

    workspaces = client.get("/api/workspaces", headers={"X-User-Id": "user-a"}).json()

    assert [workspace["name"] for workspace in workspaces] == ["Pessoal"]
# 🧪 [FIM: TESTE - TEST BOOTSTRAP SEM NOME USA PESSOAL]


# 🧪 [INÍCIO: TESTE - TEST WORKSPACE CRIADO NO BOOTSTRAP ACEITA ES]
def test_workspace_criado_no_bootstrap_aceita_escrita(client: TestClient) -> None:
    """O workspace criado é de verdade: uma escrita com esse `workspaceId` não recebe 403."""
    client.post("/api/bootstrap", headers={"X-User-Id": "user-a", "X-User-Name": "Maria"})
    workspace_id = client.get("/api/workspaces", headers={"X-User-Id": "user-a"}).json()[0]["id"]

    resposta = client.post(
        "/api/accounts",
        json={"id": "accNova", "workspaceId": workspace_id, "name": "Conta"},
        headers={"X-User-Id": "user-a"},
    )

    assert resposta.status_code == 201, resposta.text


# ============ Categorias padrao (ponto de partida, editaveis) ============
# 🧪 [FIM: TESTE - TEST WORKSPACE CRIADO NO BOOTSTRAP ACEITA ES]


# 🧪 [INÍCIO: TESTE - TEST BOOTSTRAP CRIA CATEGORIAS PADRAO]
def test_bootstrap_cria_categorias_padrao(client: TestClient) -> None:
    """Conta nova sem nenhuma categoria ganha o conjunto de receitas e despesas.

    Sem isso toda importacao (extrato ou Open Finance) entrava sem classificacao — era o que
    acontecia na conta recem-criada, com o banco de categorias vazio.
    """
    reivindicados = client.post("/api/bootstrap", headers={"X-User-Id": "user-a"}).json()

    assert reivindicados["categories"] == 13
    categorias = client.get("/api/categories", headers={"X-User-Id": "user-a"}).json()
    nomes = [categoria["name"] for categoria in categorias]
    assert "Moradia" in nomes
    assert "Alimentação" in nomes
    assert "Salário" in nomes
    assert any(categoria["type"] == "income" for categoria in categorias)
    assert any(categoria["type"] == "expense" for categoria in categorias)
    assert all(categoria["icon"] for categoria in categorias)
    assert any(categoria["subcategories"] for categoria in categorias)
# 🧪 [FIM: TESTE - TEST BOOTSTRAP CRIA CATEGORIAS PADRAO]


# 🧪 [INÍCIO: TESTE - TEST BOOTSTRAP NAO DUPLICA CATEGORIAS]
def test_bootstrap_nao_duplica_categorias(client: TestClient) -> None:
    client.post("/api/bootstrap", headers={"X-User-Id": "user-a"})
    client.post("/api/bootstrap", headers={"X-User-Id": "user-a"})

    categorias = client.get("/api/categories", headers={"X-User-Id": "user-a"}).json()
    assert len(categorias) == 13
# 🧪 [FIM: TESTE - TEST BOOTSTRAP NAO DUPLICA CATEGORIAS]


# 🧪 [INÍCIO: TESTE - TEST CATEGORIA PADRAO EXCLUIDA NAO VOLTA]
def test_categoria_padrao_excluida_nao_volta(client: TestClient) -> None:
    """As padrao sao um PONTO DE PARTIDA: renomear/excluir e para sempre.

    O bootstrap so age no primeiro acesso (quando o usuario ainda nao tem workspace), entao
    apagar uma categoria nao pode fazer ela reaparecer no proximo login.
    """
    client.post("/api/bootstrap", headers={"X-User-Id": "user-a"})
    categoria = client.get("/api/categories", headers={"X-User-Id": "user-a"}).json()[0]

    removida = client.delete(
        f"/api/categories/{categoria['id']}", headers={"X-User-Id": "user-a"}
    )
    assert removida.status_code in (200, 204), removida.text

    client.post("/api/bootstrap", headers={"X-User-Id": "user-a"})

    restantes = client.get("/api/categories", headers={"X-User-Id": "user-a"}).json()
    assert len(restantes) == 12
    assert categoria["id"] not in [item["id"] for item in restantes]
# 🧪 [FIM: TESTE - TEST CATEGORIA PADRAO EXCLUIDA NAO VOLTA]


# 🧪 [INÍCIO: TESTE - TEST BOOTSTRAP PRESERVA CATEGORIAS DO USUARI]
def test_bootstrap_preserva_categorias_do_usuario(client: TestClient) -> None:
    """Quem ja tem categorias proprias nao recebe as padrao (nao mistura acervos)."""
    client.post(
        "/api/categories",
        json={"id": "catMinha", "name": "Minha", "type": "expense", "subcategories": []},
        headers={"X-User-Id": "user-a"},
    )

    client.post("/api/bootstrap", headers={"X-User-Id": "user-a"})

    categorias = client.get("/api/categories", headers={"X-User-Id": "user-a"}).json()
    assert [item["id"] for item in categorias] == ["catMinha"]


# ============ restaurar as configuracoes padrao ============
# 🧪 [FIM: TESTE - TEST BOOTSTRAP PRESERVA CATEGORIAS DO USUARI]


# 🧪 [INÍCIO: TESTE - TEST RESTAURAR PADROES RECRIA O CONJUNTO]
def test_restaurar_padroes_recria_o_conjunto(client: TestClient) -> None:
    """Saida para o caso "apaguei tudo e fiquei sem categoria".

    O bootstrap so age no primeiro acesso (ele SAI antes quando ja existe workspace), entao
    depois de apagar todas as categorias o usuario ficava sem nenhuma e sem caminho de volta.
    """
    cabecalhos = {"X-User-Id": "user-a"}
    client.post("/api/bootstrap", headers=cabecalhos)
    for categoria in client.get("/api/categories", headers=cabecalhos).json():
        client.delete(f"/api/categories/{categoria['id']}", headers=cabecalhos)
    assert client.get("/api/categories", headers=cabecalhos).json() == []

    resposta = client.post("/api/bootstrap/defaults", headers=cabecalhos).json()

    assert resposta["categories"] == 13
    assert len(client.get("/api/categories", headers=cabecalhos).json()) == 13
# 🧪 [FIM: TESTE - TEST RESTAURAR PADROES RECRIA O CONJUNTO]


# 🧪 [INÍCIO: TESTE - TEST RESTAURAR PADROES RECRIA CONTAS E METAS]
def test_restaurar_padroes_recria_contas_e_metas(client: TestClient) -> None:
    """A volta inclui contas e METAS (nao so categorias) — e com valores ZERADOS.

    So a ESTRUTURA vem do padrao: saldo de conta e progresso de meta sao do usuario, e o app
    nunca inventa dinheiro.
    """
    cabecalhos = {"X-User-Id": "user-a"}
    client.post("/api/bootstrap", headers=cabecalhos)
    assert client.get("/api/accounts", headers=cabecalhos).json() == []
    assert client.get("/api/goals", headers=cabecalhos).json() == []

    resposta = client.post("/api/bootstrap/defaults", headers=cabecalhos).json()

    assert resposta["accounts"] == 4
    assert resposta["goals"] == 3

    contas = client.get("/api/accounts", headers=cabecalhos).json()
    metas = client.get("/api/goals", headers=cabecalhos).json()

    assert sorted(conta["name"] for conta in contas) == [
        "Carteira",
        "Conta Corrente",
        "Conta Poupança",
        "Investimentos",
    ]
    assert all(conta["balance"] == 0 for conta in contas)
    assert all(meta["currentAmount"] == 0 for meta in metas)
    assert all(meta["deadline"] == "" for meta in metas)

    # A meta padrao aponta para a conta padrao de mesmo nome (Reserva -> Conta Poupança).
    nome_por_id = {conta["id"]: conta["name"] for conta in contas}
    reserva = next(meta for meta in metas if meta["name"] == "Reserva de Emergência")
    assert nome_por_id[reserva["accountId"]] == "Conta Poupança"

    # Idempotente: a segunda passada nao duplica conta nem meta.
    assert client.post("/api/bootstrap/defaults", headers=cabecalhos).json() == {}
# 🧪 [FIM: TESTE - TEST RESTAURAR PADROES RECRIA CONTAS E METAS]


# 🧪 [INÍCIO: TESTE - TEST RESTAURAR PADROES RESPEITA CONTA E META]
def test_restaurar_padroes_respeita_conta_e_meta_renomeadas(client: TestClient) -> None:
    """Compara por NOME tambem em contas/metas: renomear nao faz o padrao voltar por cima."""
    cabecalhos = {"X-User-Id": "user-a"}
    client.post("/api/bootstrap", headers=cabecalhos)
    client.post("/api/bootstrap/defaults", headers=cabecalhos)

    conta = client.get("/api/accounts", headers=cabecalhos).json()[0]
    meta = client.get("/api/goals", headers=cabecalhos).json()[0]
    client.put(f"/api/accounts/{conta['id']}", json={"name": "Minha conta"}, headers=cabecalhos)
    client.put(f"/api/goals/{meta['id']}", json={"name": "Minha meta"}, headers=cabecalhos)

    resposta = client.post("/api/bootstrap/defaults", headers=cabecalhos).json()

    assert resposta["accounts"] == 1
    assert resposta["goals"] == 1

    nomes_contas = [item["name"] for item in client.get("/api/accounts", headers=cabecalhos).json()]
    nomes_metas = [item["name"] for item in client.get("/api/goals", headers=cabecalhos).json()]
    assert "Minha conta" in nomes_contas
    assert "Conta Corrente" in nomes_contas  # a que ficou sem equivalente voltou
    assert "Minha meta" in nomes_metas
    assert "Reserva de Emergência" in nomes_metas
# 🧪 [FIM: TESTE - TEST RESTAURAR PADROES RESPEITA CONTA E META]


# 🧪 [INÍCIO: TESTE - TEST RESTAURAR PADROES CRIA WORKSPACE PARA Q]
def test_restaurar_padroes_cria_workspace_para_quem_ficou_sem(client: TestClient) -> None:
    """Depois do "Excluir tudo" o usuario fica sem workspace — e sem ele nada pode ser gravado."""
    resposta = client.post("/api/bootstrap/defaults", headers={"X-User-Id": "user-novo"}).json()

    assert resposta["workspaces"] == 1
    assert resposta["categories"] == 13
    assert client.get("/api/workspaces", headers={"X-User-Id": "user-novo"}).json() != []
# 🧪 [FIM: TESTE - TEST RESTAURAR PADROES CRIA WORKSPACE PARA Q]


# 🧪 [INÍCIO: TESTE - TEST RESTAURAR PADROES GARANTE DADOS DE REFE]
def test_restaurar_padroes_garante_dados_de_referencia_e_nao_duplica(
    client: TestClient,
) -> None:
    """Instituicoes sao globais e nao existem com `SEED_DEMO_DATA=false`; e idempotente."""
    cabecalhos = {"X-User-Id": "user-a"}

    primeira = client.post("/api/bootstrap/defaults", headers=cabecalhos).json()
    assert primeira["institutions"] == 10

    # Nada novo na segunda vez (nem categoria duplicada, nem instituicao repetida).
    assert client.post("/api/bootstrap/defaults", headers=cabecalhos).json() == {}
# 🧪 [FIM: TESTE - TEST RESTAURAR PADROES GARANTE DADOS DE REFE]


# 🧪 [INÍCIO: TESTE - TEST RESTAURAR PADROES RESPEITA CATEGORIA RE]
def test_restaurar_padroes_respeita_categoria_renomeada(client: TestClient) -> None:
    """Compara por NOME: renomear uma categoria nao faz a padrao voltar por cima."""
    cabecalhos = {"X-User-Id": "user-a"}
    client.post("/api/bootstrap", headers=cabecalhos)
    alvo = client.get("/api/categories", headers=cabecalhos).json()[0]
    client.put(
        f"/api/categories/{alvo['id']}",
        json={"name": "Meu nome"},
        headers=cabecalhos,
    )

    resposta = client.post("/api/bootstrap/defaults", headers=cabecalhos).json()

    # Só a que ficou sem nome equivalente volta (a renomeada nao corresponde mais).
    nomes = [item["name"] for item in client.get("/api/categories", headers=cabecalhos).json()]
    assert "Meu nome" in nomes
    assert resposta["categories"] == 1
# 🧪 [FIM: TESTE - TEST RESTAURAR PADROES RESPEITA CATEGORIA RE]


# 🧪 [INÍCIO: TESTE - TEST RESTAURAR PADROES EXIGE DONO]
def test_restaurar_padroes_exige_dono(client: TestClient) -> None:
    """Sem usuario (chamada anonima em desenvolvimento) nao inventa dado para ninguem."""
    assert client.post("/api/bootstrap/defaults").json() == {}
# 🧪 [FIM: TESTE - TEST RESTAURAR PADROES EXIGE DONO]


# 🧪 [INÍCIO: TESTE - TEST CAMINHO ANTIGO CONTINUA VALENDO]
def test_caminho_antigo_continua_valendo(client: TestClient) -> None:
    """Alias mantido para um frontend que ainda esteja em cache chamando o nome anterior."""
    resposta = client.post("/api/bootstrap/categories", headers={"X-User-Id": "user-b"}).json()

    assert resposta["categories"] == 13
# 🧪 [FIM: TESTE - TEST CAMINHO ANTIGO CONTINUA VALENDO]
# 🧪 [FIM: TESTE - BOOTSTRAP]

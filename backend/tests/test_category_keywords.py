# 🧪 [INÍCIO: TESTE - CATEGORY_KEYWORDS]
"""Dicionario de palavras-chave como DADO (§P12).

Prova que a semente e a UNIAO das duas listas que existiam no codigo, que ela e ordenada
(a ordem E a prioridade) e que o casamento respeita `priority`, `type` e `active` — alem de a
API servir a lista pelo CRUD generico.
"""
from __future__ import annotations

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from backend.app.domain import naming
from backend.app.domain.seed import (
    SEED_CATEGORY_KEYWORDS,
    SEED_KEYWORD_GROUPS,
    category_keyword_rows,
)
from backend.app.models import CategoryKeyword

CATEGORIAS = [
    {"id": "c_ali", "name": "Alimentação", "categoryKey": "alimentacao", "type": "expense"},
    {"id": "c_comp", "name": "Compras", "categoryKey": "compras", "type": "expense"},
    {"id": "c_trans", "name": "Transporte", "categoryKey": "transporte", "type": "expense"},
    {"id": "c_sal", "name": "Salário", "categoryKey": "salario", "type": "income"},
]


# 🧪 [INÍCIO: TESTE - TEST SEMENTE E IDEMPOTENTE E UNIAO DOS DOIS ]
def test_semente_e_idempotente_e_uniao_dos_dois_lados() -> None:
    """Ids unicos, chaves conhecidas, prioridade estritamente crescente e termos das duas listas."""
    linhas = category_keyword_rows()

    assert len(linhas) == len({linha["id"] for linha in linhas})
    chaves_validas = set(naming.CHAVE_POR_NOME.values())
    assert all(linha["categoryKey"] in chaves_validas for linha in linhas)

    prioridades = [linha["priority"] for linha in linhas]
    assert prioridades == sorted(prioridades) == list(range(1, len(linhas) + 1))

    termos = {linha["term"] for linha in linhas}
    # Um termo que so existia no servidor, um que so existia no navegador e os que divergiam.
    assert {"salario", "receita federal"} <= termos
    assert {"mercado livre", "netflix", "academia", "smart fit", "treinamento"} <= termos
    # A semente e gerada dos mesmos grupos usados na tela de referencia.
    assert sum(len(termos) for _, _, termos in SEED_KEYWORD_GROUPS) == len(linhas)
# 🧪 [FIM: TESTE - TEST SEMENTE E IDEMPOTENTE E UNIAO DOS DOIS ]


# 🧪 [INÍCIO: TESTE - TEST MERCADO LIVRE VEM ANTES DE MERCADO]
def test_mercado_livre_vem_antes_de_mercado() -> None:
    """A ordem decide: o termo especifico tem prioridade MENOR que o generico."""
    prioridade = {linha["term"]: int(linha["priority"]) for linha in SEED_CATEGORY_KEYWORDS}
    assert prioridade["mercado livre"] < prioridade["mercado"]
    assert prioridade["amazon prime"] < prioridade["amazon"]

    assert (
        naming.categoria_por_palavra_chave(
            SEED_CATEGORY_KEYWORDS, "Compra no Mercado Livre", "expense", CATEGORIAS
        )
        == "c_comp"
    )
    assert (
        naming.categoria_por_palavra_chave(
            SEED_CATEGORY_KEYWORDS, "Supermercado Pão de Açúcar", "expense", CATEGORIAS
        )
        == "c_ali"
    )
# 🧪 [FIM: TESTE - TEST MERCADO LIVRE VEM ANTES DE MERCADO]


# 🧪 [INÍCIO: TESTE - TEST TIPO LIMITA O CASAMENTO]
def test_tipo_limita_o_casamento() -> None:
    """Palavra de receita nao categoriza despesa (e vice-versa) — D5."""
    assert (
        naming.categoria_por_palavra_chave(
            SEED_CATEGORY_KEYWORDS, "Salário mensal", "income", CATEGORIAS
        )
        == "c_sal"
    )
    assert (
        naming.categoria_por_palavra_chave(
            SEED_CATEGORY_KEYWORDS, "Salário mensal", "expense", CATEGORIAS
        )
        == ""
    )
    # Casamento por PALAVRA (fronteira): "das" nao casa "vendas".
    assert (
        naming.categoria_por_palavra_chave(
            SEED_CATEGORY_KEYWORDS, "Vendas da loja", "expense", CATEGORIAS
        )
        == ""
    )
# 🧪 [FIM: TESTE - TEST TIPO LIMITA O CASAMENTO]


# 🧪 [INÍCIO: TESTE - TEST PALAVRA DESLIGADA E IGNORADA]
def test_palavra_desligada_e_ignorada() -> None:
    palavras = [linha for linha in SEED_CATEGORY_KEYWORDS if linha["term"] != "uber"]
    palavras.append(
        {
            "id": "kw_transporte_uber",
            "term": "uber",
            "categoryKey": "transporte",
            "priority": 1,
            "type": "expense",
            "active": False,
        }
    )
    assert (
        naming.categoria_por_palavra_chave(
            palavras, "Uber do Brasil", "expense", CATEGORIAS
        )
        == ""
    )
# 🧪 [FIM: TESTE - TEST PALAVRA DESLIGADA E IGNORADA]


# 🧪 [INÍCIO: TESTE - TEST GET SERVE A LISTA]
def test_get_serve_a_lista(client: TestClient) -> None:
    resposta = client.get("/api/categoryKeywords")

    assert resposta.status_code == 200
    itens = resposta.json()
    assert len(itens) == len(SEED_CATEGORY_KEYWORDS)
    # Contrato camelCase (o frontend espera `categoryKey`, nao `category_key`).
    assert {"id", "term", "categoryKey", "priority", "type", "active"} <= set(itens[0])
# 🧪 [FIM: TESTE - TEST GET SERVE A LISTA]


# 🧪 [INÍCIO: TESTE - TEST BOOTSTRAP RECRIA O DICIONARIO QUANDO VA]
def test_bootstrap_recria_o_dicionario_quando_vazio(
    client: TestClient, db_session: Session
) -> None:
    db_session.query(CategoryKeyword).delete()
    db_session.commit()

    resposta = client.post(
        "/api/bootstrap/defaults", headers={"X-User-Id": "user-dicionario"}
    ).json()

    assert resposta["categoryKeywords"] == len(SEED_CATEGORY_KEYWORDS)
    assert len(client.get("/api/categoryKeywords").json()) == len(SEED_CATEGORY_KEYWORDS)
# 🧪 [FIM: TESTE - TEST BOOTSTRAP RECRIA O DICIONARIO QUANDO VA]
# 🧪 [FIM: TESTE - CATEGORY_KEYWORDS]

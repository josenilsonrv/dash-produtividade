# 🧪 [INÍCIO: TESTE - NAMING_PARITY]
"""Paridade do dicionario servidor (Python) x navegador (TypeScript).

Mesmo padrao do `test_dedup_parity.py`: os VETORES abaixo sao a fonte dos dois lados — este
arquivo prova o comportamento no Python e `src/lib/categorizer.test.ts` prova o MESMO no
TypeScript, sobre a MESMA semente (`SEED_CATEGORY_KEYWORDS`).

A prova que interessa: a MESMA descricao produz a MESMA categoria, resolvida por `categoryKey`.
"""
from __future__ import annotations

from pathlib import Path

from backend.app.domain import naming
from backend.app.domain.categorization import LIMITE_DA_CHAVE
from backend.app.domain.seed import SEED_CATEGORY_KEYWORDS

# Categorias do usuario com a CHAVE estavel (o dicionario aponta para a chave, nunca o nome).
CATEGORIAS = [
    {"id": "c_ali", "name": "Alimentação", "categoryKey": "alimentacao", "type": "expense"},
    {"id": "c_comp", "name": "Compras", "categoryKey": "compras", "type": "expense"},
    {"id": "c_trans", "name": "Transporte", "categoryKey": "transporte", "type": "expense"},
    {"id": "c_ass", "name": "Assinaturas", "categoryKey": "assinaturas", "type": "expense"},
    {"id": "c_saude", "name": "Saúde", "categoryKey": "saude", "type": "expense"},
    {"id": "c_lazer", "name": "Lazer", "categoryKey": "lazer", "type": "expense"},
    {"id": "c_sal", "name": "Salário", "categoryKey": "salario", "type": "income"},
]


# 🧪 [INÍCIO: TESTE - CATEGORIA]
def _categoria(descricao: str, tipo: str) -> str:
    return naming.categoria_por_palavra_chave(
        SEED_CATEGORY_KEYWORDS, descricao, tipo, CATEGORIAS
    )
# 🧪 [FIM: TESTE - CATEGORIA]


# 🧪 [INÍCIO: TESTE - TEST VETORES COMPARTILHADOS COM O NAVEGADOR]
def test_vetores_compartilhados_com_o_navegador() -> None:
    """MESMOS vetores de `src/lib/categorizer.test.ts`. Onde divergia, a resposta agora e UMA."""
    assert _categoria("Mercado Livre", "expense") == "c_comp"  # antes: compras x alimentacao
    assert _categoria("MERCADO LIVRE*123", "expense") == "c_comp"
    assert _categoria("Supermercado Extra", "expense") == "c_ali"
    assert _categoria("Uber do Brasil", "expense") == "c_trans"
    assert _categoria("POSTO IPIRANGA", "expense") == "c_trans"
    assert _categoria("NETFLIX.COM", "expense") == "c_ass"  # antes: assinaturas x lazer
    assert _categoria("Academia da esquina", "expense") == "c_saude"  # antes: saude x lazer
    assert _categoria("Smart Fit", "expense") == "c_lazer"
    assert _categoria("Salário mensal", "income") == "c_sal"
# 🧪 [FIM: TESTE - TEST VETORES COMPARTILHADOS COM O NAVEGADOR]


# 🧪 [INÍCIO: TESTE - TEST VETORES SEM CASAMENTO DEVOLVEM VAZIO]
def test_vetores_sem_casamento_devolvem_vazio() -> None:
    """Sem palavra compativel a funcao pura devolve `""` (o FLUXO decide a primeira do tipo)."""
    assert _categoria("Pagamento recebido", "expense") == ""
    assert _categoria("Salário mensal", "expense") == ""  # palavra de receita na despesa
    assert _categoria("", "expense") == ""
# 🧪 [FIM: TESTE - TEST VETORES SEM CASAMENTO DEVOLVEM VAZIO]


# 🧪 [INÍCIO: TESTE - TEST NORMALIZACAO IGUAL A DO NAVEGADOR]
def test_normalizacao_igual_a_do_navegador() -> None:
    """Acentos/pontuacao/caixa nao mudam o resultado (mesma forma canonica dos dois lados)."""
    assert _categoria("Pão de Açúcar", "expense") == _categoria("PAO DE ACUCAR", "expense")
    assert _categoria("Uber", "expense") == _categoria("UBER!!!", "expense")
# 🧪 [FIM: TESTE - TEST NORMALIZACAO IGUAL A DO NAVEGADOR]


# 🧪 [INÍCIO: TESTE - TEST TETO DA PALAVRA DA REGRA IGUAL NOS DOIS]
def test_teto_da_palavra_da_regra_igual_nos_dois_lados() -> None:
    """O teto da chave da regra e o MESMO numero no servidor e no navegador.

    Sem isso a tela aceitaria uma palavra que o servidor recusa (ou, pior, uma que nunca casaria
    com a legenda do provedor). O teto e o do PROPRIO dado comparado.
    """
    assert LIMITE_DA_CHAVE == naming.LIMITE_DA_DESCRICAO
    fonte = Path(__file__).resolve().parents[2] / "src" / "lib" / "categorizer.ts"
    texto = fonte.read_text(encoding="utf-8")
    assert f"export const LIMITE_DA_CHAVE = {LIMITE_DA_CHAVE}" in texto
# 🧪 [FIM: TESTE - TEST TETO DA PALAVRA DA REGRA IGUAL NOS DOIS]

# 🧪 [FIM: TESTE - NAMING_PARITY]

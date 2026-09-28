# 🧪 [INÍCIO: TESTE - SYSTEM_CATEGORIES]
"""§R1: categorias de SISTEMA (Estoque e Folha de pagamento).

Nao se confundem com as do usuario (mesmo nome nao basta) e nao se duplicam: a identidade e a
chave estavel (`categoryKey`) + o dono.
"""
from __future__ import annotations

from sqlalchemy.orm import Session

from backend.app.domain.system_categories import (
    CHAVE_ESTOQUE,
    CHAVE_FOLHA,
    CHAVE_SALDO_INICIAL,
    garantir_categoria_estoque,
    garantir_categoria_folha,
    garantir_categoria_saldo_inicial,
    garantir_categoria_sistema,
)
from backend.app.models import Category


# 🧪 [INÍCIO: TESTE - CRIA NA PRIMEIRA CHAMADA E DEVOLVE A ME]
def test_cria_na_primeira_chamada_e_devolve_a_mesma_na_segunda(db_session: Session) -> None:
    """Idempotente: a segunda chamada nao cria uma segunda categoria."""
    primeira = garantir_categoria_estoque(db_session, user_id=None)
    db_session.commit()
    segunda = garantir_categoria_estoque(db_session, user_id=None)

    assert primeira.id == segunda.id
    assert primeira.categoryKey == CHAVE_ESTOQUE
    assert primeira.name == "Estoque"
    assert primeira.type == "expense"
    assert db_session.query(Category).filter(Category.categoryKey == CHAVE_ESTOQUE).count() == 1
# 🧪 [FIM: TESTE - CRIA NA PRIMEIRA CHAMADA E DEVOLVE A ME]


# 🧪 [INÍCIO: TESTE - NAO CONFUNDE COM CATEGORIA DO USUARIO D]
def test_nao_confunde_com_categoria_do_usuario_de_nome_parecido(db_session: Session) -> None:
    """Categoria do usuario chamada "Estoque" (sem chave) NAO e a de sistema."""
    do_usuario = Category(
        id="catDoUsuario",
        userId=None,
        name="Estoque",
        icon="folder",
        color="#000000",
        type="expense",
        categoryKey="",
        subcategories=[],
    )
    db_session.add(do_usuario)
    db_session.flush()

    criada = garantir_categoria_estoque(db_session, user_id=None)

    assert criada.id != "catDoUsuario"
    assert criada.categoryKey == CHAVE_ESTOQUE
    # A do usuario segue intacta.
    assert db_session.get(Category, "catDoUsuario").categoryKey == ""
# 🧪 [FIM: TESTE - NAO CONFUNDE COM CATEGORIA DO USUARIO D]


# 🧪 [INÍCIO: TESTE - USUARIOS DIFERENTES TEM CATEGORIAS DIST]
def test_usuarios_diferentes_tem_categorias_distintas(db_session: Session) -> None:
    """Categorias sao PER-USER: cada um tem a sua, com a mesma chave estavel."""
    uma = garantir_categoria_folha(db_session, user_id="u1")
    outra = garantir_categoria_folha(db_session, user_id="u2")
    db_session.commit()

    assert uma.id != outra.id
    assert uma.categoryKey == outra.categoryKey == CHAVE_FOLHA
    for user_id in ("u1", "u2"):
        assert (
            db_session.query(Category)
            .filter(Category.categoryKey == CHAVE_FOLHA, Category.userId == user_id)
            .one()
        )
# 🧪 [FIM: TESTE - USUARIOS DIFERENTES TEM CATEGORIAS DIST]


# 🧪 [INÍCIO: TESTE - CHAVE CUSTOMIZADA RESPEITA TIPO E NOME]
def test_chave_customizada_respeita_tipo_e_nome(db_session: Session) -> None:
    """A funcao generica cria com os atributos pedidos (nomes/ícones vem do chamador)."""
    categoria = garantir_categoria_sistema(
        db_session,
        user_id="u1",
        chave="minha_chave",
        nome="Minha categoria",
        tipo="income",
        icon="basket",
        color="#123456",
    )
    db_session.commit()

    assert categoria.categoryKey == "minha_chave"
    assert categoria.name == "Minha categoria"
    assert categoria.type == "income"
    assert categoria.userId == "u1"
# 🧪 [FIM: TESTE - CHAVE CUSTOMIZADA RESPEITA TIPO E NOME]


# 🧪 [INÍCIO: TESTE - SALDO INICIAL E RECEITA DE SISTEMA]
def test_saldo_inicial_e_receita_de_sistema(db_session: Session) -> None:
    """O saldo inicial deixou de ser campo da conta: e uma RECEITA na categoria de sistema."""
    categoria = garantir_categoria_saldo_inicial(db_session, user_id=None)
    db_session.commit()

    assert categoria.categoryKey == CHAVE_SALDO_INICIAL
    assert categoria.name == "Saldo inicial"
    assert categoria.type == "income"
    assert categoria.icon == "wallet"
    # Idempotente: garantir de novo devolve a MESMA (nao duplica no lancamento seguinte).
    assert garantir_categoria_saldo_inicial(db_session, user_id=None).id == categoria.id
# 🧪 [FIM: TESTE - SALDO INICIAL E RECEITA DE SISTEMA]
# 🧪 [FIM: TESTE - SYSTEM_CATEGORIES]

# 🧪 [INÍCIO: TESTE - REBAIXAR_FALLBACK]
"""§64 — rebaixamento do histórico que entrou no chute final ("primeira do tipo" / `fallback`).

O script `scripts/rebaixar-fallback.py` usa `domain/categorization.py::rebaixar_fallback_importado`:
uma vez, devolve para SEM CATEGORIA os lançamentos importados/sincronizados que só foram CHUTADOS —
para ficarem visíveis no filtro "Não categorizadas" da tela de Transações. Nunca toca decisão do
usuário/sistema (`manual`/`system`) nem o que ele editou (`userEdited`).
"""
from __future__ import annotations

from sqlalchemy.orm import Session

from backend.app.domain.categorization import rebaixar_fallback_importado
from backend.app.models import Transaction


# 🧪 [INÍCIO: TESTE - REBAIXAR FALLBACK - LINHA]
def _linha(**campos: object) -> Transaction:
    dados: dict[str, object] = {
        "id": "t1",
        "workspaceId": "w1",
        "type": "expense",
        "description": "x",
        "amount": 1,
        "date": "2026-10-02",
        "accountId": "acc1",
        "status": "paid",
        "tags": [],
        "source": "ofx",
        "categoryId": "cat2",
        "categorySource": "fallback",
    }
    dados.update(campos)
    return Transaction(**dados)
# 🧪 [FIM: TESTE - REBAIXAR FALLBACK - LINHA]


# 🧪 [INÍCIO: TESTE - REBAIXA SO O IMPORTADO FALLBACK]
def test_rebaixa_so_o_importado_fallback_e_preserva_o_resto(db_session: Session) -> None:
    """Rebaixa importado `fallback` (sem `userEdited`); preserva manual/system e o editado."""
    db_session.add_all(
        [
            _linha(id="tFallback", source="ofx", categoryId="cat2", categorySource="fallback"),
            _linha(id="tMp", source="mercadopago", categoryId="cat2", categorySource="fallback"),
            _linha(id="tManual", source="manual", categoryId="cat2", categorySource="fallback"),
            _linha(id="tSystem", source="payroll", categoryId="cat3", categorySource="fallback"),
            _linha(
                id="tEditado",
                source="ofx",
                categoryId="cat1",
                categorySource="fallback",
                userEdited=True,
            ),
            _linha(id="tRegra", source="ofx", categoryId="cat1", categorySource="rule"),
        ]
    )
    db_session.commit()

    rebaixados = rebaixar_fallback_importado(db_session, workspace_ids=["w1"])
    db_session.commit()

    # Só o importado/sincronizado de `fallback` e sem edição volta para vazio.
    assert rebaixados == 2
    for tid in ("tFallback", "tMp"):
        linha = db_session.get(Transaction, tid)
        assert linha.categoryId == ""
        assert linha.categorySource == ""
    # manual/system/editado/regra: intactos.
    assert db_session.get(Transaction, "tManual").categoryId == "cat2"
    assert db_session.get(Transaction, "tSystem").categoryId == "cat3"
    assert db_session.get(Transaction, "tEditado").categoryId == "cat1"
    assert db_session.get(Transaction, "tRegra").categorySource == "rule"
# 🧪 [FIM: TESTE - REBAIXA SO O IMPORTADO FALLBACK]


# 🧪 [INÍCIO: TESTE - REBAIXAR E IDEMPOTENTE]
def test_rebaixar_e_idempotente(db_session: Session) -> None:
    """Rodar de novo não mexe em nada: o que foi rebaixado já não é mais `fallback`."""
    db_session.add(_linha(id="tFallback", source="ofx", categoryId="cat2", categorySource="fallback"))
    db_session.commit()

    assert rebaixar_fallback_importado(db_session, workspace_ids=["w1"]) == 1
    db_session.commit()
    assert rebaixar_fallback_importado(db_session, workspace_ids=["w1"]) == 0
# 🧪 [FIM: TESTE - REBAIXAR E IDEMPOTENTE]
# 🧪 [FIM: TESTE - REBAIXAR_FALLBACK]

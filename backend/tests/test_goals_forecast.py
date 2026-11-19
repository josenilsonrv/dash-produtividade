# 🧪 [INÍCIO: TESTE - GOALS FORECAST]
"""PREVISAO DA META (depositos x prazo) — espelho de `src/lib/metas.ts`.

As fixtures e os numeros sao os MESMOS de `src/lib/metas.test.ts`: se um lado mudar a regra sem o
outro, os dois suites acusam. A situacao decide a cor da barra e o texto do push.
"""
from __future__ import annotations

from backend.app.domain.goals import (
    ATENCAO,
    ATRASADA,
    CONCLUIDA,
    CONCLUIDA_ANTECIPADA,
    NO_RITMO,
    chave_da_notificacao,
    mensagem_da_meta,
    previsao_da_meta,
    somar_dias,
)


def _meta(**over: object) -> dict:
    base = {
        "id": "g1",
        "name": "Reserva",
        "targetAmount": 1000.0,
        "currentAmount": 0.0,
        "deadline": "2026-12-31",
    }
    base.update(over)
    return base


def _movimento(ident: str, tipo: str, valor: float, data: str) -> dict:
    return {"id": ident, "goalId": "g1", "type": tipo, "amount": valor, "date": data}


def test_no_ritmo_verde() -> None:
    previsao = previsao_da_meta(
        _meta(currentAmount=600.0),
        [_movimento("m1", "deposit", 300.0, "2026-01-01"), _movimento("m2", "deposit", 300.0, "2026-02-01")],
        "2026-02-01",
    )

    assert previsao["situacao"] == NO_RITMO
    assert previsao["previsaoConclusao"] == "2026-02-22"
    assert previsao["diasDeAtraso"] == 0
    assert previsao["depositos"] == 2
    assert previsao["ultimoDeposito"] == "2026-02-01"
    assert previsao["cor"] == "#16a34a"


def test_atencao_ambar() -> None:
    previsao = previsao_da_meta(
        _meta(currentAmount=700.0, deadline="2026-03-01"),
        [_movimento("m1", "deposit", 60.0, "2025-12-02"), _movimento("m2", "deposit", 60.0, "2025-12-22")],
        "2026-01-01",
    )

    assert previsao["situacao"] == ATENCAO
    assert previsao["previsaoConclusao"] == "2026-03-17"
    assert previsao["diasDeAtraso"] == 16
    assert previsao["cor"] == "#f59e0b"


def test_atrasada_vermelho() -> None:
    previsao = previsao_da_meta(
        _meta(currentAmount=700.0, deadline="2026-02-01"),
        [_movimento("m1", "deposit", 60.0, "2025-12-02"), _movimento("m2", "deposit", 60.0, "2025-12-22")],
        "2026-01-01",
    )

    assert previsao["situacao"] == ATRASADA
    assert previsao["diasDeAtraso"] > 30
    assert previsao["cor"] == "#dc2626"


def test_historico_curto_nao_vira_vermelho() -> None:
    previsao = previsao_da_meta(
        _meta(currentAmount=10.0, deadline="2026-02-01"),
        [_movimento("m1", "deposit", 10.0, "2025-12-02")],
        "2026-01-01",
    )

    assert previsao["depositos"] < 2
    assert previsao["situacao"] == ATENCAO


def test_concluida_antes_do_prazo_identifica_antecedencia_e_roxo() -> None:
    meta = _meta(currentAmount=1000.0)
    previsao = previsao_da_meta(
        meta,
        [_movimento("m1", "deposit", 500.0, "2026-01-10"), _movimento("m2", "deposit", 500.0, "2026-03-01")],
        "2026-06-01",
    )

    assert previsao["situacao"] == CONCLUIDA_ANTECIPADA
    assert previsao["concluidaEm"] == "2026-03-01"
    assert previsao["diasDeAntecedencia"] == 305
    assert previsao["cor"] == "#7c3aed"

    titulo, mensagem, tipo = mensagem_da_meta(meta, previsao)
    assert "Meta concluída" in titulo
    assert "305 dia(s) antes do prazo" in mensagem
    assert tipo == "success"
    # Conclusao e fato unico: a chave NAO leva o dia (nao vira lembrete diario).
    assert chave_da_notificacao(meta, previsao, incluir_dia=False) == "goal:g1:concluida_antecipada"


def test_concluida_no_prazo_e_depois_dele_continuam_verde() -> None:
    no_prazo = previsao_da_meta(
        _meta(currentAmount=1000.0),
        [_movimento("m1", "deposit", 1000.0, "2026-12-31")],
        "2027-01-05",
    )
    depois = previsao_da_meta(
        _meta(currentAmount=1000.0),
        [_movimento("m1", "deposit", 1000.0, "2027-01-10")],
        "2027-01-20",
    )

    assert no_prazo["situacao"] == CONCLUIDA
    assert no_prazo["diasDeAntecedencia"] == 0
    assert no_prazo["cor"] == "#16a34a"
    assert depois["situacao"] == CONCLUIDA
    assert depois["diasDeAntecedencia"] == -10


def test_meta_criada_ja_completa_nao_inventa_antecedencia() -> None:
    previsao = previsao_da_meta(_meta(currentAmount=1000.0), [], "2026-06-01")

    assert previsao["situacao"] == CONCLUIDA
    assert previsao["concluidaEm"] is None
    assert previsao["diasDeAntecedencia"] is None


def test_retirada_reduz_o_ritmo() -> None:
    previsao = previsao_da_meta(
        _meta(currentAmount=200.0),
        [_movimento("m1", "deposit", 300.0, "2025-12-01"), _movimento("m2", "withdrawal", 100.0, "2025-12-15")],
        "2026-01-01",
    )

    assert previsao["depositos"] == 1
    assert previsao["ritmoMensal"] == round((200 / 31) * 30, 2)


def test_sem_depositos() -> None:
    antes = previsao_da_meta(_meta(deadline="2026-12-31"), [], "2026-01-01")
    depois = previsao_da_meta(_meta(deadline="2025-12-01"), [], "2026-01-01")

    assert antes["situacao"] == ATENCAO
    assert depois["situacao"] == ATRASADA
    assert depois["diasRestantes"] == -31


def test_chave_do_lembrete_leva_situacao_e_dia() -> None:
    previsao = previsao_da_meta(_meta(), [], "2026-01-01")

    assert chave_da_notificacao(_meta(), previsao, "2026-01-01") == "goal:g1:atencao:2026-01-01"
    assert somar_dias("2026-01-01", 30) == "2026-01-31"
# 🧪 [FIM: TESTE - GOALS FORECAST]

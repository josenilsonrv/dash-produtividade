# 🧪 [INÍCIO: TESTE - PAYROLL]
"""§55: folha sob demanda.

O encargo vem do perfil tributario (nao de aliquota inventada), o custo e do mes trabalhado e a
mesma competencia nao paga ninguem duas vezes.
"""
from __future__ import annotations

from types import SimpleNamespace

from backend.app.domain.payroll import (
    chave_da_folha,
    detalhe_do_custo,
    encargo_do_perfil,
    lancamento_da_folha,
)

PERFIL = SimpleNamespace(payrollBurden=0.28)  # 28% de encargo sobre a folha


# 🧪 [INÍCIO: TESTE - COLABORADOR]
def _colaborador(**campos: object) -> SimpleNamespace:
    dados: dict[str, object] = {
        "id": "emp1",
        "name": "Maria",
        "salary": 2000.0,
        "type": "clt",
        "active": True,
        "costCenterId": "cc1",
    }
    dados.update(campos)
    return SimpleNamespace(**dados)
# 🧪 [FIM: TESTE - COLABORADOR]


# 🧪 [INÍCIO: TESTE - LANCAR]
def _lancar(colaborador: SimpleNamespace, perfil: SimpleNamespace = PERFIL) -> dict | None:
    return lancamento_da_folha(
        colaborador,
        perfil,
        competencia="2026-09",
        vencimento="2026-09-05",
        workspace_id="w1",
        account_id="acc1",
        category_id="catFolha",
    )
# 🧪 [FIM: TESTE - LANCAR]


# 🧪 [INÍCIO: TESTE - TEST SALARIO MAIS ENCARGO DO PERFIL]
def test_salario_mais_encargo_do_perfil() -> None:
    """O encargo sai do perfil tributario: 2000 + 28% = 2560 de custo."""
    colaborador = _colaborador()

    assert detalhe_do_custo(colaborador, PERFIL) == (2000.0, 560.0, 2560.0)

    lancamento = _lancar(colaborador)
    assert lancamento is not None
    assert lancamento["type"] == "expense"
    assert lancamento["amount"] == 2560.0
    assert lancamento["source"] == "payroll"
    assert lancamento["date"] == "2026-09-05"
# 🧪 [FIM: TESTE - TEST SALARIO MAIS ENCARGO DO PERFIL]


# 🧪 [INÍCIO: TESTE - TEST A CONTA ABERTA FICA NAS OBSERVACOES]
def test_a_conta_aberta_fica_nas_observacoes() -> None:
    """O usuario confere o numero em vez de confiar nele."""
    notas = _lancar(_colaborador())["notes"]  # type: ignore[index]

    assert "2000.00" in notas
    assert "560.00" in notas
    assert "2560.00" in notas
    assert "2026-09" in notas
# 🧪 [FIM: TESTE - TEST A CONTA ABERTA FICA NAS OBSERVACOES]


# 🧪 [INÍCIO: TESTE - TEST IDEMPOTENCIA POR COMPETENCIA E COLABORA]
def test_idempotencia_por_competencia_e_colaborador() -> None:
    """Gerar a folha duas vezes nao paga ninguem em dobro."""
    assert chave_da_folha("2026-09", "emp1") == "folha:2026-09:emp1"
    assert _lancar(_colaborador())["externalId"] == "folha:2026-09:emp1"  # type: ignore[index]
    # Mes competencia, colaborador diferente: outro lancamento.
    assert chave_da_folha("2026-09", "emp2") != chave_da_folha("2026-09", "emp1")
    # Mesmo colaborador, competencia nova: outro lancamento.
    assert chave_da_folha("2026-10", "emp1") != chave_da_folha("2026-09", "emp1")
# 🧪 [FIM: TESTE - TEST IDEMPOTENCIA POR COMPETENCIA E COLABORA]


# 🧪 [INÍCIO: TESTE - TEST COLABORADOR INATIVO NAO ENTRA NA FOLHA]
def test_colaborador_inativo_nao_entra_na_folha() -> None:
    assert _lancar(_colaborador(active=False)) is None
# 🧪 [FIM: TESTE - TEST COLABORADOR INATIVO NAO ENTRA NA FOLHA]


# 🧪 [INÍCIO: TESTE - TEST SEM SALARIO NAO HA O QUE LANCAR]
def test_sem_salario_nao_ha_o_que_lancar() -> None:
    assert _lancar(_colaborador(salary=0)) is None
# 🧪 [FIM: TESTE - TEST SEM SALARIO NAO HA O QUE LANCAR]


# 🧪 [INÍCIO: TESTE - TEST SEM COMPETENCIA VENCIMENTO CONTA OU CAT]
def test_sem_competencia_vencimento_conta_ou_categoria_nao_inventa() -> None:
    """Falta de configuracao e falta de decisao: melhor nao gravar do que gravar errado."""
    colaborador = _colaborador()

    assert _lancar(colaborador) is not None  # controle: com tudo preenchido, gera

    for faltando in ("competencia", "vencimento", "account_id", "category_id"):
        entrada = {
            "competencia": "2026-09",
            "vencimento": "2026-09-05",
            "workspace_id": "w1",
            "account_id": "acc1",
            "category_id": "catFolha",
        }
        entrada[faltando] = ""
        assert (
            lancamento_da_folha(colaborador, PERFIL, **entrada) is None  # type: ignore[arg-type]
        ), f"deveria recusar sem {faltando}"
# 🧪 [FIM: TESTE - TEST SEM COMPETENCIA VENCIMENTO CONTA OU CAT]


# 🧪 [INÍCIO: TESTE - TEST CENTRO DE CUSTO DO COLABORADOR E USADO ]
def test_centro_de_custo_do_colaborador_e_usado_por_padrao() -> None:
    """O colaborador ja sabe onde o custo dele e rateado; so troca se o chamador pedir."""
    assert _lancar(_colaborador())["costCenterId"] == "cc1"  # type: ignore[index]

    outro = lancamento_da_folha(
        _colaborador(),
        PERFIL,
        competencia="2026-09",
        vencimento="2026-09-05",
        workspace_id="w1",
        account_id="acc1",
        category_id="catFolha",
        cost_center_id="cc9",
    )
    assert outro is not None
    assert outro["costCenterId"] == "cc9"
# 🧪 [FIM: TESTE - TEST CENTRO DE CUSTO DO COLABORADOR E USADO ]


# 🧪 [INÍCIO: TESTE - TEST PERFIL SEM ENCARGO CONFIGURADO NAO INVE]
def test_perfil_sem_encargo_configurado_nao_inventa_aliquota() -> None:
    """Sem `payrollBurden` no perfil, o custo e o salario puro — o numero e do usuario."""
    sem_encargo = SimpleNamespace(payrollBurden=0)
    assert detalhe_do_custo(_colaborador(), sem_encargo) == (2000.0, 0.0, 2000.0)
# 🧪 [FIM: TESTE - TEST PERFIL SEM ENCARGO CONFIGURADO NAO INVE]


# 🧪 [INÍCIO: TESTE - TEST VINCULO SEM ENCARGO PATRONAL NAO LEVA A]
def test_vinculo_sem_encargo_patronal_nao_leva_aliquota() -> None:
    """MEI, autonomo, PJ e ESTAGIO: o valor pago e o valor do servico — nao ha encargo patronal."""
    for vinculo in ("mei", "autonomo", "pj", "prolabore", "intern", "estagio"):
        colaborador = _colaborador(type=vinculo)
        assert encargo_do_perfil(PERFIL, colaborador) == 0.0
        assert detalhe_do_custo(colaborador, PERFIL) == (2000.0, 0.0, 2000.0)

        lancamento = _lancar(colaborador)
        assert lancamento is not None
        assert lancamento["amount"] == 2000.0
        # A conta aberta deixa claro que nao houve encargo.
        assert "encargos 0.00" in lancamento["notes"]
# 🧪 [FIM: TESTE - TEST VINCULO SEM ENCARGO PATRONAL NAO LEVA A]


# 🧪 [INÍCIO: TESTE - TEST CLT CONTINUA USANDO O ENCARGO DO PERFIL]
def test_clt_continua_usando_o_encargo_do_perfil() -> None:
    """O vinculo CLT e o que tem encargo patronal: usa a aliquota do perfil tributario."""
    assert encargo_do_perfil(PERFIL, _colaborador(type="clt")) == 0.28
    assert _lancar(_colaborador(type="CLT"))["amount"] == 2560.0  # type: ignore[index]
# 🧪 [FIM: TESTE - TEST CLT CONTINUA USANDO O ENCARGO DO PERFIL]
# 🧪 [FIM: TESTE - PAYROLL]

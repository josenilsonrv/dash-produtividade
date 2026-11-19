# ⚙️ [INÍCIO: DOMÍNIO - GOALS]
"""PREVISAO DA META a partir dos DEPOSITOS e do PRAZO — espelho de `src/lib/metas.ts`.

O front pinta o card/painel com esta regra; o backend precisa das MESMAS respostas para o push
("meta concluida 12 dias antes do prazo", "atencao: ..."). Por isso os dois lados carregam os mesmos
limiares e as mesmas contas — o contrato e travado por
`src/tests/contratoPrevisaoDeMeta.test.ts` e as fixtures se repetem em
`backend/tests/test_goals_forecast.py`.

O que entra: o VALOR de cada deposito (menos as retiradas), o historico completo e o prazo. A data de
conclusao e derivada: o valor ANTERIOR as movimentacoes e reconstruido (atual - liquido) e o
historico e percorrido ate o acumulado atingir o alvo. Meta que nasceu completa nao tem data — fica
"concluida" (verde), nunca uma antecedencia inventada.
"""
from __future__ import annotations

import math
from collections.abc import Iterable, Mapping
from datetime import date, timedelta
from typing import Any

from ..models import Goal
from .dates import today_iso

# Limiares — os MESMOS de `src/lib/metas.ts` (contrato entre front e back).
JANELA_MINIMA_DIAS = 30
TOLERANCIA_DE_ATRASO_DIAS = 30
COBERTURA_DE_ATENCAO = 0.7
MINIMO_DE_DEPOSITOS = 2
DIAS_NO_MES = 30

# Situacoes (mesmos valores do tipo `SituacaoDaMeta` no front).
CONCLUIDA_ANTECIPADA = "concluida_antecipada"
CONCLUIDA = "concluida"
NO_RITMO = "no_ritmo"
ATENCAO = "atencao"
ATRASADA = "atrasada"

# Cor da barra por situacao (o ROXO e exclusivo da conclusao antecipada).
CORES_DA_SITUACAO: dict[str, str] = {
    CONCLUIDA_ANTECIPADA: "#7c3aed",
    CONCLUIDA: "#16a34a",
    NO_RITMO: "#16a34a",
    ATENCAO: "#f59e0b",
    ATRASADA: "#dc2626",
}

# Tipo da notificacao por situacao (a central usa os mesmos rotulos do app).
TIPO_DA_SITUACAO: dict[str, str] = {
    CONCLUIDA_ANTECIPADA: "success",
    CONCLUIDA: "success",
    NO_RITMO: "success",
    ATENCAO: "warning",
    ATRASADA: "alert",
}


# ⚙️ [INÍCIO: DOMÍNIO - GOALS - DATAS]
def _campo(origem: Mapping[str, Any] | Any, nome: str) -> Any:
    """Le um campo tanto de `dict`/payload quanto do modelo SQLAlchemy."""
    if isinstance(origem, Mapping):
        return origem.get(nome)
    return getattr(origem, nome, None)


def em_data(chave: str | None) -> date | None:
    """`YYYY-MM-DD` -> `date` (ou `None` quando vazio/invalido)."""
    try:
        return date.fromisoformat(str(chave or "")[:10])
    except ValueError:
        return None


def diferenca_em_dias(de: str, para: str) -> int:
    """Dias de `de` ate `para` (positivo quando `para` e depois). Invalido devolve 0."""
    inicio = em_data(de)
    fim = em_data(para)
    if inicio is None or fim is None:
        return 0
    return (fim - inicio).days


def somar_dias(chave: str, dias: int) -> str:
    """Soma (ou subtrai) dias de uma chave `YYYY-MM-DD`."""
    base = em_data(chave)
    if base is None:
        return chave
    return (base + timedelta(days=dias)).isoformat()
# ⚙️ [FIM: DOMÍNIO - GOALS - DATAS]


# ⚙️ [INÍCIO: DOMÍNIO - GOALS - PREVISAO]
def previsao_da_meta(
    goal: Mapping[str, Any] | Goal,
    movimentos: Iterable[Mapping[str, Any] | Any],
    hoje: str | None = None,
) -> dict[str, Any]:
    """Previsao completa: dias restantes, ritmo por depositos, data projetada e situacao.

    Devolve as chaves em camelCase (`PrevisaoDaMeta` no front) para o payload de
    `POST /api/goals/movements` e para o lembrete.
    """
    hoje_s = str(hoje or today_iso())
    alvo = float(_campo(goal, "targetAmount") or 0)
    atual = float(_campo(goal, "currentAmount") or 0)
    prazo = str(_campo(goal, "deadline") or "")
    if em_data(prazo) is None:
        prazo = ""
    dias_restantes = diferenca_em_dias(hoje_s, prazo) if prazo else 0
    progresso = (atual / alvo) * 100 if alvo > 0 else 0.0
    falta = max(alvo - atual, 0.0)

    ordenadas = sorted(
        (
            movimento
            for movimento in movimentos
            if em_data(str(_campo(movimento, "date") or "")) is not None
        ),
        key=lambda movimento: str(_campo(movimento, "date")),
    )
    depositos = [
        movimento for movimento in ordenadas if str(_campo(movimento, "type")) == "deposit"
    ]
    retiradas = [
        movimento for movimento in ordenadas if str(_campo(movimento, "type")) == "withdrawal"
    ]
    liquido = sum(float(_campo(m, "amount") or 0) for m in depositos) - sum(
        float(_campo(m, "amount") or 0) for m in retiradas
    )
    # Quanto a meta tinha ANTES das movimentacoes registradas (valor do formulario).
    inicial = atual - liquido

    # DATA DE CONCLUSAO: primeira movimentacao em que o acumulado atinge o alvo.
    concluida_em: str | None = None
    concluida = alvo > 0 and atual >= alvo
    if concluida and inicial < alvo:
        acumulado = inicial
        for movimento in ordenadas:
            valor = float(_campo(movimento, "amount") or 0)
            acumulado += valor if str(_campo(movimento, "type")) == "deposit" else -valor
            if acumulado >= alvo:
                concluida_em = str(_campo(movimento, "date"))
                break
    dias_de_antecedencia = (
        diferenca_em_dias(concluida_em, prazo) if concluida_em and prazo else None
    )

    # RITMO: valor liquido dos depositos por dia desde o primeiro movimento registrado.
    primeiro = str(_campo(ordenadas[0], "date")) if ordenadas else None
    dias_de_historico = (
        max(JANELA_MINIMA_DIAS, diferenca_em_dias(primeiro, hoje_s))
        if primeiro
        else JANELA_MINIMA_DIAS
    )
    ritmo_diario = liquido / max(dias_de_historico, 1)
    ritmo_mensal = ritmo_diario * DIAS_NO_MES
    meses_restantes = max(math.ceil(max(dias_restantes, 1) / DIAS_NO_MES), 1)
    necessario_por_mes = falta / meses_restantes if falta > 0 else 0.0
    if necessario_por_mes > 0:
        cobertura = ritmo_mensal / necessario_por_mes
    else:
        cobertura = 0.0 if falta > 0 else 1.0
    if falta <= 0:
        previsao_conclusao: str | None = None
    elif ritmo_diario > 0:
        previsao_conclusao = somar_dias(hoje_s, math.ceil(falta / ritmo_diario))
    else:
        previsao_conclusao = None

    # SITUACAO (a ordem importa — a mesma de `previsaoDaMeta` no front).
    if concluida:
        situacao = (
            CONCLUIDA_ANTECIPADA
            if dias_de_antecedencia is not None and dias_de_antecedencia > 0
            else CONCLUIDA
        )
    elif not prazo:
        situacao = ATENCAO
    elif not depositos:
        situacao = ATRASADA if dias_restantes < 0 else ATENCAO
    elif dias_restantes < 0:
        situacao = ATRASADA
    elif (
        previsao_conclusao is not None
        and diferenca_em_dias(previsao_conclusao, prazo) >= 0
        and cobertura >= 1
    ):
        situacao = NO_RITMO
    elif (
        previsao_conclusao is not None
        and diferenca_em_dias(
            previsao_conclusao, somar_dias(prazo, TOLERANCIA_DE_ATRASO_DIAS)
        )
        >= 0
        and cobertura >= COBERTURA_DE_ATENCAO
    ):
        situacao = ATENCAO
    else:
        situacao = ATRASADA
    # HISTORICO CURTO: com menos de dois depositos a projecao e fragil — nao se pinta de vermelho.
    if situacao == ATRASADA and len(depositos) < MINIMO_DE_DEPOSITOS and dias_restantes >= 0:
        situacao = ATENCAO

    if previsao_conclusao and prazo:
        dias_de_atraso = max(-diferenca_em_dias(previsao_conclusao, prazo), 0)
    elif dias_restantes < 0:
        dias_de_atraso = abs(dias_restantes)
    else:
        dias_de_atraso = 0

    return {
        "situacao": situacao,
        "progresso": round(progresso, 4),
        "falta": round(falta, 2),
        "diasRestantes": dias_restantes,
        "ritmoMensal": round(ritmo_mensal, 2),
        "necessarioPorMes": round(necessario_por_mes, 2),
        "cobertura": round(cobertura, 4),
        "previsaoConclusao": previsao_conclusao,
        "concluidaEm": concluida_em,
        "diasDeAntecedencia": dias_de_antecedencia,
        "diasDeAtraso": dias_de_atraso,
        "depositos": len(depositos),
        "ultimoDeposito": str(_campo(depositos[-1], "date")) if depositos else None,
        "cor": CORES_DA_SITUACAO[situacao],
    }
# ⚙️ [FIM: DOMÍNIO - GOALS - PREVISAO]


# ⚙️ [INÍCIO: DOMÍNIO - GOALS - MENSAGEM]
def brl(valor: float) -> str:
    """Valor em reais no padrao da tela (`R$ 1.234,56`)."""
    texto = f"{valor:,.2f}"
    return "R$ " + texto.replace(",", "_").replace(".", ",").replace("_", ".")


def mensagem_da_meta(
    goal: Mapping[str, Any] | Goal,
    previsao: Mapping[str, Any],
) -> tuple[str, str, str]:
    """`(titulo, mensagem, tipo)` do aviso — o texto que vai para a central e para o push."""
    nome = str(_campo(goal, "name") or "Meta")
    situacao = str(previsao.get("situacao") or "")
    antecedencia = previsao.get("diasDeAntecedencia")
    previsto = previsao.get("previsaoConclusao")
    atraso = int(previsao.get("diasDeAtraso") or 0)
    depositos = int(previsao.get("depositos") or 0)
    dias_restantes = int(previsao.get("diasRestantes") or 0)
    falta = float(previsao.get("falta") or 0)
    ritmo = float(previsao.get("ritmoMensal") or 0)

    if situacao == CONCLUIDA_ANTECIPADA:
        return (
            f"Meta concluída: {nome}",
            f"Alvo batido {antecedencia} dia(s) antes do prazo. 🎉",
            TIPO_DA_SITUACAO[situacao],
        )
    if situacao == CONCLUIDA:
        if antecedencia == 0:
            detalhe = "no prazo."
        elif antecedencia is not None and int(antecedencia) < 0:
            detalhe = f"{abs(int(antecedencia))} dia(s) após o prazo."
        else:
            detalhe = "com o alvo atingido."
        return (
            f"Meta concluída: {nome}",
            f"Objetivo atingido {detalhe}",
            TIPO_DA_SITUACAO[situacao],
        )
    if situacao == NO_RITMO:
        return (
            f"Meta no ritmo: {nome}",
            f"Depósitos de {brl(ritmo)}/mês colocam a conclusão em {previsto}, dentro do prazo.",
            TIPO_DA_SITUACAO[situacao],
        )
    if situacao == ATENCAO:
        if depositos == 0:
            detalhe = "Nenhum depósito registrado ainda."
        elif depositos < MINIMO_DE_DEPOSITOS:
            detalhe = f"Histórico curto ({depositos} depósito) — o ritmo ainda não dá para prever."
        elif previsto:
            detalhe = f"No ritmo de {brl(ritmo)}/mês, a conclusão cai em {previsto} — {atraso} dia(s) depois do prazo."
        else:
            detalhe = f"O ritmo atual não cobre o que falta ({brl(falta)})."
        return (f"Atenção na meta: {nome}", detalhe, TIPO_DA_SITUACAO[situacao])
    if dias_restantes < 0:
        detalhe = f"O prazo venceu há {abs(dias_restantes)} dia(s) e faltam {brl(falta)}."
    elif previsto:
        detalhe = f"No ritmo de {brl(ritmo)}/mês, a conclusão cai em {previsto} — {atraso} dia(s) depois do prazo."
    else:
        detalhe = f"Sem depósitos suficientes para cumprir o prazo: faltam {brl(falta)}."
    return (f"Meta atrasada: {nome}", detalhe, TIPO_DA_SITUACAO.get(situacao, "alert"))


def chave_da_notificacao(
    goal: Mapping[str, Any] | Goal,
    previsao: Mapping[str, Any],
    hoje: str | None = None,
    *,
    incluir_dia: bool = True,
) -> str:
    """Chave de DEDUPLICACAO: uma notificacao por meta/situacao/dia.

    O mesmo lembrete avaliado duas vezes no dia (deposito + varredura) nao duplica a central nem
    dispara dois pushes. O push de uma situacao NOVA no mesmo dia continua saindo (chave diferente).
    A CONCLUSAO usa `incluir_dia=False`: ela e um fato unico, nao um aviso diario.
    """
    base = f"goal:{_campo(goal, 'id')}:{previsao.get('situacao')}"
    return f"{base}:{hoje or today_iso()}" if incluir_dia else base
# ⚙️ [FIM: DOMÍNIO - GOALS - MENSAGEM]
# ⚙️ [FIM: DOMÍNIO - GOALS]



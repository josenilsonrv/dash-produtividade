# ⚙️ [INÍCIO: DOMÍNIO - PAYROLL]
"""Folha de pagamento sob demanda (§55).

Salário é um ato deliberado: o usuário **gera a folha do mês** quando fecha a competência — não
existe geração automática (diferente do Pró-labore, que já é uma recorrência mensal).

Regras:

- **Custo**, pela regra de rastreio: o dinheiro saiu da conta para alguém fora do sistema.
- O encargo sai do **próprio perfil tributário** (`payrollBurden`), não de alíquota inventada:
  Simples, MEI e Lucro Presumido têm encargos diferentes, e quem sabe o do negócio é o usuário.
- **Idempotência por competência + colaborador** (`folha:<AAAA-MM>:<colaborador>`): gerar a folha
  duas vezes não paga ninguém em dobro.

A conta de cada lançamento fica ABERTA nas observações ("salário + encargos = total"), para o
usuário conferir o número em vez de confiar nele.
"""
from __future__ import annotations

from typing import Any

# Origem do lançamento gerado pela folha (mesma família de `stock`/`receivable`/`profit`).
SOURCE_FOLHA = "payroll"


# Vínculos SEM encargo patronal: o valor pago é o valor do serviço. Aplicar a alíquota do perfil
# neles inventaria um custo que não existe. Inclui o ESTAGIÁRIO: pela Lei 11.788 não há encargo
# patronal sobre a bolsa — quem paga encargo é o vínculo CLT.
VINCULOS_SEM_ENCARGO = frozenset(
    {"mei", "autonomo", "autônomo", "pj", "prolabore", "pró-labore", "intern", "estagio", "estágio"}
)


# ⚙️ [INÍCIO: DOMÍNIO - PAYROLL - ENCARGO DO PERFIL]
def encargo_do_perfil(perfil: Any, colaborador: Any = None) -> float:
    """Encargo sobre a folha: a fração configurada no perfil — ou ZERO em vínculo sem encargo.

    CLT usa o `payrollBurden` do perfil tributário; MEI, autônomo e PJ não têm encargo patronal.
    """
    vinculo = str(getattr(colaborador, "type", "") or "").strip().lower()
    if vinculo in VINCULOS_SEM_ENCARGO:
        return 0.0
    return max(float(getattr(perfil, "payrollBurden", 0) or 0), 0.0)
# ⚙️ [FIM: DOMÍNIO - PAYROLL - ENCARGO DO PERFIL]


# ⚙️ [INÍCIO: DOMÍNIO - PAYROLL - DETALHE DO CUSTO]
def detalhe_do_custo(colaborador: Any, perfil: Any) -> tuple[float, float, float]:
    """`(salário, encargo em dinheiro, total)` — o detalhamento que vai nas observações."""
    salario = round(float(getattr(colaborador, "salary", 0) or 0), 2)
    encargo = round(salario * encargo_do_perfil(perfil, colaborador), 2)
    return salario, encargo, round(salario + encargo, 2)
# ⚙️ [FIM: DOMÍNIO - PAYROLL - DETALHE DO CUSTO]


# ⚙️ [INÍCIO: DOMÍNIO - PAYROLL - CHAVE DA FOLHA]
def chave_da_folha(competencia: str, colaborador_id: str) -> str:
    """Chave de idempotência: mesma competência + mesmo colaborador = mesmo lançamento."""
    return f"folha:{competencia}:{colaborador_id}"
# ⚙️ [FIM: DOMÍNIO - PAYROLL - CHAVE DA FOLHA]


# ⚙️ [INÍCIO: DOMÍNIO - PAYROLL - LANCAMENTO DA FOLHA]
def lancamento_da_folha(
    colaborador: Any,
    perfil: Any,
    *,
    competencia: str,
    vencimento: str,
    workspace_id: str,
    account_id: str,
    category_id: str,
    subcategory_id: str | None = None,
    cost_center_id: str | None = None,
) -> dict[str, Any] | None:
    """O lançamento de UM colaborador na competência — ou `None` quando não há o que lançar.

    Devolve `None` para colaborador inativo/sem salário, sem competência ou vencimento, e quando
    falta conta ou categoria (melhor não gravar do que gravar errado).
    """
    if not getattr(colaborador, "active", True):
        return None
    if not competencia or not vencimento or not account_id or not category_id:
        return None

    salario, encargo, total = detalhe_do_custo(colaborador, perfil)
    if salario <= 0 or total <= 0:
        return None

    nome = str(getattr(colaborador, "name", "") or "").strip() or "Colaborador"
    chave = chave_da_folha(competencia, str(getattr(colaborador, "id", "")))
    titulo = f"Folha {competencia} — {nome}"

    return {
        "id": chave,
        "workspaceId": workspace_id,
        "type": "expense",
        "description": titulo,
        "originalDescription": titulo,
        "amount": total,
        "date": vencimento,
        "categoryId": category_id,
        "subcategoryId": subcategory_id,
        # O colaborador já sabe onde o custo dele é rateado; só troca se o chamador pedir.
        "costCenterId": cost_center_id or getattr(colaborador, "costCenterId", None),
        "accountId": account_id,
        "status": "paid",
        "tags": ["folha"],
        "notes": f"Salário {salario:.2f} + encargos {encargo:.2f} = {total:.2f} (competência {competencia})",
        "source": SOURCE_FOLHA,
        "isFixed": False,
        "externalId": chave,
        "reconciled": True,
    }
# ⚙️ [FIM: DOMÍNIO - PAYROLL - LANCAMENTO DA FOLHA]
# ⚙️ [FIM: DOMÍNIO - PAYROLL]

# ⚙️ [INÍCIO: DOMÍNIO - LACUNAS]
"""SAUDE DOS SALDOS — o que o app precisa DENUNCIAR (Fase 5 do plano de lacunas).

O sistema NAO esconde o que nao fecha: cada lacuna vira um item com texto claro e o alvo da acao.
Hoje o Dashboard so' avisava UMA coisa (conta NEGATIVA sem lastro, §61); aqui as seis lacunas que
encontramos aparecem juntas. SOMENTE-LEITURA — quem conserta e' a tela (e o usuario).

Lacunas cobertas:
1. `saldo_negativo`    — conta `app` com saldo NEGATIVO (impossivel: faltam depositos/ponto de partida);
2. `conta_inexistente` — lancamento apontando para conta que NAO existe mais (§44 pega so' `transfer`);
3. `pote_sem_transferencia` — movimento de pote (MP) que ficou como receita/despesa em vez de `transfer`;
4. `lote_duplicado`    — o MESMO arquivo importado mais de uma vez (extrato 2x);
5. `saldo_nao_fecha`   — conta `app` cujo `balance` divergiu da soma dos lancamentos;
6. `sem_external_id`   — importado/sincronizado sem `externalId` (a reimportacao nao e' barrada).
"""
from __future__ import annotations

from collections import Counter
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Account, ImportJob, Transaction
from .balances import saldo_das_movimentacoes
from .provenance import INTERNAL_SOURCES, TAG_TRANSFERENCIA_INTERNA

# Fontes em que a movimentacao de pote aparece quando ela NAO virou transferencia (§60).
FONTE_POTE = "mercadopago"


# ⚙️ [INÍCIO: DOMÍNIO - LACUNAS - ITEM]
def _item(
    kind: str, *, title: str, text: str, count: int, alvos: list[str] | None = None
) -> dict[str, Any]:
    """Uma lacuna no contrato que a tela desenha (`kind` e' a chave estavel)."""
    return {
        "kind": kind,
        "title": title,
        "text": text,
        "count": count,
        "alvos": alvos or [],
    }
# ⚙️ [FIM: DOMÍNIO - LACUNAS - ITEM]


# ⚙️ [INÍCIO: DOMÍNIO - LACUNAS - COLETA]
def _do_workspace(db: Session, model: Any, workspace_ids: list[str] | None) -> list[Any]:
    """Registros do(s) workspace(s) pedido(s) (sem `workspace_ids`, todos)."""
    consulta = select(model)
    if workspace_ids is not None:
        ids = [str(identificador) for identificador in workspace_ids if identificador]
        if not ids:
            return []
        consulta = consulta.where(model.workspaceId.in_(ids))
    return [linha.to_dict() for linha in db.execute(consulta).scalars().all()]
# ⚙️ [FIM: DOMÍNIO - LACUNAS - COLETA]


# ⚙️ [INÍCIO: DOMÍNIO - LACUNAS - SALDO E CONTAS]
def _contas_com_saldo_negativo(contas: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """(1) Conta `app` com saldo NEGATIVO — o numero veio do nada (faltam depositos ou o ponto de partida)."""
    negativas = [
        conta
        for conta in contas
        if conta.get("balanceSource", "app") == "app"
        and round(float(conta.get("balance") or 0), 2) < 0
    ]
    if not negativas:
        return []
    total = round(sum(float(conta.get("balance") or 0) for conta in negativas), 2)
    alvo = f'"{negativas[0]["name"]}"' if len(negativas) == 1 else f"{len(negativas)} contas"
    return [
        _item(
            "saldo_negativo",
            title="Saldo negativo sem ponto de partida",
            text=(
                f"O saldo de {alvo} esta negativo ({total:.2f}): o dinheiro que ja existia antes do "
                "periodo importado nao aparece no app. Registre o \"Saldo inicial\" ou importe o "
                "periodo anterior."
            ),
            count=len(negativas),
            alvos=[str(conta.get("id")) for conta in negativas],
        )
    ]


def _contas_que_nao_fecham(db: Session, contas: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """(5) Conta `app` cujo `balance` guardado DIVERGE da soma dos lancamentos."""
    divergentes: list[dict[str, Any]] = []
    for conta in contas:
        if conta.get("balanceSource", "app") != "app":
            continue
        guardado = round(float(conta.get("balance") or 0), 2)
        recalculado = round(saldo_das_movimentacoes(db, str(conta.get("id"))), 2)
        if abs(guardado - recalculado) > 0.005:
            divergentes.append({"conta": conta, "guardado": guardado, "recalculado": recalculado})
    if not divergentes:
        return []
    nomes = ", ".join(f'"{item["conta"]["name"]}"' for item in divergentes[:3])
    return [
        _item(
            "saldo_nao_fecha",
            title="Saldo que nao fecha com os lancamentos",
            text=(
                f"O saldo guardado de {nomes} nao bate com a soma dos lancamentos "
                "(o dinheiro nao tem origem nos fatos importados). Reconcilie a conta ou registre o "
                "ponto de partida."
            ),
            count=len(divergentes),
            alvos=[str(item["conta"]["id"]) for item in divergentes],
        )
    ]
# ⚙️ [FIM: DOMÍNIO - LACUNAS - SALDO E CONTAS]


# ⚙️ [INÍCIO: DOMÍNIO - LACUNAS - LANCAMENTOS ORFAOS E POTE]
def _lancamentos_com_conta_inexistente(
    lancamentos: list[dict[str, Any]], ids_de_conta: set[str]
) -> list[dict[str, Any]]:
    """(2) Lancamento apontando para uma conta que NAO existe (origem OU destino)."""
    orfaos: list[dict[str, Any]] = []
    for lancamento in lancamentos:
        for chave in ("accountId", "toAccountId"):
            identificador = str(lancamento.get(chave) or "")
            if identificador and identificador not in ids_de_conta:
                orfaos.append(lancamento)
                break
    if not orfaos:
        return []
    primeiro = orfaos[0]
    return [
        _item(
            "conta_inexistente",
            title="Lancamento apontando para conta excluida",
            text=(
                f"{len(orfaos)} lancamento(s) apontam para uma conta que nao existe mais "
                f"(ex.: \"{primeiro.get('description')}\" em {primeiro.get('date')}). Corrija a conta "
                "de origem/destino."
            ),
            count=len(orfaos),
            alvos=[str(lancamento.get("id")) for lancamento in orfaos],
        )
    ]


def _pote_fora_de_transferencia(lancamentos: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """(3) Movimento de pote do MP que ficou como receita/despesa em vez de `transfer` (§60)."""
    fora = [
        lancamento
        for lancamento in lancamentos
        if str(lancamento.get("source") or "") == FONTE_POTE
        and TAG_TRANSFERENCIA_INTERNA in (lancamento.get("tags") or [])
        and lancamento.get("type") != "transfer"
    ]
    if not fora:
        return []
    return [
        _item(
            "pote_sem_transferencia",
            title="Movimento de pote fora de transferencia",
            text=(
                f"{len(fora)} movimento(s) entre o saldo e um cofrinho entraram como receita/despesa "
                "— sao do PROPRIO titular e deveriam ser transferencia (nao mexem no resultado). "
                "Converta em transferencia (escolha a conta do pote no sync)."
            ),
            count=len(fora),
            alvos=[str(lancamento.get("id")) for lancamento in fora],
        )
    ]
# ⚙️ [FIM: DOMÍNIO - LACUNAS - LANCAMENTOS ORFAOS E POTE]


# ⚙️ [INÍCIO: DOMÍNIO - LACUNAS - LOTE E EXTERNAL ID]
def _lotes_duplicados(lotes: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """(4) O MESMO arquivo importado mais de uma vez (name do arquivo repetido no workspace)."""
    contagem = Counter(
        (str(lote.get("workspaceId") or ""), str(lote.get("fileName") or lote.get("file") or ""))
        for lote in lotes
        if str(lote.get("fileName") or lote.get("file") or "").strip()
    )
    repetidos = [chave for chave, quantos in contagem.items() if quantos > 1]
    if not repetidos:
        return []
    nomes = ", ".join(f'"{nome}"' for _ws, nome in repetidos[:3])
    return [
        _item(
            "lote_duplicado",
            title="Lote de importacao possivelmente duplicado",
            text=(
                f"{nomes} foi importado mais de uma vez — confira as datas e desfaca o lote a mais "
                "(o mesmo arquivo reenviado infla o extrato)."
            ),
            count=len(repetidos),
            alvos=[],
        )
    ]


def _sem_external_id(lancamentos: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """(6) Importado/sincronizado SEM `externalId` — a reimportacao nao e' barrada (§43)."""
    sem = [
        lancamento
        for lancamento in lancamentos
        if str(lancamento.get("source") or "") not in INTERNAL_SOURCES
        and lancamento.get("source")
        and not str(lancamento.get("externalId") or "").strip()
    ]
    if not sem:
        return []
    return [
        _item(
            "sem_external_id",
            title="Lancamento importado sem ID do provedor",
            text=(
                f"{len(sem)} lancamento(s) importado(s) ficaram sem `externalId`: reimportar o mesmo "
                "arquivo pode duplica-los. Leia o \"ID da operacao\" do extrato ao importar."
            ),
            count=len(sem),
            alvos=[str(lancamento.get("id")) for lancamento in sem],
        )
    ]
# ⚙️ [FIM: DOMÍNIO - LACUNAS - LOTE E EXTERNAL ID]


# ⚙️ [INÍCIO: DOMÍNIO - LACUNAS - LACUNAS DO WORKSPACE]
def lacunas_do_workspace(
    db: Session, *, workspace_ids: list[str] | None = None
) -> list[dict[str, Any]]:
    """As SEIS lacunas do(s) workspace(s) — lista vazia quando esta tudo saudavel.

    SOMENTE-LEITURA: nada e' criado/corrigido aqui. A tela usa o `kind` para decidir o botao
    (corrigir a conta, converter em transferencia, desfazer o lote...).
    """
    contas = _do_workspace(db, Account, workspace_ids)
    lancamentos = _do_workspace(db, Transaction, workspace_ids)
    lotes = (
        [lote.to_dict() for lote in db.execute(select(ImportJob)).scalars().all()]
        if workspace_ids is None
        else [
            lote.to_dict()
            for lote in db.execute(
                select(ImportJob).where(
                    ImportJob.workspaceId.in_(
                        [str(identificador) for identificador in workspace_ids if identificador]
                    )
                )
            )
            .scalars()
            .all()
        ]
    )
    ids_de_conta = {str(conta.get("id")) for conta in contas}

    lacunas: list[dict[str, Any]] = []
    lacunas += _contas_com_saldo_negativo(contas)
    lacunas += _lancamentos_com_conta_inexistente(lancamentos, ids_de_conta)
    lacunas += _pote_fora_de_transferencia(lancamentos)
    lacunas += _lotes_duplicados(lotes)
    lacunas += _contas_que_nao_fecham(db, contas)
    lacunas += _sem_external_id(lancamentos)
    return lacunas
# ⚙️ [FIM: DOMÍNIO - LACUNAS - LACUNAS DO WORKSPACE]
# ⚙️ [FIM: DOMÍNIO - LACUNAS]

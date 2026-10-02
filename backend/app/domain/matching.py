# ⚙️ [INÍCIO: DOMÍNIO - MATCHING]
"""Pareamento das duas pontas (§52).

Uma transferencia entre DUAS contas conectadas chega do banco como duas linhas soltas: a saida
numa conta e a entrada na outra. Soltas, as duas inflam receitas e despesas — na tela de Contas
um Pix entre contas proprias aparece como gasto E como ganho, embora nada tenha saido do
patrimonio.

O pareamento funde o par em UM lancamento `transfer`, que o modelo ja sabe tratar (conta de
origem + destino, com o efeito nas duas pontas em `apply_effect`):

- a perna de SAIDA vira a linha canonica (`accountId` = origem, `toAccountId` = destino);
- a perna de ENTRADA e absorvida: sai da tabela e o `externalId` dela fica registrado em
  `absorbedExternalIds`, para a sincronizacao seguinte nao reimportar o que foi fundido.

O SALDO NAO PRECISA DE AJUSTE: antes o par aplicava `-valor` na origem (despesa) e `+valor` no
destino (receita); depois, a transferencia aplica exatamente os mesmos dois efeitos.

Tres cuidados de seguranca:
1. **Ambigua nao pareia.** Se houver mais de um candidato igualmente bom, o app NAO escolhe —
   quem decide e o usuario (na Conciliação).
2. **Lancamento assumido pelo usuario (`userEdited`) nao pareia** (§50): a escolha dele vence.
3. So pareia perna IMPORTADA com perna IMPORTADA: um lancamento digitado a mao e um do extrato
   com o mesmo valor nao tem relacao comprovada.

Desfazer: basta converter a linha de volta para receita/despesa e remover o id absorvido. Na
sincronizacao seguinte o banco reimporta a perna — os FATOS vem do banco, que e a fonte da
verdade.
"""
from __future__ import annotations

from datetime import date
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Transaction
from .provenance import is_imported

# Centavo de folga e janela curta: transferencia entre contas proprias acontece no mesmo dia ou
# em um ou dois dias (fim de semana, feriado, fuso do provedor).
TOLERANCIA = 0.01
JANELA_DE_DIAS = 3

OPOSTO = {"expense": "income", "income": "expense"}


# ⚙️ [INÍCIO: DOMÍNIO - MATCHING - DISTANCIA EM DIAS]
def _distancia_em_dias(uma: str, outra: str) -> int | None:
    """Diferenca em dias entre duas datas ISO (absoluta). `None` se alguma for invalida."""
    try:
        return abs((date.fromisoformat(uma) - date.fromisoformat(outra)).days)
    except (TypeError, ValueError):
        return None
# ⚙️ [FIM: DOMÍNIO - MATCHING - DISTANCIA EM DIAS]


# ⚙️ [INÍCIO: DOMÍNIO - MATCHING - E PERNA PAREAVEL]
def _e_perna_pareavel(leg: Transaction) -> bool:
    """So sai/entrada paga, importada, sem par e nao assumida pelo usuario."""
    if leg.type not in OPOSTO:
        return False
    if leg.status != "paid":
        return False
    if leg.transferGroupId:
        return False
    if leg.userEdited:
        return False
    return is_imported(leg)
# ⚙️ [FIM: DOMÍNIO - MATCHING - E PERNA PAREAVEL]


# ⚙️ [INÍCIO: DOMÍNIO - MATCHING - CANDIDATOS DE PAREAMENTO]
def candidatos_de_pareamento(db: Session, leg: Transaction) -> list[Transaction]:
    """Pernas do OUTRO lado que podem ser o par desta, da mais proxima para a mais distante."""
    if not _e_perna_pareavel(leg):
        return []

    statement = select(Transaction).where(
        Transaction.id != leg.id,
        Transaction.workspaceId == leg.workspaceId,
        Transaction.type == OPOSTO[leg.type],
        Transaction.status == "paid",
        Transaction.accountId != leg.accountId,
        Transaction.transferGroupId.is_(None),
        Transaction.userEdited.is_(False),
    )
    candidatos = []
    for outro in db.execute(statement).scalars().all():
        if not _e_perna_pareavel(outro):
            continue
        if abs(float(outro.amount) - float(leg.amount)) > TOLERANCIA:
            continue
        distancia = _distancia_em_dias(leg.date, outro.date)
        if distancia is None or distancia > JANELA_DE_DIAS:
            continue
        candidatos.append((distancia, outro))
    return [outro for _, outro in sorted(candidatos, key=lambda par: par[0])]
# ⚙️ [FIM: DOMÍNIO - MATCHING - CANDIDATOS DE PAREAMENTO]


# ⚙️ [INÍCIO: DOMÍNIO - MATCHING - FUNDIR]
def _fundir(db: Session, leg: Transaction, par: Transaction) -> Transaction | None:
    """Funde DUAS pernas (tipos opostos) numa `transfer` e devolve a linha canonica.

    A linha canonica e a de SAIDA: e ela que da a direcao (origem -> destino). A perna de ENTRADA
    e absorvida: sai da tabela e o `externalId` fica em `absorbedExternalIds` (para a sincronizacao
    seguinte nao reimportar o que foi fundido). Extraido de `parear` para o `parear_workspace`
    reusar a MESMA mutacao sem reconsultar o banco.
    """
    saida, entrada = (leg, par) if leg.type == "expense" else (par, leg)
    if saida.type != "expense":
        return None

    grupo = saida.transferGroupId or f"trf-{uuid4().hex[:12]}"
    saida.type = "transfer"
    saida.toAccountId = entrada.accountId
    saida.transferGroupId = grupo
    if entrada.externalId:
        saida.absorbedExternalIds = [*saida.absorbedExternalIds, entrada.externalId]

    db.delete(entrada)
    db.flush()
    return saida
# ⚙️ [FIM: DOMÍNIO - MATCHING - FUNDIR]


# ⚙️ [INÍCIO: DOMÍNIO - MATCHING - PAREAR]
def parear(db: Session, leg: Transaction) -> Transaction | None:
    """Funde o par desta perna em um lancamento `transfer` e devolve a linha canonica.

    Nao pareia quando nao ha par ou quando ha mais de um candidato igualmente bom (ambiguidade):
    decidir por conta propria seria trocar um numero inflado por um numero errado.
    """
    candidatos = candidatos_de_pareamento(db, leg)
    if not candidatos:
        return None
    if len(candidatos) > 1 and _distancia_em_dias(leg.date, candidatos[0].date) == _distancia_em_dias(
        leg.date, candidatos[1].date
    ):
        return None  # empate: fica para o usuario decidir

    return _fundir(db, leg, candidatos[0])
# ⚙️ [FIM: DOMÍNIO - MATCHING - PAREAR]


# ⚙️ [INÍCIO: DOMÍNIO - MATCHING - PAREAR WORKSPACE]
def _pernas_para_parear(db: Session, workspace_id: str) -> list[Transaction]:
    """Pernas candidatas do workspace, da mais antiga para a mais nova."""
    return (
        db.execute(
            select(Transaction)
            .where(
                Transaction.workspaceId == workspace_id,
                Transaction.transferGroupId.is_(None),
                Transaction.userEdited.is_(False),
            )
            .order_by(Transaction.date)
        )
        .scalars()
        .all()
    )


def parear_workspace(db: Session, workspace_id: str) -> int:
    """Pareia o que da para pareiar no workspace inteiro (inclusive lancamentos antigos).

    Devolve quantos pares foram fundidos.

    OTIMIZACAO: as pernas sao carregadas UMA vez e o casamento acontece em MEMORIA. Alem do indice
    por TIPO, os candidatos sao indexados por CENTAVO do valor (`por_tipo_cent`): cada perna so
    procura par no bucket do seu centavo (mais os vizinhos +-1, para a folga de 1 centavo). O
    CONJUNTO de candidatas e o MESMO (o filtro de valor ja existia), entao o desempate e o RESULTADO
    nao mudam (`backend/tests/test_matching.py` trava isso) — mas o custo cai de O(H^2) (varrer
    TODAS as pernas do tipo oposto) para O(H) (so o bucket).
    """
    legs = _pernas_para_parear(db, workspace_id)

    # Indice dos candidatos por TIPO e por CENTAVO do valor. `legs` ja vem na ordem de varredura,
    # entao cada bucket preserva a ordem que o banco entregava para os desempates.
    por_tipo_cent: dict[str, dict[int, list[Transaction]]] = {"expense": {}, "income": {}}
    for perna in legs:
        if _e_perna_pareavel(perna):
            cent = round(float(perna.amount) * 100)
            por_tipo_cent[perna.type].setdefault(cent, []).append(perna)

    fundidos = 0
    for leg in legs:
        if not _e_perna_pareavel(leg):
            continue

        cent = round(float(leg.amount) * 100)
        buckets = por_tipo_cent.get(OPOSTO.get(leg.type, ""), {})

        candidatos: list[tuple[int, Transaction]] = []
        for delta in (-1, 0, 1):
            for outro in buckets.get(cent + delta, []):
                if outro is leg or outro.accountId == leg.accountId:
                    continue
                if not _e_perna_pareavel(outro):
                    continue
                if abs(float(outro.amount) - float(leg.amount)) > TOLERANCIA:
                    continue
                distancia = _distancia_em_dias(leg.date, outro.date)
                if distancia is None or distancia > JANELA_DE_DIAS:
                    continue
                candidatos.append((distancia, outro))

        if not candidatos:
            continue
        candidatos.sort(key=lambda par: par[0])
        if len(candidatos) > 1 and candidatos[0][0] == candidatos[1][0]:
            continue  # empate: quem decide e o usuario

        par = candidatos[0][1]
        # Tipos ANTES da mutacao (a perna de saida vira `transfer`): e por eles que o indice e
        # limpo, para as duas pernas nao voltarem a ser candidatas.
        tipo_leg, tipo_par = leg.type, par.type
        if _fundir(db, leg, par) is not None:
            for perna, tipo in ((leg, tipo_leg), (par, tipo_par)):
                bucket = por_tipo_cent.get(tipo, {}).get(round(float(perna.amount) * 100))
                if bucket and perna in bucket:
                    bucket.remove(perna)
            fundidos += 1

    return fundidos
# ⚙️ [FIM: DOMÍNIO - MATCHING - PAREAR WORKSPACE]
# ⚙️ [FIM: DOMÍNIO - MATCHING]

# ⚙️ [INÍCIO: DOMÍNIO - CONCILIATION]
'''Transferencias SEM CONTRAPARTE — os casos que a Conciliacao (§44) precisa resolver.

Uma transferencia pode chegar do extrato sem a outra ponta: o provedor move dinheiro entre a
carteira e um POTE (cofrinho) que o app nao tem, ou a conta de destino foi APAGADA depois da
importacao. Sem a ponta, o dinheiro anda sem o Saldo sentir (§59) — e o usuario precisa dizer
para onde foi/veio (ou que nao era transferencia).

Este modulo SO DETECTA (leitura pura). A resolucao acontece na Conciliacao, pelo FLUXO UNICO de
escrita (routers/transactions.py::conciliar_transferencia).
'''
from __future__ import annotations

from datetime import date, timedelta
from typing import Any

from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session

from ..models import Account, Transaction
from .categorization import nomenclatura_casa
from .provenance import INTERNAL_SOURCES
from .search import busca_em_todas_as_colunas


MOTIVO_SEM_DESTINO = 'SEM_DESTINO'
MOTIVO_ORIGEM_INEXISTENTE = 'ORIGEM_INEXISTENTE'
MOTIVO_SEM_ORIGEM = 'SEM_ORIGEM'


# ETAPAS da cascata (§44). `triagem` e o valor de APRESENTACAO da coluna NULA (`NULL` no banco):
# o importado/sincronizado nasce sem etapa e o primeiro passo e CLASSIFICAR o tipo.
ETAPA_TRIAGEM = 'triagem'
ETAPA_RECEITA = 'receita'
ETAPA_TRANSFERENCIA = 'transferencia'
ETAPA_CATEGORIA = 'categoria'
ETAPA_CONCLUIDO = 'concluido'

# Ordem da cascata (triagem primeiro; concluidos por ultimo).
ETAPAS = (ETAPA_TRIAGEM, ETAPA_RECEITA, ETAPA_TRANSFERENCIA, ETAPA_CATEGORIA, ETAPA_CONCLUIDO)


# ⚙️ [INÍCIO: DOMÍNIO - CONCILIATION - ETAPA PARA TIPO]
def etapa_para_tipo(tipo: str) -> str:
    '''A ETAPA em que um lancamento entra depois da TRIAGEM, pelo tipo decidido (§44).

    - receita  -> falta a CONTA (onde o dinheiro entrou);
    - transferencia -> faltam as PONTAS (origem/destino);
    - despesa (e qualquer outro) -> falta a CATEGORIA.
    '''
    if tipo == 'transfer':
        return ETAPA_TRANSFERENCIA
    if tipo == 'income':
        return ETAPA_RECEITA
    return ETAPA_CATEGORIA
# ⚙️ [FIM: DOMÍNIO - CONCILIATION - ETAPA PARA TIPO]


# ⚙️ [INÍCIO: DOMÍNIO - CONCILIATION - ETAPA DA LINHA]
def etapa_da_linha(linha: Transaction) -> str:
    '''A etapa de UM lancamento: a coluna gravada, com `NULL` apresentado como `triagem`.'''
    return str(linha.conciliationStage or '') or ETAPA_TRIAGEM
# ⚙️ [FIM: DOMÍNIO - CONCILIATION - ETAPA DA LINHA]


# ⚙️ [INÍCIO: DOMÍNIO - CONCILIATION - ITEM DA FILA]
def item_da_conciliacao(linha: Transaction) -> dict[str, Any]:
    '''O item que a tela de Conciliacao recebe: o lancamento INTEIRO + a `etapa`.

    O `motivo` (quando e transferencia) e decidido por quem tem as CONTAS em maos
    (`fila_da_conciliacao`), porque so ela sabe se a ponta citada ainda existe.
    '''
    item = linha.to_dict()
    item['etapa'] = etapa_da_linha(linha)
    return item
# ⚙️ [FIM: DOMÍNIO - CONCILIATION - ITEM DA FILA]


# ⚙️ [INÍCIO: DOMÍNIO - CONCILIATION - FILTROS]
def _condicao_da_fila(
    *,
    externos: Any,
    busca: str | None = None,
    de: str | None = None,
    ate: str | None = None,
    conta: str | None = None,
    tipo: str | None = None,
    valor_min: float | None = None,
    valor_max: float | None = None,
):
    '''Condicao UNICA dos filtros da fila — a MESMA na contagem e na lista.

    A `busca` reusa a regua da tela de Transacoes (`domain.search`), entao o termo encontra nome
    atual, nome ORIGINAL, contrapartes, categoria/conta, data e valor — sem uma segunda busca.
    '''
    condicoes: list[Any] = [externos]
    termo = str(busca or '').strip()
    if termo:
        condicoes.append(busca_em_todas_as_colunas(termo))
    data_de = str(de or '').strip()
    if data_de:
        condicoes.append(Transaction.date >= data_de)
    data_ate = str(ate or '').strip()
    if data_ate:
        condicoes.append(Transaction.date <= data_ate)
    conta_id = str(conta or '').strip()
    if conta_id:
        condicoes.append(
            or_(Transaction.accountId == conta_id, Transaction.toAccountId == conta_id)
        )
    tipo_normalizado = str(tipo or '').strip()
    if tipo_normalizado:
        condicoes.append(Transaction.type == tipo_normalizado)
    if valor_min is not None:
        condicoes.append(Transaction.amount >= valor_min)
    if valor_max is not None:
        condicoes.append(Transaction.amount <= valor_max)
    return and_(*condicoes)
# ⚙️ [FIM: DOMÍNIO - CONCILIATION - FILTROS]


# ⚙️ [INÍCIO: DOMÍNIO - CONCILIATION - CONTAR POR ETAPA]
def _contar_por_etapa(
    db: Session,
    condicao: Any,
    *,
    etapa_da_coluna: Any,
    desde: str,
) -> dict[str, int]:
    '''Contagem por etapa do conjunto que casa com `condicao` (sem carregar linha).'''
    contagem = select(etapa_da_coluna, func.count()).where(condicao)
    if desde:
        contagem = contagem.where(
            or_(
                Transaction.conciliationStage.is_(None),
                Transaction.conciliationStage != ETAPA_CONCLUIDO,
                Transaction.date >= desde,
            )
        )
    counts: dict[str, int] = {etapa: 0 for etapa in ETAPAS}
    for etapa, total in db.execute(contagem.group_by(etapa_da_coluna)).all():
        chave = str(etapa or '') or ETAPA_TRIAGEM
        if chave not in counts:
            chave = ETAPA_TRIAGEM
        counts[chave] += int(total or 0)
    return counts
# ⚙️ [FIM: DOMÍNIO - CONCILIATION - CONTAR POR ETAPA]


# ⚙️ [INÍCIO: DOMÍNIO - CONCILIATION - FILA]
def fila_da_conciliacao(
    db: Session,
    workspace_id: str,
    limite: int = 200,
    dias_concluidos: int = 0,
    busca: str | None = None,
    de: str | None = None,
    ate: str | None = None,
    conta: str | None = None,
    tipo: str | None = None,
    valor_min: float | None = None,
    valor_max: float | None = None,
) -> dict[str, Any]:
    '''A CASCATA inteira de um workspace (§44): os itens agrupados por ETAPA + os contadores.

    PERFORMANCE (etapa F do carregamento) — antes esta funcao lia TODOS os lancamentos de fora do
    workspace (inclusive o historico inteiro de concluidos) e so' DEPOIS cortava a lista em Python:
    o custo crescia com o tamanho do historico, para sempre. Agora:

    1. os CONTADORES saem de UMA consulta (`GROUP BY` da etapa), sem trazer linha;
    2. cada etapa faz a SUA consulta com `LIMIT` — a tela nao precisa do historico inteiro;
    3. "Concluidos" aceita uma JANELA (`dias_concluidos`; `0` = sem janela) — e' o bloco que cresce
       sem parar, e ja' foi revisado quando foi concluido.

    Os FILTROS (termo, periodo, conta, tipo e valor) valem para a contagem E para a lista — a
    mesma regua. `countsTotais` continua sendo o retrato SEM filtro, para a tela poder dizer
    "3 de 120" sem mentir.
    '''
    externos = and_(
        Transaction.workspaceId == workspace_id,
        Transaction.source.notin_(INTERNAL_SOURCES),
    )
    contas_existem = {
        str(identificador)
        for identificador in db.execute(
            select(Account.id).where(Account.workspaceId == workspace_id)
        ).scalars().all()
    }

    etapa_da_coluna = func.coalesce(Transaction.conciliationStage, ETAPA_TRIAGEM)
    desde = (
        (date.today() - timedelta(days=dias_concluidos)).isoformat()
        if dias_concluidos > 0
        else ''
    )

    filtro = _condicao_da_fila(
        externos=externos,
        busca=busca,
        de=de,
        ate=ate,
        conta=conta,
        tipo=tipo,
        valor_min=valor_min,
        valor_max=valor_max,
    )

    # 1) CONTADORES: o total (sem filtro) e o recorte filtrado, com a MESMA consulta.
    counts_totais = _contar_por_etapa(
        db, externos, etapa_da_coluna=etapa_da_coluna, desde=desde
    )
    tem_filtros = bool(
        str(busca or '').strip()
        or str(de or '').strip()
        or str(ate or '').strip()
        or str(conta or '').strip()
        or str(tipo or '').strip()
        or valor_min is not None
        or valor_max is not None
    )
    counts = (
        _contar_por_etapa(db, filtro, etapa_da_coluna=etapa_da_coluna, desde=desde)
        if tem_filtros
        else counts_totais
    )

    # 2) ITENS por etapa, cada um com LIMIT.
    grupos: dict[str, list[dict[str, Any]]] = {etapa: [] for etapa in ETAPAS}
    for etapa in ETAPAS:
        consulta = select(Transaction).where(filtro)
        if etapa == ETAPA_TRIAGEM:
            consulta = consulta.where(
                or_(
                    Transaction.conciliationStage.is_(None),
                    Transaction.conciliationStage.notin_(ETAPAS[1:]),
                )
            )
        else:
            consulta = consulta.where(Transaction.conciliationStage == etapa)
        if etapa == ETAPA_CONCLUIDO and desde:
            consulta = consulta.where(Transaction.date >= desde)

        linhas = (
            db.execute(
                consulta.order_by(Transaction.date.desc(), Transaction.id).limit(limite)
            )
            .scalars()
            .all()
        )
        for linha in linhas:
            item = item_da_conciliacao(linha)
            if etapa == ETAPA_TRANSFERENCIA:
                origem = str(linha.accountId or '')
                destino = str(linha.toAccountId or '')
                if origem and origem not in contas_existem:
                    item['motivo'] = MOTIVO_ORIGEM_INEXISTENTE
                elif not origem and destino:
                    # Entrada marcada como transferencia: a conta conhecida e' o DESTINO.
                    item['motivo'] = MOTIVO_SEM_ORIGEM
                elif not destino:
                    item['motivo'] = MOTIVO_SEM_DESTINO
            grupos[etapa].append(item)

    return {
        'grupos': grupos,
        'counts': counts,
        'countsTotais': counts_totais,
        'diasConcluidos': dias_concluidos,
    }
# ⚙️ [FIM: DOMÍNIO - CONCILIATION - FILA]


# ⚙️ [INÍCIO: DOMÍNIO - CONCILIATION - CONDICAO]
def condicao_sem_contraparte():
    '''Condicao SQL da transferencia sem contraparte — a MESMA regua do helper.'''
    origem_valida = Transaction.accountId.in_(select(Account.id))
    destino_valido = Transaction.toAccountId.in_(select(Account.id))
    return and_(
        Transaction.type == 'transfer',
        or_(
            Transaction.toAccountId.is_(None),
            Transaction.toAccountId == '',
            Transaction.accountId.is_(None),
            Transaction.accountId == '',
            ~origem_valida,
            ~destino_valido,
        ),
    )
# ⚙️ [FIM: DOMÍNIO - CONCILIATION - CONDICAO]


# ⚙️ [INÍCIO: DOMÍNIO - CONCILIATION - DETECTAR]
def transferencias_sem_contraparte(db: Session, workspace_id: str) -> list[dict[str, Any]]:
    '''Lista as transferencias do workspace cuja contraparte o app NAO conhece.'''
    contas = {
        str(identificador)
        for identificador in db.execute(
            select(Account.id).where(Account.workspaceId == workspace_id)
        ).scalars().all()
    }
    linhas = (
        db.execute(
            select(Transaction)
            .where(
                Transaction.workspaceId == workspace_id,
                Transaction.type == 'transfer',
            )
            .order_by(Transaction.date.desc())
        )
        .scalars()
        .all()
    )
    casos: list[dict[str, Any]] = []
    for linha in linhas:
        origem = str(linha.accountId or '')
        destino = str(linha.toAccountId or '')
        origem_existe = bool(origem) and origem in contas
        destino_existe = bool(destino) and destino in contas
        if destino and destino_existe and origem and origem_existe:
            continue
        motivo = MOTIVO_SEM_DESTINO
        if origem and not origem_existe:
            motivo = MOTIVO_ORIGEM_INEXISTENTE
        elif not origem and destino:
            motivo = MOTIVO_SEM_ORIGEM
        casos.append(
            {
                'transactionId': str(linha.id),
                'date': str(linha.date or ''),
                'description': str(linha.description or ''),
                'amount': float(linha.amount or 0),
                'accountId': origem,
                'toAccountId': destino,
                'accountExists': origem_existe,
                'toAccountExists': destino_existe,
                'motivo': motivo,
                'reconciled': bool(linha.reconciled),
            }
        )
    return casos
# ⚙️ [FIM: DOMÍNIO - CONCILIATION - DETECTAR]


# ⚙️ [INÍCIO: DOMÍNIO - CONCILIATION - NOMENCLATURA]
def lancamentos_da_nomenclatura(
    db: Session,
    workspace_id: str,
    chaves: list[dict[str, Any]],
    *,
    excluir_ids: set[str] | None = None,
    limite: int = 2000,
) -> list[Transaction]:
    '''Lancamentos do workspace cujo NOME casa com alguma nomenclatura ensinada (§44/§45).

    LEITURA PURA: a escrita continua na rota, pelo fluxo unico (`domain.lancamentos.atualizar`).
    A regua e' a MESMA da regra permanente (`categorization.nomenclatura_casa`): `kind` + palavra
    normalizada + similaridade, com a descricao como reserva. `excluir_ids` tira os lancamentos que
    a propria modal acabou de conciliar (eles nao sao "outros").
    '''
    excluidos = {str(item) for item in (excluir_ids or set()) if str(item).strip()}
    if not chaves:
        return []
    linhas = (
        db.execute(
            select(Transaction)
            .where(Transaction.workspaceId == workspace_id)
            .order_by(Transaction.date.desc())
        )
        .scalars()
        .all()
    )
    achados: list[Transaction] = []
    for linha in linhas:
        if str(linha.id) in excluidos:
            continue
        if any(
            nomenclatura_casa(
                chave.get('pattern'),
                linha,
                kind=str(chave.get('kind') or ''),
                counterparty_id=str(chave.get('counterpartyId') or ''),
                tipo='both',
            )
            for chave in chaves
        ):
            achados.append(linha)
            if len(achados) >= limite:
                break
    return achados
# ⚙️ [FIM: DOMÍNIO - CONCILIATION - NOMENCLATURA]
# ⚙️ [FIM: DOMÍNIO - CONCILIATION]
# 🔄 [INÍCIO: ROTA - CONCILIATION]
'''Conciliacao em CASCATA (§44).

O lancamento IMPORTADO/sincronizado percorre a cascata:

- TRIAGEM (a etapa nasce vazia): o usuario diz se e RECEITA, TRANSFERENCIA ou DESPESA;
- RECEITA: falta escolher a CONTA onde o dinheiro entrou;
- TRANSFERENCIA: faltam as PONTAS (origem = o que sai; destino = o que entra);
- CATEGORIA: falta a CATEGORIA (de despesa OU de receita ja com conta);
- CONCLUIDO: terminou (sai da cascata).

Uma transferencia pode chegar do extrato sem a outra ponta (o POTE do Mercado Pago que o app nao
tem, ou a conta de destino que foi APAGADA) — daí a resolucao das PONTAS.

A REGUA de escrita e a mesma do resto do app: `domain.lancamentos.atualizar` (reverte/aplica saldo e
marca `userEdited`, §50), `balances.assert_pagamento_em_conta_corrente` (§59) e re-base do saldo
(`saldo_das_movimentacoes`) das contas `app` tocadas.
'''
from __future__ import annotations

from datetime import date

from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from ..db import get_db
from ..domain.balances import assert_pagamento_em_conta_corrente, saldo_das_movimentacoes
from ..domain.categorization import decisao_nao_sobrescrivivel, orientar_par_ensinado
from ..domain.conciliation import (
    ETAPA_CATEGORIA,
    ETAPA_CONCLUIDO,
    ETAPA_TRANSFERENCIA,
    etapa_para_tipo,
    fila_da_conciliacao,
    lancamentos_da_nomenclatura,
    transferencias_sem_contraparte,
)
from ..domain.ignored import registrar_desfeitos
from ..domain.lancamentos import (
    atualizar as atualizar_lancamento,
    categoria_de_transferencia,
    remover as remover_lancamento,
)
from ..domain.provenance import assert_editable
from ..models import Account, Category, Transaction
from ..security import get_current_user_id, owned_workspace_ids

router = APIRouter(prefix='/api/conciliation', tags=['conciliation'])

# Teto da replicacao para os lancamentos de mesmo nome (mesma ordem de grandeza da regra, §45).
LIMITE_DA_NOMENCLATURA = 2000


# 🔄 [INÍCIO: ROTA - CONCILIATION - ACHAR]
def _achar(db: Session, transaction_id: str, user_id: str | None) -> Transaction:
    '''Carrega o lancamento e confere a posse.'''
    row = db.get(Transaction, transaction_id)
    if row is None:
        raise HTTPException(404, 'Transacao nao encontrada.')
    if user_id is not None and row.workspaceId not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, 'Acesso negado.')
    return row
# 🔄 [FIM: ROTA - CONCILIATION - ACHAR]


# 🔄 [INÍCIO: ROTA - CONCILIATION - REBASEAR]
def _rebasear(db: Session, row: Transaction) -> None:
    '''Re-baseia o saldo DAS CONTAS `app` tocadas (§48/§F1) — cura resíduo dos casos antigos.

    Conta `app` tem o saldo DERIVADO das movimentacoes; conta `institution` (Open Finance) tem o
    saldo da instituicao e NAO e tocada.
    '''
    for conta_id in {str(c) for c in (row.accountId, row.toAccountId) if c}:
        conta = db.get(Account, conta_id)
        if conta is not None and getattr(conta, 'balanceSource', 'app') == 'app':
            conta.balance = saldo_das_movimentacoes(db, conta.id)
# 🔄 [FIM: ROTA - CONCILIATION - REBASEAR]


# 🔄 [INÍCIO: ROTA - CONCILIATION - APLICAR EDICAO]
def _aplicar(db: Session, row: Transaction, dados: dict[str, Any]) -> None:
    '''Escreve pela REGUA do app: §50 (o que e do usuario pode mudar), §59 (pago so em corrente).'''
    try:
        assert_editable(row, dados)
    except ValueError as exc:
        raise HTTPException(409, str(exc)) from exc

    try:
        assert_pagamento_em_conta_corrente(db, {**row.to_dict(), **dados})
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc

    atualizar_lancamento(db, row, dados)
# 🔄 [FIM: ROTA - CONCILIATION - APLICAR EDICAO]


# 🔄 [INÍCIO: ROTA - CONCILIATION - DADOS DA ACAO]
# 🔄 [INÍCIO: ROTA - CONCILIATION - PONTAS NA TRIAGEM]
def _pontas_da_triagem(
    db: Session, row: Transaction, params: dict[str, Any], dados: dict[str, Any]
) -> dict[str, Any]:
    '''§44 — a TRIAGEM pode completar as PONTAS na MESMA escrita.

    `origemId`/`destinoId` vem da propria linha ("Conciliar (1 passo)"). A ponta que o extrato
    ja' conhece entra sozinha (a direcao vem do sinal, `_dados_classify`). Com as DUAS pontas o
    item CONCLUI — transferencia e' neutra e nao passa pela categoria; com UMA, ele segue na
    etapa TRANSFERENCIA, como antes.

    A conta informada precisa existir no MESMO workspace (404). ORIGEM = DESTINO e' permitido
    quando a semantica e' Resgate/Aplicacao (§45): o par identico fica NEUTRO (nem receita, nem
    saldo). Na transferencia COMUM continua 422 — ali a mesma conta seria credito sem contrapartida
    (§47). Transferencia JA' completa com origem == destino continua valendo pelo mesmo motivo.
    '''
    kind = str(params.get('transferKind') or '').strip().lower()
    par_neutro = kind in ('resgate', 'aplicacao')
    origem_param = str(params.get('origemId') or '').strip()
    destino_param = str(params.get('destinoId') or '').strip()
    for conta_id in (origem_param, destino_param):
        if not conta_id:
            continue
        conta = db.get(Account, conta_id)
        if conta is None or conta.workspaceId != row.workspaceId:
            raise HTTPException(404, 'Conta nao encontrada.')

    origem_base = dados['accountId'] if 'accountId' in dados else row.accountId
    destino_base = dados['toAccountId'] if 'toAccountId' in dados else row.toAccountId
    origem = origem_param or str(origem_base or '').strip()
    destino = destino_param or str(destino_base or '').strip()

    if (
        (origem_param or destino_param)
        and origem
        and destino
        and origem == destino
        and not par_neutro
    ):
        raise HTTPException(
            422,
            'A origem e o destino nao podem ser a MESMA conta (vira credito sem contrapartida). '
            'Para movimentar dentro da mesma conta, marque Resgate ou Aplicacao.',
        )

    resultado: dict[str, Any] = {}
    if origem:
        resultado['accountId'] = origem
    if destino:
        resultado['toAccountId'] = destino
    if origem and destino:
        resultado['conciliationStage'] = ETAPA_CONCLUIDO
    return resultado
# 🔄 [FIM: ROTA - CONCILIATION - PONTAS NA TRIAGEM]


def _dados_classify(
    db: Session, row: Transaction, params: dict[str, Any], user_id: str | None
) -> dict[str, Any]:
    '''§44 TRIAGEM: o `dados` da reclassificacao (compartilhado entre a rota unitaria e o LOTE).

    A DIRECAO da transferencia vem do SINAL do extrato: numa DESPESA a conta do lancamento e' a
    ORIGEM (falta o DESTINO); numa RECEITA ela e' o DESTINO (falta a ORIGEM). Sem esta troca, uma
    entrada marcada como transferencia seria lida como saida e o usuario escolheria a ponta errada.
    '''
    tipo = str(params.get('type') or '').strip().lower()
    if tipo not in ('income', 'expense', 'transfer'):
        raise HTTPException(422, 'type deve ser income, expense ou transfer.')
    sem_categoria = bool(params.get('semCategoria'))
    kind = str(params.get('transferKind') or '').strip().lower()
    if kind and tipo != 'transfer':
        raise HTTPException(422, 'transferKind so vale para type=transfer.')
    if kind and kind not in ('resgate', 'aplicacao'):
        raise HTTPException(422, 'transferKind deve ser resgate ou aplicacao.')
    dados: dict[str, Any] = {'type': tipo}
    tags_atuais = [str(tag) for tag in (row.tags or [])]
    tags_sem_kind = [tag for tag in tags_atuais if tag not in ('resgate', 'aplicacao')]
    if tipo == 'transfer':
        dados['categoryId'] = categoria_de_transferencia(db, user_id=user_id)
        dados['categorySource'] = 'system'
        dados['conciliationStage'] = ETAPA_TRANSFERENCIA
        conta = str(row.accountId or '').strip()
        if str(row.type or '') == 'income':
            # Entrou nesta conta: ela e' o DESTINO; falta a ORIGEM (de onde saiu).
            dados['accountId'] = ''
            dados['toAccountId'] = conta or row.toAccountId
        elif str(row.type or '') == 'expense':
            # Saiu desta conta: ela e' a ORIGEM; falta o DESTINO (para onde foi).
            dados['accountId'] = conta
            dados['toAccountId'] = None
        # Ja' era transferencia: preserva as pontas que o extrato/provedor trouxe.
        if kind:
            dados['tags'] = [*tags_sem_kind, kind]
        elif tags_sem_kind != tags_atuais:
            dados['tags'] = tags_sem_kind
        # §44 (Fase 2) — a TRIAGEM pode completar as PONTAS na MESMA escrita.
        dados.update(_pontas_da_triagem(db, row, params, dados))
    else:
        # Tipo diferente de transferencia zera o destino (nao faz sentido em receita/despesa).
        dados['toAccountId'] = None
        # §44: UMA escrita resolve a CONTA e a CATEGORIA (a tela nao tem mais etapas separadas).
        conta_param = str(params.get('accountId') or '').strip()
        if conta_param:
            conta = db.get(Account, conta_param)
            if conta is None or conta.workspaceId != row.workspaceId:
                raise HTTPException(404, 'Conta nao encontrada.')
            dados['accountId'] = conta_param
        categoria_param = str(params.get('categoryId') or '').strip()
        if categoria_param:
            categoria = db.get(Category, categoria_param)
            if categoria is None:
                raise HTTPException(404, 'Categoria nao encontrada.')
            if str(categoria.type or '') not in (tipo, 'both'):
                raise HTTPException(422, 'A categoria nao vale para este tipo de lancamento.')
            dados['categoryId'] = categoria_param
            # Escolha do usuario: a regra permanente nao sobrescreve depois (§45/§M9).
            dados['categorySource'] = 'manual'
        elif sem_categoria:
            # "Sem categoria" e' uma DECISAO (§64): limpa a categoria que veio do provedor/regra em
            # vez de deixar uma classificacao que o usuario acabou de recusar.
            dados['categoryId'] = ''
            dados['categorySource'] = ''
        # "Sem categoria" OU categoria escolhida CONCLUEM o item; sem nenhuma das duas ele segue na
        # etapa do tipo (receita -> falta a conta; despesa -> falta a categoria).
        dados['conciliationStage'] = (
            ETAPA_CONCLUIDO if (sem_categoria or categoria_param) else etapa_para_tipo(tipo)
        )
        # Sair de transferencia nao pode deixar a etiqueta de resgate/aplicacao para tras.
        if tags_sem_kind != tags_atuais:
            dados['tags'] = tags_sem_kind
    return dados


def _dados_account(db: Session, params: dict[str, Any]) -> dict[str, Any]:
    '''§44 etapa RECEITA: escolhe a CONTA; o item vai para CATEGORIA.'''
    conta = str(params.get('accountId') or '').strip()
    if conta and db.get(Account, conta) is None:
        raise HTTPException(404, 'Conta nao encontrada.')
    dados: dict[str, Any] = {'conciliationStage': ETAPA_CATEGORIA}
    if conta:
        dados['accountId'] = conta
    return dados


def _dados_category(params: dict[str, Any]) -> dict[str, Any]:
    '''§44 etapa CATEGORIA: define a categoria e CONCLUI o item.'''
    categoria = str(params.get('categoryId') or '').strip()
    dados: dict[str, Any] = {'conciliationStage': ETAPA_CONCLUIDO}
    if categoria:
        dados['categoryId'] = categoria
    return dados


def _dados_resolve(
    db: Session, row: Transaction, params: dict[str, Any], user_id: str | None
) -> dict[str, Any]:
    '''§44 RESOLVE uma transferencia sem contraparte: completa as PONTAS ou converte em receita/despesa.'''
    dados: dict[str, Any] = {}
    converter = str(params.get('converterPara') or '').strip().lower()
    if converter:
        if converter not in ('income', 'expense'):
            raise HTTPException(422, 'converterPara deve ser income ou expense.')
        dados['type'] = converter
        dados['toAccountId'] = None
        # Converter NAO era transferencia: a etapa segue o tipo (receita -> CONTA; despesa -> CATEGORIA).
        dados['conciliationStage'] = etapa_para_tipo(converter)
        tags_sem_kind = [tag for tag in (row.tags or []) if tag not in ('resgate', 'aplicacao')]
        if tags_sem_kind != list(row.tags or []):
            dados['tags'] = tags_sem_kind
        conta = str(params.get('accountId') or row.accountId or '').strip()
        if conta:
            dados['accountId'] = conta
    else:
        origem = str(params.get('origemId') or row.accountId or '').strip()
        destino = str(params.get('destinoId') or row.toAccountId or '').strip()
        if not destino and not origem:
            raise HTTPException(422, 'Informe a conta que falta (origemId/destinoId).')
        kind = str(params.get('transferKind') or '').strip().lower()
        if kind and kind not in ('resgate', 'aplicacao'):
            raise HTTPException(422, 'transferKind deve ser resgate ou aplicacao.')
        if origem and destino and origem == destino and not kind:
            raise HTTPException(
                422,
                'A origem e o destino nao podem ser a MESMA conta (vira credito sem contrapartida). '
                'Para movimentar dentro da mesma conta, marque Resgate ou Aplicacao.',
            )
        dados['type'] = 'transfer'
        if origem:
            dados['accountId'] = origem
        if destino:
            dados['toAccountId'] = destino
        if kind:
            # §45: par identico marcado como resgate/aplicacao fica NEUTRO (nao vira receita).
            tags_sem_kind = [
                tag for tag in (row.tags or []) if tag not in ('resgate', 'aplicacao')
            ]
            dados['tags'] = [*tags_sem_kind, kind]
        dados['categoryId'] = categoria_de_transferencia(db, user_id=user_id)
        dados['categorySource'] = 'system'
        dados['conciliationStage'] = ETAPA_CONCLUIDO
    return dados
# 🔄 [FIM: ROTA - CONCILIATION - DADOS DA ACAO]


# 🔄 [INÍCIO: ROTA - CONCILIATION - LISTAR]
@router.get('/transfers')
def listar_transferencias(
    workspaceId: str,
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> list[dict[str, Any]]:
    '''As transferencias IMPORTADAS do workspace cuja contraparte o app NAO conhece (§44).'''
    if user_id is not None and workspaceId not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, 'Acesso negado.')
    return transferencias_sem_contraparte(db, workspaceId)
# 🔄 [FIM: ROTA - CONCILIATION - LISTAR]


# 🔄 [INÍCIO: ROTA - CONCILIATION - FILTROS]
def _data_do_filtro(valor: str | None, campo: str) -> str | None:
    '''Normaliza/valida uma data ISO dos filtros (`YYYY-MM-DD`).'''
    texto = str(valor or '').strip()
    if not texto:
        return None
    try:
        return date.fromisoformat(texto).isoformat()
    except ValueError as exc:
        raise HTTPException(422, f'{campo} deve estar no formato YYYY-MM-DD.') from exc
# 🔄 [FIM: ROTA - CONCILIATION - FILTROS]


# 🔄 [INÍCIO: ROTA - CONCILIATION - FILA]
@router.get('/queue')
def fila(
    workspaceId: str = Query(..., alias='workspaceId'),
    limite: int = Query(200, ge=1, le=1000),
    dias_concluidos: int = Query(0, ge=0, le=3650, alias='diasConcluidos'),
    busca: str | None = Query(None, max_length=120),
    de: str | None = Query(None),
    ate: str | None = Query(None),
    conta: str | None = Query(None, max_length=120),
    tipo: str | None = Query(None),
    valor_min: float | None = Query(None, ge=0, alias='valorMin'),
    valor_max: float | None = Query(None, ge=0, alias='valorMax'),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    '''A CASCATA de um workspace: itens agrupados por ETAPA + contadores (§44).

    `limite` corta a LISTA de cada etapa (o contador continua sendo do conjunto completo) e
    `diasConcluidos` recorta o bloco **Concluídos** por data (`0` = sem janela) — e' o bloco que
    cresce sem parar e nao precisa do historico inteiro na tela.

    Os filtros (`busca`, `de`/`ate`, `conta`, `tipo`, `valorMin`/`valorMax`) usam a mesma regua na
    contagem e na lista; `busca` reaproveita a busca da tela de Transacoes (nome atual, nome
    original, contrapartes, categoria/conta, data e valor).
    '''
    if user_id is not None and workspaceId not in owned_workspace_ids(db, user_id):
        raise HTTPException(403, 'Acesso negado.')
    tipo_normalizado = str(tipo or '').strip().lower() or None
    if tipo_normalizado and tipo_normalizado not in ('income', 'expense', 'transfer'):
        raise HTTPException(422, 'tipo deve ser income, expense ou transfer.')
    data_de = _data_do_filtro(de, 'de')
    data_ate = _data_do_filtro(ate, 'ate')
    if data_de and data_ate and data_de > data_ate:
        raise HTTPException(422, 'de nao pode ser maior que ate.')
    if valor_min is not None and valor_max is not None and valor_min > valor_max:
        raise HTTPException(422, 'valorMin nao pode ser maior que valorMax.')
    return fila_da_conciliacao(
        db,
        workspaceId,
        limite=limite,
        dias_concluidos=dias_concluidos,
        busca=busca,
        de=data_de,
        ate=data_ate,
        conta=conta,
        tipo=tipo_normalizado,
        valor_min=valor_min,
        valor_max=valor_max,
    )
# 🔄 [FIM: ROTA - CONCILIATION - FILA]


# 🔄 [INÍCIO: ROTA - CONCILIATION - CLASSIFICAR]
@router.post('/{transaction_id}/classify')
def classificar(
    transaction_id: str,
    payload: dict[str, Any] = Body(default={}),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    '''TRIAGEM (§44): o usuario diz se e RECEITA, TRANSFERENCIA ou DESPESA.

    Com `semCategoria`, o item ja CONCLUI — sem passar pela etapa da categoria (§64: "sem
    categoria" e uma escolha legitima). Caso contrario ele cai na etapa do tipo
    (`etapa_para_tipo`): receita -> CONTA; transferencia -> PONTAS; despesa -> CATEGORIA.
    '''
    row = _achar(db, transaction_id, user_id)
    dados = _dados_classify(db, row, payload, user_id)
    _aplicar(db, row, dados)
    # `reconciled` e o ESPELHO booleano de "concluido" (compatibilidade do filtro §44).
    row.reconciled = row.conciliationStage == ETAPA_CONCLUIDO
    _rebasear(db, row)
    db.commit()
    db.refresh(row)
    return row.to_dict()
# 🔄 [FIM: ROTA - CONCILIATION - CLASSIFICAR]


# 🔄 [INÍCIO: ROTA - CONCILIATION - DEFINIR CONTA]
@router.post('/{transaction_id}/account')
def definir_conta(
    transaction_id: str,
    payload: dict[str, Any] = Body(default={}),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    '''Etapa RECEITA (§44): escolhe a CONTA onde o dinheiro entrou. O item passa a CATEGORIA.'''
    row = _achar(db, transaction_id, user_id)
    dados = _dados_account(db, payload)
    _aplicar(db, row, dados)
    row.reconciled = row.conciliationStage == ETAPA_CONCLUIDO
    _rebasear(db, row)
    db.commit()
    db.refresh(row)
    return row.to_dict()
# 🔄 [FIM: ROTA - CONCILIATION - DEFINIR CONTA]


# 🔄 [INÍCIO: ROTA - CONCILIATION - DEFINIR CATEGORIA]
@router.post('/{transaction_id}/category')
def definir_categoria(
    transaction_id: str,
    payload: dict[str, Any] = Body(default={}),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    '''Etapa CATEGORIA (§44): define a categoria (de despesa OU de receita) e CONCLUI o item.'''
    row = _achar(db, transaction_id, user_id)
    dados = _dados_category(payload)
    _aplicar(db, row, dados)
    row.reconciled = row.conciliationStage == ETAPA_CONCLUIDO
    db.commit()
    db.refresh(row)
    return row.to_dict()
# 🔄 [FIM: ROTA - CONCILIATION - DEFINIR CATEGORIA]


# 🔄 [INÍCIO: ROTA - CONCILIATION - DESCARTAR]
@router.post('/{transaction_id}/discard')
def descartar(
    transaction_id: str,
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, bool]:
    '''DESCARTA um lancamento que nao deveria existir (§44).

    Registra o `externalId` como DESFEITO (`ignored`, §R4) — para a sincronizacao do provedor nao
    recriar — e REMOVE pelo fluxo unico (`remover_lancamento` reverte o saldo). Conta `app` tocada
    e re-baseada.
    '''
    row = _achar(db, transaction_id, user_id)

    external_id = str(getattr(row, 'externalId', '') or '').strip()
    if external_id:
        registrar_desfeitos(db, row.workspaceId, [external_id], str(row.source or ''))

    removidas = {str(c) for c in (row.accountId, row.toAccountId) if c}
    remover_lancamento(db, row)
    db.flush()

    for conta_id in removidas:
        conta = db.get(Account, conta_id)
        if conta is not None and getattr(conta, 'balanceSource', 'app') == 'app':
            conta.balance = saldo_das_movimentacoes(db, conta.id)

    db.commit()
    return {'ok': True}
# 🔄 [FIM: ROTA - CONCILIATION - DESCARTAR]



# 🔄 [INÍCIO: ROTA - CONCILIATION - RESOLVER]
@router.post('/transfers/{transaction_id}/resolve')
def resolver_transferencia(
    transaction_id: str,
    payload: dict[str, Any] = Body(default={}),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    '''RESOLVE uma transferencia cuja contraparte o app NAO conhece (§44).

    A Conciliacao manda UMA das intencoes:

    - definir a ponta que falta (`destinoId` e/ou `origemId`): vira transferencia COMPLETA, com a
      categoria NEUTRA de transferencia;
    - `converterPara` (`income`/`expense`) + `accountId`: NAO era transferencia (saida/entrada real)
      — o tipo muda e o efeito no saldo segue o fluxo unico.

    Ao final marca `reconciled=true` e re-baseia o saldo das contas `app` tocadas.
    '''
    row = _achar(db, transaction_id, user_id)
    dados = _dados_resolve(db, row, payload, user_id)
    _aplicar(db, row, dados)
    row.reconciled = row.conciliationStage == ETAPA_CONCLUIDO
    db.flush()

    _rebasear(db, row)
    db.commit()
    db.refresh(row)
    return row.to_dict()
# 🔄 [FIM: ROTA - CONCILIATION - RESOLVER]


# 🔄 [INÍCIO: ROTA - CONCILIATION - CONCILIAR EM LOTE]
@router.post('/bulk')
def conciliar_em_lote(
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    '''CONCILIA VARIOS lancamentos numa UNICA operacao (uma transacao).

    A MESMA regua das rotas unitarias (`/classify`, `/account`, `/category`, `/transfers/{id}/resolve`)
    aplicada a uma LISTA de ids — cada item passa pelo FLUXO UNICO (`domain.lancamentos.atualizar`) e,
    no FIM, as contas `app` tocadas sao re-baseadas UMA vez (`saldo_das_movimentacoes`). Antes a tela
    fazia `for (id of ids) await acao(id)`: N requisicoes, N commits e N re-bases (a demora relatada).

    `action` = `classify` | `account` | `category` | `resolveTransfer`; `params` traz o alvo (tipo,
    conta, categoria, pontas...). Os helpers `_dados_*` sao os MESMOS das rotas unitarias — a paridade
    e por construcao, nao por copia.
    '''
    action = str(payload.get('action') or '').strip()
    params = payload.get('params') or {}
    ids = [str(item) for item in (payload.get('transactionIds') or []) if str(item).strip()]

    if action not in ('classify', 'account', 'category', 'resolveTransfer'):
        raise HTTPException(422, 'action deve ser classify, account, category ou resolveTransfer.')
    if not ids:
        return {'updated': 0, 'saldosReconciliados': 0}

    contas: set[str] = set()
    operados = 0
    for transaction_id in ids:
        row = _achar(db, transaction_id, user_id)
        if action == 'classify':
            dados = _dados_classify(db, row, params, user_id)
        elif action == 'account':
            dados = _dados_account(db, params)
        elif action == 'category':
            dados = _dados_category(params)
        else:
            dados = _dados_resolve(db, row, params, user_id)

        # Contas CITADAS antes e DEPOIS (a edicao pode mover a conta) — sao as que serao re-baseadas.
        contas |= {str(c) for c in (row.accountId, row.toAccountId) if c}
        _aplicar(db, row, dados)
        row.reconciled = row.conciliationStage == ETAPA_CONCLUIDO
        contas |= {str(c) for c in (row.accountId, row.toAccountId) if c}
        operados += 1

    db.flush()
    # RE-BASE das contas `app` tocadas UMA vez (mesma regua do `_rebasear` unitario, sem o N de commits).
    saldos = 0
    for conta_id in contas:
        conta = db.get(Account, conta_id)
        if conta is None or getattr(conta, 'balanceSource', 'app') != 'app':
            continue
        novo = saldo_das_movimentacoes(db, conta.id)
        if round(float(conta.balance or 0), 2) != novo:
            conta.balance = novo
            saldos += 1

    db.commit()
    return {'updated': operados, 'saldosReconciliados': saldos}
# 🔄 [FIM: ROTA - CONCILIATION - CONCILIAR EM LOTE]


# 🔄 [INÍCIO: ROTA - CONCILIATION - APLICAR AOS SEMELHANTES]
def _params_orientados(row: Transaction, params: dict[str, Any]) -> dict[str, Any]:
    '''O par ensinado e' SIMETRICO: a DIRECAO de CADA linha decide origem/destino (§47).

    Sem isto, replicar uma transferencia `accA -> accB` numa linha que ENTROU em `accA` aplicaria o
    par ao contrario. `trocar_quando_desconhecida=False` preserva o par literal quando a conta da
    linha e' outra (o usuario ensinou o par de proposito).
    '''
    if str(params.get('type') or '').strip().lower() != 'transfer':
        return params
    origem = str(params.get('origemId') or '').strip() or None
    destino = str(params.get('destinoId') or '').strip() or None
    if not origem or not destino:
        return params
    origem_linha, destino_linha = orientar_par_ensinado(
        origem,
        destino,
        str(row.type or ''),
        str(row.accountId or ''),
        trocar_quando_desconhecida=False,
    )
    return {**params, 'origemId': origem_linha or '', 'destinoId': destino_linha or ''}


@router.post('/apply-similar')
def aplicar_aos_semelhantes(
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    user_id: str | None = Depends(get_current_user_id),
) -> dict[str, Any]:
    '''REPLICA a decisao da Conciliacao nos lancamentos JA existentes de MESMO NOME (§44/§45).

    Diferente da regra permanente (`applyNow`), esta rota NAO cria regra para o futuro: aplica a
    resolucao UMA vez — inclusive o TIPO, a CONTA de receita/despesa e o "sem categoria". A
    nomenclatura vem da modal (uma por estabelecimento/descricao) e o casamento e' o mesmo da regra
    (`domain.categorization.nomenclatura_casa`).

    Respeita §50/§M9: `categorySource` `manual`/`system` nunca e' sobrescrito; `userEdited` e'
    respeitado em receita/despesa (na transferencia a intencao vence, como no `_reaplicar`). As
    contas `app` tocadas sao re-baseadas UMA vez, como no `/bulk`.
    '''
    referencias = [str(item) for item in (payload.get('referenceIds') or []) if str(item).strip()]
    if not referencias:
        raise HTTPException(422, 'Informe os lancamentos de referencia.')
    chaves = [
        {
            'kind': str(item.get('kind') or ''),
            'pattern': str(item.get('pattern') or ''),
            'counterpartyId': str(item.get('counterpartyId') or ''),
        }
        for item in (payload.get('keys') or [])
        if str(item.get('pattern') or '').strip()
    ]
    params = payload.get('params') or {}
    tipo = str(params.get('type') or '').strip().lower()
    if tipo not in ('income', 'expense', 'transfer'):
        raise HTTPException(422, 'type deve ser income, expense ou transfer.')
    if not chaves:
        return {'matched': 0, 'updated': 0, 'ignored': 0, 'saldosReconciliados': 0}

    linhas_ref = [_achar(db, transaction_id, user_id) for transaction_id in referencias]
    workspace_id = str(linhas_ref[0].workspaceId or '')
    if any(str(row.workspaceId or '') != workspace_id for row in linhas_ref):
        raise HTTPException(422, 'Os lancamentos de referencia devem ser do mesmo workspace.')

    candidatos = lancamentos_da_nomenclatura(
        db,
        workspace_id,
        chaves,
        excluir_ids=set(referencias),
        limite=LIMITE_DA_NOMENCLATURA,
    )

    contas: set[str] = set()
    operados = 0
    ignorados = 0
    for row in candidatos:
        # Mesma regua do `_reaplicar` (§50/§M9): o que o usuario decidiu nao e' sobrescrito; em
        # receita/despesa o `userEdited` tambem protege; na transferencia a intencao vence (§47).
        if decisao_nao_sobrescrivivel(row.categorySource) or (
            tipo != 'transfer' and bool(getattr(row, 'userEdited', False))
        ):
            ignorados += 1
            continue
        dados = _dados_classify(db, row, _params_orientados(row, params), user_id)
        contas |= {str(c) for c in (row.accountId, row.toAccountId) if c}
        _aplicar(db, row, dados)
        row.reconciled = row.conciliationStage == ETAPA_CONCLUIDO
        contas |= {str(c) for c in (row.accountId, row.toAccountId) if c}
        operados += 1

    db.flush()
    # RE-BASE das contas `app` tocadas UMA vez (mesma regua do `/bulk`).
    saldos = 0
    for conta_id in contas:
        conta = db.get(Account, conta_id)
        if conta is None or getattr(conta, 'balanceSource', 'app') != 'app':
            continue
        novo = saldo_das_movimentacoes(db, conta.id)
        if round(float(conta.balance or 0), 2) != novo:
            conta.balance = novo
            saldos += 1

    db.commit()
    return {
        'matched': len(candidatos),
        'updated': operados,
        'ignored': ignorados,
        'saldosReconciliados': saldos,
    }
# 🔄 [FIM: ROTA - CONCILIATION - APLICAR AOS SEMELHANTES]
# 🔄 [FIM: ROTA - CONCILIATION]

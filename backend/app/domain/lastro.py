# ⚙️ [INÍCIO: DOMÍNIO - LASTRO]
"""LASTRO de uma conta `app`: o lancamento de AJUSTE que explica o dinheiro que JA existia nela.

O saldo de uma conta `app` e' a soma dos lancamentos (`balances.saldo_das_movimentacoes`). Quando
uma movimentacao REAL sai da conta sem o app ter visto o dinheiro ENTRAR — a janela importada
comeca DEPOIS do dinheiro —, o saldo fica NEGATIVO sem nada que o justifique: o numero veio do
nada, o espelho do credito sem contrapartida (§47). Acontece nas duas pontas do §60: na conta do
PROVEDOR (o saldo da carteira antes da janela) e no POTE/cofrinho, que recebeu o dinheiro bem antes.

O conserto e' um LANCAMENTO DE AJUSTE, com a categoria de sistema **"Ajuste"**: datado, no
historico e auditavel — em vez de um `balance` digitado que ninguem consegue conferir depois.

§59 (PAGO/RECEBIDO so em conta corrente): numa conta que NAO entra no Saldo (investimento,
poupanca, dinheiro, carteira digital) o ajuste e' um PAR — a receita "Ajuste de saldo" numa CONTA
CORRENTE + a transferencia para a conta. E' o MESMO formato do ponto de partida e o que mantem
`Saldo = receitas - despesas` (a receita passa por conta corrente; o dinheiro termina onde ele
REALMENTE esta').

Idempotencia: UMA correcao por conta. Se ela ja tem "Ajuste" (ou o "Saldo inicial" do usuario),
nada e' criado — dali em diante a decisao e' dele.
"""
from __future__ import annotations

from typing import Any

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from ..models import Account, Category, Transaction, Workspace
from .balances import TIPO_CONTA_CORRENTE, apply_effect, saldo_das_movimentacoes
from .dates import today_iso
from .lancamentos import criar
from .system_categories import (
    CHAVE_AJUSTE,
    CHAVE_SALDO_INICIAL,
    garantir_categoria_ajuste,
)

# Titulo canonico: e' por ele que o ajuste se reconhece na lista (a categoria e' a identidade).
DESCRICAO_AJUSTE = "Ajuste de saldo"


# ⚙️ [INÍCIO: DOMÍNIO - LASTRO - CONTA JA TEM LASTRO]
def conta_ja_tem_lastro(db: Session, account_id: str) -> bool:
    """A conta JA tem o lancamento que explica o dinheiro que existia nela?

    Vale o "Ajuste" (criado pelo app, §61) E o "Saldo inicial" (registrado pelo usuario): os dois
    sao lastro. Com qualquer um deles, o app NAO mexe — a partir dali a decisao e' do usuario.
    """
    categorias = db.execute(
        select(Category.id).where(Category.categoryKey.in_([CHAVE_AJUSTE, CHAVE_SALDO_INICIAL]))
    ).scalars().all()
    if not categorias:
        return False
    achou = db.execute(
        select(Transaction.id)
        .where(
            or_(
                Transaction.accountId == account_id,
                Transaction.toAccountId == account_id,
            ),
            Transaction.categoryId.in_(list(categorias)),
        )
        .limit(1)
    ).first()
    return achou is not None
# ⚙️ [FIM: DOMÍNIO - LASTRO - CONTA JA TEM LASTRO]


# ⚙️ [INÍCIO: DOMÍNIO - LASTRO - CONTA CORRENTE DE PASSAGEM]
def _conta_corrente_de_passagem(db: Session, workspace_id: str, evitar: str) -> Account | None:
    """Conta corrente do workspace por onde a receita do §59 passa (a de MAIOR saldo).

    O dinheiro so' entra na conta de destino; a corrente serve de PASSAGEM para a receita nascer
    numa conta que o Saldo enxerga. Escolher a de maior saldo e' o que evita criar um negativo novo
    na conta que apenas empresta o nome.
    """
    candidatas = [
        conta
        for conta in db.query(Account).filter(Account.workspaceId == workspace_id).all()
        if str(conta.id) != evitar
        and conta.type == TIPO_CONTA_CORRENTE
        and getattr(conta, "balanceSource", "app") == "app"
    ]
    if not candidatas:
        return None
    return max(candidatas, key=lambda conta: float(conta.balance or 0))
# ⚙️ [FIM: DOMÍNIO - LASTRO - CONTA CORRENTE DE PASSAGEM]


# ⚙️ [INÍCIO: DOMÍNIO - LASTRO - AJUSTAR CONTA]
def ajustar_lastro_da_conta(
    db: Session, conta: Account, *, hoje: str | None = None
) -> dict[str, Any] | None:
    """Cria o lancamento de AJUSTE que da' lastro ao saldo NEGATIVO da conta `app`.

    Devolve o resumo do que foi criado (`{accountId, valor, lancamentos, par}`) ou `None` quando
    nao havia o que fazer (saldo nao-negativo, conta da instituicao ou lastro ja' existente).
    """
    if conta is None or getattr(conta, "balanceSource", "app") != "app":
        return None

    saldo = round(float(conta.balance or 0), 2)
    valor = round(-saldo, 2)
    if valor <= 0 or conta_ja_tem_lastro(db, str(conta.id)):
        return None

    workspace = db.get(Workspace, conta.workspaceId)
    user_id = workspace.userId if workspace is not None else None
    categoria = garantir_categoria_ajuste(db, user_id=user_id)
    data = hoje or today_iso()

    # Conta de PASSAGEM (§59): receita na corrente + transferencia para a conta de verdade. Sem
    # conta corrente no workspace o ajuste entra direto na conta — nao ha' como montar o par, e
    # deixar o numero sem lastro seria pior (o §59 e' regra de ESCRITA do usuario).
    passagem: Account | None = None
    if conta.type != TIPO_CONTA_CORRENTE:
        passagem = _conta_corrente_de_passagem(db, str(conta.workspaceId), evitar=str(conta.id))
    destino_da_receita = passagem or conta

    lancamentos: list[str] = []
    receita = criar(
        db,
        {
            "type": "income",
            "description": DESCRICAO_AJUSTE,
            "amount": valor,
            "date": data,
            "accountId": str(destino_da_receita.id),
            "categoryId": str(categoria.id),
            "categorySource": "system",
            "status": "paid",
            "isFixed": False,
        },
        source="manual",
        workspace_id=str(conta.workspaceId),
        user_id=user_id,
    )
    lancamentos.append(str(receita.id))

    if passagem is not None:
        transferencia = criar(
            db,
            {
                "type": "transfer",
                "description": DESCRICAO_AJUSTE,
                "amount": valor,
                "date": data,
                "accountId": str(passagem.id),
                "toAccountId": str(conta.id),
                # A MESMA categoria de sistema do ajuste (e NAO a de "Transferências"): e' o que
                # identifica o PAR inteiro — e o que permite REMOVER o ajuste quando ele fica
                # orfao (o "Desfazer" leva o ajuste junto). O tipo segue `transfer`: neutro.
                "categoryId": str(categoria.id),
                "categorySource": "system",
                "status": "paid",
                "isFixed": False,
            },
            source="manual",
            workspace_id=str(conta.workspaceId),
            user_id=user_id,
        )
        lancamentos.append(str(transferencia.id))

    db.flush()

    return {
        "accountId": str(conta.id),
        "valor": valor,
        "lancamentos": lancamentos,
        "par": passagem is not None,
    }
# ⚙️ [FIM: DOMÍNIO - LASTRO - AJUSTAR CONTA]


# ⚙️ [INÍCIO: DOMÍNIO - LASTRO - AJUSTAR CONTAS SEM LASTRO]
def ajustar_contas_sem_lastro(
    db: Session, *, workspace_ids: list[str] | None = None, hoje: str | None = None
) -> list[dict[str, Any]]:
    """Da' lastro a TODAS as contas `app` com saldo negativo e sem ajuste — devolve o que criou.

    Sem `workspace_ids`, considera todas as contas. Nunca lanca: quem chama decide o commit (o sync
    blinda a etapa para uma falha aqui nao descartar o lote ja' gravado).
    """
    consulta = select(Account)
    if workspace_ids is not None:
        ids = [str(identificador) for identificador in workspace_ids if identificador]
        if not ids:
            return []
        consulta = consulta.where(Account.workspaceId.in_(ids))

    resultados: list[dict[str, Any]] = []
    for conta in db.execute(consulta).scalars().all():
        if getattr(conta, "balanceSource", "app") != "app":
            continue
        if float(conta.balance or 0) >= 0:
            continue
        resultado = ajustar_lastro_da_conta(db, conta, hoje=hoje)
        if resultado is not None:
            resultados.append(resultado)
    return resultados
# ⚙️ [FIM: DOMÍNIO - LASTRO - AJUSTAR CONTAS SEM LASTRO]


# ⚙️ [INÍCIO: DOMÍNIO - LASTRO - CONTAS SEM LASTRO]
def contas_sem_lastro(
    db: Session, *, workspace_ids: list[str] | None = None
) -> list[dict[str, Any]]:
    """Contas `app` com saldo NEGATIVO e SEM lastro — o que explica o negativo do §Saldo/§61.

    O saldo de uma conta `app` e' a soma dos lancamentos. Quando ele fica negativo SEM "Ajuste"
    (o proprio app) nem "Saldo inicial" (o usuario), quase sempre e' dinheiro que JA existia antes
    da janela importada: o app so' ve' as movimentacoes que recebeu — o extrato de um so' mes, por
    exemplo, deixa o saldo negativo sem nada que o justifique.

    E' a versao SOMENTE-LEITURA do gatilho de `ajustar_lastro_da_conta`: o `GET /api/dashboard/
    summary` usa isto para AVISAR nos Insights, sem criar lancamento nenhum (quem cria e' o
    `POST /api/lastro/ajustar`). Conta cujo saldo vem da INSTITUICAO (§48) fica de fora — quem
    manda no numero e' o banco. Sem `workspace_ids`, considera todas as contas.
    """
    consulta = select(Account)
    if workspace_ids is not None:
        ids = [str(identificador) for identificador in workspace_ids if identificador]
        if not ids:
            return []
        consulta = consulta.where(Account.workspaceId.in_(ids))

    resultado: list[dict[str, Any]] = []
    for conta in db.execute(consulta).scalars().all():
        if getattr(conta, "balanceSource", "app") != "app":
            continue
        if round(float(conta.balance or 0), 2) >= 0:
            continue
        if conta_ja_tem_lastro(db, str(conta.id)):
            continue
        resultado.append(
            {
                "id": str(conta.id),
                "name": str(conta.name or ""),
                "balance": round(float(conta.balance or 0), 2),
                "workspaceId": str(conta.workspaceId),
            }
        )
    return resultado
# ⚙️ [FIM: DOMÍNIO - LASTRO - CONTAS SEM LASTRO]


# ⚙️ [INÍCIO: DOMÍNIO - LASTRO - REMOVER ORFAOS]
def remover_lastro_orfaos(
    db: Session, *, workspace_ids: list[str] | None = None
) -> list[dict[str, Any]]:
    """Remove o ajuste de lastro que ficou ORFAO — o "Desfazer" leva o ajuste junto.

    O ajuste existe para explicar um saldo NEGATIVO. Quando a causa desaparece (o lote de
    importacao foi desfeito), ele vira dinheiro sem origem na conta: **some junto com o lote**.
    A regra e' CONSERVADORA: so' remove quando, SEM o ajuste, TODAS as contas tocadas continuam
    `>= 0` — se alguma ainda depender dele, nada e' tocado (o proximo ajuste viria de qualquer
    forma, e apagar o que estava certo e' pior que manter).

    Devolve um resumo por conta tocada (`{accountId, efeito}`). Nunca lanca: quem chama decide o
    commit — o `undo` chama isto depois de remover o lote e blindar a etapa.
    """
    # O chamador pode ter ACABADO de apagar linhas (o Desfazer apaga o lote): sem este flush a
    # leitura abaixo ainda veria o estado antigo (a sessao roda sem autoflush) e o ajuste
    # pareceria necessario — o orfao nunca seria removido.
    db.flush()

    categorias = db.execute(
        select(Category.id).where(Category.categoryKey == CHAVE_AJUSTE)
    ).scalars().all()
    if not categorias:
        return []

    # A CATEGORIA identifica o ajuste criado pelo §61; a DESCRICAO canonica cobre o que foi gravado
    # ANTES de o par inteiro usar a categoria (migracao do dado antigo nao pode ficar de fora).
    consulta = select(Transaction).where(
        or_(
            Transaction.categoryId.in_(list(categorias)),
            Transaction.description == DESCRICAO_AJUSTE,
        )
    )
    if workspace_ids is not None:
        ids = [str(identificador) for identificador in workspace_ids if identificador]
        if not ids:
            return []
        consulta = consulta.where(Transaction.workspaceId.in_(ids))

    linhas = list(db.execute(consulta).scalars().all())
    if not linhas:
        return []

    contas = {
        str(identificador)
        for linha in linhas
        for identificador in (linha.accountId, linha.toAccountId)
        if identificador
    }

    # Efeito do AJUSTE sobre cada conta, com o MESMO sinal de `apply_effect`.
    efeitos: dict[str, float] = {conta_id: 0.0 for conta_id in contas}
    for linha in linhas:
        valor = float(linha.amount or 0)
        origem = str(linha.accountId or "")
        destino = str(linha.toAccountId or "")
        if linha.type == "income" and origem in efeitos:
            efeitos[origem] += valor
        elif linha.type == "transfer":
            if destino in efeitos:
                efeitos[destino] += valor
            if origem in efeitos:
                efeitos[origem] -= valor

    for conta_id, efeito in efeitos.items():
        conta = db.get(Account, conta_id)
        if conta is None or getattr(conta, "balanceSource", "app") != "app":
            return []
        # `saldo_das_movimentacoes` e' a soma dos lancamentos: tirando o ajuste dela, ela mostra
        # o saldo REAL da conta sem ele. Negativo = o ajuste ainda e' necessario.
        if round(saldo_das_movimentacoes(db, conta_id) - efeito, 2) < 0:
            return []

    for linha in linhas:
        apply_effect(db, linha.to_dict(), -1)
        db.delete(linha)
    db.flush()
    return [
        {"accountId": conta_id, "efeito": round(efeito, 2)}
        for conta_id, efeito in efeitos.items()
    ]
# ⚙️ [FIM: DOMÍNIO - LASTRO - REMOVER ORFAOS]
# ⚙️ [FIM: DOMÍNIO - LASTRO]


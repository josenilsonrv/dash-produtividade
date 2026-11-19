# ⚙️ [INÍCIO: DOMÍNIO - LANCAMENTOS]
"""FLUXO ÚNICO de escrita de lançamentos (§M3).

Toda origem — manual (modal/quick add), arquivo (OFX/CSV/Excel), PDF, Open Finance, Mercado Pago,
recorrência, folha/pró-labore, estoque, contas a receber, distribuição de lucros, conciliação e
seed — cria/altera/remove por AQUI. Este módulo decide:

- os DEFAULTS e o CONSTRUTOR CANÔNICO (M2b): a forma canônica
  `{type, description, amount, date, accountId/cardId, counterparties, source}`. Quando a origem
  não manda fator estruturado, `counterparties` vira `[{kind: "unknown", name: descrição}]` — o
  MESMO caminho que o provedor usa quando omite o campo;
- a CATEGORIZAÇÃO persistente para quem chega SEM decisão (`categorization.categorizar`, §M9),
  preservando `manual` e `system`;
- o EFEITO no saldo (`apply_effect`) e a PROVENIÊNCIA (`source`, `importJobId`, `reconciled`).

O molde (`ingest.normalizar`) continua sendo SÓ da coleta externa (M2a). As entradas internas não
passam pelo molde, mas passam por este fluxo.
"""
from __future__ import annotations

import uuid
from typing import Any, Iterable

from sqlalchemy.orm import Session

from ..models import Category, Transaction
from ..schemas import SCHEMAS_BY_TABLE
from .balances import apply_effect
from .categorization import CategoriaContexto, carregar_contexto, categorizar
from .provenance import mark_user_edited
from .system_categories import CHAVE_TRANSFERENCIA, garantir_categoria_transferencia

SCHEMA_TRANSACTION = SCHEMAS_BY_TABLE[Transaction.__tablename__]


# ⚙️ [INÍCIO: DOMÍNIO - LANCAMENTOS - CATEGORIA DE TRANSFERENCIA]
def categoria_de_transferencia(db: Session, *, user_id: str | None = None) -> str:
    """Id da categoria "Transferencias" — GARANTE que ela exista (§48).

    Usada por todo lancamento NEUTRO gerado pelo app (movimentacao de patrimonio e pagamento de
    fatura): dinheiro que so mudou de lugar nao pode inflar receita nem despesa. A categoria que ja
    existe — do usuario OU a semeada — e reaproveitada pela CHAVE estavel, nunca pelo nome; se
    ninguem a tem, ela e criada como categoria de sistema (mesmo caminho de Estoque/Folha).
    """
    for categoria in db.query(Category).all():
        if str(getattr(categoria, "categoryKey", "") or "") == CHAVE_TRANSFERENCIA:
            return str(categoria.id)
    return str(garantir_categoria_transferencia(db, user_id=user_id).id)
# ⚙️ [FIM: DOMÍNIO - LANCAMENTOS - CATEGORIA DE TRANSFERENCIA]


# ⚙️ [INÍCIO: DOMÍNIO - LANCAMENTOS - LIMPAR LANCAMENTO]
def limpar_lancamento(candidate: dict[str, Any]) -> dict[str, Any]:
    """Valida pelos schemas e devolve só os campos da tabela (mesma regra do CRUD genérico).

    `null` num campo obrigatório é descartado (o default da coluna entra); `id`/`workspaceId`/
    `source`/`importJobId`/`reconciled` saem porque quem os define é o FLUXO.
    """
    data = SCHEMA_TRANSACTION(**candidate).model_dump(exclude_unset=True)
    for campo in ("id", "workspaceId", "source", "reconciled", "importJobId"):
        data.pop(campo, None)
    colunas = {coluna.name: coluna for coluna in Transaction.__table__.columns}
    return {
        chave: valor
        for chave, valor in data.items()
        if not (valor is None and not colunas[chave].nullable)
    }
# ⚙️ [FIM: DOMÍNIO - LANCAMENTOS - LIMPAR LANCAMENTO]


# ⚙️ [INÍCIO: DOMÍNIO - LANCAMENTOS - COM CONTRAPARTE]
def _com_contraparte(dados: dict[str, Any], descricao: str) -> list[dict[str, Any]]:
    """CONSTRUTOR CANÔNICO (M2b): sem contraparte estruturada, a descrição vira `unknown`."""
    existentes = dados.get("counterparties")
    if existentes:
        return list(existentes)
    return [
        {
            "kind": "unknown",
            "name": descricao,
            "source": str(dados.get("source") or ""),
            "confidence": "low",
        }
    ]
# ⚙️ [FIM: DOMÍNIO - LANCAMENTOS - COM CONTRAPARTE]


# ⚙️ [INÍCIO: DOMÍNIO - LANCAMENTOS - CRIAR]
def criar(
    db: Session,
    dados: dict[str, Any],
    *,
    source: str,
    workspace_id: str | None = None,
    user_id: str | None = None,
    contexto: CategoriaContexto | None = None,
    import_job_id: str | None = None,
    reconciled: bool | None = None,
    aplicar_saldo: bool = True,
) -> Transaction:
    """CRIA um lançamento pelo caminho único (defaults + categorização + saldo + proveniência)."""
    bruto = dict(dados)
    bruto["source"] = str(bruto.get("source") or source)
    if workspace_id is not None:
        bruto["workspaceId"] = workspace_id
    descricao = str(bruto.get("description") or "")
    bruto["counterparties"] = _com_contraparte(bruto, descricao)
    # §53: o NOME ORIGINAL nasce junto com o lançamento e nunca mais muda.
    bruto.setdefault("originalDescription", descricao)
    # §50: a CONTA DE ORIGEM original tambem nasce aqui — a conta ATUAL pode ser ajustada pelo
    # usuario (organizacao); o valor de origem fica guardado para a modal ("dados originais").
    bruto.setdefault("originalAccountId", str(bruto.get("accountId") or ""))

    # CATEGORIZAÇÃO (M9/D1-D3): quem JÁ TEM categoria não é reclassificado. Categoria presente é
    # decisão — `manual`/`system` vieram declarados da origem; sem rótulo, é decisão do usuário
    # (o formulário sempre exige a escolha), então marca `manual` e não roda a cadeia.
    category_id = str(bruto.get("categoryId") or "")
    if not category_id:
        categorizar(
            db,
            bruto,
            contexto=contexto
            or carregar_contexto(db, user_id=user_id, workspace_id=workspace_id),
        )
    elif not str(bruto.get("categorySource") or ""):
        bruto["categorySource"] = "manual"

    row = Transaction(
        id=str(bruto.get("id") or uuid.uuid4()),
        workspaceId=workspace_id if workspace_id is not None else bruto.get("workspaceId"),
        source=str(bruto.get("source") or source),
        importJobId=import_job_id,
        # §44: `reconciled` e' o ESPELHO booleano da etapa. O item que a REGRA resolveu por completo
        # nasce `conciliationStage='concluido'` (e `reconciled=True`) — mesmo que o chamador tenha
        # pedido `False` (a importacao sempre pede), a etapa concluida nao volta para a Triagem.
        reconciled=(
            str(bruto.get("conciliationStage") or "") == "concluido"
            or (False if reconciled is None else reconciled)
        ),
        **limpar_lancamento(bruto),
    )
    db.add(row)
    db.flush()  # aplica os defaults da coluna antes de mexer no saldo
    if aplicar_saldo:
        apply_effect(db, row.to_dict(), 1)
    return row
# ⚙️ [FIM: DOMÍNIO - LANCAMENTOS - CRIAR]


# ⚙️ [INÍCIO: DOMÍNIO - LANCAMENTOS - ATUALIZAR]
def atualizar(db: Session, row: Transaction, dados: dict[str, Any]) -> Transaction:
    """ATUALIZA pelo caminho único: reverte o efeito antigo, aplica o novo e a proveniência.

    Edição manual da categoria marca `categorySource="manual"` (§45): uma regra persistida nunca
    sobrescreve a escolha do usuário. O título/categoria/anotações marcam `userEdited` (§50).
    """
    apply_effect(db, row.to_dict(), -1)
    categoria_anterior = row.categoryId
    data = limpar_lancamento(dict(dados))
    # A AUTORIA e decidida ANTES de aplicar os campos: a marca da SITUACAO compara com o valor
    # ANTERIOR — depois do `setattr` os dois lados seriam iguais e a correcao do usuario nao
    # ficaria registrada (e a sincronizacao do provedor desfaria a escolha).
    mark_user_edited(row, data)
    for chave, valor in data.items():
        setattr(row, chave, valor)
    if "categoryId" in data and row.categoryId != categoria_anterior and "categorySource" not in data:
        row.categorySource = "manual"
    db.flush()
    apply_effect(db, row.to_dict(), 1)  # aplica o efeito novo
    return row
# ⚙️ [FIM: DOMÍNIO - LANCAMENTOS - ATUALIZAR]


# ⚙️ [INÍCIO: DOMÍNIO - LANCAMENTOS - REMOVER]
def remover(db: Session, row: Transaction) -> None:
    """REMOVE pelo caminho único: reverte o efeito no saldo antes de apagar (uma vez)."""
    apply_effect(db, row.to_dict(), -1)
    db.delete(row)
# ⚙️ [FIM: DOMÍNIO - LANCAMENTOS - REMOVER]


# ⚙️ [INÍCIO: DOMÍNIO - LANCAMENTOS - REMOVER LOTE]
def remover_lote(db: Session, rows: Iterable[Transaction]) -> int:
    """REMOVE varios lancamentos de UMA vez pelo caminho unico (uma transacao).

    A MESMA regua do `remover` (reverte o efeito no saldo antes de apagar), aplicada a LISTA — e' o
    que permite a exclusao em lote ser UMA operacao no servidor em vez de N requisicoes. NAO commita:
    quem chama decide, e re-baseia os saldos UMA vez no fim (`balances.reconciliar_saldos`).
    """
    removidos = 0
    for row in rows:
        apply_effect(db, row.to_dict(), -1)
        db.delete(row)
        removidos += 1
    return removidos
# ⚙️ [FIM: DOMÍNIO - LANCAMENTOS - REMOVER LOTE]
# ⚙️ [FIM: DOMÍNIO - LANCAMENTOS]

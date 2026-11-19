# 💾 [INÍCIO: BANCO DE DADOS - MODELS]
"""Modelos SQLAlchemy (Supabase/Postgres) espelhando `src/types/index.ts`.

Convencoes:
- Atributo Python em snake_case, COLUNA no banco em camelCase (via `mapped_column("nomeReal", ...)`).
  Assim `to_dict()` devolve exatamente as chaves que o frontend ja espera.
- Campos compostos (`tags`, `subcategories`, `template`, ...) usam JSONB no Postgres.
- Dinheiro usa `numeric(14,2)` lido como float (`asdecimal=False`) para casar com o JS.
- Datas ficam em texto ISO (`YYYY-MM-DD`), preservando a comparacao por string do app.
"""
from __future__ import annotations

from typing import Any

from sqlalchemy import JSON, Boolean, Integer, Numeric, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base

# JSON generico: JSONB no Postgres, JSON no SQLite (permite testes sem banco real).
JsonType = JSON().with_variant(JSONB(), "postgresql")
# Dinheiro: precisao no banco, float na leitura.
Money = Numeric(14, 2, asdecimal=False)


# 🚀 [INÍCIO: BACKEND - MODELS - WORKSPACE]
class Workspace(Base):
    __tablename__ = "workspaces"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    type: Mapped[str] = mapped_column(String(32), nullable=False, default="personal")
    # Dono do workspace quando o Supabase Auth esta habilitado.
    userId: Mapped[str | None] = mapped_column("userId", String(64), nullable=True, index=True)
# 🚀 [FIM: BACKEND - MODELS - WORKSPACE]


# 🚀 [INÍCIO: BACKEND - MODELS - ACCOUNT]
class Account(Base):
    __tablename__ = "accounts"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    workspaceId: Mapped[str | None] = mapped_column("workspaceId", String(64), index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    institution: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    type: Mapped[str] = mapped_column(String(32), nullable=False, default="checking")
    balance: Mapped[float] = mapped_column(Money, nullable=False, default=0)
    color: Mapped[str] = mapped_column(String(32), nullable=False, default="#6366f1")
    icon: Mapped[str] = mapped_column(String(64), nullable=False, default="wallet")
    currency: Mapped[str] = mapped_column(String(8), nullable=False, default="BRL")
    # Id na instituicao de origem (Open Finance). E o que torna a sincronizacao
    # idempotente: a conta da Pluggy e criada uma vez e depois apenas atualizada.
    externalId: Mapped[str | None] = mapped_column("externalId", String(128), nullable=True, index=True)
    # QUEM MANDA NO SALDO (§48): `app` (o app soma os lancamentos) ou `institution`
    # (o banco informa o saldo, no Open Finance). E o que permite mover/editar/apagar um
    # lancamento sem corromper uma conta cujo valor nao e calculado aqui.
    balanceSource: Mapped[str] = mapped_column(
        "balanceSource", String(16), nullable=False, default="app"
    )
    # DIAGNOSTICO DE DIVERGENCIA (§51): o saldo de uma conta do Open Finance vem do banco, e o
    # app guarda a ULTIMA foto que ele mandou (`balanceAnchor`/`balanceAnchorDate`). A cada nova
    # foto, o app reconstroi o que esperava (ancora + lancamentos pagos depois dela) e guarda a
    # diferenca encontrada. E o que transforma "confio que fecha" em "confere" ou
    # "diferenca de R$ X em <data>".
    balanceAnchor: Mapped[float | None] = mapped_column(
        "balanceAnchor", Money, nullable=True
    )
    balanceAnchorDate: Mapped[str | None] = mapped_column(
        "balanceAnchorDate", String(10), nullable=True
    )
    balanceCheckedAt: Mapped[str | None] = mapped_column(
        "balanceCheckedAt", String(10), nullable=True
    )
    balanceDivergence: Mapped[float | None] = mapped_column(
        "balanceDivergence", Money, nullable=True
    )
# 🚀 [FIM: BACKEND - MODELS - ACCOUNT]


# 🚀 [INÍCIO: BACKEND - MODELS - CREDIT CARD]
class CreditCard(Base):
    __tablename__ = "cards"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    workspaceId: Mapped[str | None] = mapped_column("workspaceId", String(64), index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    bank: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    brand: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    limit: Mapped[float] = mapped_column(Money, nullable=False, default=0)
    closingDay: Mapped[int] = mapped_column("closingDay", Integer, nullable=False, default=1)
    dueDay: Mapped[int] = mapped_column("dueDay", Integer, nullable=False, default=1)
    last4: Mapped[str] = mapped_column("last4", String(8), nullable=False, default="")
    color: Mapped[str] = mapped_column(String(32), nullable=False, default="#6366f1")
    accountId: Mapped[str] = mapped_column("accountId", String(64), nullable=False, default="")
    # Id na instituicao de origem (Open Finance) — idempotencia da sincronizacao.
    externalId: Mapped[str | None] = mapped_column("externalId", String(128), nullable=True, index=True)
# 🚀 [FIM: BACKEND - MODELS - CREDIT CARD]


# 🚀 [INÍCIO: BACKEND - MODELS - CARD STATEMENT PAYMENT]
class CardStatementPayment(Base):
    """Registro do PAGAMENTO de uma fatura (as compras seguem sendo as despesas)."""

    __tablename__ = "cardStatementPayments"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    workspaceId: Mapped[str | None] = mapped_column("workspaceId", String(64), index=True)
    cardId: Mapped[str] = mapped_column("cardId", String(64), nullable=False, default="")
    referenceMonth: Mapped[str] = mapped_column("referenceMonth", String(7), nullable=False, default="")
    paidAt: Mapped[str] = mapped_column("paidAt", String(10), nullable=False, default="")
    amount: Mapped[float] = mapped_column(Money, nullable=False, default=0)
    accountId: Mapped[str | None] = mapped_column("accountId", String(64), nullable=True)
# 🚀 [FIM: BACKEND - MODELS - CARD STATEMENT PAYMENT]


# 🚀 [INÍCIO: BACKEND - MODELS - CATEGORY]
class Category(Base):
    __tablename__ = "categories"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    userId: Mapped[str | None] = mapped_column("userId", String(64), nullable=True, index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    icon: Mapped[str] = mapped_column(String(64), nullable=False, default="folder")
    color: Mapped[str] = mapped_column(String(32), nullable=False, default="#6366f1")
    type: Mapped[str] = mapped_column(String(16), nullable=False, default="expense")
    # Chave ESTAVEL das categorias padrao (§48): o de/para de palavras-chave aponta para ela,
    # entao RENOMEAR a categoria nao quebra o heuristico embutido (as regras do usuario nao
    # dependem disso — apontam para o `id`). Vazia nas categorias criadas pelo usuario.
    categoryKey: Mapped[str] = mapped_column(
        "categoryKey", String(32), nullable=False, default=""
    )
    subcategories: Mapped[list[dict[str, Any]]] = mapped_column(JsonType, nullable=False, default=list)
# 🚀 [FIM: BACKEND - MODELS - CATEGORY]


# 🚀 [INÍCIO: BACKEND - MODELS - CATEGORY RULE]
class CategoryRule(Base):
    """Regra de categorizacao PERSISTENTE por contraparte (§45).

    Guarda o que o usuario ensinou uma vez: "todo lancamento deste estabelecimento/pessoa/
    instituicao e desta categoria". Como a legenda do provedor muda ao longo do tempo, a
    regra NAO casa pelo texto exato: `matchKey` (normalizado) + `aliases` (variantes ja
    vistas) + similaridade. O `counterpartyId` (CNPJ/documento/id do provedor) e a chave
    mais forte quando existe.

    Detalhe que vale registro: a regra aponta para `categoryId`, NUNCA para o nome da
    categoria. Renomear a categoria nao quebra a regra e nao deixa "nome anterior"
    persistido; excluir a categoria remove as regras dela em cascata (routers/categories).

    `kind`: `merchant` (estabelecimento), `person` (pessoa do Pix), `institution` (banco,
    usado quando o nome da pessoa e o proprio titular) ou `""` (qualquer contraparte).
    `source`: `""` (vale para todos os provedores), `mercadopago` ou `openfinance` — e o
    que faz uma regra aprendida no Mercado Pago ja valer no Open Finance.

    `type` aceita `income`/`expense`/`both` (regra de categoria) e **`transfer`** (§47): quando a
    transferencia entre contas proprias e ensinada, a regra tambem guarda `toAccountId` — a
    proxima importacao que casar com a palavra entra como `transfer` apontando para essa conta de
    destino, mantendo o par rastreado. Na regra de categoria normal, `toAccountId` fica nulo.
    """

    __tablename__ = "categoryRules"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    userId: Mapped[str | None] = mapped_column("userId", String(64), nullable=True, index=True)
    kind: Mapped[str] = mapped_column(String(16), nullable=False, default="")
    pattern: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    matchKey: Mapped[str] = mapped_column("matchKey", String(255), nullable=False, default="", index=True)
    aliases: Mapped[list[str]] = mapped_column(JsonType, nullable=False, default=list)
    counterpartyId: Mapped[str | None] = mapped_column(
        "counterpartyId", String(128), nullable=True, index=True
    )
    categoryId: Mapped[str] = mapped_column("categoryId", String(64), nullable=False, default="")
    type: Mapped[str] = mapped_column(String(16), nullable=False, default="both")
    # DESTINO da transferencia quando `type == "transfer"` (§47): a proxima importacao que casar
    # entra como `transfer` apontando para esta conta. Nulo nas regras de categoria normais.
    toAccountId: Mapped[str | None] = mapped_column(
        "toAccountId", String(64), nullable=True
    )
    # ORIGEM da transferencia quando `type == "transfer"` (§47): as proximas importacoes que
    # casarem entram como `transfer` COM esta conta de origem e, com `applyNow`, o historico de
    # mesma nomenclatura e' convertido junto (o efeito no saldo e' reacertado). Nula nas regras de
    # categoria e quando o usuario nao ensina a origem.
    accountId: Mapped[str | None] = mapped_column(
        "accountId", String(64), nullable=True
    )
    # SEMANTICA da transferencia ensinada (§45): `resgate` ou `aplicacao`. As proximas importacoes
    # que casarem entram com a etiqueta em `tags` — e, quando as duas pontas forem a MESMA conta,
    # nascem NEUTRAS (nem receita, nem saldo). Nula nas regras de categoria e na transferencia comum.
    transferKind: Mapped[str | None] = mapped_column(
        "transferKind", String(16), nullable=True
    )
    source: Mapped[str] = mapped_column(String(32), nullable=False, default="")
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    createdAt: Mapped[str] = mapped_column("createdAt", String(30), nullable=False, default="")
    updatedAt: Mapped[str] = mapped_column("updatedAt", String(30), nullable=False, default="")
# 🚀 [FIM: BACKEND - MODELS - CATEGORY RULE]


# 🚀 [INÍCIO: BACKEND - MODELS - COST CENTER]
class CostCenter(Base):
    __tablename__ = "costCenters"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    workspaceId: Mapped[str | None] = mapped_column("workspaceId", String(64), index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    color: Mapped[str | None] = mapped_column(String(32), nullable=True)
    icon: Mapped[str | None] = mapped_column(String(64), nullable=True)
# 🚀 [FIM: BACKEND - MODELS - COST CENTER]


# 🚀 [INÍCIO: BACKEND - MODELS - RECURRENCE RULE]
class RecurrenceRule(Base):
    __tablename__ = "recurrenceRules"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    workspaceId: Mapped[str | None] = mapped_column("workspaceId", String(64), index=True)
    template: Mapped[dict[str, Any]] = mapped_column(JsonType, nullable=False, default=dict)
    frequency: Mapped[str] = mapped_column(String(16), nullable=False, default="monthly")
    intervalDays: Mapped[int | None] = mapped_column("intervalDays", Integer, nullable=True)
    startDate: Mapped[str] = mapped_column("startDate", String(10), nullable=False, default="")
    endDate: Mapped[str | None] = mapped_column("endDate", String(10), nullable=True)
    dueDay: Mapped[int | None] = mapped_column("dueDay", Integer, nullable=True)
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    lastGeneratedDate: Mapped[str | None] = mapped_column("lastGeneratedDate", String(10), nullable=True)
# 🚀 [FIM: BACKEND - MODELS - RECURRENCE RULE]


# 🚀 [INÍCIO: BACKEND - MODELS - PATRIMONY ITEM]
class PatrimonyItem(Base):
    __tablename__ = "patrimonyItems"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    workspaceId: Mapped[str | None] = mapped_column("workspaceId", String(64), index=True)
    kind: Mapped[str] = mapped_column(String(16), nullable=False, default="asset")
    name: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    category: Mapped[str] = mapped_column(String(32), nullable=False, default="otherAsset")
    amount: Mapped[float] = mapped_column(Money, nullable=False, default=0)
    notes: Mapped[str | None] = mapped_column(String(1000), nullable=True)
# 🚀 [FIM: BACKEND - MODELS - PATRIMONY ITEM]


# 🚀 [INÍCIO: BACKEND - MODELS - EMPLOYEE]
class Employee(Base):
    __tablename__ = "employees"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    workspaceId: Mapped[str | None] = mapped_column("workspaceId", String(64), index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    role: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    salary: Mapped[float] = mapped_column(Money, nullable=False, default=0)
    type: Mapped[str] = mapped_column(String(16), nullable=False, default="clt")
    costCenterId: Mapped[str | None] = mapped_column("costCenterId", String(64), nullable=True)
    startDate: Mapped[str] = mapped_column("startDate", String(10), nullable=False, default="")
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
# 🚀 [FIM: BACKEND - MODELS - EMPLOYEE]


# 🚀 [INÍCIO: BACKEND - MODELS - PRO LABORE]
class ProLabore(Base):
    __tablename__ = "proLabore"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    workspaceId: Mapped[str | None] = mapped_column("workspaceId", String(64), index=True)
    partner: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    amount: Mapped[float] = mapped_column(Money, nullable=False, default=0)
    frequency: Mapped[str] = mapped_column(String(16), nullable=False, default="monthly")
    dueDay: Mapped[int | None] = mapped_column("dueDay", Integer, nullable=True)
    accountId: Mapped[str | None] = mapped_column("accountId", String(64), nullable=True)
    costCenterId: Mapped[str | None] = mapped_column("costCenterId", String(64), nullable=True)
    includeInCosts: Mapped[bool] = mapped_column("includeInCosts", Boolean, nullable=False, default=False)
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
# 🚀 [FIM: BACKEND - MODELS - PRO LABORE]


# 🚀 [INÍCIO: BACKEND - MODELS - INVENTORY PRODUCT]
class InventoryProduct(Base):
    __tablename__ = "inventoryProducts"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    workspaceId: Mapped[str | None] = mapped_column("workspaceId", String(64), index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    sku: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    category: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    cost: Mapped[float] = mapped_column(Money, nullable=False, default=0)
    price: Mapped[float] = mapped_column(Money, nullable=False, default=0)
    quantity: Mapped[float] = mapped_column(Money, nullable=False, default=0)
    minStock: Mapped[float] = mapped_column("minStock", Money, nullable=False, default=0)
# 🚀 [FIM: BACKEND - MODELS - INVENTORY PRODUCT]


# 🚀 [INÍCIO: BACKEND - MODELS - INVENTORY MOVEMENT]
class InventoryMovement(Base):
    __tablename__ = "inventoryMovements"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    workspaceId: Mapped[str | None] = mapped_column("workspaceId", String(64), index=True)
    productId: Mapped[str] = mapped_column("productId", String(64), nullable=False, default="")
    type: Mapped[str] = mapped_column(String(16), nullable=False, default="in")
    quantity: Mapped[float] = mapped_column(Money, nullable=False, default=0)
    date: Mapped[str] = mapped_column(String(10), nullable=False, default="")
    unitCost: Mapped[float | None] = mapped_column("unitCost", Money, nullable=True)
    notes: Mapped[str | None] = mapped_column(String(1000), nullable=True)
# 🚀 [FIM: BACKEND - MODELS - INVENTORY MOVEMENT]


# 🚀 [INÍCIO: BACKEND - MODELS - PROFIT DISTRIBUTION]
class ProfitDistribution(Base):
    __tablename__ = "profitDistributions"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    workspaceId: Mapped[str | None] = mapped_column("workspaceId", String(64), index=True)
    partner: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    amount: Mapped[float] = mapped_column(Money, nullable=False, default=0)
    date: Mapped[str] = mapped_column(String(10), nullable=False, default="")
    competence: Mapped[str] = mapped_column(String(7), nullable=False, default="")
# 🚀 [FIM: BACKEND - MODELS - PROFIT DISTRIBUTION]


# 🚀 [INÍCIO: BACKEND - MODELS - TAX PROFILE]
class TaxProfile(Base):
    __tablename__ = "taxProfiles"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    workspaceId: Mapped[str | None] = mapped_column("workspaceId", String(64), index=True)
    regime: Mapped[str] = mapped_column(String(16), nullable=False, default="simples")
    effectiveRate: Mapped[float] = mapped_column("effectiveRate", Money, nullable=False, default=0)
    presumedRate: Mapped[float] = mapped_column("presumedRate", Money, nullable=False, default=0)
    irpjRate: Mapped[float] = mapped_column("irpjRate", Money, nullable=False, default=0)
    csllRate: Mapped[float] = mapped_column("csllRate", Money, nullable=False, default=0)
    revenueTaxRate: Mapped[float] = mapped_column("revenueTaxRate", Money, nullable=False, default=0)
    payrollBurden: Mapped[float] = mapped_column("payrollBurden", Money, nullable=False, default=0)
    meiMonthlyAmount: Mapped[float] = mapped_column("meiMonthlyAmount", Money, nullable=False, default=0)
    notes: Mapped[str | None] = mapped_column(String(2000), nullable=True)
    updatedAt: Mapped[str] = mapped_column("updatedAt", String(30), nullable=False, default="")
# 🚀 [FIM: BACKEND - MODELS - TAX PROFILE]


# 🚀 [INÍCIO: BACKEND - MODELS - BUDGET]
class Budget(Base):
    __tablename__ = "budgets"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    workspaceId: Mapped[str | None] = mapped_column("workspaceId", String(64), index=True)
    categoryId: Mapped[str] = mapped_column("categoryId", String(64), nullable=False, default="")
    amount: Mapped[float] = mapped_column(Money, nullable=False, default=0)
    period: Mapped[str] = mapped_column(String(16), nullable=False, default="monthly")
# 🚀 [FIM: BACKEND - MODELS - BUDGET]


# 🚀 [INÍCIO: BACKEND - MODELS - GOAL]
class Goal(Base):
    __tablename__ = "goals"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    workspaceId: Mapped[str | None] = mapped_column("workspaceId", String(64), index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    targetAmount: Mapped[float] = mapped_column("targetAmount", Money, nullable=False, default=0)
    currentAmount: Mapped[float] = mapped_column("currentAmount", Money, nullable=False, default=0)
    deadline: Mapped[str] = mapped_column(String(10), nullable=False, default="")
    accountId: Mapped[str | None] = mapped_column("accountId", String(64), nullable=True)
    priority: Mapped[str] = mapped_column(String(16), nullable=False, default="medium")
    icon: Mapped[str] = mapped_column(String(64), nullable=False, default="target")
    color: Mapped[str] = mapped_column(String(32), nullable=False, default="#6366f1")
# 🚀 [FIM: BACKEND - MODELS - GOAL]


# 🚀 [INÍCIO: BACKEND - MODELS - GOAL MOVEMENT]
class GoalMovement(Base):
    __tablename__ = "goalMovements"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    workspaceId: Mapped[str | None] = mapped_column("workspaceId", String(64), index=True)
    goalId: Mapped[str] = mapped_column("goalId", String(64), nullable=False, default="")
    type: Mapped[str] = mapped_column(String(16), nullable=False, default="deposit")
    amount: Mapped[float] = mapped_column(Money, nullable=False, default=0)
    date: Mapped[str] = mapped_column(String(10), nullable=False, default="")
    accountId: Mapped[str | None] = mapped_column("accountId", String(64), nullable=True)
    # LANCAMENTO VINCULADO (§22/§Saldo): a movimentacao da meta TAMBEM nasce em Transacoes, com
    # `goalId` apontando para a meta. Este campo guarda o caminho de volta — e o que permite
    # desfazer a movimentacao pelo proprio lancamento (que reverte o saldo pelo fluxo unico).
    transactionId: Mapped[str | None] = mapped_column("transactionId", String(64), nullable=True)
# 🚀 [FIM: BACKEND - MODELS - GOAL MOVEMENT]


# 🚀 [INÍCIO: BACKEND - MODELS - TRANSACTION]
class Transaction(Base):
    __tablename__ = "transactions"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    workspaceId: Mapped[str | None] = mapped_column("workspaceId", String(64), index=True)
    type: Mapped[str] = mapped_column(String(16), nullable=False, default="expense")
    description: Mapped[str] = mapped_column(String(500), nullable=False, default="")
    # NOME ORIGINAL (§53): a legenda que veio do provedor/arquivo, guardada no momento da
    # importacao e NUNCA alterada — mesmo quando o usuario renomeia o lancamento. E o que
    # permite mostrar "de onde veio este texto" na edicao e devolver o original no Restaurar.
    originalDescription: Mapped[str] = mapped_column(
        "originalDescription", String(500), nullable=False, default=""
    )
    amount: Mapped[float] = mapped_column(Money, nullable=False, default=0)
    date: Mapped[str] = mapped_column(String(10), nullable=False, default="", index=True)
    # INSTANTE da transacao, COM HORA (ISO do provedor). `date` continua sendo o DIA usado por
    # toda a regra de negocio; este campo preserva o momento exato para o Historico de
    # Importacoes (nome de origem, data e hora). Vazio quando a fonte nao informa hora (arquivo,
    # lancamento manual) ou nos lancamentos gravados antes deste campo existir.
    occurredAt: Mapped[str | None] = mapped_column("occurredAt", String(32), nullable=True)
    categoryId: Mapped[str] = mapped_column("categoryId", String(64), nullable=False, default="")
    subcategoryId: Mapped[str | None] = mapped_column("subcategoryId", String(64), nullable=True)
    costCenterId: Mapped[str | None] = mapped_column("costCenterId", String(64), nullable=True)
    accountId: Mapped[str] = mapped_column("accountId", String(64), nullable=False, default="", index=True)
    toAccountId: Mapped[str | None] = mapped_column("toAccountId", String(64), nullable=True)
    cardId: Mapped[str | None] = mapped_column("cardId", String(64), nullable=True, index=True)
    # CONTA DE ORIGEM ORIGINAL (§50): a conta que a linha tinha ao ENTRAR (import/manual). A conta
    # de origem passou a ser ORGANIZACAO do usuario (pode ser ajustada) — este campo guarda o valor
    # ORIGINAL, para a modal mostrar os "dados originais do import". Gravado na criacao e nunca
    # reescrito (ver `domain/provenance.py`).
    originalAccountId: Mapped[str] = mapped_column(
        "originalAccountId", String(64), nullable=False, default=""
    )
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="paid")
    tags: Mapped[list[str]] = mapped_column(JsonType, nullable=False, default=list)
    notes: Mapped[str | None] = mapped_column(String(2000), nullable=True)
    isFixed: Mapped[bool] = mapped_column("isFixed", Boolean, nullable=False, default=False)
    isRecurring: Mapped[bool] = mapped_column("isRecurring", Boolean, nullable=False, default=False)
    installmentGroup: Mapped[str | None] = mapped_column("installmentGroup", String(64), nullable=True)
    installmentNumber: Mapped[int | None] = mapped_column("installmentNumber", Integer, nullable=True)
    installmentTotal: Mapped[int | None] = mapped_column("installmentTotal", Integer, nullable=True)
    recurrenceId: Mapped[str | None] = mapped_column("recurrenceId", String(64), nullable=True, index=True)
    occurrenceDate: Mapped[str | None] = mapped_column("occurrenceDate", String(10), nullable=True)
    importJobId: Mapped[str | None] = mapped_column("importJobId", String(64), nullable=True, index=True)
    externalId: Mapped[str | None] = mapped_column("externalId", String(128), nullable=True, index=True)
    fitid: Mapped[str | None] = mapped_column("fitid", String(128), nullable=True, index=True)
    reconciled: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    # ETAPA da CONCILIACAO em CASCATA (§44). Um lancamento IMPORTADO/sincronizado percorre:
    # `NULL` (triagem, ainda nao classificado) -> `receita` (falta a CONTA) | `transferencia`
    # (faltam as PONTAS) | `categoria` (falta a CATEGORIA) -> `concluido` (terminou).
    # `reconciled` continua sendo o espelho booleano de "concluido" (compatibilidade do filtro).
    conciliationStage: Mapped[str | None] = mapped_column(
        "conciliationStage", String(16), nullable=True
    )
    # Fatores de contraparte que a sincronizacao detectou (§45): lista ordenada de
    # `{kind, name, id, source, confidence}`, com `kind` em merchant/person/institution.
    # E o que permite categorizar por estabelecimento/pessoa/instituicao sem depender da
    # legenda (que muda) e de forma agnostica ao provedor (MP e Open Finance).
    counterparties: Mapped[list[dict[str, Any]]] = mapped_column(
        JsonType, nullable=False, default=list
    )
    # De onde veio a categoria: `provider`/`keyword`/`rule` (automatico) ou `manual`
    # (escolha do usuario). Uma regra nunca sobrescreve `manual`.
    categorySource: Mapped[str] = mapped_column(
        "categorySource", String(16), nullable=False, default=""
    )
    # O usuario assumiu a autoria do lancamento (§50): ele ajustou o TITULO, a CATEGORIA ou uma
    # anotacao. Dai em diante nenhum reprocesso (regra retroativa, pareamento, dedup cruzada)
    # pode sobrescrever essas escolhas. Os FATOS (valor, data, tipo, conta) nunca sao tocados
    # em lancamento importado — ver `domain/provenance.py`.
    userEdited: Mapped[bool] = mapped_column(
        "userEdited", Boolean, nullable=False, default=False
    )
    # PAREAMENTO DAS DUAS PONTAS (§52). Uma transferencia entre duas contas conectadas chega do
    # banco como DUAS linhas soltas (saida numa, entrada na outra) e as duas inflam os totais.
    # O pareamento funde o par em UM lancamento `transfer` (que o modelo ja sabe tratar: conta
    # de origem + destino) e guarda aqui os `externalId` das pernas ABSORVIDAS — sem isso a
    # sincronizacao seguinte reimportaria a perna que sumiu.
    transferGroupId: Mapped[str | None] = mapped_column(
        "transferGroupId", String(64), nullable=True, index=True
    )
    absorbedExternalIds: Mapped[list[str]] = mapped_column(
        "absorbedExternalIds", JsonType, nullable=False, default=list
    )
    # MOVIMENTACAO DE PATRIMONIO (§Saldo / §22). O aporte/resgate/rendimento de uma META, de um
    # INVESTIMENTO ou de um ITEM de patrimonio gera um LANCAMENTO VINCULADO: e ele que da rastro —
    # aparece em Transacoes, no historico da subcategoria e na linha "Movimentacao de patrimonio do
    # mes" do Dashboard, separada de receitas/despesas.
    #
    # - aporte/resgate sao `transfer` (NEUTRO no resultado: o dinheiro so mudou de lugar). A ponta
    #   que e CONTA vai em `accountId`/`toAccountId` (aporte: sai da conta; resgate: entra nela);
    #   a outra ponta e a subcategoria, guardada aqui.
    # - rendimento e `income` com a categoria que o usuario escolher: e ganho real (§50).
    #
    # Nullable porque um lancamento normal nao pertence a nenhuma subcategoria de patrimonio.
    goalId: Mapped[str | None] = mapped_column("goalId", String(64), nullable=True, index=True)
    investmentId: Mapped[str | None] = mapped_column(
        "investmentId", String(64), nullable=True, index=True
    )
    patrimonyItemId: Mapped[str | None] = mapped_column(
        "patrimonyItemId", String(64), nullable=True, index=True
    )
    # PAGAMENTO DE FATURA (§D2). Pagar a fatura NAO cria despesa (as compras ja eram as despesas),
    # mas sai DINHEIRO da conta escolhida — e isso precisa de rastro: um lancamento `transfer`
    # (NEUTRO no resultado) vinculado ao registro do pagamento (`CardStatementPayment`). Sem ele, o
    # dinheiro saia da conta sem aparecer em Transacoes.
    #
    # Nao confundir com `cardId`, que significa "compra NO cartao": aquele nao move a conta (o caixa
    # sai no pagamento da fatura) e por isso nao pode ser usado aqui.
    cardStatementPaymentId: Mapped[str | None] = mapped_column(
        "cardStatementPaymentId", String(64), nullable=True, index=True
    )
    # ORIGEM do lancamento (§46): `manual`, `ofx`, `csv`, `xlsx`, `pdf`, `mercadopago`,
    # `openfinance` ou `recurrence`. Da rastreabilidade de ponta a ponta: e por ela que a
    # Conciliação, o filtro "Importadas" e o rotulo da tela funcionam — sem depender de
    # heuristica por tag. O id externo/lote continuam em `externalId`/`importJobId`.
    source: Mapped[str] = mapped_column(
        String(16), nullable=False, default="manual", index=True
    )
# 🚀 [FIM: BACKEND - MODELS - TRANSACTION]


# 🚀 [INÍCIO: BACKEND - MODELS - INVESTMENT]
class Investment(Base):
    __tablename__ = "investments"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    workspaceId: Mapped[str | None] = mapped_column("workspaceId", String(64), index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    type: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    institution: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    amount: Mapped[float] = mapped_column(Money, nullable=False, default=0)
    currentValue: Mapped[float] = mapped_column("currentValue", Money, nullable=False, default=0)
    date: Mapped[str] = mapped_column(String(10), nullable=False, default="")
# 🚀 [FIM: BACKEND - MODELS - INVESTMENT]


# 🚀 [INÍCIO: BACKEND - MODELS - NOTIFICATION]
class Notification(Base):
    __tablename__ = "notifications"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    userId: Mapped[str | None] = mapped_column("userId", String(64), nullable=True, index=True)
    title: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    message: Mapped[str] = mapped_column(String(1000), nullable=False, default="")
    type: Mapped[str] = mapped_column(String(16), nullable=False, default="info")
    read: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    date: Mapped[str] = mapped_column(String(10), nullable=False, default="")
    # DEDUPLICACAO do lembrete de meta: `goal:<id>:<situacao>:<YYYY-MM-DD>`. O lembrete avaliado
    # duas vezes no dia (deposito + varredura) nao duplica a central nem dispara dois pushes.
    dedupeKey: Mapped[str | None] = mapped_column(
        "dedupeKey", String(255), nullable=True, index=True
    )
# 🚀 [FIM: BACKEND - MODELS - NOTIFICATION]


# 🚀 [INÍCIO: BACKEND - MODELS - CLIENT]
class Client(Base):
    __tablename__ = "clients"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    workspaceId: Mapped[str | None] = mapped_column("workspaceId", String(64), index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    email: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    phone: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    type: Mapped[str] = mapped_column(String(8), nullable=False, default="pf")
    document: Mapped[str | None] = mapped_column(String(32), nullable=True)
# 🚀 [FIM: BACKEND - MODELS - CLIENT]


# 🚀 [INÍCIO: BACKEND - MODELS - RECEIVABLE]
class Receivable(Base):
    __tablename__ = "receivables"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    workspaceId: Mapped[str | None] = mapped_column("workspaceId", String(64), index=True)
    clientId: Mapped[str] = mapped_column("clientId", String(64), nullable=False, default="")
    description: Mapped[str] = mapped_column(String(500), nullable=False, default="")
    amount: Mapped[float] = mapped_column(Money, nullable=False, default=0)
    dueDate: Mapped[str] = mapped_column("dueDate", String(10), nullable=False, default="")
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="open")
# 🚀 [FIM: BACKEND - MODELS - RECEIVABLE]


# 🚀 [INÍCIO: BACKEND - MODELS - INSTITUTION]
class Institution(Base):
    __tablename__ = "institutions"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    logoKey: Mapped[str] = mapped_column("logoKey", String(64), nullable=False, default="landmark")
    color: Mapped[str] = mapped_column(String(32), nullable=False, default="#6366f1")
    provider: Mapped[str] = mapped_column(String(16), nullable=False, default="sandbox")
# 🚀 [FIM: BACKEND - MODELS - INSTITUTION]


# 🚀 [INÍCIO: BACKEND - MODELS - CATEGORY KEYWORD]
class CategoryKeyword(Base):
    """DICIONARIO de palavras-chave (descricao -> categoria), como DADO (§P12).

    Antes o de/para vivia DUAS vezes no codigo (`domain/naming.py` e
    `src/lib/categorizer.ts`) e ja tinha divergido ("Mercado Livre" caia em Compras no
    servidor e em Alimentacao no navegador). Aqui ele vira uma TABELA global de referencia
    (sem dono, como `institutions`), semeada na migracao e lida pelos dois lados: mudar uma
    palavra passa a ser mexer em UM lugar.

    - `term` e o termo JA NORMALIZADO (minusculo, sem acento, sem pontuacao), como
      `naming.normalizar` — o casamento acontece sempre sobre o mesmo molde;
    - `categoryKey` e a CHAVE ESTAVEL da categoria (nunca o nome): renomear a categoria
      continua funcionando;
    - `priority` define a precedencia (menor primeiro): o termo mais ESPECIFICO vem antes
      ("mercado livre" antes de "mercado");
    - `type` limita a palavra a receita/despesa (`both` vale para os dois);
    - `active=false` desliga a palavra sem apagar.
    """

    __tablename__ = "categoryKeywords"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    term: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    categoryKey: Mapped[str] = mapped_column(
        "categoryKey", String(64), nullable=False, default="", index=True
    )
    priority: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    type: Mapped[str] = mapped_column(String(16), nullable=False, default="both")
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
# 🚀 [FIM: BACKEND - MODELS - CATEGORY KEYWORD]


# 🚀 [INÍCIO: BACKEND - MODELS - IMPORT JOB]
class ImportJob(Base):
    __tablename__ = "importJobs"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    workspaceId: Mapped[str | None] = mapped_column("workspaceId", String(64), index=True)
    file: Mapped[str] = mapped_column(String(500), nullable=False, default="")
    format: Mapped[str] = mapped_column(String(32), nullable=False, default="OFX")
    date: Mapped[str] = mapped_column(String(10), nullable=False, default="")
    found: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    imported: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    duplicates: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    possible: Mapped[int | None] = mapped_column(Integer, nullable=True)
    errors: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    # "IGNORADOS": movimentos que o usuario DESFEZ (`ignoredMovements`) e a sincronizacao
    # pulou de proposito. Antes isso era somado em `duplicates`, o que confundia duas coisas
    # diferentes (duplicata x escolha do usuario). Uma definicao por origem (§2.4 / P7).
    ignored: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    levels: Mapped[dict[str, Any] | None] = mapped_column(JsonType, nullable=True)
    transactionIds: Mapped[list[str] | None] = mapped_column("transactionIds", JsonType, nullable=True)
    possibleItems: Mapped[list[dict[str, Any]] | None] = mapped_column("possibleItems", JsonType, nullable=True)
    # ============ F1: o job EXECUTAVEL (nao so o recibo) ============
    # `pending` -> `processing` -> `completed`|`failed`|`partial`. O caminho SINCRONO
    # (`ingerir_lote`) nasce `completed`: ele ja terminou quando a resposta sai. O assincrono
    # (upload + fila) nasce `pending` e o worker fecha com o resultado real.
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="completed")
    # ETAPA visivel do lote (speed/T2): `queued`|`writing`|`matching`|`done`. O writer (worker ou o
    # caminho sincrono) avanca e o `GET /{jobId}/status` devolve — a tela mostra em que ponto esta.
    # `queued` e DERIVADO quando o recibo ainda nem existe (so a linha da fila). Recibos antigos
    # nascem `done` (estao concluidos).
    stage: Mapped[str] = mapped_column(String(16), nullable=False, default="done")
    # Caminho do arquivo ORIGINAL no bucket privado (`services/storage.py`) — permite reprocessar.
    storagePath: Mapped[str | None] = mapped_column("storagePath", String(500), nullable=True)
    # Motivo da falha (mensagem para a tela). NUNCA leva dado financeiro nem credencial.
    error: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    startedAt: Mapped[str | None] = mapped_column("startedAt", String(32), nullable=True)
    finishedAt: Mapped[str | None] = mapped_column("finishedAt", String(32), nullable=True)
    # Tentativas do worker (falha reagenda com backoff; a tela mostra o estado real).
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
# 🚀 [FIM: BACKEND - MODELS - IMPORT JOB]


# 🚀 [INÍCIO: BACKEND - MODELS - IMPORT QUEUE]
class ImportQueue(Base):
    """Fila de importacao (F1): a UNIDADE DE TRABALHO, separada do recibo (`ImportJob`).

    Por que uma tabela propria: o `ImportJob` e o que o usuario VE (Historico) e o que o `undo`
    usa; esta tabela e o que o WORKER consome. Um lote sincrono (resolvido na propria requisicao)
    nunca entra na fila, e um job pendente nao aparece como recibo pela metade.

    Diferencas deliberadas do desenho original (documentadas): alem de `jobId`/`workspaceId`/
    `priority`/`status`/`availableAt`/`lockedBy`/`lockedAt`/`createdAt`, a linha guarda `userId`
    (invariante 4.5: o worker propaga o DONO ao criar lancamento, nunca o payload) e `attempts`
    (o backoff precisa do numero de tentativas antes de o recibo existir).
    """

    __tablename__ = "importQueue"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    jobId: Mapped[str] = mapped_column("jobId", String(64), nullable=False, index=True)
    workspaceId: Mapped[str | None] = mapped_column("workspaceId", String(64), index=True)
    # Dono do lote: propagado ao FLUXO na hora de criar os lancamentos.
    userId: Mapped[str | None] = mapped_column("userId", String(64), nullable=True, index=True)
    # Menor numero processa antes (hoje todos nascem 0; existe para priorizar sem migracao).
    priority: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="pending")
    # ISO-8601 (UTC), comparavel por string: so entra na fila quando `availableAt <= agora`.
    availableAt: Mapped[str] = mapped_column("availableAt", String(32), nullable=False, default="")
    lockedBy: Mapped[str | None] = mapped_column("lockedBy", String(64), nullable=True)
    lockedAt: Mapped[str | None] = mapped_column("lockedAt", String(32), nullable=True)
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    # O lote JA COLETADO (JSON) no Storage. O arquivo ORIGINAL vai dentro do proprio payload
    # (`storagePath`), para nao duplicar coluna aqui.
    payloadPath: Mapped[str | None] = mapped_column("payloadPath", String(500), nullable=True)
    createdAt: Mapped[str] = mapped_column("createdAt", String(32), nullable=False, default="")
# 🚀 [FIM: BACKEND - MODELS - IMPORT QUEUE]


# 🚀 [INÍCIO: BACKEND - MODELS - AUDIT LOG]
class AuditLog(Base):
    """Trilha de AUDITORIA de alteracoes em dados financeiros (F3, decisao 11B).

    Guarda SO METADADOS — quem, quando, em qual recurso, qual acao, qual registro e com que
    resultado. NAO guarda valor, descricao nem qualquer outro campo do lancamento: uma copia
    paralela dos dados seria um passivo (LGPD) e um alvo a mais, sem ganho para suporte.

    Quem ESCREVE e o servidor (`services/audit.py`, chamado pelo middleware), nunca o cliente —
    por isso a tabela fica FORA de `registry.RESOURCES` (sem CRUD generico): a trilha nao pode
    ser forjada pela API.

    Nota de indice: o projeto usa `index=True` por coluna (nao `__table_args__`), entao
    `workspaceId` e `at` tem indices proprios — o primeiro serve ao filtro/RLS e o segundo a
    poda por faixa (`at < corte`), que a retencao de 11b roda.
    """

    __tablename__ = "auditLog"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    # Quem fez. Nulo apenas em escrita anonima (so acontece fora de producao).
    userId: Mapped[str | None] = mapped_column("userId", String(64), nullable=True, index=True)
    # Workspace afetado, QUANDO deriva do pedido (ver `services/audit.py`).
    workspaceId: Mapped[str | None] = mapped_column("workspaceId", String(64), nullable=True, index=True)
    # Recurso escrito: primeiro segmento depois de `/api/` (`transactions`, `categories`, ...).
    resource: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    # `create` | `update` | `replace` | `delete` — derivado do metodo HTTP.
    action: Mapped[str] = mapped_column(String(16), nullable=False, default="")
    # Id do registro afetado, vindo do parametro de caminho (ex.: `{item_id}`).
    targetId: Mapped[str | None] = mapped_column("targetId", String(64), nullable=True)
    # ISO-8601 COM hora (UTC): a auditoria precisa de ordem fina.
    at: Mapped[str] = mapped_column(String(32), nullable=False, default="", index=True)
    # Origem legivel: `POST /api/transactions`, `DELETE /api/categories/cat1`...
    source: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    # `ok` = escrita bem-sucedida; `error` = tentativa de usuario AUTENTICADO que falhou.
    result: Mapped[str] = mapped_column(String(16), nullable=False, default="ok")
# 🚀 [FIM: BACKEND - MODELS - AUDIT LOG]


# 🚀 [INÍCIO: BACKEND - MODELS - OPEN FINANCE CONNECTION]
class OpenFinanceConnection(Base):
    __tablename__ = "openFinanceConnections"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    userId: Mapped[str | None] = mapped_column("userId", String(64), nullable=True, index=True)
    institutionId: Mapped[str] = mapped_column("institutionId", String(64), nullable=False, default="")
    institutionName: Mapped[str] = mapped_column("institutionName", String(255), nullable=False, default="")
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="connected")
    scopes: Mapped[list[str]] = mapped_column(JsonType, nullable=False, default=list)
    consentId: Mapped[str | None] = mapped_column("consentId", String(128), nullable=True)
    consentExpiresAt: Mapped[str] = mapped_column("consentExpiresAt", String(10), nullable=False, default="")
    lastSyncAt: Mapped[str | None] = mapped_column("lastSyncAt", String(10), nullable=True)
    accountIds: Mapped[list[str]] = mapped_column("accountIds", JsonType, nullable=False, default=list)
    # Id do item na Pluggy: e por ele que a sincronizacao busca contas e transacoes.
    itemId: Mapped[str | None] = mapped_column("itemId", String(64), nullable=True, index=True)
    provider: Mapped[str] = mapped_column(String(16), nullable=False, default="pluggy")
# 🚀 [FIM: BACKEND - MODELS - OPEN FINANCE CONNECTION]


# 🚀 [INÍCIO: BACKEND - MODELS - IMPORT TEMPLATE]
class ImportTemplate(Base):
    __tablename__ = "importTemplates"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    userId: Mapped[str | None] = mapped_column("userId", String(64), nullable=True, index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    format: Mapped[str] = mapped_column(String(16), nullable=False, default="CSV")
    dateColumn: Mapped[str] = mapped_column("dateColumn", String(255), nullable=False, default="")
    amountColumn: Mapped[str] = mapped_column("amountColumn", String(255), nullable=False, default="")
    descriptionColumn: Mapped[str] = mapped_column("descriptionColumn", String(255), nullable=False, default="")
# 🚀 [FIM: BACKEND - MODELS - IMPORT TEMPLATE]


# 🚀 [INÍCIO: BACKEND - MODELS - USER PROFILE]
class UserProfile(Base):
    __tablename__ = "userProfile"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    userId: Mapped[str | None] = mapped_column("userId", String(64), nullable=True, index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    surname: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    email: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    twoFactor: Mapped[bool] = mapped_column("twoFactor", Boolean, nullable=False, default=False)
    # Conta usada como PADRAO na importacao/cadastro rapido (§48). Quando vazia, o app
    # continua caindo na primeira conta da lista.
    defaultAccountId: Mapped[str | None] = mapped_column(
        "defaultAccountId", String(64), nullable=True
    )
# 🚀 [FIM: BACKEND - MODELS - USER PROFILE]


# 🚀 [INÍCIO: BACKEND - MODELS - IGNORED MOVEMENT]
class IgnoredMovement(Base):
    """Movimento de provedor que o usuario DESFEZ — a sincronizacao nao o traz de volta.

    Por que isto existe: o extrato continua no provedor (Mercado Pago / Open Finance) mesmo
    depois de o usuario desfazer a importacao. Como a deduplicacao compara apenas com o que
    existe no banco, a sincronizacao seguinte recriava os lancamentos — o usuario apagava e
    eles "voltavam sozinhos".

    Aqui fica o registro de que aquele movimento externo foi recusado: `externalId` do
    provedor + o workspace. E o que faz o desfazer PREVALECER, independente de onde o sistema
    e acessado.
    """

    __tablename__ = "ignoredMovements"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    workspaceId: Mapped[str | None] = mapped_column("workspaceId", String(64), index=True)
    externalId: Mapped[str] = mapped_column("externalId", String(128), nullable=False, index=True)
    # Origem do movimento (`mercadopago`, `openfinance`, ...) — diagnostico e desempate.
    source: Mapped[str] = mapped_column(String(32), nullable=False, default="")
    # MOTIVO do registro (R4): `undone` = o usuario DESFEZ a importacao (a sincronizacao deve
    # PULAR este id); `not_duplicate` = o usuario decidiu que a linha NAO e duplicata (a
    # sincronizacao pode importa-la; serve so para a deteccao nao perguntar de novo).
    kind: Mapped[str] = mapped_column(
        "kind", String(16), nullable=False, default="undone", server_default="undone"
    )
    createdAt: Mapped[str] = mapped_column("createdAt", String(30), nullable=False, default="")
# 🚀 [FIM: BACKEND - MODELS - IGNORED MOVEMENT]


# 🚀 [INÍCIO: BACKEND - MODELS - PUSH SUBSCRIPTION]
class PushSubscription(Base):
    """Inscricao de UM dispositivo para receber Web Push (lembretes das metas).

    O navegador entrega `endpoint` (URL do servico de push do fabricante) e o par de chaves
    `p256dh`/`auth`; o backend guarda e usa para cifrar a mensagem (VAPID). A tabela NAO esta em
    `registry.RESOURCES` de proposito: e segredo de dispositivo, nao um recurso do CRUD generico
    (mesmo tratamento de `auditLog`).
    """

    __tablename__ = "pushSubscriptions"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    userId: Mapped[str | None] = mapped_column("userId", String(64), nullable=True, index=True)
    endpoint: Mapped[str] = mapped_column(String(1000), nullable=False, unique=True)
    p256dh: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    auth: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    userAgent: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    createdAt: Mapped[str] = mapped_column("createdAt", String(10), nullable=False, default="")
# 🚀 [FIM: BACKEND - MODELS - PUSH SUBSCRIPTION]


# 💾 [FIM: BANCO DE DADOS - MODELS]

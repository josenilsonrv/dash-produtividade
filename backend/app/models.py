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


class Workspace(Base):
    __tablename__ = "workspaces"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    type: Mapped[str] = mapped_column(String(32), nullable=False, default="personal")
    # Dono do workspace quando o Supabase Auth esta habilitado.
    userId: Mapped[str | None] = mapped_column("userId", String(64), nullable=True, index=True)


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


class Category(Base):
    __tablename__ = "categories"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    userId: Mapped[str | None] = mapped_column("userId", String(64), nullable=True, index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    icon: Mapped[str] = mapped_column(String(64), nullable=False, default="folder")
    color: Mapped[str] = mapped_column(String(32), nullable=False, default="#6366f1")
    type: Mapped[str] = mapped_column(String(16), nullable=False, default="expense")
    subcategories: Mapped[list[dict[str, Any]]] = mapped_column(JsonType, nullable=False, default=list)


class CostCenter(Base):
    __tablename__ = "costCenters"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    workspaceId: Mapped[str | None] = mapped_column("workspaceId", String(64), index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    color: Mapped[str | None] = mapped_column(String(32), nullable=True)
    icon: Mapped[str | None] = mapped_column(String(64), nullable=True)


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


class PatrimonyItem(Base):
    __tablename__ = "patrimonyItems"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    workspaceId: Mapped[str | None] = mapped_column("workspaceId", String(64), index=True)
    kind: Mapped[str] = mapped_column(String(16), nullable=False, default="asset")
    name: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    category: Mapped[str] = mapped_column(String(32), nullable=False, default="otherAsset")
    amount: Mapped[float] = mapped_column(Money, nullable=False, default=0)
    notes: Mapped[str | None] = mapped_column(String(1000), nullable=True)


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


class ProfitDistribution(Base):
    __tablename__ = "profitDistributions"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    workspaceId: Mapped[str | None] = mapped_column("workspaceId", String(64), index=True)
    partner: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    amount: Mapped[float] = mapped_column(Money, nullable=False, default=0)
    date: Mapped[str] = mapped_column(String(10), nullable=False, default="")
    competence: Mapped[str] = mapped_column(String(7), nullable=False, default="")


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


class Budget(Base):
    __tablename__ = "budgets"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    workspaceId: Mapped[str | None] = mapped_column("workspaceId", String(64), index=True)
    categoryId: Mapped[str] = mapped_column("categoryId", String(64), nullable=False, default="")
    amount: Mapped[float] = mapped_column(Money, nullable=False, default=0)
    period: Mapped[str] = mapped_column(String(16), nullable=False, default="monthly")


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


class GoalMovement(Base):
    __tablename__ = "goalMovements"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    workspaceId: Mapped[str | None] = mapped_column("workspaceId", String(64), index=True)
    goalId: Mapped[str] = mapped_column("goalId", String(64), nullable=False, default="")
    type: Mapped[str] = mapped_column(String(16), nullable=False, default="deposit")
    amount: Mapped[float] = mapped_column(Money, nullable=False, default=0)
    date: Mapped[str] = mapped_column(String(10), nullable=False, default="")
    accountId: Mapped[str | None] = mapped_column("accountId", String(64), nullable=True)


class Transaction(Base):
    __tablename__ = "transactions"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    workspaceId: Mapped[str | None] = mapped_column("workspaceId", String(64), index=True)
    type: Mapped[str] = mapped_column(String(16), nullable=False, default="expense")
    description: Mapped[str] = mapped_column(String(500), nullable=False, default="")
    amount: Mapped[float] = mapped_column(Money, nullable=False, default=0)
    date: Mapped[str] = mapped_column(String(10), nullable=False, default="", index=True)
    categoryId: Mapped[str] = mapped_column("categoryId", String(64), nullable=False, default="")
    subcategoryId: Mapped[str | None] = mapped_column("subcategoryId", String(64), nullable=True)
    costCenterId: Mapped[str | None] = mapped_column("costCenterId", String(64), nullable=True)
    accountId: Mapped[str] = mapped_column("accountId", String(64), nullable=False, default="", index=True)
    toAccountId: Mapped[str | None] = mapped_column("toAccountId", String(64), nullable=True)
    cardId: Mapped[str | None] = mapped_column("cardId", String(64), nullable=True, index=True)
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


class Notification(Base):
    __tablename__ = "notifications"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    userId: Mapped[str | None] = mapped_column("userId", String(64), nullable=True, index=True)
    title: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    message: Mapped[str] = mapped_column(String(1000), nullable=False, default="")
    type: Mapped[str] = mapped_column(String(16), nullable=False, default="info")
    read: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    date: Mapped[str] = mapped_column(String(10), nullable=False, default="")


class Client(Base):
    __tablename__ = "clients"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    workspaceId: Mapped[str | None] = mapped_column("workspaceId", String(64), index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    email: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    phone: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    type: Mapped[str] = mapped_column(String(8), nullable=False, default="pf")
    document: Mapped[str | None] = mapped_column(String(32), nullable=True)


class Receivable(Base):
    __tablename__ = "receivables"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    workspaceId: Mapped[str | None] = mapped_column("workspaceId", String(64), index=True)
    clientId: Mapped[str] = mapped_column("clientId", String(64), nullable=False, default="")
    description: Mapped[str] = mapped_column(String(500), nullable=False, default="")
    amount: Mapped[float] = mapped_column(Money, nullable=False, default=0)
    dueDate: Mapped[str] = mapped_column("dueDate", String(10), nullable=False, default="")
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="open")


class Institution(Base):
    __tablename__ = "institutions"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    logoKey: Mapped[str] = mapped_column("logoKey", String(64), nullable=False, default="landmark")
    color: Mapped[str] = mapped_column(String(32), nullable=False, default="#6366f1")
    provider: Mapped[str] = mapped_column(String(16), nullable=False, default="sandbox")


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
    levels: Mapped[dict[str, Any] | None] = mapped_column(JsonType, nullable=True)
    transactionIds: Mapped[list[str] | None] = mapped_column("transactionIds", JsonType, nullable=True)
    possibleItems: Mapped[list[dict[str, Any]] | None] = mapped_column("possibleItems", JsonType, nullable=True)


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


class ImportTemplate(Base):
    __tablename__ = "importTemplates"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    userId: Mapped[str | None] = mapped_column("userId", String(64), nullable=True, index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    format: Mapped[str] = mapped_column(String(16), nullable=False, default="CSV")
    dateColumn: Mapped[str] = mapped_column("dateColumn", String(255), nullable=False, default="")
    amountColumn: Mapped[str] = mapped_column("amountColumn", String(255), nullable=False, default="")
    descriptionColumn: Mapped[str] = mapped_column("descriptionColumn", String(255), nullable=False, default="")


class UserProfile(Base):
    __tablename__ = "userProfile"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    userId: Mapped[str | None] = mapped_column("userId", String(64), nullable=True, index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    surname: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    email: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    twoFactor: Mapped[bool] = mapped_column("twoFactor", Boolean, nullable=False, default=False)





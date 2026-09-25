# 🚀 [INÍCIO: BACKEND - REGISTRY]
"""Registro unico dos recursos expostos pela API.

Cada entrada liga o NOME da rota (`/api/<recurso>`) ao modelo SQLAlchemy, ao mesmo
nome de collection usado em `src/services/db.ts` do frontend.
"""
from __future__ import annotations

from sqlalchemy.orm import DeclarativeBase

from . import models

# recurso -> modelo. A ORDEM tambem e usada para semear os dados.
RESOURCES: dict[str, type[DeclarativeBase]] = {
    "workspaces": models.Workspace,
    "categories": models.Category,
    "categoryRules": models.CategoryRule,
    "institutions": models.Institution,
    "accounts": models.Account,
    "cards": models.CreditCard,
    "transactions": models.Transaction,
    "budgets": models.Budget,
    "goals": models.Goal,
    "goalMovements": models.GoalMovement,
    "investments": models.Investment,
    "notifications": models.Notification,
    "clients": models.Client,
    "receivables": models.Receivable,
    "costCenters": models.CostCenter,
    "cardStatementPayments": models.CardStatementPayment,
    "recurrenceRules": models.RecurrenceRule,
    "patrimonyItems": models.PatrimonyItem,
    "employees": models.Employee,
    "proLabore": models.ProLabore,
    "inventoryProducts": models.InventoryProduct,
    "inventoryMovements": models.InventoryMovement,
    "profitDistributions": models.ProfitDistribution,
    "taxProfiles": models.TaxProfile,
    "importJobs": models.ImportJob,
    "openFinanceConnections": models.OpenFinanceConnection,
    "importTemplates": models.ImportTemplate,
    "categoryKeywords": models.CategoryKeyword,
    "userProfile": models.UserProfile,
    # Movimentos externos que o usuario desfez: fica no registro (e no "Excluir tudo") para a
    # proxima sincronizacao nao recriar o que ele apagou de proposito.
    "ignoredMovements": models.IgnoredMovement,
}

# Recursos com dados de demonstracao (usados por `seed_demo_data`).
DEMO_RESOURCES: tuple[str, ...] = (
    "workspaces",
    "categories",
    "institutions",
    "accounts",
    "cards",
    "transactions",
    "budgets",
    "goals",
    "investments",
    "notifications",
    "clients",
    "receivables",
    "costCenters",
)


def resource_for(name: str) -> type[DeclarativeBase] | None:
    return RESOURCES.get(name)
# 🚀 [FIM: BACKEND - REGISTRY]

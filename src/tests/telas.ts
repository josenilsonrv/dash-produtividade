// 🧪 [INÍCIO: TESTE - TELAS]
import type { ComponentType } from 'react';
import { MainLayout } from '../components/layout/MainLayout.tsx';
import { AIAssistantPage } from '../pages/AIAssistantPage.tsx';
import { AccountsPage } from '../pages/AccountsPage.tsx';
import { BudgetPage } from '../pages/BudgetPage.tsx';
import { CashFlowPage } from '../pages/CashFlowPage.tsx';
import { ClientsPage } from '../pages/ClientsPage.tsx';
import { CostCentersPage } from '../pages/CostCentersPage.tsx';
import { CreditCardsPage } from '../pages/CreditCardsPage.tsx';
import { Dashboard } from '../pages/DashboardPage.tsx';
import { DREPage } from '../pages/DREPage.tsx';
import { EmployeesPage } from '../pages/EmployeesPage.tsx';
import { ExpensesPage, FixedExpensesPage, VariableExpensesPage } from '../pages/ExpensesPage.tsx';
import { GoalsPage } from '../pages/GoalsPage.tsx';
import { ImportPage } from '../pages/ImportPage.tsx';
import { InstallmentsPage } from '../pages/InstallmentsPage.tsx';
import { InventoryPage } from '../pages/InventoryPage.tsx';
import { InvestmentsPage } from '../pages/InvestmentsPage.tsx';
import { LoginPage } from '../pages/LoginPage.tsx';
import { NotificationsPage } from '../pages/NotificationsPage.tsx';
import { PatrimonyPage } from '../pages/PatrimonyPage.tsx';
import { ProLaborePage } from '../pages/ProLaborePage.tsx';
import { ProfitDistributionPage } from '../pages/ProfitDistributionPage.tsx';
import { ReceivablesPage } from '../pages/ReceivablesPage.tsx';
import { ReconciliationPage } from '../pages/ReconciliationPage.tsx';
import { RecurringPage } from '../pages/RecurringPage.tsx';
import { ReportsPage } from '../pages/ReportsPage.tsx';
import { RevenuesPage } from '../pages/RevenuesPage.tsx';
import { SettingsPage } from '../pages/SettingsPage.tsx';
import { StatementPage } from '../pages/StatementPage.tsx';
import { TaxPlanningPage } from '../pages/TaxPlanningPage.tsx';
import { TransactionsPage } from '../pages/TransactionsPage.tsx';

/**
 * TODAS as telas do app em um lugar so, para as auditorias automaticas (layout, avisos de
 * render) nao ficarem desatualizadas quando uma tela nova entra.
 *
 * A fonte da verdade continua sendo o roteador de `MainLayout.renderPage()`; este mapa espelha
 * o mesmo conjunto que o smoke cobre (`scripts/smoke-render.tsx`). `MainLayout` entra por ser o
 * shell (sidebar, topbar, nav inferior).
 */
export const TELAS: Record<string, ComponentType> = {
  MainLayout,
  LoginPage,
  Dashboard,
  AccountsPage,
  BudgetPage,
  InvestmentsPage,
  ReportsPage,
  NotificationsPage,
  SettingsPage,
  ClientsPage,
  CashFlowPage,
  DREPage,
  AIAssistantPage,
  ExpensesPage,
  FixedExpensesPage,
  VariableExpensesPage,
  RevenuesPage,
  CreditCardsPage,
  CostCentersPage,
  RecurringPage,
  PatrimonyPage,
  ReconciliationPage,
  GoalsPage,
  EmployeesPage,
  ProLaborePage,
  InventoryPage,
  ProfitDistributionPage,
  TransactionsPage,
  StatementPage,
  InstallmentsPage,
  ReceivablesPage,
  TaxPlanningPage,
  ImportPage,
};
// 🧪 [FIM: TESTE - TELAS]

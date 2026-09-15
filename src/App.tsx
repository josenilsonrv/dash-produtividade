import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useApp, AppProvider } from './context/AppContext.tsx';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { Button } from './components/ui/Button.tsx';
import { Card, MetricCard } from './components/ui/Card.tsx';
import { PageMetrics } from './components/layout/PageMetrics.tsx';
import { OperationalPageLayout } from './components/layout/OperationalPageLayout.tsx';
import { QuickEntryPanel } from './components/layout/QuickEntryPanel.tsx';
import { DataListPanel } from './components/layout/DataListPanel.tsx';
import { SyncBanner } from './components/layout/SyncBanner.tsx';
import { FinancialTimeSeriesChart } from './components/charts/FinancialTimeSeriesChart.tsx';
import { FinancialDonutChart } from './components/charts/FinancialDonutChart.tsx';
import { useFinancialChartModel } from './hooks/useFinancialChartModel.ts';
import { divergenceInfo } from './lib/divergence.ts';
import { expectedTotals } from './lib/financialSeries.ts';
import { installmentsRemaining } from './lib/installments.ts';
import { TransactionsPage } from './pages/TransactionsPage.tsx';
import { ImportPage } from './pages/ImportPage.tsx';
import { RevenuesPage } from './pages/RevenuesPage.tsx';
import { ExpensesPage, FixedExpensesPage, VariableExpensesPage } from './pages/ExpensesPage.tsx';
import { CreditCardsPage } from './pages/CreditCardsPage.tsx';
import { CostCentersPage } from './pages/CostCentersPage.tsx';
import { RecurringPage } from './pages/RecurringPage.tsx';
import { PatrimonyPage } from './pages/PatrimonyPage.tsx';
import { ReconciliationPage } from './pages/ReconciliationPage.tsx';
import { GoalsPage } from './pages/GoalsPage.tsx';
import { EmployeesPage } from './pages/EmployeesPage.tsx';
import { ProLaborePage } from './pages/ProLaborePage.tsx';
import { InventoryPage } from './pages/InventoryPage.tsx';
import { ProfitDistributionPage } from './pages/ProfitDistributionPage.tsx';
import { InstallmentsPage } from './pages/InstallmentsPage.tsx';
import { StatementPage } from './pages/StatementPage.tsx';
import { ReceivablesPage } from './pages/ReceivablesPage.tsx';
import { TaxPlanningPage } from './pages/TaxPlanningPage.tsx';
import { AccountFormModal } from './components/forms/AccountFormModal.tsx';
import { BudgetFormModal } from './components/forms/BudgetFormModal.tsx';
import { InvestmentFormModal } from './components/forms/InvestmentFormModal.tsx';
import { ClientFormModal } from './components/forms/ClientFormModal.tsx';
import { ReceivableFormModal } from './components/forms/ReceivableFormModal.tsx';
import { CategoryFormModal } from './components/forms/CategoryFormModal.tsx';
import { ConfirmDialog } from './components/ui/ConfirmDialog.tsx';
import { EmptyState } from './components/ui/EmptyState.tsx';
import { Field, Input, Select } from './components/ui/Field.tsx';
import { Modal } from './components/ui/Modal.tsx';
import { WorkspaceManagerModal } from './components/workspaces/WorkspaceManagerModal.tsx';
import { Avatar } from './components/ui/Avatar.tsx';
import { BrandMark } from './components/ui/BrandMark.tsx';
import { downloadJson } from './lib/download.ts';
import { currentStatementForCard } from './lib/creditCardStatements.ts';
import { buildDre } from './lib/dre.ts';
import { buildPatrimony } from './lib/patrimony.ts';
import { openCardAmount } from './lib/creditCardStatements.ts';
import { loadProfile, saveProfile, temPerfilSalvo } from './services/settings.ts';
import { exportAllData, importAllData, resetAllData, restaurarPadroes } from './services/db.ts';
import { avisarMudancaLocal } from './services/realtime.ts';
import { formatDate, formatDateShort, formatMonthLabel, getCurrentMonth, lastMonths, todayISO } from './lib/format.ts';
import { downloadText, openPrintableHtml, toCsv } from './lib/download.ts';
import { Icon, resolveIcon, type IconName } from './lib/icons.tsx';
import type { Account, Budget, Category, Client, Investment, Receivable, ReprocessarResult, ThemeMode, UserProfile } from './types/index.ts';

/** Opções do seletor de tema (usadas na barra superior e em Configurações). */
const THEME_OPTIONS: { value: ThemeMode; label: string; icon: IconName }[] = [
  { value: 'light', label: 'Claro', icon: 'sun' },
  { value: 'dark', label: 'Escuro', icon: 'moon' },
  { value: 'violet', label: 'Violeta', icon: 'sparkles' },
];

/**
 * ASSISTENTE FINANCEIRO — implementado, porém DESATIVADO para o usuário.
 *
 * A tela e a lógica existem no código, mas a entrada fica oculta enquanto os cálculos
 * não forem feitos pelo backend (§48: a IA interpreta, o backend calcula).
 * Para reativar, basta trocar para `true` — nenhum outro ajuste é necessário.
 */
const AI_ASSISTANT_ENABLED = false;

/**
 * Seção "Segurança" das Configurações (alterar senha, 2FA, sessões ativas).
 *
 * Continua OCULTA mesmo com o login integrado, porque o que ela oferece ainda não seria
 * real: "Sessões ativas" não tem API no Supabase Auth (o card precisa ser REMOVIDO), o
 * 2FA (MFA/TOTP) aumenta o risco de ficar sem acesso e só entra junto com códigos de
 * recuperação guardados, e a troca de senha pela UI precisa decidir se substitui o fluxo
 * por e-mail — que hoje já funciona em "Esqueci minha senha". A recuperação de acesso
 * manual está documentada (painel do Supabase).
 */
const ACCOUNT_SECURITY_ENABLED = false;

// ============ COMPONENTES COMPARTILHADOS ============
// Card, MetricCard, Button, Modal, Toast e Icon vivem em src/components/ui e src/lib.

// Dashboard Component
export const Dashboard: React.FC = () => {
  const { transactions, accounts, cards, categories, goals, investments, receivables, patrimonyItems, currentWorkspace, formatCurrency } = useApp();
  const latestMonth = useMemo(() => {
    const months = transactions.map((t) => t.date.slice(0, 7)).sort();
    return months[months.length - 1] ?? getCurrentMonth();
  }, [transactions]);
  const [selectedMonth, setSelectedMonth] = useState('');
  const currentMonth = selectedMonth || latestMonth;

  const monthTransactions = useMemo(() =>
    transactions.filter(t => t.date.startsWith(currentMonth)),
    [transactions, currentMonth]
  );

  const totalIncome = useMemo(() =>
    monthTransactions.filter(t => t.type === 'income' && t.status === 'paid').reduce((sum, t) => sum + t.amount, 0),
    [monthTransactions]
  );

  const totalExpenses = useMemo(() =>
    monthTransactions.filter(t => t.type === 'expense' && t.status === 'paid').reduce((sum, t) => sum + t.amount, 0),
    [monthTransactions]
  );

  const totalBalance = useMemo(() =>
    accounts.reduce((sum, a) => sum + a.balance, 0),
    [accounts]
  );

  const totalInvestments = useMemo(() =>
    investments.reduce((sum, i) => sum + i.currentValue, 0),
    [investments]
  );

  // Fatura aberta dos cartões entra como PASSIVO (mesma fonte do módulo de cartões).
  const cardDebtTotal = useMemo(
    () => cards.reduce((sum, card) => sum + openCardAmount(card.id, transactions), 0),
    [cards, transactions],
  );

  // Patrimônio líquido calculado na fonte única (§22 / §54).
  const patrimony = useMemo(
    () => buildPatrimony(accounts, investments, patrimonyItems, cardDebtTotal),
    [accounts, investments, patrimonyItems, cardDebtTotal],
  );
  const netWorth = patrimony.net;

  const result = totalIncome - totalExpenses;

  // Category breakdown for expenses
  const expenseByCategory = useMemo(() => {
    const map: Record<string, number> = {};
    monthTransactions.filter(t => t.type === 'expense' && t.status === 'paid').forEach(t => {
      const cat = categories.find(c => c.id === t.categoryId);
      if (cat) {
        map[cat.name] = (map[cat.name] || 0) + t.amount;
      }
    });
    return Object.entries(map).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
  }, [monthTransactions, categories]);


  // Monthly evolution (last 6 months)
  const monthlyEvolution = useMemo(() => {
    const months = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date();
      d.setMonth(d.getMonth() - i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('pt-BR', { month: 'short' });
      const monthTx = transactions.filter(t => t.date.startsWith(key));
      const inc = monthTx.filter(t => t.type === 'income' && t.status === 'paid').reduce((s, t) => s + t.amount, 0);
      const exp = monthTx.filter(t => t.type === 'expense' && t.status === 'paid').reduce((s, t) => s + t.amount, 0);
      months.push({ month: label, receitas: inc, despesas: exp, saldo: inc - exp });
    }
    return months;
  }, [transactions]);

  // Fixed vs Variable
  const fixedExpenses = useMemo(() =>
    monthTransactions.filter(t => t.type === 'expense' && t.isFixed && t.status === 'paid').reduce((s, t) => s + t.amount, 0),
    [monthTransactions]
  );
  const variableExpenses = totalExpenses - fixedExpenses;

  // Card spending
  // Fatura atual de cada cartão pelo CICLO de fechamento (não pelo mês calendário).
  const cardSpending = useMemo(() => {
    return cards.map(card => ({
      ...card,
      spent: currentStatementForCard(card, transactions).total,
    }));
  }, [cards, transactions]);

  // Recent transactions
  const recentTransactions = useMemo(() =>
    [...monthTransactions].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5),
    [monthTransactions]
  );

  // Savings rate
  const savingsRate = totalIncome > 0 ? ((totalIncome - totalExpenses) / totalIncome * 100) : 0;

  /*
   * Previstos e parcelamentos do resumo — DERIVADOS dos lançamentos, sem nenhum valor fixo.
   *
   * "Receitas Previstas"/"Saldo Projetado" usam o que ainda está pendente no mês escolhido
   * (a mesma regra de `isExpected` que alimenta o gráfico de fluxo de caixa). "Parcelamentos
   * Futuros" é o saldo devedor das parcelas em aberto (`src/lib/installments.ts`, a mesma
   * fonte da tela de Parcelamentos). Com tudo zerado, os três mostram R$ 0,00.
   */
  const planned = useMemo(
    () => expectedTotals(transactions, currentMonth),
    [transactions, currentMonth],
  );
  const futureInstallments = useMemo(
    () => installmentsRemaining(transactions),
    [transactions],
  );

  // ===== Comparativos reais (sem números fixos) =====
  const previousMonth = useMemo(() => {
    const [y, m] = currentMonth.split('-').map(Number);
    const d = new Date(y, m - 2, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }, [currentMonth]);

  const previousMonthTx = useMemo(
    () => transactions.filter((t) => t.date.startsWith(previousMonth)),
    [transactions, previousMonth],
  );

  /** Variação percentual vs mês anterior. `goodWhenUp` decide a cor (despesa sobe = ruim). */
  const trendOf = (current: number, previous: number, goodWhenUp = true) => {
    if (previous <= 0) return undefined;
    const delta = ((current - previous) / previous) * 100;
    if (!Number.isFinite(delta) || Math.abs(delta) < 0.5) return undefined;
    return { value: Math.round(Math.abs(delta)), positive: goodWhenUp ? delta > 0 : delta < 0 };
  };

  const previousIncome = previousMonthTx
    .filter((t) => t.type === 'income' && t.status === 'paid')
    .reduce((s, t) => s + t.amount, 0);
  const previousExpenses = previousMonthTx
    .filter((t) => t.type === 'expense' && t.status === 'paid')
    .reduce((s, t) => s + t.amount, 0);

  const incomeTrend = trendOf(totalIncome, previousIncome);
  const expenseTrend = trendOf(totalExpenses, previousExpenses, false);

  // Rentabilidade da carteira: valor atual x total aportado.
  const totalInvested = useMemo(() => investments.reduce((s, i) => s + i.amount, 0), [investments]);
  const investmentReturn = totalInvested > 0
    ? { value: Math.round(((totalInvestments - totalInvested) / totalInvested) * 100), positive: totalInvestments >= totalInvested }
    : undefined;

  // ===== Indicadores empresariais (§24) =====
  const isBusinessWorkspace = currentWorkspace.type === 'business';
  const forecast = useFinancialChartModel(isBusinessWorkspace ? 'business' : 'personal', 'projection', { days: 30 });
  const forecastClosing = isBusinessWorkspace
    ? Number(forecast.points[forecast.points.length - 1]?.closing ?? 0)
    : 0;

  const receivableStats = useMemo(() => {
    const today = todayISO();
    const pending = receivables.filter((r) => r.status === 'open' || r.status === 'overdue');
    return {
      open: pending.reduce((s, r) => s + r.amount, 0),
      overdue: pending.filter((r) => r.dueDate < today).reduce((s, r) => s + r.amount, 0),
    };
  }, [receivables]);

  const payableTotal = useMemo(
    () => transactions
      .filter((t) => t.type === 'expense' && (t.status === 'pending' || t.status === 'overdue'))
      .reduce((s, t) => s + t.amount, 0),
    [transactions],
  );

  // Estatísticas do gráfico hero (evolução)
  const heroStats = useMemo(() => {
    const n = monthlyEvolution.length || 1;
    return {
      avgIncome: monthlyEvolution.reduce((s, m) => s + m.receitas, 0) / n,
      avgExpense: monthlyEvolution.reduce((s, m) => s + m.despesas, 0) / n,
      accumulated: monthlyEvolution.reduce((s, m) => s + m.saldo, 0),
    };
  }, [monthlyEvolution]);

  return (
    <div className="space-y-6 sm:space-y-8 lg:space-y-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-gray-900 dark:text-white">Dashboard</h1>
          <p className="text-sm sm:text-base lg:text-lg text-gray-500 dark:text-gray-400 mt-1">{formatMonthLabel(currentMonth)}</p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={currentMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            aria-label="Mês de referência"
            className="w-full sm:w-auto px-3 sm:px-4 py-2 rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 text-sm"
          >
            {lastMonths(12).reverse().map((m) => <option key={m} value={m}>{formatMonthLabel(m)}</option>)}
          </select>
        </div>
      </div>

      {/* Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-5 lg:gap-6">
        <MetricCard title="Saldo Atual" value={formatCurrency(totalBalance)} icon="wallet" color="#3b82f6" />
        <MetricCard title={isBusinessWorkspace ? 'Receita' : 'Receitas'} value={formatCurrency(totalIncome)} icon="trendingUp" color="#22c55e" trend={incomeTrend} />
        <MetricCard title={isBusinessWorkspace ? 'Custos' : 'Despesas'} value={formatCurrency(totalExpenses)} icon="trendingDown" color="#ef4444" trend={expenseTrend} />
        <MetricCard title="Resultado" value={formatCurrency(result)} icon={result >= 0 ? 'check' : 'alert'} color={result >= 0 ? '#22c55e' : '#ef4444'} />
        <MetricCard title="Investimentos" value={formatCurrency(totalInvestments)} icon="chartColumn" color="#0ea5e9" trend={investmentReturn} />
        <MetricCard title="Patrimônio" value={formatCurrency(netWorth)} icon="landmark" color="#06b6d4" />
      </div>

      {/* Indicadores empresariais (§24) */}
      {isBusinessWorkspace && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <MetricCard title="Contas a receber" value={formatCurrency(receivableStats.open)} icon="dollar" color="#22c55e" />
          <MetricCard title="Contas a pagar" value={formatCurrency(payableTotal)} icon="receipt" color="#ef4444" />
          <MetricCard title="Inadimplência" value={formatCurrency(receivableStats.overdue)} icon="circleAlert" color="#f59e0b" />
          <MetricCard title="Previsão 30 dias" value={formatCurrency(forecastClosing)} icon="chartLine" color="#8b5cf6" />
        </div>
      )}

      {/* Gráfico financeiro universal (Pessoal × Empresa) */}
      <Card>
        <PageMetrics
          items={[
            { label: 'Média de receitas', value: formatCurrency(heroStats.avgIncome), tone: 'positive' },
            { label: 'Média de despesas', value: formatCurrency(heroStats.avgExpense), tone: 'negative' },
            { label: 'Resultado acumulado', value: formatCurrency(heroStats.accumulated), tone: 'brand' },
          ]}
        />
      </Card>

      <FinancialTimeSeriesChart context={currentWorkspace.type} />

      {/* Distribuição por categoria (componente universal) */}
      <FinancialDonutChart
        title={isBusinessWorkspace ? 'Custos por Categoria' : 'Despesas por Categoria'}
        data={expenseByCategory}
      />

      {/* Second Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 lg:gap-8">
        {/* Financial Summary */}
        <Card className="p-5 lg:p-6 lg:col-span-2">
          <h3 className="text-xl font-semibold text-gray-900 dark:text-white mb-4">Resumo Financeiro</h3>
          {/*
            No celular os 5 indicadores ficam em 2 colunas com tipografia reduzida:
            com `text-2xl` fixo os valores em moeda vazavam do cartao.
          */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-5">
            <div className="p-3 sm:p-4 rounded-inner bg-green-50 dark:bg-green-900/20 min-w-0">
              <p className="text-xs sm:text-sm text-green-600 dark:text-green-400 font-medium">Saldo Disponível</p>
              <p className="text-base sm:text-2xl font-bold tabular-nums break-words text-green-700 dark:text-green-300">{formatCurrency(totalBalance)}</p>
            </div>
            <div className="p-3 sm:p-4 rounded-inner bg-red-50 dark:bg-red-900/20 min-w-0">
              <p className="text-xs sm:text-sm text-red-600 dark:text-red-400 font-medium">Contas a Pagar</p>
              <p className="text-base sm:text-2xl font-bold tabular-nums break-words text-red-700 dark:text-red-300">{formatCurrency(monthTransactions.filter(t => t.type === 'expense' && t.status === 'pending').reduce((s, t) => s + t.amount, 0))}</p>
            </div>
            <div className="p-3 sm:p-4 rounded-inner bg-indigo-50 dark:bg-indigo-900/20 min-w-0">
              <p className="text-xs sm:text-sm text-indigo-600 dark:text-indigo-400 font-medium">Faturas Abertas</p>
              <p className="text-base sm:text-2xl font-bold tabular-nums break-words text-indigo-700 dark:text-indigo-300">{formatCurrency(cardSpending.reduce((s, c) => s + c.spent, 0))}</p>
            </div>
            <div className="p-3 sm:p-4 rounded-inner bg-blue-50 dark:bg-blue-900/20 min-w-0">
              <p className="text-xs sm:text-sm text-blue-600 dark:text-blue-400 font-medium">Parcelamentos Futuros</p>
              <p className="text-base sm:text-2xl font-bold tabular-nums break-words text-blue-700 dark:text-blue-300">{formatCurrency(futureInstallments)}</p>
            </div>
            <div className="p-3 sm:p-4 rounded-inner bg-amber-50 dark:bg-amber-900/20 min-w-0">
              <p className="text-xs sm:text-sm text-amber-600 dark:text-amber-400 font-medium">Receitas Previstas</p>
              <p className="text-base sm:text-2xl font-bold tabular-nums break-words text-amber-700 dark:text-amber-300">{formatCurrency(planned.income)}</p>
            </div>
            <div className="p-3 sm:p-4 rounded-inner bg-cyan-50 dark:bg-cyan-900/20 min-w-0">
              <p className="text-xs sm:text-sm text-cyan-600 dark:text-cyan-400 font-medium">Saldo Projetado</p>
              <p className="text-base sm:text-2xl font-bold tabular-nums break-words text-cyan-700 dark:text-cyan-300">{formatCurrency(totalBalance + planned.net)}</p>
            </div>
          </div>
          {/* Indicators */}
          <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
            <div className="text-center p-3 rounded-inner bg-gray-50 dark:bg-gray-700/50 min-w-0">
              <p className="text-xs text-gray-500 dark:text-gray-400 truncate">Taxa de Poupança</p>
              <p className="text-base sm:text-lg font-bold tabular-nums text-indigo-600">{savingsRate.toFixed(1)}%</p>
            </div>
            <div className="text-center p-3 rounded-inner bg-gray-50 dark:bg-gray-700/50 min-w-0">
              <p className="text-xs text-gray-500 dark:text-gray-400 truncate">Despesas Fixas</p>
              <p className="text-base sm:text-lg font-bold tabular-nums break-words text-gray-700 dark:text-gray-200">{formatCurrency(fixedExpenses)}</p>
            </div>
            <div className="text-center p-3 rounded-inner bg-gray-50 dark:bg-gray-700/50 min-w-0">
              <p className="text-xs text-gray-500 dark:text-gray-400 truncate">Despesas Variáveis</p>
              <p className="text-base sm:text-lg font-bold tabular-nums break-words text-gray-700 dark:text-gray-200">{formatCurrency(variableExpenses)}</p>
            </div>
            <div className="text-center p-3 rounded-inner bg-gray-50 dark:bg-gray-700/50 min-w-0">
              <p className="text-xs text-gray-500 dark:text-gray-400 truncate">% Comprometido</p>
              <p className="text-base sm:text-lg font-bold tabular-nums text-orange-600">{totalIncome > 0 ? (totalExpenses / totalIncome * 100).toFixed(1) : 0}%</p>
            </div>
          </div>
        </Card>

        {/* Goals Progress */}
        <Card className="p-5 lg:p-6">
          <h3 className="text-xl font-semibold text-gray-900 dark:text-white mb-4">Metas</h3>
          <div className="space-y-4">
            {goals.map(goal => {
              const progress = (goal.currentAmount / goal.targetAmount) * 100;
              return (
                <div key={goal.id} className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-lg shrink-0">{<Icon name={resolveIcon(goal.icon)} size={18} />}</span>
                      <span className="text-sm font-medium text-gray-700 dark:text-gray-200 truncate">{goal.name}</span>
                    </div>
                    <span className="text-xs text-gray-500 shrink-0 tabular-nums">{progress.toFixed(0)}%</span>
                  </div>
                  <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2">
                    <div className="h-2 rounded-full transition-all duration-500" style={{ width: `${Math.min(progress, 100)}%`, backgroundColor: goal.color }} />
                  </div>
                  <div className="flex justify-between gap-2 text-xs text-gray-500 tabular-nums">
                    <span className="truncate">{formatCurrency(goal.currentAmount)}</span>
                    <span className="truncate">{formatCurrency(goal.targetAmount)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      {/* Third Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-8">
        {/* Recent Transactions */}
        <Card className="p-5 lg:p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white">Transações Recentes</h3>
            <button className="text-sm text-indigo-600 hover:text-indigo-700 font-medium inline-flex items-center gap-1">Ver todas <Icon name="arrowRight" size={14} /></button>
          </div>
          <div className="space-y-3">
            {recentTransactions.map(t => {
              const cat = categories.find(c => c.id === t.categoryId);
              return (
                <div key={t.id} className="flex items-center justify-between py-3 border-b border-gray-100 dark:border-gray-700 last:border-0">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-inner flex items-center justify-center text-sm" style={{ backgroundColor: (cat?.color || '#3b82f6') + '20' }}>
                      {<Icon name={resolveIcon(cat?.icon || 'wallet')} size={18} />}
                    </div>
                    <div>
                      <p className="text-sm font-medium text-gray-900 dark:text-white">{t.description}</p>
                      <p className="text-xs text-gray-500">{formatDateShort(t.date)} • {cat?.name}</p>
                    </div>
                  </div>
                  <span className={`text-sm font-semibold ${t.type === 'income' ? 'text-green-600' : t.type === 'transfer' ? 'text-blue-600' : 'text-red-500'}`}>
                    {t.type === 'income' ? '+' : t.type === 'transfer' ? <Icon name="switch" size={14} className="inline -mt-0.5" /> : '-'} {formatCurrency(t.amount)}
                  </span>
                </div>
              );
            })}
          </div>
        </Card>

        {/* Credit Cards Summary */}
        <Card className="p-5 lg:p-6">
          <h3 className="text-xl font-semibold text-gray-900 dark:text-white mb-4">Cartões de Crédito</h3>
          <div className="space-y-4">
            {cardSpending.map(card => {
              const usagePercent = (card.spent / card.limit) * 100;
              return (
                <div key={card.id} className="p-4 rounded-inner border border-gray-200 dark:border-gray-700">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-lg flex items-center justify-center text-white text-xs font-bold" style={{ backgroundColor: card.color }}>
                        {card.last4}
                      </div>
                      <div>
                        <p className="text-sm font-medium text-gray-900 dark:text-white">{card.name}</p>
                        <p className="text-xs text-gray-500">Fecha dia {card.closingDay} • Vence dia {card.dueDay}</p>
                      </div>
                    </div>
                  </div>
                  <div className="flex justify-between text-sm mb-2">
                    <span className="text-gray-500">Usado: {formatCurrency(card.spent)}</span>
                    <span className="text-gray-500">Limite: {formatCurrency(card.limit)}</span>
                  </div>
                  <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2">
                    <div
                      className={`h-2 rounded-full transition-all ${usagePercent > 80 ? 'bg-red-500' : usagePercent > 60 ? 'bg-yellow-500' : 'bg-green-500'}`}
                      style={{ width: `${Math.min(usagePercent, 100)}%` }}
                    />
                  </div>
                  <p className="text-xs text-gray-400 mt-1">Disponível: {formatCurrency(card.limit - card.spent)}</p>
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      {/* Insights */}
      <Card className="p-5 lg:p-6">
        <h3 className="text-xl font-semibold text-gray-900 dark:text-white mb-4"><Icon name="sparkles" size={18} className="inline -mt-0.5" /> Insights</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          <div className="p-4 rounded-inner bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800">
            <p className="text-sm font-medium text-amber-800 dark:text-amber-200"><Icon name="alert" size={14} className="inline -mt-0.5" /> Orçamento Alimentação</p>
            <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">Você já utilizou 92% do orçamento de Alimentação deste mês.</p>
          </div>
          <div className="p-4 rounded-inner bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800">
            <p className="text-sm font-medium text-blue-800 dark:text-blue-200"><Icon name="chartColumn" size={14} className="inline -mt-0.5" /> Delivery aumentou</p>
            <p className="text-xs text-blue-600 dark:text-blue-400 mt-1">Seus gastos com delivery aumentaram 34% comparados ao mês passado.</p>
          </div>
          <div className="p-4 rounded-inner bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800">
            <p className="text-sm font-medium text-green-800 dark:text-green-200"><Icon name="check" size={14} className="inline -mt-0.5" /> Meta no caminho</p>
            <p className="text-xs text-green-600 dark:text-green-400 mt-1">Reserva de emergência está 50.7% concluída. Continue assim!</p>
          </div>
        </div>
      </Card>
    </div>
  );
};

// Accounts Page
/** Rótulos dos tipos de conta (mesma nomenclatura do formulário). */
const ACCOUNT_TYPE_LABEL: Record<Account['type'], string> = {
  checking: 'Corrente',
  savings: 'Poupança',
  digital: 'Carteira digital',
  cash: 'Dinheiro',
  investment: 'Investimento',
};

export const AccountsPage: React.FC = () => {
  const { accounts, transactions, addAccount, formatCurrency, deleteAccount } = useApp();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Account | null>(null);
  const [toDelete, setToDelete] = useState<Account | null>(null);
  const [form, setForm] = useState({ name: '', institution: '', type: 'checking' as Account['type'], balance: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});

  const accountStats = useMemo(() => {
    return accounts.map(account => {
      const monthTx = transactions.filter(t => t.accountId === account.id && t.date.startsWith(getCurrentMonth()));
      const income = monthTx.filter(t => t.type === 'income' && t.status === 'paid').reduce((s, t) => s + t.amount, 0);
      const expenses = monthTx.filter(t => t.type === 'expense' && t.status === 'paid').reduce((s, t) => s + t.amount, 0);
      return { ...account, income, expenses };
    });
  }, [accounts, transactions]);

  const totalBalance = accounts.reduce((s, a) => s + a.balance, 0);
  const monthIncome = accountStats.reduce((s, a) => s + a.income, 0);
  const monthExpenses = accountStats.reduce((s, a) => s + a.expenses, 0);

  /** Conta padrão da importação/cadastro rápido (§48). */
  const [contaPadrao, setContaPadrao] = useState(() => loadProfile().defaultAccountId ?? '');

  const definirComoPadrao = (accountId: string) => {
    saveProfile({ ...loadProfile(), defaultAccountId: accountId });
    setContaPadrao(accountId);
  };

  /** Cadastro rápido: cor e ícone ficam no modal de edição. */
  const handleCreate = () => {
    const next: Record<string, string> = {};
    if (!form.name.trim()) next.name = 'Informe o nome da conta.';
    if (!form.institution.trim()) next.institution = 'Informe a instituição.';
    const balance = Number(form.balance.replace(',', '.'));
    if (form.balance.trim() && !Number.isFinite(balance)) next.balance = 'Valor inválido.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    addAccount({
      name: form.name.trim(),
      institution: form.institution.trim(),
      type: form.type,
      balance: Number.isFinite(balance) ? balance : 0,
      color: '#6366f1',
      icon: 'wallet',
      currency: 'BRL',
    });
    setForm((prev) => ({ ...prev, name: '', institution: '', balance: '' }));
    setErrors({});
  };

  return (
    <OperationalPageLayout
      title="Contas"
      description={`${accounts.length} contas • saldo total ${formatCurrency(totalBalance)}`}
      aside={
        <QuickEntryPanel
          title="Nova Conta"
          onSubmit={handleCreate}
          submitLabel="Criar conta"
          footer={
            <p className="text-xs text-gray-400 dark:text-gray-500">
              Cor e ícone podem ser ajustados depois em <strong>Editar</strong>.
            </p>
          }
        >
          <Field label="Nome" error={errors.name}>
            <Input
              value={form.name}
              onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
              placeholder="Ex: Conta Corrente"
              invalid={!!errors.name}
            />
          </Field>
          <Field label="Instituição" error={errors.institution}>
            <Input
              value={form.institution}
              onChange={(e) => setForm((prev) => ({ ...prev, institution: e.target.value }))}
              placeholder="Ex: Nubank"
              invalid={!!errors.institution}
            />
          </Field>
          <Field label="Tipo">
            <Select
              value={form.type}
              onChange={(e) => setForm((prev) => ({ ...prev, type: e.target.value as Account['type'] }))}
            >
              <option value="checking">Corrente</option>
              <option value="savings">Poupança</option>
              <option value="digital">Carteira digital</option>
              <option value="cash">Dinheiro</option>
              <option value="investment">Investimento</option>
            </Select>
          </Field>
          <Field label="Saldo inicial (R$)" error={errors.balance}>
            <Input
              type="number"
              step="0.01"
              value={form.balance}
              onChange={(e) => setForm((prev) => ({ ...prev, balance: e.target.value }))}
              placeholder="0,00"
              invalid={!!errors.balance}
            />
          </Field>
        </QuickEntryPanel>
      }
    >
      <DataListPanel
        metrics={
          <PageMetrics
            items={[
              { label: 'Saldo total', value: formatCurrency(totalBalance), tone: 'brand' },
              { label: 'Receitas do mês', value: formatCurrency(monthIncome), tone: 'positive' },
              { label: 'Despesas do mês', value: formatCurrency(monthExpenses), tone: 'negative' },
              { label: 'Contas', value: String(accounts.length) },
            ]}
          />
        }
      >
        {accounts.length === 0 ? (
          <EmptyState
            icon="landmark"
            title="Nenhuma conta cadastrada"
            description="Use o formulário ao lado para criar a primeira conta."
          />
        ) : (
          <div className="space-y-3">
            {accountStats.map(account => (
              <div
                key={account.id}
                className="flex items-center justify-between gap-3 p-3 rounded-xl bg-gray-50 dark:bg-gray-700/50"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-10 h-10 rounded-inner flex items-center justify-center flex-shrink-0"
                    style={{ backgroundColor: `${account.color}20`, color: account.color }}
                  >
                    <Icon name={resolveIcon(account.icon)} size={18} />
                  </div>
                  <div className="min-w-0">
                    <p className="font-medium text-gray-900 dark:text-white truncate">{account.name}</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                      {account.institution} • {ACCOUNT_TYPE_LABEL[account.type]}
                      {account.balanceSource === 'institution' && (
                        <> • <span title="O saldo desta conta vem do banco (Open Finance)">saldo do banco</span></>
                      )}
                      {/*
                        Diagnóstico de divergência (§51): o backend confere a cada sincronização
                        o saldo do banco com o que o app reconstrói. Aqui só se mostra o
                        resultado — inclusive "não conferido", que não é o mesmo que "confere".
                      */}
                      {(() => {
                        const divergencia = divergenceInfo(account);
                        if (!divergencia) return null;
                        return (
                          <>
                            {' '}• <span className={divergencia.className} title={divergencia.title}>{divergencia.text}</span>
                          </>
                        );
                      })()}
                      {contaPadrao === account.id && <> • <span className="text-amber-600 dark:text-amber-400">padrão</span></>}
                    </p>
                  </div>
                </div>

                <div className="text-right flex-shrink-0">
                  <p className="font-semibold text-gray-900 dark:text-white whitespace-nowrap">
                    {formatCurrency(account.balance)}
                  </p>
                  <p className="text-xs whitespace-nowrap">
                    <span className="text-green-600 dark:text-green-400">+{formatCurrency(account.income)}</span>
                    <span className="text-gray-400"> · </span>
                    <span className="text-red-500">-{formatCurrency(account.expenses)}</span>
                  </p>
                </div>

                <div className="flex items-center gap-1 ml-2 flex-shrink-0">
                  <button
                    onClick={() => definirComoPadrao(account.id)}
                    title={contaPadrao === account.id ? 'Esta é a conta padrão' : 'Definir como conta padrão'}
                    aria-label="Definir como conta padrão"
                    className={`p-1.5 rounded-lg transition-colors ${
                      contaPadrao === account.id
                        ? 'text-amber-500'
                        : 'text-gray-400 hover:text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-900/20'
                    }`}
                  >
                    <Icon name={contaPadrao === account.id ? 'badgeCheck' : 'check'} size={16} />
                  </button>
                  <button
                    onClick={() => { setEditing(account); setModalOpen(true); }}
                    title="Editar"
                    aria-label="Editar conta"
                    className="p-1.5 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 rounded-lg text-gray-400 hover:text-indigo-600 transition-colors"
                  >
                    <Icon name="edit" size={16} />
                  </button>
                  <button
                    onClick={() => setToDelete(account)}
                    title="Excluir"
                    aria-label="Excluir conta"
                    className="p-1.5 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg text-gray-400 hover:text-red-600 transition-colors"
                  >
                    <Icon name="trash" size={16} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </DataListPanel>

      <AccountFormModal isOpen={modalOpen} onClose={() => setModalOpen(false)} editing={editing} />

      <ConfirmDialog
        isOpen={!!toDelete}
        title="Excluir conta"
        message={toDelete ? `Excluir a conta "${toDelete.name}"? Esta ação não pode ser desfeita.` : ''}
        confirmLabel="Excluir"
        onConfirm={() => { if (toDelete) deleteAccount(toDelete.id); }}
        onClose={() => setToDelete(null)}
      />
    </OperationalPageLayout>
  );
};

// Budget Page
export const BudgetPage: React.FC = () => {
  const { budgets, categories, transactions, addBudget, formatCurrency, deleteBudget } = useApp();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Budget | null>(null);
  const [toDelete, setToDelete] = useState<Budget | null>(null);
  const [form, setForm] = useState({ categoryId: '', amount: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});

  const budgetStatus = useMemo(() => {
    const currentMonth = getCurrentMonth();
    return budgets.map(budget => {
      const cat = categories.find(c => c.id === budget.categoryId);
      const spent = transactions
        .filter(t => t.type === 'expense' && t.categoryId === budget.categoryId && t.date.startsWith(currentMonth) && t.status === 'paid')
        .reduce((s, t) => s + t.amount, 0);
      const percentage = (spent / budget.amount) * 100;
      return { ...budget, category: cat, spent, percentage };
    });
  }, [budgets, categories, transactions]);

  const totalBudget = budgets.reduce((s, b) => s + b.amount, 0);
  const totalSpent = budgetStatus.reduce((s, b) => s + b.spent, 0);

  const expenseCategories = categories.filter((c) => c.type === 'expense' || c.type === 'both');
  const availableCategories = expenseCategories.filter(
    (c) => !budgets.some((b) => b.categoryId === c.id),
  );

  /** Cadastro rápido do orçamento do mês. */
  const handleCreate = () => {
    const next: Record<string, string> = {};
    if (!form.categoryId) next.categoryId = 'Selecione a categoria.';
    const amount = Number(form.amount.replace(',', '.'));
    if (!amount || amount <= 0) next.amount = 'Informe um valor maior que zero.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    addBudget({ categoryId: form.categoryId, amount, period: 'monthly' });
    setForm({ categoryId: '', amount: '' });
    setErrors({});
  };

  return (
    <OperationalPageLayout
      title="Orçamento Mensal"
      description={formatMonthLabel(getCurrentMonth())}
      aside={
        <QuickEntryPanel
          title="Novo Orçamento"
          onSubmit={handleCreate}
          submitLabel="Definir orçamento"
          footer={
            <p className="text-xs text-gray-400 dark:text-gray-500">
              Cada categoria recebe um limite mensal. O consumo é calculado pelos lançamentos pagos.
            </p>
          }
        >
          <Field label="Categoria" error={errors.categoryId}>
            <Select
              value={form.categoryId}
              onChange={(e) => setForm((prev) => ({ ...prev, categoryId: e.target.value }))}
              invalid={!!errors.categoryId}
            >
              <option value="">Selecione...</option>
              {availableCategories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </Select>
          </Field>
          <Field label="Limite mensal (R$)" error={errors.amount}>
            <Input
              type="number"
              step="0.01"
              min="0"
              value={form.amount}
              onChange={(e) => setForm((prev) => ({ ...prev, amount: e.target.value }))}
              placeholder="0,00"
              invalid={!!errors.amount}
            />
          </Field>
        </QuickEntryPanel>
      }
    >
      <DataListPanel
        metrics={
          <PageMetrics
            items={[
              { label: 'Orçado total', value: formatCurrency(totalBudget), tone: 'brand' },
              { label: 'Gasto', value: formatCurrency(totalSpent), tone: 'negative' },
              {
                label: 'Disponível',
                value: formatCurrency(totalBudget - totalSpent),
                tone: totalBudget - totalSpent >= 0 ? 'positive' : 'negative',
              },
            ]}
          />
        }
      >
      {/* Budget Items */}
      <div className="space-y-3">
        {budgetStatus.length === 0 ? (
          <EmptyState
            icon="list"
            title="Nenhum orçamento definido"
            description="Defina limites mensais por categoria usando o formulário ao lado."
          />
        ) : budgetStatus.map(item => {
          const statusColor = item.percentage > 90 ? 'red' : item.percentage > 70 ? 'yellow' : 'green';
          const statusText = item.percentage > 90 ? 'Crítico' : item.percentage > 70 ? 'Atenção' : 'Normal';
          return (
            <Card key={item.id} className="p-5">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl flex items-center justify-center text-lg" style={{ backgroundColor: (item.category?.color || '#3b82f6') + '20' }}>
                    {<Icon name={resolveIcon(item.category?.icon || 'folder')} size={18} />}
                  </div>
                  <div>
                    <p className="font-medium text-gray-900 dark:text-white">{item.category?.name}</p>
                    <p className="text-xs text-gray-500">{formatCurrency(item.spent)} de {formatCurrency(item.amount)}</p>
                  </div>
                </div>
                <div className="text-right">
                  <p className={`text-lg font-bold ${
                    statusColor === 'red' ? 'text-red-500' : statusColor === 'yellow' ? 'text-yellow-500' : 'text-green-500'
                  }`}>{item.percentage.toFixed(0)}%</p>
                  <p className={`text-xs font-medium ${
                    statusColor === 'red' ? 'text-red-400' : statusColor === 'yellow' ? 'text-yellow-500' : 'text-green-500'
                  }`}>{statusText}</p>
                </div>
              </div>
              <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-3">
                <div
                  className={`h-3 rounded-full transition-all duration-500 ${
                    statusColor === 'red' ? 'bg-red-500' : statusColor === 'yellow' ? 'bg-yellow-500' : 'bg-green-500'
                  }`}
                  style={{ width: `${Math.min(item.percentage, 100)}%` }}
                />
              </div>
              <div className="flex justify-between mt-2 text-xs text-gray-500">
                <span>Restante: {formatCurrency(Math.max(item.amount - item.spent, 0))}</span>
                <span>{item.percentage > 100 ? `Excedido em ${formatCurrency(item.spent - item.amount)}` : 'Dentro do limite'}</span>
              </div>
              <div className="flex justify-end gap-1 mt-3 pt-3 border-t border-gray-100 dark:border-gray-700">
                <button onClick={() => { setEditing(item); setModalOpen(true); }} title="Editar" aria-label="Editar" className="p-1.5 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 rounded-lg text-gray-400 hover:text-indigo-600 transition-colors">
                  <Icon name="edit" size={16} />
                </button>
                <button onClick={() => setToDelete(item)} title="Excluir" aria-label="Excluir" className="p-1.5 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg text-gray-400 hover:text-red-600 transition-colors">
                  <Icon name="trash" size={16} />
                </button>
              </div>
            </Card>
          );
        })}
      </div>
      </DataListPanel>

      <BudgetFormModal isOpen={modalOpen} onClose={() => setModalOpen(false)} editing={editing} />

      <ConfirmDialog
        isOpen={!!toDelete}
        title="Excluir orçamento"
        message={toDelete ? `Excluir o orçamento de "${categories.find(c => c.id === toDelete.categoryId)?.name ?? 'categoria'}"?` : ''}
        confirmLabel="Excluir"
        onConfirm={() => { if (toDelete) deleteBudget(toDelete.id); }}
        onClose={() => setToDelete(null)}
      />
    </OperationalPageLayout>
  );
};

// Investments Page
export const InvestmentsPage: React.FC = () => {
  const { investments, formatCurrency, deleteInvestment } = useApp();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Investment | null>(null);
  const [toDelete, setToDelete] = useState<Investment | null>(null);

  const totalInvested = investments.reduce((s, i) => s + i.amount, 0);
  const totalCurrent = investments.reduce((s, i) => s + i.currentValue, 0);
  const totalReturn = totalCurrent - totalInvested;
  const totalReturnPercent = (totalReturn / totalInvested) * 100;

  const allocationData = investments.map(i => ({
    name: i.type,
    value: i.currentValue,
  }));


  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Investimentos</h1>
          <p className="text-gray-500 dark:text-gray-400">Patrimônio investido</p>
        </div>
        <Button onClick={() => { setEditing(null); setModalOpen(true); }}>
          <Icon name="add" size={16} /> Novo Investimento
        </Button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard title="Total Investido" value={formatCurrency(totalInvested)} icon="wallet" color="#3b82f6" />
        <MetricCard title="Valor Atual" value={formatCurrency(totalCurrent)} icon="chartColumn" color="#22c55e" />
        <MetricCard title="Rentabilidade" value={formatCurrency(totalReturn)} icon="trendingUp" color="#0ea5e9" trend={{ value: totalReturnPercent, positive: totalReturn > 0 }} />
        <MetricCard title="% Retorno" value={`${totalReturnPercent.toFixed(2)}%`} icon="target" color="#f59e0b" />
      </div>

      {/* Gráfico em largura total: nada ao lado (conceito de amplitude) */}
      <FinancialDonutChart title="Alocação" data={allocationData} height={320} />

      {/* Investments List */}
      <Card className="p-6">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">Meus Investimentos</h3>
          <div className="space-y-3">
            {investments.map(inv => {
              const returnPercent = ((inv.currentValue - inv.amount) / inv.amount) * 100;
              return (
                <div key={inv.id} className="flex items-center justify-between p-3 rounded-xl bg-gray-50 dark:bg-gray-700/50">
                  <div>
                    <p className="font-medium text-gray-900 dark:text-white">{inv.name}</p>
                    <p className="text-xs text-gray-500">{inv.type} • {inv.institution}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold text-gray-900 dark:text-white">{formatCurrency(inv.currentValue)}</p>
                    <p className={`text-xs font-medium ${returnPercent >= 0 ? 'text-green-600' : 'text-red-500'}`}>
                      {returnPercent >= 0 ? '+' : ''}{returnPercent.toFixed(2)}%
                    </p>
                  </div>
                  <div className="flex items-center gap-1 ml-2">
                    <button onClick={() => { setEditing(inv); setModalOpen(true); }} title="Editar" aria-label="Editar" className="p-1.5 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 rounded-lg text-gray-400 hover:text-indigo-600 transition-colors">
                      <Icon name="edit" size={16} />
                    </button>
                    <button onClick={() => setToDelete(inv)} title="Excluir" aria-label="Excluir" className="p-1.5 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg text-gray-400 hover:text-red-600 transition-colors">
                      <Icon name="trash" size={16} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>

      <InvestmentFormModal isOpen={modalOpen} onClose={() => setModalOpen(false)} editing={editing} />

      <ConfirmDialog
        isOpen={!!toDelete}
        title="Excluir investimento"
        message={toDelete ? `Excluir o investimento "${toDelete.name}"? Esta ação não pode ser desfeita.` : ''}
        confirmLabel="Excluir"
        onConfirm={() => { if (toDelete) deleteInvestment(toDelete.id); }}
        onClose={() => setToDelete(null)}
      />
    </div>
  );
};

// Reports Page
export const ReportsPage: React.FC = () => {
  const { transactions, currentWorkspace, formatCurrency } = useApp();

  const monthlyData = useMemo(() => {
    const months = [];
    for (let i = 11; i >= 0; i--) {
      const d = new Date();
      d.setMonth(d.getMonth() - i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' });
      const monthTx = transactions.filter(t => t.date.startsWith(key));
      const inc = monthTx.filter(t => t.type === 'income').reduce((s, t) => s + t.amount, 0);
      const exp = monthTx.filter(t => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
      months.push({ month: label, receitas: inc, despesas: exp });
    }
    return months;
  }, [transactions]);

  const handleExportCsv = () => {
    const rows: (string | number)[][] = [['Data', 'Descrição', 'Tipo', 'Valor']];
    transactions.forEach((t) => rows.push([t.date, t.description, t.type, t.amount]));
    downloadText(`relatorio-transacoes-${todayISO()}.csv`, toCsv(rows), 'text/csv;charset=utf-8');
  };

  const handleExportPdf = () => {
    const rowsHtml = monthlyData
      .map((m) => `<tr><td>${m.month}</td><td class="num">${formatCurrency(m.receitas)}</td><td class="num">${formatCurrency(m.despesas)}</td><td class="num">${formatCurrency(m.receitas - m.despesas)}</td></tr>`)
      .join('');
    openPrintableHtml(
      'Relatório Financeiro',
      `<h1>Relatório Financeiro</h1><p class="sub">Emitido em ${formatDate(todayISO())}</p>
       <table><thead><tr><th>Mês</th><th>Receitas</th><th>${currentWorkspace.type === 'business' ? 'Custos' : 'Despesas'}</th><th>Saldo</th></tr></thead><tbody>${rowsHtml}</tbody></table>`,
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Relatórios</h1>
          <p className="text-gray-500 dark:text-gray-400">Análise financeira detalhada</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={handleExportPdf}><Icon name="file" size={14} /> PDF</Button>
          <Button variant="secondary" size="sm" onClick={handleExportCsv}><Icon name="spreadsheet" size={14} /> CSV</Button>
        </div>
      </div>

      {/* Gráfico universal — mesma fonte das demais telas */}
      <FinancialTimeSeriesChart
        context={currentWorkspace.type}
        months={12}
        title={currentWorkspace.type === 'business' ? 'Visão Anual — Receitas × Custos' : 'Visão Anual — Receitas × Despesas'}
      />

      {/* Report Types */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { title: 'Receitas', icon: 'trendingUp', desc: 'Análise de entradas' },
          { title: currentWorkspace.type === 'business' ? 'Custos' : 'Despesas', icon: 'trendingDown', desc: 'Análise de saídas' },
          { title: 'Categorias', icon: 'chartColumn', desc: 'Distribuição por categoria' },
          { title: 'Fluxo de Caixa', icon: 'chartLine', desc: 'Entradas e saídas' },
          { title: 'Cartões', icon: 'creditCard', desc: 'Gastos por cartão' },
          { title: 'Patrimônio', icon: 'landmark', desc: 'Evolução patrimonial' },
          { title: 'Parcelamentos', icon: 'list', desc: 'Parcelas ativas' },
          { title: 'Personalizado', icon: 'settings', desc: 'Relatório customizado' },
        ].map(report => (
          <Card key={report.title} className="p-5">
            <div className="text-2xl mb-2">{<Icon name={resolveIcon(report.icon)} size={24} />}</div>
            <p className="font-medium text-gray-900 dark:text-white">{report.title}</p>
            <p className="text-sm text-gray-500">{report.desc}</p>
          </Card>
        ))}
      </div>
    </div>
  );
};

// AI Assistant Page
export const AIAssistantPage: React.FC = () => {
  const { transactions, accounts, categories, formatCurrency, goals, investments } = useApp();
  const [messages, setMessages] = useState<{ role: 'user' | 'assistant'; content: string }[]>([
    { role: 'assistant', content: 'Olá! Sou o FIN, seu assistente financeiro. Posso ajudar com análises, resumos e insights sobre suas finanças. O que gostaria de saber?' }
  ]);
  const [input, setInput] = useState('');
  const chatRef = useRef<HTMLDivElement>(null);

  const processQuestion = useCallback((question: string): string => {
    const q = question.toLowerCase();
    const currentMonth = getCurrentMonth();
    const monthTx = transactions.filter(t => t.date.startsWith(currentMonth));

    if (q.includes('gastei') || q.includes('gastos') || q.includes('despesas')) {
      const total = monthTx.filter(t => t.type === 'expense' && t.status === 'paid').reduce((s, t) => s + t.amount, 0);
      return `Este mês você gastou um total de ${formatCurrency(total)} em despesas. Isso representa suas saídas até o momento.`;
    }
    if (q.includes('recebi') || q.includes('receita') || q.includes('renda')) {
      const total = monthTx.filter(t => t.type === 'income' && t.status === 'paid').reduce((s, t) => s + t.amount, 0);
      return `Suas receitas deste mês totalizam ${formatCurrency(total)}.`;
    }
    if (q.includes('saldo') || q.includes('quanto tenho')) {
      const total = accounts.reduce((s, a) => s + a.balance, 0);
      return `Seu saldo total atual é de ${formatCurrency(total)}, distribuído em ${accounts.length} contas.`;
    }
    if (q.includes('cartão') || q.includes('fatura')) {
      const cardSpent = monthTx.filter(t => t.cardId && t.type === 'expense').reduce((s, t) => s + t.amount, 0);
      return `Seus gastos com cartão de crédito este mês totalizam ${formatCurrency(cardSpent)}.`;
    }
    if (q.includes('categoria') || q.includes('mais gastei')) {
      const catMap: Record<string, number> = {};
      monthTx.filter(t => t.type === 'expense' && t.status === 'paid').forEach(t => {
        const cat = categories.find(c => c.id === t.categoryId);
        if (cat) catMap[cat.name] = (catMap[cat.name] || 0) + t.amount;
      });
      const sorted = Object.entries(catMap).sort((a, b) => b[1] - a[1]);
      if (sorted.length > 0) {
        return `Suas maiores categorias de gasto este mês são:\n${sorted.slice(0, 5).map(([name, val], i) => `${i + 1}. ${name}: ${formatCurrency(val)}`).join('\n')}`;
      }
      return 'Não há dados de despesas por categoria neste mês.';
    }
    if (q.includes('meta') || q.includes('objetivo')) {
      return `Você possui ${goals.length} metas ativas. A mais urgente é "${goals[0]?.name}" com ${((goals[0]?.currentAmount || 0) / (goals[0]?.targetAmount || 1) * 100).toFixed(0)}% concluída.`;
    }
    if (q.includes('investimento')) {
      const total = investments.reduce((s, i) => s + i.currentValue, 0);
      const invested = investments.reduce((s, i) => s + i.amount, 0);
      const ret = total - invested;
      return `Seu patrimônio em investimentos é de ${formatCurrency(total)}, com rentabilidade de ${formatCurrency(ret)} (${((ret / invested) * 100).toFixed(2)}%).`;
    }
    if (q.includes('resumo') || q.includes('summary')) {
      const income = monthTx.filter(t => t.type === 'income').reduce((s, t) => s + t.amount, 0);
      const expenses = monthTx.filter(t => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
      const balance = accounts.reduce((s, a) => s + a.balance, 0);
      return `Resumo Financeiro:\n\nSaldo total: ${formatCurrency(balance)}\nReceitas do mês: ${formatCurrency(income)}\nDespesas do mês: ${formatCurrency(expenses)}\nResultado: ${formatCurrency(income - expenses)}\n\n${income > expenses ? 'Você está no positivo! Continue assim.' : 'Atenção: suas despesas estão maiores que suas receitas.'}`;
    }
    if (q.includes('previsão') || q.includes('projetado') || q.includes('futuro')) {
      const balance = accounts.reduce((s, a) => s + a.balance, 0);
      const avgExpenses = monthTx.filter(t => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
      const projected = balance - avgExpenses;
      return `Com base nas suas despesas deste mês (${formatCurrency(avgExpenses)}), seu saldo projetado para o final do mês seria aproximadamente ${formatCurrency(projected)}.`;
    }

    return 'Posso ajudar com informações sobre seus gastos, receitas, saldo, investimentos, metas, cartões e muito mais. Tente perguntar algo como "Quanto gastei este mês?" ou "Faça um resumo financeiro."';
  }, [transactions, accounts, categories, goals, investments]);

  const handleSend = () => {
    if (!input.trim()) return;
    const userMessage = input.trim();
    setMessages(prev => [...prev, { role: 'user', content: userMessage }]);
    setInput('');

    setTimeout(() => {
      const response = processQuestion(userMessage);
      setMessages(prev => [...prev, { role: 'assistant', content: response }]);
    }, 500);
  };

  useEffect(() => {
    if (chatRef.current) {
      chatRef.current.scrollTop = chatRef.current.scrollHeight;
    }
  }, [messages]);

  return (
    <div className="flex flex-col h-[calc(100vh-8rem)]">
      <div className="mb-4">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Assistente Financeiro (FIN)</h1>
        <p className="text-gray-500 dark:text-gray-400">Pergunte sobre suas finanças em linguagem natural</p>
      </div>

      <Card className="flex-1 flex flex-col overflow-hidden">
        {/* Chat Messages */}
        <div ref={chatRef} className="flex-1 overflow-y-auto p-6 space-y-4">
          {messages.map((msg, i) => (
            <div key={i} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[80%] px-4 py-3 rounded-2xl ${
                msg.role === 'user'
                  ? 'bg-indigo-600 text-white rounded-br-md'
                  : 'bg-gray-100 dark:bg-gray-700 text-gray-900 dark:text-white rounded-bl-md'
              }`}>
                <p className="text-sm whitespace-pre-line">{msg.content}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Quick Actions */}
        <div className="px-6 py-2 border-t border-gray-100 dark:border-gray-700">
          <div className="flex flex-wrap gap-2">
            {['Resumo financeiro', 'Quanto gastei?', 'Meu saldo', 'Investimentos'].map(q => (
              <button
                key={q}
                onClick={() => { setInput(q); }}
                className="px-3 py-1.5 text-xs bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 rounded-full hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors"
              >
                {q}
              </button>
            ))}
          </div>
        </div>

        {/* Input */}
        <div className="p-4 border-t border-gray-200 dark:border-gray-700">
          <div className="flex gap-3">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSend()}
              placeholder="Pergunte algo sobre suas finanças..."
              className="flex-1 px-4 py-3 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
            />
            <Button onClick={handleSend}>Enviar</Button>
          </div>
        </div>
      </Card>
    </div>
  );
};

// Notifications Page
export const NotificationsPage: React.FC = () => {
  const { notifications, markNotificationRead, markAllNotificationsRead } = useApp();

  const markAllRead = () => markAllNotificationsRead();

  const markRead = (id: string) => markNotificationRead(id);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Notificações</h1>
          <p className="text-gray-500 dark:text-gray-400">{notifications.filter(n => !n.read).length} não lidas</p>
        </div>
        <Button variant="secondary" onClick={markAllRead}>Marcar todas como lidas</Button>
      </div>

      <div className="space-y-3">
        {notifications.map(n => (
          <Card
            key={n.id}
            className={`p-4 cursor-pointer transition-all ${!n.read ? 'border-l-4 border-l-indigo-500' : 'opacity-70'}`}
            onClick={() => markRead(n.id)}
          >
            <div className="flex items-start gap-3">
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center text-lg ${
                n.type === 'warning' ? 'bg-yellow-100 dark:bg-yellow-900/30' :
                n.type === 'alert' ? 'bg-red-100 dark:bg-red-900/30' :
                n.type === 'success' ? 'bg-green-100 dark:bg-green-900/30' :
                'bg-blue-100 dark:bg-blue-900/30'
              }`}>
                <Icon name={n.type === 'warning' ? 'alert' : n.type === 'alert' ? 'bell' : n.type === 'success' ? 'check' : 'info'} size={18} />
              </div>
              <div className="flex-1">
                <div className="flex items-center justify-between">
                  <p className="font-medium text-gray-900 dark:text-white">{n.title}</p>
                  <span className="text-xs text-gray-400">{formatDate(n.date)}</span>
                </div>
                <p className="text-sm text-gray-600 dark:text-gray-300 mt-0.5">{n.message}</p>
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
};

// Settings Page
export const SettingsPage: React.FC = () => {
  const { theme, setTheme, categories, deleteCategory, pushToast, reprocessarLancamentos } = useApp();
  const { user } = useAuth();
  const [profile, setProfile] = useState<UserProfile>(() => loadProfile(user));
  const [pwdOpen, setPwdOpen] = useState(false);
  const [pwd, setPwd] = useState({ current: '', next: '' });
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  // Reprocessamento (§R5): mostra a prévia antes de confirmar.
  const [reprocessOpen, setReprocessOpen] = useState(false);
  const [reprocessPreview, setReprocessPreview] = useState<ReprocessarResult | null>(null);
  const [reprocessing, setReprocessing] = useState(false);
  const importInputRef = useRef<HTMLInputElement>(null);

  /** Calcula a prévia no servidor (savepoint: nada é gravado) e abre o diálogo. */
  const abrirReprocessamento = async (): Promise<void> => {
    try {
      const previa = await reprocessarLancamentos({ preview: true });
      setReprocessPreview(previa);
      setReprocessOpen(true);
    } catch (error) {
      console.error('[FinControl] falha ao pré-visualizar o reprocessamento:', error);
      pushToast('Não foi possível calcular a prévia. Nada foi alterado.', 'error');
    }
  };

  const confirmarReprocessamento = async (): Promise<void> => {
    setReprocessing(true);
    try {
      const resultado = await reprocessarLancamentos({ preview: false });
      const mudancas = resultado.pareados + resultado.recategorizados;
      pushToast(
        mudancas > 0
          ? `Reprocessado: ${resultado.pareados} par(es) de transferência e ${resultado.recategorizados} categoria(s).`
          : 'Nada a reprocessar — os lançamentos já estão atualizados.',
        mudancas > 0 ? 'success' : 'info',
      );
      setReprocessOpen(false);
    } catch (error) {
      console.error('[FinControl] falha ao reprocessar:', error);
      pushToast('Não foi possível reprocessar. Nada foi alterado.', 'error');
    } finally {
      setReprocessing(false);
    }
  };

  useEffect(() => {
    // Sem perfil salvo, o formulário acompanha a sessão (nome/e-mail do Google) assim que ela
    // chega. Com perfil salvo nada é sobrescrito: a escolha da pessoa manda.
    if (temPerfilSalvo()) return;
    setProfile(loadProfile(user));
  }, [user]);

  const handleSaveProfile = () => {
    saveProfile(profile);
    pushToast('Perfil atualizado!', 'success');
  };

  /**
   * Recria as configuracoes PADRAO do sistema que estiverem faltando: workspace, conjunto
   * padrao de categorias, contas e metas iniciais (saldo/progresso zerados) e dados de
   * referencia (instituicoes).
   *
   * Apagar tudo e um direito do usuario — esta e a VOLTA, sob demanda. O backend compara por
   * nome/id, entao nao duplica nem desfaz o que a pessoa personalizou.
   */
  const restaurarPadroesDoSistema = async (): Promise<void> => {
    try {
      const criados = await restaurarPadroes();
      avisarMudancaLocal(['categories', 'workspaces', 'accounts', 'goals', 'institutions']);

      const total = Object.values(criados).reduce((soma, valor) => soma + valor, 0);
      const partes = [
        criados.categories ? `${criados.categories} categoria(s)` : '',
        criados.accounts ? `${criados.accounts} conta(s)` : '',
        criados.goals ? `${criados.goals} meta(s)` : '',
        criados.institutions ? `${criados.institutions} instituição(ões)` : '',
        criados.workspaces ? '1 workspace' : '',
      ].filter(Boolean);

      pushToast(
        total > 0
          ? `Padrões restaurados: ${partes.join(', ')}.`
          : 'Nada estava faltando — o sistema já está completo.',
        total > 0 ? 'success' : 'info',
      );
    } catch (erro) {
      console.error('[FinControl] falha ao restaurar os padrões do sistema:', erro);
      pushToast('Não foi possível restaurar os padrões do sistema.', 'error');
    }
  };

  const toggleTwoFactor = () => {
    const next = { ...profile, twoFactor: !profile.twoFactor };
    setProfile(next);
    saveProfile(next);
    pushToast(next.twoFactor ? 'Autenticação em dois fatores ativada.' : 'Autenticação em dois fatores desativada.', 'info');
  };

  const handleChangePassword = () => {
    if (!pwd.current || !pwd.next) {
      pushToast('Preencha as senhas.', 'warning');
      return;
    }
    setPwdOpen(false);
    setPwd({ current: '', next: '' });
    pushToast('Senha alterada com sucesso!', 'success');
  };

  const handleExportData = () => downloadJson(`fincontrol-backup-${todayISO()}.json`, exportAllData());

  const handleImportData = async (file: File) => {
    try {
      const data = JSON.parse(await file.text()) as Record<string, unknown>;
      await importAllData(data);
      pushToast('Dados restaurados. Recarregando...', 'success');
      setTimeout(() => window.location.reload(), 800);
    } catch (error) {
      console.error('[FinControl] falha ao restaurar backup:', error);
      pushToast('Não foi possível restaurar o backup.', 'error');
    }
  };

  const handleReset = async () => {
    try {
      await resetAllData();
      pushToast('Todos os dados foram removidos. Recarregando...', 'info');
      setTimeout(() => window.location.reload(), 800);
    } catch (error) {
      console.error('[FinControl] falha ao apagar os dados:', error);
      pushToast('Não foi possível apagar os dados.', 'error');
    }
  };

  const [catModal, setCatModal] = useState(false);
  const [editingCat, setEditingCat] = useState<Category | null>(null);
  const [catToDelete, setCatToDelete] = useState<Category | null>(null);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Configurações</h1>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Profile */}
        <Card className="p-6">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">Perfil</h3>
          <div className="space-y-4">
            <div className="flex items-center gap-4">
              <Avatar
                src={user?.avatarUrl}
                name={user?.name}
                fallback={<Icon name="user" size={26} />}
                className="w-16 h-16 rounded-full bg-indigo-100 dark:bg-indigo-900/30 flex items-center justify-center text-2xl"
              />
              <div>
                <p className="font-medium text-gray-900 dark:text-white">
                  {`${profile.name} ${profile.surname}`.trim() || user?.name || 'Sem nome'}
                </p>
                <p className="text-sm text-gray-500">{profile.email || user?.email || ''}</p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Nome</label>
                <input type="text" value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Sobrenome</label>
                <input type="text" value={profile.surname} onChange={(e) => setProfile({ ...profile, surname: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm" />
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">E-mail</label>
              <input type="email" value={profile.email} onChange={(e) => setProfile({ ...profile, email: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm" />
            </div>
            <div className="flex justify-end">
              <Button size="sm" onClick={handleSaveProfile}>
                <Icon name="check" size={14} /> Salvar perfil
              </Button>
            </div>
          </div>
        </Card>

        {/* Appearance */}
        <Card className="p-6">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">Aparência</h3>
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Tema</label>
              <div className="flex gap-3">
                {THEME_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    onClick={() => setTheme(opt.value)}
                    className={`px-4 py-2 rounded-xl text-sm font-medium transition-all active:scale-[.98] inline-flex items-center gap-1.5 ${
                      theme === opt.value
                        ? 'bg-gradient-to-br from-indigo-500 to-indigo-700 text-white glow-brand'
                        : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600'
                    }`}
                  >
                    <Icon name={opt.icon} size={14} /> {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Moeda padrão</label>
              <select className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm">
                <option>BRL - Real Brasileiro</option>
                <option>USD - Dólar Americano</option>
                <option>EUR - Euro</option>
              </select>
            </div>
            {/*
              Seletor de idioma removido: era um <select> inerte (não havia onChange nem
              i18n implementada). Internacionalização está no roadmap, não na UI.
            */}
          </div>
        </Card>

        {/*
          Segurança — oculta enquanto não houver login (ver ACCOUNT_SECURITY_ENABLED).
          Os textos NÃO afirmam nada que não exista: se a flag for ligada antes do Auth,
          a UI diz que depende da integração em vez de inventar dados.
        */}
        {ACCOUNT_SECURITY_ENABLED && (
          <Card className="p-6">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">Segurança</h3>
            <div className="space-y-3">
              <div className="flex items-center justify-between p-3 rounded-xl bg-gray-50 dark:bg-gray-700/50">
                <div>
                  <p className="text-sm font-medium text-gray-900 dark:text-white">Autenticação em dois fatores</p>
                  <p className="text-xs text-gray-500">Requer o login integrado (Fase F)</p>
                </div>
                <Button size="sm" variant="secondary" onClick={toggleTwoFactor}>{profile.twoFactor ? 'Desativar' : 'Ativar'}</Button>
              </div>
              <div className="flex items-center justify-between p-3 rounded-xl bg-gray-50 dark:bg-gray-700/50">
                <div>
                  <p className="text-sm font-medium text-gray-900 dark:text-white">Alterar senha</p>
                  <p className="text-xs text-gray-500">Requer o login integrado (Fase F)</p>
                </div>
                <Button size="sm" variant="secondary" onClick={() => setPwdOpen(true)}>Alterar</Button>
              </div>
              <div className="flex items-center justify-between p-3 rounded-xl bg-gray-50 dark:bg-gray-700/50">
                <div>
                  <p className="text-sm font-medium text-gray-900 dark:text-white">Sessões ativas</p>
                  <p className="text-xs text-gray-500">Requer o login integrado (Fase F)</p>
                </div>
                <Button size="sm" variant="secondary" onClick={() => setSessionsOpen(true)}>Gerenciar</Button>
              </div>
            </div>
          </Card>
        )}

        {/* Data */}
        <Card className="p-6">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">Dados</h3>
          <div className="space-y-3">
            <div className="flex items-center justify-between p-3 rounded-xl bg-gray-50 dark:bg-gray-700/50">
              <div>
                <p className="text-sm font-medium text-gray-900 dark:text-white">Exportar dados</p>
                <p className="text-xs text-gray-500">Baixe todos os seus dados</p>
              </div>
              <Button size="sm" variant="secondary" onClick={handleExportData}>Exportar</Button>
            </div>
            <div className="flex items-center justify-between p-3 rounded-xl bg-gray-50 dark:bg-gray-700/50">
              <div>
                <p className="text-sm font-medium text-gray-900 dark:text-white">Importar dados</p>
                <p className="text-xs text-gray-500">Backup JSON exportado pelo FINCONTROL</p>
              </div>
              <Button size="sm" variant="secondary" onClick={() => importInputRef.current?.click()}>Importar</Button>
              <input
                ref={importInputRef}
                type="file"
                accept=".json"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleImportData(f);
                  e.target.value = '';
                }}
              />
            </div>
            <div className="flex items-center justify-between p-3 rounded-xl bg-red-50 dark:bg-red-900/20">
              <div>
                <p className="text-sm font-medium text-red-700 dark:text-red-400">Excluir conta</p>
                <p className="text-xs text-red-500">Ação irreversível</p>
              </div>
              <Button size="sm" variant="danger" onClick={() => setResetOpen(true)}>Excluir</Button>
            </div>
          </div>
        </Card>

        {/* Manutenção (§R5): reprocessar o histórico com prévia */}
        <Card className="p-6">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">Manutenção</h3>
          <div className="space-y-4">
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Reprocesse os lançamentos antigos: junta as duas pontas das transferências e reaplica
              as regras de categoria ao histórico — <strong>sem</strong> tocar no que você editou ou
              categorizou à mão.
            </p>
            <div className="flex justify-end">
              <Button size="sm" variant="secondary" onClick={() => { void abrirReprocessamento(); }}>
                <Icon name="refresh" size={14} /> Reprocessar lançamentos
              </Button>
            </div>
          </div>
        </Card>
      </div>

      <Modal isOpen={pwdOpen} onClose={() => setPwdOpen(false)} title="Alterar senha" size="sm">
        <div className="space-y-4">
          <Field label="Senha atual">
            <Input type="password" value={pwd.current} onChange={(e) => setPwd({ ...pwd, current: e.target.value })} placeholder="••••••••" />
          </Field>
          <Field label="Nova senha">
            <Input type="password" value={pwd.next} onChange={(e) => setPwd({ ...pwd, next: e.target.value })} placeholder="••••••••" />
          </Field>
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => setPwdOpen(false)}>Cancelar</Button>
            <Button onClick={handleChangePassword}>Alterar senha</Button>
          </div>
        </div>
      </Modal>

      <Modal isOpen={sessionsOpen} onClose={() => setSessionsOpen(false)} title="Sessões ativas" size="md">
        <div className="space-y-2">
          {[
            { device: 'Este dispositivo', info: 'Windows • Chrome', current: true },
            { device: 'iPhone 15', info: 'iOS • App', current: false },
          ].map((session) => (
            <div key={session.device} className="flex items-center justify-between p-3 rounded-xl bg-gray-50 dark:bg-gray-700/50">
              <div>
                <p className="text-sm font-medium text-gray-900 dark:text-white">{session.device}</p>
                <p className="text-xs text-gray-500">{session.info}</p>
              </div>
              {session.current ? (
                <span className="text-xs font-medium text-green-600 dark:text-green-400">Sessão atual</span>
              ) : (
                <Button size="sm" variant="danger" onClick={() => pushToast('Sessão encerrada.', 'info')}>Encerrar</Button>
              )}
            </div>
          ))}
        </div>
      </Modal>

      <Modal
        isOpen={reprocessOpen}
        onClose={() => setReprocessOpen(false)}
        title="Reprocessar lançamentos"
        size="sm"
      >
        <div className="space-y-4">
          {reprocessPreview && (
            <>
              <p className="text-sm text-gray-600 dark:text-gray-300">
                <strong>{reprocessPreview.pareados}</strong> par(es) de transferência para juntar e{' '}
                <strong>{reprocessPreview.recategorizados}</strong> lançamento(s) para reclassificar
                pelas regras.
              </p>
              <p className="text-xs text-gray-400 dark:text-gray-500">
                Nada foi alterado ainda. O que você editou ou categorizou à mão fica como está.
              </p>
            </>
          )}
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => setReprocessOpen(false)}>Cancelar</Button>
            <Button
              onClick={() => { void confirmarReprocessamento(); }}
              disabled={
                reprocessing ||
                !reprocessPreview ||
                reprocessPreview.pareados + reprocessPreview.recategorizados === 0
              }
            >
              <Icon name="check" size={14} />
              {reprocessing ? 'Reprocessando…' : 'Confirmar'}
            </Button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        isOpen={resetOpen}
        title="Excluir todos os dados"
        message="Isso removerá DEFINITIVAMENTE todos os seus dados no servidor: contas, transações, cartões, metas, patrimônio — e também as CATEGORIAS, que são suas. Nada volta sozinho: para recriar o conjunto inicial (categorias, contas e metas, com saldo/progresso zerados), use 'Restaurar padrões' depois. Esta ação é irreversível."
        confirmLabel="Excluir tudo"
        onConfirm={handleReset}
        onClose={() => setResetOpen(false)}
      />

      {/* Categories */}
      <Card className="p-6">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white">Categorias</h3>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="secondary" onClick={() => { void restaurarPadroesDoSistema(); }}>
              <Icon name="refresh" size={14} /> Restaurar padrões
            </Button>
            <Button size="sm" onClick={() => { setEditingCat(null); setCatModal(true); }}>
              <Icon name="add" size={14} /> Nova Categoria
            </Button>
          </div>
        </div>
        <p className="text-xs text-gray-500 dark:text-gray-400 mb-4">
          Você tem a liberdade de apagar tudo, inclusive as categorias. Se quiser o conjunto
          inicial de volta, use <strong>Restaurar padrões</strong>: ele recria o que faltar entre
          categorias, <strong>contas</strong> e <strong>metas</strong> (sem duplicar nem desfazer
          as suas personalizações — contas e metas voltam com saldo e progresso zerados),
          garantindo também um workspace e os dados de referência do sistema.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {categories.map(cat => (
            <div key={cat.id} className="flex items-center justify-between gap-2 p-3 rounded-xl bg-gray-50 dark:bg-gray-700/50">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0" style={{ backgroundColor: cat.color + '20', color: cat.color }}>
                  <Icon name={cat.icon} size={18} />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{cat.name}</p>
                  <p className="text-xs text-gray-500">{cat.type === 'expense' ? 'Despesa' : cat.type === 'income' ? 'Receita' : 'Ambos'}</p>
                </div>
              </div>
              <div className="flex items-center gap-1 flex-shrink-0">
                <button onClick={() => { setEditingCat(cat); setCatModal(true); }} title="Editar" aria-label="Editar" className="p-1.5 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 rounded-lg text-gray-400 hover:text-indigo-600 transition-colors">
                  <Icon name="edit" size={16} />
                </button>
                <button onClick={() => setCatToDelete(cat)} title="Excluir" aria-label="Excluir" className="p-1.5 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg text-gray-400 hover:text-red-600 transition-colors">
                  <Icon name="trash" size={16} />
                </button>
              </div>
            </div>
          ))}
        </div>
      </Card>

      <CategoryFormModal isOpen={catModal} onClose={() => setCatModal(false)} editing={editingCat} />

      <ConfirmDialog
        isOpen={!!catToDelete}
        title="Excluir categoria"
        message={catToDelete ? `Excluir a categoria "${catToDelete.name}"? As regras de categorização permanente e os orçamentos dessa categoria serão removidos; os lançamentos continuam, mas ficarão sem categoria.` : ''}
        confirmLabel="Excluir"
        onConfirm={() => { if (catToDelete) deleteCategory(catToDelete.id); }}
        onClose={() => setCatToDelete(null)}
      />
    </div>
  );
};

// Business - Clients Page
export const ClientsPage: React.FC = () => {
  const { clients, receivables, addClient, formatCurrency, deleteClient, updateReceivable, deleteReceivable } = useApp();
  const [clientModal, setClientModal] = useState(false);
  const [editingClient, setEditingClient] = useState<Client | null>(null);
  const [clientToDelete, setClientToDelete] = useState<Client | null>(null);
  const [recModal, setRecModal] = useState(false);
  const [editingRec, setEditingRec] = useState<Receivable | null>(null);
  const [recToDelete, setRecToDelete] = useState<Receivable | null>(null);
  const [form, setForm] = useState({ name: '', type: 'pj' as Client['type'], email: '', phone: '', document: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Indicadores da carteira (derivados, nunca digitados).
  const pendingTotal = receivables.filter((r) => r.status === 'open').reduce((s, r) => s + r.amount, 0);
  const receivedTotal = receivables.filter((r) => r.status === 'received').reduce((s, r) => s + r.amount, 0);

  /** Cadastro rápido do cliente (documento/e-mail são opcionais). */
  const handleCreate = () => {
    const next: Record<string, string> = {};
    if (!form.name.trim()) next.name = 'Informe o nome do cliente.';
    if (form.email.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email.trim())) next.email = 'E-mail inválido.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    addClient({
      name: form.name.trim(),
      type: form.type,
      email: form.email.trim(),
      phone: form.phone.trim(),
      document: form.document.trim() || undefined,
    });
    setForm((prev) => ({ ...prev, name: '', email: '', phone: '', document: '' }));
    setErrors({});
  };

  return (
    <OperationalPageLayout
      title="Clientes"
      description={`${clients.length} clientes cadastrados`}
      aside={
        <QuickEntryPanel title="Novo Cliente" onSubmit={handleCreate} submitLabel="Cadastrar">
          <Field label="Nome" error={errors.name}>
            <Input
              value={form.name}
              onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
              placeholder="Ex: Empresa ABC Ltda"
              invalid={!!errors.name}
            />
          </Field>
          <Field label="Tipo">
            <Select
              value={form.type}
              onChange={(e) => setForm((prev) => ({ ...prev, type: e.target.value as Client['type'] }))}
            >
              <option value="pj">Pessoa jurídica</option>
              <option value="pf">Pessoa física</option>
            </Select>
          </Field>
          <Field label="E-mail" error={errors.email}>
            <Input
              type="email"
              value={form.email}
              onChange={(e) => setForm((prev) => ({ ...prev, email: e.target.value }))}
              placeholder="contato@empresa.com"
              invalid={!!errors.email}
            />
          </Field>
          <Field label="Telefone">
            <Input
              value={form.phone}
              onChange={(e) => setForm((prev) => ({ ...prev, phone: e.target.value }))}
              placeholder="(11) 99999-0000"
            />
          </Field>
          <Field label="Documento" hint="Opcional (CNPJ/CPF)">
            <Input
              value={form.document}
              onChange={(e) => setForm((prev) => ({ ...prev, document: e.target.value }))}
            />
          </Field>
        </QuickEntryPanel>
      }
    >
      <DataListPanel
        metrics={
          <PageMetrics
            items={[
              { label: 'Clientes', value: String(clients.length) },
              { label: 'A receber', value: formatCurrency(pendingTotal), tone: 'brand' },
              { label: 'Recebido', value: formatCurrency(receivedTotal), tone: 'positive' },
              {
                label: 'Carteira',
                value: formatCurrency(pendingTotal + receivedTotal),
              },
            ]}
          />
        }
      >
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {clients.map(client => {
          const clientReceivables = receivables.filter(r => r.clientId === client.id);
          const totalPending = clientReceivables.filter(r => r.status === 'open').reduce((s, r) => s + r.amount, 0);
          return (
            <Card key={client.id} className="p-5">
              <div className="flex items-start justify-between mb-3">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-full bg-indigo-100 dark:bg-indigo-900/30 flex items-center justify-center text-lg font-bold text-indigo-600">
                    {client.name.charAt(0)}
                  </div>
                  <div>
                    <p className="font-semibold text-gray-900 dark:text-white">{client.name}</p>
                    <p className="text-xs text-gray-500">{client.type === 'pj' ? 'Pessoa Jurídica' : 'Pessoa Física'}</p>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <button onClick={() => { setEditingClient(client); setClientModal(true); }} title="Editar" aria-label="Editar" className="p-1.5 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 rounded-lg text-gray-400 hover:text-indigo-600 transition-colors">
                    <Icon name="edit" size={16} />
                  </button>
                  <button onClick={() => setClientToDelete(client)} title="Excluir" aria-label="Excluir" className="p-1.5 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg text-gray-400 hover:text-red-600 transition-colors">
                    <Icon name="trash" size={16} />
                  </button>
                </div>
              </div>
              <div className="space-y-1 text-sm">
                <p className="text-gray-600 dark:text-gray-300"><Icon name="mail" size={14} className="inline -mt-0.5" /> {client.email}</p>
                <p className="text-gray-600 dark:text-gray-300"><Icon name="phone" size={14} className="inline -mt-0.5" /> {client.phone}</p>
                {client.document && <p className="text-gray-600 dark:text-gray-300"><Icon name="list" size={14} className="inline -mt-0.5" /> {client.document}</p>}
              </div>
              {totalPending > 0 && (
                <div className="mt-3 pt-3 border-t border-gray-100 dark:border-gray-700">
                  <p className="text-xs text-gray-500">A receber</p>
                  <p className="text-lg font-bold text-green-600">{formatCurrency(totalPending)}</p>
                </div>
              )}
            </Card>
          );
        })}
      </div>

      {/* Recebíveis do cliente */}
      <div className="mt-6 pt-4 border-t border-gray-200/80 dark:border-gray-700/70">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white">Recebíveis</h3>
          <Button size="sm" onClick={() => { setEditingRec(null); setRecModal(true); }}>
            <Icon name="add" size={14} /> Novo Recebível
          </Button>
        </div>

        {receivables.length === 0 ? (
          <EmptyState icon="dollar" title="Nenhum recebível" description="Cadastre valores a receber dos seus clientes." />
        ) : (
          <div className="space-y-2">
            {receivables.map(r => {
              const client = clients.find(c => c.id === r.clientId);
              return (
                <div key={r.id} className="flex items-center justify-between gap-3 p-3 rounded-xl bg-gray-50 dark:bg-gray-700/50">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{r.description}</p>
                    <p className="text-xs text-gray-500">{client?.name ?? 'Cliente removido'} • vence {formatDate(r.dueDate)}</p>
                  </div>
                  <div className="flex items-center gap-3 flex-shrink-0">
                    <span className={`px-2 py-1 text-xs rounded-full font-medium ${
                      r.status === 'received' ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
                      : r.status === 'overdue' ? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'
                      : r.status === 'cancelled' ? 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300'
                      : 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400'
                    }`}>
                      {r.status === 'received' ? 'Recebido' : r.status === 'overdue' ? 'Atrasado' : r.status === 'cancelled' ? 'Cancelado' : 'Em aberto'}
                    </span>
                    <span className="text-sm font-semibold text-gray-900 dark:text-white">{formatCurrency(r.amount)}</span>
                    <div className="flex items-center gap-1">
                      {r.status !== 'received' && (
                        <button onClick={() => updateReceivable({ ...r, status: 'received' })} title="Marcar como recebido" aria-label="Marcar como recebido" className="p-1.5 hover:bg-green-50 dark:hover:bg-green-900/20 rounded-lg text-gray-400 hover:text-green-600 transition-colors">
                          <Icon name="check" size={16} />
                        </button>
                      )}
                      <button onClick={() => { setEditingRec(r); setRecModal(true); }} title="Editar" aria-label="Editar" className="p-1.5 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 rounded-lg text-gray-400 hover:text-indigo-600 transition-colors">
                        <Icon name="edit" size={16} />
                      </button>
                      <button onClick={() => setRecToDelete(r)} title="Excluir" aria-label="Excluir" className="p-1.5 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg text-gray-400 hover:text-red-600 transition-colors">
                        <Icon name="trash" size={16} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      </DataListPanel>

      <ClientFormModal isOpen={clientModal} onClose={() => setClientModal(false)} editing={editingClient} />
      <ReceivableFormModal isOpen={recModal} onClose={() => setRecModal(false)} editing={editingRec} />

      <ConfirmDialog
        isOpen={!!clientToDelete}
        title="Excluir cliente"
        message={clientToDelete ? `Excluir o cliente "${clientToDelete.name}"? Esta ação não pode ser desfeita.` : ''}
        confirmLabel="Excluir"
        onConfirm={() => { if (clientToDelete) deleteClient(clientToDelete.id); }}
        onClose={() => setClientToDelete(null)}
      />

      <ConfirmDialog
        isOpen={!!recToDelete}
        title="Excluir recebível"
        message={recToDelete ? `Excluir o recebível "${recToDelete.description}"?` : ''}
        confirmLabel="Excluir"
        onConfirm={() => { if (recToDelete) deleteReceivable(recToDelete.id); }}
        onClose={() => setRecToDelete(null)}
      />
    </OperationalPageLayout>
  );
};

// Business - Cash Flow Page
export const CashFlowPage: React.FC = () => {
  const { accounts, currentWorkspace, formatCurrency } = useApp();
  const [days, setDays] = useState(30);

  const currentBalance = accounts.reduce((s, a) => s + a.balance, 0);

  // Mesma fonte do gráfico (financialSeries): nada de recálculo paralelo.
  const projection = useFinancialChartModel(currentWorkspace.type, 'projection', { days });
  const projectedDays = projection.points.filter((p) => p.realizado === null || p.realizado === undefined);
  const plannedIncome = projectedDays.reduce((s, p) => s + Number(p.inflow ?? 0), 0);
  const plannedExpense = projectedDays.reduce((s, p) => s + Number(p.outflow ?? 0), 0);
  const projectedClosing = projectedDays.length > 0 ? Number(projectedDays[projectedDays.length - 1].closing ?? 0) : currentBalance;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Fluxo de Caixa</h1>
          <p className="text-gray-500 dark:text-gray-400">Projeção dos próximos {days} dias</p>
        </div>
        <div className="flex gap-2">
          {[30, 60, 90].map((option) => (
            <Button
              key={option}
              variant={days === option ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setDays(option)}
            >
              {option} dias
            </Button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard title="Saldo Atual" value={formatCurrency(currentBalance)} icon="wallet" color="#3b82f6" />
        <MetricCard title="Entradas Previstas" value={formatCurrency(plannedIncome)} icon="trendingUp" color="#22c55e" />
        <MetricCard title="Saídas Previstas" value={formatCurrency(plannedExpense)} icon="trendingDown" color="#ef4444" />
        <MetricCard title="Caixa Projetado" value={formatCurrency(projectedClosing)} icon="chartLine" color="#8b5cf6" />
      </div>

      <FinancialTimeSeriesChart context={currentWorkspace.type} days={days} initialView="balance" />
    </div>
  );
};

// Business - DRE Page
export const DREPage: React.FC = () => {
  const { transactions, categories, costCenters, formatCurrency } = useApp();
  const latestMonth = useMemo(() => {
    const months = transactions.map((t) => t.date.slice(0, 7)).sort();
    return months[months.length - 1] ?? getCurrentMonth();
  }, [transactions]);
  const [selectedMonth, setSelectedMonth] = useState('');
  const month = selectedMonth || latestMonth;

  // DRE derivada dos lançamentos — nenhum valor fixo (ver src/lib/dre.ts).
  const dre = useMemo(
    () => buildDre(month, transactions, categories, costCenters),
    [month, transactions, categories, costCenters],
  );
  const dreLines = dre.lines;

  const handleExport = () => {
    const rows: (string | number)[][] = [['Linha', 'Valor']];
    dreLines.forEach((line) => rows.push([line.label, line.value]));
    downloadText(`dre-${month}.csv`, toCsv(rows), 'text/csv;charset=utf-8');
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">DRE</h1>
          <p className="text-gray-500 dark:text-gray-400">Demonstração do Resultado do Exercício</p>
        </div>
        <div className="flex gap-2">
          <select value={month} onChange={(e) => setSelectedMonth(e.target.value)} className="px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm">
            {lastMonths(12).reverse().map((m) => <option key={m} value={m}>{formatMonthLabel(m)}</option>)}
          </select>
          <Button variant="secondary" size="sm" onClick={handleExport}><Icon name="file" size={14} /> Exportar</Button>
        </div>
      </div>

      <Card className="p-6">
        {!dre.hasData ? (
          <EmptyState
            icon="file"
            title="Nenhum lançamento neste período."
            description="A DRE é gerada automaticamente a partir dos lançamentos — escolha outro mês ou registre movimentações."
          />
        ) : (
          <div className="space-y-0">
            {dreLines.map((item, i) => (
            <div key={i} className={`flex justify-between py-3 ${item.indent ? 'pl-8' : ''} ${item.highlight ? 'border-t border-gray-200 dark:border-gray-700' : ''} ${item.final ? 'border-t-2 border-gray-300 dark:border-gray-600 pt-4 mt-2' : ''}`}>
              <span className={`text-sm ${item.bold ? 'font-semibold text-gray-900 dark:text-white' : 'text-gray-600 dark:text-gray-300'} ${item.final ? 'text-base' : ''}`}>
                {item.label}
              </span>
              <span className={`text-sm font-mono ${item.bold ? 'font-bold' : 'font-medium'} ${
                item.value >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'
              } ${item.final ? 'text-lg' : ''}`}>
                {formatCurrency(item.value)}
              </span>
            </div>
          ))}
          </div>
        )}
      </Card>

      {/*
        Rateio GERENCIAL por centro de custo (§49): responde "onde o custo foi consumido".
        NÃO altera nenhuma linha do resultado acima — quem não tem centro de custo fica fora.
      */}
      {dre.costCenters.length > 0 && (
        <Card className="p-6">
          <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-3">
            Custos por centro de custo <span className="font-normal text-gray-400">(gerencial — não altera o resultado)</span>
          </h3>
          <div className="space-y-2">
            {dre.costCenters.map((linha) => (
              <div key={linha.costCenterId} className="flex items-center justify-between gap-3 text-sm">
                <span className="text-gray-600 dark:text-gray-300 truncate">{linha.name}</span>
                <span className="font-medium text-gray-900 dark:text-white whitespace-nowrap">
                  {formatCurrency(linha.expenses)}
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
};

// ============ LOGIN ============

/**
 * Marcas dos provedores em SVG inline.
 *
 * O `lucide-react` não traz logotipos de empresas (só ícones genéricos) — e usar um
 * ícone genérico no lugar da marca é o tipo de coisa que o projeto removeu daqui.
 */
const GoogleMark: React.FC = () => (
  <svg width={16} height={16} viewBox="0 0 24 24" aria-hidden="true">
    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18A10.97 10.97 0 0 0 1 12c0 1.78.43 3.45 1.18 4.93l3.66-2.84z" />
    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38z" />
  </svg>
);

const AppleMark: React.FC = () => (
  <svg width={16} height={16} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.53 4.08zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z" />
  </svg>
);

/**
 * Tela de entrada: Google, Apple e e-mail/senha.
 *
 * Os três métodos são independentes de propósito: se o acesso ao Google falhar, a senha
 * continua funcionando (e vice-versa). Não há formulário de cadastro nesta fase — quem
 * cria a conta é o próprio provedor no primeiro login (Google/Apple) ou o painel do
 * Supabase (e-mail/senha). O acervo de recuperação de acesso está na documentação.
 */
export const LoginScreen: React.FC = () => {
  const { configured, signInWithPassword, signInWithProvider, sendPasswordReset } = useAuth();
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<'senha' | 'google' | 'apple' | 'reset' | null>(null);

  const entrar = async (evento: React.FormEvent): Promise<void> => {
    evento.preventDefault();
    setErro(null);
    setAviso(null);
    setOcupado('senha');
    try {
      await signInWithPassword(email, senha);
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : String(falha));
    } finally {
      setOcupado(null);
    }
  };

  const entrarComProvider = async (provider: 'google' | 'apple'): Promise<void> => {
    setErro(null);
    setAviso(null);
    setOcupado(provider);
    try {
      await signInWithProvider(provider);
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : String(falha));
      setOcupado(null);
    }
  };

  const esqueciASenha = async (): Promise<void> => {
    if (!email.trim()) {
      setAviso(null);
      setErro('Informe seu e-mail para receber o link de recuperação.');
      return;
    }
    setErro(null);
    setOcupado('reset');
    try {
      await sendPasswordReset(email);
      setAviso('Enviamos um link de recuperação para o seu e-mail.');
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : String(falha));
    } finally {
      setOcupado(null);
    }
  };

  if (!configured) {
    return (
      <div className="min-h-screen bg-app flex items-center justify-center p-4">
        <Card className="p-8 w-full max-w-md text-center space-y-3">
          <Icon name="shieldAlert" size={28} className="mx-auto text-amber-500" />
          <h1 className="text-lg font-semibold text-gray-900 dark:text-white">Login não configurado</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Faltam <code>VITE_SUPABASE_URL</code> e <code>VITE_SUPABASE_ANON_KEY</code> neste
            build. Sem elas não há como autenticar.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-app flex items-center justify-center p-4">
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-2 mb-4">
            <BrandMark className="w-12 h-12" />
            <h1 className="text-3xl font-bold text-gray-900 dark:text-white">FINCONTROL</h1>
          </div>
          <p className="text-gray-500 dark:text-gray-400">Gestão financeira inteligente</p>
        </div>

        <Card className="p-8">
          <h2 className="text-xl font-semibold text-gray-900 dark:text-white mb-6">Entrar</h2>

          <form className="space-y-4" onSubmit={entrar}>
            <div>
              <label htmlFor="login-email" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">E-mail</label>
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-4 py-2.5 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                placeholder="seu@email.com"
              />
            </div>
            <div>
              <label htmlFor="login-senha" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Senha</label>
              <input
                id="login-senha"
                type="password"
                autoComplete="current-password"
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
                className="w-full px-4 py-2.5 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                placeholder="••••••••"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={esqueciASenha}
                disabled={ocupado !== null}
                className="text-sm text-indigo-600 hover:text-indigo-700 font-medium disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {ocupado === 'reset' ? 'Enviando…' : 'Esqueci minha senha'}
              </button>
            </div>

            {erro && (
              <p role="alert" className="flex items-start gap-2 text-sm text-red-600 dark:text-red-400">
                <Icon name="circleAlert" size={16} className="mt-0.5 shrink-0" />
                <span>{erro}</span>
              </p>
            )}
            {aviso && (
              <p className="flex items-start gap-2 text-sm text-emerald-600 dark:text-emerald-400">
                <Icon name="check" size={16} className="mt-0.5 shrink-0" />
                <span>{aviso}</span>
              </p>
            )}

            <Button className="w-full" size="lg" type="submit" disabled={ocupado !== null}>
              {ocupado === 'senha' ? 'Entrando…' : 'Entrar'}
            </Button>

            <div className="relative my-4">
              <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-gray-200 dark:border-gray-700" /></div>
              <div className="relative flex justify-center"><span className="px-3 text-sm text-gray-500 bg-white dark:bg-gray-800">ou</span></div>
            </div>

            <div className="grid gap-3">
              <button
                type="button"
                onClick={() => { void entrarComProvider('google'); }}
                disabled={ocupado !== null}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-200 text-sm font-medium hover:bg-gray-50 dark:hover:bg-gray-600 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <GoogleMark />
                {ocupado === 'google' ? 'Abrindo o Google…' : 'Continuar com Google'}
              </button>
              <button
                type="button"
                onClick={() => { void entrarComProvider('apple'); }}
                disabled={ocupado !== null}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-200 text-sm font-medium hover:bg-gray-50 dark:hover:bg-gray-600 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <AppleMark />
                {ocupado === 'apple' ? 'Abrindo a Apple…' : 'Continuar com Apple'}
              </button>
            </div>
          </form>

          <p className="text-center text-xs text-gray-400 mt-6">
            Acesso restrito. Sem cadastro: a conta é criada pelo provedor no primeiro login
            ou pelo painel do Supabase (e-mail e senha).
          </p>
        </Card>
      </motion.div>
    </div>
  );
};

// ============ MAIN LAYOUT ============
export const MainLayout: React.FC = () => {
  const { currentWorkspace, setCurrentWorkspace, workspaces, transactions, accounts, categories, theme, setTheme, resolvedTheme } = useApp();
  const { user: authUser, configured: authConfigured, signOut: signOutUser } = useAuth();
  /** Iniciais do avatar: do nome que veio do Google ou, na falta dele, do e-mail. */
  const initials = useMemo(() => {
    const base = (authUser?.name || authUser?.email || 'FC').trim();
    const parts = base.split(/[\s@._-]+/).filter(Boolean);
    return ((parts[0]?.[0] ?? 'F') + (parts[1]?.[0] ?? '')).toUpperCase();
  }, [authUser]);
  const [currentPage, setCurrentPage] = useState('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [wsModal, setWsModal] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const themeMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!themeMenuOpen) return;
    const handler = (event: MouseEvent) => {
      if (themeMenuRef.current && !themeMenuRef.current.contains(event.target as Node)) setThemeMenuOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [themeMenuOpen]);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q.length < 2) return { transactions: [], accounts: [], categories: [] };
    return {
      transactions: transactions.filter((t) => t.description.toLowerCase().includes(q)).slice(0, 5),
      accounts: accounts.filter((a) => a.name.toLowerCase().includes(q) || a.institution.toLowerCase().includes(q)).slice(0, 3),
      categories: categories.filter((c) => c.name.toLowerCase().includes(q)).slice(0, 3),
    };
  }, [searchQuery, transactions, accounts, categories]);

  const menuItems = [
    { id: 'dashboard', label: 'Dashboard', icon: 'chartColumn' },
    { id: 'transactions', label: 'Transações', icon: 'switch' },
    { id: 'expenses', label: 'Despesas', icon: 'trendingDown' },
    { id: 'revenues', label: 'Recebimentos', icon: 'trendingUp' },
    { id: 'recurring', label: 'Recorrências', icon: 'repeat' },
    { id: 'accounts', label: 'Contas', icon: 'landmark' },
    { id: 'cards', label: 'Cartões', icon: 'creditCard' },
    { id: 'budget', label: 'Orçamento', icon: 'list' },
    { id: 'goals', label: 'Metas', icon: 'target' },
    { id: 'investments', label: 'Investimentos', icon: 'trendingUp' },
    { id: 'patrimony', label: 'Patrimônio', icon: 'landmark' },
    { id: 'import', label: 'Importações', icon: 'download' },
    { id: 'reports', label: 'Relatórios', icon: 'file' },
    ...(AI_ASSISTANT_ENABLED ? [{ id: 'assistant', label: 'Assistente', icon: 'bot' as const }] : []),
    { id: 'notifications', label: 'Notificações', icon: 'bell' },
  ];

  const businessMenuGroups = [
    {
      label: 'Visão Geral',
      items: [
        { id: 'dashboard', label: 'Dashboard', icon: 'dashboard' },
        { id: 'cashflow', label: 'Fluxo de Caixa', icon: 'chartLine' },
        { id: 'dre', label: 'DRE', icon: 'chartColumn' },
      ],
    },
    {
      label: 'Comercial',
      items: [
        { id: 'revenues', label: 'Receitas', icon: 'trendingUp' },
        { id: 'clients', label: 'Clientes', icon: 'users' },
        { id: 'receivables', label: 'Contas a Receber', icon: 'dollar' },
      ],
    },
    {
      label: 'Custos',
      items: [
        { id: 'costs', label: 'Custos', icon: 'trendingDown' },
        { id: 'costCenters', label: 'Centros de custo', icon: 'building' },
        { id: 'recurring', label: 'Recorrências', icon: 'repeat' },
        { id: 'installments', label: 'Parcelamentos', icon: 'creditCard' },
        { id: 'cards', label: 'Cartões', icon: 'wallet' },
        { id: 'budget', label: 'Orçamento', icon: 'list' },
      ],
    },
    {
      label: 'Operação',
      items: [
        { id: 'collaborators', label: 'Colaboradores', icon: 'user' },
        { id: 'proLabore', label: 'Pró-labore', icon: 'coins' },
        { id: 'inventory', label: 'Estoque', icon: 'folder' },
      ],
    },
    {
      label: 'Financeiro',
      items: [
        { id: 'accounts', label: 'Contas', icon: 'landmark' },
        { id: 'investments', label: 'Investimentos', icon: 'piggyBank' },
        { id: 'reconciliation', label: 'Conciliação', icon: 'badgeCheck' },
        { id: 'statement', label: 'Extrato', icon: 'file' },
      ],
    },
    {
      label: 'Análise',
      items: [
        { id: 'taxPlanning', label: 'Planejamento Tributário', icon: 'percent' },
        { id: 'profitDistribution', label: 'Distribuição de Lucros', icon: 'chartPie' },
        { id: 'reports', label: 'Relatórios', icon: 'spreadsheet' },
      ],
    },
  ];

  const isBusiness = currentWorkspace.type === 'business';

  // Ao alternar entre workspace pessoal e empresarial, volta ao Dashboard para
  // não exibir uma página que não existe no menu do novo contexto.
  useEffect(() => {
    setCurrentPage('dashboard');
  }, [currentWorkspace.type]);

  const renderMenuButton = (item: { id: string; label: string; icon: string }, onClick: () => void) => {
    const active = currentPage === item.id;
    return (
      <button
        key={item.id}
        onClick={onClick}
        className={`relative w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 ${
          active
            ? 'bg-gradient-to-r from-indigo-50 to-transparent dark:from-indigo-900/50 dark:to-transparent text-indigo-700 dark:text-indigo-300 glow-brand'
            : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'
        }`}
      >
        {active && <span className="absolute left-0 top-1/2 -translate-y-1/2 h-6 w-1 rounded-r-full bg-indigo-500" />}
        <span className="text-lg flex-shrink-0">{<Icon name={resolveIcon(item.icon)} size={18} />}</span>
        {sidebarOpen && <span>{item.label}</span>}
      </button>
    );
  };

  const renderPage = () => {
    switch (currentPage) {
      case 'dashboard': return <Dashboard />;
      case 'transactions': return <TransactionsPage />;
      case 'expenses': return <ExpensesPage />;
      case 'costs': return <ExpensesPage />;
      case 'costCenters': return <CostCentersPage />;
      case 'recurring': return <RecurringPage />;
      case 'patrimony': return <PatrimonyPage />;
      case 'reconciliation': return <ReconciliationPage />;
      case 'accounts': return <AccountsPage />;
      case 'cards': return <CreditCardsPage />;
      case 'budget': return <BudgetPage />;
      case 'goals': return <GoalsPage />;
      case 'investments': return <InvestmentsPage />;
      case 'import': return <ImportPage />;
      case 'reports': return <ReportsPage />;
      case 'assistant': return AI_ASSISTANT_ENABLED ? <AIAssistantPage /> : <Dashboard />;
      case 'notifications': return <NotificationsPage />;
      case 'settings': return <SettingsPage />;
      case 'clients': return <ClientsPage />;
      case 'cashflow': return <CashFlowPage />;
      case 'dre': return <DREPage />;
      case 'revenues': return <RevenuesPage />;
      case 'fixedExpenses': return <FixedExpensesPage />;
      case 'variableExpenses': return <VariableExpensesPage />;
      case 'installments': return <InstallmentsPage />;
      case 'statement': return <StatementPage />;
      case 'receivables': return <ReceivablesPage />;
      case 'collaborators': return <EmployeesPage />;
      case 'proLabore': return <ProLaborePage />;
      case 'inventory': return <InventoryPage />;
      case 'profitDistribution': return <ProfitDistributionPage />;
      case 'taxPlanning': return <TaxPlanningPage />;
      default: return <Dashboard />;
    }
  };

  return (
    <div className="flex h-screen bg-app overflow-hidden">
      {/* Sidebar - Desktop */}
      <aside className={`relative hidden lg:flex flex-col ${sidebarOpen ? 'w-64' : 'w-20'} surface-glass border-r border-gray-200/70 dark:border-gray-700/60 transition-all duration-300`}>
        {/* Botão de colapso (flutuante na borda superior direita) */}
        <button
          onClick={() => setSidebarOpen(!sidebarOpen)}
          title={sidebarOpen ? 'Recolher menu' : 'Expandir menu'}
          aria-label={sidebarOpen ? 'Recolher menu' : 'Expandir menu'}
          className="absolute -right-3 top-16 z-20 hidden lg:flex h-6 w-6 items-center justify-center rounded-full border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-500 hover:text-indigo-600 shadow-sm transition-colors"
        >
          <Icon name={sidebarOpen ? 'chevronLeft' : 'chevronRight'} size={14} />
        </button>

        {/* Logo */}
        <div className="p-4 border-b border-gray-200 dark:border-gray-700">
          <div className="flex items-center gap-3">
            <BrandMark className="w-10 h-10" />
            {sidebarOpen && <span className="text-lg font-bold text-gray-900 dark:text-white">FINCONTROL</span>}
          </div>
        </div>

        {/* Workspace Selector */}
        {sidebarOpen && (
          <div className="p-3 border-b border-gray-200 dark:border-gray-700">
            <div className="flex items-center gap-2">
              <select
                value={currentWorkspace.id}
                onChange={(e) => {
                  const ws = workspaces.find(w => w.id === e.target.value);
                  if (ws) setCurrentWorkspace(ws);
                }}
                className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-white text-sm font-medium"
              >
                {workspaces.map(ws => (
                  <option key={ws.id} value={ws.id}>{ws.name}</option>
                ))}
              </select>
              <button
                onClick={() => setWsModal(true)}
                title="Gerenciar empresas"
                aria-label="Gerenciar empresas"
                className="p-2 rounded-xl border border-gray-200 dark:border-gray-600 text-gray-500 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-colors flex-shrink-0"
              >
                <Icon name="settings" size={16} />
              </button>
            </div>
          </div>
        )}

        {/* Menu */}
        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {isBusiness ? (
            businessMenuGroups.map((group) => (
              <div key={group.label} className="pt-2 first:pt-0">
                <div className="pb-1">
                  {sidebarOpen && <p className="px-3 text-xs font-semibold text-gray-400 uppercase">{group.label}</p>}
                </div>
                {group.items.map((item) => renderMenuButton(item, () => setCurrentPage(item.id)))}
              </div>
            ))
          ) : (
            menuItems.map((item) => renderMenuButton(item, () => setCurrentPage(item.id)))
          )}
        </nav>

        {/* Bottom */}
        <div className="p-3 border-t border-gray-200 dark:border-gray-700 space-y-1">
          <button
            onClick={() => setCurrentPage('settings')}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
              currentPage === 'settings' ? 'bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300' : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'
            }`}
          >
            <Icon name="settings" size={18} />
            {sidebarOpen && <span>Configurações</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Menu Overlay */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <>
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="lg:hidden fixed inset-0 bg-black/50 z-40" onClick={() => setMobileMenuOpen(false)} />
            <motion.aside initial={{ x: -280 }} animate={{ x: 0 }} exit={{ x: -280 }} className="lg:hidden fixed left-0 top-0 bottom-0 w-72 surface-glass z-50 overflow-y-auto">
              <div className="p-4 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <BrandMark className="w-8 h-8" />
                  <span className="font-bold text-gray-900 dark:text-white">FINCONTROL</span>
                </div>
                <button onClick={() => setMobileMenuOpen(false)} className="p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg"><Icon name="close" size={18} /></button>
              </div>
              <nav className="p-3 space-y-1">
                {isBusiness ? (
                  businessMenuGroups.map((group) => (
                    <div key={group.label} className="pt-2 first:pt-0">
                      <p className="px-3 py-1 text-xs font-semibold text-gray-400 uppercase">{group.label}</p>
                      {group.items.map((item) => (
                        <button
                          key={item.id}
                          onClick={() => { setCurrentPage(item.id); setMobileMenuOpen(false); }}
                          className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                            currentPage === item.id ? 'bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300' : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'
                          }`}
                        >
                          <span className="text-lg">{<Icon name={resolveIcon(item.icon)} size={18} />}</span>
                          <span>{item.label}</span>
                        </button>
                      ))}
                    </div>
                  ))
                ) : (
                  menuItems.map((item) => (
                    <button
                      key={item.id}
                      onClick={() => { setCurrentPage(item.id); setMobileMenuOpen(false); }}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                        currentPage === item.id ? 'bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300' : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'
                      }`}
                    >
                      <span className="text-lg">{<Icon name={resolveIcon(item.icon)} size={18} />}</span>
                      <span>{item.label}</span>
                    </button>
                  ))
                )}
              </nav>
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Top Bar */}
        <header className="h-14 lg:h-16 surface-glass border-b border-gray-200/70 dark:border-gray-700/60 flex items-center justify-between gap-2 px-3 lg:px-6 flex-shrink-0">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <button
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir menu"
              className="lg:hidden p-2 -ml-1 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg shrink-0"
            >
              <svg className="w-5 h-5 text-gray-600 dark:text-gray-300" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" /></svg>
            </button>
            {/*
              Busca compacta no celular: antes a largura fixa (`w-48`) somada aos icones
              estourava a barra e o texto vazava para fora da tela. Aqui ela ocupa o espaco
              que sobrar (`flex-1 min-w-0`) e volta ao tamanho normal a partir de `sm`.
            */}
            <div className="relative flex-1 min-w-0 sm:flex-none">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onFocus={() => setShowSearch(true)}
                onBlur={() => setTimeout(() => setShowSearch(false), 200)}
                placeholder="Buscar..."
                aria-label="Buscar transações, contas e categorias"
                className="w-full sm:w-72 lg:w-96 px-3 sm:px-4 py-2 pl-9 sm:pl-10 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none"
              />
              <svg className="absolute left-3 top-2.5 w-4 h-4 text-gray-400 pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>

              {showSearch && searchQuery.trim().length >= 2 && (
                <div className="fixed left-3 right-3 top-16 z-40 sm:absolute sm:left-0 sm:right-0 sm:top-12 max-h-80 overflow-y-auto p-2 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl shadow-lg">
                  {searchResults.transactions.length === 0 && searchResults.accounts.length === 0 && searchResults.categories.length === 0 ? (
                    <p className="text-sm text-gray-500 p-3">Nenhum resultado encontrado.</p>
                  ) : (
                    <>
                      {searchResults.transactions.map((t) => (
                        <button key={t.id} onClick={() => { setCurrentPage('transactions'); setShowSearch(false); setSearchQuery(''); }} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 text-left">
                          <Icon name="switch" size={14} className="text-gray-400" />
                          <span className="text-sm text-gray-700 dark:text-gray-200 truncate">{t.description}</span>
                        </button>
                      ))}
                      {searchResults.accounts.map((a) => (
                        <button key={a.id} onClick={() => { setCurrentPage('accounts'); setShowSearch(false); setSearchQuery(''); }} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 text-left">
                          <Icon name="landmark" size={14} className="text-gray-400" />
                          <span className="text-sm text-gray-700 dark:text-gray-200 truncate">{a.name}</span>
                        </button>
                      ))}
                      {searchResults.categories.map((c) => (
                        <button key={c.id} onClick={() => { setCurrentPage('transactions'); setShowSearch(false); setSearchQuery(''); }} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 text-left">
                          <Icon name="list" size={14} className="text-gray-400" />
                          <span className="text-sm text-gray-700 dark:text-gray-200 truncate">{c.name}</span>
                        </button>
                      ))}
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
          {/* Ações: nada aqui encolhe (`shrink-0`) — quem cede espaço é a busca. */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <div className="relative" ref={themeMenuRef}>
              <button
                onClick={() => setThemeMenuOpen((open) => !open)}
                title="Tema"
                aria-label="Alterar tema"
                className={`p-2 rounded-xl transition-colors ${themeMenuOpen ? 'bg-gray-100 dark:bg-gray-700' : 'hover:bg-gray-100 dark:hover:bg-gray-700'}`}
              >
                <Icon name={theme === 'violet' ? 'sparkles' : resolvedTheme === 'dark' ? 'moon' : 'sun'} size={18} />
              </button>
              <AnimatePresence>
                {themeMenuOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: -6, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -6, scale: 0.97 }}
                    transition={{ duration: 0.15 }}
                    className="absolute right-0 top-12 z-40 w-44 p-1.5 rounded-2xl border border-gray-200/70 dark:border-gray-700/70 surface-glass shadow-pop"
                  >
                    {THEME_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        onClick={() => { setTheme(opt.value); setThemeMenuOpen(false); }}
                        className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium transition-colors ${
                          theme === opt.value
                            ? 'bg-gradient-to-r from-indigo-500 to-indigo-700 text-white glow-brand'
                            : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
                        }`}
                      >
                        <Icon name={opt.icon} size={16} />
                        <span className="flex-1 text-left">{opt.label}</span>
                        {theme === opt.value && <Icon name="check" size={14} />}
                      </button>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
            <button onClick={() => setCurrentPage('notifications')} aria-label="Notificações" className="relative p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-xl transition-colors">
              <Icon name="bell" size={18} />
              <span className="absolute top-1 right-1 w-2 h-2 bg-red-500 rounded-full"></span>
            </button>
            {/*
              Foto do perfil: o container tem tamanho FIXO e arredondado com `overflow-hidden`,
              e a imagem recebe `aspect-square object-cover`. Sem isso a foto esticava/estourava
              o circulo (o "não aparece direito" no celular).
            */}
            <div className="flex items-center gap-1 sm:gap-2">
              <span className="h-9 w-9 shrink-0 overflow-hidden rounded-full">
                <Avatar
                  src={authUser?.avatarUrl}
                  name={authUser?.name}
                  title={authUser?.email ?? undefined}
                  fallback={initials}
                  className="w-9 h-9 rounded-full bg-indigo-100 dark:bg-indigo-900/30 flex items-center justify-center text-sm font-bold text-indigo-600"
                />
              </span>
              {authConfigured && (
                <button
                  onClick={() => { void signOutUser(); }}
                  title="Sair"
                  aria-label="Sair da conta"
                  className="p-2 rounded-xl hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
                >
                  <Icon name="logout" size={18} />
                </button>
              )}
            </div>
          </div>
        </header>

        {/* Estado da sincronização com o backend (erro de rede / salvando) */}
        <SyncBanner />

        {/* Page Content */}
        <main className="flex-1 overflow-y-auto">
          <motion.div
            key={currentPage}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
            className="mx-auto w-full max-w-[1600px] p-4 sm:p-8 lg:p-10 pb-nav"
          >
            {renderPage()}
          </motion.div>
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 bg-white dark:bg-gray-800 border-t border-gray-200 dark:border-gray-700 px-2 pt-2 pb-safe z-30">
        <div className="flex items-center justify-around">
          {[
            ...(isBusiness
              ? [
                  { id: 'dashboard', icon: 'home', label: 'Início' },
                  { id: 'revenues', icon: 'trendingUp', label: 'Receitas' },
                  { id: 'add', icon: 'add', label: 'Novo' },
                  { id: 'receivables', icon: 'dollar', label: 'Receber' },
                  { id: 'settings', icon: 'settings', label: 'Mais' },
                ]
              : [
                  { id: 'dashboard', icon: 'home', label: 'Início' },
                  { id: 'transactions', icon: 'switch', label: 'Transações' },
                  { id: 'add', icon: 'add', label: 'Novo' },
                  { id: 'goals', icon: 'target', label: 'Metas' },
                  { id: 'settings', icon: 'settings', label: 'Mais' },
                ]),
          ].map(item => (
            <button
              key={item.id}
              onClick={() => item.id === 'add' ? setCurrentPage('transactions') : setCurrentPage(item.id)}
              aria-label={item.label}
              /*
                `flex-1 min-w-0` + rotulo truncado: com `px-3` e 5 itens os rotulos
                ("Transações") estouravam a barra em telas de 360px.
              */
              className={`flex flex-col items-center gap-0.5 px-1 sm:px-3 py-1 rounded-xl min-w-0 ${
                item.id === 'add'
                  ? 'flex-none w-12 h-12 -mt-6 bg-indigo-600 text-white rounded-2xl shadow-lg justify-center'
                  : currentPage === item.id ? 'flex-1 text-indigo-600' : 'flex-1 text-gray-400'
              }`}
            >
              <span className="text-lg">{<Icon name={resolveIcon(item.icon)} size={18} />}</span>
              {item.id !== 'add' && <span className="text-[11px] sm:text-xs truncate max-w-full">{item.label}</span>}
            </button>
          ))}
        </div>
      </nav>

      <WorkspaceManagerModal isOpen={wsModal} onClose={() => setWsModal(false)} />
    </div>
  );
};

// ============ APP ============

/** Tela de espera enquanto a sessão é restaurada (não dá para presumir "sem login"). */
const BootSplash: React.FC<{ mensagem: string }> = ({ mensagem }) => (
  <div className="min-h-screen bg-app flex flex-col items-center justify-center gap-3">
    <Icon name="loader" size={28} className="animate-spin text-indigo-500" />
    <p className="text-sm text-gray-500 dark:text-gray-400">{mensagem}</p>
  </div>
);

/**
 * Portão de sessão — fica **acima** do `AppProvider` de propósito.
 *
 * O `AppProvider` dispara as 27 sincronizações na montagem; se ele montasse antes de
 * existir token, tudo sairia sem `Authorization` e as telas viriam vazias com erro.
 * São três estados porque "ainda verificando" não é o mesmo que "sem sessão": ao voltar
 * do Google a sessão chega pela URL, e sem essa distinção a tela de login piscaria.
 */
const AuthGate: React.FC = () => {
  const { state } = useAuth();

  if (state === 'checking') return <BootSplash mensagem="Verificando sua sessão…" />;
  if (state === 'signedOut') return <LoginScreen />;

  return (
    <AppProvider>
      <MainLayout />
    </AppProvider>
  );
};

const App: React.FC = () => (
  <AuthProvider>
    <AuthGate />
  </AuthProvider>
);

export default App;

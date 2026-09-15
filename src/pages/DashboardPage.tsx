import { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { Card, MetricCard } from '../components/ui/Card.tsx';
import { PageMetrics } from '../components/layout/PageMetrics.tsx';
import { FinancialTimeSeriesChart } from '../components/charts/FinancialTimeSeriesChart.tsx';
import { FinancialDonutChart } from '../components/charts/FinancialDonutChart.tsx';
import { useFinancialChartModel } from '../hooks/useFinancialChartModel.ts';
import { expectedTotals } from '../lib/financialSeries.ts';
import { installmentsRemaining } from '../lib/installments.ts';
import { currentStatementForCard, openCardAmount } from '../lib/creditCardStatements.ts';
import { buildPatrimony } from '../lib/patrimony.ts';
import { formatDateShort, formatMonthLabel, getCurrentMonth, lastMonths, todayISO } from '../lib/format.ts';
import { Icon, resolveIcon } from '../lib/icons.tsx';

/**
 * Dashboard: visão do mês escolhido (padrão = mês do lançamento mais recente).
 *
 * Todos os números são DERIVADOS dos lançamentos, contas e investimentos — não existe
 * valor fixo nem média inventada. A tela nasce com o mês dos dados, e não com o mês do
 * relógio, para não mostrar vazio quando os lançamentos são de um período anterior.
 */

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

// 🎨 [INÍCIO: PÁGINA - DASHBOARD]
import { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { Card, MetricCard } from '../components/ui/Card.tsx';
import { PageMetrics } from '../components/layout/PageMetrics.tsx';
import { FinancialTimeSeriesChart } from '../components/charts/FinancialTimeSeriesChart.tsx';
import { FinancialDonutChart } from '../components/charts/FinancialDonutChart.tsx';
import { useFinancialChartModel } from '../hooks/useFinancialChartModel.ts';
import { useDashboardSummary } from '../hooks/useDashboardSummary.ts';
import { expectedTotals, monthlyTotals } from '../lib/financialSeries.ts';
import { installmentsRemaining } from '../lib/installments.ts';
import { movimentacaoPatrimonioDoMes } from '../lib/patrimonyMovements.ts';
import { currentStatementForCard, openCardAmount } from '../lib/creditCardStatements.ts';
import { buildPatrimony } from '../lib/patrimony.ts';
import { receivableTotals } from '../lib/receivables.ts';
import { formatDateShort, formatMonthLabel, formatPercent, getCurrentMonth, lastMonths, monthsFromDates, percentual, todayISO } from '../lib/format.ts';
import { navegarPara } from '../lib/navigation.ts';
import { fixedExpensesTotal, monthTotals, totalByType } from '../lib/totals.ts';
import { saldoEmContasCorrentes } from '../lib/saldo.ts';
import { categoryBreakdownWithColor } from '../lib/reportSections.ts';
import { Icon, resolveIcon } from '../lib/icons.tsx';
import type { IconName } from '../lib/icons.tsx';

/** Tom visual de um insight (mesma paleta que a seção já usava). */
// 🎨 [INÍCIO: PÁGINA - DASHBOARD - INSIGHT TONE]
type InsightTone = 'amber' | 'blue' | 'green';
// 🎨 [FIM: PÁGINA - DASHBOARD - INSIGHT TONE]

// 🎨 [INÍCIO: PÁGINA - DASHBOARD - INSIGHT]
interface Insight {
  icon: IconName;
  tone: InsightTone;
  title: string;
  text: string;
}

const TONE_DO_INSIGHT: Record<InsightTone, { card: string; title: string; body: string }> = {
  amber: {
    card: 'bg-amber-50 dark:bg-amber-900/20 border-amber-200 dark:border-amber-800',
    title: 'text-amber-800 dark:text-amber-200',
    body: 'text-amber-600 dark:text-amber-400',
  },
  blue: {
    card: 'bg-blue-50 dark:bg-blue-900/20 border-blue-200 dark:border-blue-800',
    title: 'text-blue-800 dark:text-blue-200',
    body: 'text-blue-600 dark:text-blue-400',
  },
  green: {
    card: 'bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800',
    title: 'text-green-800 dark:text-green-200',
    body: 'text-green-600 dark:text-green-400',
  },
};

/**
 * Dashboard: visão do mês escolhido (padrão = mês do lançamento mais recente).
 *
 * Todos os números são DERIVADOS dos lançamentos, contas e investimentos — não existe
 * valor fixo nem média inventada. A tela nasce com o mês dos dados, e não com o mês do
 * relógio, para não mostrar vazio quando os lançamentos são de um período anterior.
 */
// 🎨 [FIM: PÁGINA - DASHBOARD - INSIGHT]

// 🎨 [INÍCIO: PÁGINA - DASHBOARD - DASHBOARD]
export const Dashboard: React.FC = () => {
  const { transactions, accounts, cards, categories, goals, investments, receivables, patrimonyItems, cardStatementPayments, currentWorkspace, formatCurrency } = useApp();
  const latestMonth = useMemo(() => {
    const months = transactions.map((t) => t.date.slice(0, 7)).sort();
    return months[months.length - 1] ?? getCurrentMonth();
  }, [transactions]);
  const [selectedMonth, setSelectedMonth] = useState('');
  const currentMonth = selectedMonth || latestMonth;

  /*
   * Meses oferecidos no seletor: os meses COM DADOS primeiro, depois os 12 do calendário.
   *
   * Sem os meses dos dados, um histórico anterior à janela do calendário deixava o seletor SEM a
   * opção selecionada: a tela anunciava "Março 2024" e o campo exibia outro mês (o primeiro da
   * lista). O mês escolhido tem de existir entre as opções.
   */
  const monthOptions = useMemo(() => {
    const doDados = monthsFromDates(transactions.map((t) => t.date));
    return Array.from(new Set([...doDados, ...lastMonths(12).reverse()])).sort().reverse();
  }, [transactions]);

  const monthTransactions = useMemo(() =>
    transactions.filter(t => t.date.startsWith(currentMonth)),
    [transactions, currentMonth]
  );

  // Totais do mês pela FONTE ÚNICA (§3.1): só o pago; `transfer` é neutra.
  const totals = useMemo(() => monthTotals(monthTransactions), [monthTransactions]);
  const totalIncome = totals.receitas;
  const totalExpenses = totals.despesas;

  // Saldo = só as contas correntes: o dono do cálculo é src/lib/saldo.ts.
  const totalBalanceLocal = useMemo(
    () => saldoEmContasCorrentes(accounts),
    [accounts]
  );

  /*
   * C3 — os cards leem o payload do SERVIDOR (uma requisição por mês, com cache/invalidação no
   * hook): saldo, patrimônio líquido e movimentação de patrimônio. O cálculo local continua como
   * FALLBACK (primeira carga offline) e para as SÉRIES do gráfico, que seguem derivadas aqui.
   */
  const resumo = useDashboardSummary(currentMonth);
  const totalBalance = resumo?.balance ?? totalBalanceLocal;

  const totalInvestments = useMemo(() =>
    investments.reduce((sum, i) => sum + i.currentValue, 0),
    [investments]
  );

  // Fatura aberta dos cartões entra como PASSIVO (mesma fonte do módulo de cartões).
  const cardDebtTotal = useMemo(
    () => cards.reduce((sum, card) => sum + openCardAmount(card, transactions, cardStatementPayments), 0),
    [cards, transactions, cardStatementPayments],
  );

  // Patrimônio líquido calculado na fonte única (§22 / §54).
  const patrimony = useMemo(
    () => buildPatrimony(accounts, investments, patrimonyItems, cardDebtTotal),
    [accounts, investments, patrimonyItems, cardDebtTotal],
  );
  // C3: o card de Patrimônio exibe o número do SERVIDOR; o local fica como fallback offline.
  const netWorth = resumo?.patrimonyNet ?? patrimony.net;

  const result = totalIncome - totalExpenses;

  /*
   * MOVIMENTAÇÃO DE PATRIMÔNIO DO MÊS (§22): aportes − resgates dos lançamentos VINCULADOS
   * (metas, investimentos e itens). É NEUTRA em receitas/despesas — por isso tem linha própria:
   * o dinheiro não foi gasto nem ganho, só mudou de lugar (para dentro ou para fora da conta).
   *
   * O RENDIMENTO não entra aqui: é ganho real e já aparece em "Receitas do mês".
   */
  /*
   * Contas de INVESTIMENTO (§22): a "Movimentação de patrimônio do mês" vale por TIPO de conta —
   * qualquer conta que o usuário criar como "Investimento" entra como aporte/resgate (não depende
   * de uma conta específica nem de vínculo com meta/item).
   */
  const contasDeInvestimento = useMemo(
    () => new Set(accounts.filter((conta) => conta.type === 'investment').map((conta) => conta.id)),
    [accounts],
  );
  const movimentacaoDoMes = useMemo(
    () => movimentacaoPatrimonioDoMes(transactions, currentMonth, contasDeInvestimento),
    [transactions, currentMonth, contasDeInvestimento],
  );
  // C3: a linha de movimentação vem do payload (mesma regra no servidor); local como fallback.
  const movimentacaoLiquida = resumo?.movement.liquido ?? movimentacaoDoMes.liquido;

  // Composicao por categoria: fonte UNICA (§3) e com a COR da categoria (§5A) — trocar a cor em
  // Configuracoes vale aqui, nos Relatorios e nas listas. Agrupa por id e rotula "Sem categoria":
  // antes o calculo inline agrupava por NOME e descartava a categoria nao encontrada (a soma das
  // fatias ficava menor que o card de despesas).
  const expenseByCategory = useMemo(
    () => categoryBreakdownWithColor(monthTransactions, 'expense', categories),
    [monthTransactions, categories],
  );


  /*
   * Evolução mensal (últimos 6 meses) pela FONTE ÚNICA e ANCORADA NOS DADOS (`monthlyTotals` →
   * `monthBuckets`): é a MESMA janela do gráfico. Antes esta tela montava a janela com `new Date()`
   * e os lançamentos de um período anterior davam médias zeradas, enquanto o gráfico mostrava os
   * valores — dois retratos do mesmo histórico que não fechavam entre si.
   */
  const monthlyEvolution = useMemo(() => monthlyTotals(transactions, 6), [transactions]);

  // Fixed vs Variable — pelo CONTRATO (§3), na fonte única.
  const fixedExpenses = useMemo(
    () => fixedExpensesTotal(monthTransactions),
    [monthTransactions]
  );
  const variableExpenses = totalExpenses - fixedExpenses;

  // Card spending
  // Fatura atual de cada cartão pelo CICLO de fechamento (não pelo mês calendário).
  const cardSpending = useMemo(() => {
    return cards.map(card => ({
      ...card,
      spent: currentStatementForCard(card, transactions, cardStatementPayments).total,
    }));
  }, [cards, transactions, cardStatementPayments]);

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
   * (a mesma regra de `ePrevisto` que alimenta o gráfico de fluxo de caixa). "Parcelamentos
   * Futuros" é o saldo devedor das parcelas em aberto (`src/lib/installments.ts`, a mesma
   * fonte da tela de Parcelamentos; parcela de cartão é quitada pelo CICLO da fatura).
   *
   * O card "Contas a pagar" (topo) também usa `ePrevisto`, mas ALL-TIME e SEM cartão: compra no
   * cartão NÃO é previsto de caixa — ela aparece em "Faturas Abertas", porque o previsto dela é a
   * futura FATURA (antes o card somava o cartão de novo, contando 2× no mesmo Dashboard).
   */
  const planned = useMemo(
    () => expectedTotals(transactions, currentMonth),
    [transactions, currentMonth],
  );
  const futureInstallments = useMemo(
    () => installmentsRemaining(transactions, { cards, payments: cardStatementPayments }),
    [transactions, cards, cardStatementPayments],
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

  const previousIncome = totalByType(previousMonthTx, 'income');
  const previousExpenses = totalByType(previousMonthTx, 'expense');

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

  // Contas a receber pelo DONO do cálculo (`src/lib/receivables.ts`) — a tela não soma.
  const receivableStats = useMemo(() => receivableTotals(receivables, todayISO()), [receivables]);

  // "Contas a pagar" (Empresa): previsto de CAIXA all-time, pela mesma regra do grafico.
  // Compra no cartao NAO entra aqui — ela aparece em "Faturas Abertas" (a fatura e o previsto).
  const payableTotal = useMemo(() => expectedTotals(transactions).expense, [transactions]);

  // Estatísticas do gráfico hero (evolução)
  const heroStats = useMemo(() => {
    const n = monthlyEvolution.length || 1;
    return {
      avgIncome: monthlyEvolution.reduce((s, m) => s + m.receitas, 0) / n,
      avgExpense: monthlyEvolution.reduce((s, m) => s + m.despesas, 0) / n,
      accumulated: monthlyEvolution.reduce((s, m) => s + m.saldo, 0),
    };
  }, [monthlyEvolution]);

  // Vocabulário do ambiente (§48): na Empresa a saída é CUSTO.
  const despesaLabel = isBusinessWorkspace ? 'Custos' : 'Despesas';

  /*
   * INSIGHTS — todos DERIVADOS do mês escolhido (e das metas/contas a receber).
   *
   * Antes esta seção era conteúdo FIXO ("Orçamento Alimentação 92%", "Delivery aumentou 34%",
   * "Reserva de emergência 50.7%"): aparecia igual com o sistema vazio — UI que mentia sobre os
   * dados (§M4). Quando não há o que dizer, a seção inteira não é exibida.
   */
  const insights = useMemo<Insight[]>(() => {
    const lista: Insight[] = [];

    // 1) Onde o mês está concentrado: maior categoria de saída, pelo CONTRATO (§3).
    const maior = expenseByCategory[0];
    if (maior) {
      lista.push({
        icon: 'chartColumn',
        tone: 'blue',
        title: maior.name,
        text: `${formatPercent(maior.share)} das ${despesaLabel.toLowerCase()} do mês (${formatCurrency(maior.value)}).`,
      });
    }

    // 2) Para onde o mês está indo: variação vs mês anterior (saída subindo = alerta).
    if (expenseTrend) {
      lista.push({
        icon: expenseTrend.positive ? 'trendingDown' : 'trendingUp',
        tone: expenseTrend.positive ? 'green' : 'amber',
        title: `${despesaLabel} ${expenseTrend.positive ? 'caíram' : 'subiram'} ${expenseTrend.value}%`,
        text: `Comparado a ${formatMonthLabel(previousMonth)}.`,
      });
    } else if (incomeTrend) {
      lista.push({
        icon: incomeTrend.positive ? 'trendingUp' : 'trendingDown',
        tone: incomeTrend.positive ? 'green' : 'amber',
        title: `Receitas ${incomeTrend.positive ? 'cresceram' : 'caíram'} ${incomeTrend.value}%`,
        text: `Comparado a ${formatMonthLabel(previousMonth)}.`,
      });
    }

    /*
     * 3) Meta mais próxima de concluir; sem metas, a inadimplência (Empresa) ou a taxa de
     *    poupança do mês (Pessoal). Sem nenhuma das duas, a lista fica com dois itens — melhor
     *    do que inventar o terceiro.
     */
    const meta = [...goals]
      .filter((g) => g.targetAmount > 0)
      .sort((a, b) => b.currentAmount / b.targetAmount - a.currentAmount / a.targetAmount)[0];
    if (meta) {
      lista.push({
        icon: 'target',
        tone: 'green',
        title: `Meta ${meta.name}`,
        text: `Está ${formatPercent((meta.currentAmount / meta.targetAmount) * 100, 0)} concluída.`,
      });
    } else if (isBusinessWorkspace && receivableStats.overdue > 0) {
      lista.push({
        icon: 'circleAlert',
        tone: 'amber',
        title: 'Contas a receber atrasadas',
        text: `${formatCurrency(receivableStats.overdue)} vencidos e ainda em aberto.`,
      });
    } else if (totalIncome > 0) {
      lista.push({
        icon: 'check',
        tone: 'green',
        title: 'Taxa de poupança',
        text: `${formatPercent(savingsRate)} das receitas do mês sobraram.`,
      });
    }

    return lista.slice(0, 3);
  }, [
    expenseByCategory, despesaLabel, expenseTrend, incomeTrend, previousMonth,
    goals, isBusinessWorkspace, receivableStats.overdue, totalIncome, savingsRate, formatCurrency,
  ]);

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
            {monthOptions.map((m) => <option key={m} value={m}>{formatMonthLabel(m)}</option>)}
          </select>
        </div>
      </div>

      {/* Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5 lg:gap-6">
        <MetricCard title="Saldo em Conta Corrente" value={formatCurrency(totalBalance)} icon="wallet" color="#3b82f6" />
        <MetricCard title={isBusinessWorkspace ? 'Receita' : 'Receitas'} value={formatCurrency(totalIncome)} icon="trendingUp" color="#22c55e" trend={incomeTrend} />
        <MetricCard title={isBusinessWorkspace ? 'Custos' : 'Despesas'} value={formatCurrency(totalExpenses)} icon="trendingDown" color="#ef4444" trend={expenseTrend} />
        {/* Neutra no resultado: aporte/resgate não é gasto nem ganho — só muda de lugar. */}
        <MetricCard
          title="Movimentação de patrimônio"
          value={formatCurrency(movimentacaoLiquida)}
          icon="switch"
          color="#6366f1"
        />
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
              <p className="text-base sm:text-2xl font-bold tabular-nums break-words text-red-700 dark:text-red-300">{formatCurrency(planned.expense)}</p>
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
              const progress = percentual(goal.currentAmount, goal.targetAmount);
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
            <button
              onClick={() => navegarPara('transactions')}
              className="text-sm text-indigo-600 hover:text-indigo-700 font-medium inline-flex items-center gap-1"
            >
              Ver todas <Icon name="arrowRight" size={14} />
            </button>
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
              const usagePercent = percentual(card.spent, card.limit);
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

      {/* Insights — só com dado real (nada fixo); sem o que dizer, a seção não aparece. */}
      {insights.length > 0 && (
        <Card className="p-5 lg:p-6">
          <h3 className="text-xl font-semibold text-gray-900 dark:text-white mb-4"><Icon name="sparkles" size={18} className="inline -mt-0.5" /> Insights</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {insights.map((insight) => {
              const tone = TONE_DO_INSIGHT[insight.tone];
              return (
                <div key={insight.title} className={`p-4 rounded-inner border ${tone.card}`}>
                  <p className={`text-sm font-medium ${tone.title}`}>
                    <Icon name={insight.icon} size={14} className="inline -mt-0.5" /> {insight.title}
                  </p>
                  <p className={`text-xs mt-1 ${tone.body}`}>{insight.text}</p>
                </div>
              );
            })}
          </div>
        </Card>
      )}
    </div>
  );
};
// 🎨 [FIM: PÁGINA - DASHBOARD - DASHBOARD]
// 🎨 [FIM: PÁGINA - DASHBOARD]

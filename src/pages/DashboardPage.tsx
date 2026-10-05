// 🎨 [INÍCIO: PÁGINA - DASHBOARD]
import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { Card, MetricCard } from '../components/ui/Card.tsx';
import { PageMetrics } from '../components/layout/PageMetrics.tsx';
import { SegmentedControl } from '../components/ui/SegmentedControl.tsx';
import type { SegmentedOption } from '../components/ui/SegmentedControl.tsx';
import { FinancialTimeSeriesChart } from '../components/charts/FinancialTimeSeriesChart.tsx';
import { FinancialDonutChart } from '../components/charts/FinancialDonutChart.tsx';
import { useFinancialChartModel } from '../hooks/useFinancialChartModel.ts';
import { useDashboardSummary } from '../hooks/useDashboardSummary.ts';
import type { MonthlyTotals } from '../lib/financialSeries.ts';
import { currentStatementForCard } from '../lib/creditCardStatements.ts';
import { buildPatrimony } from '../lib/patrimony.ts';
import { receivableTotals } from '../lib/receivables.ts';
import { fetchInstallments, fetchMonthly, fetchPrevisto } from '../services/analytics.ts';
import type { Previsto } from '../services/analytics.ts';
import { useConsultaFatiada } from '../services/queries.ts';
import { formatDateShort, formatMonthLabel, formatPercent, getCurrentMonth, lastMonths, percentual, todayISO } from '../lib/format.ts';
import { navegarPara } from '../lib/navigation.ts';
import { fixedExpensesTotal, monthTotals } from '../lib/totals.ts';
import { avisoSaldoSemPontoDePartida, saldoEmContasCorrentes } from '../lib/saldo.ts';
import { categoryBreakdownWithColor } from '../lib/reportSections.ts';
import { Icon, resolveIcon } from '../lib/icons.tsx';
import type { IconName } from '../lib/icons.tsx';
import type { CreditCard, Transaction } from '../types/index.ts';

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

// 🎨 [INÍCIO: PÁGINA - DASHBOARD - CARTAO ITEM]
/**
 * Bloco de UM cartão no Dashboard: a fatura ATUAL é derivada só das transações DAQUELE cartão.
 * Cada item lê a própria FATIA (`GET /api/transactions?cardId=...`) — a página não baixa a coleção.
 */
const DashboardCardItem: React.FC<{ card: CreditCard }> = ({ card }) => {
  const { cardStatementPayments, formatCurrency } = useApp();
  const { dados } = useConsultaFatiada<Transaction[]>('transactions', { cardId: card.id });
  const spent = currentStatementForCard(card, dados ?? [], cardStatementPayments).total;
  const usagePercent = percentual(spent, card.limit);

  return (
    <div className="p-4 rounded-inner border border-gray-200 dark:border-gray-700">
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
        <span className="text-gray-500">Usado: {formatCurrency(spent)}</span>
        <span className="text-gray-500">Limite: {formatCurrency(card.limit)}</span>
      </div>
      <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2">
        <div
          className={`h-2 rounded-full transition-all ${usagePercent > 80 ? 'bg-red-500' : usagePercent > 60 ? 'bg-yellow-500' : 'bg-green-500'}`}
          style={{ width: `${Math.min(usagePercent, 100)}%` }}
        />
      </div>
      <p className="text-xs text-gray-400 mt-1">Disponível: {formatCurrency(card.limit - spent)}</p>
    </div>
  );
};
// 🎨 [FIM: PÁGINA - DASHBOARD - CARTAO ITEM]

// 🎨 [INÍCIO: PÁGINA - DASHBOARD - DASHBOARD]
export const Dashboard: React.FC = () => {
  const { accounts, cards, categories, goals, investments, receivables, patrimonyItems, currentWorkspace, formatCurrency } = useApp();
  /*
   * FATIA/SÉRIE por SERVIDOR (§4 da fase 3): o mês e a lista vêm das fatias; os agregados
   * (movimentação, faturas, previsto, parcelamentos, série mensal) vêm dos endpoints. A tela NÃO
   * baixa a coleção de `transactions`.
   */
  // 🎨 [INÍCIO: PÁGINA - DASHBOARD - FATIA E MESES]
  const { dados: mesesServidor } = useConsultaFatiada<string[]>('transactions/months');
  const latestMonth = (mesesServidor ?? [])[0] ?? getCurrentMonth();
  const [selectedMonth, setSelectedMonth] = useState('');
  const currentMonth = selectedMonth || latestMonth;
  // 🎨 [INÍCIO: PÁGINA - DASHBOARD - ESCOPO TUDO X MES]
  /** Escopo dos cálculos: `month` = só o mês selecionado; `all` = todos os lançamentos. */
  const [scope, setScope] = useState<'month' | 'all'>('month');
  // 🎨 [FIM: PÁGINA - DASHBOARD - ESCOPO TUDO X MES]
  // 🎨 [FIM: PÁGINA - DASHBOARD - FATIA E MESES]

  /*
   * Meses oferecidos no seletor: os meses COM DADOS primeiro, depois os 12 do calendário.
   *
   * Sem os meses dos dados, um histórico anterior à janela do calendário deixava o seletor SEM a
   * opção selecionada: a tela anunciava "Março 2024" e o campo exibia outro mês (o primeiro da
   * lista). O mês escolhido tem de existir entre as opções.
   */
  const monthOptions = useMemo(() => {
    const doDados = mesesServidor ?? [];
    return Array.from(new Set([...doDados, ...lastMonths(12).reverse()])).sort().reverse();
  }, [mesesServidor]);

  /*
   * ESCOPO (§C3): em "Tudo" a fatia NÃO tem `from`/`to` (histórico inteiro); em "Mês", o recorte.
   */
  const intervaloDoEscopo = scope === 'month'
    ? { from: `${currentMonth}-01`, to: `${currentMonth}-31` }
    : {};
  const { dados: doMesServidor } = useConsultaFatiada<Transaction[]>('transactions', intervaloDoEscopo);
  const monthTransactions = doMesServidor ?? [];

  // Totais do mês pela FONTE ÚNICA (§3.1): só o pago; `transfer` é neutra.
  const totals = useMemo(() => monthTotals(monthTransactions), [monthTransactions]);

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
  // O SERVIDOR é o dono dos números do ESCOPO (Tudo x Mês): receitas, despesas, resultado,
  // movimentação de patrimônio, saldo e o breakdown por categoria. `resumo` sem `month` = all-time.
  const resumo = useDashboardSummary(scope === 'month' ? currentMonth : '');
  const totalBalance = resumo?.balance ?? totalBalanceLocal;
  const totalIncome = resumo?.income ?? totals.receitas;
  const totalExpenses = resumo?.expense ?? totals.despesas;

  const totalInvestments = useMemo(() =>
    investments.reduce((sum, i) => sum + i.currentValue, 0),
    [investments]
  );

  // Fatura aberta dos cartões = PASSIVO, do SERVIDOR (`cardOpen` do resumo, §11.3) — sem a coleção.
  const cardDebtTotal = resumo?.cardOpen ?? 0;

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
  // §4: a movimentação de patrimônio do mês vem do payload do SERVIDOR (`movement`), mesma regra.
  const movimentacaoLiquida = resumo?.movement.liquido ?? 0;

  // Composicao por categoria: fonte UNICA (§3) e com a COR da categoria (§5A) — trocar a cor em
  // Configuracoes vale aqui, nos Relatorios e nas listas. Agrupa por id e rotula "Sem categoria":
  // antes o calculo inline agrupava por NOME e descartava a categoria nao encontrada (a soma das
  // fatias ficava menor que o card de despesas).
  const expenseByCategory = useMemo(() => {
    // §C3: a rosca usa o breakdown do SERVIDOR (escopo Tudo x Mês); a fatia local é o fallback offline.
    const mapa = resumo?.byCategory;
    if (!mapa) return categoryBreakdownWithColor(monthTransactions, 'expense', categories);
    const total = Object.values(mapa).reduce((s, v) => s + v, 0);
    return Object.entries(mapa)
      .map(([id, value]) => {
        const cat = categories.find((c) => c.id === id);
        return {
          id,
          name: cat?.name ?? 'Sem categoria',
          value,
          color: cat?.color ?? '#9ca3af',
          share: total > 0 ? (value / total) * 100 : 0,
        };
      })
      .sort((a, b) => b.value - a.value);
  }, [resumo, monthTransactions, categories]);


  /*
   * Evolução mensal (últimos 6 meses) pela FONTE ÚNICA e ANCORADA NOS DADOS (`monthlyTotals` →
   * `monthBuckets`): é a MESMA janela do gráfico. Antes esta tela montava a janela com `new Date()`
   * e os lançamentos de um período anterior davam médias zeradas, enquanto o gráfico mostrava os
   * valores — dois retratos do mesmo histórico que não fechavam entre si.
   */
  // 🎨 [INÍCIO: PÁGINA - DASHBOARD - SERIE MENSAL DO SERVIDOR]
  const [serieMensal, setSerieMensal] = useState<MonthlyTotals[]>([]);
  useEffect(() => {
    let ativo = true;
    fetchMonthly(currentWorkspace.id, 6)
      .then((pontos) => {
        if (!ativo) return;
        setSerieMensal(
          pontos.map((p) => ({
            key: p.month,
            label: formatMonthLabel(p.month),
            receitas: p.income,
            despesas: p.expense,
            saldo: p.net,
          })),
        );
      })
      .catch(() => {
        // Sem rede/erro: mantém a série conhecida.
      });
    return () => { ativo = false; };
  }, [currentWorkspace.id]);
  const monthlyEvolution = serieMensal;
  // 🎨 [FIM: PÁGINA - DASHBOARD - SERIE MENSAL DO SERVIDOR]

  // Fixed vs Variable — pelo CONTRATO (§3), na fonte única.
  const fixedExpenses = resumo?.fixedExpense ?? fixedExpensesTotal(monthTransactions);
  const variableExpenses = resumo?.variableExpense ?? (totalExpenses - fixedExpenses);

  // Card spending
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
  // 🎨 [INÍCIO: PÁGINA - DASHBOARD - PREVISTOS E PARCELAMENTOS DO SERVIDOR]
  const [planned, setPlanned] = useState<Previsto>({ income: 0, expense: 0, net: 0 });
  useEffect(() => {
    let ativo = true;
    fetchPrevisto(currentWorkspace.id, scope === 'month' ? currentMonth : '')
      .then((p) => { if (ativo) setPlanned(p); })
      .catch(() => {});
    return () => { ativo = false; };
  }, [currentWorkspace.id, currentMonth, scope]);

  const [payableTotal, setPayableTotal] = useState(0);
  useEffect(() => {
    let ativo = true;
    fetchPrevisto(currentWorkspace.id)
      .then((p) => { if (ativo) setPayableTotal(p.expense); })
      .catch(() => {});
    return () => { ativo = false; };
  }, [currentWorkspace.id]);

  const [futureInstallments, setFutureInstallments] = useState(0);
  useEffect(() => {
    let ativo = true;
    fetchInstallments(currentWorkspace.id)
      .then((grupos) => {
        if (ativo) setFutureInstallments(grupos.reduce((s, g) => s + g.remaining, 0));
      })
      .catch(() => {});
    return () => { ativo = false; };
  }, [currentWorkspace.id]);
  // 🎨 [FIM: PÁGINA - DASHBOARD - PREVISTOS E PARCELAMENTOS DO SERVIDOR]

  // ===== Comparativos reais (sem números fixos) =====
  const previousMonth = useMemo(() => {
    const [y, m] = currentMonth.split('-').map(Number);
    const d = new Date(y, m - 2, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }, [currentMonth]);

  const resumoAnterior = useDashboardSummary(previousMonth);

  /** Variação percentual vs mês anterior. `goodWhenUp` decide a cor (despesa sobe = ruim). */
  const trendOf = (current: number, previous: number, goodWhenUp = true) => {
    if (previous <= 0) return undefined;
    const delta = ((current - previous) / previous) * 100;
    if (!Number.isFinite(delta) || Math.abs(delta) < 0.5) return undefined;
    return { value: Math.round(Math.abs(delta)), positive: goodWhenUp ? delta > 0 : delta < 0 };
  };

  const previousIncome = resumoAnterior?.income ?? 0;
  const previousExpenses = resumoAnterior?.expense ?? 0;

  // Tendência só faz sentido no escopo "Mês" (em "Tudo" não existe "mês anterior").
  const incomeTrend = scope === 'month' ? trendOf(totalIncome, previousIncome) : undefined;
  const expenseTrend = scope === 'month' ? trendOf(totalExpenses, previousExpenses, false) : undefined;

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

  // "Contas a pagar" (Empresa) = previsto de CAIXA all-time do SERVIDOR (`payableTotal`, acima).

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

    /*
     * LACUNAS (Fase 5) — SAÚDE DOS SALDOS. Vem PRIMEIRO e NÃO é cortado pelo limite: é o que pede
     * ação do usuário (pote negativo, conta excluída, pote como receita/despesa, lote duplicado,
     * saldo que não fecha, importado sem `externalId`). Lista vazia = nada a denunciar.
     */
    const lacunas = resumo?.lacunas ?? [];
    if (lacunas.length > 0) {
      return [
        ...lacunas.map((lacuna): Insight => ({
          icon: 'circleAlert',
          tone: 'amber',
          title: lacuna.title,
          text: lacuna.text,
        })),
        ...lista,
      ];
    }

    /*
     * ALERTA (§61): saldo NEGATIVO sem ponto de partida — o dinheiro que já existia antes da janela
     * importada (o app só vê as movimentações que recebeu). Vem PRIMEIRO e NÃO é cortado pelo limite:
     * é um aviso que pede ação do usuário (registrar o "Saldo inicial" ou importar o período anterior).
     */
    const aviso = avisoSaldoSemPontoDePartida(resumo?.contasSemLastro, formatCurrency);
    if (aviso) {
      lista.unshift({
        icon: 'circleAlert',
        tone: 'amber',
        title: aviso.title,
        text: aviso.text,
      });
      return lista;
    }

    return lista.slice(0, 3);
  }, [
    expenseByCategory, despesaLabel, expenseTrend, incomeTrend, previousMonth, resumo,
    goals, isBusinessWorkspace, receivableStats.overdue, totalIncome, savingsRate, formatCurrency,
  ]);

  return (
    <div className="space-y-6 sm:space-y-8 lg:space-y-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-gray-900 dark:text-white">Dashboard</h1>
          <p className="text-sm sm:text-base lg:text-lg text-gray-500 dark:text-gray-400 mt-1">
          {scope === 'month' ? formatMonthLabel(currentMonth) : 'Todos os lançamentos'}
        </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            ariaLabel="Escopo dos cálculos"
            options={[
              { value: 'month', label: 'Mês' },
              { value: 'all', label: 'Tudo' },
            ] as SegmentedOption<'month' | 'all'>[]}
            value={scope}
            onChange={setScope}
            size="sm"
          />
          {scope === 'month' && (
            <select
              value={currentMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              aria-label="Mês de referência"
              className="w-full sm:w-auto px-3 sm:px-4 py-2 rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 text-sm"
            >
              {monthOptions.map((m) => <option key={m} value={m}>{formatMonthLabel(m)}</option>)}
            </select>
          )}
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
              <p className="text-base sm:text-2xl font-bold tabular-nums break-words text-indigo-700 dark:text-indigo-300">{formatCurrency(cardDebtTotal)}</p>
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
            {cards.map(card => <DashboardCardItem key={card.id} card={card} />)}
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

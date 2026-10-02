// ⚙️ [INÍCIO: LIB - FINANCIALSERIES]
import type { Account, Transaction } from '../types/index.ts';
import {
  BALANCE_LABEL, CHART_COLORS, EXPENSE_LABEL, INCOME_LABEL,
} from './chartConfig.ts';
import type { ChartContext, ChartView } from './chartConfig.ts';
import { formatMonthLabel, getCurrentMonth, todayISO } from './format.ts';
import { contaComoDespesa, contaComoReceita, efeitoNoCaixa, ePrevisto } from './financeRules.ts';
import { saldoEmContasCorrentes } from './saldo.ts';

/**
 * FONTE ÚNICA das séries temporais financeiras (§54).
 *
 * Dashboard, Fluxo de Caixa, Despesas/Custos, Receitas e (futuramente) Relatórios e
 * Assistente consomem daqui — ninguém recalcula agregados por conta própria.
 * Nada de valores fixos: tudo é derivado das transações/contas reais.
 */

// ⚙️ [INÍCIO: LIB - FINANCIALSERIES - CHART POINT]
export interface ChartPoint {
  [key: string]: number | string | boolean | null | undefined;
}
// ⚙️ [FIM: LIB - FINANCIALSERIES - CHART POINT]

// ⚙️ [INÍCIO: LIB - FINANCIALSERIES - CHART SERIES]
export interface ChartSeries {
  key: string;
  label: string;
  color: string;
  kind: 'bar' | 'line' | 'area';
  /** Linha tracejada (usada pelo "projetado" — nunca misturado com o realizado). */
  dashed?: boolean;
}
// ⚙️ [FIM: LIB - FINANCIALSERIES - CHART SERIES]

// ⚙️ [INÍCIO: LIB - FINANCIALSERIES - CHART TOOLTIP VARIANT]
export type ChartTooltipVariant = 'simple' | 'cashflow' | 'projection';
// ⚙️ [FIM: LIB - FINANCIALSERIES - CHART TOOLTIP VARIANT]

// ⚙️ [INÍCIO: LIB - FINANCIALSERIES - CHART MODEL]
export interface ChartModel {
  points: ChartPoint[];
  series: ChartSeries[];
  /** Linha de destaque exibida no tooltip e como resumo no rodapé da legenda. */
  highlight?: { key: string; label: string };
  tooltip: ChartTooltipVariant;
  /** Rótulo usado para marcar "HOJE" na view de Projeção. */
  markerLabel?: string;
  empty: boolean;
}
// ⚙️ [FIM: LIB - FINANCIALSERIES - CHART MODEL]

// ⚙️ [INÍCIO: LIB - FINANCIALSERIES - FINANCIAL SERIES INPUT]
export interface FinancialSeriesInput {
  /** Coleção de lançamentos — usada como FALLBACK quando o servidor não manda `buckets`/pontos. */
  transactions?: Transaction[];
  accounts: Account[];
  context: ChartContext;
  /** Nº de meses nas views mensais (padrão 6). */
  months?: number;
  /** Quando informado, as views de caixa/projeção usam escala DIÁRIA neste horizonte. */
  days?: number;
  /** Buckets MENSAIS vindos do SERVIDOR (`/api/analytics/series/monthly`) — §4 da fase 3. */
  buckets?: MonthBucket[];
  /** Pontos DIÁRIOS de caixa vindos do SERVIDOR (`/api/analytics/series/daily`). */
  dailyPoints?: CashDay[];
  /** Saldo de abertura da view `balance` computado pelo SERVIDOR (evita depender da coleção). */
  openingBalance?: number;
}

// ============ HELPERS DE DATA ============

const pad = (n: number): string => String(n).padStart(2, '0');
const toISO = (y: number, m: number, d: number): string => `${y}-${pad(m)}-${pad(d)}`;

/** Soma dias a uma data `YYYY-MM-DD` sem depender de fuso. */
export const addDaysISO = (iso: string, days: number): string => {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d + days);
  return toISO(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
};

const shiftMonthKey = (key: string, delta: number): string => {
  const [y, m] = key.split('-').map(Number);
  const total = y * 12 + (m - 1) + delta;
  return `${Math.floor(total / 12)}-${pad((total % 12) + 1)}`;
};

const labelOfMonth = (key: string): string => formatMonthLabel(key).slice(0, 3);
const labelOfDay = (iso: string): string => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

// ============ CLASSIFICAÇÃO FINANCEIRA ============

/**
 * Efeito de uma transação no caixa — DELEGADO à classificação única (`financeRules.efeitoNoCaixa`).
 *
 * Compra de CARTÃO devolve `0` (§D2/§11.2): ela não é caixa — a conta só é debitada no pagamento
 * da fatura. Sem isso, o gráfico de Fluxo de Projeção tratava a compra como saída e reconstruía um
 * saldo inicial que não batia com `sum(accounts.balance)`.
 */
const paidNet = (t: Transaction): number => efeitoNoCaixa(t);

/**
 * Totais PREVISTOS: receita que ainda não entrou e despesa que ainda não saiu
 * (status `pending`/`overdue`), separados por tipo.
 *
 * É o "previsto" do resumo do Dashboard — derivado dos lançamentos, nunca um valor fixo.
 * Sem nada pendente, devolve zeros (é o certo: não há o que prever).
 *
 * Compra de CARTÃO fica FORA (§11.2): o previsto é de CAIXA e a compra no cartão não movimenta a
 * conta — a saída projetada é a fatura, não a compra.
 *
 * `month` é OPCIONAL: com ele (`YYYY-MM`), o previsto é do mês; sem ele, é all-time. O Dashboard
 * usa as duas formas — "Receitas Previstas"/"Saldo Projetado" do mês e o card "Contas a pagar"
 * (all-time, SEM cartão: a compra no cartão aparece em "Faturas Abertas").
 */
// ⚙️ [FIM: LIB - FINANCIALSERIES - FINANCIAL SERIES INPUT]
// ⚙️ [INÍCIO: LIB - FINANCIALSERIES - EXPECTED TOTALS]
export function expectedTotals(
  transactions: Transaction[],
  month?: string,
): { income: number; expense: number; net: number } {
  const expected = transactions.filter((t) => (!month || t.date.startsWith(month)) && ePrevisto(t));
  const income = expected.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
  const expense = expected.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
  return { income, expense, net: income - expense };
}
// ⚙️ [FIM: LIB - FINANCIALSERIES - EXPECTED TOTALS]

// ⚙️ [INÍCIO: LIB - FINANCIALSERIES - MONTH BUCKET]
export interface MonthBucket {
  key: string;
  label: string;
  /** RECEITA do mês por competência (`contaComoReceita`). */
  income: number;
  /** DESPESA do mês por competência (`contaComoDespesa` — inclui a compra de cartão). */
  expense: number;
  fixed: number;
  variable: number;
  /** Entradas de CAIXA do mês (`efeitoNoCaixa` > 0) — base do gráfico de saldo. */
  cashIn: number;
  /** Saídas de CAIXA do mês (`efeitoNoCaixa` < 0) — cartão NÃO entra (sai na fatura). */
  cashOut: number;
}

/**
 * Mês mais recente com movimentação REALIZADA (`M5`: pago OU compra de cartão).
 *
 * A janela do gráfico acompanha os DADOS (e não o relógio): assim os lançamentos
 * aparecem mesmo quando são de um período anterior — mesmo critério já usado pelos
 * cards do Dashboard (`latestMonth`). Sem dados, cai no mês atual.
 */
// ⚙️ [FIM: LIB - FINANCIALSERIES - MONTH BUCKET]
// ⚙️ [INÍCIO: LIB - FINANCIALSERIES - ANCHOR MONTH]
function anchorMonth(transactions: Transaction[]): string {
  const realizado = transactions
    .filter((t) => contaComoReceita(t) || contaComoDespesa(t))
    .map((t) => t.date.slice(0, 7))
    .sort();
  if (realizado.length > 0) return realizado[realizado.length - 1];
  const any = transactions.map((t) => t.date.slice(0, 7)).sort();
  return any[any.length - 1] ?? getCurrentMonth();
}

/**
 * Últimos `count` meses (ancorados no mês com dados).
 *
 * `income`/`expense` são de COMPETÊNCIA (a barra mostra a compra de cartão, com o mesmo critério
 * dos cards de Despesas); `cashIn`/`cashOut` são de CAIXA (o cartão só aparece no mês da fatura).
 * Essa separação é o que faz o gráfico de Saldo fechar com `sum(accounts.balance)`.
 */
// ⚙️ [FIM: LIB - FINANCIALSERIES - ANCHOR MONTH]
// ⚙️ [INÍCIO: LIB - FINANCIALSERIES - MONTH BUCKETS]
function monthBuckets(transactions: Transaction[], count: number): MonthBucket[] {
  const current = anchorMonth(transactions);
  const keys: string[] = [];
  for (let i = count - 1; i >= 0; i -= 1) keys.push(shiftMonthKey(current, -i));

  return keys.map((key) => {
    const monthTx = transactions.filter((t) => t.date.startsWith(key));
    const income = monthTx.filter(contaComoReceita).reduce((s, t) => s + t.amount, 0);
    const expenses = monthTx.filter(contaComoDespesa);
    const expense = expenses.reduce((s, t) => s + t.amount, 0);
    const fixed = expenses.filter((t) => t.isFixed).reduce((s, t) => s + t.amount, 0);
    const cashIn = monthTx.reduce((s, t) => s + Math.max(efeitoNoCaixa(t), 0), 0);
    const cashOut = monthTx.reduce((s, t) => s - Math.min(efeitoNoCaixa(t), 0), 0);
    return { key, label: labelOfMonth(key), income, expense, fixed, variable: expense - fixed, cashIn, cashOut };
  });
}

/** SALDO: só as contas correntes (dono do cálculo: `src/lib/saldo.ts`, §Saldo). */
const totalBalance = (accounts: Account[]): number => saldoEmContasCorrentes(accounts);

/** Um mês do resumo mensal do Dashboard: competência (receitas/despesas) + resultado. */
// ⚙️ [FIM: LIB - FINANCIALSERIES - MONTH BUCKETS]
// ⚙️ [INÍCIO: LIB - FINANCIALSERIES - MONTHLY TOTALS]
export interface MonthlyTotals {
  key: string;
  label: string;
  receitas: number;
  despesas: number;
  saldo: number;
}

/**
 * Últimos `count` meses com os totais de COMPETÊNCIA, ancorados no mês com DADOS (`monthBuckets`).
 *
 * É o dono único do recorte de 6 meses do Dashboard ("Média de receitas/despesas" e "Resultado
 * acumulado"). Antes a tela montava essa mesma janela com `new Date()`: com lançamentos de um
 * período anterior, as médias davam R$ 0,00 enquanto o gráfico — ancorado nos dados — mostrava os
 * valores. Dois retratos do mesmo histórico que não fechavam entre si.
 */
// ⚙️ [FIM: LIB - FINANCIALSERIES - MONTHLY TOTALS]
// ⚙️ [INÍCIO: LIB - FINANCIALSERIES - MONTHLY TOTALS]
export function monthlyTotals(transactions: Transaction[], count = 6): MonthlyTotals[] {
  return monthBuckets(transactions, count).map((bucket) => ({
    key: bucket.key,
    label: formatMonthLabel(bucket.key),
    receitas: bucket.income,
    despesas: bucket.expense,
    saldo: bucket.income - bucket.expense,
  }));
}

// ============ MODELOS MENSAIS ============
// ⚙️ [FIM: LIB - FINANCIALSERIES - MONTHLY TOTALS]

// ⚙️ [INÍCIO: LIB - FINANCIALSERIES - INCOME EXPENSE MODEL]
function incomeExpenseModel(context: ChartContext, buckets: MonthBucket[]): ChartModel {
  return {
    points: buckets.map((b) => ({
      label: b.label,
      fullLabel: formatMonthLabel(b.key),
      income: b.income,
      expense: b.expense,
      result: b.income - b.expense,
    })),
    series: [
      { key: 'income', label: INCOME_LABEL[context], color: CHART_COLORS.income, kind: 'bar' },
      { key: 'expense', label: EXPENSE_LABEL[context], color: CHART_COLORS.expense, kind: 'bar' },
    ],
    highlight: { key: 'result', label: 'Resultado' },
    tooltip: 'simple',
    empty: buckets.every((b) => b.income === 0 && b.expense === 0),
  };
}
// ⚙️ [FIM: LIB - FINANCIALSERIES - INCOME EXPENSE MODEL]

// ⚙️ [INÍCIO: LIB - FINANCIALSERIES - CUMULATIVE MODEL]
function cumulativeModel(context: ChartContext, buckets: MonthBucket[]): ChartModel {
  let income = 0;
  let expense = 0;
  const points = buckets.map((b) => {
    income += b.income;
    expense += b.expense;
    return {
      label: b.label,
      fullLabel: formatMonthLabel(b.key),
      cumulativeIncome: income,
      cumulativeExpense: expense,
      result: income - expense,
    };
  });

  return {
    points,
    series: [
      {
        key: 'cumulativeIncome',
        label: context === 'business' ? 'Receita acumulada' : 'Receitas acumuladas',
        color: CHART_COLORS.income,
        kind: 'line',
      },
      {
        key: 'cumulativeExpense',
        label: context === 'business' ? 'Custos acumulados' : 'Despesas acumuladas',
        color: CHART_COLORS.expense,
        kind: 'line',
      },
    ],
    highlight: { key: 'result', label: 'Resultado' },
    tooltip: 'simple',
    empty: income === 0 && expense === 0,
  };
}
// ⚙️ [FIM: LIB - FINANCIALSERIES - CUMULATIVE MODEL]

// ⚙️ [INÍCIO: LIB - FINANCIALSERIES - FIXED VARIABLE MODEL]
function fixedVariableModel(buckets: MonthBucket[]): ChartModel {
  return {
    points: buckets.map((b) => ({
      label: b.label,
      fullLabel: formatMonthLabel(b.key),
      fixed: b.fixed,
      variable: b.variable,
      total: b.fixed + b.variable,
    })),
    series: [
      { key: 'fixed', label: 'Fixos', color: CHART_COLORS.fixed, kind: 'line' },
      { key: 'variable', label: 'Variáveis', color: CHART_COLORS.variable, kind: 'line' },
    ],
    highlight: { key: 'total', label: 'Total' },
    tooltip: 'simple',
    empty: buckets.every((b) => b.fixed === 0 && b.variable === 0),
  };
}

/** Saldo/caixa mensal: saldo inicial + entradas − saídas = saldo final. */
// ⚙️ [FIM: LIB - FINANCIALSERIES - FIXED VARIABLE MODEL]
// ⚙️ [INÍCIO: LIB - FINANCIALSERIES - MONTHLY BALANCE MODEL]
function monthlyBalanceModel(
  context: ChartContext,
  buckets: MonthBucket[],
  openingBalance: number,
): ChartModel {
  let running = openingBalance;

  const points = buckets.map((b) => {
    const opening = running;
    // O saldo anda pelo CAIXA (o cartão não move a conta: ele sai no pagamento da fatura).
    running += b.cashIn - b.cashOut;
    return {
      label: b.label,
      fullLabel: formatMonthLabel(b.key),
      opening,
      inflow: b.cashIn,
      outflow: b.cashOut,
      closing: running,
      net: b.cashIn - b.cashOut,
    };
  });

  return {
    points,
    series: [{ key: 'closing', label: BALANCE_LABEL[context], color: CHART_COLORS.balance, kind: 'area' }],
    highlight: { key: 'net', label: 'Variação' },
    tooltip: 'cashflow',
    empty: buckets.every((b) => b.cashIn === 0 && b.cashOut === 0) && openingBalance === 0,
  };
}

// ============ SÉRIES DIÁRIAS (caixa / projeção) ============
// ⚙️ [FIM: LIB - FINANCIALSERIES - MONTHLY BALANCE MODEL]

// ⚙️ [INÍCIO: LIB - FINANCIALSERIES - CASH DAY]
export interface CashDay {
  date: string;
  label: string;
  realized: boolean;
  opening: number;
  inflow: number;
  outflow: number;
  closing: number;
}

/**
 * Percorre o caixa dia a dia: `caixa anterior + entradas − saídas = caixa atual`.
 * Realizado usa apenas o que já foi PAGO (é o que o saldo das contas reflete);
 * previsto usa pendentes/atrasados (vencidos caem no próximo dia).
 */
// ⚙️ [FIM: LIB - FINANCIALSERIES - CASH DAY]
// ⚙️ [INÍCIO: LIB - FINANCIALSERIES - WALK CASH SERIES]
function walkCashSeries(transactions: Transaction[], accounts: Account[], days: number, pastDays = 15): CashDay[] {
  const today = todayISO();
  const startDate = addDaysISO(today, -pastDays);

  const paidByDay = new Map<string, { inflow: number; outflow: number }>();
  const expectedByDay = new Map<string, { inflow: number; outflow: number }>();

  const bump = (
    map: Map<string, { inflow: number; outflow: number }>,
    date: string,
    type: Transaction['type'],
    amount: number,
  ): void => {
    const entry = map.get(date) ?? { inflow: 0, outflow: 0 };
    if (type === 'income') entry.inflow += amount;
    else entry.outflow += amount;
    map.set(date, entry);
  };

  transactions.forEach((t) => {
    // REALIZADO = `efeitoNoCaixa`: a compra de cartão devolve 0 (não é caixa — a conta é debitada
    // no pagamento da fatura) e a transferência também não altera o total.
    if (efeitoNoCaixa(t) !== 0) bump(paidByDay, t.date, t.type, t.amount);
    // PREVISTO = `ePrevisto` (pendente/atrasado SEM cartão); vencidos caem no próximo dia.
    else if (ePrevisto(t)) bump(expectedByDay, t.date > today ? t.date : addDaysISO(today, 1), t.type, t.amount);
  });

  const netInside = transactions.reduce(
    (sum, t) => (t.date >= startDate && t.date <= today ? sum + paidNet(t) : sum),
    0,
  );
  let running = totalBalance(accounts) - netInside;

  const out: CashDay[] = [];
  for (let i = -pastDays; i <= days; i += 1) {
    const date = addDaysISO(today, i);
    const realized = date <= today;
    const day = realized ? paidByDay.get(date) : expectedByDay.get(date);
    const inflow = day?.inflow ?? 0;
    const outflow = day?.outflow ?? 0;
    const opening = running;
    running = opening + inflow - outflow;
    out.push({ date, label: labelOfDay(date), realized, opening, inflow, outflow, closing: running });
  }
  return out;
}
// ⚙️ [FIM: LIB - FINANCIALSERIES - WALK CASH SERIES]

// ⚙️ [INÍCIO: LIB - FINANCIALSERIES - DAILY CASH MODEL]
function dailyCashModel(context: ChartContext, series: CashDay[]): ChartModel {
  return {
    points: series.map((d) => ({
      label: d.label,
      date: d.date,
      opening: d.opening,
      inflow: d.inflow,
      outflow: d.outflow,
      closing: d.closing,
    })),
    series: [{ key: 'closing', label: BALANCE_LABEL[context], color: CHART_COLORS.balance, kind: 'area' }],
    tooltip: 'cashflow',
    empty: series.every((d) => d.inflow === 0 && d.outflow === 0),
  };
}
// ⚙️ [FIM: LIB - FINANCIALSERIES - DAILY CASH MODEL]

// ⚙️ [INÍCIO: LIB - FINANCIALSERIES - PROJECTION MODEL]
function projectionModel(series: CashDay[]): ChartModel {
  const today = todayISO();

  return {
    points: series.map((d) => ({
      label: d.label,
      date: d.date,
      closing: d.closing,
      inflow: d.inflow,
      outflow: d.outflow,
      // Duas séries separadas: o realizado (contínuo) e o projetado (tracejado)
      realizado: d.realized ? d.closing : null,
      projetado: d.date >= today ? d.closing : null,
    })),
    series: [
      { key: 'realizado', label: 'Realizado', color: CHART_COLORS.balance, kind: 'line' },
      { key: 'projetado', label: 'Projeção', color: CHART_COLORS.projected, kind: 'line', dashed: true },
    ],
    tooltip: 'projection',
    markerLabel: labelOfDay(today),
    empty: series.every((d) => d.inflow === 0 && d.outflow === 0),
  };
}

// ============ CONSTRUTOR PÚBLICO ============

/** Monta o modelo do gráfico para a view e o contexto pedidos. */
// ⚙️ [FIM: LIB - FINANCIALSERIES - PROJECTION MODEL]
// ⚙️ [INÍCIO: LIB - FINANCIALSERIES - BUILD CHART MODEL]
export function buildChartModel(
  view: ChartView,
  context: ChartContext,
  input: FinancialSeriesInput,
): ChartModel {
  const months = input.months ?? 6;
  const transactions = input.transactions ?? [];

  if (view === 'projection' && context === 'business') {
    const serie = input.dailyPoints ?? walkCashSeries(transactions, input.accounts, input.days ?? 60);
    return projectionModel(serie);
  }

  if (view === 'balance' && context === 'business' && typeof input.days === 'number') {
    const serie = input.dailyPoints ?? walkCashSeries(transactions, input.accounts, input.days);
    return dailyCashModel(context, serie);
  }

  const buckets = input.buckets ?? monthBuckets(transactions, months);

  switch (view) {
    case 'cumulative':
      return cumulativeModel(context, buckets);
    case 'fixedVariable':
      return fixedVariableModel(buckets);
    case 'balance': {
      // Saldo INICIAL: do SERVIDOR quando disponível; senão desfaz o que já aconteceu no período.
      const periodStart = buckets[0] ? `${buckets[0].key}-01` : todayISO();
      const netInside = transactions.reduce((sum, t) => (t.date >= periodStart ? sum + paidNet(t) : sum), 0);
      const opening = input.openingBalance ?? (totalBalance(input.accounts) - netInside);
      return monthlyBalanceModel(context, buckets, opening);
    }
    case 'incomeExpense':
    default:
      return incomeExpenseModel(context, buckets);
  }
}
// ⚙️ [FIM: LIB - FINANCIALSERIES - BUILD CHART MODEL]


// ⚙️ [FIM: LIB - FINANCIALSERIES]

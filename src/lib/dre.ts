import type { Category, Transaction } from '../types/index.ts';

/**
 * DRE derivada dos lançamentos (§37) — nenhum valor fixo.
 *
 * Classificação usada (determinística e documentada):
 * - Receita Bruta ......... entradas do mês (exceto rendimentos financeiros)
 * - Deduções .............. despesas de categoria de IMPOSTO/TRIBUTO sobre a receita
 * - Custos ................ despesas VARIÁVEIS (custos diretos da operação)
 * - Despesas Operacionais . despesas FIXAS (estrutura)
 * - Resultado Financeiro .. entradas de categoria de investimento/rendimento
 *
 * Observação: "Impostos" está consolidado em "Deduções" (uma única linha) para não
 * contabilizar o mesmo tributo duas vezes.
 */

export interface DreLine {
  label: string;
  value: number;
  bold: boolean;
  indent: boolean;
  highlight: boolean;
  final: boolean;
}

/** Os mesmos números das linhas, em campos — evita ler valores pelo TEXTO do rótulo. */
export interface DreTotals {
  grossRevenue: number;
  deductions: number;
  netRevenue: number;
  costs: number;
  grossProfit: number;
  operatingExpenses: number;
  operatingResult: number;
  financialIncome: number;
  netResult: number;
}

export interface DreResult {
  month: string;
  lines: DreLine[];
  netResult: number;
  /** Falso quando não há nenhum lançamento no período (a tela mostra estado vazio). */
  hasData: boolean;
  totals: DreTotals;
}

const TAX_PATTERN = /imposto|tribut|\bdas\b|\bir\b|irrf|\biss\b|simples|inss|fgts|taxa/i;
const FINANCIAL_PATTERN = /investiment|rendiment|dividend|juros|aplica/i;

const categoryName = (categories: Category[], id: string): string =>
  categories.find((c) => c.id === id)?.name ?? '';

const isTax = (categories: Category[], t: Transaction): boolean =>
  TAX_PATTERN.test(categoryName(categories, t.categoryId));

const isFinancialIncome = (categories: Category[], t: Transaction): boolean =>
  FINANCIAL_PATTERN.test(categoryName(categories, t.categoryId));

/** Soma as despesas do mês conforme o predicado. */
const sumExpenses = (monthTx: Transaction[], predicate: (t: Transaction) => boolean): number =>
  monthTx.filter((t) => t.type === 'expense' && predicate(t)).reduce((s, t) => s + t.amount, 0);

/** Monta a DRE de um mês (`YYYY-MM`). */
export function buildDre(month: string, transactions: Transaction[], categories: Category[]): DreResult {
  const monthTx = transactions.filter((t) => t.date.startsWith(month));

  const financialIncome = monthTx
    .filter((t) => t.type === 'income' && isFinancialIncome(categories, t))
    .reduce((s, t) => s + t.amount, 0);

  const grossRevenue = monthTx
    .filter((t) => t.type === 'income' && !isFinancialIncome(categories, t))
    .reduce((s, t) => s + t.amount, 0);

  const deductions = sumExpenses(monthTx, (t) => isTax(categories, t));
  const costs = sumExpenses(monthTx, (t) => !isTax(categories, t) && !t.isFixed);
  const operatingExpenses = sumExpenses(monthTx, (t) => !isTax(categories, t) && t.isFixed);

  const netRevenue = grossRevenue - deductions;
  const grossProfit = netRevenue - costs;
  const operatingResult = grossProfit - operatingExpenses;
  const netResult = operatingResult + financialIncome;

  const totals: DreTotals = {
    grossRevenue,
    deductions,
    netRevenue,
    costs,
    grossProfit,
    operatingExpenses,
    operatingResult,
    financialIncome,
    netResult,
  };

  const lines: DreLine[] = [
    { label: 'Receita Bruta', value: grossRevenue, bold: true, indent: false, highlight: false, final: false },
    { label: '(-) Deduções e impostos', value: -deductions, bold: false, indent: true, highlight: false, final: false },
    { label: '= Receita Líquida', value: netRevenue, bold: true, indent: false, highlight: true, final: false },
    { label: '(-) Custos (variáveis)', value: -costs, bold: false, indent: true, highlight: false, final: false },
    { label: '= Lucro Bruto', value: grossProfit, bold: true, indent: false, highlight: true, final: false },
    { label: '(-) Despesas Operacionais (fixas)', value: -operatingExpenses, bold: false, indent: true, highlight: false, final: false },
    { label: '= Resultado Operacional', value: operatingResult, bold: true, indent: false, highlight: true, final: false },
    { label: '(+/-) Resultado Financeiro', value: financialIncome, bold: false, indent: true, highlight: false, final: false },
    { label: '= Resultado Líquido', value: netResult, bold: true, indent: false, highlight: true, final: true },
  ];

  return { month, lines, netResult, hasData: monthTx.length > 0, totals };
}

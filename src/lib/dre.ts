// ⚙️ [INÍCIO: LIB - DRE]
import type { Category, CostCenter, Transaction } from '../types/index.ts';
import { contaComoDespesa, contaComoReceita } from './financeRules.ts';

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

// ⚙️ [INÍCIO: LIB - DRE - DRE LINE]
export interface DreLine {
  label: string;
  value: number;
  bold: boolean;
  indent: boolean;
  highlight: boolean;
  final: boolean;
}

/** Os mesmos números das linhas, em campos — evita ler valores pelo TEXTO do rótulo. */
// ⚙️ [FIM: LIB - DRE - DRE LINE]
// ⚙️ [INÍCIO: LIB - DRE - DRE TOTALS]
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

/** Despesa do mês por centro de custo (§49) — visão GERENCIAL, fora do resultado. */
// ⚙️ [FIM: LIB - DRE - DRE TOTALS]
// ⚙️ [INÍCIO: LIB - DRE - DRE COST CENTER LINE]
export interface DreCostCenterLine {
  costCenterId: string;
  name: string;
  expenses: number;
}
// ⚙️ [FIM: LIB - DRE - DRE COST CENTER LINE]

// ⚙️ [INÍCIO: LIB - DRE - DRE RESULT]
export interface DreResult {
  month: string;
  lines: DreLine[];
  netResult: number;
  /** Falso quando não há nenhum lançamento no período (a tela mostra estado vazio). */
  hasData: boolean;
  totals: DreTotals;
  /**
   * Despesas do mês por centro de custo (§49), da maior para a menor.
   *
   * É visão GERENCIAL: **não** entra em nenhuma linha do resultado (o total continua sendo a
   * soma de todas as despesas) — serve para responder "onde o custo foi consumido".
   */
  costCenters: DreCostCenterLine[];
}

const TAX_PATTERN = /imposto|tribut|\bdas\b|\bir\b|irrf|\biss\b|simples|inss|fgts|taxa/i;
const FINANCIAL_PATTERN = /investiment|rendiment|dividend|juros|aplica/i;

/**
 * Texto que classifica a categoria na DRE: a **chave estável** (§48) + o nome.
 *
 * A chave vem primeiro porque ela não muda quando o usuário renomeia a categoria — sem ela,
 * renomear "Impostos" para algo sem a palavra "imposto" tirava a despesa de "Deduções" e
 * mexia no resultado apresentado. Categorias sem chave (criadas pelo usuário) continuam
 * classificando pelo nome, como antes.
 */
const categoryHint = (categories: Category[], id: string): string => {
  const category = categories.find((c) => c.id === id);
  if (!category) return '';
  return `${category.categoryKey ?? ''} ${category.name}`;
};

const isTax = (categories: Category[], t: Transaction): boolean =>
  TAX_PATTERN.test(categoryHint(categories, t.categoryId));

const isFinancialIncome = (categories: Category[], t: Transaction): boolean =>
  FINANCIAL_PATTERN.test(categoryHint(categories, t.categoryId));

/**
 * Soma as despesas do mês conforme o predicado.
 *
 * O filtro de STATUS não mora aqui: `contaComoDespesa` (contrato §3) decide o que é despesa —
 * paga ou compra de cartão (competência), nunca cancelada.
 */
const sumExpenses = (monthTx: Transaction[], predicate: (t: Transaction) => boolean): number =>
  monthTx.filter((t) => contaComoDespesa(t) && predicate(t)).reduce((s, t) => s + t.amount, 0);

/** Monta a DRE de um mês (`YYYY-MM`). */
// ⚙️ [FIM: LIB - DRE - DRE RESULT]
// ⚙️ [INÍCIO: LIB - DRE - BUILD DRE]
export function buildDre(
  month: string,
  transactions: Transaction[],
  categories: Category[],
  costCenters: CostCenter[] = [],
): DreResult {
  const monthTx = transactions.filter((t) => t.date.startsWith(month));

  const financialIncome = monthTx
    .filter((t) => contaComoReceita(t) && isFinancialIncome(categories, t))
    .reduce((s, t) => s + t.amount, 0);

  const grossRevenue = monthTx
    .filter((t) => contaComoReceita(t) && !isFinancialIncome(categories, t))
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
    // A DRE é uma tela da EMPRESA: aqui não existe "despesa", existe CUSTO (§48).
    { label: '(-) Custos Operacionais (fixos)', value: -operatingExpenses, bold: false, indent: true, highlight: false, final: false },
    { label: '= Resultado Operacional', value: operatingResult, bold: true, indent: false, highlight: true, final: false },
    { label: '(+/-) Resultado Financeiro', value: financialIncome, bold: false, indent: true, highlight: false, final: false },
    { label: '= Resultado Líquido', value: netResult, bold: true, indent: false, highlight: true, final: true },
  ];

  // ===== Rateio GERENCIAL das despesas por centro de custo (§49) =====
  // Não entra em nenhuma linha do resultado: o total das despesas continua o mesmo. Serve
  // para responder "onde o custo foi consumido". Lançamento SEM centro de custo fica fora.
  const porCentro = new Map<string, number>();
  for (const item of monthTx) {
    if (!contaComoDespesa(item) || !item.costCenterId) continue;
    porCentro.set(item.costCenterId, (porCentro.get(item.costCenterId) ?? 0) + item.amount);
  }
  const costCenterLines: DreCostCenterLine[] = [...porCentro.entries()]
    .map(([costCenterId, expenses]) => ({
      costCenterId,
      name: costCenters.find((c) => c.id === costCenterId)?.name ?? 'Centro removido',
      expenses,
    }))
    .sort((a, b) => b.expenses - a.expenses);

  return { month, lines, netResult, hasData: monthTx.length > 0, totals, costCenters: costCenterLines };
}
// ⚙️ [FIM: LIB - DRE - BUILD DRE]
// ⚙️ [FIM: LIB - DRE]

// ⚙️ [INÍCIO: LIB - REPORTSECTIONS]
import type { Category, CostCenter, Transaction, Workspace } from '../types/index.ts';
import { contaComoDespesa, contaComoReceita } from './financeRules.ts';
import { fixedExpensesTotal, totalByType } from './totals.ts';

/**
 * Configuração e agregações da seção de Relatórios.
 *
 * Cada painel expansível da `ReportsPage` tem um DONO ÚNICO de análise: a composição
 * mora só em "Categorias", o gráfico de saldo só em "Fluxo de Caixa", etc. Os números
 * aqui são DERIVADOS das transações — nada fixo, nada recalculado em paralelo às
 * fontes únicas (`financialSeries`, `installments`, `patrimony`, `creditCardStatements`).
 */

// ⚙️ [INÍCIO: LIB - REPORTSECTIONS - REPORT KIND]
export type ReportKind =
  | 'income'
  | 'expense'
  | 'categories'
  | 'cashflow'
  | 'cards'
  | 'patrimony'
  | 'installments'
  | 'custom';
// ⚙️ [FIM: LIB - REPORTSECTIONS - REPORT KIND]

// ⚙️ [INÍCIO: LIB - REPORTSECTIONS - REPORT SECTION]
export interface ReportSection {
  kind: ReportKind;
  title: string;
  icon: string;
  desc: string;
}

/**
 * Os 8 relatórios na ordem exibida. O título de saídas muda por ambiente
 * (Pessoal = Despesas; Empresa = Custos) — mesma regra do restante do app.
 */
// ⚙️ [FIM: LIB - REPORTSECTIONS - REPORT SECTION]
// ⚙️ [INÍCIO: LIB - REPORTSECTIONS - REPORT SECTIONS]
export function reportSections(context: Workspace['type']): ReportSection[] {
  const business = context === 'business';
  return [
    { kind: 'income', title: 'Receitas', icon: 'trendingUp', desc: 'Status e concentração das entradas' },
    { kind: 'expense', title: business ? 'Custos' : 'Despesas', icon: 'trendingDown', desc: 'Status e estrutura das saídas' },
    { kind: 'categories', title: 'Categorias', icon: 'chartColumn', desc: 'Composição por categoria' },
    { kind: 'cashflow', title: 'Fluxo de Caixa', icon: 'chartLine', desc: 'Liquidez e projeção de caixa' },
    { kind: 'cards', title: 'Cartões', icon: 'creditCard', desc: 'Exposição de crédito' },
    { kind: 'patrimony', title: 'Patrimônio', icon: 'landmark', desc: 'Riqueza líquida' },
    { kind: 'installments', title: 'Parcelamentos', icon: 'list', desc: 'Dívida futura' },
    { kind: 'custom', title: 'Personalizado', icon: 'settings', desc: 'Recorte sob demanda' },
  ];
}
// ⚙️ [FIM: LIB - REPORTSECTIONS - REPORT SECTIONS]

// ⚙️ [INÍCIO: LIB - REPORTSECTIONS - REPORT SECTION]
export function reportSection(context: Workspace['type'], kind: ReportKind): ReportSection {
  return reportSections(context).find((section) => section.kind === kind) ?? reportSections(context)[0];
}

/**
 * Quebra por situação de um tipo de lançamento (sem contar cancelados no total).
 *
 * É a visão de SITUAÇÃO do painel ("Recebido / A receber / Atrasado") — NÃO é o total do tipo nem
 * o previsto de caixa. O total do tipo pelo CONTRATO (§3) é `contaComoReceita`/`contaComoDespesa`;
 * o previsto de CAIXA é `ePrevisto` (`expectedTotals`, que exclui cartão). Aqui o `expected`
 * **inclui** compra de cartão pendente e nem sempre bate com o previsto de caixa.
 */
// ⚙️ [FIM: LIB - REPORTSECTIONS - REPORT SECTION]
// ⚙️ [INÍCIO: LIB - REPORTSECTIONS - STATUS BREAKDOWN]
export interface StatusBreakdown {
  paid: number;
  pending: number;
  overdue: number;
  cancelled: number;
  /** Soma da SITUAÇÃO = pago + a receber/pagar + atrasado (cancelados ficam de fora). */
  expected: number;
}
// ⚙️ [FIM: LIB - REPORTSECTIONS - STATUS BREAKDOWN]

// ⚙️ [INÍCIO: LIB - REPORTSECTIONS - STATUS BREAKDOWN]
export function statusBreakdown(
  transactions: Transaction[],
  type: Transaction['type'],
): StatusBreakdown {
  const acc: StatusBreakdown = { paid: 0, pending: 0, overdue: 0, cancelled: 0, expected: 0 };
  transactions
    .filter((t) => t.type === type)
    .forEach((t) => {
      acc[t.status] += t.amount;
    });
  acc.expected = acc.paid + acc.pending + acc.overdue;
  return acc;
}

/**
 * O lançamento entra no TIPO informado, pelo CONTRATO (§3) — e nunca é cancelado.
 *
 * Substitui o `t.status !== 'cancelled'` que cada agregação repetia: para despesa a compra de
 * cartão entra por competência (mesmo `pending`), e despesa pendente SEM cartão fica fora (é
 * previsto, não realizado); cancelado fica fora.
 */
const contaNoTipo = (t: Transaction, type: Transaction['type']): boolean =>
  type === 'income' ? contaComoReceita(t) : contaComoDespesa(t);

/** Um item de composição (categoria ou centro de custo) com valor, contagem e participação. */
// ⚙️ [FIM: LIB - REPORTSECTIONS - STATUS BREAKDOWN]
// ⚙️ [INÍCIO: LIB - REPORTSECTIONS - BREAKDOWN ITEM]
export interface BreakdownItem {
  id: string;
  name: string;
  value: number;
  count: number;
  /** Participação no total, em pontos percentuais (0–100). */
  share: number;
}
// ⚙️ [FIM: LIB - REPORTSECTIONS - BREAKDOWN ITEM]

// ⚙️ [INÍCIO: LIB - REPORTSECTIONS - TO BREAKDOWN]
function toBreakdown(
  totals: Map<string, { value: number; count: number }>,
  nameOf: (id: string) => string,
): BreakdownItem[] {
  const overall = Array.from(totals.values()).reduce((sum, item) => sum + item.value, 0);
  return Array.from(totals.entries())
    .map(([id, { value, count }]) => ({
      id,
      name: nameOf(id),
      value,
      count,
      share: overall > 0 ? (value / overall) * 100 : 0,
    }))
    .sort((a, b) => b.value - a.value);
}

/** Composição por categoria, do maior para o menor, pelo CONTRATO (§3). */
// ⚙️ [FIM: LIB - REPORTSECTIONS - TO BREAKDOWN]
// ⚙️ [INÍCIO: LIB - REPORTSECTIONS - CATEGORY BREAKDOWN]
export function categoryBreakdown(
  transactions: Transaction[],
  type: Transaction['type'],
  categories: Category[],
): BreakdownItem[] {
  const totals = new Map<string, { value: number; count: number }>();
  transactions
    .filter((t) => contaNoTipo(t, type))
    .forEach((t) => {
      const current = totals.get(t.categoryId) ?? { value: 0, count: 0 };
      totals.set(t.categoryId, { value: current.value + t.amount, count: current.count + 1 });
    });
  return toBreakdown(totals, (id) => categories.find((c) => c.id === id)?.name ?? 'Sem categoria');
}

/** Item de composição JÁ COM A COR da categoria (§P2/5A). */
// ⚙️ [FIM: LIB - REPORTSECTIONS - CATEGORY BREAKDOWN]
// ⚙️ [INÍCIO: LIB - REPORTSECTIONS - CATEGORY SERIES ITEM]
export interface CategorySeriesItem extends BreakdownItem {
  /** Cor cadastrada na categoria; ausente quando ela não tem cor própria. */
  color?: string;
}

/**
 * Composição por categoria + a COR cadastrada — é o que as roscas consomem.
 *
 * A cor tem UM dono: `Category.color` (Configurações → Categoria → Cor). Quando o usuário troca a
 * cor, a nova prevalece em TODAS as telas (Dashboard, Relatórios, Receitas, Orçamento) sem segunda
 * paleta para divergir. Sem cor cadastrada devolve `undefined` e o gráfico cai na paleta de fallback.
 */
// ⚙️ [FIM: LIB - REPORTSECTIONS - CATEGORY SERIES ITEM]
// ⚙️ [INÍCIO: LIB - REPORTSECTIONS - CATEGORY BREAKDOWN WITH COLOR]
export function categoryBreakdownWithColor(
  transactions: Transaction[],
  type: Transaction['type'],
  categories: Category[],
): CategorySeriesItem[] {
  return categoryBreakdown(transactions, type, categories).map((item) => ({
    ...item,
    color: categories.find((c) => c.id === item.id)?.color || undefined,
  }));
}

/** Estrutura das saídas: fixas × variáveis sobre a MESMA base (contrato, §5). */
// ⚙️ [FIM: LIB - REPORTSECTIONS - CATEGORY BREAKDOWN WITH COLOR]
// ⚙️ [INÍCIO: LIB - REPORTSECTIONS - EXPENSE STRUCTURE]
export interface ExpenseStructure {
  /** Total do tipo pelo contrato (`totalByType(..., 'expense')`) — base do numerador E do denominador. */
  total: number;
  fixed: number;
  variable: number;
  /** Participação das fixas no total, em pontos percentuais (0–100). */
  fixedShare: number;
}

/**
 * Fixas × Variáveis com base única (§5): o denominador é o total do tipo, não `statusBreakdown`
 * (que inclui status diferentes do contrato). Como `fixed ⊆ total`, a razão nunca passa de 100%.
 */
// ⚙️ [FIM: LIB - REPORTSECTIONS - EXPENSE STRUCTURE]
// ⚙️ [INÍCIO: LIB - REPORTSECTIONS - EXPENSE STRUCTURE]
export function expenseStructure(transactions: Transaction[]): ExpenseStructure {
  const total = totalByType(transactions, 'expense');
  const fixed = fixedExpensesTotal(transactions);
  return {
    total,
    fixed,
    variable: total - fixed,
    fixedShare: total > 0 ? (fixed / total) * 100 : 0,
  };
}

/** Uma linha de composição por categoria em um grupo de centro de custo. */
// ⚙️ [FIM: LIB - REPORTSECTIONS - EXPENSE STRUCTURE]
// ⚙️ [INÍCIO: LIB - REPORTSECTIONS - CENTER CATEGORY LINE]
export interface CenterCategoryLine {
  /** Id da categoria — a linha é chaveada por ID, então homônimas NÃO se misturam. */
  id: string;
  category: string;
  amount: number;
}

/** Estrutura de UM centro de custo: composição fixas × variáveis por categoria. */
// ⚙️ [FIM: LIB - REPORTSECTIONS - CENTER CATEGORY LINE]
// ⚙️ [INÍCIO: LIB - REPORTSECTIONS - COST CENTER STRUCTURE]
export interface CostCenterStructure {
  fixed: CenterCategoryLine[];
  variable: CenterCategoryLine[];
  fixedTotal: number;
  variableTotal: number;
  total: number;
}

/**
 * Estrutura de UM grupo de centro de custo (fixas × variáveis, por categoria), pelo CONTRATO (§3).
 *
 * O dono da composição é `categoryBreakdown`: cancelado e previsto SEM cartão ficam fora, e as
 * linhas são agrupadas por **ID**. Antes a tela de Centros de Custo somava tudo à mão — o cancelado
 * entrava no total e a categoria era chaveada por NOME, então duas categorias homônimas viravam uma
 * linha. Como `fixedTotal ⊆ total`, `variableTotal` nunca fica negativo.
 */
// ⚙️ [FIM: LIB - REPORTSECTIONS - COST CENTER STRUCTURE]
// ⚙️ [INÍCIO: LIB - REPORTSECTIONS - COST CENTER STRUCTURE]
export function costCenterStructure(
  transactions: Transaction[],
  categories: Category[],
): CostCenterStructure {
  const toLines = (items: Transaction[]): CenterCategoryLine[] =>
    categoryBreakdown(items, 'expense', categories).map((item) => ({
      id: item.id,
      category: item.name,
      amount: item.value,
    }));

  const fixedTotal = fixedExpensesTotal(transactions);
  const total = totalByType(transactions, 'expense');

  return {
    fixed: toLines(transactions.filter((t) => t.isFixed)),
    variable: toLines(transactions.filter((t) => !t.isFixed)),
    fixedTotal,
    variableTotal: total - fixedTotal,
    total,
  };
}

/** Composição por centro de custo (dimensão gerencial do ambiente Empresa). */
// ⚙️ [FIM: LIB - REPORTSECTIONS - COST CENTER STRUCTURE]
// ⚙️ [INÍCIO: LIB - REPORTSECTIONS - COST CENTER BREAKDOWN]
export function costCenterBreakdown(
  transactions: Transaction[],
  type: Transaction['type'],
  costCenters: CostCenter[],
): BreakdownItem[] {
  const totals = new Map<string, { value: number; count: number }>();
  transactions
    .filter((t) => contaNoTipo(t, type))
    .forEach((t) => {
      const key = t.costCenterId ?? '__sem__';
      const current = totals.get(key) ?? { value: 0, count: 0 };
      totals.set(key, { value: current.value + t.amount, count: current.count + 1 });
    });
  return toBreakdown(totals, (id) =>
    id === '__sem__' ? 'Sem centro de custo' : costCenters.find((c) => c.id === id)?.name ?? 'Sem centro de custo',
  );
}

/** Ticket médio dos lançamentos do tipo informado, pelo CONTRATO (§3). */
// ⚙️ [FIM: LIB - REPORTSECTIONS - COST CENTER BREAKDOWN]
// ⚙️ [INÍCIO: LIB - REPORTSECTIONS - AVERAGE TICKET]
export function averageTicket(transactions: Transaction[], type: Transaction['type']): number {
  const scope = transactions.filter((t) => contaNoTipo(t, type));
  if (scope.length === 0) return 0;
  return scope.reduce((sum, t) => sum + t.amount, 0) / scope.length;
}

const monthKey = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

/**
 * Variação % do mês corrente contra o mês anterior para o tipo informado.
 * Sem base de comparação (mês anterior zerado) devolve `0` — nunca `Infinity`.
 */
// ⚙️ [FIM: LIB - REPORTSECTIONS - AVERAGE TICKET]
// ⚙️ [INÍCIO: LIB - REPORTSECTIONS - MONTH OVER MONTH VARIATION]
export function monthOverMonthVariation(
  transactions: Transaction[],
  type: Transaction['type'],
  reference: Date = new Date(),
): number {
  const current = monthKey(reference);
  const previous = monthKey(new Date(reference.getFullYear(), reference.getMonth() - 1, 1));
  const sumOf = (key: string): number =>
    transactions
      .filter((t) => contaNoTipo(t, type) && t.date.startsWith(key))
      .reduce((sum, t) => sum + t.amount, 0);
  const before = sumOf(previous);
  if (before === 0) return 0;
  return ((sumOf(current) - before) / before) * 100;
}

/** Percentual de uso (0–100) de um limite; sem limite informado devolve `0`. */
// ⚙️ [FIM: LIB - REPORTSECTIONS - MONTH OVER MONTH VARIATION]
// ⚙️ [INÍCIO: LIB - REPORTSECTIONS - USAGE SHARE]
export function usageShare(used: number, limit: number): number {
  if (limit <= 0) return 0;
  return Math.min((used / limit) * 100, 100);
}
// ⚙️ [FIM: LIB - REPORTSECTIONS - USAGE SHARE]

// ⚙️ [FIM: LIB - REPORTSECTIONS]

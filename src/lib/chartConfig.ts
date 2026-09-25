// ⚙️ [INÍCIO: LIB - CHARTCONFIG]
import type { Workspace } from '../types/index.ts';

/**
 * Configuração do gráfico universal (`FinancialTimeSeriesChart`).
 * Pessoal e Empresa usam O MESMO componente — muda apenas o contexto: views,
 * rótulos e cores. Nada de dois componentes com a mesma responsabilidade.
 */

// ⚙️ [INÍCIO: LIB - CHARTCONFIG - CHART CONTEXT]
export type ChartContext = Workspace['type'];
// ⚙️ [FIM: LIB - CHARTCONFIG - CHART CONTEXT]

// ⚙️ [INÍCIO: LIB - CHARTCONFIG - CHART VIEW]
export type ChartView = 'incomeExpense' | 'balance' | 'cumulative' | 'projection' | 'fixedVariable';
// ⚙️ [FIM: LIB - CHARTCONFIG - CHART VIEW]

// ⚙️ [INÍCIO: LIB - CHARTCONFIG - CHART VIEW OPTION]
export interface ChartViewOption {
  value: ChartView;
  label: string;
}

export const CHART_VIEWS: Record<ChartContext, ChartViewOption[]> = {
  personal: [
    { value: 'incomeExpense', label: 'Receita × Despesa' },
    { value: 'balance', label: 'Saldo' },
    { value: 'cumulative', label: 'Acumulado' },
  ],
  business: [
    { value: 'incomeExpense', label: 'Receita × Custos' },
    { value: 'balance', label: 'Fluxo de Caixa' },
    { value: 'cumulative', label: 'Acumulado' },
    { value: 'projection', label: 'Projeção' },
    { value: 'fixedVariable', label: 'Fixos × Variáveis' },
  ],
};

/** View padrão de cada ambiente. */
export const DEFAULT_CHART_VIEW: Record<ChartContext, ChartView> = {
  personal: 'incomeExpense',
  business: 'incomeExpense',
};

export const CHART_COLORS = {
  income: '#22c55e',
  expense: '#ef4444',
  balance: '#8b5cf6',
  projected: '#94a3b8',
  fixed: '#6366f1',
  variable: '#f59e0b',
} as const;

export const INCOME_LABEL: Record<ChartContext, string> = {
  personal: 'Receitas',
  business: 'Receita',
};

export const EXPENSE_LABEL: Record<ChartContext, string> = {
  personal: 'Despesas',
  business: 'Custos',
};

export const BALANCE_LABEL: Record<ChartContext, string> = {
  personal: 'Saldo',
  business: 'Caixa',
};

export const chartTitle = (context: ChartContext): string =>
  context === 'business' ? 'Fluxo Financeiro' : 'Evolução Financeira';
// ⚙️ [FIM: LIB - CHARTCONFIG - CHART VIEW OPTION]
// ⚙️ [FIM: LIB - CHARTCONFIG]

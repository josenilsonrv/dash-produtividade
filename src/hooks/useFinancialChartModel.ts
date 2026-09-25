// 🔄 [INÍCIO: HOOK - USEFINANCIALCHARTMODEL]
import { useMemo } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { buildChartModel } from '../lib/financialSeries.ts';
import type { ChartModel } from '../lib/financialSeries.ts';
import type { ChartContext, ChartView } from '../lib/chartConfig.ts';

export interface FinancialChartModelOptions {
  /** Horizonte diário (Fluxo de Caixa / Projeção). */
  days?: number;
  /** Nº de meses nas views mensais (padrão 6). */
  months?: number;
}

/**
 * Deriva o modelo do gráfico a partir dos dados do workspace ativo.
 * Os componentes não calculam nada — só renderizam (§54).
 */
export function useFinancialChartModel(
  context: ChartContext,
  view: ChartView,
  options: FinancialChartModelOptions = {},
): ChartModel {
  const { transactions, accounts } = useApp();
  const { days, months } = options;

  return useMemo(
    () => buildChartModel(view, context, { transactions, accounts, context, days, months }),
    [view, context, transactions, accounts, days, months],
  );
}
// 🔄 [FIM: HOOK - USEFINANCIALCHARTMODEL]

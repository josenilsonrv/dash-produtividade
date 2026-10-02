// 🔄 [INÍCIO: HOOK - USEFINANCIALCHARTMODEL]
import { useMemo } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { useConsultaFatiada } from '../services/queries.ts';
import type { SeriesMensal } from '../services/analytics.ts';
import { buildChartModel } from '../lib/financialSeries.ts';
import type { CashDay, ChartModel } from '../lib/financialSeries.ts';
import type { ChartContext, ChartView } from '../lib/chartConfig.ts';

// 🔄 [INÍCIO: USEFINANCIALCHARTMODEL - FINANCIAL CHART MODEL OPTIONS]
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
// 🔄 [FIM: USEFINANCIALCHARTMODEL - FINANCIAL CHART MODEL OPTIONS]
// 🔄 [INÍCIO: USEFINANCIALCHARTMODEL - USE FINANCIAL CHART MODEL]
/**
 * Os NÚMEROS das séries vêm do SERVIDOR (§6 da fase 3): `buildChartModel` monta o MODELO (labels/
 * cores/séries) a partir de `GET /api/analytics/series/monthly` (buckets + saldo de abertura) e
 * `.../series/daily` (caixa dia a dia). O hook NÃO lê mais a coleção de `transactions` — e as séries
 * são invalidadas junto com `transactions` (`invalidarFatia`), então uma escrita atualiza o gráfico.
 */
export function useFinancialChartModel(
  context: ChartContext,
  view: ChartView,
  options: FinancialChartModelOptions = {},
): ChartModel {
  const { accounts } = useApp();
  const { days, months } = options;

  // A view DIÁRIA (projeção/fluxo da Empresa) usa a série de dias; as demais, os buckets mensais.
  const usaDiario =
    context === 'business' && (view === 'projection' || (view === 'balance' && typeof days === 'number'));

  const { dados: mensal } = useConsultaFatiada<SeriesMensal>('analytics/series/monthly', {
    count: months ?? 6,
  });
  const { dados: diario } = useConsultaFatiada<{ points: CashDay[] }>(
    'analytics/series/daily',
    { days: days ?? 60 },
    usaDiario,
  );

  return useMemo(
    () =>
      buildChartModel(view, context, {
        accounts,
        context,
        months,
        days,
        buckets: mensal?.buckets,
        openingBalance: mensal?.openingBalance,
        dailyPoints: diario?.points,
      }),
    [view, context, accounts, months, days, mensal, diario],
  );
}
// 🔄 [FIM: USEFINANCIALCHARTMODEL - USE FINANCIAL CHART MODEL]
// 🔄 [FIM: HOOK - USEFINANCIALCHARTMODEL]

// 🎨 [INÍCIO: COMPONENTE - FINANCIALTIMESERIESCHART]
import { memo, useState } from 'react';
import { Area, Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card } from '../ui/Card.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { SegmentedControl } from '../ui/SegmentedControl.tsx';
import { FinancialChartTooltip } from './FinancialChartTooltip.tsx';
import { FinancialChartLegend } from './FinancialChartLegend.tsx';
import { useFinancialChartModel } from '../../hooks/useFinancialChartModel.ts';
import { CHART_VIEWS, DEFAULT_CHART_VIEW, chartTitle } from '../../lib/chartConfig.ts';
import type { ChartContext, ChartView } from '../../lib/chartConfig.ts';
import type { ChartModel } from '../../lib/financialSeries.ts';
import { formatCurrency } from '../../lib/format.ts';

// 🎨 [INÍCIO: COMPONENTE - FINANCIALTIMESERIESCHART - FINANCIAL TIME SERIES CHART PROPS]
export interface FinancialTimeSeriesChartProps {
  /** Ambiente ativo: define as visualizações disponíveis e os cálculos. */
  context: ChartContext;
  /** Modelo pronto (opcional). Sem ele, o componente deriva das transações do workspace. */
  model?: ChartModel;
  /** View controlada externamente (opcional). */
  view?: ChartView;
  /** View inicial do seletor interno (o usuário pode trocar). */
  initialView?: ChartView;
  onViewChange?: (view: ChartView) => void;
  /** Horizonte diário para Fluxo de Caixa / Projeção. */
  days?: number;
  /** Nº de meses nas views mensais. */
  months?: number;
  title?: string;
  height?: number;
}

const yTickFormatter = (value: number): string =>
  Math.abs(value) >= 1000 ? `${(value / 1000).toFixed(0)}k` : String(value);

/**
 * Gráfico financeiro universal do FinControl.
 *
 * Um único componente serve Pessoal e Empresa — muda apenas o `context` (views, dados,
 * rótulos e cores). Grid horizontal, linhas finas, sem pontos permanentes, tooltip e
 * legenda próprios: a aparência é idêntica nos dois modos.
 */
// 🎨 [FIM: COMPONENTE - FINANCIALTIMESERIESCHART - FINANCIAL TIME SERIES CHART PROPS]
// 🎨 [INÍCIO: COMPONENTE - FINANCIALTIMESERIESCHART - FINANCIAL TIME SERIES CHART]
const FinancialTimeSeriesChartBase: React.FC<FinancialTimeSeriesChartProps> = ({
  context,
  model: modelProp,
  view: viewProp,
  initialView,
  onViewChange,
  days,
  months,
  title,
  height = 300,
}) => {
  const views = CHART_VIEWS[context];
  const [internalView, setInternalView] = useState<ChartView>(
    viewProp ?? initialView ?? DEFAULT_CHART_VIEW[context],
  );
  const view = viewProp ?? internalView;

  const derived = useFinancialChartModel(context, view, { days, months });
  const model = modelProp ?? derived;

  const setView = (next: ChartView) => {
    setInternalView(next);
    onViewChange?.(next);
  };

  // Com muitos pontos (escala diária) mostra só alguns rótulos no eixo.
  const tickInterval = model.points.length > 15 ? Math.ceil(model.points.length / 10) : 0;

  return (
    <Card className="p-5">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 mb-4">
        <h3 className="font-semibold text-gray-900 dark:text-white">{title ?? chartTitle(context)}</h3>
        {views.length > 1 && (
          <div className="overflow-x-auto">
            <SegmentedControl
              ariaLabel="Visualizações do gráfico"
              options={views}
              value={view}
              onChange={setView}
              size="sm"
              className="min-w-max"
            />
          </div>
        )}
      </div>

      {model.empty ? (
        <EmptyState
          icon="chartLine"
          title="Nenhuma movimentação neste período."
          description="Os dados aparecem aqui conforme os lançamentos forem registrados."
        />
      ) : (
        <>
          <ResponsiveContainer width="100%" height={height}>
            <ComposedChart data={model.points} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11 }}
                stroke="var(--chart-axis)"
                tickLine={false}
                axisLine={false}
                interval={tickInterval}
                dy={6}
              />
              <YAxis
                tick={{ fontSize: 11 }}
                stroke="var(--chart-axis)"
                tickLine={false}
                axisLine={false}
                tickFormatter={yTickFormatter}
                width={46}
              />
              <Tooltip
                cursor={{ stroke: 'var(--chart-axis)', strokeDasharray: '3 3', strokeOpacity: 0.4 }}
                content={<FinancialChartTooltip model={model} formatValue={formatCurrency} />}
              />

              {model.markerLabel && (
                <ReferenceLine
                  x={model.markerLabel}
                  stroke="var(--chart-axis)"
                  strokeDasharray="4 4"
                  label={{ value: 'HOJE', position: 'insideTopRight', fontSize: 10, fill: 'var(--chart-axis)' }}
                />
              )}

              {model.series.map((s) =>
                s.kind === 'bar' ? (
                  <Bar key={s.key} dataKey={s.key} name={s.label} fill={s.color} radius={[6, 6, 0, 0]} maxBarSize={26} />
                ) : s.kind === 'area' ? (
                  <Area
                    key={s.key}
                    type="monotone"
                    dataKey={s.key}
                    name={s.label}
                    stroke={s.color}
                    strokeWidth={2}
                    fill={s.color}
                    fillOpacity={0.12}
                    dot={false}
                    activeDot={{ r: 4 }}
                    connectNulls={false}
                  />
                ) : (
                  <Line
                    key={s.key}
                    type="monotone"
                    dataKey={s.key}
                    name={s.label}
                    stroke={s.color}
                    strokeWidth={2}
                    strokeDasharray={s.dashed ? '5 5' : undefined}
                    dot={false}
                    activeDot={{ r: 4 }}
                    connectNulls={false}
                  />
                ),
              )}
            </ComposedChart>
          </ResponsiveContainer>

          <FinancialChartLegend model={model} formatValue={formatCurrency} />
        </>
      )}
    </Card>
  );
};

/*
 * `memo` (Fase 4 de performance): o Recharts remonta/recalcula o layout do gráfico a cada render.
 * Com o modelo estável (`useFinancialChartModel` memoriza), o `memo` evita esse trabalho quando o
 * componente só é re-renderizado "de tabela" pela árvore.
 */
export const FinancialTimeSeriesChart = memo(FinancialTimeSeriesChartBase);
// 🎨 [FIM: COMPONENTE - FINANCIALTIMESERIESCHART - FINANCIAL TIME SERIES CHART]
// 🎨 [FIM: COMPONENTE - FINANCIALTIMESERIESCHART]

// 🎨 [INÍCIO: COMPONENTE - FINANCIALDONUTCHART]
import { memo } from 'react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { Card } from '../ui/Card.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { formatCurrency } from '../../lib/format.ts';

// 🎨 [INÍCIO: COMPONENTE - FINANCIALDONUTCHART - DONUT DATUM]
export interface DonutDatum {
  name: string;
  value: number;
  /** Cor específica do item; sem ela, usa a paleta do tema. */
  color?: string;
}
// 🎨 [FIM: COMPONENTE - FINANCIALDONUTCHART - DONUT DATUM]

// 🎨 [INÍCIO: COMPONENTE - FINANCIALDONUTCHART - FINANCIAL DONUT CHART PROPS]
export interface FinancialDonutChartProps {
  data: DonutDatum[];
  title?: string;
  formatValue?: (value: number) => string;
  height?: number;
  /** Quantos itens listar na legenda (o restante é agrupado). */
  legendLimit?: number;
  emptyMessage?: string;
}

/** Paleta única dos gráficos de distribuição — usada só como FALLBACK (categoria sem cor). */
export const DONUT_COLORS = [
  '#6366f1', '#22c55e', '#f59e0b', '#ef4444', '#0ea5e9',
  '#ec4899', '#14b8a6', '#f97316', '#8b5cf6', '#64748b',
];

/** Cor neutra do agrupamento "Outros" — não compete com as cores das categorias. */
export const OUTROS_COLOR = '#64748b';

/**
 * Itens EXIBIDOS na rosca: o excedente do `legendLimit` vira "Outros" (§6A).
 *
 * Antes o `slice(0, legendLimit)` fazia as categorias além da 8ª DESAPARECEREM — a composição
 * exibida não somava o total. Agora a soma é preservada: o que não cabe na legenda entra em
 * "Outros", com cor neutra e sempre como último item. Com `legendLimit = 0` tudo vira "Outros".
 */
// 🎨 [FIM: COMPONENTE - FINANCIALDONUTCHART - FINANCIAL DONUT CHART PROPS]
// 🎨 [INÍCIO: COMPONENTE - FINANCIALDONUTCHART - VISIBLE DONUT DATA]
export function visibleDonutData(data: DonutDatum[], legendLimit: number): DonutDatum[] {
  const positives = data.filter((d) => d.value > 0);
  if (positives.length <= legendLimit) return positives;
  const visible = positives.slice(0, legendLimit);
  const rest = positives.slice(legendLimit);
  return [
    ...visible,
    { name: 'Outros', value: rest.reduce((sum, d) => sum + d.value, 0), color: OUTROS_COLOR },
  ];
}

/**
 * Gráfico de distribuição (rosca) do FinControl — mesma aparência em qualquer tela.
 * Substitui as pizzas legadas e reaproveita os tokens de tema dos demais gráficos.
 */
// 🎨 [FIM: COMPONENTE - FINANCIALDONUTCHART - VISIBLE DONUT DATA]
// 🎨 [INÍCIO: COMPONENTE - FINANCIALDONUTCHART - FINANCIAL DONUT CHART]
const FinancialDonutChartBase: React.FC<FinancialDonutChartProps> = ({
  data,
  title,
  formatValue = formatCurrency,
  height = 250,
  legendLimit = 8,
  emptyMessage = 'Nenhum dado no período.',
}) => {
  const shown = visibleDonutData(data, legendLimit);

  return (
    <Card className="p-5 lg:p-6">
      {title && <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-5">{title}</h3>}

      {shown.length === 0 ? (
        <EmptyState icon="chartPie" title={emptyMessage} />
      ) : (
        <div className="flex flex-col lg:flex-row items-center gap-6 lg:gap-10">
          <div className="w-full lg:w-2/5">
            <ResponsiveContainer width="100%" height={height}>
              <PieChart>
                <Pie
                  data={shown}
                  cx="50%"
                  cy="50%"
                  innerRadius={height * 0.3}
                  outerRadius={height * 0.48}
                  paddingAngle={2}
                  dataKey="value"
                >
                  {shown.map((item, index) => (
                    <Cell key={`${item.name}-${index}`} fill={item.color || DONUT_COLORS[index % DONUT_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(value): string => formatValue(Number(value))}
                  contentStyle={{
                    borderRadius: '12px',
                    border: '1px solid var(--chart-tooltip-border)',
                    backgroundColor: 'var(--chart-tooltip-bg)',
                    color: 'var(--chart-tooltip-fg)',
                    boxShadow: '0 12px 30px -12px rgba(0,0,0,0.4)',
                  }}
                  labelStyle={{ color: 'var(--chart-tooltip-fg)' }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>

          <div className="flex-1 w-full grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-3">
            {shown.map((item, index) => (
              <div key={`${item.name}-${index}`} className="flex items-center justify-between gap-3 text-sm">
                <div className="flex items-center gap-2 min-w-0">
                  <div
                    className="w-3 h-3 rounded-full flex-shrink-0"
                    style={{ backgroundColor: item.color || DONUT_COLORS[index % DONUT_COLORS.length] }}
                  />
                  <span className="text-gray-600 dark:text-gray-300 truncate">{item.name}</span>
                </div>
                <span className="font-medium text-gray-900 dark:text-white whitespace-nowrap">
                  {formatValue(item.value)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
};

/** `memo` (Fase 4 de performance): evita o recálculo do Recharts em re-renders "de tabela". */
export const FinancialDonutChart = memo(FinancialDonutChartBase);
// 🎨 [FIM: COMPONENTE - FINANCIALDONUTCHART - FINANCIAL DONUT CHART]
// 🎨 [FIM: COMPONENTE - FINANCIALDONUTCHART]

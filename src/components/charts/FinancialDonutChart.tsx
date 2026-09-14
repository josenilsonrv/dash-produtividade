import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { Card } from '../ui/Card.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { formatCurrency } from '../../lib/format.ts';

export interface DonutDatum {
  name: string;
  value: number;
  /** Cor específica do item; sem ela, usa a paleta do tema. */
  color?: string;
}

export interface FinancialDonutChartProps {
  data: DonutDatum[];
  title?: string;
  formatValue?: (value: number) => string;
  height?: number;
  /** Quantos itens listar na legenda (o restante é agrupado). */
  legendLimit?: number;
  emptyMessage?: string;
}

/** Paleta única dos gráficos de distribuição. */
export const DONUT_COLORS = [
  '#6366f1', '#22c55e', '#f59e0b', '#ef4444', '#0ea5e9',
  '#ec4899', '#14b8a6', '#f97316', '#8b5cf6', '#64748b',
];

/**
 * Gráfico de distribuição (rosca) do FinControl — mesma aparência em qualquer tela.
 * Substitui as pizzas legadas e reaproveita os tokens de tema dos demais gráficos.
 */
export const FinancialDonutChart: React.FC<FinancialDonutChartProps> = ({
  data,
  title,
  formatValue = formatCurrency,
  height = 250,
  legendLimit = 8,
  emptyMessage = 'Nenhum dado no período.',
}) => {
  const visible = data.filter((d) => d.value > 0).slice(0, legendLimit);

  return (
    <Card className="p-5 lg:p-6">
      {title && <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-5">{title}</h3>}

      {visible.length === 0 ? (
        <EmptyState icon="chartPie" title={emptyMessage} />
      ) : (
        <div className="flex flex-col lg:flex-row items-center gap-6 lg:gap-10">
          <div className="w-full lg:w-2/5">
            <ResponsiveContainer width="100%" height={height}>
              <PieChart>
                <Pie
                  data={visible}
                  cx="50%"
                  cy="50%"
                  innerRadius={height * 0.3}
                  outerRadius={height * 0.48}
                  paddingAngle={2}
                  dataKey="value"
                >
                  {visible.map((item, index) => (
                    <Cell key={item.name} fill={item.color ?? DONUT_COLORS[index % DONUT_COLORS.length]} />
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
            {visible.map((item, index) => (
              <div key={item.name} className="flex items-center justify-between gap-3 text-sm">
                <div className="flex items-center gap-2 min-w-0">
                  <div
                    className="w-3 h-3 rounded-full flex-shrink-0"
                    style={{ backgroundColor: item.color ?? DONUT_COLORS[index % DONUT_COLORS.length] }}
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

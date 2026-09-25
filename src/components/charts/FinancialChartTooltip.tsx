// 🎨 [INÍCIO: COMPONENTE - FINANCIALCHARTTOOLTIP]
import type { ChartModel, ChartPoint } from '../../lib/financialSeries.ts';

// 🎨 [INÍCIO: COMPONENTE - FINANCIALCHARTTOOLTIP - TOOLTIP PAYLOAD ITEM]
interface TooltipPayloadItem {
  payload?: ChartPoint;
}
// 🎨 [FIM: COMPONENTE - FINANCIALCHARTTOOLTIP - TOOLTIP PAYLOAD ITEM]

// 🎨 [INÍCIO: COMPONENTE - FINANCIALCHARTTOOLTIP - FINANCIAL CHART TOOLTIP PROPS]
export interface FinancialChartTooltipProps {
  model: ChartModel;
  formatValue: (value: number) => string;
  /** Injetados pelo Recharts. */
  active?: boolean;
  payload?: TooltipPayloadItem[];
  label?: string | number;
}

const longDate = (iso: string): string =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' });

const headerOf = (point: ChartPoint, fallback: string | number | undefined): string => {
  if (typeof point.date === 'string') return longDate(point.date);
  if (typeof point.fullLabel === 'string') return point.fullLabel;
  return String(fallback ?? '');
};

/**
 * Tooltip único do FinControl — mesma aparência no Pessoal e na Empresa.
 * As linhas mudam conforme o tipo de view (`simple`, `cashflow`, `projection`).
 */
// 🎨 [FIM: COMPONENTE - FINANCIALCHARTTOOLTIP - FINANCIAL CHART TOOLTIP PROPS]
// 🎨 [INÍCIO: COMPONENTE - FINANCIALCHARTTOOLTIP - FINANCIAL CHART TOOLTIP]
export const FinancialChartTooltip: React.FC<FinancialChartTooltipProps> = ({
  model,
  formatValue,
  active,
  payload,
  label,
}) => {
  if (!active || !payload || payload.length === 0) return null;

  const point = payload[0]?.payload;
  if (!point) return null;

  const rows: { label: string; value: number; color?: string }[] = [];

  if (model.tooltip === 'cashflow') {
    rows.push({ label: 'Caixa inicial', value: Number(point.opening ?? 0) });
    rows.push({ label: 'Entradas', value: Number(point.inflow ?? 0) });
    rows.push({ label: 'Saídas', value: Number(point.outflow ?? 0) });
  } else if (model.tooltip === 'projection') {
    const projected = point.realizado === null || point.realizado === undefined;
    rows.push({ label: projected ? 'Caixa projetado' : 'Caixa', value: Number(point.closing ?? 0) });
    rows.push({ label: projected ? 'A receber' : 'Entradas', value: Number(point.inflow ?? 0) });
    rows.push({ label: projected ? 'Saídas previstas' : 'Saídas', value: Number(point.outflow ?? 0) });
  } else {
    model.series.forEach((s) => {
      const raw = point[s.key];
      if (typeof raw === 'number') rows.push({ label: s.label, value: raw, color: s.color });
    });
  }

  const highlight = model.highlight;
  const highlightRaw = highlight ? point[highlight.key] : undefined;
  const highlightValue = typeof highlightRaw === 'number' ? highlightRaw : null;

  return (
    <div className="rounded-xl border border-[var(--chart-tooltip-border)] bg-[var(--chart-tooltip-bg)] px-3 py-2.5 shadow-pop min-w-[190px]">
      <p className="text-xs font-medium text-gray-500 dark:text-gray-400 mb-2">{headerOf(point, label)}</p>

      <div className="space-y-1">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center justify-between gap-4 text-xs">
            <span className="inline-flex items-center gap-1.5 text-gray-500 dark:text-gray-400">
              {row.color && <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: row.color }} />}
              {row.label}
            </span>
            <span className="font-medium text-[var(--chart-tooltip-fg)] whitespace-nowrap">{formatValue(row.value)}</span>
          </div>
        ))}
      </div>

      {highlight && highlightValue !== null && (
        <div className="mt-2 pt-2 border-t border-[var(--chart-tooltip-border)] flex items-center justify-between gap-4 text-xs">
          <span className="text-gray-500 dark:text-gray-400">{highlight.label}</span>
          <span
            className={`font-semibold whitespace-nowrap ${
              highlightValue >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'
            }`}
          >
            {highlightValue >= 0 ? '+' : ''}
            {formatValue(highlightValue)}
          </span>
        </div>
      )}
    </div>
  );
};
// 🎨 [FIM: COMPONENTE - FINANCIALCHARTTOOLTIP - FINANCIAL CHART TOOLTIP]
// 🎨 [FIM: COMPONENTE - FINANCIALCHARTTOOLTIP]

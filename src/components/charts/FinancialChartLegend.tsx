// 🎨 [INÍCIO: COMPONENTE - FINANCIALCHARTLEGEND]
import type { ChartModel } from '../../lib/financialSeries.ts';

// 🎨 [INÍCIO: COMPONENTE - FINANCIALCHARTLEGEND - FINANCIAL CHART LEGEND PROPS]
export interface FinancialChartLegendProps {
  model: ChartModel;
  formatValue: (value: number) => string;
}

/**
 * Legenda única: séries à esquerda e o resumo (Resultado) à direita.
 * Idêntica no Pessoal e na Empresa — só o texto do resumo/cálculo muda.
 */
// 🎨 [FIM: COMPONENTE - FINANCIALCHARTLEGEND - FINANCIAL CHART LEGEND PROPS]
// 🎨 [INÍCIO: COMPONENTE - FINANCIALCHARTLEGEND - FINANCIAL CHART LEGEND]
export const FinancialChartLegend: React.FC<FinancialChartLegendProps> = ({ model, formatValue }) => {
  const last = model.points[model.points.length - 1];
  const highlight = model.highlight;
  const raw = highlight && last ? last[highlight.key] : undefined;
  const highlightValue = typeof raw === 'number' ? raw : null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 mt-3">
      <div className="flex flex-wrap items-center gap-4">
        {model.series.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
            <span
              className="w-4 h-0.5 rounded-full flex-shrink-0"
              style={
                s.dashed
                  ? {
                      backgroundColor: 'transparent',
                      backgroundImage: `repeating-linear-gradient(to right, ${s.color} 0 4px, transparent 4px 7px)`,
                    }
                  : { backgroundColor: s.color }
              }
            />
            {s.label}
          </span>
        ))}
      </div>

      {highlight && highlightValue !== null && (
        <span className="text-xs text-gray-500 dark:text-gray-400">
          {highlight.label}{' '}
          <strong className={highlightValue >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'}>
            {highlightValue >= 0 ? '+' : ''}
            {formatValue(highlightValue)}
          </strong>
        </span>
      )}
    </div>
  );
};
// 🎨 [FIM: COMPONENTE - FINANCIALCHARTLEGEND - FINANCIAL CHART LEGEND]
// 🎨 [FIM: COMPONENTE - FINANCIALCHARTLEGEND]

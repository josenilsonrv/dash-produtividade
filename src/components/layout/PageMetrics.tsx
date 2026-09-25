// 🎨 [INÍCIO: COMPONENTE - PAGEMETRICS]
import type { ReactNode } from 'react';

// 🎨 [INÍCIO: COMPONENTE - PAGEMETRICS - METRIC TONE]
export type MetricTone = 'default' | 'positive' | 'negative' | 'brand';
// 🎨 [FIM: COMPONENTE - PAGEMETRICS - METRIC TONE]

// 🎨 [INÍCIO: COMPONENTE - PAGEMETRICS - PAGE METRIC ITEM]
export interface PageMetricItem {
  label: string;
  value: string;
  tone?: MetricTone;
  /** Texto auxiliar abaixo do valor (opcional). */
  hint?: ReactNode;
}
// 🎨 [FIM: COMPONENTE - PAGEMETRICS - PAGE METRIC ITEM]

// 🎨 [INÍCIO: COMPONENTE - PAGEMETRICS - PAGE METRICS PROPS]
export interface PageMetricsProps {
  items: PageMetricItem[];
  className?: string;
}

const toneClasses: Record<MetricTone, string> = {
  default: 'text-gray-900 dark:text-white',
  positive: 'text-green-600 dark:text-green-400',
  negative: 'text-red-500',
  brand: 'text-indigo-600 dark:text-indigo-300',
};

/**
 * Faixa compacta de indicadores no topo de um painel de dados
 * (ex.: `[ TOTAL ] [ FIXAS ] [ VARIÁVEIS ]`).
 */
// 🎨 [FIM: COMPONENTE - PAGEMETRICS - PAGE METRICS PROPS]
// 🎨 [INÍCIO: COMPONENTE - PAGEMETRICS - PAGE METRICS]
export const PageMetrics: React.FC<PageMetricsProps> = ({ items, className = '' }) => {
  const columns =
    items.length >= 4 ? 'sm:grid-cols-4' : items.length === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2';

  return (
    <div className={`grid grid-cols-2 ${columns} ${className}`}>
      {items.map((item, index) => (
        <div
          key={item.label}
          className={`px-3 py-2.5 sm:px-4 sm:py-3 min-w-0 border-t border-gray-200/80 dark:border-gray-700/70 sm:border-t-0 ${
            index > 0 ? 'sm:border-l' : ''
          }`}
        >
          {/* Rotulo e valor com `truncate`/`break-words`: sem isso um texto longo vazava da coluna no celular. */}
          <p className="text-xs font-medium text-gray-500 dark:text-gray-400 truncate" title={item.label}>
            {item.label}
          </p>
          <p
            title={item.value}
            className={`text-base sm:text-lg font-semibold tracking-tight tabular-nums break-words mt-0.5 ${toneClasses[item.tone ?? 'default']}`}
          >
            {item.value}
          </p>
          {item.hint && <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">{item.hint}</p>}
        </div>
      ))}
    </div>
  );
};
// 🎨 [FIM: COMPONENTE - PAGEMETRICS - PAGE METRICS]
// 🎨 [FIM: COMPONENTE - PAGEMETRICS]

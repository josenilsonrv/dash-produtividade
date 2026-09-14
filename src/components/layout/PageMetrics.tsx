import type { ReactNode } from 'react';

export type MetricTone = 'default' | 'positive' | 'negative' | 'brand';

export interface PageMetricItem {
  label: string;
  value: string;
  tone?: MetricTone;
  /** Texto auxiliar abaixo do valor (opcional). */
  hint?: ReactNode;
}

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
export const PageMetrics: React.FC<PageMetricsProps> = ({ items, className = '' }) => {
  const columns =
    items.length >= 4 ? 'sm:grid-cols-4' : items.length === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2';

  return (
    <div className={`grid grid-cols-2 ${columns} ${className}`}>
      {items.map((item, index) => (
        <div
          key={item.label}
          className={`px-4 py-3 border-t border-gray-200/80 dark:border-gray-700/70 sm:border-t-0 ${
            index > 0 ? 'sm:border-l' : ''
          }`}
        >
          <p className="text-xs font-medium text-gray-500 dark:text-gray-400">{item.label}</p>
          <p className={`text-lg font-semibold tracking-tight mt-0.5 ${toneClasses[item.tone ?? 'default']}`}>
            {item.value}
          </p>
          {item.hint && <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">{item.hint}</p>}
        </div>
      ))}
    </div>
  );
};

// 🎨 [INÍCIO: COMPONENTE - SEGMENTEDCONTROL]
import { Icon } from '../../lib/icons.tsx';
import type { IconName } from '../../lib/icons.tsx';

// 🎨 [INÍCIO: COMPONENTE - SEGMENTEDCONTROL - SEGMENTED OPTION]
export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: IconName;
  /** Contador opcional exibido ao lado do rótulo (ex.: nº de registros). */
  count?: number;
}
// 🎨 [FIM: COMPONENTE - SEGMENTEDCONTROL - SEGMENTED OPTION]

// 🎨 [INÍCIO: COMPONENTE - SEGMENTEDCONTROL - SEGMENTED CONTROL PROPS]
export interface SegmentedControlProps<T extends string> {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  size?: 'sm' | 'md';
  /** Ocupa toda a largura disponível (útil no mobile e em painéis estreitos). */
  fullWidth?: boolean;
  /** Rótulo acessível do grupo de abas. */
  ariaLabel?: string;
  className?: string;
}

const sizes = {
  sm: 'px-2.5 py-1 text-xs',
  md: 'px-3 py-1.5 text-sm',
} as const;

/**
 * Abas/segmentos reutilizáveis (`[ Todas | Fixas | Variáveis ]`).
 * Usado por Despesas/Custos, Faturas e Cartões — mesma aparência, sem duplicar markup.
 */
// 🎨 [FIM: COMPONENTE - SEGMENTEDCONTROL - SEGMENTED CONTROL PROPS]
// 🎨 [INÍCIO: COMPONENTE - SEGMENTEDCONTROL - SEGMENTED CONTROL]
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  size = 'md',
  fullWidth = false,
  ariaLabel,
  className = '',
}: SegmentedControlProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`inline-flex items-center gap-1 p-1 rounded-xl bg-gray-100 dark:bg-gray-700/50 ${fullWidth ? 'w-full' : ''} ${className}`}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(option.value)}
            className={`${sizes[size]} ${fullWidth ? 'flex-1' : ''} inline-flex items-center justify-center gap-1.5 rounded-inner font-medium transition-colors ${
              active
                ? 'bg-white dark:bg-gray-800 text-indigo-700 dark:text-indigo-300 shadow-sm'
                : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
            }`}
          >
            {option.icon && <Icon name={option.icon} size={size === 'sm' ? 13 : 14} />}
            <span className="whitespace-nowrap">{option.label}</span>
            {typeof option.count === 'number' && (
              <span className={`text-xs ${active ? 'text-indigo-500 dark:text-indigo-300' : 'text-gray-400'}`}>{option.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
// 🎨 [FIM: COMPONENTE - SEGMENTEDCONTROL - SEGMENTED CONTROL]
// 🎨 [FIM: COMPONENTE - SEGMENTEDCONTROL]

// 🎨 [INÍCIO: COMPONENTE - CARD]
import type { ReactNode } from 'react';
import { Icon, resolveIcon } from '../../lib/icons.tsx';

// 🎨 [INÍCIO: COMPONENTE - CARD - CARD PROPS]
export interface CardProps {
  children: ReactNode;
  className?: string;
  onClick?: () => void;
}
// 🎨 [FIM: COMPONENTE - CARD - CARD PROPS]

// 🎨 [INÍCIO: COMPONENTE - CARD - CARD]
export const Card: React.FC<CardProps> = ({ children, className = '', onClick }) => (
  <div
    onClick={onClick}
    className={`bg-white dark:bg-gray-800 rounded-card border border-gray-200/80 dark:border-gray-700/70 card-elevated ${onClick ? 'cursor-pointer card-hover hover:-translate-y-0.5 hover:shadow-xl' : ''} ${className}`}
  >
    {children}
  </div>
);
// 🎨 [FIM: COMPONENTE - CARD - CARD]

// 🎨 [INÍCIO: COMPONENTE - CARD - METRIC CARD PROPS]
export interface MetricCardProps {
  title: string;
  value: string;
  subtitle?: string;
  /** Aceita chave de ícone ('wallet') ou emoji legado. */
  icon: string;
  color: string;
  trend?: { value: number; positive: boolean };
}
// 🎨 [FIM: COMPONENTE - CARD - METRIC CARD PROPS]

// 🎨 [INÍCIO: COMPONENTE - CARD - METRIC CARD]
export const MetricCard: React.FC<MetricCardProps> = ({ title, value, subtitle, icon, color, trend }) => (
  <Card className="p-4 card-hover hover:-translate-y-0.5">
    <div className="flex items-center justify-between gap-3">
      <div className="flex-1 min-w-0">
        <p className="text-sm text-gray-500 dark:text-gray-400 font-medium truncate">{title}</p>
        {/*
          Valor com quebra controlada: no celular o `text-2xl` fixo fazia uma moeda longa
          (R$ 1.234.567,89) vazar do cartao. `tabular-nums` alinha os digitos e
          `break-words` quebra em telas estreitas sem cortar o numero.
        */}
        <p
          title={value}
          className="text-lg sm:text-2xl font-bold tracking-tight tabular-nums break-words text-gray-900 dark:text-white mt-1"
        >
          {value}
        </p>
        {subtitle && <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">{subtitle}</p>}
        {trend && (
          <div className={`flex items-center gap-1 mt-1.5 text-xs font-medium ${trend.positive ? 'text-green-600' : 'text-red-500'}`}>
            <Icon name={trend.positive ? 'trendingUp' : 'trendingDown'} size={13} />
            <span>{Math.abs(trend.value)}% vs mês anterior</span>
          </div>
        )}
      </div>
      <div
        className="w-11 h-11 rounded-inner flex items-center justify-center flex-shrink-0"
        style={{ backgroundColor: color + '20', color, boxShadow: `0 10px 24px -12px ${color}aa` }}
      >
        <Icon name={resolveIcon(icon)} size={20} />
      </div>
    </div>
  </Card>
);
// 🎨 [FIM: COMPONENTE - CARD - METRIC CARD]
// 🎨 [FIM: COMPONENTE - CARD]

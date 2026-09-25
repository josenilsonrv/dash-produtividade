// 🎨 [INÍCIO: COMPONENTE - BUTTON]
import React from 'react';
import type { ReactNode } from 'react';

// 🎨 [INÍCIO: COMPONENTE - BUTTON - BUTTON VARIANT]
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
// 🎨 [FIM: COMPONENTE - BUTTON - BUTTON VARIANT]
// 🎨 [INÍCIO: COMPONENTE - BUTTON - BUTTON SIZE]
export type ButtonSize = 'sm' | 'md' | 'lg';
// 🎨 [FIM: COMPONENTE - BUTTON - BUTTON SIZE]

// 🎨 [INÍCIO: COMPONENTE - BUTTON - BUTTON PROPS]
export interface ButtonProps {
  children: ReactNode;
  onClick?: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
  disabled?: boolean;
  type?: 'button' | 'submit';
  /**
   * Rótulo acessível de botão só com ícone (vira `aria-label` e `title`). Sem ele o botão fica
   * "mudo" para leitor de tela — a auditoria `src/tests/botoesAudit.test.ts` reprova.
   */
  ariaLabel?: string;
}

const variants: Record<ButtonVariant, string> = {
  primary: 'bg-gradient-to-br from-indigo-500 to-indigo-700 hover:from-indigo-500 hover:to-indigo-600 text-white glow-brand hover:brightness-[1.08]',
  secondary: 'bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200',
  ghost: 'hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-300',
  danger: 'bg-gradient-to-br from-red-500 to-red-700 hover:from-red-500 hover:to-red-600 text-white shadow-[0_10px_30px_-10px_rgba(220,38,38,0.55)]',
};

const sizes: Record<ButtonSize, string> = {
  sm: 'px-3 py-1.5 text-sm',
  md: 'px-4 py-2.5 text-sm',
  lg: 'px-6 py-3 text-base',
};
// 🎨 [FIM: COMPONENTE - BUTTON - BUTTON PROPS]

// 🎨 [INÍCIO: COMPONENTE - BUTTON - BUTTON]
export const Button: React.FC<ButtonProps> = ({
  children, onClick, variant = 'primary', size = 'md', className = '', disabled, type = 'button', ariaLabel,
}) => (
  <button
    type={type}
    onClick={onClick}
    disabled={disabled}
    aria-label={ariaLabel}
    title={ariaLabel}
    className={`${variants[variant]} ${sizes[size]} rounded-lg font-medium transition-all duration-200 active:scale-[.98] disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2 ${className}`}
  >
    {children}
  </button>
);
// 🎨 [FIM: COMPONENTE - BUTTON - BUTTON]
// 🎨 [FIM: COMPONENTE - BUTTON]

// 🎨 [INÍCIO: COMPONENTE - FIELD]
import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';
import { formatarMoeda, mascararCentavos, soDigitos } from '../../lib/money.ts';

const baseInput =
  'w-full px-3 py-2.5 rounded-xl border bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition-colors';

// 🎨 [INÍCIO: COMPONENTE - FIELD - FIELD PROPS]
export interface FieldProps {
  label: string;
  htmlFor?: string;
  error?: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}
// 🎨 [FIM: COMPONENTE - FIELD - FIELD PROPS]

// 🎨 [INÍCIO: COMPONENTE - FIELD - FIELD]
export const Field: React.FC<FieldProps> = ({ label, htmlFor, error, hint, children, className = '' }) => (
  <div className={className}>
    <label htmlFor={htmlFor} className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
      {label}
    </label>
    {children}
    {hint && !error && <p className="text-xs text-gray-400 mt-1">{hint}</p>}
    {error && <p className="text-xs text-red-500 mt-1">{error}</p>}
  </div>
);
// 🎨 [FIM: COMPONENTE - FIELD - FIELD]

// 🎨 [INÍCIO: COMPONENTE - FIELD - INPUT PROPS]
export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  invalid?: boolean;
}
// 🎨 [FIM: COMPONENTE - FIELD - INPUT PROPS]

// 🎨 [INÍCIO: COMPONENTE - FIELD - INPUT]
export const Input: React.FC<InputProps> = ({ invalid, className = '', ...rest }) => (
  <input
    {...rest}
    className={`${baseInput} ${invalid ? 'border-red-400' : 'border-gray-200 dark:border-gray-600'} ${className}`}
  />
);

/**
 * Campo de DINHEIRO (R$) com máscara `10,00` (pt-BR).
 *
 * O valor trafega como STRING já mascarada e o `onChange` devolve sempre formatado — assim os
 * formulários que hoje fazem `Number(valor.replace(',', '.'))` continuam funcionando sem mudança.
 * Vazio não existe: apagar tudo volta para `0,00` (o padrão do app). Use `permitirNegativo` onde o
 * saldo pode ser negativo (o usuário digita o `-`).
 */
// 🎨 [FIM: COMPONENTE - FIELD - INPUT]
// 🎨 [INÍCIO: COMPONENTE - FIELD - MONEY INPUT PROPS]
export interface MoneyInputProps {
  value: string;
  onChange: (valor: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  placeholder?: string;
  className?: string;
  'aria-label'?: string;
  permitirNegativo?: boolean;
}
// 🎨 [FIM: COMPONENTE - FIELD - MONEY INPUT PROPS]

// 🎨 [INÍCIO: COMPONENTE - FIELD - MONEY INPUT]
export const MoneyInput: React.FC<MoneyInputProps> = ({
  value,
  onChange,
  disabled,
  invalid,
  placeholder = '0,00',
  className = '',
  'aria-label': ariaLabel,
  permitirNegativo = false,
}) => (
  <input
    type="text"
    inputMode="numeric"
    autoComplete="off"
    disabled={disabled}
    aria-label={ariaLabel}
    aria-invalid={invalid || undefined}
    value={formatarMoeda(value)}
    placeholder={placeholder}
    onChange={(e) => {
      const texto = e.target.value;
      const sinal = permitirNegativo && texto.includes('-') ? '-' : '';
      onChange(mascararCentavos(sinal + soDigitos(texto)));
    }}
    className={`${baseInput} text-right ${invalid ? 'border-red-400' : 'border-gray-200 dark:border-gray-600'} ${className}`}
  />
);
// 🎨 [FIM: COMPONENTE - FIELD - MONEY INPUT]

// 🎨 [INÍCIO: COMPONENTE - FIELD - SELECT PROPS]
export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  invalid?: boolean;
}
// 🎨 [FIM: COMPONENTE - FIELD - SELECT PROPS]

// 🎨 [INÍCIO: COMPONENTE - FIELD - SELECT]
export const Select: React.FC<SelectProps> = ({ invalid, className = '', children, ...rest }) => (
  <select
    {...rest}
    className={`${baseInput} ${invalid ? 'border-red-400' : 'border-gray-200 dark:border-gray-600'} ${className}`}
  >
    {children}
  </select>
);
// 🎨 [FIM: COMPONENTE - FIELD - SELECT]

// 🎨 [INÍCIO: COMPONENTE - FIELD - TEXTAREA PROPS]
export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean;
}
// 🎨 [FIM: COMPONENTE - FIELD - TEXTAREA PROPS]

// 🎨 [INÍCIO: COMPONENTE - FIELD - TEXTAREA]
export const Textarea: React.FC<TextareaProps> = ({ invalid, className = '', ...rest }) => (
  <textarea
    {...rest}
    className={`${baseInput} ${invalid ? 'border-red-400' : 'border-gray-200 dark:border-gray-600'} resize-none ${className}`}
  />
);
// 🎨 [FIM: COMPONENTE - FIELD - TEXTAREA]
// 🎨 [FIM: COMPONENTE - FIELD]

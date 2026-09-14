import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';

const baseInput =
  'w-full px-3 py-2.5 rounded-xl border bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition-colors';

export interface FieldProps {
  label: string;
  htmlFor?: string;
  error?: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}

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

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  invalid?: boolean;
}

export const Input: React.FC<InputProps> = ({ invalid, className = '', ...rest }) => (
  <input
    {...rest}
    className={`${baseInput} ${invalid ? 'border-red-400' : 'border-gray-200 dark:border-gray-600'} ${className}`}
  />
);

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  invalid?: boolean;
}

export const Select: React.FC<SelectProps> = ({ invalid, className = '', children, ...rest }) => (
  <select
    {...rest}
    className={`${baseInput} ${invalid ? 'border-red-400' : 'border-gray-200 dark:border-gray-600'} ${className}`}
  >
    {children}
  </select>
);

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean;
}

export const Textarea: React.FC<TextareaProps> = ({ invalid, className = '', ...rest }) => (
  <textarea
    {...rest}
    className={`${baseInput} ${invalid ? 'border-red-400' : 'border-gray-200 dark:border-gray-600'} resize-none ${className}`}
  />
);

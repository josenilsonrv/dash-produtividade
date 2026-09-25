// 🎨 [INÍCIO: COMPONENTE - QUICKENTRYPANEL]
import type { ReactNode } from 'react';
import { Card } from '../ui/Card.tsx';
import { Button } from '../ui/Button.tsx';
import { Icon } from '../../lib/icons.tsx';

// 🎨 [INÍCIO: COMPONENTE - QUICKENTRYPANEL - QUICK ENTRY PANEL PROPS]
export interface QuickEntryPanelProps {
  title: string;
  subtitle?: string;
  /** Campos do formulário. */
  children: ReactNode;
  onSubmit: () => void;
  submitLabel?: string;
  canSubmit?: boolean;
  submitting?: boolean;
  /** Ações extras abaixo do botão salvar (ex.: "+ Nova categoria"). */
  footer?: ReactNode;
  className?: string;
}

/**
 * Cadastro rápido permanentemente acessível na coluna ESQUERDA.
 * Usa os mesmos primitivos (`Card`, `Field`, `Button`) — nenhuma identidade nova.
 */
// 🎨 [FIM: COMPONENTE - QUICKENTRYPANEL - QUICK ENTRY PANEL PROPS]
// 🎨 [INÍCIO: COMPONENTE - QUICKENTRYPANEL - QUICK ENTRY PANEL]
export const QuickEntryPanel: React.FC<QuickEntryPanelProps> = ({
  title,
  subtitle,
  children,
  onSubmit,
  submitLabel = 'Salvar',
  canSubmit = true,
  submitting = false,
  footer,
  className = '',
}) => (
  <Card className={`p-5 ${className}`}>
    <h2 className="font-semibold text-gray-900 dark:text-white">{title}</h2>
    {subtitle && <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{subtitle}</p>}

    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (canSubmit && !submitting) onSubmit();
      }}
      className="mt-4 space-y-4"
    >
      {children}

      <Button type="submit" disabled={!canSubmit || submitting} className="w-full">
        <Icon name={submitting ? 'loader' : 'check'} size={16} className={submitting ? 'animate-spin' : ''} />
        {submitLabel}
      </Button>
    </form>

    {footer && <div className="mt-3 pt-3 border-t border-gray-200/80 dark:border-gray-700/70">{footer}</div>}
  </Card>
);
// 🎨 [FIM: COMPONENTE - QUICKENTRYPANEL - QUICK ENTRY PANEL]
// 🎨 [FIM: COMPONENTE - QUICKENTRYPANEL]

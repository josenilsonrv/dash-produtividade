// 🎨 [INÍCIO: COMPONENTE - FORMPANEL]
import type { ReactNode } from 'react';
import { Card } from './Card.tsx';
import { Button } from './Button.tsx';
import { Icon } from '../../lib/icons.tsx';

// 🎨 [INÍCIO: COMPONENTE - FORMPANEL - FORM PANEL PROPS]
export interface FormPanelProps {
  title: string;
  children: ReactNode;
  onSubmit: () => void;
  submitLabel?: string;
  submitting?: boolean;
  canSubmit?: boolean;
  onDelete?: () => void;
  deleteLabel?: string;
  /** Ação de cancelar (em modo painel costuma ser "desfazer a edição"). */
  onCancel?: () => void;
  cancelLabel?: string;
  /** Conteúdo extra abaixo do botão salvar (ex.: atalhos da tela, dicas). */
  footer?: ReactNode;
}
// 🎨 [FIM: COMPONENTE - FORMPANEL - FORM PANEL PROPS]

// 🎨 [INÍCIO: COMPONENTE - FORMPANEL - FORM PANEL]
/**
 * Espelho do `FormModal` para o cadastro AO LADO (a coluna esquerda do `OperationalPageLayout`).
 *
 * O `FormModal` continua existindo para o que É uma janela (o "+" global do menu inferior, o
 * Orçamento no PC e os gerenciadores). Aqui os MESMOS campos e a MESMA validação aparecem dentro de
 * um `Card`, sem overlay — o componente do formulário escolhe o container pela prop `variant`
 * (`'modal' | 'panel'`), sem duplicar nenhuma regra.
 */
export const FormPanel: React.FC<FormPanelProps> = ({
  title,
  children,
  onSubmit,
  submitLabel = 'Salvar',
  submitting = false,
  canSubmit = true,
  onDelete,
  deleteLabel = 'Excluir',
  onCancel,
  cancelLabel = 'Cancelar',
  footer,
}) => (
  <Card className="p-5">
    <h2 className="font-semibold text-gray-900 dark:text-white">{title}</h2>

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

      {(onDelete || onCancel) && (
        <div className="flex items-center justify-between gap-3">
          {onDelete ? (
            <Button
              type="button"
              variant="ghost"
              onClick={onDelete}
              className="!text-red-600 dark:!text-red-400 hover:!bg-red-50 dark:hover:!bg-red-900/20"
            >
              <Icon name="trash" size={16} /> {deleteLabel}
            </Button>
          ) : (
            <span />
          )}
          {onCancel && (
            <Button type="button" variant="ghost" onClick={onCancel}>
              {cancelLabel}
            </Button>
          )}
        </div>
      )}
    </form>

    {footer && <div className="mt-3 pt-3 border-t border-gray-200/80 dark:border-gray-700/70">{footer}</div>}
  </Card>
);
// 🎨 [FIM: COMPONENTE - FORMPANEL - FORM PANEL]
// 🎨 [FIM: COMPONENTE - FORMPANEL]
// 🎨 [INÍCIO: COMPONENTE - FORMMODAL]
import type { ReactNode } from 'react';
import { Modal } from './Modal.tsx';
import type { ModalSize } from './Modal.tsx';
import { Button } from './Button.tsx';
import { Icon } from '../../lib/icons.tsx';

// 🎨 [INÍCIO: COMPONENTE - FORMMODAL - FORM MODAL PROPS]
export interface FormModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  onSubmit: () => void;
  submitLabel?: string;
  size?: ModalSize;
  submitting?: boolean;
  canSubmit?: boolean;
  onDelete?: () => void;
  deleteLabel?: string;
}
// 🎨 [FIM: COMPONENTE - FORMMODAL - FORM MODAL PROPS]

// 🎨 [INÍCIO: COMPONENTE - FORMMODAL - FORM MODAL]
export const FormModal: React.FC<FormModalProps> = ({
  isOpen,
  onClose,
  title,
  children,
  onSubmit,
  submitLabel = 'Salvar',
  size = 'lg',
  submitting = false,
  canSubmit = true,
  onDelete,
  deleteLabel = 'Excluir',
}) => (
  <Modal isOpen={isOpen} onClose={onClose} title={title} size={size}>
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (canSubmit && !submitting) onSubmit();
      }}
      className="space-y-4"
    >
      {children}

      <div className="flex items-center justify-between gap-3 pt-4 border-t border-gray-200 dark:border-gray-700">
        <div>
          {onDelete && (
            <Button
              type="button"
              variant="ghost"
              onClick={onDelete}
              className="!text-red-600 dark:!text-red-400 hover:!bg-red-50 dark:hover:!bg-red-900/20"
            >
              <Icon name="trash" size={16} /> {deleteLabel}
            </Button>
          )}
        </div>
        <div className="flex gap-3">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={!canSubmit || submitting}>
            <Icon name={submitting ? 'loader' : 'check'} size={16} className={submitting ? 'animate-spin' : ''} />
            {submitLabel}
          </Button>
        </div>
      </div>
    </form>
  </Modal>
);
// 🎨 [FIM: COMPONENTE - FORMMODAL - FORM MODAL]
// 🎨 [FIM: COMPONENTE - FORMMODAL]

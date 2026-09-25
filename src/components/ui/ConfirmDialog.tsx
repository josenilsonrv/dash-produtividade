// 🎨 [INÍCIO: COMPONENTE - CONFIRMDIALOG]
import { Modal } from './Modal.tsx';
import { Button } from './Button.tsx';
import { Icon } from '../../lib/icons.tsx';

// 🎨 [INÍCIO: COMPONENTE - CONFIRMDIALOG - CONFIRM DIALOG PROPS]
export interface ConfirmDialogProps {
  isOpen: boolean;
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onClose: () => void;
}
// 🎨 [FIM: COMPONENTE - CONFIRMDIALOG - CONFIRM DIALOG PROPS]

// 🎨 [INÍCIO: COMPONENTE - CONFIRMDIALOG - CONFIRM DIALOG]
export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen,
  title = 'Confirmar',
  message,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  onConfirm,
  onClose,
}) => (
  <Modal isOpen={isOpen} onClose={onClose} title={title} size="sm">
    <div className="flex items-start gap-3">
      <div className="w-10 h-10 rounded-xl bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400 flex items-center justify-center flex-shrink-0">
        <Icon name="alert" size={20} />
      </div>
      <p className="text-sm text-gray-600 dark:text-gray-300 pt-2">{message}</p>
    </div>
    <div className="flex justify-end gap-3 pt-6">
      <Button variant="secondary" onClick={onClose}>
        {cancelLabel}
      </Button>
      <Button
        variant="danger"
        onClick={() => {
          onConfirm();
          onClose();
        }}
      >
        {confirmLabel}
      </Button>
    </div>
  </Modal>
);
// 🎨 [FIM: COMPONENTE - CONFIRMDIALOG - CONFIRM DIALOG]
// 🎨 [FIM: COMPONENTE - CONFIRMDIALOG]

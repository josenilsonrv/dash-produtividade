// 🎨 [INÍCIO: COMPONENTE - MODAL]
import type { ReactNode } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Icon } from '../../lib/icons.tsx';

// 🎨 [INÍCIO: COMPONENTE - MODAL - MODAL SIZE]
export type ModalSize = 'sm' | 'md' | 'lg' | 'xl';
// 🎨 [FIM: COMPONENTE - MODAL - MODAL SIZE]

// 🎨 [INÍCIO: COMPONENTE - MODAL - MODAL PROPS]
export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  size?: ModalSize;
}

const sizes: Record<ModalSize, string> = {
  sm: 'max-w-md',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
};
// 🎨 [FIM: COMPONENTE - MODAL - MODAL PROPS]

// 🎨 [INÍCIO: COMPONENTE - MODAL - MODAL]
export const Modal: React.FC<ModalProps> = ({ isOpen, onClose, title, children, size = 'md' }) => {
  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="absolute inset-0 bg-black/50 backdrop-blur-md"
          onClick={onClose}
        />
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.95 }}
          className={`relative ${sizes[size]} w-full bg-white dark:bg-gray-800 rounded-2xl shadow-pop ring-1 ring-black/5 dark:ring-white/10 max-h-[90vh] overflow-hidden flex flex-col`}
        >
          <div className="flex items-center justify-between p-6 border-b border-gray-200 dark:border-gray-700">
            <h2 className="text-xl font-semibold text-gray-900 dark:text-white">{title}</h2>
            <button
              onClick={onClose}
              aria-label="Fechar"
              className="p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors text-gray-500"
            >
              <Icon name="close" size={20} />
            </button>
          </div>
          {/*
            `min-h-0` é obrigatório: num flex em coluna o item tem `min-height: auto` e, sem isto,
            ele NÃO encolhe abaixo do conteúdo — o `max-h-[90vh]` do modal corta o excesso com
            `overflow-hidden` e o `overflow-y-auto` daqui nunca entra em ação. Era o que acontecia
            com conteúdo longo (prévia de um extrato com centenas de linhas, configurador): o
            rodapé do modal, com os botões, ficava fora da tela e impossível de alcançar.
          */}
          <div className="p-6 min-h-0 overflow-y-auto">{children}</div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
// 🎨 [FIM: COMPONENTE - MODAL - MODAL]
// 🎨 [FIM: COMPONENTE - MODAL]

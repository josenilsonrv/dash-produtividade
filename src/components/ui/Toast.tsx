// 🎨 [INÍCIO: COMPONENTE - TOAST]
import { useEffect } from 'react';
import { motion } from 'framer-motion';
import { Icon } from '../../lib/icons.tsx';

// 🎨 [INÍCIO: COMPONENTE - TOAST - TOAST TYPE]
export type ToastType = 'success' | 'error' | 'warning' | 'info';
// 🎨 [FIM: COMPONENTE - TOAST - TOAST TYPE]

// 🎨 [INÍCIO: COMPONENTE - TOAST - TOAST PROPS]
export interface ToastProps {
  message: string;
  type: string;
  onClose: () => void;
}

const colors: Record<ToastType, string> = {
  success: 'bg-green-500',
  error: 'bg-red-500',
  warning: 'bg-yellow-500',
  info: 'bg-blue-500',
};
// 🎨 [FIM: COMPONENTE - TOAST - TOAST PROPS]

// 🎨 [INÍCIO: COMPONENTE - TOAST - TOAST]
export const Toast: React.FC<ToastProps> = ({ message, type, onClose }) => {
  useEffect(() => {
    const timer = setTimeout(onClose, 3000);
    return () => clearTimeout(timer);
  }, [onClose]);

  const color = colors[type as ToastType] ?? colors.info;

  return (
    <motion.div
      initial={{ opacity: 0, y: 50 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 50 }}
      className={`fixed bottom-4 right-4 ${color} text-white px-6 py-3 rounded-xl shadow-pop z-[60] flex items-center gap-3`}
    >
      <Icon name={type === 'success' ? 'check' : type === 'error' ? 'circleAlert' : type === 'warning' ? 'alert' : 'info'} size={18} />
      <span>{message}</span>
      <button onClick={onClose} aria-label="Fechar" className="ml-1 hover:opacity-70">
        <Icon name="close" size={16} />
      </button>
    </motion.div>
  );
};
// 🎨 [FIM: COMPONENTE - TOAST - TOAST]
// 🎨 [FIM: COMPONENTE - TOAST]

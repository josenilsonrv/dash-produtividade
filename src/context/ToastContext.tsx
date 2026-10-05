// 🔄 [INÍCIO: CONTEXTO - TOASTCONTEXT]
import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { Toast } from '../components/ui/Toast.tsx';
import type { ToastType } from '../types/index.ts';

/*
 * CONTEXTO PRÓPRIO DO TOAST (Fase 1 de performance).
 *
 * Antes, o estado do toast vivia DENTRO do `AppProviderInner`. Como o `value` do contexto de dados
 * mudava de identidade a cada renderização, exibir QUALQUER toast (o que acontece a cada save)
 * recalculava o `value` e re-renderizava a ÁRVORE INTEIRA do app — daí a sensação de peso.
 *
 * Aqui o toast tem estado e render próprios: avisar o usuário re-renderiza SÓ este provedor, sem
 * tocar nos consumidores de dados. `pushToast` é a MESMA função exposta em `useApp()`, então as
 * telas que já a usavam continuam iguais.
 */
interface ToastState {
  message: string;
  type: ToastType;
}

interface ToastContextType {
  pushToast: (message: string, type?: ToastType) => void;
}

const ToastContext = createContext<ToastContextType>({} as ToastContextType);

export const useToast = (): ToastContextType => useContext(ToastContext);

// 🔄 [INÍCIO: CONTEXTO - TOASTCONTEXT - PROVIDER]
export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toast, setToast] = useState<ToastState | null>(null);

  const pushToast = useCallback((message: string, type: ToastType = 'info') => {
    setToast({ message, type });
  }, []);

  const clearToast = useCallback(() => setToast(null), []);

  const value = useMemo(() => ({ pushToast }), [pushToast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <AnimatePresence>
        {toast && <Toast message={toast.message} type={toast.type} onClose={clearToast} />}
      </AnimatePresence>
    </ToastContext.Provider>
  );
};
// 🔄 [FIM: CONTEXTO - TOASTCONTEXT - PROVIDER]
// 🔄 [FIM: CONTEXTO - TOASTCONTEXT]

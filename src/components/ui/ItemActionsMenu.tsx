import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Icon } from '../../lib/icons.tsx';

/**
 * AÇÕES DO CARD (editar/excluir) atrás de um botão de menu (⋮).
 *
 * Antes cada card carregava os dois botões SEMPRE visíveis, o que poluía a leitura. Aqui eles só
 * aparecem quando o usuário pede, com uma transição suave **da direita para a esquerda** — o mesmo
 * conceito de "revelar sob demanda" dos painéis de Relatórios. Fecha ao clicar fora, no `Esc` ou
 * depois de executar a ação.
 *
 * É um primitivo de UI (sem regra de negócio): quem usa passa `onEdit`/`onDelete`.
 */
export interface ItemActionsMenuProps {
  /** Abre a edição. Omitido = a ação não aparece. */
  onEdit?: () => void;
  /** Abre a confirmação de exclusão. Omitido = a ação não aparece. */
  onDelete?: () => void;
  /** Rótulo do item para os `aria-label` (ex.: `cartão` -> "Editar cartão"). */
  itemLabel?: string;
  className?: string;
  /** Tamanho do ícone (padrão 16). */
  size?: number;
}

export const ItemActionsMenu: React.FC<ItemActionsMenuProps> = ({
  onEdit,
  onDelete,
  itemLabel = 'item',
  className = '',
  size = 16,
}) => {
  const [aberto, setAberto] = useState(false);
  const caixa = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion();

  // Fecha ao clicar fora ou apertar Esc. (Efeito só roda no navegador — o smoke é SSR.)
  useEffect(() => {
    if (!aberto) return;
    const foraDoMenu = (evento: MouseEvent) => {
      if (caixa.current && !caixa.current.contains(evento.target as Node)) setAberto(false);
    };
    const escapar = (evento: KeyboardEvent) => {
      if (evento.key === 'Escape') setAberto(false);
    };
    document.addEventListener('mousedown', foraDoMenu);
    document.addEventListener('keydown', escapar);
    return () => {
      document.removeEventListener('mousedown', foraDoMenu);
      document.removeEventListener('keydown', escapar);
    };
  }, [aberto]);

  const animacao = reduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : {
        initial: { opacity: 0, x: 14 },
        animate: { opacity: 1, x: 0 },
        exit: { opacity: 0, x: 14 },
      };

  const executar = (acao?: () => void) => {
    setAberto(false);
    acao?.();
  };

  return (
    <div ref={caixa} className={`flex items-center justify-end ${className}`}>
      <AnimatePresence initial={false}>
        {aberto && (
          <motion.div
            key="acoes"
            {...animacao}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="flex items-center gap-1 mr-1"
          >
            {onEdit && (
              <button
                type="button"
                onClick={() => executar(onEdit)}
                title="Editar"
                aria-label={`Editar ${itemLabel}`}
                className="p-1.5 rounded-lg text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-colors"
              >
                <Icon name="edit" size={size} />
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                onClick={() => executar(onDelete)}
                title="Excluir"
                aria-label={`Excluir ${itemLabel}`}
                className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
              >
                <Icon name="trash" size={size} />
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <button
        type="button"
        onClick={() => setAberto((prev) => !prev)}
        title="Ações"
        aria-label={`Ações de ${itemLabel}`}
        aria-expanded={aberto}
        aria-haspopup="menu"
        className={`p-1.5 rounded-lg transition-colors ${
          aberto
            ? 'text-indigo-600 bg-indigo-50 dark:bg-indigo-900/20'
            : 'text-gray-400 hover:text-gray-600 hover:bg-gray-100 dark:hover:bg-gray-700'
        }`}
      >
        <Icon name="more" size={size} />
      </button>
    </div>
  );
};

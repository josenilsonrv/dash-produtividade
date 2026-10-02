// 🎨 [INÍCIO: COMPONENTE - ITEMACTIONSMENU]
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Icon } from '../../lib/icons.tsx';
import type { IconName } from '../../lib/icons.tsx';

/**
 * AÇÕES DO CARD (editar/excluir) atrás de um botão de menu (⋮).
 *
 * Antes cada card carregava os dois botões SEMPRE visíveis, o que poluía a leitura. Aqui eles só
 * aparecem quando o usuário pede, com uma transição suave **da direita para a esquerda** — o mesmo
 * conceito de "revelar sob demanda" dos painéis de Relatórios. Fecha ao clicar fora, no `Esc` ou
 * depois de executar a ação.
 *
 * Quando as ações precisam de RÓTULO (ex.: "Atualizar histórico" / "Importar do Mercado Pago"),
 * use `actions`: elas abrem num painel abaixo do ⋮, com ícone + texto. `onEdit`/`onDelete`
 * continuam valendo (ícones), então nada que já usava o componente precisa mudar.
 *
 * É um primitivo de UI (sem regra de negócio): quem usa passa as ações.
 */
// 🎨 [INÍCIO: COMPONENTE - ITEMACTIONSMENU - MENU ACTION]
export interface MenuAction {
  /** Texto da ação (é o que o usuário lê). */
  label: string;
  icon: IconName;
  onClick: () => void;
}
// 🎨 [FIM: COMPONENTE - ITEMACTIONSMENU - MENU ACTION]

// 🎨 [INÍCIO: COMPONENTE - ITEMACTIONSMENU - ITEM ACTIONS MENU PROPS]
export interface ItemActionsMenuProps {
  /** Abre a edição. Omitido = a ação não aparece. */
  onEdit?: () => void;
  /** Abre a confirmação de exclusão. Omitido = a ação não aparece. */
  onDelete?: () => void;
  /** Ações extras, com rótulo. Presentes, o menu vira um painel vertical. */
  actions?: MenuAction[];
  /**
   * Ações extras em ÍCONE — entram na MESMA fileira que revela `Editar`/`Excluir` (abrindo da
   * direita para a esquerda), sem trocar o menu para o painel rotulado. Usado pela tela de Contas
   * para levar "Transferir" e "Movimentações" para dentro do ⋮.
   */
  iconActions?: MenuAction[];
  /**
   * Abre o menu com o **HOVER** (mouse por cima), sem exigir o clique no ⋮ — usado por Transações
   * e Contas. O `focus` também abre (teclado) e, no toque, o `tap` dispara o `mouseenter` antes do
   * `click`, então o menu continua alcançável no celular.
   */
  expandOnHover?: boolean;
  /** Rótulo do item para os `aria-label` (ex.: `cartão` -> "Editar cartão"). */
  itemLabel?: string;
  className?: string;
  /** Tamanho do ícone (padrão 16). */
  size?: number;
}
// 🎨 [FIM: COMPONENTE - ITEMACTIONSMENU - ITEM ACTIONS MENU PROPS]

// 🎨 [INÍCIO: COMPONENTE - ITEMACTIONSMENU - ITEM ACTIONS MENU]
export const ItemActionsMenu: React.FC<ItemActionsMenuProps> = ({
  onEdit,
  onDelete,
  actions = [],
  iconActions = [],
  expandOnHover = false,
  itemLabel = 'item',
  className = '',
  size = 16,
}) => {
  const [aberto, setAberto] = useState(false);
  const caixa = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion();
  /** Com ações rotuladas o menu vira um PAINEL; sem elas, mantém os ícones de sempre. */
  const rotuladas = actions.length > 0;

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
    <div
      ref={caixa}
      className={`relative flex items-center justify-end ${className}`}
      // O menu costuma viver DENTRO de um card clicável: sem isto, clicar no ⋮ abriria o card.
      onClick={(evento) => evento.stopPropagation()}
      // HOVER (Transações/Contas): o menu abre SÓ de passar o mouse — sem clique no ⋮.
      // `focus` cobre o teclado e o `blur` fecha quando o foco sai do menu.
      onMouseEnter={expandOnHover ? () => setAberto(true) : undefined}
      onMouseLeave={expandOnHover ? () => setAberto(false) : undefined}
      onFocus={expandOnHover ? () => setAberto(true) : undefined}
      onBlur={
        expandOnHover
          ? (evento) => {
              if (caixa.current && !caixa.current.contains(evento.relatedTarget as Node | null)) {
                setAberto(false);
              }
            }
          : undefined
      }
    >
      <AnimatePresence initial={false}>
        {aberto && rotuladas && (
          <motion.div
            key="acoes-rotuladas"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15, ease: 'easeOut' }}
            role="menu"
            className="absolute right-0 top-full z-20 mt-1 min-w-[220px] rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-1 shadow-xl"
          >
            {actions.map((acao) => (
              <button
                key={acao.label}
                type="button"
                role="menuitem"
                onClick={() => executar(acao.onClick)}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
              >
                <Icon name={acao.icon} size={14} />
                {acao.label}
              </button>
            ))}
          </motion.div>
        )}
        {aberto && !rotuladas && (
          <motion.div
            key="acoes"
            {...animacao}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="flex items-center gap-1 mr-1"
          >
            {iconActions.map((acao) => (
              <button
                key={acao.label}
                type="button"
                onClick={() => executar(acao.onClick)}
                title={acao.label}
                aria-label={acao.label}
                className="p-1.5 rounded-lg text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-colors"
              >
                <Icon name={acao.icon} size={size} />
              </button>
            ))}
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
        // Com hover o clique não alterna (o mouse já abriu); sem hover, mantém o toggle de sempre.
        onClick={expandOnHover ? undefined : () => setAberto((prev) => !prev)}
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
// 🎨 [FIM: COMPONENTE - ITEMACTIONSMENU - ITEM ACTIONS MENU]
// 🎨 [FIM: COMPONENTE - ITEMACTIONSMENU]

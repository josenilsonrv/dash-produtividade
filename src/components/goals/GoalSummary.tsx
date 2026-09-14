import { Card } from '../ui/Card.tsx';
import { Icon, resolveIcon } from '../../lib/icons.tsx';
import { formatCurrency, formatDate } from '../../lib/format.ts';
import type { Goal } from '../../types/index.ts';

export interface GoalSummaryProps {
  goal: Goal;
  expanded: boolean;
  movementCount: number;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

/**
 * Card resumido da meta/cofrinho — mesmo conceito da seção de Cartões.
 * O botão "Detalhes" abre o painel inline, sem trocar de página nem abrir modal.
 */
export const GoalSummary: React.FC<GoalSummaryProps> = ({
  goal,
  expanded,
  movementCount,
  onToggle,
  onEdit,
  onDelete,
}) => {
  const progress = goal.targetAmount > 0 ? (goal.currentAmount / goal.targetAmount) * 100 : 0;
  const remaining = Math.max(goal.targetAmount - goal.currentAmount, 0);
  const daysLeft = Math.ceil((new Date(`${goal.deadline}T00:00:00`).getTime() - Date.now()) / 86400000);
  const done = progress >= 100;

  return (
    <Card className="p-5 flex flex-col">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="w-11 h-11 rounded-inner flex items-center justify-center flex-shrink-0"
            style={{ backgroundColor: `${goal.color}22`, color: goal.color }}
          >
            <Icon name={resolveIcon(goal.icon)} size={20} />
          </div>
          <div className="min-w-0">
            <p className="font-semibold text-gray-900 dark:text-white truncate">{goal.name}</p>
            <p className="text-xs text-gray-500 dark:text-gray-400">Prazo: {formatDate(goal.deadline)}</p>
          </div>
        </div>

        <div className="flex items-center gap-1 flex-shrink-0">
          <button
            onClick={onEdit}
            title="Editar"
            aria-label="Editar meta"
            className="p-1.5 rounded-lg text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-colors"
          >
            <Icon name="edit" size={15} />
          </button>
          <button
            onClick={onDelete}
            title="Excluir"
            aria-label="Excluir meta"
            className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
          >
            <Icon name="trash" size={15} />
          </button>
        </div>
      </div>

      <div className="mt-4">
        <div className="flex justify-between text-sm mb-1">
          <span className="text-gray-500 dark:text-gray-400">{formatCurrency(goal.currentAmount)}</span>
          <span className="font-medium text-gray-900 dark:text-white">{formatCurrency(goal.targetAmount)}</span>
        </div>
        <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2.5">
          <div
            className="h-2.5 rounded-full transition-all duration-500"
            style={{ width: `${Math.min(progress, 100)}%`, backgroundColor: goal.color }}
          />
        </div>
        <div className="flex justify-between text-xs text-gray-500 dark:text-gray-400 mt-1">
          <span>{progress.toFixed(0)}% {done ? 'concluído 🎉' : 'concluído'}</span>
          <span>{done ? 'Objetivo atingido' : `Faltam ${formatCurrency(remaining)}`}</span>
        </div>
      </div>

      <div className="mt-auto pt-4 flex items-center justify-between gap-2">
        <p className="text-xs text-gray-500 dark:text-gray-400">
          {movementCount === 0 ? 'Sem movimentações' : `${movementCount} movimentaç${movementCount > 1 ? 'ões' : 'ão'}`}
          {daysLeft >= 0 ? ` • ${daysLeft} dia${daysLeft === 1 ? '' : 's'}` : ' • prazo vencido'}
        </p>
        <button
          onClick={onToggle}
          aria-expanded={expanded}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium text-indigo-600 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-colors"
        >
          {expanded ? 'Recolher' : 'Detalhes'}
          <Icon name={expanded ? 'chevronUp' : 'chevronDown'} size={15} />
        </button>
      </div>
    </Card>
  );
};

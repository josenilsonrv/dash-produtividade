import { Card } from '../ui/Card.tsx';
import { Icon } from '../../lib/icons.tsx';
import { formatCurrency } from '../../lib/format.ts';
import type { CreditCard } from '../../types/index.ts';
import type { CardStatement } from '../../lib/creditCardStatements.ts';

export interface CreditCardSummaryProps {
  card: CreditCard;
  /** Fatura do ciclo atual (derivada das compras). */
  statement: CardStatement;
  /** Limite ocupado: compras ainda não quitadas. */
  limitUsed: number;
  expanded: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

/**
 * Card resumido do cartão — PRESERVA a identidade visual atual do FinControl.
 * O botão "Detalhes" expande o painel de gestão logo abaixo, sem trocar de página.
 */
export const CreditCardSummary: React.FC<CreditCardSummaryProps> = ({
  card,
  statement,
  limitUsed,
  expanded,
  onToggle,
  onEdit,
  onDelete,
}) => {
  const available = Math.max(card.limit - limitUsed, 0);
  const usedRatio = card.limit > 0 ? Math.min((limitUsed / card.limit) * 100, 100) : 0;
  const currentPurchaseCount = statement.purchases.length;

  return (
    <Card className="overflow-hidden flex flex-col">
      {/* Visual do cartão */}
      <div className="p-6 text-white" style={{ background: `linear-gradient(135deg, ${card.color}, ${card.color}dd)` }}>
        <div className="flex justify-between items-start mb-8">
          <div>
            <p className="text-sm opacity-80">{card.bank}</p>
            <p className="text-lg font-bold">{card.name}</p>
          </div>
          <p className="text-sm font-mono opacity-80">****{card.last4}</p>
        </div>
        <div className="flex justify-between items-end">
          <div>
            <p className="text-xs opacity-70">Fatura atual</p>
            <p className="text-2xl font-bold">{formatCurrency(statement.total)}</p>
          </div>
          <div className="text-right">
            <p className="text-xs opacity-70">Disponível</p>
            <p className="text-lg font-semibold">{formatCurrency(available)}</p>
          </div>
        </div>
        <div className="mt-3 w-full bg-white/20 rounded-full h-2">
          <div className="h-2 rounded-full bg-white/80" style={{ width: `${usedRatio}%` }} />
        </div>
      </div>

      {/* Resumo + ações */}
      <div className="p-5 flex-1 flex flex-col">
        <div className="flex items-center justify-end gap-1 mb-2">
          <button
            onClick={onEdit}
            title="Editar"
            aria-label="Editar cartão"
            className="p-1.5 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 rounded-lg text-gray-400 hover:text-indigo-600 transition-colors"
          >
            <Icon name="edit" size={16} />
          </button>
          <button
            onClick={onDelete}
            title="Excluir"
            aria-label="Excluir cartão"
            className="p-1.5 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg text-gray-400 hover:text-red-600 transition-colors"
          >
            <Icon name="trash" size={16} />
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
          <div>
            <p className="text-xs text-gray-500">Limite total</p>
            <p className="text-sm font-semibold text-gray-900 dark:text-white">{formatCurrency(card.limit)}</p>
          </div>
          <div>
            <p className="text-xs text-gray-500">Limite usado</p>
            <p className="text-sm font-semibold text-gray-900 dark:text-white">{formatCurrency(limitUsed)}</p>
          </div>
          <div>
            <p className="text-xs text-gray-500">Fecha</p>
            <p className="text-sm font-semibold text-gray-900 dark:text-white">Dia {card.closingDay}</p>
          </div>
          <div>
            <p className="text-xs text-gray-500">Vence</p>
            <p className="text-sm font-semibold text-gray-900 dark:text-white">Dia {card.dueDay}</p>
          </div>
        </div>

        <div className="mt-4 pt-4 border-t border-gray-100 dark:border-gray-700 flex items-center justify-between gap-2">
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {currentPurchaseCount === 0
              ? 'Sem compras nesta fatura'
              : `${currentPurchaseCount} compra${currentPurchaseCount > 1 ? 's' : ''} nesta fatura`}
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
      </div>
    </Card>
  );
};

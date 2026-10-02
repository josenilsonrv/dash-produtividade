// 🎨 [INÍCIO: COMPONENTE - STATUSBADGE]
import { CLASSIFICACAO_LABEL } from '../../lib/financeRules.ts';
import type { Classificacao } from '../../lib/financeRules.ts';

/**
 * Selo da CLASSIFICAÇÃO ÚNICA (§C-status) — a COR e o RÓTULO num lugar só.
 *
 * Usado pela FATURA (`StatementStatusBadge`) e pelos LANÇAMENTOS (`TransactionsPage`): a mesma
 * situação nunca aparece com duas cores ou dois nomes.
 */
// 🎨 [INÍCIO: COMPONENTE - STATUSBADGE - CLASSIFICACAO CLASS]
export const CLASSIFICACAO_CLASS: Record<Classificacao, string> = {
  aberta: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300',
  pendente: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400',
  atrasada: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400',
  paga: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400',
  cancelada: 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300',
};
// 🎨 [FIM: COMPONENTE - STATUSBADGE - CLASSIFICACAO CLASS]
// 🎨 [INÍCIO: COMPONENTE - STATUSBADGE - STATUS BADGE]
export const StatusBadge: React.FC<{ status: Classificacao; className?: string }> = ({
  status,
  className = '',
}) => (
  <span className={`px-2 py-1 text-xs rounded-full font-medium ${CLASSIFICACAO_CLASS[status]} ${className}`}>
    {CLASSIFICACAO_LABEL[status]}
  </span>
);
// 🎨 [FIM: COMPONENTE - STATUSBADGE - STATUS BADGE]
// 🎨 [FIM: COMPONENTE - STATUSBADGE]
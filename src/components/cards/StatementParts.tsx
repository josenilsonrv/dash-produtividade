// 🎨 [INÍCIO: COMPONENTE - STATEMENTPARTS]
import { useMemo } from 'react';
import { useApp } from '../../context/AppContext.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { STATEMENT_STATUS_LABEL } from '../../lib/creditCardStatements.ts';
import type { CardStatement } from '../../lib/creditCardStatements.ts';
import type { Transaction } from '../../types/index.ts';

const STATUS_CLASS: Record<CardStatement['status'], string> = {
  open: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300',
  closed: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400',
  paid: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400',
  overdue: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400',
};

// 🎨 [INÍCIO: COMPONENTE - STATEMENTPARTS - STATEMENT STATUS BADGE]
export const StatementStatusBadge: React.FC<{ status: CardStatement['status'] }> = ({ status }) => (
  <span className={`px-2 py-1 text-xs rounded-full font-medium ${STATUS_CLASS[status]}`}>
    {STATEMENT_STATUS_LABEL[status]}
  </span>
);


/** Tabela de compras reutilizada pelas abas "Fatura atual" e "Compras". */
// 🎨 [FIM: COMPONENTE - STATEMENTPARTS - STATEMENT STATUS BADGE]
// 🎨 [INÍCIO: COMPONENTE - STATEMENTPARTS - PURCHASES TABLE]
export const PurchasesTable: React.FC<{ purchases: Transaction[]; emptyMessage?: string }> = ({
  purchases,
  emptyMessage = 'Nenhuma compra registrada.',
}) => {
  const { categories, formatCurrency, formatDate } = useApp();

  if (purchases.length === 0) {
    return <EmptyState icon="creditCard" title="Nenhuma compra" description={emptyMessage} />;
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead>
          <tr className="border-b border-gray-200 dark:border-gray-700">
            <th className="text-left px-3 py-2 text-xs font-semibold text-gray-500 uppercase">Data</th>
            <th className="text-left px-3 py-2 text-xs font-semibold text-gray-500 uppercase">Descrição</th>
            <th className="text-left px-3 py-2 text-xs font-semibold text-gray-500 uppercase hidden sm:table-cell">Categoria</th>
            <th className="text-left px-3 py-2 text-xs font-semibold text-gray-500 uppercase hidden md:table-cell">Parcela</th>
            <th className="text-right px-3 py-2 text-xs font-semibold text-gray-500 uppercase">Valor</th>
          </tr>
        </thead>
        <tbody>
          {purchases.map((p) => (
            <tr key={p.id} className="border-b border-gray-100 dark:border-gray-700/50">
              <td className="px-3 py-2 text-sm text-gray-500 whitespace-nowrap">{formatDate(p.date)}</td>
              <td className="px-3 py-2 text-sm text-gray-900 dark:text-white">{p.description}</td>
              <td className="px-3 py-2 text-sm text-gray-600 dark:text-gray-300 hidden sm:table-cell">
                {categories.find((c) => c.id === p.categoryId)?.name ?? '-'}
              </td>
              <td className="px-3 py-2 text-sm text-gray-600 dark:text-gray-300 hidden md:table-cell">
                {p.installmentNumber && p.installmentTotal ? `${p.installmentNumber}/${p.installmentTotal}` : '-'}
              </td>
              <td className="px-3 py-2 text-sm font-semibold text-gray-900 dark:text-white text-right whitespace-nowrap">
                {formatCurrency(p.amount)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

/** Lista compacta de faturas (próximas e histórico). */
// 🎨 [FIM: COMPONENTE - STATEMENTPARTS - PURCHASES TABLE]
// 🎨 [INÍCIO: COMPONENTE - STATEMENTPARTS - STATEMENTS TABLE]
export const StatementsTable: React.FC<{ statements: CardStatement[]; emptyMessage: string }> = ({
  statements,
  emptyMessage,
}) => {
  const { formatCurrency, formatDate } = useApp();

  if (statements.length === 0) {
    return <EmptyState icon="creditCard" title="Sem faturas" description={emptyMessage} />;
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead>
          <tr className="border-b border-gray-200 dark:border-gray-700">
            <th className="text-left px-3 py-2 text-xs font-semibold text-gray-500 uppercase">Fatura</th>
            <th className="text-left px-3 py-2 text-xs font-semibold text-gray-500 uppercase hidden sm:table-cell">Fechamento</th>
            <th className="text-left px-3 py-2 text-xs font-semibold text-gray-500 uppercase">Vencimento</th>
            <th className="text-left px-3 py-2 text-xs font-semibold text-gray-500 uppercase">Status</th>
            <th className="text-right px-3 py-2 text-xs font-semibold text-gray-500 uppercase">Total</th>
          </tr>
        </thead>
        <tbody>
          {statements.map((s) => (
            <tr key={s.referenceMonth} className="border-b border-gray-100 dark:border-gray-700/50">
              <td className="px-3 py-2 text-sm text-gray-900 dark:text-white">{s.label}</td>
              <td className="px-3 py-2 text-sm text-gray-500 whitespace-nowrap hidden sm:table-cell">{formatDate(s.closingDate)}</td>
              <td className="px-3 py-2 text-sm text-gray-500 whitespace-nowrap">{formatDate(s.dueDate)}</td>
              <td className="px-3 py-2"><StatementStatusBadge status={s.status} /></td>
              <td className="px-3 py-2 text-sm font-semibold text-gray-900 dark:text-white text-right whitespace-nowrap">
                {formatCurrency(s.total)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

/** Agrupa as compras parceladas em parcelamentos (mesma lógica da página Parcelamentos). */
export const useInstallmentGroups = (purchases: Transaction[]) =>
  useMemo(() => {
    const map = new Map<string, Transaction[]>();
    purchases
      .filter((p) => !!p.installmentGroup)
      .forEach((p) => map.set(p.installmentGroup!, [...(map.get(p.installmentGroup!) ?? []), p]));

    return [...map.entries()]
      .map(([id, items]) => {
        const sorted = [...items].sort((a, b) => (a.installmentNumber ?? 0) - (b.installmentNumber ?? 0));
        const first = sorted[0];
        const total = first?.installmentTotal ?? sorted.length;
        const paid = sorted.filter((i) => i.status === 'paid').length;
        return {
          id,
          title: (first?.description ?? 'Parcelamento').replace(/\s*-\s*Parcela.*$/i, ''),
          total,
          paid,
          monthly: first?.amount ?? 0,
          remaining: Math.max(total - paid, 0) * (first?.amount ?? 0),
          items: sorted,
        };
      })
      .sort((a, b) => b.remaining - a.remaining);
  }, [purchases]);
// 🎨 [FIM: COMPONENTE - STATEMENTPARTS - STATEMENTS TABLE]
// 🎨 [FIM: COMPONENTE - STATEMENTPARTS]

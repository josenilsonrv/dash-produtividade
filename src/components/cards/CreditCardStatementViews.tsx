// 🎨 [INÍCIO: COMPONENTE - CREDITCARDSTATEMENTVIEWS]
import { useApp } from '../../context/AppContext.tsx';
import { Card } from '../ui/Card.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { Icon } from '../../lib/icons.tsx';
import { StatementPayment } from './StatementPayment.tsx';
import { MiniStat } from '../ui/MiniStat.tsx';
import {
  PurchasesTable, StatementsTable, StatementStatusBadge, useInstallmentGroups,
} from './StatementParts.tsx';
import type { CardStatement } from '../../lib/creditCardStatements.ts';
import type { CreditCard, Transaction } from '../../types/index.ts';

/** Fatura atual: total, datas, status, pagamento e compras do ciclo. */
// 🎨 [INÍCIO: COMPONENTE - CREDITCARDSTATEMENTVIEWS - CURRENT STATEMENT VIEW]
export const CurrentStatementView: React.FC<{ card: CreditCard; statement: CardStatement }> = ({
  card,
  statement,
}) => {
  const { formatCurrency, formatDate } = useApp();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-semibold text-gray-900 dark:text-white">Fatura {statement.label}</h4>
        <StatementStatusBadge status={statement.status} />
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <MiniStat label="Total" value={formatCurrency(statement.total)} />
        <MiniStat label="Fechamento" value={formatDate(statement.closingDate)} />
        <MiniStat label="Vencimento" value={formatDate(statement.dueDate)} />
        <MiniStat
          label="Em aberto"
          value={formatCurrency(statement.openAmount)}
          tone={statement.openAmount > 0 ? 'negative' : 'positive'}
        />
      </div>

      <StatementPayment card={card} statement={statement} />

      <PurchasesTable purchases={statement.purchases} emptyMessage="Nenhuma compra nesta fatura." />
    </div>
  );
};

/** Próximas faturas: ciclos futuros alimentados pelas parcelas e compras já lançadas. */
// 🎨 [FIM: COMPONENTE - CREDITCARDSTATEMENTVIEWS - CURRENT STATEMENT VIEW]
// 🎨 [INÍCIO: COMPONENTE - CREDITCARDSTATEMENTVIEWS - FUTURE STATEMENTS VIEW]
export const FutureStatementsView: React.FC<{ statements: CardStatement[] }> = ({ statements }) => {
  const { formatCurrency } = useApp();
  const committed = statements.reduce((sum, s) => sum + s.total, 0);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <MiniStat label="Faturas futuras" value={String(statements.length)} />
        <MiniStat label="Comprometido" value={formatCurrency(committed)} />
        <MiniStat
          label="Próxima fatura"
          value={statements[0] ? `${statements[0].label} · ${formatCurrency(statements[0].total)}` : '—'}
        />
      </div>
      <StatementsTable
        statements={statements}
        emptyMessage="Sem compras parceladas ou lançamentos futuros neste cartão."
      />
    </div>
  );
};

/** Compras: todas as compras do cartão, da mais recente para a mais antiga. */
// 🎨 [FIM: COMPONENTE - CREDITCARDSTATEMENTVIEWS - FUTURE STATEMENTS VIEW]
// 🎨 [INÍCIO: COMPONENTE - CREDITCARDSTATEMENTVIEWS - CARD PURCHASES VIEW]
export const CardPurchasesView: React.FC<{ purchases: Transaction[] }> = ({ purchases }) => (
  <PurchasesTable
    purchases={[...purchases].sort((a, b) => b.date.localeCompare(a.date))}
    emptyMessage="Nenhuma compra lançada neste cartão."
  />
);

/** Parcelamentos: agrupa as compras parceladas deste cartão e mostra o progresso. */
// 🎨 [FIM: COMPONENTE - CREDITCARDSTATEMENTVIEWS - CARD PURCHASES VIEW]
// 🎨 [INÍCIO: COMPONENTE - CREDITCARDSTATEMENTVIEWS - INSTALLMENT OVERVIEW VIEW]
export const InstallmentOverviewView: React.FC<{ purchases: Transaction[] }> = ({ purchases }) => {
  const { formatCurrency, formatDate } = useApp();
  const groups = useInstallmentGroups(purchases);

  if (groups.length === 0) {
    return (
      <EmptyState
        icon="creditCard"
        title="Sem parcelamentos"
        description="Nenhuma compra parcelada neste cartão."
      />
    );
  }

  return (
    <div className="space-y-3">
      {groups.map((group) => {
        const progress = group.total > 0 ? (group.paid / group.total) * 100 : 0;
        return (
          <Card key={group.id} className="p-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div className="min-w-0">
                <p className="font-medium text-gray-900 dark:text-white truncate inline-flex items-center gap-1.5">
                  <Icon name="repeat" size={13} className="text-indigo-500" />
                  {group.title}
                </p>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {group.paid}/{group.total} parcelas • {formatCurrency(group.monthly)}/mês
                </p>
              </div>
              <div className="text-right">
                <p className="text-xs text-gray-500">Saldo devedor</p>
                <p className="text-sm font-semibold text-gray-900 dark:text-white">{formatCurrency(group.remaining)}</p>
              </div>
            </div>

            <div className="mt-3 w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2">
              <div
                className="h-2 rounded-full bg-indigo-600 transition-all duration-500"
                style={{ width: `${Math.min(progress, 100)}%` }}
              />
            </div>

            <div className="mt-3 pt-3 border-t border-gray-100 dark:border-gray-700 space-y-1.5">
              {group.items.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-3 text-sm">
                  <span className="flex items-center gap-2 min-w-0 text-gray-600 dark:text-gray-300">
                    <span
                      className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-semibold flex-shrink-0 ${
                        item.status === 'paid'
                          ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
                          : 'bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-300'
                      }`}
                    >
                      {item.installmentNumber ?? '-'}
                    </span>
                    <span className="truncate">{formatDate(item.date)}</span>
                  </span>
                  <span className={`font-medium whitespace-nowrap ${item.status === 'paid' ? 'text-green-600' : 'text-gray-500'}`}>
                    {formatCurrency(item.amount)}
                  </span>
                </div>
              ))}
            </div>
          </Card>
        );
      })}
    </div>
  );
};

/** Histórico: todas as faturas do cartão, da mais recente para a mais antiga. */
// 🎨 [FIM: COMPONENTE - CREDITCARDSTATEMENTVIEWS - INSTALLMENT OVERVIEW VIEW]
// 🎨 [INÍCIO: COMPONENTE - CREDITCARDSTATEMENTVIEWS - STATEMENT HISTORY VIEW]
export const StatementHistoryView: React.FC<{ statements: CardStatement[] }> = ({ statements }) => (
  <StatementsTable
    statements={[...statements].sort((a, b) => b.referenceMonth.localeCompare(a.referenceMonth))}
    emptyMessage="Sem faturas anteriores neste cartão."
  />
);
// 🎨 [FIM: COMPONENTE - CREDITCARDSTATEMENTVIEWS - STATEMENT HISTORY VIEW]
// 🎨 [FIM: COMPONENTE - CREDITCARDSTATEMENTVIEWS]

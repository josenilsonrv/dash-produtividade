// 🎨 [INÍCIO: COMPONENTE - STATEMENTPAYMENT]
import { useState } from 'react';
import { useApp } from '../../context/AppContext.tsx';
import { Button } from '../ui/Button.tsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import { Icon } from '../../lib/icons.tsx';
import type { CreditCard } from '../../types/index.ts';
import type { CardStatement } from '../../lib/creditCardStatements.ts';

// 🎨 [INÍCIO: COMPONENTE - STATEMENTPAYMENT - STATEMENT PAYMENT PROPS]
export interface StatementPaymentProps {
  card: CreditCard;
  statement: CardStatement;
}

/**
 * Pagamento da fatura.
 *
 * As compras do ciclo são as ÚNICAS despesas — ao pagar, elas passam para `paid`
 * (liberando o limite) e a conta escolhida é debitada. Nenhuma despesa nova é criada,
 * então o mesmo evento financeiro nunca é contado duas vezes.
 */
// 🎨 [FIM: COMPONENTE - STATEMENTPAYMENT - STATEMENT PAYMENT PROPS]
// 🎨 [INÍCIO: COMPONENTE - STATEMENTPAYMENT - STATEMENT PAYMENT]
export const StatementPayment: React.FC<StatementPaymentProps> = ({ card, statement }) => {
  const { accounts, cardStatementPayments, payCardStatement, formatCurrency, formatDate } = useApp();
  const [accountId, setAccountId] = useState(card.accountId || accounts[0]?.id || '');
  const [confirming, setConfirming] = useState(false);

  const payment = cardStatementPayments.find(
    (p) => p.cardId === card.id && p.referenceMonth === statement.referenceMonth,
  );

  if (statement.total === 0) {
    return (
      <div className="rounded-inner border border-dashed border-gray-200 dark:border-gray-700 p-4 text-sm text-gray-500 dark:text-gray-400">
        Nenhuma compra nesta fatura ainda.
      </div>
    );
  }

  if (statement.openAmount === 0) {
    return (
      <div className="flex items-center gap-2 rounded-inner border border-green-200 dark:border-green-900/40 bg-green-50 dark:bg-green-900/20 px-4 py-3 text-sm text-green-700 dark:text-green-400">
        <Icon name="badgeCheck" size={16} />
        <span>
          Fatura paga{payment ? ` em ${formatDate(payment.paidAt)}` : ''} — {formatCurrency(statement.total)}
        </span>
      </div>
    );
  }

  return (
    <>
      <div className="rounded-inner border border-gray-200 dark:border-gray-700 p-4">
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
          <div>
            <p className="text-xs text-gray-500 dark:text-gray-400">Em aberto</p>
            <p className="text-xl font-semibold text-gray-900 dark:text-white">
              {formatCurrency(statement.openAmount)}
            </p>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <select
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              aria-label="Conta de pagamento"
              className="px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="">Sem debitar conta</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>{a.name} - {a.institution}</option>
              ))}
            </select>
            <Button onClick={() => setConfirming(true)}>
              <Icon name="check" size={16} /> Pagar fatura
            </Button>
          </div>
        </div>
        <p className="text-xs text-gray-400 dark:text-gray-500 mt-2">
          Marca as compras desta fatura como quitadas e debita a conta escolhida. Nenhuma despesa nova é criada.
        </p>
      </div>

      <ConfirmDialog
        isOpen={confirming}
        title="Pagar fatura"
        message={`Confirmar o pagamento de ${formatCurrency(statement.openAmount)} da fatura de ${statement.label}?`}
        confirmLabel="Pagar"
        onConfirm={() =>
          payCardStatement({
            cardId: card.id,
            referenceMonth: statement.referenceMonth,
            amount: statement.openAmount,
            accountId: accountId || undefined,
          })
        }
        onClose={() => setConfirming(false)}
      />
    </>
  );
};
// 🎨 [FIM: COMPONENTE - STATEMENTPAYMENT - STATEMENT PAYMENT]
// 🎨 [FIM: COMPONENTE - STATEMENTPAYMENT]

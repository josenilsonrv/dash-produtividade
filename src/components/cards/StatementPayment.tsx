// 🎨 [INÍCIO: COMPONENTE - STATEMENTPAYMENT]
import { useState } from 'react';
import { useApp } from '../../context/AppContext.tsx';
import { Button } from '../ui/Button.tsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import { Icon } from '../../lib/icons.tsx';
import type { CreditCard } from '../../types/index.ts';
import type { CardStatement } from '../../lib/creditCardStatements.ts';
import { contasCorrentes } from '../../lib/saldo.ts';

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
  const {
    accounts, cardStatementPayments, payCardStatement, undoCardStatementPayment, formatCurrency,
    formatDate,
  } = useApp();
  /* §59: só contas CORRENTES pagam a fatura — é a conta que entra no Saldo. */
  const contasDePagamento = contasCorrentes(accounts);
  const [accountId, setAccountId] = useState(
    () =>
      // §59: a fatura só é paga de uma CONTA CORRENTE (é ela que entra no Saldo). A conta do cartão
      // só é pré-selecionada quando é corrente; senão, a primeira corrente da lista.
      contasDePagamento.find((a) => a.id === card.accountId)?.id ?? contasDePagamento[0]?.id ?? '',
  );
  const [confirming, setConfirming] = useState(false);
  const [confirmandoDesfazer, setConfirmandoDesfazer] = useState(false);

  const payment = cardStatementPayments.find(
    (p) => p.cardId === card.id && p.referenceMonth === statement.referenceMonth,
  );

  /** De qual conta o dinheiro saiu — o que o HISTÓRICO da fatura mostra. */
  const contaDoPagamento = payment?.accountId
    ? accounts.find((a) => a.id === payment.accountId)?.name
    : undefined;

  if (statement.total === 0) {
    return (
      <div className="rounded-inner border border-dashed border-gray-200 dark:border-gray-700 p-4 text-sm text-gray-500 dark:text-gray-400">
        Nenhuma compra nesta fatura ainda.
      </div>
    );
  }

  if (statement.openAmount === 0) {
    return (
      <>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-inner border border-green-200 dark:border-green-900/40 bg-green-50 dark:bg-green-900/20 px-4 py-3 text-sm text-green-700 dark:text-green-400">
          <span className="flex items-center gap-2 min-w-0">
            <Icon name="badgeCheck" size={16} />
            <span className="min-w-0">
              Fatura paga{payment ? ` em ${formatDate(payment.paidAt)}` : ''} — {formatCurrency(statement.total)}
              {/* §D2: o HISTÓRICO diz de qual conta o dinheiro saiu... */}
              {payment && (
                <span className="block text-xs text-green-600/80 dark:text-green-400/80">
                  {contaDoPagamento
                    ? `Debitado da conta ${contaDoPagamento} — o lançamento está em Transações.`
                    : 'Sem débito em conta — nenhum lançamento foi criado.'}
                </span>
              )}
            </span>
          </span>
          {/* ...e permite DESFAZER (a conta é estornada e o ciclo reabre). */}
          {payment && (
            <button
              type="button"
              onClick={() => setConfirmandoDesfazer(true)}
              title="Desfazer o pagamento desta fatura"
              aria-label="Desfazer o pagamento desta fatura"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-gray-600 dark:text-gray-300 hover:bg-white dark:hover:bg-gray-700 transition-colors flex-shrink-0"
            >
              <Icon name="refresh" size={13} /> Desfazer
            </button>
          )}
        </div>

        <ConfirmDialog
          isOpen={confirmandoDesfazer}
          title="Desfazer pagamento"
          message={
            payment
              ? `Desfazer o pagamento de ${formatCurrency(payment.amount)}? A conta ${
                  contaDoPagamento ? `"${contaDoPagamento}"` : 'escolhida'
                } volta a ter o valor e a fatura reabre.`
              : ''
          }
          confirmLabel="Desfazer"
          onConfirm={() => {
            if (payment) void undoCardStatementPayment(payment.id);
          }}
          onClose={() => setConfirmandoDesfazer(false)}
        />
      </>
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
              {contasDePagamento.map((a) => (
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
          Só contas correntes aparecem aqui: é a conta que entra no Saldo (§59).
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

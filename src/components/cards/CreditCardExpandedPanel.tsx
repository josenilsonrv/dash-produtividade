// 🎨 [INÍCIO: COMPONENTE - CREDITCARDEXPANDEDPANEL]
import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { useApp } from '../../context/AppContext.tsx';
import { Card } from '../ui/Card.tsx';
import { SegmentedControl } from '../ui/SegmentedControl.tsx';
import { Icon } from '../../lib/icons.tsx';
import { MiniStat } from '../ui/MiniStat.tsx';
import {
  CardPurchasesView, CurrentStatementView, FutureStatementsView,
  InstallmentOverviewView, StatementHistoryView,
} from './CreditCardStatementViews.tsx';
import {
  cardPurchases, currentStatementForCard, futureStatementsForCard, openCardAmount, statementsForCard,
} from '../../lib/creditCardStatements.ts';
import { useConsultaFatiada } from '../../services/queries.ts';
import type { CreditCard, Transaction } from '../../types/index.ts';

// 🎨 [INÍCIO: COMPONENTE - CREDITCARDEXPANDEDPANEL - CARD TAB]
type CardTab = 'current' | 'future' | 'purchases' | 'installments' | 'history';
// 🎨 [FIM: COMPONENTE - CREDITCARDEXPANDEDPANEL - CARD TAB]

// 🎨 [INÍCIO: COMPONENTE - CREDITCARDEXPANDEDPANEL - CREDIT CARD EXPANDED PANEL PROPS]
export interface CreditCardExpandedPanelProps {
  card: CreditCard;
  onCollapse: () => void;
}

/**
 * Painel de gestão do cartão, aberto INLINE (sem trocar de rota, sem modal).
 * Todos os valores são derivados das compras reais — nada é fixo (§28).
 */
// 🎨 [FIM: COMPONENTE - CREDITCARDEXPANDEDPANEL - CREDIT CARD EXPANDED PANEL PROPS]
// 🎨 [INÍCIO: COMPONENTE - CREDITCARDEXPANDEDPANEL - CREDIT CARD EXPANDED PANEL]
export const CreditCardExpandedPanel: React.FC<CreditCardExpandedPanelProps> = ({ card, onCollapse }) => {
  const { cardStatementPayments, formatCurrency, formatDate } = useApp();
  const [tab, setTab] = useState<CardTab>('current');

  // FATIA por `cardId` (§T3): o painel só precisa das transações DESTE cartão, não da coleção inteira.
  const { dados } = useConsultaFatiada<Transaction[]>('transactions', { cardId: card.id });
  const transactions = useMemo(() => dados ?? [], [dados]);

  const statement = useMemo(
    () => currentStatementForCard(card, transactions, cardStatementPayments),
    [card, transactions, cardStatementPayments],
  );
  const future = useMemo(
    () => futureStatementsForCard(card, transactions, cardStatementPayments),
    [card, transactions, cardStatementPayments],
  );
  const statements = useMemo(
    () => statementsForCard(card, transactions, cardStatementPayments),
    [card, transactions, cardStatementPayments],
  );
  const purchases = useMemo(() => cardPurchases(card.id, transactions), [card.id, transactions]);
  const limitUsed = useMemo(
    () => openCardAmount(card, transactions, cardStatementPayments),
    [card, transactions, cardStatementPayments],
  );
  const limitAvailable = Math.max(card.limit - limitUsed, 0);

  const tabs = [
    { value: 'current' as CardTab, label: 'Fatura atual' },
    { value: 'future' as CardTab, label: 'Próximas' },
    { value: 'purchases' as CardTab, label: 'Compras' },
    { value: 'installments' as CardTab, label: 'Parcelamentos' },
    { value: 'history' as CardTab, label: 'Histórico' },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.2 }}
    >
      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="font-semibold text-gray-900 dark:text-white inline-flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: card.color }} />
              {card.name}
              <span className="text-xs font-mono text-gray-400">****{card.last4}</span>
            </p>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {card.bank} • Fecha dia {card.closingDay} • Vence dia {card.dueDay}
            </p>
          </div>
          <button
            onClick={onCollapse}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium text-gray-500 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-colors"
          >
            Recolher <Icon name="chevronUp" size={15} />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
          <MiniStat label="Fatura atual" value={formatCurrency(statement.total)} />
          <MiniStat label="Limite usado" value={formatCurrency(limitUsed)} />
          <MiniStat label="Disponível" value={formatCurrency(limitAvailable)} />
          <MiniStat label="Vencimento" value={formatDate(statement.dueDate)} />
        </div>

        <div className="mt-4 overflow-x-auto">
          <SegmentedControl
            ariaLabel="Seções do cartão"
            options={tabs}
            value={tab}
            onChange={setTab}
            size="sm"
            className="min-w-max"
          />
        </div>

        <div className="mt-4 pt-4 border-t border-gray-200/80 dark:border-gray-700/70">
          {tab === 'current' && <CurrentStatementView card={card} statement={statement} />}
          {tab === 'future' && <FutureStatementsView statements={future} />}
          {tab === 'purchases' && <CardPurchasesView purchases={purchases} />}
          {tab === 'installments' && <InstallmentOverviewView purchases={purchases} />}
          {tab === 'history' && <StatementHistoryView statements={statements} />}
        </div>
      </Card>
    </motion.div>
  );
};
// 🎨 [FIM: COMPONENTE - CREDITCARDEXPANDEDPANEL - CREDIT CARD EXPANDED PANEL]
// 🎨 [FIM: COMPONENTE - CREDITCARDEXPANDEDPANEL]

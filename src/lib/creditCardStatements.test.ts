// ⚙️ [INÍCIO: LIB - CREDITCARDSTATEMENTS]
import { describe, expect, it } from 'vitest';
import {
  cardPurchases,
  currentStatementForCard,
  cycleForMonth,
  openCardAmount,
  referenceMonthForDate,
  shiftMonth,
  statementLabel,
  statementsForCard,
} from './creditCardStatements.ts';
import { todayISO } from './format.ts';
import type { CardStatementPayment, CreditCard, Transaction } from '../types/index.ts';

/** Paridade com `backend/app/domain/statements.py`. */
const card: CreditCard = {
  id: 'card1',
  name: 'Nubank',
  bank: 'Nubank',
  brand: 'Mastercard',
  limit: 15000,
  closingDay: 22,
  dueDay: 5,
  last4: '1234',
  color: '#6366f1',
  accountId: 'acc1',
};

const purchase = (overrides: Partial<Transaction> = {}): Transaction => ({
  id: 't1',
  type: 'expense',
  description: 'Compra',
  amount: 100,
  date: '2025-01-10',
  categoryId: 'cat1',
  accountId: 'acc1',
  cardId: 'card1',
  status: 'pending',
  tags: [],
  isFixed: false,
  ...overrides,
});

// 🧪 [INÍCIO: TESTE - CREDIT CARD STATEMENTS CICLO DA FATURA]
describe('creditCardStatements — ciclo da fatura', () => {
  it('referenceMonthForDate considera o dia de fechamento', () => {
    expect(referenceMonthForDate('2025-01-22', 22)).toBe('2025-01');
    expect(referenceMonthForDate('2025-01-23', 22)).toBe('2025-02');
    expect(referenceMonthForDate('2025-01-05', 22)).toBe('2025-01');
    expect(referenceMonthForDate('2025-12-25', 22)).toBe('2026-01');
  });

  it('cycleForMonth monta o período, o fechamento e o vencimento', () => {
    const cycle = cycleForMonth('2025-02', 22, 29);
    expect(cycle.periodStart).toBe('2025-01-23');
    expect(cycle.closingDate).toBe('2025-02-22');
    expect(cycle.dueDate).toBe('2025-02-28'); // 29/02/2025 não existe

    const outro = cycleForMonth('2025-01', 22, 5);
    expect(outro.closingDate).toBe('2025-01-22');
    expect(outro.dueDate).toBe('2025-02-05'); // vence no mês seguinte
    expect(outro.periodStart).toBe('2024-12-23');
  });

  it('shiftMonth anda para frente e para trás', () => {
    expect(shiftMonth('2025-01', 1)).toBe('2025-02');
    expect(shiftMonth('2025-01', -1)).toBe('2024-12');
    expect(shiftMonth('2025-12', 1)).toBe('2026-01');
  });

  it('statementLabel usa o nome do mês em português', () => {
    expect(statementLabel('2025-01')).toBe('Janeiro 2025');
    expect(statementLabel('2025-09')).toBe('Setembro 2025');
  });
});
// 🧪 [FIM: TESTE - CREDIT CARD STATEMENTS CICLO DA FATURA]

// 🧪 [INÍCIO: TESTE - CREDIT CARD STATEMENTS COMPRAS E VALOR EM AB]
describe('creditCardStatements — compras e valor em aberto', () => {
  it('cardPurchases filtra por cartão, tipo e ignora canceladas', () => {
    const transactions = [
      purchase({ id: 't1' }),
      purchase({ id: 't2', status: 'paid' }),
      purchase({ id: 't3', status: 'cancelled' }),
      purchase({ id: 't4', type: 'income' }),
      purchase({ id: 't5', cardId: 'card2' }),
    ];

    expect(cardPurchases('card1', transactions).map((t) => t.id)).toEqual(['t1', 't2']);
  });

  it('openCardAmount soma os ciclos SEM pagamento registrado (§11.3)', () => {
    const transactions = [
      purchase({ id: 't1', amount: 100, status: 'pending' }),
      purchase({ id: 't2', amount: 50, status: 'paid' }),
      purchase({ id: 't3', amount: 30, status: 'overdue' }),
      purchase({ id: 't4', amount: 70, status: 'cancelled' }),
    ];

    // Sem pagamento, o `status` da compra nao quita a fatura: t1, t2 e t3 entram pelo total.
    expect(openCardAmount(card, transactions)).toBe(180);
  });

  it('openCardAmount zera o ciclo pago e mantem o ciclo em aberto', () => {
    const transactions = [
      purchase({ id: 't1', amount: 100, date: '2025-01-10' }),
      purchase({ id: 't2', amount: 40, date: '2025-02-10' }),
    ];
    const payments: CardStatementPayment[] = [
      { id: 'p1', cardId: 'card1', referenceMonth: '2025-01', paidAt: '2025-02-05', amount: 100 },
    ];

    // 10/01 e 10/02 caem em ciclos diferentes (fechamento dia 22).
    expect(openCardAmount(card, transactions, payments)).toBe(40);
  });

  it('currentStatementForCard usa o ciclo atual e soma só as compras dele', () => {
    const hoje = todayISO();
    const transactions = [
      purchase({ id: 'hoje', amount: 42, date: hoje }),
      purchase({ id: 'antiga', amount: 999, date: '2020-01-10', status: 'paid' }),
    ];

    const statement = currentStatementForCard(card, transactions);
    expect(statement.cardId).toBe('card1');
    expect(statement.referenceMonth).toBe(referenceMonthForDate(hoje, card.closingDay));
    expect(statement.purchases.map((t) => t.id)).toEqual(['hoje']);
    expect(statement.total).toBe(42);
  });

  it('a fatura fica "paga" pelo CardStatementPayment do ciclo, não pelo status da compra', () => {
    const hoje = todayISO();
    const compraPaga: Transaction = purchase({ id: 't1', amount: 100, date: hoje, status: 'paid' });

    // §D1=A: compra `paid` do provedor NAO quita a fatura.
    const aberta = currentStatementForCard(card, [compraPaga]);
    expect(aberta.status).not.toBe('paga');
    expect(aberta.openAmount).toBe(100);

    // O pagamento do ciclo é o que quita.
    const refAtual = referenceMonthForDate(hoje, card.closingDay);
    const pago = currentStatementForCard(card, [compraPaga], [
      { id: 'p1', cardId: 'card1', referenceMonth: refAtual, paidAt: hoje, amount: 100 },
    ]);
    expect(pago.status).toBe('paga');
    expect(pago.paidAmount).toBe(100);
    expect(pago.openAmount).toBe(0);
    expect(pago.daysOverdue).toBe(0);
  });

  it('fatura ATRASADA traz os dias corridos de atraso (`daysOverdue`)', () => {
    // Ciclo de 3 meses atrás: já fechou, já venceu e nunca foi pago.
    const ref = shiftMonth(referenceMonthForDate(todayISO(), card.closingDay), -3);
    const antiga = purchase({ id: 'antiga', amount: 100, date: `${ref}-05` });
    const atrasada = statementsForCard(card, [antiga]).find((s) => s.referenceMonth === ref);

    expect(atrasada?.status).toBe('atrasada');
    expect(atrasada?.daysOverdue ?? 0).toBeGreaterThan(0);
  });
});
// 🧪 [FIM: TESTE - CREDIT CARD STATEMENTS COMPRAS E VALOR EM AB]
// ⚙️ [FIM: LIB - CREDITCARDSTATEMENTS]

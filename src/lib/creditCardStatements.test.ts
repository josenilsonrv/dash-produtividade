import { describe, expect, it } from 'vitest';
import {
  cardPurchases,
  currentStatementForCard,
  cycleForMonth,
  openCardAmount,
  referenceMonthForDate,
  shiftMonth,
  statementLabel,
} from './creditCardStatements.ts';
import { todayISO } from './format.ts';
import type { CreditCard, Transaction } from '../types/index.ts';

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

  it('openCardAmount soma apenas o que ainda não foi pago', () => {
    const transactions = [
      purchase({ id: 't1', amount: 100, status: 'pending' }),
      purchase({ id: 't2', amount: 50, status: 'paid' }),
      purchase({ id: 't3', amount: 30, status: 'overdue' }),
      purchase({ id: 't4', amount: 70, status: 'cancelled' }),
    ];

    expect(openCardAmount('card1', transactions)).toBe(130);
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
});

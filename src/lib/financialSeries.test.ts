import { describe, expect, it } from 'vitest';
import { expectedTotals } from './financialSeries.ts';
import type { Transaction } from '../types/index.ts';

/**
 * O "previsto" do Dashboard (Receitas Previstas / Saldo Projetado).
 *
 * Antes esses cards usavam valores fixos (`formatCurrency(8500)`), que apareciam mesmo com o
 * sistema zerado. Agora saem dos lançamentos pendentes/atrasados do mês.
 */
const lancamento = (overrides: Partial<Transaction> = {}): Transaction => ({
  id: 't1',
  type: 'expense',
  description: 'Conta',
  amount: 100,
  date: '2025-01-10',
  categoryId: 'cat1',
  accountId: 'acc1',
  status: 'pending',
  tags: [],
  isFixed: false,
  ...overrides,
});

describe('financialSeries — expectedTotals', () => {
  it('sem lançamento nenhum, o previsto é zero', () => {
    expect(expectedTotals([], '2025-01')).toEqual({ income: 0, expense: 0, net: 0 });
  });

  it('conta apenas o que está PENDENTE/ATRASADO do mês pedido', () => {
    const resumo = expectedTotals(
      [
        lancamento({ id: 'a', type: 'income', amount: 8500, status: 'pending' }),
        lancamento({ id: 'b', type: 'expense', amount: 2200, status: 'overdue' }),
        lancamento({ id: 'c', type: 'expense', amount: 500, status: 'paid' }),
        lancamento({ id: 'd', type: 'income', amount: 1000, status: 'paid' }),
        lancamento({ id: 'e', type: 'income', amount: 3000, status: 'pending', date: '2025-02-05' }),
        lancamento({ id: 'f', type: 'transfer', amount: 700, status: 'pending' }),
      ],
      '2025-01',
    );

    expect(resumo).toEqual({ income: 8500, expense: 2200, net: 6300 });
  });

  it('saldo projetado = saldo atual + previsto (zero quando não há pendências)', () => {
    const saldoAtual = 1234.56;
    const resumo = expectedTotals([lancamento({ status: 'paid' })], '2025-01');

    expect(saldoAtual + resumo.net).toBe(1234.56);
  });
});

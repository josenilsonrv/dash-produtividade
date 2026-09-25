// ⚙️ [INÍCIO: LIB - TOTALS]
import { describe, expect, it } from 'vitest';
import { contaComoDespesa, isPaid, monthTotals, totalByType } from './totals.ts';
import type { Transaction } from '../types/index.ts';

const tx = (overrides: Partial<Transaction> = {}): Transaction => ({
  id: 't1',
  type: 'expense',
  description: 'Lançamento',
  amount: 10,
  date: '2026-09-10',
  categoryId: 'cat1',
  accountId: 'acc1',
  status: 'paid',
  tags: [],
  isFixed: false,
  ...overrides,
});

describe('totals — fonte única dos totais (§3.1)', () => {
  it('soma APENAS o que está pago', () => {
    const totals = monthTotals([
      tx({ type: 'income', amount: 100 }),
      tx({ type: 'expense', amount: 30 }),
      tx({ type: 'expense', amount: 999, status: 'pending' }),
    ]);
    expect(totals).toEqual({ receitas: 100, despesas: 30, saldo: 70 });
  });

  it('transferência é NEUTRA (não entra em receita nem despesa)', () => {
    expect(monthTotals([tx({ type: 'transfer', amount: 500 })])).toEqual({
      receitas: 0,
      despesas: 0,
      saldo: 0,
    });
  });

  it('mês vazio é zero', () => {
    expect(monthTotals([])).toEqual({ receitas: 0, despesas: 0, saldo: 0 });
  });

  it('totalByType soma só um tipo, e só o pago', () => {
    const lista = [
      tx({ type: 'income', amount: 10 }),
      tx({ type: 'income', amount: 5, status: 'pending' }),
      tx({ type: 'expense', amount: 7 }),
    ];
    expect(totalByType(lista, 'income')).toBe(10);
    expect(totalByType(lista, 'expense')).toBe(7);
  });

  it('isPaid é a definição única de "aconteceu"', () => {
    expect(isPaid(tx({ status: 'paid' }))).toBe(true);
    expect(isPaid(tx({ status: 'pending' }))).toBe(false);
  });

  it('compra no cartão entra como DESPESA por competência, mesmo pendente (§D7/§11.1)', () => {
    const compra = tx({ type: 'expense', amount: 250, status: 'pending', cardId: 'card1' });
    expect(contaComoDespesa(compra)).toBe(true);

    const totals = monthTotals([
      tx({ type: 'income', amount: 1000 }),
      compra,
      // Despesa pendente SEM cartão não é despesa ainda (não aconteceu no caixa).
      tx({ type: 'expense', amount: 999, status: 'pending' }),
    ]);
    expect(totals).toEqual({ receitas: 1000, despesas: 250, saldo: 750 });
    expect(totalByType([compra], 'expense')).toBe(250);
  });

  it('compra no cartão PAGA também entra uma única vez', () => {
    const compra = tx({ type: 'expense', amount: 80, status: 'paid', cardId: 'card1' });
    expect(monthTotals([compra])).toEqual({ receitas: 0, despesas: 80, saldo: -80 });
  });
});
// ⚙️ [FIM: LIB - TOTALS]

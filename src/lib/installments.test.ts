import { describe, expect, it } from 'vitest';
import {
  buildInstallmentGroups,
  installmentsMonthlyCommitted,
  installmentsRemaining,
} from './installments.ts';
import type { Transaction } from '../types/index.ts';

/**
 * Guardas dos indicadores de parcelamento.
 *
 * O "Parcelamentos Futuros" do Dashboard tem de sair da MESMA conta da tela de Parcelamentos
 * — antes ele era um número fixo no código (`formatCurrency(1300)`), que aparecia mesmo com o
 * sistema todo zerado.
 */
const parcela = (overrides: Partial<Transaction> = {}): Transaction => ({
  id: 't1',
  type: 'expense',
  description: 'Notebook - Parcela 1/10',
  amount: 300,
  date: '2025-01-10',
  categoryId: 'cat11',
  accountId: 'acc1',
  cardId: 'card1',
  status: 'paid',
  tags: [],
  isFixed: false,
  installmentGroup: 'inst1',
  installmentNumber: 1,
  installmentTotal: 10,
  ...overrides,
});

describe('installments — agrupamento (fonte única)', () => {
  it('agrupa por `installmentGroup` e calcula o progresso', () => {
    const grupos = buildInstallmentGroups([
      parcela({ id: 'a', installmentNumber: 1, status: 'paid' }),
      parcela({ id: 'b', installmentNumber: 2, status: 'paid' }),
      parcela({ id: 'c', installmentNumber: 3, status: 'pending', date: '2025-03-10' }),
      parcela({ id: 'd', installmentNumber: 4, status: 'overdue', date: '2025-04-10' }),
      parcela({ id: 'e', installmentNumber: 5, status: 'cancelled', date: '2025-05-10' }),
    ]);

    expect(grupos).toHaveLength(1);
    const grupo = grupos[0];
    expect(grupo.title).toBe('Notebook');
    expect(grupo.total).toBe(10);
    expect(grupo.paid).toBe(2);
    expect(grupo.cancelled).toBe(1);
    expect(grupo.paidAmount).toBe(600);
    expect(grupo.openItems).toHaveLength(2);
    // Só as EM ABERTO (pendente + atrasada): a paga e a cancelada não são dívida futura.
    expect(grupo.remaining).toBe(600);
  });

  it('ordena do maior saldo devedor para o menor', () => {
    const grupos = buildInstallmentGroups([
      parcela({ id: 'x1', installmentGroup: 'inst1', installmentNumber: 1, amount: 100, status: 'pending' }),
      parcela({ id: 'y1', installmentGroup: 'inst2', installmentNumber: 1, amount: 900, status: 'pending' }),
    ]);

    expect(grupos.map((g) => g.id)).toEqual(['inst2', 'inst1']);
  });

  it('soma as parcelas em aberto pelo valor REAL de cada uma', () => {
    // Última parcela ajustada (arredondamento): a soma não pode assumir N x valor da 1ª.
    const grupos = buildInstallmentGroups([
      parcela({ id: 'a', installmentNumber: 1, amount: 300, status: 'paid' }),
      parcela({ id: 'b', installmentNumber: 2, amount: 250.5, status: 'pending' }),
    ]);

    expect(grupos[0].monthly).toBe(300);
    expect(grupos[0].remaining).toBe(250.5);
  });

  it('ignora lançamentos sem `installmentGroup`', () => {
    expect(buildInstallmentGroups([parcela({ installmentGroup: undefined })])).toEqual([]);
  });
});

describe('installments — indicadores do Dashboard', () => {
  it('sem parcelamento o previsto é ZERO (nada de valor fixo)', () => {
    expect(installmentsRemaining([])).toBe(0);
    expect(installmentsMonthlyCommitted([])).toBe(0);
  });

  it('com tudo pago ou cancelado o saldo devedor é ZERO', () => {
    const quitado = [
      parcela({ id: 'a', installmentNumber: 1, status: 'paid' }),
      parcela({ id: 'b', installmentNumber: 2, status: 'cancelled' }),
    ];

    expect(installmentsRemaining(quitado)).toBe(0);
    expect(installmentsMonthlyCommitted(quitado)).toBe(0);
  });

  it('soma o saldo devedor e o comprometimento mensal dos grupos ativos', () => {
    const lancamentos = [
      parcela({ id: 'a', installmentGroup: 'inst1', installmentNumber: 1, amount: 300, status: 'paid' }),
      parcela({ id: 'b', installmentGroup: 'inst1', installmentNumber: 2, amount: 300, status: 'pending' }),
      parcela({ id: 'c', installmentGroup: 'inst2', installmentNumber: 1, amount: 150, status: 'pending' }),
      parcela({ id: 'd', installmentGroup: 'inst2', installmentNumber: 2, amount: 150, status: 'pending' }),
    ];

    expect(installmentsRemaining(lancamentos)).toBe(600);
    expect(installmentsMonthlyCommitted(lancamentos)).toBe(450);
  });
});

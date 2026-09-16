import { describe, expect, it } from 'vitest';
import {
  averageTicket,
  categoryBreakdown,
  costCenterBreakdown,
  monthOverMonthVariation,
  reportSection,
  reportSections,
  statusBreakdown,
  usageShare,
} from './reportSections.ts';
import type { Category, CostCenter, Transaction } from '../types/index.ts';

const tx = (overrides: Partial<Transaction> = {}): Transaction => ({
  id: 't1',
  type: 'expense',
  description: 'Compra',
  amount: 100,
  date: '2025-06-10',
  categoryId: 'cat1',
  accountId: 'acc1',
  status: 'paid',
  tags: [],
  isFixed: false,
  ...overrides,
});

const cat = (id: string, name: string): Category => ({
  id,
  name,
  icon: 'receipt',
  color: '#000000',
  type: 'expense',
  subcategories: [],
});

const cc = (id: string, name: string): CostCenter => ({ id, name });

describe('reportSections', () => {
  it('usa "Custos" na Empresa e "Despesas" no Pessoal', () => {
    expect(reportSections('business').find((s) => s.kind === 'expense')?.title).toBe('Custos');
    expect(reportSections('personal').find((s) => s.kind === 'expense')?.title).toBe('Despesas');
  });

  it('lista os 8 relatórios e resolve a configuração pelo kind', () => {
    expect(reportSections('personal')).toHaveLength(8);
    expect(reportSection('personal', 'income').title).toBe('Receitas');
  });
});

describe('statusBreakdown', () => {
  it('separa por situação e não conta cancelados no previsto', () => {
    const rows = [
      tx({ id: 'a', type: 'income', status: 'paid', amount: 100 }),
      tx({ id: 'b', type: 'income', status: 'pending', amount: 50 }),
      tx({ id: 'c', type: 'income', status: 'overdue', amount: 30 }),
      tx({ id: 'd', type: 'income', status: 'cancelled', amount: 999 }),
      tx({ id: 'e', type: 'expense', status: 'paid', amount: 70 }),
    ];
    const result = statusBreakdown(rows, 'income');
    expect(result.paid).toBe(100);
    expect(result.pending).toBe(50);
    expect(result.overdue).toBe(30);
    expect(result.cancelled).toBe(999);
    expect(result.expected).toBe(180);
  });
});

describe('categoryBreakdown', () => {
  it('agrupa, ordena do maior para o menor e calcula a participação (contrato §3)', () => {
    const rows = [
      tx({ id: 'a', amount: 100, categoryId: 'c1' }),
      tx({ id: 'b', amount: 50, categoryId: 'c1' }),
      // Despesa pendente SEM cartão é PREVISTO: NÃO entra na composição de despesa.
      tx({ id: 'c', amount: 50, categoryId: 'c2', status: 'pending' }),
      tx({ id: 'd', amount: 999, categoryId: 'c2', status: 'cancelled' }),
      tx({ id: 'e', amount: 10, categoryId: 'c1', type: 'income' }),
    ];
    const result = categoryBreakdown(rows, 'expense', [cat('c1', 'Mercado'), cat('c2', 'Transporte')]);
    expect(result.map((r) => r.name)).toEqual(['Mercado']);
    expect(result[0].value).toBe(150);
    expect(result[0].count).toBe(2);
    expect(result[0].share).toBeCloseTo(100);
  });

  it('a compra de CARTÃO pendente entra na composição (competência, §D7)', () => {
    const rows = [tx({ amount: 200, categoryId: 'c1', status: 'pending', cardId: 'card1' })];
    const result = categoryBreakdown(rows, 'expense', [cat('c1', 'Mercado')]);
    expect(result[0].value).toBe(200);
  });

  it('rotula categoria desconhecida', () => {
    const result = categoryBreakdown([tx({ categoryId: 'x' })], 'expense', []);
    expect(result[0].name).toBe('Sem categoria');
  });
});

describe('costCenterBreakdown', () => {
  it('agrupa por centro de custo e rotula os sem centro', () => {
    const rows = [tx({ id: 'a', amount: 100, costCenterId: 'cc1' }), tx({ id: 'b', amount: 100 })];
    const result = costCenterBreakdown(rows, 'expense', [cc('cc1', 'Marketing')]);
    expect(result.find((r) => r.name === 'Marketing')?.value).toBe(100);
    expect(result.find((r) => r.name === 'Sem centro de custo')?.value).toBe(100);
  });
});

describe('averageTicket', () => {
  it('é a média dos lançamentos do tipo, ignorando cancelados', () => {
    const rows = [tx({ amount: 100 }), tx({ id: 'b', amount: 200 }), tx({ id: 'c', amount: 999, status: 'cancelled' })];
    expect(averageTicket(rows, 'expense')).toBe(150);
  });

  it('é zero sem lançamentos', () => {
    expect(averageTicket([], 'expense')).toBe(0);
  });
});

describe('monthOverMonthVariation', () => {
  it('compara o mês corrente com o anterior', () => {
    const reference = new Date(2025, 5, 15); // junho/2025
    const rows = [tx({ id: 'a', date: '2025-06-10', amount: 150 }), tx({ id: 'b', date: '2025-05-10', amount: 100 })];
    expect(monthOverMonthVariation(rows, 'expense', reference)).toBeCloseTo(50);
  });

  it('devolve 0 quando não há base de comparação', () => {
    const reference = new Date(2025, 5, 15);
    expect(monthOverMonthVariation([tx({ date: '2025-06-10', amount: 150 })], 'expense', reference)).toBe(0);
  });
});

describe('usageShare', () => {
  it('limita a 100% e devolve 0 sem limite', () => {
    expect(usageShare(50, 100)).toBe(50);
    expect(usageShare(200, 100)).toBe(100);
    expect(usageShare(50, 0)).toBe(0);
  });
});

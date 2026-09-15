import { describe, expect, it } from 'vitest';
import { restoredTransaction } from './restore.ts';
import type { Category, Transaction } from '../types/index.ts';

const CATEGORIAS: Category[] = [
  { id: 'cat2', name: 'Alimentação', icon: 'utensils', color: '#000', type: 'expense', subcategories: [] },
  { id: 'cat9', name: 'Outros', icon: 'folder', color: '#000', type: 'expense', subcategories: [] },
] as Category[];

const tx = (campos: Partial<Transaction>): Transaction =>
  ({
    id: 't1',
    workspaceId: 'w1',
    type: 'expense',
    description: 'Padaria da esquina',
    amount: 25,
    date: '2026-09-10',
    categoryId: 'cat9',
    accountId: 'a1',
    status: 'paid',
    tags: [],
    source: 'ofx',
    originalDescription: 'COMPRA CARTAO XYZ 123',
    categorySource: 'manual',
    ...campos,
  }) as Transaction;

const entrar = (campos: Partial<Transaction>) => ({
  transaction: tx(campos),
  categories: CATEGORIAS,
  transactions: [] as Transaction[],
  rules: [],
});

describe('Restaurar (§53)', () => {
  it('restaurar CATEGORIAS desfaz a escolha manual e volta à automática', () => {
    const resultado = restoredTransaction('categories', entrar({}));
    expect(resultado?.categoryId).toBe('cat2');
    expect(resultado?.categorySource).not.toBe('manual');
    // Não mexe no título: restaurar categoria é só categoria.
    expect(resultado?.description).toBeUndefined();
  });

  it('restaurar DADOS devolve o título original e reclassifica pelo nome de origem', () => {
    const resultado = restoredTransaction('data', entrar({}));
    expect(resultado?.description).toBe('COMPRA CARTAO XYZ 123');
    expect(resultado?.categoryId).toBe('cat2');
  });

  it('não restaura quando não há nada a restaurar', () => {
    // Já está na automática e o título é igual ao original: gravar seria só ruído.
    expect(
      restoredTransaction('data', entrar({
        description: 'COMPRA CARTAO XYZ 123',
        categoryId: 'cat2',
        categorySource: 'keyword',
      })),
    ).toBeNull();
    expect(
      restoredTransaction('categories', entrar({ categoryId: 'cat2', categorySource: 'keyword' })),
    ).toBeNull();
  });

  it('sem nome original guardado, restaurar dados só mexe na categoria', () => {
    const resultado = restoredTransaction('data', entrar({ originalDescription: '' }));
    expect(resultado?.description).toBeUndefined();
    expect(resultado?.categoryId).toBe('cat2');
  });

  it('transferência não tem o que restaurar', () => {
    expect(restoredTransaction('categories', entrar({ type: 'transfer' }))).toBeNull();
    expect(restoredTransaction('data', entrar({ type: 'transfer' }))).toBeNull();
  });
});

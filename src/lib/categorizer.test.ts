import { describe, expect, it } from 'vitest';
import { bestCategoryId, fatorPreferencial, resolveCategory, ruleCategoryId } from './categorizer.ts';
import type { Category, CategoryRule } from '../types/index.ts';

const CATEGORIAS = [
  { id: 'c1', name: 'Transporte', icon: 'car', color: '#6366f1', type: 'expense', subcategories: [] },
  { id: 'c2', name: 'Alimentação', icon: 'car', color: '#6366f1', type: 'expense', subcategories: [] },
] as unknown as Category[];

const REGRA: CategoryRule = {
  id: 'r1',
  kind: 'merchant',
  pattern: 'Uber do Brasil',
  matchKey: 'uber do brasil',
  aliases: [],
  categoryId: 'c1',
  type: 'expense',
  source: '',
  active: true,
  createdAt: '',
  updatedAt: '',
};

describe('categorização persistente (§45)', () => {
  it('a regra vence a legenda que mudou', () => {
    expect(ruleCategoryId('UBER *TRIP BRASIL', 'expense', [REGRA])).toBe('c1');
  });

  it('a regra vence o aprendizado e as palavras-chave', () => {
    expect(bestCategoryId('Uber do Brasil', 'expense', CATEGORIAS, [], [REGRA])).toBe('c1');
  });

  it('regra de despesa não categoriza receita', () => {
    expect(ruleCategoryId('Uber do Brasil', 'income', [REGRA])).toBeUndefined();
  });

  it('regra pausada é ignorada', () => {
    expect(ruleCategoryId('Uber do Brasil', 'expense', [{ ...REGRA, active: false }])).toBeUndefined();
  });

  it('casamento por alias aprendido', () => {
    expect(ruleCategoryId('UBER *TRIP 9931', 'expense', [{ ...REGRA, aliases: ['uber trip'] }])).toBe('c1');
  });

  it('regra restrita a um provedor não vaza para o arquivo (§45)', () => {
    const doMp: CategoryRule = { ...REGRA, source: 'mercadopago' };

    expect(ruleCategoryId('Uber do Brasil', 'expense', [doMp], 'csv')).toBeUndefined();
    expect(ruleCategoryId('Uber do Brasil', 'expense', [doMp], 'mercadopago')).toBe('c1');
    // Sem origem na regra, vale para todos — inclusive o arquivo.
    expect(ruleCategoryId('Uber do Brasil', 'expense', [REGRA], 'csv')).toBe('c1');
  });

  it('resolveCategory devolve o RASTRO da decisão (§46)', () => {
    expect(resolveCategory('UBER *TRIP BRASIL', 'expense', CATEGORIAS, [], [REGRA], 'csv')).toEqual({
      categoryId: 'c1',
      source: 'rule',
    });
    expect(resolveCategory('Uber do Brasil', 'expense', CATEGORIAS, [], []).source).toBe('keyword');
    expect(resolveCategory('Descrição sem palavra-chave', 'expense', CATEGORIAS, [], []).source).toBe('fallback');
  });

  it('fator preferencial é estabelecimento > pessoa > instituição', () => {
    const fator = fatorPreferencial([
      { kind: 'institution', name: 'Nubank' },
      { kind: 'person', name: 'Maria Souza' },
      { kind: 'merchant', name: 'Uber do Brasil' },
    ]);
    expect(fator?.kind).toBe('merchant');
    expect(fatorPreferencial([{ kind: 'institution', name: 'Nubank' }])?.name).toBe('Nubank');
    expect(fatorPreferencial([])).toBeUndefined();
  });
});

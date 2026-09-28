// ⚙️ [INÍCIO: LIB - OPENINGBALANCE]
import { describe, expect, it } from 'vitest';
import { categoriaSaldoInicial, lancamentoDeSaldoInicial, DESCRICAO_SALDO_INICIAL } from './openingBalance.ts';
import { CHAVE_SALDO_INICIAL } from './systemCategories.ts';
import { monthTotals } from './totals.ts';
import { contaComoReceita } from './financeRules.ts';
import type { Category } from '../types/index.ts';

/**
 * SALDO INICIAL = RECEITA (§Saldo).
 *
 * O saldo inicial deixou de ser um campo da conta: agora é um lançamento de receita PAGO, com a
 * categoria de sistema. Aqui se trava o que isso significa para os cálculos.
 */

// ⚙️ [INÍCIO: TESTE - SALDO INICIAL E RECEITA]
describe('saldo inicial é uma RECEITA datada', () => {
  const lancamento = () =>
    lancamentoDeSaldoInicial({
      id: 't1',
      accountId: 'acc1',
      amount: 2500,
      date: '2026-01-05',
      categoryId: 'cat-saldo',
    });

  it('nasce do tipo income, PAGO, com a categoria de sistema', () => {
    const t = lancamento();
    expect(t.type).toBe('income');
    expect(t.status).toBe('paid');
    expect(t.categoryId).toBe('cat-saldo');
    expect(t.categorySource).toBe('system');
    expect(t.description).toBe(DESCRICAO_SALDO_INICIAL);
    expect(t.accountId).toBe('acc1');
    expect(t.date).toBe('2026-01-05');
  });

  it('conta como receita do mês e entra no Saldo (efeito no caixa positivo)', () => {
    const t = lancamento();
    expect(contaComoReceita(t)).toBe(true);
    expect(monthTotals([t]).receitas).toBe(2500);
  });

  it('a decisão é de SISTEMA: nenhuma regra reclassifica', () => {
    // `categorySource: 'system'` é o que trava a reclassificação (§M9/D4).
    expect(lancamento().categorySource).toBe('system');
  });
});
// ⚙️ [FIM: TESTE - SALDO INICIAL E RECEITA]

// 🧪 [INÍCIO: TESTE - CATEGORIA DO SALDO INICIAL]
describe('categoria de sistema do saldo inicial', () => {
  const categoria = (overrides: Partial<Category> = {}): Category => ({
    id: 'cat1',
    name: 'Categoria',
    icon: 'folder',
    color: '#6366f1',
    type: 'expense',
    categoryKey: '',
    subcategories: [],
    ...overrides,
  });

  it('acha pela CHAVE estável, não pelo nome', () => {
    const lista = [
      categoria({ id: 'doUsuario', name: 'Saldo inicial', categoryKey: '' }),
      categoria({ id: 'sistema', name: 'Saldo inicial', categoryKey: CHAVE_SALDO_INICIAL }),
    ];
    expect(categoriaSaldoInicial(lista)?.id).toBe('sistema');
    expect(categoriaSaldoInicial([categoria({ name: 'Saldo inicial' })])).toBeUndefined();
  });

  it('sem a categoria de sistema, não inventa: devolve undefined', () => {
    expect(categoriaSaldoInicial([])).toBeUndefined();
  });
});
// 🧪 [FIM: TESTE - CATEGORIA DO SALDO INICIAL]
// ⚙️ [FIM: LIB - OPENINGBALANCE]

// ⚙️ [INÍCIO: LIB - DRE]
import { describe, expect, it } from 'vitest';
import { buildDre } from './dre.ts';
import type { Category, CostCenter, Transaction } from '../types/index.ts';

const categoria = (over: Partial<Category> = {}): Category =>
  ({
    id: 'cat12',
    name: 'Impostos',
    icon: 'receipt',
    color: '#64748b',
    type: 'expense',
    subcategories: [],
    ...over,
  }) as Category;

const lancamento = (over: Partial<Transaction> = {}): Transaction =>
  ({
    id: 't1',
    type: 'expense',
    description: 'DAS',
    amount: 100,
    date: '2026-07-10',
    categoryId: 'cat12',
    accountId: 'acc1',
    status: 'paid',
    tags: [],
    isFixed: false,
    ...over,
  }) as Transaction;

describe('DRE — classificação da categoria (§48)', () => {
  it('imposto entra em Deduções pelo NOME (categoria sem chave)', () => {
    const dre = buildDre('2026-07', [lancamento()], [categoria()]);

    expect(dre.totals.deductions).toBe(100);
    expect(dre.totals.costs).toBe(0);
  });

  it('RENOMEAR a categoria não muda a classificação (chave estável)', () => {
    const renomeada = categoria({ name: 'Encargos do mês', categoryKey: 'impostos' });

    const dre = buildDre('2026-07', [lancamento()], [renomeada]);

    expect(dre.totals.deductions).toBe(100);
    expect(dre.totals.costs).toBe(0);
  });

  it('rendimento entra no Resultado Financeiro pela chave estável', () => {
    const investimentos = categoria({ id: 'cat10', name: 'Proventos', categoryKey: 'investimentos' });
    const entrada = lancamento({ id: 't2', type: 'income', amount: 50, categoryId: 'cat10' });

    const dre = buildDre('2026-07', [entrada], [investimentos]);

    expect(dre.totals.financialIncome).toBe(50);
    expect(dre.totals.grossRevenue).toBe(0);
  });

  it('rateia as despesas por centro de custo sem alterar o resultado (§49)', () => {
    const centros = [
      { id: 'cc1', workspaceId: 'w1', name: 'Operações' },
      { id: 'cc2', workspaceId: 'w1', name: 'Marketing' },
    ] as CostCenter[];
    const categorias = [categoria({ id: 'cat1', name: 'Moradia' })];
    const lancamentos = [
      lancamento({ id: 'a', amount: 300, categoryId: 'cat1', costCenterId: 'cc1' }),
      lancamento({ id: 'b', amount: 100, categoryId: 'cat1', costCenterId: 'cc2' }),
      lancamento({ id: 'c', amount: 50, categoryId: 'cat1' }), // sem centro: fica fora do rateio
    ];

    const dre = buildDre('2026-07', lancamentos, categorias, centros);

    expect(dre.costCenters.map((linha) => linha.name)).toEqual(['Operações', 'Marketing']);
    expect(dre.costCenters[0].expenses).toBe(300);
    // Gerencial: o TOTAL de despesas continua o mesmo (300 + 100 + 50).
    expect(dre.totals.costs).toBe(450);
  });

  it('despesa pendente SEM cartão NÃO entra (é previsto, §M5)', () => {
    const dre = buildDre('2026-07', [lancamento({ status: 'pending' })], [categoria()]);
    expect(dre.totals.deductions).toBe(0);
    expect(dre.totals.costs).toBe(0);
  });

  it('compra no CARTÃO pendente entra por COMPETÊNCIA (§D7)', () => {
    const dre = buildDre('2026-07', [lancamento({ status: 'pending', cardId: 'card1' })], [categoria()]);
    expect(dre.totals.deductions).toBe(100);
  });

  it('receita pendente NÃO entra como Receita Bruta (§M5)', () => {
    const vendas = categoria({ id: 'cat9', name: 'Vendas' });
    const entrada = lancamento({ type: 'income', amount: 500, categoryId: 'cat9', status: 'pending' });
    const dre = buildDre('2026-07', [entrada], [vendas]);
    expect(dre.totals.grossRevenue).toBe(0);
  });

  it('lançamento cancelado não entra em nada', () => {
    const dre = buildDre('2026-07', [lancamento({ status: 'cancelled' })], [categoria()]);
    expect(dre.totals.deductions).toBe(0);
  });
});
// ⚙️ [FIM: LIB - DRE]

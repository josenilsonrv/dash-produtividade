// ⚙️ [INÍCIO: LIB - REPORTSECTIONS]
import { describe, expect, it } from 'vitest';
import {
  averageTicket,
  categoryBreakdown,
  categoryBreakdownWithColor,
  costCenterBreakdown,
  costCenterStructure,
  expenseStructure,
  monthOverMonthVariation,
  reportSection,
  reportSections,
  statusBreakdown,
  usageShare,
} from './reportSections.ts';
import { totalByType } from './totals.ts';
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

// 🧪 [INÍCIO: TESTE - REPORT SECTIONS]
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
// 🧪 [FIM: TESTE - REPORT SECTIONS]

// 🧪 [INÍCIO: TESTE - STATUS BREAKDOWN]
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
// 🧪 [FIM: TESTE - STATUS BREAKDOWN]

// 🧪 [INÍCIO: TESTE - CATEGORY BREAKDOWN]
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
// 🧪 [FIM: TESTE - CATEGORY BREAKDOWN]

// 🧪 [INÍCIO: TESTE - CATEGORY BREAKDOWN RECEITAS 7 A DO P2]
describe('categoryBreakdown — receitas (7A do §P2)', () => {
  it('conta só a receita RECEBIDA: pending e cancelled ficam fora', () => {
    const rows = [
      tx({ id: 'a', type: 'income', status: 'paid', amount: 100, categoryId: 'c1' }),
      tx({ id: 'b', type: 'income', status: 'pending', amount: 50, categoryId: 'c1' }),
      tx({ id: 'c', type: 'income', status: 'cancelled', amount: 999, categoryId: 'c2' }),
    ];

    const result = categoryBreakdown(rows, 'income', [cat('c1', 'Salário'), cat('c2', 'Extra')]);

    expect(result.map((r) => r.name)).toEqual(['Salário']);
    expect(result[0].value).toBe(100);
    // O quadro fecha com os cards da tela (que usam `statusBreakdown.paid`).
    expect(result.reduce((soma, item) => soma + item.value, 0)).toBe(totalByType(rows, 'income'));
    expect(statusBreakdown(rows, 'income').paid).toBe(100);
  });
});
// 🧪 [FIM: TESTE - CATEGORY BREAKDOWN RECEITAS 7 A DO P2]

// 🧪 [INÍCIO: TESTE - CATEGORY BREAKDOWN WITH COLOR P2 5 A]
describe('categoryBreakdownWithColor (§P2 — 5A)', () => {
  it('usa a cor cadastrada na categoria e a cor NOVA prevalece quando o usuário troca', () => {
    const rows = [tx({ amount: 100, categoryId: 'c1' })];
    const comCor = (color: string) =>
      categoryBreakdownWithColor(rows, 'expense', [{ ...cat('c1', 'Mercado'), color }]);

    expect(comCor('#f59e0b')[0].color).toBe('#f59e0b');
    expect(comCor('#22c55e')[0].color).toBe('#22c55e');
  });

  it('sem cor cadastrada (ou vazia) devolve undefined — a rosca cai na paleta', () => {
    // Cor VAZIA é o caso real de "não tem cor" (o tipo `Category` exige string): não é cor.
    const vazia = categoryBreakdownWithColor([tx({ amount: 10 })], 'expense', [
      { ...cat('cat1', 'Mercado'), color: '' },
    ]);

    expect(vazia[0].name).toBe('Mercado');
    expect(vazia[0].color).toBeUndefined();
  });

  it('mantém a soma e o rótulo do id órfão, e o id órfão não tem cor', () => {
    const rows = [tx({ id: 'a', amount: 100, categoryId: 'c1' }), tx({ id: 'b', amount: 250, categoryId: 'x' })];

    const result = categoryBreakdownWithColor(rows, 'expense', [cat('c1', 'Mercado')]);

    expect(result.reduce((soma, item) => soma + item.value, 0)).toBe(350);
    expect(result.find((item) => item.name === 'Sem categoria')?.value).toBe(250);
    expect(result.find((item) => item.name === 'Sem categoria')?.color).toBeUndefined();
  });
});
// 🧪 [FIM: TESTE - CATEGORY BREAKDOWN WITH COLOR P2 5 A]

// 🧪 [INÍCIO: TESTE - EXPENSE STRUCTURE FIXAS VARI VEIS COM BASE N]
describe('expenseStructure — fixas × variáveis com base única (§P2 — 5)', () => {
  it('o numerador é parte do denominador: a razão fecha com o total do tipo', () => {
    const rows = [
      tx({ id: 'a', amount: 100, isFixed: true }),
      tx({ id: 'b', amount: 200, status: 'pending', cardId: 'card1', isFixed: true }),
      tx({ id: 'c', amount: 40 }), // variável
      // Despesa pendente SEM cartão é previsto: fora do total do tipo (e fora das fixas).
      tx({ id: 'd', amount: 999, status: 'pending', isFixed: true }),
    ];

    const structure = expenseStructure(rows);

    expect(structure.total).toBe(totalByType(rows, 'expense'));
    expect(structure.total).toBe(340);
    expect(structure.fixed).toBe(300);
    expect(structure.variable).toBe(40);
    expect(structure.fixedShare).toBeCloseTo((300 / 340) * 100);
    expect(structure.fixedShare).toBeLessThanOrEqual(100);
    expect(structure.fixedShare + (100 - structure.fixedShare)).toBeCloseTo(100);
  });

  it('sem despesa no período devolve zeros (nunca NaN/Infinity)', () => {
    expect(expenseStructure([])).toEqual({ total: 0, fixed: 0, variable: 0, fixedShare: 0 });
  });
});
// 🧪 [FIM: TESTE - EXPENSE STRUCTURE FIXAS VARI VEIS COM BASE N]

// 🧪 [INÍCIO: TESTE - COST CENTER BREAKDOWN]
describe('costCenterBreakdown', () => {
  it('agrupa por centro de custo e rotula os sem centro', () => {
    const rows = [tx({ id: 'a', amount: 100, costCenterId: 'cc1' }), tx({ id: 'b', amount: 100 })];
    const result = costCenterBreakdown(rows, 'expense', [cc('cc1', 'Marketing')]);
    expect(result.find((r) => r.name === 'Marketing')?.value).toBe(100);
    expect(result.find((r) => r.name === 'Sem centro de custo')?.value).toBe(100);
  });
});
// 🧪 [FIM: TESTE - COST CENTER BREAKDOWN]

// 🧪 [INÍCIO: TESTE - COST CENTER STRUCTURE CENTRO DE CUSTO PELO C]
describe('costCenterStructure — centro de custo pelo contrato (achado da auditoria do §P2)', () => {
  it('ignora cancelado e previsto sem cartão, e chaveia a linha por ID (homônimas não se misturam)', () => {
    const rows = [
      tx({ id: 'a', amount: 100, isFixed: true, categoryId: 'c1' }),
      tx({ id: 'b', amount: 50, isFixed: true, categoryId: 'c1' }),
      tx({ id: 'c', amount: 30, categoryId: 'c1' }),
      tx({ id: 'd', amount: 999, status: 'cancelled', categoryId: 'c1' }),
      tx({ id: 'e', amount: 888, status: 'pending', categoryId: 'c1' }), // previsto: fora
      tx({ id: 'f', amount: 200, status: 'pending', cardId: 'card1', categoryId: 'c2' }),
    ];

    // DUAS categorias com o MESMO nome: a linha é por id, então elas NÃO viram uma só.
    const structure = costCenterStructure(rows, [cat('c1', 'Mercado'), cat('c2', 'Mercado')]);

    expect(structure.total).toBe(380);
    expect(structure.fixedTotal).toBe(150);
    expect(structure.variableTotal).toBe(230);
    expect(structure.fixed).toEqual([{ id: 'c1', category: 'Mercado', amount: 150 }]);
    expect(structure.variable.map((line) => line.id)).toEqual(['c2', 'c1']);
    // As linhas fecham com os SUBTOTAIS que a tela exibe.
    expect(structure.fixed.reduce((soma, line) => soma + line.amount, 0)).toBe(structure.fixedTotal);
    expect(structure.variable.reduce((soma, line) => soma + line.amount, 0)).toBe(structure.variableTotal);
  });

  it('sem lançamentos devolve estrutura vazia e zerada (nunca NaN)', () => {
    expect(costCenterStructure([], [])).toEqual({
      fixed: [],
      variable: [],
      fixedTotal: 0,
      variableTotal: 0,
      total: 0,
    });
  });
});
// 🧪 [FIM: TESTE - COST CENTER STRUCTURE CENTRO DE CUSTO PELO C]

// 🧪 [INÍCIO: TESTE - AVERAGE TICKET]
describe('averageTicket', () => {
  it('é a média dos lançamentos do tipo, ignorando cancelados', () => {
    const rows = [tx({ amount: 100 }), tx({ id: 'b', amount: 200 }), tx({ id: 'c', amount: 999, status: 'cancelled' })];
    expect(averageTicket(rows, 'expense')).toBe(150);
  });

  it('é zero sem lançamentos', () => {
    expect(averageTicket([], 'expense')).toBe(0);
  });
});
// 🧪 [FIM: TESTE - AVERAGE TICKET]

// 🧪 [INÍCIO: TESTE - MONTH OVER MONTH VARIATION]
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
// 🧪 [FIM: TESTE - MONTH OVER MONTH VARIATION]

// 🧪 [INÍCIO: TESTE - USAGE SHARE]
describe('usageShare', () => {
  it('limita a 100% e devolve 0 sem limite', () => {
    expect(usageShare(50, 100)).toBe(50);
    expect(usageShare(200, 100)).toBe(100);
    expect(usageShare(50, 0)).toBe(0);
  });
});
// 🧪 [FIM: TESTE - USAGE SHARE]
// ⚙️ [FIM: LIB - REPORTSECTIONS]

import { describe, expect, it } from 'vitest';
import { monthTotals, fixedExpensesTotal, totalByCategory, totalByType } from './totals.ts';
import { buildDre } from './dre.ts';
import { categoryBreakdown } from './reportSections.ts';
import { buildChartModel } from './financialSeries.ts';
import { currentStatementForCard, openCardAmount, referenceMonthForDate } from './creditCardStatements.ts';
import { todayISO } from './format.ts';
import type {
  Account,
  CardStatementPayment,
  Category,
  CreditCard,
  Transaction,
} from '../types/index.ts';

/**
 * CONSISTÊNCIA ENTRE TELAS (§3 / §M4).
 *
 * O mesmo dataset tem de dar o MESMO total de despesa no Dashboard, Despesas, Orçamento, DRE,
 * Relatórios e no gráfico — inclusive quando há compra de CARTÃO `pending` (que antes sumia de
 * algumas telas e aparecia em outras).
 */
const tx = (overrides: Partial<Transaction> = {}): Transaction => ({
  id: 't1',
  type: 'expense',
  description: 'Compra',
  amount: 100,
  date: '2026-09-05',
  categoryId: 'cat1',
  accountId: 'acc1',
  status: 'paid',
  tags: [],
  isFixed: false,
  ...overrides,
});

const categoria = (id: string, name: string): Category => ({
  id,
  name,
  icon: 'receipt',
  color: '#000000',
  type: 'expense',
  subcategories: [],
});

const semContas: Account[] = [];
const categorias = [categoria('cat1', 'Mercado')];

/** Despesa total da DRE = tudo que ela soma como saída. */
const despesasDaDre = (month: string, lancamentos: Transaction[]): number => {
  const dre = buildDre(month, lancamentos, categorias);
  return dre.totals.deductions + dre.totals.costs + dre.totals.operatingExpenses;
};

const despesasDosRelatorios = (lancamentos: Transaction[]): number =>
  categoryBreakdown(lancamentos, 'expense', categorias).reduce((soma, item) => soma + item.value, 0);

const despesaDoGrafico = (lancamentos: Transaction[]): number => {
  const model = buildChartModel('incomeExpense', 'personal', {
    transactions: lancamentos,
    accounts: semContas,
    context: 'personal',
    months: 6,
  });
  return Number(model.points[model.points.length - 1].expense ?? 0);
};

const expectMesmoTotal = (lancamentos: Transaction[], esperado: number): void => {
  expect(monthTotals(lancamentos).despesas).toBe(esperado); // Dashboard
  expect(totalByType(lancamentos, 'expense')).toBe(esperado); // Despesas
  expect(totalByCategory(lancamentos, 'cat1')).toBe(esperado); // Orçamento
  expect(despesasDaDre('2026-09', lancamentos)).toBe(esperado); // DRE
  expect(despesasDosRelatorios(lancamentos)).toBe(esperado); // Relatórios
  expect(despesaDoGrafico(lancamentos)).toBe(esperado); // Gráfico
};

describe('fonte única — Dashboard = Despesas = Orçamento = DRE = Relatórios (§3)', () => {
  it('a compra de CARTÃO (pendente e paga) entra no MESMO total em todas as telas', () => {
    expectMesmoTotal(
      [
        tx({ id: 'a', amount: 100, status: 'paid' }),
        tx({ id: 'b', amount: 200, status: 'pending', cardId: 'card1' }),
        tx({ id: 'c', amount: 50, status: 'paid', cardId: 'card1' }),
      ],
      350,
    );
  });

  it('despesa pendente SEM cartão é previsto e não entra em nenhuma tela', () => {
    expectMesmoTotal(
      [
        tx({ id: 'a', amount: 100, status: 'paid' }),
        tx({ id: 'b', amount: 999, status: 'pending' }), // previsto (conta a pagar)
      ],
      100,
    );
  });

  it('lançamento cancelado não entra em nenhuma tela', () => {
    expectMesmoTotal(
      [
        tx({ id: 'a', amount: 100, status: 'paid' }),
        tx({ id: 'b', amount: 999, status: 'cancelled' }),
        tx({ id: 'c', amount: 999, status: 'cancelled', cardId: 'card1' }),
      ],
      100,
    );
  });

  it('despesa fixa usa a mesma base do total (Fixas × Variáveis fecha com o total)', () => {
    const lancamentos = [
      tx({ id: 'a', amount: 100, isFixed: true }),
      tx({ id: 'b', amount: 200, status: 'pending', cardId: 'card1', isFixed: true }),
      tx({ id: 'c', amount: 40, isFixed: false }),
    ];

    expect(fixedExpensesTotal(lancamentos)).toBe(300);
    expect(totalByType(lancamentos, 'expense')).toBe(340);
  });
});

describe('invariantes da fatura (§6)', () => {
  const cartao = {
    id: 'card1',
    workspaceId: 'w1',
    name: 'Nubank',
    bank: 'Nubank',
    brand: 'Mastercard',
    limit: 5000,
    closingDay: 22,
    dueDay: 1,
    last4: '4521',
    color: '#6b21a8',
    accountId: 'acc1',
  } as CreditCard;

  // Ciclo ATUAL do cartão (derivado de hoje) — o teste não depende de uma data fixa.
  const ciclo = referenceMonthForDate(todayISO(), cartao.closingDay);

  const pagamento = (referenceMonth: string, amount: number): CardStatementPayment =>
    ({
      id: 'p1',
      workspaceId: 'w1',
      cardId: 'card1',
      referenceMonth,
      paidAt: `${referenceMonth}-20`,
      amount,
      accountId: 'acc1',
    }) as CardStatementPayment;

  const compras = [
    tx({ id: 'a', amount: 100, date: `${ciclo}-01`, cardId: 'card1' }),
    tx({ id: 'b', amount: 50, date: `${ciclo}-01`, cardId: 'card1' }),
  ];

  it('fatura.total = Σ compras do ciclo e aberto = total − pagamento', () => {
    const aberta = currentStatementForCard(cartao, compras, []);
    expect(aberta.referenceMonth).toBe(ciclo);
    expect(aberta.total).toBe(150);
    expect(aberta.openAmount).toBe(150);

    const paga = currentStatementForCard(cartao, compras, [pagamento(ciclo, 150)]);
    expect(paga.total).toBe(150);
    expect(paga.paidAmount).toBe(150);
    expect(paga.openAmount).toBe(0);
    expect(paga.status).toBe('paid');
  });

  it('limite usado / passivo = Σ compras de ciclos NÃO pagos', () => {
    expect(openCardAmount(cartao, compras, [])).toBe(150);
    expect(openCardAmount(cartao, compras, [pagamento(ciclo, 150)])).toBe(0);
  });
});

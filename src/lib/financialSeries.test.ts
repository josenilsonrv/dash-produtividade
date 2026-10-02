// ⚙️ [INÍCIO: LIB - FINANCIALSERIES]
import { describe, expect, it } from 'vitest';
import { buildChartModel, expectedTotals, monthlyTotals } from './financialSeries.ts';
import { getCurrentMonth } from './format.ts';
import type { Account, Transaction } from '../types/index.ts';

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

// 🧪 [INÍCIO: TESTE - FINANCIAL SERIES EXPECTED TOTALS]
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

  it('não projeta compra no cartão como saída de caixa (§11.2)', () => {
    const resumo = expectedTotals(
      [
        lancamento({ id: 'a', type: 'expense', amount: 300, status: 'pending', cardId: 'card1' }),
        lancamento({ id: 'b', type: 'expense', amount: 100, status: 'pending' }),
      ],
      '2025-01',
    );

    // A compra do cartão fica fora do previsto: a saída de caixa é a fatura, não a compra.
    expect(resumo).toEqual({ income: 0, expense: 100, net: -100 });
  });
});
// 🧪 [FIM: TESTE - FINANCIAL SERIES EXPECTED TOTALS]

// 🧪 [INÍCIO: TESTE - FINANCIAL SERIES GR FICO DE BARRAS E SALDO C]
describe('financialSeries — gráfico de barras e saldo (contrato §3)', () => {
  const semSaldo: Account[] = [];

  it('a compra de CARTÃO pendente entra na DESPESA do mês (competência, §D7)', () => {
    const model = buildChartModel('incomeExpense', 'personal', {
      transactions: [lancamento({ type: 'expense', amount: 300, status: 'pending', cardId: 'card1' })],
      accounts: semSaldo,
      context: 'personal',
      months: 6,
    });

    // O gráfico mostra o MESMO que o card de Despesas (antes a compra `pending` sumia da barra).
    const ultimo = model.points[model.points.length - 1];
    expect(Number(ultimo.expense)).toBe(300);
  });

  it('o CARTÃO não entra no CAIXA do gráfico de saldo (ele sai na fatura)', () => {
    const model = buildChartModel('balance', 'personal', {
      transactions: [
        lancamento({ type: 'expense', amount: 300, status: 'pending', cardId: 'card1' }),
        lancamento({ id: 'b', type: 'expense', amount: 100, status: 'paid', date: '2025-01-12' }),
      ],
      accounts: semSaldo,
      context: 'personal',
      months: 6,
    });

    // Só o lancamento PAGO e SEM cartão move o caixa: 100 (não 400).
    const ultimo = model.points[model.points.length - 1];
    expect(Number(ultimo.outflow)).toBe(100);
  });

  it('monta o modelo a partir dos BUCKETS do SERVIDOR (sem a coleção)', () => {
    const buckets = [
      { key: '2024-02', label: 'Fev', income: 1000, expense: 300, fixed: 100, variable: 200, cashIn: 1000, cashOut: 300 },
      { key: '2024-03', label: 'Mar', income: 2000, expense: 500, fixed: 200, variable: 300, cashIn: 2000, cashOut: 500 },
    ];
    const model = buildChartModel('incomeExpense', 'personal', { accounts: semSaldo, context: 'personal', buckets });

    expect(model.points).toHaveLength(2);
    const ultimo = model.points[model.points.length - 1];
    expect(Number(ultimo.income)).toBe(2000);
    expect(Number(ultimo.expense)).toBe(500);
  });
});

/**
 * `monthlyTotals` é a janela de 6 meses do Dashboard ("Média de receitas/despesas" e "Resultado
 * acumulado"). Antes a tela montava essa janela com `new Date()` e as médias davam R$ 0,00 quando
 * o histórico era anterior ao calendário — enquanto o gráfico (ancorado nos dados) mostrava os
 * valores. Estes testes travam a âncora e a classificação.
 */
// 🧪 [FIM: TESTE - FINANCIAL SERIES GR FICO DE BARRAS E SALDO C]
// 🧪 [INÍCIO: TESTE - FINANCIAL SERIES MONTHLY TOTALS JANELA DO DA]
describe('financialSeries — monthlyTotals (janela do Dashboard ancorada nos DADOS)', () => {
  it('termina no mês com DADOS, mesmo que seja anterior à janela do calendário', () => {
    const meses = monthlyTotals(
      [
        lancamento({ id: 'a', type: 'income', amount: 5000, status: 'paid', date: '2024-03-05' }),
        lancamento({ id: 'b', type: 'expense', amount: 1200, status: 'paid', date: '2024-03-10' }),
      ],
      6,
    );

    expect(meses).toHaveLength(6);
    expect(meses[meses.length - 1]).toMatchObject({
      key: '2024-03',
      receitas: 5000,
      despesas: 1200,
      saldo: 3800,
    });
    // Dois retratos do mesmo histórico: o gráfico usa a MESMA âncora (`monthBuckets`).
    expect(meses[0].key).toBe('2023-10');
  });

  it('classifica pelo CONTRATO: cartão pendente é despesa, transferência é neutra e pendente sem cartão fica fora', () => {
    const [mes] = monthlyTotals(
      [
        lancamento({ id: 'a', type: 'expense', amount: 300, status: 'pending', cardId: 'card1', date: '2024-03-01' }),
        lancamento({ id: 'b', type: 'expense', amount: 90, status: 'pending', date: '2024-03-02' }),
        lancamento({ id: 'c', type: 'transfer', amount: 700, status: 'paid', date: '2024-03-03' }),
        lancamento({ id: 'd', type: 'income', amount: 1000, status: 'paid', date: '2024-03-04' }),
      ],
      1,
    );

    expect(mes).toMatchObject({ key: '2024-03', receitas: 1000, despesas: 300, saldo: 700 });
  });

  it('sem lançamento nenhum, a janela termina no mês atual e tudo é zero', () => {
    const meses = monthlyTotals([], 6);

    expect(meses[meses.length - 1].key).toBe(getCurrentMonth());
    expect(meses.every((m) => m.receitas === 0 && m.despesas === 0 && m.saldo === 0)).toBe(true);
  });
});
// 🧪 [FIM: TESTE - FINANCIAL SERIES MONTHLY TOTALS JANELA DO DA]
// ⚙️ [FIM: LIB - FINANCIALSERIES]

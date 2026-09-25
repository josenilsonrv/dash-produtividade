// 🧪 [INÍCIO: TESTE - CALCULOSNATELA]
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MetricCard } from '../components/ui/Card.tsx';
import { MiniStat } from '../components/ui/MiniStat.tsx';
import { PageMetrics } from '../components/layout/PageMetrics.tsx';
import { AppProvider } from '../context/AppContext.tsx';
import { AuthProvider } from '../context/AuthContext.tsx';
import { InvestmentsPage } from '../pages/InvestmentsPage.tsx';
import { buildDre } from '../lib/dre.ts';
import { formatCurrency } from '../lib/format.ts';
import { fixedExpensesTotal, monthTotals, totalByCategory, totalByType } from '../lib/totals.ts';
import type { Category, Transaction } from '../types/index.ts';

/**
 * CALCULOS NA TELA - o numero CALCULADO e o numero que APARECE.
 *
 * As travas de calculo (`calculosConsistentes`, `travaCalculos`) garantem que a REGRA tem dono
 * unico; aqui garantimos o outro lado: que o valor chega formatado no componente de apresentacao -
 * e que uma carteira/listagem vazia nao imprime lixo ("NaN").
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

const LANCAMENTOS: Transaction[] = [
  tx({ id: 'a', amount: 100, categoryId: 'cat1' }),
  tx({ id: 'b', amount: 200, status: 'pending', cardId: 'card1', categoryId: 'cat1' }),
  tx({ id: 'c', amount: 50, cardId: 'card1', categoryId: 'cat1' }),
  tx({ id: 'd', amount: 999, status: 'cancelled', categoryId: 'cat1' }),
];

// 🧪 [INÍCIO: TESTE - CALCULOS NA TELA FORMATACAO PT B R]
describe('calculos na tela - formatacao pt-BR', () => {
  it('formatCurrency usa o padrao brasileiro (separador de milhar e virgula)', () => {
    expect(formatCurrency(1234.56)).toContain('1.234,56');
    expect(formatCurrency(0)).toContain('0,00');
  });
});
// 🧪 [FIM: TESTE - CALCULOS NA TELA FORMATACAO PT B R]

// 🧪 [INÍCIO: TESTE - CALCULOS NA TELA O VALOR EXIBIDO E O VALOR C]
describe('calculos na tela - o valor exibido e o valor calculado', () => {
  const despesa = monthTotals(LANCAMENTOS).despesas;

  it('o total de despesa e o esperado (cartao conta, cancelado nao)', () => {
    expect(despesa).toBe(350);
  });

  it('o mesmo total aparece no MetricCard, na PageMetrics e no MiniStat', () => {
    const valor = formatCurrency(despesa);

    const card = renderToString(<MetricCard title="Despesas" value={valor} icon="trendingDown" color="#ef4444" />);
    expect(card).toContain(valor);

    const faixa = renderToString(<PageMetrics items={[{ label: 'Total', value: valor }]} />);
    expect(faixa).toContain('Total');
    expect(faixa).toContain(valor);

    const mini = renderToString(<MiniStat label="Despesas" value={valor} tone="negative" />);
    expect(mini).toContain(valor);
  });

  it('Dashboard, Orcamento e DRE chegam ao MESMO numero do componente', () => {
    expect(totalByType(LANCAMENTOS, 'expense')).toBe(despesa);
    expect(totalByCategory(LANCAMENTOS, 'cat1')).toBe(despesa);
    const dre = buildDre('2026-09', LANCAMENTOS, [categoria('cat1', 'Mercado')]);
    expect(dre.totals.deductions + dre.totals.costs + dre.totals.operatingExpenses).toBe(despesa);
    // Despesa fixa: o contrato marca `isFixed`; nenhum lancamento aqui e fixo.
    expect(fixedExpensesTotal(LANCAMENTOS)).toBe(0);
  });
});
// 🧪 [FIM: TESTE - CALCULOS NA TELA O VALOR EXIBIDO E O VALOR C]

// 🧪 [INÍCIO: TESTE - CALCULOS NA TELA ESTADO VAZIO NAO IMPRIME LI]
describe('calculos na tela - estado vazio nao imprime lixo', () => {
  it('InvestmentsPage vazia mostra 0,00% (com virgula) e nenhum NaN', () => {
    const html = renderToString(
      <AuthProvider>
        <AppProvider>
          <InvestmentsPage />
        </AppProvider>
      </AuthProvider>,
    );
    expect(html).toContain('0,00%');
    expect(html).not.toContain('NaN');
  });
});
// 🧪 [FIM: TESTE - CALCULOS NA TELA ESTADO VAZIO NAO IMPRIME LI]
// 🧪 [FIM: TESTE - CALCULOSNATELA]

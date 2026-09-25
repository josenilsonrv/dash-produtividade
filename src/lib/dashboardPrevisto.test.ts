// ⚙️ [INÍCIO: LIB - DASHBOARDPREVISTO]
import { describe, expect, it } from 'vitest';
import { expectedTotals } from './financialSeries.ts';
import type { Transaction } from '../types/index.ts';

/**
 * Card "Contas a pagar" do DASHBOARD (topo) — previsto de CAIXA, all-time e SEM cartão (§3).
 *
 * O card somava inline `type === 'expense' && (status === 'pending' || 'overdue')` sem excluir
 * cartão e sem período. Isso (a) incluía a compra de cartão, que JÁ aparece em "Faturas Abertas"
 * do mesmo Dashboard (dupla contagem) e (b) varria todos os tempos, misturando meses. Agora ele
 * consome `expectedTotals(transactions)` (mês OPCIONAL), a mesma fonte do gráfico.
 */
const lancamento = (overrides: Partial<Transaction> = {}): Transaction => ({
  id: 't1',
  type: 'expense',
  description: 'Conta',
  amount: 100,
  date: '2026-09-10',
  categoryId: 'cat1',
  accountId: 'acc1',
  status: 'pending',
  tags: [],
  isFixed: false,
  ...overrides,
});

describe('Dashboard — "Contas a pagar" (previsto de caixa, sem cartão)', () => {
  it('cartão pendente só entra em "Faturas Abertas": fica FORA do previsto do card', () => {
    const resumo = expectedTotals([
      lancamento({ id: 'cartao', amount: 300, status: 'pending', cardId: 'card1' }),
      lancamento({ id: 'conta', amount: 150, status: 'pending' }),
    ]);

    // Só a despesa SEM cartão entra; a fatura é o previsto da compra no cartão.
    expect(resumo.expense).toBe(150);
  });

  it('sem mês, o previsto é ALL-TIME (o card não é do mês selecionado)', () => {
    const resumo = expectedTotals([
      lancamento({ id: 'set', amount: 200, date: '2026-09-10' }),
      lancamento({ id: 'out', amount: 1500, date: '2026-10-05' }),
      lancamento({ id: 'pago', amount: 999, status: 'paid', date: '2026-09-01' }),
    ]);

    // 200 (set) + 1500 (out); o pago não é previsto e o mês não é filtrado.
    expect(resumo.expense).toBe(1700);
  });

  it('atrasado SEM cartão é previsto; transferência nunca é', () => {
    const resumo = expectedTotals([
      lancamento({ id: 'atrasado', amount: 150, status: 'overdue' }),
      lancamento({ id: 'transf', type: 'transfer', amount: 700, status: 'pending' }),
    ]);

    expect(resumo.expense).toBe(150);
  });
});
// ⚙️ [FIM: LIB - DASHBOARDPREVISTO]

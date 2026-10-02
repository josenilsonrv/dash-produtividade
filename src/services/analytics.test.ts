// 🧪 [INÍCIO: TESTE - ANALYTICS]
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchDashboardSummary, fetchDre } from './analytics.ts';
import type { DreResult } from '../lib/dre.ts';

/**
 * A DRE tem dono no SERVIDOR (§F2): o cliente pede o payload pronto e só desenha.
 *
 * Antes a conta vivia só no frontend (`src/lib/dre.ts`), então nenhum relatório gerado no
 * servidor conseguia reproduzir a tela. Estes testes fixam o contrato do pedido.
 */
describe('fetchDre', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('pede a DRE do mês ao servidor com workspace e mês', async () => {
    const urls: string[] = [];
    const payload: DreResult = {
      month: '2025-01',
      lines: [],
      netResult: 0,
      hasData: false,
      totals: {
        grossRevenue: 0, deductions: 0, netRevenue: 0, costs: 0, grossProfit: 0,
        operatingExpenses: 0, operatingResult: 0, financialIncome: 0, netResult: 0,
      },
      costCenters: [],
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(url);
        return new Response(JSON.stringify(payload), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );

    const resultado = await fetchDre('w1', '2025-01');

    expect(urls[0].endsWith('/analytics/dre?workspaceId=w1&month=2025-01')).toBe(true);
    expect(resultado.month).toBe('2025-01');
    expect(resultado.hasData).toBe(false);
  });

  it('propaga o erro quando o servidor responde fora do ar (a tela cai no fallback)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('Failed to fetch');
      }),
    );

    await expect(fetchDre('w1', '2025-01')).rejects.toThrow();
  });
});

// 🧪 [INÍCIO: TESTE - ANALYTICS - DASHBOARD SUMMARY]
describe('fetchDashboardSummary', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('pede o resumo do Dashboard (1 request por tela) com workspace e mês', async () => {
    const urls: string[] = [];
    const payload = {
      income: 500, expense: 200, result: 300, balance: 800, patrimonyNet: 3000, cardOpen: 300,
      movement: { aportes: 200, resgates: 0, liquido: 200, rendimentos: 0 },
      pending: 0, pendingCount: 0, expenseAverage: 250, month: '2025-01',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(url);
        return new Response(JSON.stringify(payload), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );

    const resumo = await fetchDashboardSummary('w1', '2025-01');

    expect(urls).toHaveLength(1);
    expect(urls[0].endsWith('/dashboard/summary?workspaceId=w1&month=2025-01')).toBe(true);
    // Os números do card vêm prontos do servidor (o front não recalcula).
    expect(resumo.balance).toBe(800);
    expect(resumo.patrimonyNet).toBe(3000);
    expect(resumo.cardOpen).toBe(300);
    expect(resumo.movement.liquido).toBe(200);
    // MÉDIA mensal de despesa (§4 da fase 3): número pronto do servidor.
    expect(resumo.expenseAverage).toBe(250);
  });
});
// 🧪 [FIM: TESTE - ANALYTICS - DASHBOARD SUMMARY]
// 🧪 [FIM: TESTE - ANALYTICS]

// 🧪 [INÍCIO: TESTE - ANALYTICS]
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchDre } from './analytics.ts';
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
// 🧪 [FIM: TESTE - ANALYTICS]

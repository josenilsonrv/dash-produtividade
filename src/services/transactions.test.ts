// 🧪 [INÍCIO: TESTE - TRANSACTIONS]
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bulkDeleteTransactionsRequest } from './transactions.ts';

/**
 * A EXCLUSÃO EM LOTE: uma única chamada (`POST /api/transactions/bulk-delete`) remove vários
 * lançamentos e o servidor devolve o que foi removido + os saldos re-baseados (§F1). Antes a tela
 * disparava N DELETEs (um por alvo) — a demora relatada.
 */
// 🧪 [INÍCIO: TESTE - BULK DELETE TRANSACTIONS REQUEST]
describe('bulkDeleteTransactionsRequest', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('manda os ids para POST /transactions/bulk-delete e devolve o resultado do servidor', async () => {
    const chamadas: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        chamadas.push({ url, init });
        return new Response(
          JSON.stringify({ removed: 3, lastrosRemovidos: 0, saldosReconciliados: 1 }),
          { status: 200 },
        );
      }),
    );

    const resultado = await bulkDeleteTransactionsRequest({
      workspaceId: 'w1',
      transactionIds: ['t1', 't2', 't3'],
    });

    expect(resultado.removed).toBe(3);
    expect(resultado.saldosReconciliados).toBe(1);
    expect(chamadas[0].url).toContain('/transactions/bulk-delete');
    expect(chamadas[0].init.method).toBe('POST');
    expect(JSON.parse(String(chamadas[0].init.body))).toEqual({
      workspaceId: 'w1',
      transactionIds: ['t1', 't2', 't3'],
    });
  });
});
// 🧪 [FIM: TESTE - BULK DELETE TRANSACTIONS REQUEST]
// 🧪 [FIM: TESTE - TRANSACTIONS]

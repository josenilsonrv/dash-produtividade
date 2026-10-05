// 🧪 [INÍCIO: TESTE - CONCILIATION]
import { afterEach, describe, expect, it, vi } from 'vitest';
import { conciliarEmLoteRequest } from './conciliation.ts';

/**
 * A CONCILIAÇÃO EM LOTE: uma única chamada (`POST /api/conciliation/bulk`) aplica a MESMA ação a
 * vários itens. Antes a tela fazia `for (id of ids) await acao(id)` — N requisições, N commits e N
 * re-bases do saldo (a demora relatada).
 */
// 🧪 [INÍCIO: TESTE - CONCILIAR EM LOTE REQUEST]
describe('conciliarEmLoteRequest', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('manda a ação, os ids e os params para POST /conciliation/bulk', async () => {
    const chamadas: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        chamadas.push({ url, init });
        return new Response(JSON.stringify({ updated: 3, saldosReconciliados: 1 }), { status: 200 });
      }),
    );

    const resultado = await conciliarEmLoteRequest({
      action: 'category',
      transactionIds: ['t1', 't2', 't3'],
      params: { categoryId: 'cat1' },
    });

    expect(resultado.updated).toBe(3);
    expect(resultado.saldosReconciliados).toBe(1);
    expect(chamadas[0].url).toContain('/conciliation/bulk');
    expect(chamadas[0].init.method).toBe('POST');
    expect(JSON.parse(String(chamadas[0].init.body))).toEqual({
      action: 'category',
      transactionIds: ['t1', 't2', 't3'],
      params: { categoryId: 'cat1' },
    });
  });
});
// 🧪 [FIM: TESTE - CONCILIAR EM LOTE REQUEST]
// 🧪 [FIM: TESTE - CONCILIATION]

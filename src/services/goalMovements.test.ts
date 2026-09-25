// 🧪 [INÍCIO: TESTE - GOALMOVEMENTS]
import { afterEach, describe, expect, it, vi } from 'vitest';
import { criarMovimentacaoDeMeta, excluirMovimentacaoDeMeta } from './goalMovements.ts';

/**
 * Regressão do BUG do "Depositar" na meta: a movimentação é REGRA DE DOMÍNIO no backend (mexe na
 * meta E no saldo da conta na mesma transação), então o CRUD genérico `POST /api/goalMovements` é
 * bloqueado de propósito. Se alguém voltar a escrever por lá, o depósito quebra de novo — este
 * teste trava o caminho.
 */
describe('movimentação de meta', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('depósito usa POST /goals/movements (nunca o CRUD genérico)', async () => {
    const chamadas: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        chamadas.push({ url, init });
        return new Response(JSON.stringify({ movement: { id: 'm1' }, goal: { id: 'g1' } }), {
          status: 201,
        });
      }),
    );

    const resposta = await criarMovimentacaoDeMeta({
      goalId: 'g1',
      type: 'deposit',
      amount: 50,
      accountId: 'a1',
    });

    expect(chamadas).toHaveLength(1);
    expect(chamadas[0].url).toContain('/goals/movements');
    expect(chamadas[0].url).not.toContain('goalMovements');
    expect(chamadas[0].init.method).toBe('POST');
    expect(JSON.parse(String(chamadas[0].init.body))).toEqual({
      goalId: 'g1',
      type: 'deposit',
      amount: 50,
      accountId: 'a1',
    });
    expect(resposta.movement.id).toBe('m1');
  });

  it('exclusão usa DELETE /goals/movements/{id}', async () => {
    const chamadas: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        chamadas.push({ url, init });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }),
    );

    await excluirMovimentacaoDeMeta('m 1');

    expect(chamadas[0].url).toContain('/goals/movements/m%201');
    expect(chamadas[0].init.method).toBe('DELETE');
  });
});
// 🧪 [FIM: TESTE - GOALMOVEMENTS]

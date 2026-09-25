// 🧪 [INÍCIO: TESTE - STATEMENTS]
import { afterEach, describe, expect, it, vi } from 'vitest';
import { payStatement } from './statements.ts';

/**
 * O pagamento da fatura precisa ir para o SERVIDOR (§D3).
 *
 * O cliente antigo reimplementava o pagamento via coleções (`PUT /api/transactions` mudando
 * `status` + `POST /api/cardStatementPayments`) e ele nunca persistia. Estes testes fixam o
 * contrato: um único POST para `/statements/pay`, com o payload do ciclo.
 */
describe('payStatement', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('faz POST em /statements/pay com o ciclo e a conta', async () => {
    const chamadas: { url: string; init: RequestInit }[] = [];
    const resposta = {
      payment: {
        id: 'p1', cardId: 'card1', referenceMonth: '2025-01', paidAt: '2025-02-05', amount: 150,
      },
      purchasesPaid: 2,
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        chamadas.push({ url, init });
        return new Response(JSON.stringify(resposta), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );

    const resultado = await payStatement({
      cardId: 'card1',
      referenceMonth: '2025-01',
      accountId: 'acc1',
      amount: 150,
      workspaceId: 'w1',
    });

    expect(resultado.purchasesPaid).toBe(2);
    expect(resultado.payment.referenceMonth).toBe('2025-01');

    expect(chamadas).toHaveLength(1);
    expect(chamadas[0].url).toContain('/statements/pay');
    expect(chamadas[0].init.method).toBe('POST');
    expect(JSON.parse(String(chamadas[0].init.body))).toEqual({
      cardId: 'card1',
      referenceMonth: '2025-01',
      accountId: 'acc1',
      amount: 150,
      workspaceId: 'w1',
    });
  });

  it('propaga a mensagem do servidor quando o ciclo já foi pago (409)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ detail: 'A fatura deste ciclo ja foi paga.' }), {
        status: 409,
        headers: { 'Content-Type': 'application/json' },
      })),
    );

    await expect(
      payStatement({ cardId: 'card1', referenceMonth: '2025-01', workspaceId: 'w1' }),
    ).rejects.toThrow('A fatura deste ciclo ja foi paga.');
  });
});
// 🧪 [FIM: TESTE - STATEMENTS]

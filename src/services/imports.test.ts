import { afterEach, describe, expect, it, vi } from 'vitest';
import { importTransactionsRequest } from './imports.ts';

/**
 * O envio do lote (§H7): o `POST /api/imports` é a chamada mais pesada do app — a deduplicação
 * compara o ARQUIVO INTEIRO com o histórico do workspace.
 */
const ITEM = {
  type: 'expense' as const,
  description: 'PAGAMENTO',
  amount: 10,
  date: '2026-08-17',
  status: 'paid' as const,
  tags: ['importado'],
  accountId: 'a1',
};

describe('importTransactionsRequest', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('envia o lote para POST /imports e devolve o recibo do servidor', async () => {
    const chamadas: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        chamadas.push({ url, init });
        return new Response(JSON.stringify({ id: 'j1', imported: 1, duplicates: 0 }), {
          status: 201,
        });
      }),
    );

    const job = await importTransactionsRequest({
      workspaceId: 'w1',
      meta: { file: 'MP.pdf', format: 'PDF' },
      items: [ITEM],
    });

    expect(job.id).toBe('j1');
    expect(chamadas[0].url).toContain('/imports');
    expect(chamadas[0].init.method).toBe('POST');
    expect(JSON.parse(String(chamadas[0].init.body))).toMatchObject({
      workspaceId: 'w1',
      items: [ITEM],
    });
  });

  it('espera bem mais que 60 s: a deduplicação cresce com o histórico do workspace (§H7)', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise<Response>((_resolver, rejeitar) => {
            init.signal?.addEventListener('abort', () =>
              rejeitar(new DOMException('Aborted', 'AbortError')),
            );
          }),
      ),
    );

    const erroCapturado = importTransactionsRequest({
      workspaceId: 'w1',
      meta: { file: 'MP.pdf', format: 'PDF' },
      items: [ITEM],
    }).then(
      () => null,
      (erro: Error) => erro,
    );

    // O teto antigo (60 s) NAO aborta mais: uma base grande seguiria falhando por tempo.
    await vi.advanceTimersByTimeAsync(60_001);
    // O teto do LOTE aborta — e a mensagem diz o tempo real (é ela que a tela mostra).
    await vi.advanceTimersByTimeAsync(300_000);

    const erro = await erroCapturado;
    expect(erro?.message).toBe('Tempo esgotado: o servidor não respondeu em 300 s.');
  });
});

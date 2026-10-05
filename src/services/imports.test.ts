// 🧪 [INÍCIO: TESTE - IMPORTS]
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  aguardarImportacao,
  importTransactionsRequest,
  undoImportJob,
  uploadImportRequest,
} from './imports.ts';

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

// 🧪 [INÍCIO: TESTE - IMPORT TRANSACTIONS REQUEST]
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

/**
 * A FILA (F2): lote grande vai por `POST /imports/upload` (multipart com o arquivo ORIGINAL + os
 * itens já coletados) e a tela acompanha o estado até ele sair de `pending`/`processing`.
 */
// 🧪 [FIM: TESTE - IMPORT TRANSACTIONS REQUEST]
// 🧪 [INÍCIO: TESTE - UPLOAD IMPORT REQUEST F2]
describe('uploadImportRequest (F2)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('envia o arquivo e os itens coletados como multipart', async () => {
    const chamadas: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        chamadas.push({ url, init });
        return new Response(JSON.stringify({ jobId: 'j9', status: 'pending' }), { status: 202 });
      }),
    );

    const resumo = await uploadImportRequest({
      workspaceId: 'w1',
      format: 'OFX',
      fileName: 'extrato.ofx',
      file: new File(['OFXHEADER'], 'extrato.ofx', { type: 'text/plain' }),
      items: [ITEM],
    });

    expect(resumo).toEqual({ jobId: 'j9', status: 'pending' });
    expect(chamadas[0].url).toContain('/imports/upload');
    expect(chamadas[0].init.method).toBe('POST');

    const corpo = chamadas[0].init.body as FormData;
    expect(corpo).toBeInstanceOf(FormData);
    expect(corpo.get('file')).toBeInstanceOf(File);
    expect(corpo.get('workspaceId')).toBe('w1');
    expect(corpo.get('format')).toBe('OFX');
    expect(corpo.get('fileName')).toBe('extrato.ofx');
    expect(JSON.parse(String(corpo.get('items')))).toEqual([ITEM]);
  });

  it('sem cartão o destino é a conta: `cardId` e `workspaceId` não são inventados', async () => {
    const corpos: FormData[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        corpos.push(init.body as FormData);
        return new Response(JSON.stringify({ jobId: 'j9', status: 'pending' }), { status: 202 });
      }),
    );

    await uploadImportRequest({
      format: 'OFX',
      fileName: 'extrato.ofx',
      file: new File(['x'], 'extrato.ofx'),
      items: [ITEM],
    });

    expect(corpos[0].get('cardId')).toBeNull();
    expect(corpos[0].get('workspaceId')).toBeNull();
  });
});
// 🧪 [FIM: TESTE - UPLOAD IMPORT REQUEST F2]

// 🧪 [INÍCIO: TESTE - AGUARDAR IMPORTACAO F2]
describe('aguardarImportacao (F2)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('devolve na hora quando o lote JÁ terminou (nenhuma espera)', async () => {
    let chamadas = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        chamadas += 1;
        return new Response(
          JSON.stringify({
            jobId: 'j1', status: 'completed', found: 10, imported: 9,
            duplicates: 1, ignored: 0, possible: 0, errors: 0,
          }),
          { status: 200 },
        );
      }),
    );

    const final = await aguardarImportacao('j1');

    expect(final.status).toBe('completed');
    expect(final.imported).toBe(9);
    expect(chamadas).toBe(1);
  });

  it('repete a consulta até sair de `pending`/`processing` e reporta cada leitura', async () => {
    vi.useFakeTimers();
    const estados = ['pending', 'processing', 'completed'];
    let indice = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            jobId: 'j1', status: estados[indice++], found: 0, imported: 0,
            duplicates: 0, ignored: 0, possible: 0, errors: 0,
          }),
          { status: 200 },
        ),
      ),
    );

    const vistos: string[] = [];
    const promessa = aguardarImportacao('j1', (estado) => vistos.push(estado.status));
    // A primeira leitura é imediata; as seguintes dependem das esperas (2 s e, depois, 3 s).
    await vi.advanceTimersByTimeAsync(2_000);
    await vi.advanceTimersByTimeAsync(15_000);
    const final = await promessa;

    expect(final.status).toBe('completed');
    expect(vistos).toEqual(['pending', 'processing', 'completed']);
  });

  it('devolve o estado de FALHA (quem chama decide o que mostrar na tela)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            jobId: 'j2', status: 'failed', found: 1, imported: 0,
            duplicates: 0, ignored: 0, possible: 0, errors: 1, error: 'Storage indisponivel',
          }),
          { status: 200 },
        ),
      ),
    );

    const final = await aguardarImportacao('j2');

    expect(final.status).toBe('failed');
    expect(final.error).toContain('indisponivel');
  });
});
// 🧪 [FIM: TESTE - AGUARDAR IMPORTACAO F2]

// 🧪 [INÍCIO: TESTE - UNDO IMPORT JOB]
/**
 * O DESFAZER (§F1): reverte o efeito de cada lançamento do lote e re-baseia os saldos do workspace.
 * O teto tem de ser o de LOTE (300 s), não o padrão (60 s) — senão um lote grande abortava a tela no
 * meio do trabalho (o servidor seguia e commitava) e o usuário via "não foi possível desfazer".
 */
describe('undoImportJob', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('chama POST /imports/{id}/undo e devolve o resultado do servidor', async () => {
    const chamadas: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        chamadas.push({ url, init });
        return new Response(
          JSON.stringify({ removed: 2, lastrosRemovidos: 0, saldosReconciliados: 1 }),
          { status: 200 },
        );
      }),
    );

    const resultado = await undoImportJob('job-1');

    expect(resultado.removed).toBe(2);
    expect(resultado.saldosReconciliados).toBe(1);
    expect(chamadas[0].url).toContain('/imports/job-1/undo');
    expect(chamadas[0].init.method).toBe('POST');
  });

  it('espera o teto do LOTE: não aborta aos 60 s (o re-base é O(histórico))', async () => {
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

    const erroCapturado = undoImportJob('job-2').then(
      () => null,
      (erro: Error) => erro,
    );

    // O teto padrão (60 s) NÃO aborta mais.
    await vi.advanceTimersByTimeAsync(60_001);
    // O teto do LOTE aborta — com a mensagem de 300 s.
    await vi.advanceTimersByTimeAsync(300_000);

    const erro = await erroCapturado;
    expect(erro?.message).toBe('Tempo esgotado: o servidor não respondeu em 300 s.');
  });
});
// 🧪 [FIM: TESTE - UNDO IMPORT JOB]
// 🧪 [FIM: TESTE - IMPORTS]

// 🧪 [INÍCIO: TESTE - MERCADOPAGO]
import { afterEach, describe, expect, it, vi } from 'vitest';
import { atualizarHistorico, importarDoMercadoPago, precisaRegistrarSaldoInicial, syncMudouAlgo } from './mercadoPago.ts';
import type { MercadoPagoSyncSummary } from './mercadoPago.ts';

/**
 * Recarregamento das telas após as ações do Mercado Pago.
 *
 * - **"Atualizar histórico" sem pendentes** NÃO relê: nada foi criado, e a faixa "Sincronizando…"
 *   não deve acender à toa.
 * - **"Importar do Mercado Pago" relê SEMPRE** (é ação manual): o banco pode já ter os lançamentos
 *   mesmo quando o resumo diz "0 novo" — sem reler, eles ficariam invisíveis até um F5.
 */

const resumo = (parcial: Partial<MercadoPagoSyncSummary>): MercadoPagoSyncSummary => ({
  accountId: 'a1',
  accountsCreated: 0,
  // O backend marca 1 sempre que a conta já existia: é "confirmou", não mudança.
  accountsUpdated: 1,
  cardsCreated: 0,
  cardsUpdated: 0,
  transactionsCreated: 0,
  transactionsSkipped: 0,
  transactionsIgnored: 0,
  days: 90,
  ...parcial,
});

// 🧪 [INÍCIO: TESTE - SYNC MUDOU ALGO]
describe('syncMudouAlgo', () => {
  it('não considera mudança quando nada foi criado, restaurado ou reconciliado', () => {
    expect(syncMudouAlgo(resumo({}))).toBe(false);
    expect(syncMudouAlgo(resumo({ accountsUpdated: 1, cardsUpdated: 1 }))).toBe(false);
  });

  it('detecta conta/cartão criados, lançamento novo, restaurado e status reconciliado', () => {
    expect(syncMudouAlgo(resumo({ accountsCreated: 1 }))).toBe(true);
    expect(syncMudouAlgo(resumo({ cardsCreated: 1 }))).toBe(true);
    expect(syncMudouAlgo(resumo({ transactionsCreated: 2 }))).toBe(true);
    expect(syncMudouAlgo(resumo({ transactionsRestored: 1 }))).toBe(true);
    expect(syncMudouAlgo(resumo({ statusUpdated: 1 }))).toBe(true);
  });
});
// 🧪 [FIM: TESTE - SYNC MUDOU ALGO]


// 🧪 [INÍCIO: TESTE - PRECISA REGISTRAR SALDO INICIAL]
describe('precisaRegistrarSaldoInicial', () => {
  it('sinaliza quando o sync marca saldoSemPontoDePartida', () => {
    expect(precisaRegistrarSaldoInicial(resumo({ saldoSemPontoDePartida: true }))).toBe(true);
  });

  it('não sinaliza sem a marca (campo ausente = false)', () => {
    expect(precisaRegistrarSaldoInicial(resumo({}))).toBe(false);
    expect(precisaRegistrarSaldoInicial(resumo({ saldoSemPontoDePartida: false }))).toBe(false);
  });
});
// 🧪 [FIM: TESTE - PRECISA REGISTRAR SALDO INICIAL]

// 🧪 [INÍCIO: TESTE - RECARREGAMENTO DAS TELAS]
describe('recarregamento das telas', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('"Atualizar histórico" sem pendentes NÃO relê as coleções (interrompe a sincronização)', async () => {
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(String(url));
        return new Response(JSON.stringify({ documented: 0, jobId: null }), { status: 200 });
      }),
    );

    const dados = await atualizarHistorico('w1');

    expect(dados.documented).toBe(0);
    // Só a chamada da própria ação: nenhuma coleção foi relida.
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain('/mercadopago/historico');
  });

  it('"Importar do Mercado Pago" relê as coleções SEMPRE — mesmo sem mudança (ação manual)', async () => {
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const alvo = String(url);
        urls.push(alvo);
        // A ação devolve o resumo do sync; as COLEÇÕES recarregadas logo em seguida devolvem lista.
        if (alvo.includes('/mercadopago/sync')) {
          return new Response(JSON.stringify(resumo({ transactionsSkipped: 3 })), { status: 200 });
        }
        return new Response(JSON.stringify([]), { status: 200 });
      }),
    );

    const dados = await importarDoMercadoPago('w1', { hours: 24 });

    expect(syncMudouAlgo(dados)).toBe(false);
    // Mesmo quando o resumo diz "0 novo", o refresh pós-sync roda SEMPRE: o banco pode já ter os
    // lançamentos (ex.: tentativa anterior que gravou e estourou o tempo). §5 (virada): a coleção de
    // `transactions` NÃO é mais recarregada inteira — o refresh INVALIDA as fatias (as telas releem
    // a janela) e re-lê as demais coleções; por isso o sinal aqui é a releitura das contas.
    expect(urls[0]).toContain('/mercadopago/sync');
    expect(urls.some((u) => u.includes('/accounts'))).toBe(true);
  });

  it('"Importar do Mercado Pago" espera o teto de LOTE: a ingestão cresce com o histórico', async () => {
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

    const erroCapturado = importarDoMercadoPago('w1', { days: 30 }).then(
      () => null,
      (erro: Error) => erro,
    );

    // O teto CURTO (60 s) NÃO aborta mais: uma janela de meses seguiria falhando por tempo.
    await vi.advanceTimersByTimeAsync(60_001);
    // O teto do LOTE aborta — e a mensagem diz o tempo real (é ela que a tela mostra).
    await vi.advanceTimersByTimeAsync(300_000);

    const erro = await erroCapturado;
    expect(erro?.message).toBe('Tempo esgotado: o servidor não respondeu em 300 s.');
  });
});
// 🧪 [FIM: TESTE - RECARREGAMENTO DAS TELAS]


// 🧪 [INÍCIO: TESTE - CONTA DO POTE NO SYNC]
describe('conta do pote no sync (§60)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** Captura o corpo enviado ao `/mercadopago/sync` (as coleções relidas devolvem lista). */
  const capturarCorpo = (corpos: Record<string, unknown>[]): void => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (String(url).includes('/mercadopago/sync')) {
          corpos.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
          return new Response(JSON.stringify(resumo({})), { status: 200 });
        }
        return new Response(JSON.stringify([]), { status: 200 });
      }),
    );
  };

  it('manda `contaPoteId` no corpo quando a conta do pote é escolhida', async () => {
    const corpos: Record<string, unknown>[] = [];
    capturarCorpo(corpos);

    await importarDoMercadoPago('w1', { days: 30 }, false, 'accPote');

    expect(corpos[0].contaPoteId).toBe('accPote');
    expect(corpos[0].workspaceId).toBe('w1');
  });

  it('não manda `contaPoteId` quando nenhum pote foi escolhido (ponta única)', async () => {
    const corpos: Record<string, unknown>[] = [];
    capturarCorpo(corpos);

    await importarDoMercadoPago('w1', { days: 30 });

    expect('contaPoteId' in corpos[0]).toBe(false);
  });
});
// 🧪 [FIM: TESTE - CONTA DO POTE NO SYNC]
// 🧪 [FIM: TESTE - MERCADOPAGO]

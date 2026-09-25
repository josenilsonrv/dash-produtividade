// 🧪 [INÍCIO: TESTE - MERCADOPAGO]
import { afterEach, describe, expect, it, vi } from 'vitest';
import { atualizarHistorico, importarDoMercadoPago, syncMudouAlgo } from './mercadoPago.ts';
import type { MercadoPagoSyncSummary } from './mercadoPago.ts';

/**
 * Regressão do "Sincronizando…" PRESO: uma ação que não encontrou nada (ex.: "Atualizar histórico"
 * sem pendentes) ainda disparava o recarregamento de contas/cartões/lançamentos/Histórico — a faixa
 * global ficava acesa depois do aviso, como se o trabalho continuasse. Estes testes travam a REGRA:
 * sem mudança, não há recarregamento.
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

// 🧪 [INÍCIO: TESTE - RECARREGAMENTO DAS TELAS]
describe('recarregamento das telas', () => {
  afterEach(() => vi.unstubAllGlobals());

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

  it('"Importar do Mercado Pago" sem mudança também não relê as coleções', async () => {
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(String(url));
        return new Response(JSON.stringify(resumo({ transactionsSkipped: 3 })), { status: 200 });
      }),
    );

    const dados = await importarDoMercadoPago('w1', { hours: 24 });

    expect(syncMudouAlgo(dados)).toBe(false);
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain('/mercadopago/sync');
  });
});
// 🧪 [FIM: TESTE - RECARREGAMENTO DAS TELAS]
// 🧪 [FIM: TESTE - MERCADOPAGO]

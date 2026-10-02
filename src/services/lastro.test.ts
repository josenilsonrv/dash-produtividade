// 🧪 [INÍCIO: TESTE - LASTRO]
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ajustarLastro } from './lastro.ts';

/**
 * O ajuste de lastro (§61) é chamado pelo app LOGO DEPOIS do sync do provedor: o sync SINALIZA o
 * saldo negativo (`saldoSemPontoDePartida`) e NÃO cria o ajuste — quem cria é esta chamada. É o
 * que faz o lançamento "Ajuste de saldo" aparecer na tela de Transações.
 */
// 🧪 [INÍCIO: TESTE - AJUSTAR LASTRO]
describe('ajustarLastro', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('chama POST /lastro/ajustar com o workspace e devolve o que foi ajustado', async () => {
    const chamadas: { url: string; corpo: unknown }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        chamadas.push({ url: String(url), corpo: JSON.parse(String(init.body ?? '{}')) });
        return new Response(
          JSON.stringify({
            ajustados: 1,
            detalhes: [
              { accountId: 'accEco', valor: 339.96, lancamentos: ['t1', 't2'], par: true },
            ],
          }),
          { status: 200 },
        );
      }),
    );

    const resultado = await ajustarLastro('w1');

    expect(resultado.ajustados).toBe(1);
    expect(resultado.detalhes[0].accountId).toBe('accEco');
    expect(resultado.detalhes[0].par).toBe(true);
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0].url).toContain('/lastro/ajustar');
    expect(chamadas[0].corpo).toEqual({ workspaceId: 'w1' });
  });

  it('sem conta a ajustar, devolve 0 e nenhum detalhe', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ ajustados: 0, detalhes: [] }), { status: 200 })),
    );

    const resultado = await ajustarLastro('w1');

    expect(resultado).toEqual({ ajustados: 0, detalhes: [] });
  });
});
// 🧪 [FIM: TESTE - AJUSTAR LASTRO]
// 🧪 [FIM: TESTE - LASTRO]

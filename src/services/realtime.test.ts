// 🧪 [INÍCIO: TESTE - REALTIME]
/**
 * Canal de tempo real (F4): o envelope ganhou `event`/`action` — e o cliente ANTIGO continua
 * funcionando, porque só `type` e `resources` importam para ele.
 *
 * Ambiente dos testes é `node` (sem DOM): `conectarTempoReal` depende de `window`, então o que se
 * testa aqui é a REGRA do envelope e a entrega por assinatura (`avisarMudancaLocal` usa o mesmo
 * caminho de notificação do WebSocket). O smoke cobre a renderização das telas.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { assinarMudanca, avisarMudancaLocal, ehMudancaDeDados } from './realtime.ts';

// 🧪 [INÍCIO: TESTE - EH MUDANCA DE DADOS COMPATIBILIDADE DO ENVEL]
describe('ehMudancaDeDados (compatibilidade do envelope)', () => {
  it('aceita o envelope ANTIGO (type + resources)', () => {
    expect(ehMudancaDeDados({ type: 'data.changed', resources: ['transactions'] })).toBe(true);
  });

  it('aceita o envelope NOVO, com event/action e sem mudar type/resources', () => {
    expect(
      ehMudancaDeDados({
        type: 'data.changed',
        event: 'transaction.created',
        action: 'create',
        resources: ['transactions', 'accounts'],
      }),
    ).toBe(true);
  });

  it('recusa o que não é aviso de dados (ex.: auth.error)', () => {
    expect(ehMudancaDeDados({ type: 'auth.error', detail: 'sessão recusada' })).toBe(false);
    expect(ehMudancaDeDados(null)).toBe(false);
    expect(ehMudancaDeDados(undefined)).toBe(false);
  });
});
// 🧪 [FIM: TESTE - EH MUDANCA DE DADOS COMPATIBILIDADE DO ENVEL]

// 🧪 [INÍCIO: TESTE - ASSINATURA POR RECURSO]
describe('assinatura por recurso', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('avisa só quem assinou o recurso afetado', () => {
    const deTransacoes = vi.fn();
    const deCategorias = vi.fn();
    const cancelarA = assinarMudanca('transactions', deTransacoes);
    const cancelarB = assinarMudanca('categories', deCategorias);

    avisarMudancaLocal(['transactions']);

    expect(deTransacoes).toHaveBeenCalledTimes(1);
    expect(deCategorias).not.toHaveBeenCalled();
    cancelarA();
    cancelarB();
  });

  it('`["*"]` avisa todo mundo (reset, restauração, remoção de workspace)', () => {
    const deTransacoes = vi.fn();
    const cancelar = assinarMudanca('transactions', deTransacoes);

    avisarMudancaLocal(['*']);

    expect(deTransacoes).toHaveBeenCalledTimes(1);
    cancelar();
  });

  it('cancelar a assinatura para de avisar', () => {
    const ouvinte = vi.fn();
    assinarMudanca('transactions', ouvinte)();

    avisarMudancaLocal(['transactions']);

    expect(ouvinte).not.toHaveBeenCalled();
  });
});
// 🧪 [FIM: TESTE - ASSINATURA POR RECURSO]

// 🧪 [INÍCIO: TESTE - REALTIME CONCILIACAO]
/**
 * CONCILIAÇÃO NO TEMPO REAL (etapa G do carregamento).
 *
 * O servidor passou a publicar `transactions`/`accounts`/`importJobs` em toda escrita de
 * `/api/conciliation/...` (mapa `services/realtime.py::RECURSOS_POR_PREFIXO`). Aqui garantimos o
 * lado do cliente: a tela assina o que a afeta e AGRUPA a recarga (uma rajada = uma leitura).
 */
const PAGINA = (): string => {
  const arquivos = import.meta.glob('../pages/**/*.tsx', {
    query: '?raw',
    import: 'default',
    eager: true,
  }) as Record<string, string>;
  return arquivos['../pages/ReconciliationPage.tsx'] ?? '';
};

describe('Conciliação — tempo real (etapa G)', () => {
  it('um aviso de transactions/accounts chega aos dois ouvintes, uma vez cada', () => {
    const deTransacoes = vi.fn();
    const deContas = vi.fn();
    const sairA = assinarMudanca('transactions', deTransacoes);
    const sairB = assinarMudanca('accounts', deContas);

    avisarMudancaLocal(['transactions', 'accounts', 'importJobs']);

    expect(deTransacoes).toHaveBeenCalledTimes(1);
    expect(deContas).toHaveBeenCalledTimes(1);
    sairA();
    sairB();
  });

  it('a TELA assina as coleções e AGRUPA a recarga (debounce)', () => {
    const pagina = PAGINA();
    expect(pagina).toContain("assinarMudanca('transactions'");
    expect(pagina).toContain("assinarMudanca('accounts'");
    expect(pagina).toContain('clearTimeout(timer)');
    expect(pagina).toContain('INÍCIO: PÁGINA - RECONCILIATION - TEMPO REAL');
  });
});
// 🧪 [FIM: TESTE - REALTIME CONCILIACAO]
// 🧪 [FIM: TESTE - REALTIME]

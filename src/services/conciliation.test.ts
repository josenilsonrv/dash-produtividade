// 🧪 [INÍCIO: TESTE - CONCILIATION]
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  carregarFila,
  classificarConciliacao,
  conciliarEmLoteRequest,
  fetchFilaDaConciliacao,
  FILTROS_VAZIOS,
  filtrosAtivos,
  filtrosParaParams,
  lerFilaEmCache,
  temFiltros,
} from './conciliation.ts';
import { definirWorkspaceDaConsulta, limparConsultas } from './queries.ts';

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

// 🧪 [INÍCIO: TESTE - CONCILIACAO UMA CHAMADA POR ACAO]
/**
 * CUSTO DA ESCRITA (etapa C do carregamento da Conciliação).
 *
 * O defeito guardado aqui: cada item resolvido chamava `refreshAfterSync()` — 4 coleções (contas,
 * cartões, importações, conexões) + a fila inteira. Dez decisões viravam ~40 requisições.
 *
 * A regra nova: UMA escrita por ação, UMA releitura da fila e a confirmação barata (fatias de
 * `transactions` + contas em segundo plano) — sem `refreshAfterSync` no caminho do clique.
 */
const PAGINA = (): string => {
  const arquivos = import.meta.glob('../pages/**/*.tsx', {
    query: '?raw',
    import: 'default',
    eager: true,
  }) as Record<string, string>;
  return arquivos['../pages/ReconciliationPage.tsx'] ?? '';
};

describe('Conciliação — uma chamada por ação (etapa C)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('a fila é UMA leitura: GET /conciliation/queue com workspace e limite', async () => {
    const chamadas: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        chamadas.push({ url, init });
        return new Response(
          JSON.stringify({
            grupos: { triagem: [], receita: [], transferencia: [], categoria: [], concluido: [] },
            counts: { triagem: 0, receita: 0, transferencia: 0, categoria: 0, concluido: 0 },
          }),
          { status: 200 },
        );
      }),
    );

    const fila = await fetchFilaDaConciliacao('w1', 50);

    expect(fila.counts.triagem).toBe(0);
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0].url).toContain('/conciliation/queue?workspaceId=w1');
    expect(chamadas[0].url).toContain('limite=50');
  });

  it('a ação unitária é UM POST (`/conciliation/{id}/classify`)', async () => {
    const chamadas: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        chamadas.push({ url, init });
        return new Response(JSON.stringify({ id: 't1', type: 'expense' }), { status: 200 });
      }),
    );

    await classificarConciliacao('t1', 'expense');

    expect(chamadas).toHaveLength(1);
    expect(chamadas[0].url).toContain('/conciliation/t1/classify');
    expect(chamadas[0].init.method).toBe('POST');
  });

  it('Resgate/Aplicação mandam transferKind no classify', async () => {
    const chamadas: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        chamadas.push({ url, init });
        return new Response(JSON.stringify({ id: 't1', type: 'transfer' }), { status: 200 });
      }),
    );

    await classificarConciliacao('t1', 'transfer', false, 'resgate');

    expect(chamadas).toHaveLength(1);
    expect(chamadas[0].url).toContain('/conciliation/t1/classify');
    expect(JSON.parse(String(chamadas[0].init.body))).toEqual({
      type: 'transfer',
      semCategoria: false,
      transferKind: 'resgate',
    });
  });

  it('a TELA não usa `refreshAfterSync` e confirma pela fila, fatias e contas', () => {
    const pagina = PAGINA();
    // A menção pode existir em comentário (documenta o "antes"); o USO/import não pode voltar.
    expect(pagina).not.toContain('await refreshAfterSync(');
    expect(pagina).not.toContain('refreshAfterSync }');
    expect(pagina).toContain('const confirmarEscrita');
    expect(pagina).toContain("invalidarFatia('transactions')");
    expect(pagina).toContain('void db.accounts.sync()');
    // O clique não ESPERA as contas (segundo plano).
    expect(pagina).not.toContain('await db.accounts.sync()');
  });

  it('item e lote usam a MESMA confirmação, e a fila tem um único dono de leitura', () => {
    const pagina = PAGINA();
    expect(pagina.match(/confirmarEscrita\(\);/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    expect(pagina).toContain('[confirmarEscrita, fila, pushToast]');
    expect(pagina.match(/carregarFila\(/g)?.length).toBe(1);
  });
});
// 🧪 [FIM: TESTE - CONCILIACAO UMA CHAMADA POR ACAO]

// 🧪 [INÍCIO: TESTE - CLASSIFY COM PONTAS]
/**
 * PONTAS NA TRIAGEM (§44, Fase 2): o "Conciliar (1 passo)" manda as pontas no MESMO `classify` —
 * uma requisição, uma escrita e um re-base (nada de classificar e depois resolver).
 */
describe('classificarConciliacao — pontas na TRIAGEM', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('manda origemId/destinoId na MESMA escrita do classify', async () => {
    const chamadas: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        chamadas.push({ url, init });
        return new Response(JSON.stringify({ id: 't1', type: 'transfer' }), { status: 200 });
      }),
    );

    await classificarConciliacao('t1', 'transfer', false, undefined, {
      origemId: 'accA',
      destinoId: 'accB',
    });

    expect(chamadas).toHaveLength(1);
    expect(chamadas[0].url).toContain('/conciliation/t1/classify');
    expect(JSON.parse(String(chamadas[0].init.body))).toEqual({
      type: 'transfer',
      semCategoria: false,
      origemId: 'accA',
      destinoId: 'accB',
    });
  });

  it('sem pontas, o payload continua o de sempre', async () => {
    const chamadas: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        chamadas.push({ url, init });
        return new Response(JSON.stringify({ id: 't1' }), { status: 200 });
      }),
    );

    await classificarConciliacao('t1', 'expense', true);

    expect(JSON.parse(String(chamadas[0].init.body))).toEqual({
      type: 'expense',
      semCategoria: true,
    });
  });
});
// 🧪 [FIM: TESTE - CLASSIFY COM PONTAS]

// 🧪 [INÍCIO: TESTE - CONCILIACAO FILA INSTANTANEA]
/**
 * FILA INSTANTÂNEA AO VOLTAR (etapa E do carregamento).
 *
 * O defeito guardado aqui: a fila não era guardada — toda visita recomeçava do zero e o usuário
 * encarava a espera mesmo quando nada tinha mudado. Agora a tela pinta o que a SESSÃO já conhece
 * (cache por workspace) e revalida por trás; `null` no cache significa "ainda não sei", nunca
 * "vazio".
 */
const FILA_VAZIA = {
  grupos: { triagem: [], receita: [], transferencia: [], categoria: [], concluido: [] },
  counts: { triagem: 0, receita: 0, transferencia: 0, categoria: 0, concluido: 0 },
};

function stubFila(triagem = 3): { urls: string[] } {
  const urls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      urls.push(url);
      return new Response(
        JSON.stringify({ ...FILA_VAZIA, counts: { ...FILA_VAZIA.counts, triagem } }),
        { status: 200 },
      );
    }),
  );
  return { urls };
}

describe('Conciliação — fila instantânea (etapa E)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('guarda a fila em cache e a devolve para a tela abrir preenchida', async () => {
    limparConsultas();
    definirWorkspaceDaConsulta('w1');
    const { urls } = stubFila(3);

    expect(lerFilaEmCache(50)).toBeNull(); // "ainda não sei"

    const dados = await carregarFila(50);

    expect(dados.counts.triagem).toBe(3);
    expect(lerFilaEmCache(50)?.counts.triagem).toBe(3);
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain('/conciliation/queue');
    expect(urls[0]).toContain('workspaceId=w1');
  });

  it('`carregarFila` REVALIDA: descarta o cache e busca de novo', async () => {
    limparConsultas();
    definirWorkspaceDaConsulta('w1');
    const { urls } = stubFila(3);

    await carregarFila(50);
    await carregarFila(50);

    expect(urls).toHaveLength(2);
  });

  it('duas leituras SIMULTÂNEAS viram UMA requisição (dedupe em voo)', async () => {
    limparConsultas();
    definirWorkspaceDaConsulta('w1');
    const { urls } = stubFila(3);

    const [a, b] = await Promise.all([carregarFila(50), carregarFila(50)]);

    expect(a.counts.triagem).toBe(3);
    expect(b.counts.triagem).toBe(3);
    expect(urls).toHaveLength(1);
  });

  it('o cache é POR WORKSPACE — trocar de ambiente não vaza a fila anterior', async () => {
    limparConsultas();
    definirWorkspaceDaConsulta('w1');
    stubFila(3);
    await carregarFila(50);
    expect(lerFilaEmCache(50)).not.toBeNull();

    definirWorkspaceDaConsulta('w2');

    expect(lerFilaEmCache(50)).toBeNull();
  });

  it('a TELA pinta o cache ANTES de revalidar', () => {
    const pagina = PAGINA();
    expect(pagina).toContain('lerFilaEmCache(LIMITE)');
    expect(pagina.indexOf('setFila(emCache)')).toBeLessThan(pagina.indexOf('carregar();'));
  });
});
// 🧪 [FIM: TESTE - CONCILIACAO FILA INSTANTANEA]

// 🧪 [INÍCIO: TESTE - CONCILIACAO JANELA DE CONCLUIDOS]
/**
 * JANELA DO BLOCO CONCLUÍDOS (etapa F, lado do cliente).
 *
 * O bloco cresce sem parar; o servidor passou a recortá-lo por data e a DEVOLVER a janela usada.
 * A tela pede 30 dias por padrão e DIZ o que está mostrando — nada de lista silenciosamente parcial.
 */
describe('Conciliação — janela de concluídos (etapa F no cliente)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('pede a janela padrão (30 dias) e mostra a que o servidor devolveu', async () => {
    limparConsultas();
    definirWorkspaceDaConsulta('w1');
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(url);
        return new Response(JSON.stringify({ ...FILA_VAZIA, diasConcluidos: 30 }), { status: 200 });
      }),
    );

    const fila = await carregarFila(50);

    expect(urls[0]).toContain('diasConcluidos=30');
    expect(fila.diasConcluidos).toBe(30);
  });

  it('a TELA diz o que está mostrando no bloco Concluídos', () => {
    const pagina = PAGINA();
    expect(pagina).toContain('Mostrando os últimos');
    expect(pagina).toContain('fila?.diasConcluidos');
  });
});
// 🧪 [FIM: TESTE - CONCILIACAO JANELA DE CONCLUIDOS]
// 🧪 [INÍCIO: TESTE - CONCILIACAO FILTROS]
describe('Conciliação — filtros da fila', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('monta só os params preenchidos (busca com trim, valor numérico)', () => {
    expect(
      filtrosParaParams({
        busca: '  Mercado  ',
        de: '2026-09-01',
        ate: '',
        conta: 'accA',
        tipo: 'expense',
        valorMin: 10.5,
        valorMax: '',
      }),
    ).toEqual({
      busca: 'Mercado',
      de: '2026-09-01',
      conta: 'accA',
      tipo: 'expense',
      valorMin: 10.5,
    });
    expect(temFiltros(FILTROS_VAZIOS)).toBe(false);
    expect(filtrosAtivos(FILTROS_VAZIOS)).toBe(0);
  });

  it('carregarFila leva os filtros para a MESMA URL da fila', async () => {
    limparConsultas();
    definirWorkspaceDaConsulta('w1');
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(url);
        return new Response(
          JSON.stringify({ ...FILA_VAZIA, countsTotais: FILA_VAZIA.counts }),
          { status: 200 },
        );
      }),
    );

    const fila = await carregarFila(50, 30, {
      busca: 'Mercado',
      de: '2026-09-01',
      ate: '2026-09-30',
      conta: 'accA',
      tipo: 'expense',
      valorMin: 10,
      valorMax: 100,
    });

    expect(urls[0]).toContain('/conciliation/queue');
    expect(urls[0]).toContain('busca=Mercado');
    expect(urls[0]).toContain('de=2026-09-01');
    expect(urls[0]).toContain('ate=2026-09-30');
    expect(urls[0]).toContain('conta=accA');
    expect(urls[0]).toContain('tipo=expense');
    expect(urls[0]).toContain('valorMin=10');
    expect(urls[0]).toContain('valorMax=100');
    expect(fila.countsTotais?.triagem).toBe(0);
  });
});
// 🧪 [FIM: TESTE - CONCILIACAO FILTROS]


// 🧪 [FIM: TESTE - CONCILIATION]

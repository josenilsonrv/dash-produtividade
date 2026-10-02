// 🧪 [INÍCIO: TESTE - QUERIES]
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buscarFatia,
  caminhoDaFatia,
  definirWorkspaceDaConsulta,
  invalidarFatia,
  limparConsultas,
} from './queries.ts';

/** Stub do fetch que registra as URLs chamadas (a camada usa `api.get` → `fetch`). */
const stubFetch = (payload: unknown = []): { urls: string[] } => {
  const urls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      urls.push(String(url));
      return new Response(JSON.stringify(payload), { status: 200 });
    }),
  );
  return { urls };
};

// 🧪 [INÍCIO: TESTE - CONSULTAS FATIADAS]
describe('consultas fatiadas', () => {
  beforeEach(() => {
    limparConsultas();
    definirWorkspaceDaConsulta('w1');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('monta o caminho com o workspace e os params ordenados', () => {
    const caminho = caminhoDaFatia('transactions', { to: '2026-01-31', from: '2026-01-01' });
    expect(caminho).toBe('/transactions?from=2026-01-01&to=2026-01-31&workspaceId=w1');
  });

  it('serve do cache e não repete a requisição', async () => {
    const { urls } = stubFetch([{ id: 't1' }]);
    await buscarFatia('transactions', { from: '2026-01-01' });
    await buscarFatia('transactions', { from: '2026-01-01' });
    expect(urls).toHaveLength(1);
  });

  it('deduplica requisições em voo (mesma fatia pedida em paralelo)', async () => {
    const { urls } = stubFetch([{ id: 't1' }]);
    await Promise.all([
      buscarFatia('transactions', { from: '2026-01-01' }),
      buscarFatia('transactions', { from: '2026-01-01' }),
    ]);
    expect(urls).toHaveLength(1);
  });

  it('invalida só a fatia do recurso afetado', async () => {
    const { urls } = stubFetch([]);
    await buscarFatia('transactions', {});
    await buscarFatia('accounts', {});
    expect(urls).toHaveLength(2);

    invalidarFatia('transactions');

    await buscarFatia('transactions', {}); // refeita
    await buscarFatia('accounts', {}); // ainda em cache
    expect(urls).toHaveLength(3);
    expect(urls[2]).toContain('/transactions');
  });

  it('invalida também os recursos derivados do mesmo prefixo (count/agregações)', async () => {
    const { urls } = stubFetch([]);
    await buscarFatia('transactions', {});
    await buscarFatia('transactions/count', { imported: true });
    expect(urls).toHaveLength(2);

    invalidarFatia('transactions');

    await buscarFatia('transactions', {}); // refeita
    await buscarFatia('transactions/count', { imported: true }); // refeita (derivada)
    expect(urls).toHaveLength(4);
  });

  it('trocar de workspace zera o cache das fatias', async () => {
    const { urls } = stubFetch([]);
    await buscarFatia('transactions', {});
    definirWorkspaceDaConsulta('w2');
    await buscarFatia('transactions', {});
    expect(urls).toHaveLength(2);
    expect(urls[1]).toContain('workspaceId=w2');
  });
});
// 🧪 [FIM: TESTE - CONSULTAS FATIADAS]
// 🧪 [FIM: TESTE - QUERIES]

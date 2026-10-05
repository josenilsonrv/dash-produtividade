// 🧪 [INÍCIO: TESTE - COLLECTION]
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Guardas da FILA DURÁVEL de escritas (`outbox`).
 *
 * É a correção do bug relatado: desfazer uma importação mostrava tudo removido, mas a
 * exclusão nunca chegava ao servidor (rede oscilando / F5 / backend hibernando) — e a
 * leitura seguinte trazia os dados de volta ("a nuvem prevalece").
 *
 * O `api` é dublado: nenhuma requisição sai daqui.
 */
vi.mock('./api.ts', () => {
  class ApiError extends Error {
    status: number;

    constructor(status: number, message: string) {
      super(message);
      this.name = 'ApiError';
      this.status = status;
    }
  }

  return {
    ApiError,
    api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
  };
});

import { ApiError, api } from './api.ts';
import {
  atualizarAtividade,
  comAtividade,
  createRemoteCollection,
  descartarEscritasPendentes,
  enviarEscritasPendentes,
  escritasPendentes,
  finalizarAtividade,
  iniciarAtividade,
  subscribeSyncStatus,
  syncStatusSnapshot,
} from './collection.ts';

// 🧪 [INÍCIO: TESTE - CONTA]
interface Conta {
  id: string;
  nome: string;
}

const get = vi.mocked(api.get);
const del = vi.mocked(api.delete);

const criarColecao = () => createRemoteCollection<Conta>('accounts');
// 🧪 [FIM: TESTE - CONTA]

// 🧪 [INÍCIO: TESTE - COLLECTION FILA DUR VEL DE ESCRITAS]
describe('collection — fila durável de escritas', () => {
  beforeEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
    descartarEscritasPendentes();
  });

  it('a exclusão feita com a rede fora NÃO se perde e não volta no sync', async () => {
    const contas = criarColecao();
    get.mockResolvedValue([{ id: 'a', nome: 'Conta' }] as never);
    del.mockRejectedValue(new Error('Failed to fetch')); // rede fora (sem status)

    await contas.sync();
    expect(contas.all()).toHaveLength(1);

    vi.useFakeTimers();
    contas.remove('a'); // UI otimista: some da tela na hora
    expect(contas.all()).toEqual([]);
    expect(escritasPendentes()).toBe(1);

    // F5 / nova leitura: o servidor ainda devolve o item (a exclusão não chegou).
    const sincronizando = contas.sync();
    await vi.advanceTimersByTimeAsync(90000); // deixa o backoff terminar
    await sincronizando;

    // A alteração mais recente prevalece na tela E continua na fila para reenvio.
    expect(contas.all()).toEqual([]);
    expect(escritasPendentes()).toBe(1);
  });

  it('quando a conexão volta, o que estava pendente é enviado', async () => {
    const contas = criarColecao();
    get.mockResolvedValue([{ id: 'a', nome: 'Conta' }] as never);
    del.mockRejectedValue(new Error('Failed to fetch'));

    await contas.sync();
    vi.useFakeTimers();
    contas.remove('a');
    const sincronizando = contas.sync();
    await vi.advanceTimersByTimeAsync(90000);
    await sincronizando;
    expect(escritasPendentes()).toBe(1);

    // Rede de volta: o próximo envio drena a fila.
    vi.useRealTimers();
    del.mockResolvedValue({ ok: true } as never);
    await enviarEscritasPendentes();

    expect(escritasPendentes()).toBe(0);
    expect(del).toHaveBeenLastCalledWith('/accounts/a');
  });

  it('a criação feita offline também prevalece no cache', async () => {
    const contas = criarColecao();
    get.mockResolvedValue([] as never);
    vi.mocked(api.post).mockRejectedValue(new Error('Failed to fetch'));

    await contas.sync();
    vi.useFakeTimers();
    contas.create({ id: 'nova', nome: 'Conta nova' });
    const sincronizando = contas.sync();
    await vi.advanceTimersByTimeAsync(90000);
    await sincronizando;

    // O servidor não tem o item, mas o cache mantém o que o usuário criou (fila pendente).
    expect(contas.all().map((item) => item.id)).toEqual(['nova']);
    expect(escritasPendentes()).toBe(1);
  });

  it('recusa do servidor (4xx) descarta a operação, sem insistir para sempre', async () => {
    const contas = criarColecao();
    get.mockResolvedValue([{ id: 'a', nome: 'Conta' }] as never);
    del.mockRejectedValue(new ApiError(403, 'Acesso negado.'));

    await contas.sync();
    contas.remove('a');
    await enviarEscritasPendentes(); // 4xx não tem backoff: resolve na hora

    expect(escritasPendentes()).toBe(0);
    // O servidor é a verdade: o item recusado volta a aparecer.
    await contas.sync();
    expect(contas.all().map((item) => item.id)).toEqual(['a']);
  });
});
// 🧪 [FIM: TESTE - COLLECTION FILA DUR VEL DE ESCRITAS]

// 🧪 [INÍCIO: TESTE - COLLECTION ATIVIDADES]
/**
 * ATIVIDADES da faixa global: publicam no MESMO `subscribeSyncStatus` e nunca ficam PRESAS (nem
 * quando a operação falha). É o que faz a faixa dizer "o que" está sendo feito, não só "Sincronizando…".
 */
describe('atividades do SyncStatus', () => {
  it('inicia, atualiza e encerra — publicando cada mudança', () => {
    const visto: string[][] = [];
    const parar = subscribeSyncStatus((status) => {
      visto.push(status.activities.map((a) => a.id));
    });
    try {
      iniciarAtividade('x', 'Fazendo algo');
      expect(syncStatusSnapshot().activities.map((a) => a.id)).toEqual(['x']);

      atualizarAtividade('x', { total: 4, processed: 2 });
      expect(syncStatusSnapshot().activities[0]).toMatchObject({ total: 4, processed: 2 });

      finalizarAtividade('x');
      expect(syncStatusSnapshot().activities).toEqual([]);
    } finally {
      parar();
    }

    // O último estado publicado foi "sem atividades".
    expect(visto[visto.length - 1]).toEqual([]);
  });

  it('reinserir a mesma id não duplica a linha (atualiza o rótulo)', () => {
    iniciarAtividade('mesma', 'Primeiro');
    iniciarAtividade('mesma', 'De novo');
    expect(syncStatusSnapshot().activities).toEqual([{ id: 'mesma', label: 'De novo' }]);
    finalizarAtividade('mesma');
  });

  it('comAtividade inicia, roda e encerra MESMO em erro', async () => {
    const valor = await comAtividade('y', 'Operação', async () => {
      expect(syncStatusSnapshot().activities.map((a) => a.id)).toEqual(['y']);
      return 42;
    });
    expect(valor).toBe(42);
    expect(syncStatusSnapshot().activities).toEqual([]);

    await expect(
      comAtividade('z', 'Falha', async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    // A faixa NUNCA fica presa numa atividade que falhou.
    expect(syncStatusSnapshot().activities).toEqual([]);
  });
});
// 🧪 [FIM: TESTE - COLLECTION ATIVIDADES]
// 🧪 [FIM: TESTE - COLLECTION]

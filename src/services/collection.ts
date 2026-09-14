import { load, remove, save } from './storage.ts';
import { api } from './api.ts';
import { ESPERAS_DE_RETENTATIVA, valeTentarDeNovo } from '../lib/retry.ts';

export interface Identifiable {
  id: string;
}

/**
 * Repositorio de dados usado pelo app.
 *
 * As leituras (`all`/`find`) sao SINCRONAS — o app foi escrito assim e nao precisou
 * mudar. Por baixo, `createRemoteCollection` mantem um cache hidratado a partir de
 * `/api/<recurso>` e faz *write-through*: atualiza o cache na hora e envia a escrita
 * para o backend; `sync()` espera as escritas pendentes e re-hidrata.
 */
export interface Collection<T extends Identifiable> {
  /**
   * Nome do recurso na API (`/api/<recurso>`).
   *
   * Exposto para o canal de tempo real: é por este nome que a coleção se inscreve para ser
   * recarregada quando o backend avisa que ela mudou.
   */
  resource: string;
  all(): T[];
  find(id: string): T | undefined;
  create(item: T): T;
  update(id: string, changes: Partial<T>): T | undefined;
  remove(id: string): void;
  replace(items: T[]): void;
  /**
   * Limpa **apenas** o cache local (memória + espelho no `localStorage`), sem tocar no
   * servidor. Diferente de `replace([])`, que apagaria os dados de verdade.
   */
  clearLocal(): void;
  /** Aguarda as escritas pendentes e recarrega do servidor. */
  sync(): Promise<void>;
}

/**
 * Fila global de escritas: preserva a ORDEM das operacoes e permite que `sync()`
 * espere tudo que ainda esta em voo antes de reler do servidor.
 */
let writeChain: Promise<unknown> = Promise.resolve();

/** Estado de sincronização observável pela UI (ver `SyncBanner`). */
export interface SyncStatus {
  /** Escritas em voo ou leituras em andamento. */
  pending: number;
  /** Mensagem do último erro de rede (`null` quando está tudo certo). */
  error: string | null;
  /**
   * `true` enquanto estamos insistindo porque o backend parece estar acordando.
   *
   * O plano gratuito do Render hiberna por inatividade: a primeira requisição depois disso
   * demora. A UI mostra "acordando o servidor" em vez de erro — é espera, não falha.
   */
  waking: boolean;
}

let syncStatus: SyncStatus = { pending: 0, error: null, waking: false };
let syncListeners: ((status: SyncStatus) => void)[] = [];

function publish(patch: Partial<SyncStatus>): void {
  syncStatus = { ...syncStatus, ...patch };
  syncListeners.forEach((listener) => listener(syncStatus));
}

/** Valor atual do estado de sincronização (para o primeiro render de um componente). */
export function syncStatusSnapshot(): SyncStatus {
  return syncStatus;
}

/** Inscreve um componente nas mudanças do estado de sincronização. */
export function subscribeSyncStatus(listener: (status: SyncStatus) => void): () => void {
  syncListeners.push(listener);
  listener(syncStatus);
  return () => {
    syncListeners = syncListeners.filter((item) => item !== listener);
  };
}

/** Limpa o erro exibido (o banner usa antes de tentar de novo). */
export function clearSyncError(): void {
  publish({ error: null });
}

const describeError = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/**
 * Executa uma operação de rede contabilizando o estado.
 *
 * Sem isso, uma falha ficava só no `console.error`: o usuário via a UI otimista e não
 * tinha como saber que nada foi salvo.
 */
function track<T>(task: () => Promise<T>): Promise<T> {
  publish({ pending: syncStatus.pending + 1 });
  return task()
    .then((result) => {
      publish({ error: null });
      return result;
    })
    .catch((error: unknown) => {
      publish({ error: describeError(error) });
      throw error;
    })
    .finally(() => {
      publish({ pending: Math.max(syncStatus.pending - 1, 0) });
    });
}

function enqueue(task: () => Promise<unknown>): void {
  writeChain = writeChain.then(() => track(task)).catch((error: unknown) => {
    console.error('[FinControl] falha ao sincronizar com o backend:', error);
  });
}

function pendingWrites(): Promise<unknown> {
  return writeChain;
}

/**
 * Repete a operação algumas vezes quando a falha tem cara de "servidor acordando".
 *
 * Em vez de mostrar erro e tela vazia na primeira requisição depois da hibernação, insistimos
 * com pausas crescentes e avisamos a UI (`waking`) de que estamos esperando. Erros que não
 * passam com repetição (401, 403, 422...) sobem na hora.
 *
 * Exportada porque chamadas pontuais fora das coleções (ex.: o `/status` do Mercado Pago, que
 * decide se o card aparece) sofrem o mesmo problema do cold start.
 */
export async function tentarAteAcordar<T>(tarefa: () => Promise<T>): Promise<T> {
  let ultimoErro: unknown;

  for (let tentativa = 0; tentativa <= ESPERAS_DE_RETENTATIVA.length; tentativa += 1) {
    try {
      const resultado = await tarefa();
      if (tentativa > 0) publish({ waking: false });
      return resultado;
    } catch (erro) {
      ultimoErro = erro;
      if (!valeTentarDeNovo(erro) || tentativa === ESPERAS_DE_RETENTATIVA.length) break;
      publish({ waking: true });
      await new Promise((resolver) => setTimeout(resolver, ESPERAS_DE_RETENTATIVA[tentativa]));
    }
  }

  publish({ waking: false });
  throw ultimoErro;
}

/**
 * Repositorio ligado ao backend Python.
 *
 * Cache em memoria (com espelho em localStorage) hidratado por `GET /api/<recurso>`.
 * Escritas atualizam o cache de imediato e vao para o servidor em segundo plano.
 * Se o backend estiver fora do ar, o app continua navegando com o ultimo estado
 * conhecido e a falha aparece no console.
 */
export function createRemoteCollection<T extends Identifiable>(
  resource: string,
  seed: T[] = [],
): Collection<T> {
  const path = `/${resource}`;
  let items: T[] = load<T[]>(resource, seed);

  const clone = (value: T): T => ({ ...value });

  const commit = (next: T[]): void => {
    items = next;
    save(resource, items);
  };

  return {
    resource,
    all: () => items.map(clone),

    find: (id) => {
      const found = items.find((item) => item.id === id);
      return found ? clone(found) : undefined;
    },

    create: (item) => {
      commit([item, ...items]);
      enqueue(() => api.post(path, item));
      return clone(item);
    },

    update: (id, changes) => {
      let updated: T | undefined;
      commit(
        items.map((item) => {
          if (item.id !== id) return item;
          updated = { ...item, ...changes };
          return updated;
        }),
      );
      if (!updated) return undefined;
      enqueue(() => api.put(`${path}/${encodeURIComponent(id)}`, changes));
      return clone(updated);
    },

    remove: (id) => {
      commit(items.filter((item) => item.id !== id));
      enqueue(() => api.delete(`${path}/${encodeURIComponent(id)}`));
    },

    replace: (next) => {
      commit([...next]);
      enqueue(() => api.put(path, next));
    },

    clearLocal: () => {
      items = [];
      remove(resource);
    },

    sync: async () => {
      try {
        await pendingWrites();
        const fresh = await track(() => tentarAteAcordar(() => api.get<T[]>(path)));
        commit(fresh);
      } catch (error) {
        console.error(`[FinControl] ${path} indisponivel; mantendo o cache local.`, error);
      }
    },
  };
}


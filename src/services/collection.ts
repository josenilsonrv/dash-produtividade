// 🔄 [INÍCIO: SERVIÇO - COLLECTION]
import { load, remove, save } from './storage.ts';
import { api, ApiError } from './api.ts';
import { ESPERAS_DE_RETENTATIVA, pareceColdStart, valeTentarDeNovo } from '../lib/retry.ts';
import type { Activity } from '../lib/activities.ts';

// 🔄 [INÍCIO: SERVIÇO - COLLECTION - IDENTIFIABLE]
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
// 🔄 [FIM: SERVIÇO - COLLECTION - IDENTIFIABLE]
// 🔄 [INÍCIO: SERVIÇO - COLLECTION - COLLECTION]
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
 * FILA DURÁVEL de escritas (outbox persistido no `localStorage`).
 *
 * Cada escrita é gravada ANTES de ir para o servidor. Sem isso, uma exclusão feita com a
 * rede oscilando (ou interrompida por um F5, por fechar a aba, ou pela hibernação do backend
 * gratuito) era perdida em silêncio: a tela mostrava o item apagado, a próxima leitura do
 * servidor o trazia de volta e não havia nada para reenviar.
 *
 * Com a fila persistida, o que ficou pendente é reenviado no boot e em cada `sync()` — é o
 * que faz a ATUALIZAÇÃO MAIS RECENTE prevalecer, não importa de onde o sistema é acessado.
 */
// 🔄 [FIM: SERVIÇO - COLLECTION - COLLECTION]
// 🔄 [INÍCIO: SERVIÇO - COLLECTION - PENDING WRITE]
interface PendingWrite {
  /** Identificador local da operação (rastreio e desempate na reentrega). */
  key: string;
  /** Recurso da API (`/api/<resource>`). */
  resource: string;
  kind: 'create' | 'update' | 'delete' | 'replace';
  itemId?: string;
  payload?: unknown;
  queuedAt: string;
  /** Tentativas já feitas nesta execução/entre execuções (base do backoff). */
  attempts: number;
}

const OUTBOX_KEY = 'pendingWrites';

/** Quantas vezes insistimos numa escrita antes de parar (ela continua na fila). */
const MAX_TENTATIVAS_POR_PASSE = ESPERAS_DE_RETENTATIVA.length + 1;

let outbox: PendingWrite[] = load<PendingWrite[]>(OUTBOX_KEY, []);
let flushing: Promise<void> | null = null;

const persistirFila = (): void => save(OUTBOX_KEY, outbox);

// 🔄 [INÍCIO: SERVIÇO - COLLECTION - ESPELHO DE CACHE]
/**
 * Espelho do cache no `localStorage` com gravação ADIADA/COALESCIDA (Fase 2 de performance).
 *
 * `commit` precisa atualizar a MEMÓRIA na hora (o app lê daí), mas gravar o espelho a CADA clique
 * faz `JSON.stringify` da COLEÇÃO INTEIRA na thread principal — em `transactions` (milhares de
 * linhas) isso atrasa o próprio clique. Aqui a gravação do espelho é coalescida: várias escritas
 * seguidas viram UMA gravação, no próximo tick (o clique pinta primeiro e o espelho grava depois).
 *
 * A FILA DURÁVEL (`pendingWrites`) NÃO passa por aqui — `enqueue` continua persistindo na hora, que
 * é o que garante que nenhuma escrita para o SERVIDOR se perca num F5.
 */
const espelhosPendentes = new Map<string, unknown>();
let espelhoAgendado = false;

function agendarEspelho(resource: string, items: unknown): void {
  espelhosPendentes.set(resource, items);
  if (espelhoAgendado) return;
  espelhoAgendado = true;
  // `setTimeout` (macrotask), não `queueMicrotask`: deixa o evento que causou a escrita terminar
  // (e a tela pintar o estado otimista) ANTES do trabalho pesado de serialização.
  setTimeout(() => {
    espelhoAgendado = false;
    const lote = new Map(espelhosPendentes);
    espelhosPendentes.clear();
    lote.forEach((valor, chave) => save(chave, valor));
  }, 0);
}

/** Cancela uma gravação de espelho ainda pendente (usado ao limpar/remover o cache local). */
function cancelarEspelho(resource: string): void {
  espelhosPendentes.delete(resource);
}
// 🔄 [FIM: SERVIÇO - COLLECTION - ESPELHO DE CACHE]

const esperar = (ms: number): Promise<void> =>
  new Promise((resolver) => setTimeout(resolver, ms));

/** Estado de sincronização observável pela UI (ver `SyncBanner`). */
// 🔄 [FIM: SERVIÇO - COLLECTION - PENDING WRITE]
// 🔄 [INÍCIO: SERVIÇO - COLLECTION - SYNC STATUS]
export interface SyncStatus {
  /** Escritas aguardando envio (fila durável) ou leituras em andamento. */
  pending: number;
  /** Mensagem do último erro (`null` quando está tudo certo). */
  error: string | null;
  /**
   * Status HTTP do erro, quando houve resposta (`null` = o `fetch` rejeitou: rede, CORS,
   * tempo esgotado). É o que permite a UI dizer o MOTIVO em vez de chamar tudo de "sem conexão".
   */
  errorStatus: number | null;
  /** Operação que falhou (ex.: `/transactions`), para localizar o problema. */
  errorResource: string | null;
  /**
   * `true` enquanto estamos insistindo porque o backend parece estar acordando.
   *
   * O plano gratuito do Render hiberna por inatividade: a primeira requisição depois disso
   * demora. A UI mostra "acordando o servidor" em vez de erro — é espera, não falha. Um `500`
   * de aplicação NÃO entra aqui (`pareceColdStart`): é erro de verdade.
   */
  waking: boolean;
  /**
   * OPERAÇÕES LONGAS em andamento — para a faixa dizer O QUE está acontecendo, não só "Sincronizando…".
   * Cada uma traz um rótulo e, quando possível, progresso (`processed`/`total`).
   */
  activities: Activity[];
}

/**
 * Estado inicial: o que ficou na fila durável aparece JÁ no primeiro render.
 *
 * Era o outro lado do problema relatado — "dou F5 e a faixa de sem conexão desaparece":
 * o aviso vivia só na memória, então um recarregamento escondia justamente as alterações
 * que ainda não tinham chegado ao servidor.
 */
let syncStatus: SyncStatus = {
  pending: outbox.length,
  error: null,
  errorStatus: null,
  errorResource: null,
  waking: false,
  activities: [],
};
let syncListeners: ((status: SyncStatus) => void)[] = [];
// 🔄 [FIM: SERVIÇO - COLLECTION - SYNC STATUS]

// 🔄 [INÍCIO: SERVIÇO - COLLECTION - PUBLISH]
function publish(patch: Partial<SyncStatus>): void {
  syncStatus = { ...syncStatus, ...patch };
  syncListeners.forEach((listener) => listener(syncStatus));
}

/** Valor atual do estado de sincronização (para o primeiro render de um componente). */
// 🔄 [FIM: SERVIÇO - COLLECTION - PUBLISH]
// 🔄 [INÍCIO: SERVIÇO - COLLECTION - SYNC STATUS SNAPSHOT]
export function syncStatusSnapshot(): SyncStatus {
  return syncStatus;
}

/** Inscreve um componente nas mudanças do estado de sincronização. */
// 🔄 [FIM: SERVIÇO - COLLECTION - SYNC STATUS SNAPSHOT]
// 🔄 [INÍCIO: SERVIÇO - COLLECTION - SUBSCRIBE SYNC STATUS]
export function subscribeSyncStatus(listener: (status: SyncStatus) => void): () => void {
  syncListeners.push(listener);
  listener(syncStatus);
  return () => {
    syncListeners = syncListeners.filter((item) => item !== listener);
  };
}

/** Limpa o erro exibido (o banner usa antes de tentar de novo). */
// 🔄 [FIM: SERVIÇO - COLLECTION - SUBSCRIBE SYNC STATUS]
// 🔄 [INÍCIO: SERVIÇO - COLLECTION - CLEAR SYNC ERROR]
export function clearSyncError(): void {
  falhas.clear();
  publish({ error: null, errorStatus: null, errorResource: null });
}

const describeError = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/**
 * Falhas AINDA ABERTAS, por operação.
 *
 * Antes, qualquer requisição que desse certo apagava o erro de QUALQUER outra (`publish({
 * error: null })`). Com as ~28 coleções sincronizando juntas no boot, o estado final dependia
 * de quem terminava por último: uma falha persistente (um 500 de schema, por exemplo) aparecia
 * e desaparecia da faixa, passando por instabilidade. Agora cada operação limpa só a PRÓPRIA
 * falha, e a faixa só desaparece quando não sobra nenhuma.
 */
const falhas = new Map<string, { error: string; status: number | null }>();
// 🔄 [FIM: SERVIÇO - COLLECTION - CLEAR SYNC ERROR]

// 🔄 [INÍCIO: SERVIÇO - COLLECTION - REGISTRAR FALHA]
function registrarFalha(operacao: string, error: unknown): void {
  falhas.set(operacao, {
    error: describeError(error),
    status: error instanceof ApiError ? error.status : null,
  });

  // A PRIMEIRA falha ainda aberta é a que aparece: é a ordem em que o usuário veria os
  // problemas, e evita a faixa trocar de texto a cada resposta que chega.
  const [primeiraOperacao, primeira] = falhas.entries().next().value as [
    string,
    { error: string; status: number | null },
  ];
  publish({
    error: primeira.error,
    errorStatus: primeira.status,
    errorResource: primeiraOperacao,
  });
}

/** Um sucesso limpa só a falha da PRÓPRIA operação (e a faixa some quando não sobra nenhuma). */
// 🔄 [FIM: SERVIÇO - COLLECTION - REGISTRAR FALHA]
// 🔄 [INÍCIO: SERVIÇO - COLLECTION - LIMPAR FALHA]
function limparFalha(operacao: string): void {
  if (!falhas.delete(operacao)) return;
  if (falhas.size === 0) publish({ error: null, errorStatus: null, errorResource: null });
}

/**
 * Executa uma operação de rede contabilizando o estado.
 *
 * Sem isso, uma falha ficava só no `console.error`: o usuário via a UI otimista e não
 * tinha como saber que nada foi salvo.
 */
// 🔄 [FIM: SERVIÇO - COLLECTION - LIMPAR FALHA]
// 🔄 [INÍCIO: SERVIÇO - COLLECTION - TRACK]
function track<T>(tarefa: () => Promise<T>, operacao: string): Promise<T> {
  publish({ pending: syncStatus.pending + 1 });
  return tarefa()
    .then((resultado) => {
      limparFalha(operacao);
      return resultado;
    })
    .catch((error: unknown) => {
      registrarFalha(operacao, error);
      throw error;
    })
    .finally(() => {
      publish({ pending: Math.max(syncStatus.pending - 1, 0) });
    });
}
// 🔄 [FIM: SERVIÇO - COLLECTION - TRACK]

// 🔄 [INÍCIO: SERVIÇO - COLLECTION - ENQUEUE]
function enqueue(operacao: Omit<PendingWrite, 'key' | 'queuedAt' | 'attempts'>): void {
  outbox = [
    ...outbox,
    {
      ...operacao,
      key: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      queuedAt: new Date().toISOString(),
      attempts: 0,
    },
  ];
  persistirFila();
  publish({ pending: outbox.length });
  void enviarEscritasPendentes();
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
// 🔄 [FIM: SERVIÇO - COLLECTION - ENQUEUE]
// 🔄 [INÍCIO: SERVIÇO - COLLECTION - TENTAR ATE ACORDAR]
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
      // Só anuncia "acordando o servidor" quando a falha PARECE hibernação: um 500 de
      // aplicação é erro de verdade e não pode ser apresentado como espera.
      publish({ waking: pareceColdStart(erro) });
      await esperar(ESPERAS_DE_RETENTATIVA[tentativa]);
    }
  }

  publish({ waking: false });
  throw ultimoErro;
}

/**
 * A falha não vai passar por repetição?
 *
 * `4xx` (menos `408` e `429`, que são temporários) significa que o servidor entendeu e
 * recusou: repetir só gastaria bateria. É o sinal para DESCARTAR a operação da fila e
 * reconciliar o cache com o servidor em vez de insistir para sempre.
 */
// 🔄 [FIM: SERVIÇO - COLLECTION - TENTAR ATE ACORDAR]
// 🔄 [INÍCIO: SERVIÇO - COLLECTION - FALHA DEFINITIVA]
function falhaDefinitiva(erro: unknown): boolean {
  if (!(erro instanceof ApiError)) return false;
  if (erro.status < 400 || erro.status >= 500) return false;
  return erro.status !== 408 && erro.status !== 429;
}

/** Envia UMA operação da fila para a API. */
// 🔄 [FIM: SERVIÇO - COLLECTION - FALHA DEFINITIVA]
// 🔄 [INÍCIO: SERVIÇO - COLLECTION - ENVIAR]
function enviar(operacao: PendingWrite): Promise<unknown> {
  const caminho = `/${operacao.resource}`;

  switch (operacao.kind) {
    case 'create':
      return api.post(caminho, operacao.payload);
    case 'update':
      return api.put(`${caminho}/${encodeURIComponent(operacao.itemId ?? '')}`, operacao.payload);
    case 'delete':
      return api.delete(`${caminho}/${encodeURIComponent(operacao.itemId ?? '')}`);
    case 'replace':
      return api.put(caminho, operacao.payload);
    default:
      return Promise.resolve();
  }
}

/** `true` quando há escrita nossa ainda não confirmada para o recurso (ou para todos). */
// 🔄 [FIM: SERVIÇO - COLLECTION - ENVIAR]
// 🔄 [INÍCIO: SERVIÇO - COLLECTION - TEM ESCRITAS PENDENTES]
export function temEscritasPendentes(recurso?: string): boolean {
  return recurso ? outbox.some((item) => item.resource === recurso) : outbox.length > 0;
}

/** Quantas escritas ainda não chegaram ao servidor. */
// 🔄 [FIM: SERVIÇO - COLLECTION - TEM ESCRITAS PENDENTES]
// 🔄 [INÍCIO: SERVIÇO - COLLECTION - ESCRITAS PENDENTES]
export function escritasPendentes(): number {
  return outbox.length;
}

/**
 * Descarta a fila SEM enviar.
 *
 * Usado quando o servidor inteiro mudou por fora — "Excluir tudo", restauração de backup e
 * logout. Reenviar escritas antigas depois disso recriaria dados que o usuário acabou de
 * apagar (e, no logout, deixaria dado do dono anterior no `localStorage` do próximo).
 */
// 🔄 [FIM: SERVIÇO - COLLECTION - ESCRITAS PENDENTES]
// 🔄 [INÍCIO: SERVIÇO - COLLECTION - DESCARTAR ESCRITAS PENDENTES]
export function descartarEscritasPendentes(): void {
  outbox = [];
  persistirFila();
  falhas.clear();
  publish({ pending: 0, error: null, errorStatus: null, errorResource: null });
}

/**
 * Reaplica NO CACHE o que ainda está pendente para o recurso.
 *
 * É o que evita o efeito "a nuvem prevalece": enquanto a exclusão não é confirmada pelo
 * servidor, a leitura seguinte não pode fazer o item apagado reaparecer na tela.
 */
// 🔄 [FIM: SERVIÇO - COLLECTION - DESCARTAR ESCRITAS PENDENTES]
// 🔄 [INÍCIO: SERVIÇO - COLLECTION - APLICAR PENDENTES]
function aplicarPendentes<T extends Identifiable>(recurso: string, itens: T[]): T[] {
  let resultado = itens;

  outbox
    .filter((operacao) => operacao.resource === recurso)
    .forEach((operacao) => {
      switch (operacao.kind) {
        case 'create': {
          const novo = operacao.payload as T;
          if (!resultado.some((item) => item.id === novo.id)) resultado = [novo, ...resultado];
          break;
        }
        case 'update': {
          const mudancas = (operacao.payload ?? {}) as Partial<T>;
          resultado = resultado.map((item) =>
            item.id === operacao.itemId ? { ...item, ...mudancas } : item,
          );
          break;
        }
        case 'delete':
          resultado = resultado.filter((item) => item.id !== operacao.itemId);
          break;
        case 'replace':
          resultado = [...(operacao.payload as T[])];
          break;
        default:
          break;
      }
    });

  return resultado;
}

/**
 * Envia a fila inteira, na ordem, com repetição para falha passageira.
 *
 * - Falha temporária: mantém a operação na fila, avisa a UI (`error`) e espera com backoff
 *   crescente — a próxima chamada (ou o próximo boot) continua de onde parou.
 * - Falha definitiva: descarta a operação (o servidor recusou) e deixa o cache reconciliar
 *   pelo `sync()` de quem chamou.
 *
 * Exportada porque o boot (`services/db.ts`) precisa REENVIAR antes de ler: sem isso a
 * leitura traria o estado antigo do servidor por cima da alteração mais recente.
 */
// 🔄 [FIM: SERVIÇO - COLLECTION - APLICAR PENDENTES]
// 🔄 [INÍCIO: SERVIÇO - COLLECTION - ENVIAR ESCRITAS PENDENTES]
export function enviarEscritasPendentes(): Promise<void> {
  if (flushing) return flushing;

  flushing = (async () => {
    while (outbox.length > 0) {
      const operacao = outbox[0];
      try {
        await track(() => enviar(operacao), `/${operacao.resource} (salvar)`);
        outbox = outbox.slice(1);
        persistirFila();
        publish({ pending: outbox.length });
      } catch (erro) {
        if (falhaDefinitiva(erro)) {
          console.warn(
            '[FinControl] escrita recusada pelo servidor; descartando da fila:',
            operacao,
            erro,
          );
          outbox = outbox.slice(1);
          persistirFila();
          continue;
        }

        operacao.attempts += 1;
        persistirFila();
        publish({ pending: outbox.length, error: describeError(erro) });
        console.error('[FinControl] escrita pendente falhou; sera reenviada:', erro);

        if (operacao.attempts >= MAX_TENTATIVAS_POR_PASSE) break;
        const indice = Math.min(operacao.attempts - 1, ESPERAS_DE_RETENTATIVA.length - 1);
        await esperar(ESPERAS_DE_RETENTATIVA[indice]);
      }
    }
  })().finally(() => {
    flushing = null;
    publish({ pending: outbox.length });
  });

  return flushing;
}

/**
 * Repositorio ligado ao backend Python.
 *
 * Cache em memoria (com espelho em localStorage) hidratado por `GET /api/<recurso>`.
 * Escritas atualizam o cache de imediato e vao para o servidor por uma FILA PERSISTIDA: se o
 * backend estiver fora do ar, a operacao continua na fila e e reenviada no proximo `sync()`
 * ou no proximo boot — nada se perde num F5 e a alteracao mais recente prevalece.
 */
// 🔄 [FIM: SERVIÇO - COLLECTION - ENVIAR ESCRITAS PENDENTES]
// 🔄 [INÍCIO: SERVIÇO - COLLECTION - CREATE REMOTE COLLECTION]
export function createRemoteCollection<T extends Identifiable>(
  resource: string,
  seed: T[] = [],
): Collection<T> {
  const path = `/${resource}`;
  let items: T[] = load<T[]>(resource, seed);

  /*
   * COALESCIMENTO do `sync()` por coleção (Fase 2 de performance) — ver bloco `SYNC COALESCIDO`.
   */
  let syncEmVoo: Promise<void> | null = null;
  let syncPedidoDeNovo = false;

  const clone = (value: T): T => ({ ...value });

  const commit = (next: T[]): void => {
    items = next;
    // O espelho no `localStorage` é gravado de forma ADIADA/COALESCIDA (Fase 2 de performance) —
    // a memória atualiza na hora; o `JSON.stringify` da coleção inteira sai do caminho do clique.
    agendarEspelho(resource, items);
  };

  return {
    resource,
    /*
     * LEITURA SEM CLONAGEM POR ITEM (Fase 3 de performance).
     *
     * Antes, `all()` fazia `items.map(clone)` — uma cópia (e uma alocação) por item, a CADA leitura.
     * Em coleções de volume (transações) isso pesava no boot e em cada `refresh`. O retorno agora é o
     * PRÓPRIO array do cache (identidade estável enquanto nada muda).
     *
     * Segurança: as TELAS recebem este array via estado do React (`useCollection`), que já vive num
     * array próprio — mutar o que a tela recebe não corrompe o cache. Uma auditoria (Fase 3) conferiu
     * que os `.sort()`/`.filter()` das telas operam sobre CÓPIAS (`[...arr]` ou o resultado do
     * `.filter()`), nunca in-place no array do contexto. `find()` continua clonando o ITEM, que é
     * entregue a formulários (podem alterar os campos antes de salvar).
     */
    all: () => items,

    find: (id) => {
      const found = items.find((item) => item.id === id);
      return found ? clone(found) : undefined;
    },

    create: (item) => {
      commit([item, ...items]);
      enqueue({ resource, kind: 'create', itemId: item.id, payload: item });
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
      enqueue({ resource, kind: 'update', itemId: id, payload: changes });
      return clone(updated);
    },

    remove: (id) => {
      commit(items.filter((item) => item.id !== id));
      enqueue({ resource, kind: 'delete', itemId: id });
    },

    replace: (next) => {
      commit([...next]);
      enqueue({ resource, kind: 'replace', payload: next });
    },

    clearLocal: () => {
      items = [];
      // Cancela um espelho ainda pendente: sem isto, ele recriaria no `localStorage` o dado que
      // acabamos de limpar (ex.: logout) no próximo tick.
      cancelarEspelho(resource);
      remove(resource);
    },

    // 🔄 [INÍCIO: SERVIÇO - COLLECTION - SYNC COALESCIDO]
    /*
     * UM sync em voo por coleção (Fase 2 de performance).
     *
     * Antes, cada escrita disparava o SEU próprio `sync()`: um `Promise.all([...refresh()])` ou
     * cliques em sequência liam a MESMA coleção do servidor VÁRIAS vezes em paralelo. Agora há no
     * máximo um sync por vez; pedidos durante ele são anotados e rodam UM trailing no fim — assim a
     * última escrita nunca fica sem reconciliação, mas o número de idas ao servidor é mínimo.
     */
    sync: async () => {
      if (syncEmVoo) {
        syncPedidoDeNovo = true;
        return syncEmVoo;
      }
      syncEmVoo = (async () => {
        do {
          syncPedidoDeNovo = false;
          try {
            // 1) Reenvia o que ficou pendente (inclusive de uma sessão anterior/offline).
            await enviarEscritasPendentes();
            // 2) Lê o servidor e 3) reaplica por cima o que ainda não foi confirmado — assim a
            //    alteração mais recente continua valendo na tela, mesmo sem ter chegado lá.
            const fresh = await track(() => tentarAteAcordar(() => api.get<T[]>(path)), path);
            commit(aplicarPendentes(resource, fresh));
          } catch (error) {
            console.error(`[FinControl] ${path} indisponivel; mantendo o cache local.`, error);
          }
        } while (syncPedidoDeNovo);
      })().finally(() => {
        syncEmVoo = null;
      });
      return syncEmVoo;
    },
    // 🔄 [FIM: SERVIÇO - COLLECTION - SYNC COALESCIDO]
  };
}
// 🔄 [FIM: SERVIÇO - COLLECTION - CREATE REMOTE COLLECTION]

// 🔄 [INÍCIO: SERVIÇO - COLLECTION - ATIVIDADES]
/**
 * ATIVIDADES da faixa global (`SyncBanner`): o app publica AQUI a operação longa em andamento, com
 * um rótulo legível — e, quando dá, progresso. Sem isto, o usuário só via "Sincronizando…" enquanto o
 * Desfazer, a exclusão em lote ou a conciliação rodavam sem dizer o que estavam fazendo.
 *
 * As funções publicam no MESMO canal de `subscribeSyncStatus`, então a faixa reage na hora.
 */
export function iniciarAtividade(id: string, label: string): void {
  // Reinserir a MESMA id atualiza o rótulo sem duplicar a linha (uma operação por id).
  const outras = syncStatus.activities.filter((a) => a.id !== id);
  publish({ activities: [...outras, { id, label }] });
}

/** Atualiza uma atividade em andamento (etapa e/ou progresso) — no-op se ela já saiu. */
export function atualizarAtividade(id: string, patch: Partial<Omit<Activity, 'id'>>): void {
  publish({
    activities: syncStatus.activities.map((a) => (a.id === id ? { ...a, ...patch } : a)),
  });
}

/** Encerra uma atividade (some da faixa). */
export function finalizarAtividade(id: string): void {
  publish({ activities: syncStatus.activities.filter((a) => a.id !== id) });
}

/**
 * Envolve uma promessa com uma atividade: inicia com o rótulo, garante o `finalizar` MESMO em erro
 * (nunca deixa a faixa presa) e devolve o resultado original. É o caminho que as operações longas usam.
 */
export async function comAtividade<T>(
  id: string,
  label: string,
  tarefa: () => Promise<T>,
): Promise<T> {
  iniciarAtividade(id, label);
  try {
    return await tarefa();
  } finally {
    finalizarAtividade(id);
  }
}
// 🔄 [FIM: SERVIÇO - COLLECTION - ATIVIDADES]

// 🔄 [FIM: SERVIÇO - COLLECTION]

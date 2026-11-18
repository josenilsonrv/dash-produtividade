// 🔄 [INÍCIO: SERVIÇO - QUERIES]
/**
 * Camada de consulta FATIADA (por tela/consulta) — o oposto do "carrega tudo no boot".
 *
 * Hoje o app hidrata 28 coleções inteiras antes de montar. Aqui a ideia é: cada tela busca
 * SÓ a fatia que precisa (por workspace e, nas coleções de volume, por período/página), com
 * cache em memória, dedupe de requisições em voo e INVALIDAÇÃO POR FATIA (tempo real + escrita).
 *
 * Feita em casa, SEM novas dependências (como manda `docs/plano-escala-importacao.md` §6): é uma
 * versão mínima de um "React Query" — cache + dedupe + invalidate — o suficiente para o app.
 *
 * Contrato com o backend: `GET /api/<recurso>?<params>` — os params viram filtros de servidor
 * (`workspaceId`, `from`, `to`, `limit`, ...). A resposta continua autorizada por rota (o
 * navegador nunca decide o que pode ler).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.ts';
import { assinarMudanca } from './realtime.ts';

// 🔄 [INÍCIO: SERVIÇO - QUERIES - TIPOS]
/** Parâmetros de uma fatia. `undefined`/`null`/`''` são descartados (não viram `?x=`). */
export type QueryParams = Record<string, string | number | boolean | null | undefined>;

export interface EstadoDaConsulta<T> {
  /** Dados da fatia (ou `null` enquanto não há resposta). */
  dados: T | null;
  carregando: boolean;
  erro: string | null;
  /** Rebusca descartando o cache desta fatia. */
  recarregar: () => void;
}
// 🔄 [FIM: SERVIÇO - QUERIES - TIPOS]

// 🔄 [INÍCIO: SERVIÇO - QUERIES - WORKSPACE ATUAL]
/**
 * Workspace corrente — entra na CHAVE de toda fatia.
 *
 * Trocar de workspace zera o cache: o que estava em memória era do workspace anterior e não pode
 * vazar para a tela nova (mesma regra de autorização que o resto do app segue).
 */
let workspaceAtual = '';

export function definirWorkspaceDaConsulta(id: string): void {
  if (id === workspaceAtual) return;
  workspaceAtual = id ?? '';
  cache.clear();
  emVoo.clear();
}
// 🔄 [FIM: SERVIÇO - QUERIES - WORKSPACE ATUAL]

// 🔄 [INÍCIO: SERVIÇO - QUERIES - CHAVE E CAMINHO]
const serializarParams = (params: QueryParams): string => {
  const pares = Object.entries(params)
    .filter(([, valor]) => valor !== undefined && valor !== null && valor !== '')
    .map(([chave, valor]) => [chave, String(valor)] as [string, string])
    // Ordena por chave: `{a,b}` e `{b,a}` viram a MESMA fatia (o objeto não tem ordem estável).
    .sort(([a], [b]) => a.localeCompare(b));
  return new URLSearchParams(pares).toString();
};

/** Caminho com querystring: injeta o `workspaceId` corrente e normaliza os demais params. */
export function caminhoDaFatia(resource: string, params: QueryParams = {}): string {
  const query = serializarParams({ workspaceId: workspaceAtual || undefined, ...params });
  return query ? `/${resource}?${query}` : `/${resource}`;
}

const chaveDaFatia = (resource: string, params: QueryParams): string =>
  `${workspaceAtual}|${resource}|${serializarParams(params)}`;
// 🔄 [FIM: SERVIÇO - QUERIES - CHAVE E CAMINHO]

// 🔄 [INÍCIO: SERVIÇO - QUERIES - CACHE]
const cache = new Map<string, unknown>();
/** Requisições em voo por chave — evita duas telas dispararem o MESMO GET ao mesmo tempo. */
const emVoo = new Map<string, Promise<unknown>>();
/** Ouvintes por recurso: avisam as telas inscritas que a fatia delas envelheceu. */
const ouvintes = new Map<string, Set<() => void>>();

/**
 * Invalida as fatias em cache de um recurso e avisa quem está inscrito.
 *
 * É o "recarrega só isto": uma escrita em `transactions` invalida as fatias de `transactions`
 * (todas as janelas), sem tocar nas demais coleções.
 *
 * Alcança também os recursos DERIVADOS montados como `<recurso>/...` — a contagem
 * (`transactions/count`) e a fatia de um lançamento (`transactions/{id}`) — e as agregações que a
 * tela assina pelo mesmo prefixo (§1.3). Sem isto, conciliar um lançamento atualizaria a lista mas
 * deixaria o contador velho.
 */
export function invalidarFatia(resource: string): void {
  const exato = `|${resource}|`;
  const prefixo = `|${resource}/`;
  /*
   * As SÉRIES do gráfico (`analytics/series/*`) e o RESUMO do Dashboard (`dashboard/summary`)
   * derivam de `transactions`: invalidar a coleção invalida TAMBÉM eles (senão o gráfico e os cards
   * ficariam velhos depois de uma escrita/sincronização — §5).
   */
  const ehDerivadoDeTransacoes = (valor: string): boolean =>
    resource === 'transactions'
    && (valor === 'dashboard/summary' || valor.startsWith('analytics/series/'));
  for (const chave of [...cache.keys()]) {
    if (
      chave.includes(exato)
      || chave.includes(prefixo)
      || (resource === 'transactions' && (chave.includes('|dashboard/summary') || chave.includes('|analytics/series/')))
    ) {
      cache.delete(chave);
    }
  }
  // Avisa o próprio recurso, os derivados (`transactions/count`, ...) e os agregados derivados.
  const derivado = `${resource}/`;
  for (const [inscrito, conjunto] of ouvintes) {
    if (inscrito === resource || inscrito.startsWith(derivado) || ehDerivadoDeTransacoes(inscrito)) {
      conjunto.forEach((avisar) => avisar());
    }
  }
}

/**
 * Lê uma fatia do CACHE sem ir à rede (`null` quando ela não está lá).
 *
 * É o outro lado do "instantâneo ao voltar": a tela pinta o que já conhece e REVALIDA por trás
 * (`buscarFatia` depois de `invalidarFatia`). Quem usa deve tratar `null` como "não sei ainda" —
 * nunca como "vazio".
 */
// 🔄 [INÍCIO: SERVIÇO - QUERIES - LER FATIA DO CACHE]
export function lerFatiaDoCache<T>(resource: string, params: QueryParams = {}): T | null {
  const chave = chaveDaFatia(resource, params);
  return cache.has(chave) ? (cache.get(chave) as T) : null;
}
// 🔄 [FIM: SERVIÇO - QUERIES - LER FATIA DO CACHE]

/** Busca (ou reaproveita do cache) uma fatia. Deduplica requisições em voo. */
export async function buscarFatia<T>(resource: string, params: QueryParams = {}): Promise<T> {
  const chave = chaveDaFatia(resource, params);
  if (cache.has(chave)) return cache.get(chave) as T;

  const pendente = emVoo.get(chave);
  if (pendente) return pendente as Promise<T>;

  const promessa = api
    .get<T>(caminhoDaFatia(resource, params))
    .then((dados) => {
      cache.set(chave, dados);
      return dados;
    })
    .finally(() => {
      emVoo.delete(chave);
    });

  emVoo.set(chave, promessa);
  return promessa as Promise<T>;
}

/** Esvazia TUDO (logout, troca de usuário, "excluir tudo"). */
export function limparConsultas(): void {
  cache.clear();
  emVoo.clear();
}
// 🔄 [FIM: SERVIÇO - QUERIES - CACHE]

// 🔄 [INÍCIO: SERVIÇO - QUERIES - HOOK]
/**
 * Hook de leitura de uma FATIA. Reaproveita o cache; invalida sozinho quando o tempo real avisa
 * que o recurso mudou. `habilitado=false` adia a busca (ex.: falta um workspace).
 */
export function useConsultaFatiada<T>(
  resource: string,
  params: QueryParams = {},
  habilitado = true,
): EstadoDaConsulta<T> {
  const chave = chaveDaFatia(resource, params);
  const [dados, setDados] = useState<T | null>(() => (cache.get(chave) as T | undefined) ?? null);
  const [carregando, setCarregando] = useState<boolean>(false);
  const [erro, setErro] = useState<string | null>(null);

  const vivo = useRef(true);
  // Mantém os params mais recentes para o `carregar` estável poder ler sem virar dependência.
  const paramsRef = useRef(params);
  paramsRef.current = params;

  const carregar = useCallback(
    async (forcar: boolean): Promise<void> => {
      if (!habilitado) return;
      const k = chaveDaFatia(resource, paramsRef.current);
      if (forcar) cache.delete(k);
      if (cache.has(k)) {
        setDados(cache.get(k) as T);
        return;
      }
      setCarregando(true);
      setErro(null);
      try {
        const resultado = await buscarFatia<T>(resource, paramsRef.current);
        if (vivo.current) setDados(resultado);
      } catch (falha) {
        if (vivo.current) setErro(falha instanceof Error ? falha.message : String(falha));
      } finally {
        if (vivo.current) setCarregando(false);
      }
    },
    [resource, habilitado],
  );

  useEffect(() => {
    vivo.current = true;
    void carregar(false);
    return () => {
      vivo.current = false;
    };
  }, [carregar, chave]);

  // TEMPO REAL: aviso do recurso → refaz a fatia desta tela (e só a dela).
  useEffect(() => {
    const ouvinte = (): void => {
      void carregar(true);
    };
    const conjunto = ouvintes.get(resource) ?? new Set<() => void>();
    conjunto.add(ouvinte);
    ouvintes.set(resource, conjunto);
    const cancelarCanal = assinarMudanca(resource, ouvinte);
    return () => {
      conjunto.delete(ouvinte);
      if (conjunto.size === 0) ouvintes.delete(resource);
      cancelarCanal();
    };
  }, [resource, carregar]);

  return { dados, carregando, erro, recarregar: () => void carregar(true) };
}
// 🔄 [FIM: SERVIÇO - QUERIES - HOOK]
// 🔄 [FIM: SERVIÇO - QUERIES]

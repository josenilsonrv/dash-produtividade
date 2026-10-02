// 🔄 [INÍCIO: SERVIÇO - DB]
import { createRemoteCollection as createCollection } from './collection.ts';
import { descartarEscritasPendentes, enviarEscritasPendentes } from './collection.ts';
import { api } from './api.ts';
import { invalidarFatia } from './queries.ts';
import { load, remove, save } from './storage.ts';
import type {
  Account, Budget, CardStatementPayment, Category, CategoryKeyword, CategoryRule, Client, CostCenter, CreditCard, Employee, Goal, GoalMovement, ImportJob, Institution,
  InventoryMovement, InventoryProduct, Investment, Notification, OpenFinanceConnection, PatrimonyItem, ProLabore, ProfitDistribution, Receivable, RecurrenceRule, TaxProfile, Transaction, UserProfile, Workspace,
} from '../types/index.ts';

/**
 * Ponto único de acesso aos dados do app.
 *
 * Cada coleção é um `createRemoteCollection`: o cache é hidratado do backend Python
 * (`/api/<recurso>`) no boot e as escritas vão para o servidor em segundo plano.
 *
 * Nenhuma coleção recebe dado de demonstração: com o backend indisponível e sem espelho
 * no `localStorage`, a tela fica VAZIA — que é a verdade. Os dados de demonstração são
 * semeados pelo próprio backend (`backend/app/domain/seed.py`) na primeira execução,
 * em um único lugar.
 */
const collections = {
  workspaces: createCollection<Workspace>('workspaces'),
  accounts: createCollection<Account>('accounts'),
  cards: createCollection<CreditCard>('cards'),
  cardStatementPayments: createCollection<CardStatementPayment>('cardStatementPayments'),
  categories: createCollection<Category>('categories'),
  categoryKeywords: createCollection<CategoryKeyword>('categoryKeywords'),
  categoryRules: createCollection<CategoryRule>('categoryRules'),
  costCenters: createCollection<CostCenter>('costCenters'),
  recurrenceRules: createCollection<RecurrenceRule>('recurrenceRules'),
  patrimonyItems: createCollection<PatrimonyItem>('patrimonyItems'),
  employees: createCollection<Employee>('employees'),
  proLaboreList: createCollection<ProLabore>('proLabore'),
  inventoryProducts: createCollection<InventoryProduct>('inventoryProducts'),
  inventoryMovements: createCollection<InventoryMovement>('inventoryMovements'),
  profitDistributions: createCollection<ProfitDistribution>('profitDistributions'),
  taxProfiles: createCollection<TaxProfile>('taxProfiles'),
  transactions: createCollection<Transaction>('transactions'),
  budgets: createCollection<Budget>('budgets'),
  goals: createCollection<Goal>('goals'),
  goalMovements: createCollection<GoalMovement>('goalMovements'),
  investments: createCollection<Investment>('investments'),
  notifications: createCollection<Notification>('notifications'),
  clients: createCollection<Client>('clients'),
  receivables: createCollection<Receivable>('receivables'),
  institutions: createCollection<Institution>('institutions'),
  importJobs: createCollection<ImportJob>('importJobs'),
  openFinanceConnections: createCollection<OpenFinanceConnection>('openFinanceConnections'),
  userProfile: createCollection<UserProfile>('userProfile'),
};

export const db = collections;

// 🔄 [INÍCIO: SERVIÇO - DB - DB]
export type Db = typeof collections;

// ============ HIDRATAÇÃO, BACKUP E MIGRAÇÃO ============

const MIGRATION_FLAG = 'apiMigrationDone';

/**
 * Nome do recurso na API para cada coleção.
 *
 * A única divergência é o pró-labore: a chave local é `proLaboreList` (histórico do
 * app) e o recurso na API é `proLabore`.
 */
const API_RESOURCE: Record<string, string> = { proLaboreList: 'proLabore' };

const resourceName = (key: string): string => API_RESOURCE[key] ?? key;

/**
 * Todos os recursos, derivados das coleções — **não** de uma lista escrita à mão.
 * É isso que garante que backup/restauração/reset nunca fiquem desatualizados
 * quando uma coleção nova é adicionada.
 */
export const RESOURCE_NAMES: string[] = Object.keys(collections).map(resourceName);

/**
 * Executa as sincronizações em lotes pequenos.
 *
 * O boot dispara uma requisição por coleção (~28). Todas de uma vez, um erro sistemático vira
 * uma tempestade de tentativas em cima do backend do plano gratuito (foi o que o console
 * mostrou: dezenas de chamadas repetindo o mesmo 500) e a primeira falha demora a aparecer.
 * Em lotes, o servidor respira e o erro chega à faixa bem antes.
 */
// 🔄 [FIM: SERVIÇO - DB - DB]
// 🔄 [INÍCIO: SERVIÇO - DB - EM LOTES]
async function emLotes<T>(tarefas: (() => Promise<T>)[], tamanho = 6): Promise<void> {
  for (let inicio = 0; inicio < tarefas.length; inicio += tamanho) {
    await Promise.all(tarefas.slice(inicio, inicio + tamanho).map((tarefa) => tarefa()));
  }
}

/**
 * Carrega todas as coleções a partir do backend Python.
 *
 * É chamado uma única vez, no bootstrap do app (veja `AppProvider`): só depois disso
 * os componentes montam, o que mantém as leituras síncronas de `collection.all()`.
 *
 * **Reenvia primeiro** a fila de escritas que ficou pendente (offline, F5, aba fechada,
 * backend hibernando). A ordem importa: ler antes de reenviar traria o estado antigo do
 * servidor por cima da alteração mais recente — era o "desfiz no celular e voltou".
 */
// 🔄 [FIM: SERVIÇO - DB - EM LOTES]
// 🔄 [INÍCIO: SERVIÇO - DB - RECURSOS SOB DEMANDA]
/**
 * NÚCLEO hidratado no boot (T3): o que o SHELL e os formulários rápidos precisam para a tela
 * aparecer — menu, seletor de workspace, contas, categorias e categorização. São coleções PEQUENAS.
 * O resto (transações, lotes, estoque, metas...) é lido SOB DEMANDA (`garantirRecursos`), quando a
 * tela que usa entra em cena. Sem isto, o boot baixava as 28 coleções inteiras.
 */
const RECURSOS_ESSENCIAIS = new Set<string>([
  'workspaces', 'accounts', 'categories', 'categoryKeywords', 'categoryRules',
  'costCenters', 'cards', 'institutions', 'userProfile',
]);

/** Recursos já sincronizados nesta sessão (evita refazer a leitura sob demanda). */
const recursosHidratados = new Set<string>();

/** Ouvintes por recurso: avisam a tela quando ELE terminou de carregar (re-lê o cache, sem sync). */
const ouvintesDeRecurso = new Map<string, Set<() => void>>();

/** Assina o fim do carregamento de um recurso. Se já carregou, chama agora. Devolve o cancelamento. */
export function aoCarregarRecurso(resource: string, ouvinte: () => void): () => void {
  const conjunto = ouvintesDeRecurso.get(resource) ?? new Set<() => void>();
  conjunto.add(ouvinte);
  ouvintesDeRecurso.set(resource, conjunto);
  if (recursosHidratados.has(resource)) ouvinte();
  return () => {
    conjunto.delete(ouvinte);
    if (conjunto.size === 0) ouvintesDeRecurso.delete(resource);
  };
}

/** Sincroniza UM recurso e avisa quem esperava por ele (a tela re-lê o cache). */
async function sincronizarRecurso(collection: { resource: string; sync: () => Promise<void> }): Promise<void> {
  await collection.sync();
  recursosHidratados.add(collection.resource);
  ouvintesDeRecurso.get(collection.resource)?.forEach((ouvinte) => ouvinte());
}

/**
 * Garante que os recursos pedidos foram lidos do servidor (chamado ao abrir uma tela). Recursos já
 * carregados são ignorados — reabrir a mesma tela não faz nova requisição.
 */
export async function garantirRecursos(resources: string[]): Promise<void> {
  const faltando = resources.filter((resource) => resource && !recursosHidratados.has(resource));
  if (faltando.length === 0) return;
  const alvos = Object.values(collections).filter((collection) => faltando.includes(collection.resource));
  await emLotes(alvos.map((collection) => () => sincronizarRecurso(collection)));
}

/** Roda em tempo OCIOSO: o que não é urgente sai do caminho crítico do boot. */
function emTempoOcioso(tarefa: () => void): void {
  const ocioso = (globalThis as { requestIdleCallback?: (cb: () => void, opcoes?: { timeout: number }) => number })
    .requestIdleCallback;
  if (typeof ocioso === 'function') ocioso(tarefa, { timeout: 2000 });
  else setTimeout(tarefa, 0);
}
// 🔄 [FIM: SERVIÇO - DB - RECURSOS SOB DEMANDA]
// 🔄 [INÍCIO: SERVIÇO - DB - SINAL DE HIDRATACAO]
/**
 * Avisa os hooks quando a hidratação das coleções termina.
 *
 * Com o boot NÃO-bloqueante, a UI monta ANTES de as leituras chegarem: cada `useCollection` inicia
 * com o cache local (localStorage) e precisa RE-LER quando o servidor responde. Sem este sinal, a
 * tela ficaria com o estado antigo (ou vazio) até um novo sync — era o motivo de bloquear o boot.
 */
const ouvintesDeHidratacao = new Set<() => void>();
let hidratacaoFeita = false;

/** Inscreve `ouvinte` para o fim da hidratação. Se já terminou, chama agora. */
export function aoHidratar(ouvinte: () => void): () => void {
  if (hidratacaoFeita) {
    ouvinte();
    return () => {};
  }
  ouvintesDeHidratacao.add(ouvinte);
  return () => {
    ouvintesDeHidratacao.delete(ouvinte);
  };
}

function sinalizarHidratacao(): void {
  hidratacaoFeita = true;
  ouvintesDeHidratacao.forEach((ouvinte) => ouvinte());
}
// 🔄 [FIM: SERVIÇO - DB - SINAL DE HIDRATACAO]
// 🔄 [INÍCIO: SERVIÇO - DB - HYDRATE DB]
export async function hydrateDb(): Promise<void> {
  await enviarEscritasPendentes();
  const todas = Object.values(collections);
  const nucleo = todas.filter((collection) => RECURSOS_ESSENCIAIS.has(collection.resource));
  const resto = todas.filter((collection) => !RECURSOS_ESSENCIAIS.has(collection.resource));
  // 1) NÚCLEO primeiro (o shell aparece rápido). 2) sinal de hidratação. 3) o RESTO em tempo ocioso,
  //    avisando cada recurso ao terminar — a tela re-lê o cache sem disparar um novo sync.
  await emLotes(nucleo.map((collection) => () => sincronizarRecurso(collection)));
  await migrateLocalDataOnce();
  sinalizarHidratacao();
  emTempoOcioso(() => {
    void emLotes(resto.map((collection) => () => sincronizarRecurso(collection)));
  });
}

/** Re-hidrata todas as coleções (usado após importar ou apagar tudo). */
// 🔄 [FIM: SERVIÇO - DB - HYDRATE DB]
// 🔄 [INÍCIO: SERVIÇO - DB - REHYDRATE ALL]
async function rehydrateAll(): Promise<void> {
  await emLotes(Object.values(collections).map((collection) => () => sincronizarRecurso(collection)));
  sinalizarHidratacao();
}

/**
 * Exporta o estado ATUAL (do cache, que reflete o servidor) para o arquivo de backup.
 * Diferente da versão antiga, não lê o `localStorage` — que é só um espelho.
 */
// 🔄 [FIM: SERVIÇO - DB - REHYDRATE ALL]
// 🔄 [INÍCIO: SERVIÇO - DB - EXPORT ALL DATA]
export function exportAllData(): Record<string, unknown> {
  const out: Record<string, unknown> = { exportedAt: new Date().toISOString() };
  Object.entries(collections).forEach(([key, collection]) => {
    out[resourceName(key)] = collection.all();
  });
  return out;
}

/** Restaura um backup enviando-o para o servidor e recarregando as coleções. */
// 🔄 [FIM: SERVIÇO - DB - EXPORT ALL DATA]
// 🔄 [INÍCIO: SERVIÇO - DB - IMPORT ALL DATA]
export async function importAllData(payload: Record<string, unknown>): Promise<void> {
  // O backup SUBSTITUI o acervo: escritas antigas na fila recriariam o que ele veio trocar.
  descartarEscritasPendentes();
  await api.post('/admin/import-all', payload);
  save(MIGRATION_FLAG, true); // evita que a migração local reinjete dados antigos
  await rehydrateAll();
}

/** Apaga todos os dados no servidor e limpa o espelho local. */
// 🔄 [FIM: SERVIÇO - DB - IMPORT ALL DATA]
// 🔄 [INÍCIO: SERVIÇO - DB - RESET ALL DATA]
export async function resetAllData(): Promise<void> {
  // Sem isto, o que estava esperando para subir (offline/F5) voltaria logo depois do
  // "Excluir tudo" — inclusive lotes de importação que o usuário acabou de desfazer.
  descartarEscritasPendentes();
  await api.post('/admin/reset');
  // Apagar tudo e uma escolha legitima do usuario — inclusive as categorias, que sao dele.
  // A VOLTA e explicita: "Restaurar padrões" nas Configuracoes (nao forcamos nada de volta).
  RESOURCE_NAMES.forEach((resource) => remove(resource));
  save(MIGRATION_FLAG, true);
  await rehydrateAll();
}

/**
 * Recria as CONFIGURACOES PADRAO do sistema que estiverem faltando: workspace, conjunto padrao
 * de categorias, contas e metas iniciais (saldo/progresso zerados) e dados de referencia
 * (instituicoes). Devolve o que foi criado.
 *
 * O backend compara por nome/id, entao nao duplica nem desfaz escolhas do usuario (categoria
 * renomeada continua como ele deixou). E a volta depois de apagar tudo.
 */
// 🔄 [FIM: SERVIÇO - DB - RESET ALL DATA]
// 🔄 [INÍCIO: SERVIÇO - DB - RESTAURAR PADROES]
export async function restaurarPadroes(): Promise<Record<string, number>> {
  const criados = await api.post<Record<string, number>>('/bootstrap/defaults');
  await Promise.all([
    collections.categories.sync(),
    collections.categoryKeywords.sync(),
    collections.workspaces.sync(),
    collections.accounts.sync(),
    collections.goals.sync(),
    collections.institutions.sync(),
  ]);
  return criados;
}

/**
 * Prepara a conta no primeiro acesso: reivindica para o usuário os registros que estão
 * SEM dono (`userId IS NULL`) — os dados de demonstração e o que existia antes de o login
 * existir. Sem isso o app abriria vazio, porque o backend filtra por dono.
 *
 * Idempotente e sem risco de misturar acervos: o backend ignora a chamada quando o
 * usuário já tem workspace e nunca toca em linha que pertença a outro usuário.
 */
// 🔄 [FIM: SERVIÇO - DB - RESTAURAR PADROES]
// 🔄 [INÍCIO: SERVIÇO - DB - PREPARE ACCOUNT]
export async function prepareAccount(): Promise<void> {
  await api.post('/bootstrap');
}

/**
 * Re-hidrata o CACHE das coleções que uma sincronização externa pode ter alterado
 * (Open Finance, Mercado Pago). Quem atualiza o ESTADO das telas é o
 * `refreshAfterSync` do `AppContext`.
 */
// 🔄 [FIM: SERVIÇO - DB - PREPARE ACCOUNT]
// 🔄 [INÍCIO: SERVIÇO - DB - REFRESH AFTER SYNC]
export async function refreshAfterSync(): Promise<void> {
  await Promise.all([
    collections.accounts.sync(),
    collections.cards.sync(),
    collections.importJobs.sync(),
    collections.openFinanceConnections.sync(),
  ]);
  // §5 (virada): `transactions` NÃO é mais sincronizada aqui (coleção inteira) — só as FATIAS/
  // agregações são invalidadas e as telas releem a JANELA delas (que inclui as SÉRIES do gráfico e
  // o resumo do Dashboard, derivados de `transactions`).
  invalidarFatia('transactions');
}

/**
 * Limpa **apenas** o cache local (memória + espelho no `localStorage`), sem tocar no
 * servidor. É o que o logout precisa: sem isso, quem entrasse em seguida neste
 * dispositivo poderia ver os dados do usuário anterior — `sync()` mantém o cache local
 * justamente quando a rede (ou a autorização) falha.
 */
// 🔄 [FIM: SERVIÇO - DB - REFRESH AFTER SYNC]
// 🔄 [INÍCIO: SERVIÇO - DB - CLEAR LOCAL DATA]
export function clearLocalData(): void {
  // A fila durável também é dado do usuário: se ficasse, o próximo login neste dispositivo
  // reenviaria escritas do dono anterior.
  descartarEscritasPendentes();
  Object.values(collections).forEach((collection) => collection.clearLocal());
  // Zera o sinal de hidratação: o próximo usuário/hidratação volta a avisar os hooks.
  hidratacaoFeita = false;
  ouvintesDeHidratacao.clear();
  // E zera a marca de "recurso já lido": o próximo login hidrata de novo (sob demanda).
  recursosHidratados.clear();
  ouvintesDeRecurso.clear();
}

/**
 * Migração one-shot: se o backend ainda não tem workspaces e existe dado no
 * localStorage, envia esse dado para `/api/admin/import-all`. Sem isso, quem já usava
 * o app "perderia" os lançamentos ao trocar o armazenamento local pelo Supabase.
 */
// 🔄 [FIM: SERVIÇO - DB - CLEAR LOCAL DATA]
// 🔄 [INÍCIO: SERVIÇO - DB - MIGRATE LOCAL DATA ONCE]
async function migrateLocalDataOnce(): Promise<void> {
  if (load<boolean>(MIGRATION_FLAG, false)) return;

  try {
    const remoteWorkspaces = await api.get<unknown[]>('/workspaces');
    if (remoteWorkspaces.length > 0) {
      save(MIGRATION_FLAG, true);
      return;
    }

    const payload: Record<string, unknown> = {};
    RESOURCE_NAMES.forEach((resource) => {
      const value = load<unknown>(resource, null);
      if (Array.isArray(value) && value.length > 0) payload[resource] = value;
    });

    if (Object.keys(payload).length > 0) {
      await api.post('/admin/import-all', payload);
      console.info('[FinControl] dados do localStorage enviados para o backend.');
      await rehydrateAll();
    }
    save(MIGRATION_FLAG, true);
  } catch (error) {
    console.error('[FinControl] migracao dos dados locais falhou:', error);
  }
}
// 🔄 [FIM: SERVIÇO - DB - MIGRATE LOCAL DATA ONCE]

// 🔄 [FIM: SERVIÇO - DB]

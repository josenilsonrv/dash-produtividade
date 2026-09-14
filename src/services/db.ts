import { createRemoteCollection as createCollection } from './collection.ts';
import { api } from './api.ts';
import { load, remove, save } from './storage.ts';
import type {
  Account, Budget, CardStatementPayment, Category, Client, CostCenter, CreditCard, Employee, Goal, GoalMovement, ImportJob, ImportTemplate, Institution,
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
  importTemplates: createCollection<ImportTemplate>('importTemplates'),
  userProfile: createCollection<UserProfile>('userProfile'),
};

export const db = collections;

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
 * Carrega todas as coleções a partir do backend Python.
 *
 * É chamado uma única vez, no bootstrap do app (veja `AppProvider`): só depois disso
 * os componentes montam, o que mantém as leituras síncronas de `collection.all()`.
 */
export async function hydrateDb(): Promise<void> {
  await Promise.all(Object.values(collections).map((collection) => collection.sync()));
  await migrateLocalDataOnce();
}

/** Re-hidrata todas as coleções (usado após importar ou apagar tudo). */
async function rehydrateAll(): Promise<void> {
  await Promise.all(Object.values(collections).map((collection) => collection.sync()));
}

/**
 * Exporta o estado ATUAL (do cache, que reflete o servidor) para o arquivo de backup.
 * Diferente da versão antiga, não lê o `localStorage` — que é só um espelho.
 */
export function exportAllData(): Record<string, unknown> {
  const out: Record<string, unknown> = { exportedAt: new Date().toISOString() };
  Object.entries(collections).forEach(([key, collection]) => {
    out[resourceName(key)] = collection.all();
  });
  return out;
}

/** Restaura um backup enviando-o para o servidor e recarregando as coleções. */
export async function importAllData(payload: Record<string, unknown>): Promise<void> {
  await api.post('/admin/import-all', payload);
  save(MIGRATION_FLAG, true); // evita que a migração local reinjete dados antigos
  await rehydrateAll();
}

/** Apaga todos os dados no servidor e limpa o espelho local. */
export async function resetAllData(): Promise<void> {
  await api.post('/admin/reset');
  // O reset apaga TUDO do usuario — inclusive as CATEGORIAS, que sao dele (nao do workspace).
  // O bootstrap nao as recria (ele so age no primeiro acesso), entao sem isto o app ficaria sem
  // nenhuma categoria e sem caminho de volta. Restauramos o conjunto padrao aqui.
  await restaurarCategoriasPadrao().catch((erro: unknown) => {
    console.error('[FinControl] nao foi possivel restaurar as categorias padrao:', erro);
  });
  RESOURCE_NAMES.forEach((resource) => remove(resource));
  save(MIGRATION_FLAG, true);
  await rehydrateAll();
}

/**
 * Recria as categorias PADRAO que estao faltando (o backend compara por nome).
 *
 * Devolve quantas criou. E a saida para "apaguei tudo e fiquei sem categoria" — inclusive como
 * acao explicita nas Configuracoes.
 */
export async function restaurarCategoriasPadrao(): Promise<number> {
  const resposta = await api.post<{ created: number }>('/bootstrap/categories');
  await collections.categories.sync();
  return resposta.created;
}

/**
 * Prepara a conta no primeiro acesso: reivindica para o usuário os registros que estão
 * SEM dono (`userId IS NULL`) — os dados de demonstração e o que existia antes de o login
 * existir. Sem isso o app abriria vazio, porque o backend filtra por dono.
 *
 * Idempotente e sem risco de misturar acervos: o backend ignora a chamada quando o
 * usuário já tem workspace e nunca toca em linha que pertença a outro usuário.
 */
export async function prepareAccount(): Promise<void> {
  await api.post('/bootstrap');
}

/**
 * Re-hidrata o CACHE das coleções que uma sincronização externa pode ter alterado
 * (Open Finance, Mercado Pago). Quem atualiza o ESTADO das telas é o
 * `refreshAfterSync` do `AppContext`.
 */
export async function refreshAfterSync(): Promise<void> {
  await Promise.all([
    collections.accounts.sync(),
    collections.cards.sync(),
    collections.transactions.sync(),
    collections.importJobs.sync(),
    collections.openFinanceConnections.sync(),
  ]);
}

/**
 * Limpa **apenas** o cache local (memória + espelho no `localStorage`), sem tocar no
 * servidor. É o que o logout precisa: sem isso, quem entrasse em seguida neste
 * dispositivo poderia ver os dados do usuário anterior — `sync()` mantém o cache local
 * justamente quando a rede (ou a autorização) falha.
 */
export function clearLocalData(): void {
  Object.values(collections).forEach((collection) => collection.clearLocal());
}

/**
 * Migração one-shot: se o backend ainda não tem workspaces e existe dado no
 * localStorage, envia esse dado para `/api/admin/import-all`. Sem isso, quem já usava
 * o app "perderia" os lançamentos ao trocar o armazenamento local pelo Supabase.
 */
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


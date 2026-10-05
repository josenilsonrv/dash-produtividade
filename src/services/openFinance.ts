// 🔄 [INÍCIO: SERVIÇO - OPENFINANCE]
/**
 * Camada de Open Finance (Pluggy).
 *
 * As CONEXÕES são persistidas no recurso `openFinanceConnections` da API e a **sincronização
 * roda no backend**: é ele que guarda as credenciais da Pluggy e fala com a API. Aqui só
 * pedimos o connect token do widget (escopo mínimo, 30 minutos) e registramos o `itemId` que
 * ele devolve.
 *
 * Antes esta camada era toda simulada (`mockAccount`/`mockTransactions`/`delay`): nada do
 * que aparecia na tela vinha de um banco de verdade.
 */
import { api } from './api.ts';
import { comAtividade } from './collection.ts';
import { db, refreshAfterSync } from './db.ts';
import type { OpenFinanceConnection } from '../types/index.ts';

// 🔄 [INÍCIO: SERVIÇO - OPENFINANCE - CONNECT TOKEN]
export interface ConnectToken {
  /** Token do widget Pluggy Connect — vale 30 minutos e serve para UMA conexão. */
  connectToken: string;
  /** Liga os conectores de teste (Sandbox) no widget. Desligado em produção. */
  includeSandbox: boolean;
  /**
   * Abre o popup do OAuth no navegador do sistema em vez de dentro do iframe do widget.
   * Necessário para provedores que recusam ser emoldurados (o fluxo morre com "connection
   * error" sem isso).
   */
  forceOauthInBrowser: boolean;
}

/** O que a sincronização criou/atualizou — usado para dizer ao usuário o que aconteceu. */
// 🔄 [FIM: SERVIÇO - OPENFINANCE - CONNECT TOKEN]
// 🔄 [INÍCIO: SERVIÇO - OPENFINANCE - SYNC SUMMARY]
export interface SyncSummary {
  accountsCreated: number;
  accountsUpdated: number;
  cardsCreated: number;
  cardsUpdated: number;
  transactionsCreated: number;
  transactionsSkipped: number;
  /**
   * §58: quantos lançamentos JÁ importados tiveram a situação reconciliada para realizado
   * (`PENDING` da Pluggy de antes desta regra). Ausente/0 = nenhum.
   */
  statusUpdated?: number;
}
// 🔄 [FIM: SERVIÇO - OPENFINANCE - SYNC SUMMARY]

// 🔄 [INÍCIO: SERVIÇO - OPENFINANCE - LIST CONNECTIONS]
export function listConnections(): OpenFinanceConnection[] {
  return db.openFinanceConnections.all();
}

/**
 * Relê na Pluggy o estado das conexões já registradas.
 *
 * O item leva alguns segundos para ficar pronto (`UPDATED`); sem esta releitura, uma conexão
 * criada nesse intervalo ficava mostrando "Conectando…" para sempre — o status só era atualizado
 * ao sincronizar. Best-effort: quem chama pode ignorar a falha (a tela não depende disso).
 */
// 🔄 [FIM: SERVIÇO - OPENFINANCE - LIST CONNECTIONS]
// 🔄 [INÍCIO: SERVIÇO - OPENFINANCE - REFRESH CONNECTIONS]
export async function refreshConnections(): Promise<void> {
  await api.post('/openfinance/connections/refresh');
  await db.openFinanceConnections.sync();
}

/** Pede ao backend o token do widget Pluggy Connect. */
// 🔄 [FIM: SERVIÇO - OPENFINANCE - REFRESH CONNECTIONS]
// 🔄 [INÍCIO: SERVIÇO - OPENFINANCE - CREATE CONNECT TOKEN]
export function createConnectToken(workspaceId?: string): Promise<ConnectToken> {
  return api.post<ConnectToken>(
    '/openfinance/connect-token',
    workspaceId ? { workspaceId } : {},
  );
}

/** Registra a conexão criada pelo widget (`itemId`) e devolve o registro local. */
// 🔄 [FIM: SERVIÇO - OPENFINANCE - CREATE CONNECT TOKEN]
// 🔄 [INÍCIO: SERVIÇO - OPENFINANCE - REGISTER CONNECTION]
export async function registerConnection(
  itemId: string,
  workspaceId: string,
): Promise<OpenFinanceConnection> {
  const resposta = await api.post<{ connection: OpenFinanceConnection }>(
    '/openfinance/connections',
    { itemId, workspaceId },
  );
  await db.openFinanceConnections.sync();
  return resposta.connection;
}

/** Traz contas, cartões e lançamentos da instituição para o workspace (idempotente). */
// 🔄 [FIM: SERVIÇO - OPENFINANCE - REGISTER CONNECTION]
// 🔄 [INÍCIO: SERVIÇO - OPENFINANCE - SYNC CONNECTION]
export async function syncConnection(
  connectionId: string,
  workspaceId: string,
): Promise<SyncSummary> {
  // `postLote` (e NÃO `post`): a sincronização grava um lote pela ingestão unificada (dedup contra
  // o histórico do workspace) — o mesmo custo de uma importação de arquivo, que passa dos 60 s.
  const resumo = await comAtividade('sync-openfinance', 'Sincronizando Open Finance', () =>
    api.postLote<SyncSummary>(
      `/openfinance/connections/${encodeURIComponent(connectionId)}/sync`,
      { workspaceId },
    ),
  );
  await refreshAfterSync();
  return resumo;
}

/** Revoga a conexão na Pluggy e remove o registro local (os lançamentos ficam). */
// 🔄 [FIM: SERVIÇO - OPENFINANCE - SYNC CONNECTION]
// 🔄 [INÍCIO: SERVIÇO - OPENFINANCE - REVOKE CONNECTION]
export async function revokeConnection(connectionId: string): Promise<void> {
  await api.delete(`/openfinance/connections/${encodeURIComponent(connectionId)}`);
  await db.openFinanceConnections.sync();
}

/** Texto legível para a falha, venha ela do backend ou da própria Pluggy. */
// 🔄 [FIM: SERVIÇO - OPENFINANCE - REVOKE CONNECTION]
// 🔄 [INÍCIO: SERVIÇO - OPENFINANCE - DESCRIBE OPEN FINANCE ERROR]
export function describeOpenFinanceError(falha: unknown): string {
  return falha instanceof Error ? falha.message : String(falha);
}
// 🔄 [FIM: SERVIÇO - OPENFINANCE - DESCRIBE OPEN FINANCE ERROR]
// 🔄 [FIM: SERVIÇO - OPENFINANCE]

/**
 * Camada do Mercado Pago (integração PESSOAL do dono do servidor).
 *
 * Diferente do Open Finance, não há widget nem OAuth: o dono configura as credenciais no
 * `backend/.env` e o backend sincroniza usando a API do Mercado Pago. O navegador nunca vê
 * credencial nenhuma — só pede a sincronização.
 *
 * A função é privada: o backend só libera para o dono configurado (`MERCADOPAGO_OWNER_*`).
 * O `status()` é a única leitura disponível e serve para decidir se o card aparece na tela;
 * para quem não é o dono ele responde `isOwner: false`.
 */
import { api } from './api.ts';
import { refreshAfterOpenFinanceSync } from './db.ts';

export interface MercadoPagoStatus {
  enabled: boolean;
  configured: boolean;
  isOwner: boolean;
  accountName?: string;
}

/** O que a sincronização criou/atualizou — usado para dizer ao usuário o que aconteceu. */
export interface MercadoPagoSyncSummary {
  accountId: string;
  accountsCreated: number;
  accountsUpdated: number;
  cardsCreated: number;
  cardsUpdated: number;
  transactionsCreated: number;
  transactionsSkipped: number;
}

/** Estado da integração para o usuário atual (decide se o card aparece). */
export function status(): Promise<MercadoPagoStatus> {
  return api.get<MercadoPagoStatus>('/mercadopago/status');
}

/** Traz o saldo e as movimentações da conta do Mercado Pago para o workspace (idempotente). */
export async function sync(workspaceId: string): Promise<MercadoPagoSyncSummary> {
  const resumo = await api.post<MercadoPagoSyncSummary>('/mercadopago/sync', { workspaceId });
  await refreshAfterOpenFinanceSync();
  return resumo;
}

/** Texto legível para a falha, venha ela do backend ou do próprio Mercado Pago. */
export function describeMercadoPagoError(falha: unknown): string {
  return falha instanceof Error ? falha.message : String(falha);
}

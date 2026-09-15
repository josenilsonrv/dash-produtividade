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
import { refreshAfterSync } from './db.ts';

export interface MercadoPagoStatus {
  enabled: boolean;
  configured: boolean;
  isOwner: boolean;
  accountName?: string;
  /** Janela padrão da busca, em dias (o provedor só devolve pagamentos recentes). */
  beginDays?: number;
}

/** O que a sincronização criou/atualizou — usado para dizer ao usuário o que aconteceu. */
export interface MercadoPagoSyncSummary {
  accountId: string;
  accountsCreated: number;
  accountsUpdated: number;
  cardsCreated: number;
  cardsUpdated: number;
  transactionsCreated: number;
  /** Movimentos que já estavam no extrato (não entraram de novo). */
  transactionsSkipped: number;
  /** Movimentos que VOCÊ desfez: continuam fora, mesmo que o provedor mande de novo. */
  transactionsIgnored: number;
  /** Janela de busca usada nesta sincronização, em dias. */
  days: number;
}

/** Estado da integração para o usuário atual (decide se o card aparece). */
export function status(): Promise<MercadoPagoStatus> {
  return api.get<MercadoPagoStatus>('/mercadopago/status');
}

/**
 * Traz o saldo e as movimentações da conta do Mercado Pago para o workspace (idempotente).
 *
 * `days` é a janela de busca (o provedor só devolve um intervalo por vez): sem ele vale o
 * padrão do servidor, mas o usuário pode pedir um histórico maior na tela de Importações.
 */
export async function sync(workspaceId: string, days?: number): Promise<MercadoPagoSyncSummary> {
  const resumo = await api.post<MercadoPagoSyncSummary>('/mercadopago/sync', {
    workspaceId,
    ...(days ? { days } : {}),
  });
  await refreshAfterSync();
  return resumo;
}

/** Texto legível para a falha, venha ela do backend ou do próprio Mercado Pago. */
export function describeMercadoPagoError(falha: unknown): string {
  return falha instanceof Error ? falha.message : String(falha);
}

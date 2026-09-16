/**
 * Camada do Mercado Pago (integração PESSOAL do dono do servidor).
 *
 * Diferente do Open Finance, não há widget nem OAuth: o dono configura as credenciais no
 * `backend/.env` e o backend sincroniza usando a API do Mercado Pago. O navegador nunca vê
 * credencial nenhuma — só pede a sincronização.
 *
 * Duas ações, com papéis diferentes:
 *
 * - `importarDoMercadoPago` (menu ⋮ → "Importar do Mercado Pago"): consulta a API por uma janela
 *   de dias, traz o que falta e preenche a hora dos lançamentos existentes (backfill).
 * - `atualizarHistorico` (menu ⋮ → "Atualizar histórico"): NÃO consulta o provedor; agrupa numa
 *   nova linha do Histórico os lançamentos que o tempo real (webhook) trouxe e ainda não foram
 *   documentados.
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
  /** O webhook do tempo real está configurado (`MERCADOPAGO_WEBHOOK_SECRET`)? */
  webhookConfigured?: boolean;
  /** ISO do último aviso aceito do webhook (vazio = nenhum ainda). */
  lastWebhookAt?: string;
  /** Resumo do último aviso (importados/pulados/ignorados) — diagnóstico. */
  lastWebhookResult?: string;
}

/** O que a importação criou/atualizou — usado para dizer ao usuário o que aconteceu. */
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

/** O que a atualização do Histórico documentou (lote criado, se houve pendentes). */
export interface MercadoPagoHistorySummary {
  /** Quantos lançamentos foram documentados nesta linha. */
  documented: number;
  /** Id do lote criado — `null` quando não havia nada pendente. */
  jobId: string | null;
}

/** Estado da integração para o usuário atual (decide se o card aparece). */
export function status(): Promise<MercadoPagoStatus> {
  return api.get<MercadoPagoStatus>('/mercadopago/status');
}

/**
 * "Importar do Mercado Pago": traz saldo e movimentações da conta para o workspace (idempotente).
 *
 * `days` é a janela de busca (o provedor só devolve um intervalo por vez): sem ele vale o padrão
 * do servidor, mas o usuário pode pedir um histórico maior. Esta é a ação de BACKFILL: além de
 * importar o que falta, ela preenche a hora (`occurredAt`) dos lançamentos já existentes.
 */
export async function importarDoMercadoPago(
  workspaceId: string,
  days?: number,
): Promise<MercadoPagoSyncSummary> {
  const resumo = await api.post<MercadoPagoSyncSummary>('/mercadopago/sync', {
    workspaceId,
    ...(days ? { days } : {}),
  });
  await refreshAfterSync();
  return resumo;
}

/**
 * "Atualizar histórico": documenta numa NOVA linha do Histórico os lançamentos que o tempo real
 * (webhook) já trouxe e ainda não têm lote. Não consulta o Mercado Pago.
 *
 * A linha criada é o próprio recibo: expandida, mostra as transações (nome de origem, data e
 * hora) no padrão das demais origens. Sem pendentes, nada é criado.
 */
export async function atualizarHistorico(
  workspaceId: string,
): Promise<MercadoPagoHistorySummary> {
  const resumo = await api.post<MercadoPagoHistorySummary>('/mercadopago/historico', {
    workspaceId,
  });
  await refreshAfterSync();
  return resumo;
}

/** Texto legível para a falha, venha ela do backend ou do próprio Mercado Pago. */
export function describeMercadoPagoError(falha: unknown): string {
  return falha instanceof Error ? falha.message : String(falha);
}

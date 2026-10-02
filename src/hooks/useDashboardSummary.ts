// 🔄 [INÍCIO: HOOK - USEDASHBOARDSUMMARY]
import { useConsultaFatiada } from '../services/queries.ts';
import type { DashboardSummary } from '../services/analytics.ts';

/**
 * Resumo do Dashboard vindo do SERVIDOR (C3) — o backend calcula e organiza; a tela só exibe.
 *
 * - **UMA** requisição por `(workspace, mês)` — nunca uma por card;
 * - CACHE por `(workspace, mês)` (o próprio `useConsultaFatiada`), então trocar de mês (ou voltar
 *   à tela) mostra na hora o payload já conhecido;
 * - **invalidação (§5):** `invalidarFatia('transactions')` alcança este recurso por CASCATA, então
 *   toda escrita/sincronização/tempo real refaz SÓ este payload — sem recarregar a coleção.
 *
 * Devolve `null` enquanto não houver payload: aí a tela exibe o que tinha antes (fallback local).
 */
export function useDashboardSummary(month: string): DashboardSummary | null {
  const { dados } = useConsultaFatiada<DashboardSummary>('dashboard/summary', { month });
  return dados;
}
// 🔄 [FIM: HOOK - USEDASHBOARDSUMMARY]

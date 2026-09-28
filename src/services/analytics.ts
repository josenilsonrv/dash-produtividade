// 🔄 [INÍCIO: SERVIÇO - ANALYTICS]
import { api } from './api.ts';
import type { DreResult } from '../lib/dre.ts';

/**
 * Agregados do SERVIDOR (§F2): o backend calcula e organiza; a tela só exibe.
 *
 * `GET /api/analytics/dre` responde a MESMA estrutura de `buildDre` — a paridade é travada em
 * `backend/tests/test_dre_parity.py`. `src/lib/dre.ts` continua existindo como **fallback
 * offline** para a tela, nunca como dono do número.
 */
// 🔄 [INÍCIO: SERVIÇO - ANALYTICS - FETCH DRE]
export function fetchDre(workspaceId: string, month: string): Promise<DreResult> {
  const parametros = new URLSearchParams({ workspaceId, month });
  return api.get<DreResult>(`/analytics/dre?${parametros.toString()}`);
}
// 🔄 [FIM: SERVIÇO - ANALYTICS - FETCH DRE]

// 🔄 [INÍCIO: SERVIÇO - ANALYTICS - DASHBOARD SUMMARY]
/**
 * Resumo do Dashboard montado pelo SERVIDOR (C3) — o backend calcula e organiza; a tela só exibe.
 *
 * Cada número tem dono no domínio: `balance` (§Saldo, só contas correntes), `patrimonyNet` (§22),
 * `cardOpen` (faturas abertas, §11.3) e `movement` (movimentação de patrimônio do mês, §22).
 */
export interface DashboardSummary {
  income: number;
  expense: number;
  result: number;
  /** SALDO: só as contas correntes (§Saldo). */
  balance: number;
  /** Patrimônio líquido (§22): ativos − passivos (inclui a fatura aberta). */
  patrimonyNet: number;
  /** Faturas abertas (§11.3): o passivo dos cartões. */
  cardOpen: number;
  /** Movimentação de patrimônio do mês (§22) — NEUTRA no resultado. */
  movement: { aportes: number; resgates: number; liquido: number; rendimentos: number };
  pending: number;
  pendingCount: number;
  month: string;
}

export function fetchDashboardSummary(workspaceId: string, month: string): Promise<DashboardSummary> {
  const parametros = new URLSearchParams({ workspaceId, month });
  return api.get<DashboardSummary>(`/dashboard/summary?${parametros.toString()}`);
}
// 🔄 [FIM: SERVIÇO - ANALYTICS - DASHBOARD SUMMARY]
// 🔄 [FIM: SERVIÇO - ANALYTICS]

// 🔄 [INÍCIO: SERVIÇO - ANALYTICS]
import { api } from './api.ts';
import type { DreResult } from '../lib/dre.ts';
import type { CashDay, MonthBucket } from '../lib/financialSeries.ts';
import type { InstallmentGroup } from '../lib/installments.ts';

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

// 🔄 [INÍCIO: SERVIÇO - ANALYTICS - FETCH INSTALLMENTS]
/**
 * Grupo de PARCELAMENTOS do servidor (§4 da fase 3): `GET /api/analytics/installments` devolve os
 * grupos prontos (mesma conta de `buildInstallmentGroups` — paridade em `test_installments_parity.py`).
 * Assim a tela de Parcelamentos não baixa a coleção inteira de `transactions`.
 */
export function fetchInstallments(workspaceId: string): Promise<InstallmentGroup[]> {
  const parametros = new URLSearchParams({ workspaceId });
  return api.get<InstallmentGroup[]>(`/analytics/installments?${parametros.toString()}`);
}
// 🔄 [FIM: SERVIÇO - ANALYTICS - FETCH INSTALLMENTS]

// 🔄 [INÍCIO: SERVIÇO - ANALYTICS - FETCH MONTHLY]
/** Um mês da série (`GET /api/analytics/monthly`) — competência: receitas/despesas/resultado. */
export interface MonthlyPoint {
  month: string;
  income: number;
  expense: number;
  net: number;
}

/** Últimos `months` meses da série mensal ancorada nos DADOS (mesma janela do gráfico, §4). */
export function fetchMonthly(workspaceId: string, months: number): Promise<MonthlyPoint[]> {
  const parametros = new URLSearchParams({ workspaceId, months: String(months) });
  return api.get<MonthlyPoint[]>(`/analytics/monthly?${parametros.toString()}`);
}
// 🔄 [FIM: SERVIÇO - ANALYTICS - FETCH MONTHLY]

// 🔄 [INÍCIO: SERVIÇO - ANALYTICS - FETCH PREVISTO]
/** Previsto de CAIXA (`GET /api/analytics/previsto`) — `e_previsto` (sem cartão/transferência). */
export interface Previsto {
  income: number;
  expense: number;
  net: number;
}

/** Previsto do mês informado ou ALL-TIME (sem `month`) — mesma regra do frontend. */
export function fetchPrevisto(workspaceId: string, month?: string): Promise<Previsto> {
  const parametros = new URLSearchParams({ workspaceId });
  if (month) parametros.set('month', month);
  return api.get<Previsto>(`/analytics/previsto?${parametros.toString()}`);
}
// 🔄 [FIM: SERVIÇO - ANALYTICS - FETCH PREVISTO]

// 🔄 [INÍCIO: SERVIÇO - ANALYTICS - FETCH SERIES]
/**
 * SÉRIES do gráfico no SERVIDOR (§54 / §4 da fase 3): os NÚMEROS vêm prontos (`domain/series.py`),
 * então o `FinancialTimeSeriesChart` deixa de recalcular a partir da coleção de `transactions`.
 * Paridade em `backend/tests/test_series_parity.py`.
 */
export interface SeriesMensal {
  buckets: MonthBucket[];
  /** Saldo no início da janela (view `balance`) — computado pelo servidor. */
  openingBalance: number;
}

export function fetchSeriesMonthly(workspaceId: string, count: number): Promise<SeriesMensal> {
  const parametros = new URLSearchParams({ workspaceId, count: String(count) });
  return api.get<SeriesMensal>(`/analytics/series/monthly?${parametros.toString()}`);
}

export function fetchSeriesDaily(workspaceId: string, days: number): Promise<CashDay[]> {
  const parametros = new URLSearchParams({ workspaceId, days: String(days) });
  return api
    .get<{ points: CashDay[] }>(`/analytics/series/daily?${parametros.toString()}`)
    .then((resposta) => resposta.points);
}
// 🔄 [FIM: SERVIÇO - ANALYTICS - FETCH SERIES]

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
  /** Despesa por CATEGORIA (mapa `categoryId -> total`; "" = sem categoria) do escopo pedido (Tudo x Mes). */
  byCategory: Record<string, number>;
  /** Despesas FIXAS e VARIAVEIS do escopo (§3). */
  fixedExpense: number;
  variableExpense: number;
  pending: number;
  pendingCount: number;
  /** MÉDIA mensal de despesa (all-time, §4 da fase 3) — "Média" da tela de Despesas. */
  expenseAverage: number;
  /** Contas `app` com saldo NEGATIVO e SEM ponto de partida (§61) — vira insight no Dashboard. */
  contasSemLastro: { id: string; name: string; balance: number }[];
  /**
   * Fase 5 — SAÚDE DOS SALDOS: as lacunas que o app precisa DENUNCIAR (pote negativo, lançamento
   * apontando para conta excluída, movimento de pote fora de transferência, lote duplicado, saldo
   * que não fecha e importado sem `externalId`). Lista vazia = tudo saudável.
   */
  lacunas?: LacunaDeSaldo[];
  month: string;
}

/** Uma lacuna de saúde dos saldos (Fase 5). `kind` é a chave estável que a tela usa para a ação. */
export interface LacunaDeSaldo {
  kind: string;
  title: string;
  text: string;
  count: number;
  alvos: string[];
}

export function fetchDashboardSummary(workspaceId: string, month: string): Promise<DashboardSummary> {
  const parametros = new URLSearchParams({ workspaceId, month });
  return api.get<DashboardSummary>(`/dashboard/summary?${parametros.toString()}`);
}
// 🔄 [FIM: SERVIÇO - ANALYTICS - DASHBOARD SUMMARY]
// 🔄 [FIM: SERVIÇO - ANALYTICS]

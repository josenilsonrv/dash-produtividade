// 🔄 [INÍCIO: SERVIÇO - CONCILIATION]
/**
 * Conciliação em CASCATA (§44).
 *
 * O lançamento IMPORTADO/sincronizado percorre: TRIAGEM → RECEITA (falta a conta) →
 * TRANSFERÊNCIA (faltam as pontas) → CATEGORIA (falta a categoria) → CONCLUÍDO.
 *
 * A leitura é do SERVIDOR (`GET /conciliation/queue`, agrupado por etapa + contadores) e cada ação
 * passa pelo FLUXO ÚNICO do servidor (`domain.lancamentos.atualizar`, §50) + a trava §59.
 */
import { api } from './api.ts';
import type { Transaction } from '../types/index.ts';

/** Motivo do caso: falta o DESTINO ou a conta de origem citada não existe mais. */
export type MotivoDaTransferencia = 'SEM_DESTINO' | 'ORIGEM_INEXISTENTE';

/** As etapas da cascata (§44) — `triagem` é a coluna NULA (ainda não classificada). */
export type EtapaDaConciliacao = 'triagem' | 'receita' | 'transferencia' | 'categoria' | 'concluido';

/** O tipo que a TRIAGEM decide. */
export type TipoDaTriagem = 'income' | 'expense' | 'transfer';

/** Um item da cascata: o lançamento INTEIRO + a etapa em que ele está. */
export interface ItemDaConciliacao extends Transaction {
  etapa: EtapaDaConciliacao;
  /** Presente quando é transferência sem contraparte (§44). */
  motivo?: MotivoDaTransferencia;
}

/** A cascata inteira: os itens agrupados por etapa + os contadores do conjunto completo. */
export interface FilaDaConciliacao {
  grupos: Record<EtapaDaConciliacao, ItemDaConciliacao[]>;
  counts: Record<EtapaDaConciliacao, number>;
}

/** Um caso de transferência sem contraparte — o que a Conciliação mostra. */
export interface TransferenciaSemContraparte {
  transactionId: string;
  date: string;
  description: string;
  amount: number;
  accountId: string;
  toAccountId: string;
  accountExists: boolean;
  toAccountExists: boolean;
  motivo: MotivoDaTransferencia;
  reconciled: boolean;
}

/** A resolução: definir a(s) conta(s) que falta(m) OU converter em saída/entrada real. */
export interface ResolucaoDeTransferencia {
  origemId?: string;
  destinoId?: string;
  converterPara?: 'income' | 'expense';
  accountId?: string;
}

/** GET /api/conciliation/queue — a cascata agrupada por etapa (§44). */
export function fetchFilaDaConciliacao(
  workspaceId: string,
  limite = 200,
): Promise<FilaDaConciliacao> {
  const params = new URLSearchParams({ workspaceId, limite: String(limite) });
  return api.get<FilaDaConciliacao>(`/conciliation/queue?${params.toString()}`);
}

/** POST /api/conciliation/{id}/classify — TRIAGEM: diz se é receita, transferência ou despesa. */
export function classificarConciliacao(
  transactionId: string,
  tipo: TipoDaTriagem,
  semCategoria = false,
): Promise<Transaction> {
  return api.post<Transaction>(`/conciliation/${encodeURIComponent(transactionId)}/classify`, {
    type: tipo,
    semCategoria,
  });
}

/** POST /api/conciliation/{id}/account — etapa RECEITA: escolhe a conta onde o dinheiro entrou. */
export function definirContaDaReceita(
  transactionId: string,
  accountId: string,
): Promise<Transaction> {
  return api.post<Transaction>(`/conciliation/${encodeURIComponent(transactionId)}/account`, {
    accountId,
  });
}

/** POST /api/conciliation/{id}/category — etapa CATEGORIA: define a categoria e conclui o item. */
export function definirCategoriaDaConciliacao(
  transactionId: string,
  categoryId: string,
): Promise<Transaction> {
  return api.post<Transaction>(`/conciliation/${encodeURIComponent(transactionId)}/category`, {
    categoryId,
  });
}

/** POST /api/conciliation/{id}/discard — descarta um lançamento que não deveria existir (§44). */
export function descartarDaConciliacao(transactionId: string): Promise<{ ok: boolean }> {
  return api.post<{ ok: boolean }>(`/conciliation/${encodeURIComponent(transactionId)}/discard`);
}

/** GET /api/conciliation/transfers — a lista (detecção, leitura pura). */
export function fetchTransferenciasSemContraparte(
  workspaceId: string,
): Promise<TransferenciaSemContraparte[]> {
  return api.get<TransferenciaSemContraparte[]>(
    `/conciliation/transfers?workspaceId=${encodeURIComponent(workspaceId)}`,
  );
}

/** POST /api/conciliation/transfers/{id}/resolve — resolve o caso pelo fluxo único de escrita. */
export function resolverTransferencia(
  transactionId: string,
  resolucao: ResolucaoDeTransferencia,
): Promise<unknown> {
  return api.post(`/conciliation/transfers/${encodeURIComponent(transactionId)}/resolve`, resolucao);
}

/**
 * §44 — CONCILIAÇÃO EM LOTE: aplica a MESMA ação a vários itens numa ÚNICA operação do servidor.
 *
 * Antes a tela fazia `for (id of ids) await acao(id)`: N requisições, N commits e N re-bases do saldo
 * do workspace (a demora relatada). Aqui é 1 requisição; o servidor reaplica a régua unitária item a
 * item e re-baseia as contas tocadas UMA vez.
 */
// 🔄 [INÍCIO: SERVIÇO - CONCILIATION - EM LOTE RESULT]
export type AcaoDaConciliacaoEmLote = 'classify' | 'account' | 'category' | 'resolveTransfer';

export interface ConciliacaoEmLoteResult {
  /** Quantos itens foram atualizados. */
  updated: number;
  /** Quantas contas `app` tiveram o saldo re-baseado pela soma dos lançamentos (§F1). */
  saldosReconciliados: number;
}
// 🔄 [FIM: SERVIÇO - CONCILIATION - EM LOTE RESULT]
// 🔄 [INÍCIO: SERVIÇO - CONCILIATION - CONCILIAR EM LOTE]
export function conciliarEmLoteRequest(payload: {
  action: AcaoDaConciliacaoEmLote;
  transactionIds: string[];
  params?: Record<string, unknown>;
}): Promise<ConciliacaoEmLoteResult> {
  return api.post<ConciliacaoEmLoteResult>('/conciliation/bulk', payload);
}
// 🔄 [FIM: SERVIÇO - CONCILIATION - CONCILIAR EM LOTE]
// 🔄 [FIM: SERVIÇO - CONCILIATION]
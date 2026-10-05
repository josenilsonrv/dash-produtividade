// 🔄 [INÍCIO: SERVIÇO - TRANSACTIONS]
import { api } from './api.ts';

/**
 * Transações no SERVIDOR — operações que a tela dispara em LOTE.
 *
 * A exclusão de vários lançamentos é UMA operação do servidor (`POST /api/transactions/bulk-delete`),
 * não N DELETEs: o backend reverte o efeito de cada linha (`remover_lote`), remove o lastro órfão e
 * re-baseia os saldos de UMA vez (`reconciliar_saldos`). Antes a tela chamava `deleteTransaction` por
 * alvo — N requisições, N commits, N re-bases do saldo e nenhum acompanhamento do que estava
 * acontecendo (era a demora relatada).
 */

/** Resultado de uma exclusão em LOTE — MESMO contrato do Desfazer importação (§F1). */
// 🔄 [INÍCIO: SERVIÇO - TRANSACTIONS - BULK DELETE RESULT]
export interface BulkDeleteResult {
  /** Quantos lançamentos foram removidos junto com o lote. */
  removed: number;
  /** Ajustes de lastro (§61) que ficaram ÓRFÃOS e saíram junto (senão, ficariam sobrando na conta). */
  lastrosRemovidos?: number;
  /** Quantas contas `app` tiveram o saldo re-baseado pela soma dos lançamentos (§F1). */
  saldosReconciliados?: number;
}
// 🔄 [FIM: SERVIÇO - TRANSACTIONS - BULK DELETE RESULT]
// 🔄 [INÍCIO: SERVIÇO - TRANSACTIONS - BULK DELETE]
export function bulkDeleteTransactionsRequest(payload: {
  workspaceId?: string;
  transactionIds: string[];
}): Promise<BulkDeleteResult> {
  return api.post<BulkDeleteResult>('/transactions/bulk-delete', payload);
}
// 🔄 [FIM: SERVIÇO - TRANSACTIONS - BULK DELETE]
// 🔄 [FIM: SERVIÇO - TRANSACTIONS]

// 🔄 [INÍCIO: SERVIÇO - CONCILIATION]
/**
 * Conciliação das TRANSFERÊNCIAS SEM CONTRAPARTE (§44).
 *
 * Uma transferência importada pode chegar sem a outra ponta (o Pote do Mercado Pago que o app não
 * tem, ou a conta de destino APAGADA). O backend DETECTA (`GET /conciliation/transfers`) e a tela
 * leva o usuário a RESOLVER (`POST /conciliation/transfers/{id}/resolve`) — definindo a conta que
 * falta ou dizendo que não era transferência (saída/entrada real).
 *
 * A escrita passa pelo FLUXO ÚNICO do servidor (`domain.lancamentos.atualizar`, §50) + a trava §59.
 */
import { api } from './api.ts';

/** Motivo do caso: falta o DESTINO ou a conta de origem citada não existe mais. */
export type MotivoDaTransferencia = 'SEM_DESTINO' | 'ORIGEM_INEXISTENTE';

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
// 🔄 [FIM: SERVIÇO - CONCILIATION]
import { api } from './api.ts';

/**
 * Importações no SERVIDOR.
 *
 * O desfazer precisa ser uma operação do backend, não uma sequência de exclusões disparadas
 * pelo navegador: `POST /api/imports/{id}/undo` remove o lote e reverte os saldos de forma
 * atômica (numa única transação). Antes o frontend apagava o mesmo registro várias vezes e
 * "esquecia" os lotes de provedor (Mercado Pago, Open Finance): a próxima leitura do servidor
 * trazia tudo de volta.
 *
 * O backend também registra o que foi desfeito (`ignoredMovements`), para a sincronização do
 * provedor não recriar o extrato apagado.
 */
export interface UndoImportResult {
  /** Quantos lançamentos foram removidos junto com o lote. */
  removed: number;
}

/** Desfaz um lote de importação no servidor (idempotente e atômico). */
export function undoImportJob(jobId: string): Promise<UndoImportResult> {
  return api.post<UndoImportResult>(`/imports/${encodeURIComponent(jobId)}/undo`);
}

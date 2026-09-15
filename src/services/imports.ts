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

/**
 * "NÃO é duplicata" (§R4): importa a linha separada e registra a decisão no servidor.
 *
 * Precisa ser o servidor porque a decisão tem de ser durável: sem ela, a varredura seguinte
 * voltaria a perguntar a mesma coisa.
 */
export function confirmPossibleItemRequest(jobId: string, index: number): Promise<unknown> {
  return api.post(`/imports/${encodeURIComponent(jobId)}/confirm/${index}`);
}

/**
 * "É duplicata" (§R4): descarta a linha e registra o `externalId` como ignorado no servidor.
 *
 * A linha separada nunca foi importada, então não há efeito no saldo — o que fica é a garantia
 * de que aquele movimento externo não volta.
 */
export function dismissPossibleItemRequest(jobId: string, index: number): Promise<unknown> {
  return api.post(`/imports/${encodeURIComponent(jobId)}/dismiss/${index}`);
}

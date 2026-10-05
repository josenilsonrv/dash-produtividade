// 🔄 [INÍCIO: SERVIÇO - IMPORTS]
import { api } from './api.ts';
import { loteEmAndamento } from '../lib/importStatus.ts';
import type {
  ImportBatchItem,
  ImportJob,
  ImportJobStatus,
  ImportJobStatusResposta,
} from '../types/index.ts';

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
// 🔄 [INÍCIO: SERVIÇO - IMPORTS - UNDO IMPORT RESULT]
export interface UndoImportResult {
  /** Quantos lançamentos foram removidos junto com o lote. */
  removed: number;
  /**
   * Quantas contas tiveram o **ajuste de lastro** (§61) removido junto. O ajuste nasceu porque o
   * lote deixava a conta negativa — então ele sai COM o lote, em vez de ficar órfão na conta.
   */
  lastrosRemovidos?: number;
  /**
   * Quantas contas `app` tiveram o saldo **re-baseado** pela soma dos lançamentos depois do
   * Desfazer (§F1). O número de uma conta `app` é a soma dos lançamentos: reverter só o lote
   * deixava de pé um resíduo anterior (conta com valor e ZERO transações) — era o caso do
   * cofrinho "Economias", que ficava de fora por não ter `externalId`.
   */
  saldosReconciliados?: number;
}

/**
 * Importa o lote pelo SERVIDOR (`POST /api/imports`): o tratamento é único para toda origem
 * (§1). Devolve o `ImportJob` criado.
 */
// 🔄 [FIM: SERVIÇO - IMPORTS - UNDO IMPORT RESULT]
// 🔄 [INÍCIO: SERVIÇO - IMPORTS - IMPORT TRANSACTIONS REQUEST]
export function importTransactionsRequest(payload: {
  workspaceId?: string;
  /** Cartão de destino (§I1): presente quando o lote é uma fatura de cartão. */
  cardId?: string;
  meta: { file: string; format: ImportJob['format'] };
  items: ImportBatchItem[];
}): Promise<ImportJob> {
  // `postLote` (e não `post`): a deduplicação compara o arquivo inteiro com o histórico do
  // workspace e passa dos 60 s numa base grande. Abortar no meio fazia a tela dizer que "nada foi
  // gravado" com o servidor ainda trabalhando.
  return api.postLote<ImportJob>('/imports', payload);
}

/** Desfaz um lote de importação no servidor (idempotente e atômico). */
// 🔄 [FIM: SERVIÇO - IMPORTS - IMPORT TRANSACTIONS REQUEST]
// 🔄 [INÍCIO: SERVIÇO - IMPORTS - UNDO IMPORT JOB]
export function undoImportJob(jobId: string): Promise<UndoImportResult> {
  // `postLote` (e não `post`): o Desfazer reverte o efeito de CADA lançamento do lote e RE-BASEIA as
  // contas `app` do workspace (O(histórico)). Com o teto padrão (60 s), um lote grande abortava a
  // TELA no meio — o servidor seguia e commitava, e o usuário via "não foi possível desfazer" com os
  // lançamentos já removidos. Mesmo teto do caminho em lote.
  return api.postLote<UndoImportResult>(`/imports/${encodeURIComponent(jobId)}/undo`);
}

/**
 * "NÃO é duplicata" (§R4): importa a linha separada e registra a decisão no servidor.
 *
 * Precisa ser o servidor porque a decisão tem de ser durável: sem ela, a varredura seguinte
 * voltaria a perguntar a mesma coisa.
 */
// 🔄 [FIM: SERVIÇO - IMPORTS - UNDO IMPORT JOB]
// 🔄 [INÍCIO: SERVIÇO - IMPORTS - CONFIRM POSSIBLE ITEM REQUEST]
export function confirmPossibleItemRequest(jobId: string, index: number): Promise<unknown> {
  return api.post(`/imports/${encodeURIComponent(jobId)}/confirm/${index}`);
}

/**
 * "É duplicata" (§R4): descarta a linha e registra o `externalId` como ignorado no servidor.
 *
 * A linha separada nunca foi importada, então não há efeito no saldo — o que fica é a garantia
 * de que aquele movimento externo não volta.
 */
// 🔄 [FIM: SERVIÇO - IMPORTS - CONFIRM POSSIBLE ITEM REQUEST]
// 🔄 [INÍCIO: SERVIÇO - IMPORTS - DISMISS POSSIBLE ITEM REQUEST]
export function dismissPossibleItemRequest(jobId: string, index: number): Promise<unknown> {
  return api.post(`/imports/${encodeURIComponent(jobId)}/dismiss/${index}`);
}

/** Recibo devolvido pelo upload da fila: o `jobId` que a tela acompanha. */
// 🔄 [FIM: SERVIÇO - IMPORTS - DISMISS POSSIBLE ITEM REQUEST]
// 🔄 [INÍCIO: SERVIÇO - IMPORTS - RESUMO DO UPLOAD]
export interface ResumoDoUpload {
  jobId: string;
  status: ImportJobStatus;
}

/**
 * Enfileira um lote GRANDE (F2): manda o arquivo ORIGINAL + os lançamentos já coletados e recebe
 * na hora um `jobId`. O trabalho pesado (dedup + pareamento) fica no servidor (decisão 10A).
 *
 * O arquivo vai junto por dois motivos: ele fica guardado no Storage (reprocessar/auditar) e, no
 * servidor, é o payload dos itens que o worker realmente processa — a leitura de OFX/CSV/Excel é
 * do navegador (não existe parser server-side), então a coleta continua sendo do cliente.
 */
// 🔄 [FIM: SERVIÇO - IMPORTS - RESUMO DO UPLOAD]
// 🔄 [INÍCIO: SERVIÇO - IMPORTS - UPLOAD IMPORT REQUEST]
export function uploadImportRequest(payload: {
  workspaceId?: string;
  cardId?: string;
  format: ImportJob['format'];
  fileName: string;
  file: File;
  items: ImportBatchItem[];
}): Promise<ResumoDoUpload> {
  const form = new FormData();
  // `fileName` explícito no terceiro argumento: o `File` pode ter um nome interno diferente do
  // nome exibido no Histórico (ex.: arquivo renomeado pelo usuário).
  form.append('file', payload.file, payload.fileName);
  form.append('items', JSON.stringify(payload.items));
  form.append('format', String(payload.format));
  form.append('fileName', payload.fileName);
  if (payload.workspaceId) form.append('workspaceId', payload.workspaceId);
  if (payload.cardId) form.append('cardId', payload.cardId);
  return api.postForm<ResumoDoUpload>('/imports/upload', form);
}

/** Estado de um lote assíncrono (`GET /api/imports/{jobId}/status`). */
// 🔄 [FIM: SERVIÇO - IMPORTS - UPLOAD IMPORT REQUEST]
// 🔄 [INÍCIO: SERVIÇO - IMPORTS - IMPORT STATUS REQUEST]
export function importStatusRequest(jobId: string): Promise<ImportJobStatusResposta> {
  return api.get<ImportJobStatusResposta>(`/imports/${encodeURIComponent(jobId)}/status`);
}

/** Primeira espera entre consultas do acompanhamento e o teto (com crescimento). */
export const ESPERA_DO_ACOMPANHAMENTO_MS = 2_000;
export const ESPERA_MAXIMA_DO_ACOMPANHAMENTO_MS = 15_000;

/**
 * Acompanha o lote até ele SAIR de `pending`/`processing` (F2).
 *
 * Espera de 2 s com folga crescente (até 15 s): o lote grande pode levar minutos e martelar o
 * servidor a cada segundo não acelera nada. `aoProgredir` recebe cada leitura — é o que a tela usa
 * para mostrar em que ponto está. Devolve o estado FINAL (`completed`/`partial`/`failed`).
 */
// 🔄 [FIM: SERVIÇO - IMPORTS - IMPORT STATUS REQUEST]
// 🔄 [INÍCIO: SERVIÇO - IMPORTS - AGUARDAR IMPORTACAO]
export async function aguardarImportacao(
  jobId: string,
  aoProgredir?: (estado: ImportJobStatusResposta) => void,
): Promise<ImportJobStatusResposta> {
  let espera = ESPERA_DO_ACOMPANHAMENTO_MS;

  for (;;) {
    const estado = await importStatusRequest(jobId);
    aoProgredir?.(estado);
    if (!loteEmAndamento(estado.status)) return estado;

    await new Promise((resolver) => setTimeout(resolver, espera));
    espera = Math.min(Math.round(espera * 1.5), ESPERA_MAXIMA_DO_ACOMPANHAMENTO_MS);
  }
}
// 🔄 [FIM: SERVIÇO - IMPORTS - AGUARDAR IMPORTACAO]

// 🔄 [INÍCIO: SERVIÇO - IMPORTS - PREVIEW DUPLICATES]
/** Uma linha coletada para a prévia de duplicatas (§2.6). */
export interface CandidatoDaPrevia {
  date: string;
  amount: number;
  description: string;
  accountId?: string;
  cardId?: string;
  workspaceId?: string;
  fitid?: string;
}

/**
 * PRÉVIA de duplicatas de um lote (§2.6) — o SERVIDOR conta quantas linhas JÁ existem, com o MESMO
 * motor da gravação (`domain/dedup.py::classify_candidates`). A tela deixa de varrer a coleção
 * inteira de `transactions` no navegador só para estimar duplicatas (§4 da fase 3).
 */
export function previewDuplicatesRequest(payload: {
  workspaceId?: string;
  candidates: CandidatoDaPrevia[];
}): Promise<{ duplicates: number }> {
  return api.post<{ duplicates: number }>('/imports/duplicates-preview', payload);
}
// 🔄 [FIM: SERVIÇO - IMPORTS - PREVIEW DUPLICATES]
// 🔄 [FIM: SERVIÇO - IMPORTS]

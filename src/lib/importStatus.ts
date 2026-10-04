// ⚙️ [INÍCIO: LIB - IMPORTSTATUS]
/**
 * Estado de um lote de importação ASSÍNCRONO (F1/F2 do P3).
 *
 * O lote GRANDE deixou de rodar dentro do `POST /api/imports`: o arquivo vai para o Storage, o
 * lote é enfileirado e o servidor responde na hora com um `jobId`. A tela acompanha o estado por
 * `GET /api/imports/{jobId}/status` (`pending` → `processing` → `completed`/`failed`/`partial`).
 *
 * Lote SÍNCRONO (pequeno) não tem estado a mostrar: ele já terminou quando a resposta sai, e o
 * histórico antigo não tem o campo. Por isso o selo só aparece quando o estado NÃO é `completed`.
 *
 * Módulo PURO (sem React) de propósito: é assim que a regra pode ser testada sem DOM.
 */
import type { ImportJobStage, ImportJobStatus } from '../types/index.ts';

const ROTULOS: Record<ImportJobStatus, string> = {
  pending: 'Na fila',
  processing: 'Processando',
  completed: 'Concluída',
  partial: 'Concluída com erros',
  failed: 'Falhou',
};

/** Rótulo do estado do lote; `null` quando não há estado (lote síncrono ou histórico antigo). */
// ⚙️ [INÍCIO: LIB - IMPORTSTATUS - ROTULO DO STATUS]
export function rotuloDoStatus(status: string | null | undefined): string | null {
  if (!status) return null;
  return ROTULOS[status as ImportJobStatus] ?? status;
}

/** O lote ainda vai mudar de estado? (então a tela deve continuar acompanhando) */
// ⚙️ [FIM: LIB - IMPORTSTATUS - ROTULO DO STATUS]
// ⚙️ [INÍCIO: LIB - IMPORTSTATUS - LOTE EM ANDAMENTO]
export function loteEmAndamento(status: string | null | undefined): boolean {
  return status === 'pending' || status === 'processing';
}

/** O lote falhou? O `error` do recibo traz o motivo para a tela. */
// ⚙️ [FIM: LIB - IMPORTSTATUS - LOTE EM ANDAMENTO]
// ⚙️ [INÍCIO: LIB - IMPORTSTATUS - LOTE FALHOU]
export function loteFalhou(status: string | null | undefined): boolean {
  return status === 'failed';
}

/**
 * A tela deve MOSTRAR o estado? Só quando ele não é o normal (`completed`): marcar "Concluída" em
 * todo lote do Histórico seria ruído — a maioria é síncrono e já nasce concluído.
 */
// ⚙️ [FIM: LIB - IMPORTSTATUS - LOTE FALHOU]
// ⚙️ [INÍCIO: LIB - IMPORTSTATUS - PRECISA MOSTRAR STATUS]
export function precisaMostrarStatus(status: string | null | undefined): boolean {
  return Boolean(status) && status !== 'completed';
}
// ⚙️ [FIM: LIB - IMPORTSTATUS - PRECISA MOSTRAR STATUS]


// ⚙️ [INÍCIO: LIB - IMPORTSTATUS - ETAPA DO STATUS]
const ETAPAS: Record<ImportJobStage, string> = {
  queued: 'Na fila',
  writing: 'Gravando os lançamentos',
  matching: 'Conciliando as transferências',
  done: 'Concluída',
};

/** Texto da ETAPA atual do lote (`queued`|`writing`|`matching`|`done`) — speed/T2. */
export function etapaDoStatus(stage: ImportJobStage | string | null | undefined): string {
  if (!stage) return ETAPAS.queued;
  return ETAPAS[stage as ImportJobStage] ?? String(stage);
}
// ⚙️ [FIM: LIB - IMPORTSTATUS - ETAPA DO STATUS]


// ⚙️ [INÍCIO: LIB - IMPORTSTATUS - PROGRESSO DO LOTE]
/**
 * Progresso do lote em % (0-100) — speed/T2.
 *
 * `processed / total`; `total` 0 (na fila, ainda sem recibo) fica em 0 — não dá para medir.
 */
export function progressoDoLote(estado: { total?: number; processed?: number }): number {
  const total = Math.max(0, Number(estado.total ?? 0));
  const processados = Math.max(0, Number(estado.processed ?? 0));
  if (total <= 0) return 0;
  return Math.min(100, Math.round((processados / total) * 100));
}
// ⚙️ [FIM: LIB - IMPORTSTATUS - PROGRESSO DO LOTE]
// ⚙️ [FIM: LIB - IMPORTSTATUS]

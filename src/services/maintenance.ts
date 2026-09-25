// 🔄 [INÍCIO: SERVIÇO - MAINTENANCE]
import { api } from './api.ts';
import type { ReprocessarResult } from '../types/index.ts';

/**
 * Manutenção no SERVIDOR (§R5).
 *
 * Reprocessar é uma operação de backend porque mexe no histórico inteiro (pareamento + regras
 * retroativas) e precisa ser atômica: com `preview`, o servidor roda tudo dentro de um savepoint
 * e desfaz — nada muda. O front só apresenta o resultado.
 */
export function reprocessarRequest(workspaceId: string, preview: boolean): Promise<ReprocessarResult> {
  return api.post<ReprocessarResult>('/maintenance/reprocess', { workspaceId, preview });
}
// 🔄 [FIM: SERVIÇO - MAINTENANCE]

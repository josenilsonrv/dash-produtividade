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
// 🔄 [FIM: SERVIÇO - ANALYTICS]

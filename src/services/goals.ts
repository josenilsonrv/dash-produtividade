// 🔄 [INÍCIO: SERVIÇO - GOALS]
import { api } from './api.ts';

// 🔄 [INÍCIO: SERVIÇO - GOALS - LEMBRETES]
/** Resposta de `POST /api/goals/reminders` (avaliação + entrega dos lembretes do dia). */
export interface ResultadoDosLembretes {
  evaluated: number;
  notified: number;
  push: boolean;
}

/**
 * Reavalia as metas do DONO e entrega os lembretes do dia (central + Web Push).
 *
 * Chamado ao abrir a tela de Metas: é o que faz o aviso existir mesmo sem cron configurado.
 * O servidor DEDUPLICA por meta/situação/dia (`notifications.dedupeKey`), então abrir a tela
 * várias vezes não gera aviso repetido.
 */
export function avaliarLembretesDasMetas(): Promise<ResultadoDosLembretes> {
  return api.post<ResultadoDosLembretes>('/goals/reminders');
}
// 🔄 [FIM: SERVIÇO - GOALS - LEMBRETES]
// 🔄 [FIM: SERVIÇO - GOALS]

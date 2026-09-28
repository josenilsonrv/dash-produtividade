// 🔄 [INÍCIO: SERVIÇO - PATRIMONYMOVEMENTS]
import { api } from './api.ts';
import type { MovimentacaoDePatrimonioInput, MovimentacaoDePatrimonioSalva } from '../types/index.ts';

/**
 * MOVIMENTAÇÃO DE PATRIMÔNIO (§Saldo / §22) — a chamada de DOMÍNIO.
 *
 * Usa `POST /api/patrimony/movements` (e **não** o CRUD genérico): o servidor mexe na subcategoria
 * E cria o lançamento vinculado na MESMA transação — só o domínio sabe fazer as duas coisas juntas.
 */

// 🔄 [INÍCIO: SERVIÇO - PATRIMONYMOVEMENTS - REGISTRAR]
export function registrarMovimentacaoDePatrimonio(
  input: MovimentacaoDePatrimonioInput,
): Promise<MovimentacaoDePatrimonioSalva> {
  return api.post<MovimentacaoDePatrimonioSalva>('/patrimony/movements', input);
}
// 🔄 [FIM: SERVIÇO - PATRIMONYMOVEMENTS - REGISTRAR]

/** Desfaz a movimentação: o servidor recompõe a subcategoria e apaga o lançamento vinculado. */
// 🔄 [INÍCIO: SERVIÇO - PATRIMONYMOVEMENTS - EXCLUIR]
export function excluirMovimentacaoDePatrimonio(transactionId: string): Promise<{ ok: boolean }> {
  return api.delete<{ ok: boolean }>(`/patrimony/movements/${encodeURIComponent(transactionId)}`);
}
// 🔄 [FIM: SERVIÇO - PATRIMONYMOVEMENTS - EXCLUIR]
// 🔄 [FIM: SERVIÇO - PATRIMONYMOVEMENTS]

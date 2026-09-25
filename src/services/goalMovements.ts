// 🔄 [INÍCIO: SERVIÇO - GOALMOVEMENTS]
import { api } from './api.ts';
import type { Goal, GoalMovement, GoalMovementInput } from '../types/index.ts';

/** O servidor devolve a movimentação criada e a meta já atualizada. */
// 🔄 [INÍCIO: SERVIÇO - GOALMOVEMENTS - MOVIMENTACAO DE META SALVA]
export interface MovimentacaoDeMetaSalva {
  movement: GoalMovement;
  goal: Goal | null;
}

/**
 * Registra um depósito/retirada do cofrinho.
 *
 * Usa o endpoint DE DOMÍNIO `POST /api/goals/movements` — e **não** o CRUD genérico
 * (`POST /api/goalMovements`), que o backend bloqueia de propósito: a movimentação altera o
 * acumulado da meta E o saldo da conta na MESMA transação, e só o domínio sabe fazer as duas
 * coisas juntas (o CRUD genérico não mexeria no saldo). Era por aqui que o "Depositar" respondia
 * com erro do servidor.
 */
// 🔄 [FIM: SERVIÇO - GOALMOVEMENTS - MOVIMENTACAO DE META SALVA]
// 🔄 [INÍCIO: SERVIÇO - GOALMOVEMENTS - CRIAR MOVIMENTACAO DE META]
export function criarMovimentacaoDeMeta(
  input: GoalMovementInput,
): Promise<MovimentacaoDeMetaSalva> {
  return api.post<MovimentacaoDeMetaSalva>('/goals/movements', {
    goalId: input.goalId,
    type: input.type,
    amount: input.amount,
    ...(input.date ? { date: input.date } : {}),
    ...(input.accountId ? { accountId: input.accountId } : {}),
  });
}

/** Desfaz uma movimentação: o servidor reverte a meta e a conta juntas. */
// 🔄 [FIM: SERVIÇO - GOALMOVEMENTS - CRIAR MOVIMENTACAO DE META]
// 🔄 [INÍCIO: SERVIÇO - GOALMOVEMENTS - EXCLUIR MOVIMENTACAO DE META]
export function excluirMovimentacaoDeMeta(id: string): Promise<{ ok: boolean }> {
  return api.delete<{ ok: boolean }>(`/goals/movements/${encodeURIComponent(id)}`);
}
// 🔄 [FIM: SERVIÇO - GOALMOVEMENTS - EXCLUIR MOVIMENTACAO DE META]
// 🔄 [FIM: SERVIÇO - GOALMOVEMENTS]

// ⚙️ [INÍCIO: LIB - TRANSACTIONACCOUNT]
/**
 * De qual CONTA é um lançamento — a régua única do filtro por conta.
 *
 * Vale as **DUAS pontas**: a conta de **ORIGEM** (`accountId`) e a de **DESTINO** (`toAccountId`).
 * É a MESMA regra do saldo (§47/§F1): numa transferência o valor **sai** da origem e **entra** no
 * destino — então a ponta de destino também é "movimento desta conta".
 *
 * Sem isto, filtrar por uma conta que só **recebe** transferências (o cofrinho/Patrimônio) mostrava
 * a lista vazia em Transações, embora o saldo dela não fosse zero — e Transações divergia do Extrato
 * (que já olhava as duas pontas).
 */
import type { Transaction } from '../types/index.ts';

/** O lançamento pertence a esta conta (origem OU destino)? Sem conta escolhida, tudo pertence. */
// ⚙️ [INÍCIO: LIB - TRANSACTIONACCOUNT - PERTENCE A CONTA]
export function pertenceAConta(
  transaction: Pick<Transaction, 'accountId' | 'toAccountId'>,
  accountId: string,
): boolean {
  if (!accountId) return true;
  return transaction.accountId === accountId || transaction.toAccountId === accountId;
}
// ⚙️ [FIM: LIB - TRANSACTIONACCOUNT - PERTENCE A CONTA]
// ⚙️ [FIM: LIB - TRANSACTIONACCOUNT]

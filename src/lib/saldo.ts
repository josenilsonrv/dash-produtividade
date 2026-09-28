// ⚙️ [INÍCIO: LIB - SALDO]
/**
 * SALDO — o dinheiro que está na CONTA CORRENTE.
 *
 * Definição do produto: "Saldo" é o que está nas contas marcadas como CONTA CORRENTE
 * (`account.type === 'checking'`), ACUMULADO de todos os meses e anos. Poupança, carteira
 * digital, dinheiro e investimento NÃO entram no Saldo — eles compõem o PATRIMÔNIO
 * (`src/lib/patrimony.ts`).
 *
 * Consequência direta: transferir de uma conta corrente para a poupança REDUZ o Saldo — a
 * ponta que saiu é de conta corrente; a que entrou, não.
 *
 * Fonte única: nenhuma tela soma saldo por conta própria; todas chamam daqui.
 */
import type { Account } from '../types/index.ts';

/** Tipo de conta que representa a CONTA CORRENTE (a base do Saldo). */
export const TIPO_CONTA_CORRENTE: Account['type'] = 'checking';

/** Esta conta é uma CONTA CORRENTE (entra no Saldo)? */
// ⚙️ [INÍCIO: LIB - SALDO - EH CONTA CORRENTE]
export function ehContaCorrente(account: Pick<Account, 'type'>): boolean {
  return account.type === TIPO_CONTA_CORRENTE;
}
// ⚙️ [FIM: LIB - SALDO - EH CONTA CORRENTE]

/** As contas correntes do conjunto — a base do Saldo. */
// ⚙️ [INÍCIO: LIB - SALDO - CONTAS CORRENTES]
export function contasCorrentes(accounts: Account[]): Account[] {
  return accounts.filter(ehContaCorrente);
}
// ⚙️ [FIM: LIB - SALDO - CONTAS CORRENTES]

/**
 * SALDO: soma dos saldos das contas correntes (acumulado de todos os meses/anos).
 *
 * O saldo de cada conta JÁ é acumulado — é o que `domain/balances.py::apply_effect` mantém a
 * cada lançamento pago. Aqui só se separa o que é CONTA CORRENTE do que é patrimônio.
 */
// ⚙️ [INÍCIO: LIB - SALDO - SALDO EM CONTAS CORRENTES]
export function saldoEmContasCorrentes(accounts: Account[]): number {
  const total = contasCorrentes(accounts).reduce((soma, account) => soma + account.balance, 0);
  return Math.round(total * 100) / 100;
}
// ⚙️ [FIM: LIB - SALDO - SALDO EM CONTAS CORRENTES]
// ⚙️ [FIM: LIB - SALDO]
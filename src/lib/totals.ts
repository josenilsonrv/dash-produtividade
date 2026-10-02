// ⚙️ [INÍCIO: LIB - TOTALS]
/**
 * Totais de receitas/despesas — CONSUMIDOR da classificação única (`financeRules`, §3).
 *
 * A regra NÃO mora mais aqui: `contaComoReceita`/`contaComoDespesa` vêm de `src/lib/financeRules.ts`
 * e são apenas reexportadas para as telas. Assim não existe uma segunda definição de "o que conta
 * como despesa" para divergir da primeira.
 */
import type { Transaction } from '../types/index.ts';
import {
  contaComoDespesa,
  contaComoReceita,
  creditoSemContrapartida,
  estaNaFatura,
  isPaid,
} from './financeRules.ts';

// Reexportados para as telas que já consumiam daqui (não quebra os importadores).
export { contaComoDespesa, isPaid } from './financeRules.ts';

// ⚙️ [INÍCIO: LIB - TOTALS - TOTALS]
export interface Totals {
  receitas: number;
  despesas: number;
  /** `receitas - despesas`. */
  saldo: number;
}

/**
 * Soma receitas/despesas. Receita só PAGA; despesa por competência (`contaComoDespesa`, §D7);
 * `transfer` não entra em nenhum dos dois (neutra).
 */
// ⚙️ [FIM: LIB - TOTALS - TOTALS]
// ⚙️ [INÍCIO: LIB - TOTALS - MONTH TOTALS]
export function monthTotals(transactions: Transaction[]): Totals {
  let receitas = 0;
  let despesas = 0;
  for (const t of transactions) {
    if (contaComoReceita(t)) receitas += t.amount;
    else if (contaComoDespesa(t)) despesas += t.amount;
  }
  return { receitas, despesas, saldo: receitas - despesas };
}

/** Total de UM tipo (receita/despesa) — para telas que separam por tipo. */
// ⚙️ [FIM: LIB - TOTALS - MONTH TOTALS]
/**
 * Total do CRÉDITO SEM CONTRAPARTIDA (§47): transferência PAGA com a MESMA conta nas duas pontas.
 *
 * É a ÚNICA diferença possível entre `monthTotals(...).receitas` (contrato §3) e a soma dos
 * lançamentos `type === 'income'` que as LISTAS mostram — a lista exibe a transferência como
 * transferência, mas o card do resultado conta a receita (§47: o dinheiro entrou de fora). Sem esta
 * linha as duas telas divergiam sem explicação: foi assim que "Saldo Mercado Pago" virou
 * R$ 6.143,72 de receita invisível no Dashboard e ausente em Recebimentos.
 */
// ⚙️ [INÍCIO: LIB - TOTALS - CREDITOS SEM CONTRAPARTIDA]
export function creditosSemContrapartidaTotal(transactions: Transaction[]): number {
  return transactions
    .filter((t) => isPaid(t) && creditoSemContrapartida(t))
    .reduce((sum, t) => sum + t.amount, 0);
}
// ⚙️ [FIM: LIB - TOTALS - CREDITOS SEM CONTRAPARTIDA]

/** Total de UM tipo (receita/despesa) — para telas que separam por tipo. */
// ⚙️ [INÍCIO: LIB - TOTALS - TOTAL BY TYPE]
export function totalByType(transactions: Transaction[], type: 'income' | 'expense'): number {
  if (type === 'expense') {
    return transactions.filter(contaComoDespesa).reduce((sum, t) => sum + t.amount, 0);
  }
  return transactions.filter(contaComoReceita).reduce((sum, t) => sum + t.amount, 0);
}

/** Total de despesas FIXAS pelo CONTRATO (§3) — base do "Fixas × Variáveis". */
// ⚙️ [FIM: LIB - TOTALS - TOTAL BY TYPE]
// ⚙️ [INÍCIO: LIB - TOTALS - FIXED EXPENSES TOTAL]
export function fixedExpensesTotal(transactions: Transaction[]): number {
  return transactions
    .filter((t) => contaComoDespesa(t) && t.isFixed)
    .reduce((sum, t) => sum + t.amount, 0);
}

/** Maior despesa do conjunto (contrato §3); `0` quando não há despesa. */
// ⚙️ [FIM: LIB - TOTALS - FIXED EXPENSES TOTAL]
// ⚙️ [INÍCIO: LIB - TOTALS - LARGEST EXPENSE]
export function largestExpense(transactions: Transaction[]): number {
  return transactions.reduce((max, t) => (contaComoDespesa(t) ? Math.max(max, t.amount) : max), 0);
}

/** Total de compras no CARTÃO não canceladas — "gastos no cartão" (§3). */
// ⚙️ [FIM: LIB - TOTALS - LARGEST EXPENSE]
// ⚙️ [INÍCIO: LIB - TOTALS - CARD PURCHASES TOTAL]
export function cardPurchasesTotal(transactions: Transaction[]): number {
  return transactions.filter(estaNaFatura).reduce((sum, t) => sum + t.amount, 0);
}

/** Total de UMA categoria pelo CONTRATO (§3) — base do Orçamento (competência da categoria). */
// ⚙️ [FIM: LIB - TOTALS - CARD PURCHASES TOTAL]
// ⚙️ [INÍCIO: LIB - TOTALS - TOTAL BY CATEGORY]
export function totalByCategory(
  transactions: Transaction[],
  categoryId: string,
  type: 'income' | 'expense' = 'expense',
): number {
  return transactions
    .filter((t) => t.categoryId === categoryId)
    .filter((t) => (type === 'income' ? contaComoReceita(t) : contaComoDespesa(t)))
    .reduce((sum, t) => sum + t.amount, 0);
}
// ⚙️ [FIM: LIB - TOTALS - TOTAL BY CATEGORY]
// ⚙️ [FIM: LIB - TOTALS]

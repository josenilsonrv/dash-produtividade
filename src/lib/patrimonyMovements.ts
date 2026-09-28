// ⚙️ [INÍCIO: LIB - PATRIMONYMOVEMENTS]
import type { Transaction } from '../types/index.ts';

/**
 * MOVIMENTAÇÃO DE PATRIMÔNIO no front (§Saldo / §22).
 *
 * Regra pura sobre os lançamentos VINCULADOS (`goalId` / `investmentId` / `patrimonyItemId`):
 *
 * - **aporte/resgate** nascem `transfer` → NEUTROS em receitas/despesas (o dinheiro só mudou de
 *   lugar); só Saldo e Patrimônio se mexem;
 * - **rendimento** nasce `income` → entra em Receitas (ganho real, com a categoria escolhida).
 *
 * Daqui saem o histórico da subcategoria e a linha "Movimentação de patrimônio do mês" do
 * Dashboard — a MESMA definição nos dois lugares (nada de recálculo paralelo).
 */

/** Os três vínculos possíveis. */
// ⚙️ [INÍCIO: LIB - PATRIMONYMOVEMENTS - VINCULO]
export type VinculoDePatrimonio = 'goalId' | 'investmentId' | 'patrimonyItemId';
// ⚙️ [FIM: LIB - PATRIMONYMOVEMENTS - VINCULO]

/** O lançamento é uma movimentação de patrimônio (tem vínculo com uma subcategoria)? */
// ⚙️ [INÍCIO: LIB - PATRIMONYMOVEMENTS - EH MOVIMENTACAO]
export const ehMovimentacaoDePatrimonio = (transaction: Transaction): boolean =>
  Boolean(transaction.goalId || transaction.investmentId || transaction.patrimonyItemId);
// ⚙️ [FIM: LIB - PATRIMONYMOVEMENTS - EH MOVIMENTACAO]

/**
 * Tipo da movimentação derivado do PRÓPRIO lançamento — ele é o registro do que aconteceu.
 *
 * `transfer` com conta de ORIGEM = o dinheiro saiu da conta (aporte); com DESTINO = entrou
 * (resgate). `income` = rendimento.
 */
// ⚙️ [INÍCIO: LIB - PATRIMONYMOVEMENTS - TIPO DA MOVIMENTACAO]
export type TipoDeMovimentacao = 'aporte' | 'resgate' | 'rendimento' | '';

export function tipoDaMovimentacao(transaction: Transaction): TipoDeMovimentacao {
  if (!ehMovimentacaoDePatrimonio(transaction)) return '';
  if (transaction.type === 'income') return 'rendimento';
  if (transaction.type !== 'transfer') return '';
  return transaction.accountId ? 'aporte' : 'resgate';
}
// ⚙️ [FIM: LIB - PATRIMONYMOVEMENTS - TIPO DA MOVIMENTACAO]

/** Lançamentos de UMA subcategoria, do mais recente para o mais antigo. */
// ⚙️ [INÍCIO: LIB - PATRIMONYMOVEMENTS - HISTORICO DA SUBCATEGORIA]
export function historicoDaSubcategoria(
  transactions: Transaction[],
  vinculo: VinculoDePatrimonio,
  alvoId: string,
): Transaction[] {
  return transactions
    .filter((transaction) => transaction[vinculo] === alvoId)
    .sort((a, b) => b.date.localeCompare(a.date));
}
// ⚙️ [FIM: LIB - PATRIMONYMOVEMENTS - HISTORICO DA SUBCATEGORIA]

/** Resumo do mês: quanto se moveu entre a conta e o patrimônio (+ rendimentos). */
// ⚙️ [INÍCIO: LIB - PATRIMONYMOVEMENTS - MOVIMENTACAO DO MES]
export interface MovimentacaoDoMes {
  aportes: number;
  resgates: number;
  /** `aportes - resgates`: quanto do caixa foi para o patrimônio no mês (negativo = voltou). */
  liquido: number;
  /**
   * Rendimentos do mês. NÃO entram no `liquido` (não passaram pelo caixa) e NÃO entram na linha
   * de movimentação do Dashboard: eles já aparecem em RECEITAS (ganho real).
   */
  rendimentos: number;
}

export function movimentacaoPatrimonioDoMes(
  transactions: Transaction[],
  mes: string,
): MovimentacaoDoMes {
  let aportes = 0;
  let resgates = 0;
  let rendimentos = 0;
  for (const transaction of transactions) {
    if (!transaction.date.startsWith(mes)) continue;
    switch (tipoDaMovimentacao(transaction)) {
      case 'aporte':
        aportes += transaction.amount;
        break;
      case 'resgate':
        resgates += transaction.amount;
        break;
      case 'rendimento':
        rendimentos += transaction.amount;
        break;
      default:
        break;
    }
  }
  const arredondar = (valor: number) => Math.round(valor * 100) / 100;
  return {
    aportes: arredondar(aportes),
    resgates: arredondar(resgates),
    liquido: arredondar(aportes - resgates),
    rendimentos: arredondar(rendimentos),
  };
}
// ⚙️ [FIM: LIB - PATRIMONYMOVEMENTS - MOVIMENTACAO DO MES]
// ⚙️ [FIM: LIB - PATRIMONYMOVEMENTS]

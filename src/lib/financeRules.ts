// ⚙️ [INÍCIO: LIB - FINANCERULES]
/**
 * FONTE ÚNICA da CLASSIFICAÇÃO de um lançamento (contrato §3).
 *
 * Um lançamento é classificado por uma FUNÇÃO PURA de `{type, status, cardId}`. Nenhum módulo de
 * cálculo — e nenhuma tela — redefine essa regra: todos chamam daqui. Antes cada arquivo repetia
 * o filtro à mão (`isPaid`, `=== 'paid' || cardId`, `!= cancelled`), e os totais divergiam entre
 * telas.
 *
 * As quatro dimensões do contrato, por lançamento:
 * - **Resultado**  → `contaComoReceita` / `contaComoDespesa` (e o mês, em `mesDeCompetencia`);
 * - **Caixa**      → `efeitoNoCaixa` (a conta só muda com o que está PAGO e sem cartão);
 * - **Fatura**     → `estaNaFatura` (compra de cartão não cancelada);
 * - **Parcela**    → `parcelaQuitada` (pelo ciclo/fatura, não pelo `status` do provedor).
 *
 * Regras de ouro (não rediscutir):
 * - Compra no CARTÃO **nunca** movimenta a conta: o dinheiro sai UMA vez, no pagamento da fatura
 *   (§D2). Por isso `efeitoNoCaixa` devolve `0` para `cardId`.
 * - Despesa de cartão entra no RESULTADO pela **competência** (data da compra), independente do
 *   `status` — o `status` é a situação no provedor (§D1=A / D7).
 * - `cancelled` não entra em nada.
 * - Despesa/receita pendente **sem** cartão é **previsto** (contas a pagar/receber), nunca realizado.
 * - Antecipação redefine a competência/ciclo da parcela para o ciclo em que a quitação aconteceu
 *   (Modelo 1 do plano): por isso a competência segue sempre `t.date`.
 */
import type { Transaction } from '../types/index.ts';

/** Lançamento já PAGO — a definição única de "aconteceu" (§M5). */
// ⚙️ [INÍCIO: LIB - FINANCERULES - IS PAID]
export function isPaid(transaction: Transaction): boolean {
  return transaction.status === 'paid';
}

/** Lançamento que ainda não aconteceu (`pending`/`overdue`). */
// ⚙️ [FIM: LIB - FINANCERULES - IS PAID]
// ⚙️ [INÍCIO: LIB - FINANCERULES - IS EXPECTED]
export function isExpected(transaction: Transaction): boolean {
  return transaction.status === 'pending' || transaction.status === 'overdue';
}

/** Entra como RECEITA no resultado: `income` pago (cancelado nunca). */
// ⚙️ [FIM: LIB - FINANCERULES - IS EXPECTED]
// ⚙️ [INÍCIO: LIB - FINANCERULES - CONTA COMO RECEITA]
export function contaComoReceita(transaction: Transaction): boolean {
  return transaction.type === 'income' && isPaid(transaction);
}

/**
 * Entra como DESPESA no resultado: `expense` pago **ou** compra no cartão (competência, §D7).
 *
 * A compra de cartão entra mesmo `pending`: ela é despesa do mês da compra. `cancelled` fica de
 * fora — nem a compra de cartão cancelada é despesa (§3).
 */
// ⚙️ [FIM: LIB - FINANCERULES - CONTA COMO RECEITA]
// ⚙️ [INÍCIO: LIB - FINANCERULES - CONTA COMO DESPESA]
export function contaComoDespesa(transaction: Transaction): boolean {
  if (transaction.type !== 'expense' || transaction.status === 'cancelled') return false;
  return isPaid(transaction) || Boolean(transaction.cardId);
}

/**
 * Quanto o lançamento move o CAIXA (a conta) — `0` quando não move.
 *
 * Só o PAGO e SEM cartão move; `transfer` não altera o total (o dinheiro troca de conta). Espelho
 * de `domain/balances.py::apply_effect`.
 */
// ⚙️ [FIM: LIB - FINANCERULES - CONTA COMO DESPESA]
// ⚙️ [INÍCIO: LIB - FINANCERULES - EFEITO NO CAIXA]
export function efeitoNoCaixa(transaction: Transaction): number {
  if (!isPaid(transaction) || transaction.cardId) return 0;
  if (transaction.type === 'income') return transaction.amount;
  if (transaction.type === 'expense') return -transaction.amount;
  /*
   * Origem e DESTINO na MESMA conta (§47): vale a ponta de DESTINO — o valor entra na conta e
   * nada é debitado dela (a outra ponta não é uma conta do app). Mesma regra de
   * `domain/balances.py::apply_effect`.
   */
  if (transaction.type === 'transfer' && transaction.accountId && transaction.accountId === transaction.toAccountId) {
    return transaction.amount;
  }
  return 0;
}

/**
 * PREVISTO: pendente/atrasado SEM cartão e que não seja transferência (§M5).
 *
 * A transferência pendente é neutra, e a compra de cartão pendente já é DESPESA por competência —
 * o previsto de caixa é a FUTURA fatura, não a compra.
 */
// ⚙️ [FIM: LIB - FINANCERULES - EFEITO NO CAIXA]
// ⚙️ [INÍCIO: LIB - FINANCERULES - E PREVISTO]
export function ePrevisto(transaction: Transaction): boolean {
  if (transaction.type === 'transfer') return false;
  return isExpected(transaction) && !transaction.cardId;
}

/** Compra de CARTÃO não cancelada: entra na fatura do ciclo da data da compra. */
// ⚙️ [FIM: LIB - FINANCERULES - E PREVISTO]
// ⚙️ [INÍCIO: LIB - FINANCERULES - ESTA NA FATURA]
export function estaNaFatura(transaction: Transaction): boolean {
  return transaction.type === 'expense' && Boolean(transaction.cardId) && transaction.status !== 'cancelled';
}

/** Mês de competência do lançamento (`YYYY-MM`) — a data da compra/quitação. */
// ⚙️ [FIM: LIB - FINANCERULES - ESTA NA FATURA]
// ⚙️ [INÍCIO: LIB - FINANCERULES - MES DE COMPETENCIA]
export function mesDeCompetencia(transaction: Transaction): string {
  return transaction.date.slice(0, 7);
}

/**
 * A parcela está QUITADA?
 *
 * - Compra de cartão: quitada quando o CICLO dela foi pago (`cicloPago` vem do
 *   `CardStatementPayment` do ciclo — §D1=A). O `status` do provedor **não** define isso.
 * - Sem cartão: quitada quando está paga (`status === 'paid'`).
 * - Cancelada nunca está quitada.
 *
 * A antecipação (Modelo 1) traz a parcela para o ciclo da quitação: o `cicloPago` é o do ciclo em
 * que a parcela passou a estar, então ela conta normalmente como quitada NAQUELE ciclo.
 */
// ⚙️ [FIM: LIB - FINANCERULES - MES DE COMPETENCIA]
// ⚙️ [INÍCIO: LIB - FINANCERULES - PARCELA QUITADA]
export function parcelaQuitada(transaction: Transaction, cicloPago: boolean): boolean {
  if (transaction.status === 'cancelled') return false;
  if (transaction.cardId) return cicloPago;
  return isPaid(transaction);
}
// ⚙️ [FIM: LIB - FINANCERULES - PARCELA QUITADA]
// ⚙️ [FIM: LIB - FINANCERULES]

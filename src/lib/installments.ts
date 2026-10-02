// ⚙️ [INÍCIO: LIB - INSTALLMENTS]
import type { CardStatementPayment, CreditCard, Transaction } from '../types/index.ts';
import { classificacaoDoLancamento, parcelaQuitada } from './financeRules.ts';
import type { Classificacao } from './financeRules.ts';
import { cycleForMonth, referenceMonthForDate } from './creditCardStatements.ts';
import { addMonthsISO } from './recurrence.ts';
import { todayISO } from './format.ts';

// ⚙️ [INÍCIO: LIB - INSTALLMENTS - ESTA CANCELADA]
/** A parcela foi CANCELADA? O dono do literal `cancelled` é a LIB (as telas usam este helper). */
export const estaCancelada = (transaction: Transaction): boolean =>
  transaction.status === 'cancelled';
// ⚙️ [FIM: LIB - INSTALLMENTS - ESTA CANCELADA]


/**
 * FONTE ÚNICA dos parcelamentos.
 *
 * Um parcelamento é um conjunto de lançamentos com o mesmo `installmentGroup` (contrato do
 * `Transaction`: `installmentGroup` / `installmentNumber` / `installmentTotal`). Quem cria
 * esses lançamentos é a importação (arquivo, Open Finance, Mercado Pago — que fatia a compra
 * em N parcelas) e o app reproduz aqui o mesmo agrupamento em todo lugar: a tela de
 * Parcelamentos e os indicadores do Dashboard não podem ter duas contas diferentes.
 */

// ⚙️ [INÍCIO: LIB - INSTALLMENTS - INSTALLMENT GROUP]
export interface InstallmentGroup {
  id: string;
  title: string;
  total: number;
  paid: number;
  cancelled: number;
  /** Valor da parcela (a primeira parcela do grupo define o valor mensal). */
  monthly: number;
  paidAmount: number;
  /** Soma das parcelas ainda em ABERTO (nem pagas nem canceladas) = saldo devedor. */
  remaining: number;
  items: Transaction[];
  /** Parcelas em aberto (nem pagas nem canceladas) — alvo de antecipar/editar/cancelar. */
  openItems: Transaction[];
}

/** Contexto de CARTÃO: sem os cartões/pagamentos não há como saber se o ciclo foi quitado. */
// ⚙️ [FIM: LIB - INSTALLMENTS - INSTALLMENT GROUP]
// ⚙️ [INÍCIO: LIB - INSTALLMENTS - INSTALLMENT CONTEXT]
export interface InstallmentContext {
  cards?: CreditCard[];
  payments?: CardStatementPayment[];
}

/**
 * A parcela está QUITADA? (contrato §3 + §D1=A)
 *
 * - Cartão: pelo CICLO da parcela — quitada quando existe `CardStatementPayment` do ciclo
 *   (`referenceMonthForDate` + `closingDay` do cartão). O `status` do provedor NÃO define isso.
 * - Sem cartão: pelo `status` (`parcelaQuitada`).
 *
 * Sem o cartão no contexto a parcela fica ABERTA (não há ciclo a consultar) — por isso as telas
 * passam `cards` + `payments`.
 *
 * Antecipação (Modelo 1): a parcela antecipada passa a estar no ciclo da quitação, então é este
 * mesmo cálculo que a considera quitada NAQUELE ciclo.
 */
// ⚙️ [FIM: LIB - INSTALLMENTS - INSTALLMENT CONTEXT]
// ⚙️ [INÍCIO: LIB - INSTALLMENTS - PARCELA QUITADA NO CICLO]
export function parcelaQuitadaNoCiclo(t: Transaction, context: InstallmentContext): boolean {
  if (!t.cardId) return parcelaQuitada(t, false);
  const card = context.cards?.find((c) => c.id === t.cardId);
  if (!card) return parcelaQuitada(t, false);
  const ref = referenceMonthForDate(t.date, card.closingDay);
  const cicloPago = (context.payments ?? []).some(
    (p) => p.cardId === t.cardId && p.referenceMonth === ref,
  );
  return parcelaQuitada(t, cicloPago);
}

/** Agrupa por `installmentGroup`, do maior saldo devedor para o menor. */
// ⚙️ [FIM: LIB - INSTALLMENTS - PARCELA QUITADA NO CICLO]
// ⚙️ [INÍCIO: LIB - INSTALLMENTS - BUILD INSTALLMENT GROUPS]
export function buildInstallmentGroups(
  transactions: Transaction[],
  context: InstallmentContext = {},
): InstallmentGroup[] {
  const map = new Map<string, Transaction[]>();

  transactions
    .filter((t) => !!t.installmentGroup)
    .forEach((t) => {
      const key = t.installmentGroup!;
      map.set(key, [...(map.get(key) ?? []), t]);
    });

  return Array.from(map.entries())
    .map(([id, items]) => {
      const sorted = [...items].sort((a, b) => (a.installmentNumber ?? 0) - (b.installmentNumber ?? 0));
      const first = sorted[0];
      const total = first?.installmentTotal ?? sorted.length;
      const paidItems = sorted.filter((i) => parcelaQuitadaNoCiclo(i, context));
      const cancelledItems = sorted.filter((i) => i.status === 'cancelled');
      const openItems = sorted.filter((i) => i.status !== 'cancelled' && !parcelaQuitadaNoCiclo(i, context));
      const monthly = first?.amount ?? 0;
      return {
        id,
        title: (first?.description ?? 'Parcelamento').replace(/\s*-\s*Parcela.*$/i, ''),
        total,
        paid: paidItems.length,
        cancelled: cancelledItems.length,
        monthly,
        paidAmount: paidItems.reduce((s, i) => s + i.amount, 0),
        remaining: openItems.reduce((s, i) => s + i.amount, 0),
        items: sorted,
        openItems,
      };
    })
    .sort((a, b) => b.remaining - a.remaining);
}

/**
 * Saldo devedor de todos os parcelamentos — o "Parcelamentos Futuros" do Dashboard.
 *
 * É a soma das parcelas EM ABERTO (nenhum valor fixo, nenhuma média): com tudo quitado ou
 * sem nenhum parcelamento o resultado é `0`.
 */
// ⚙️ [FIM: LIB - INSTALLMENTS - BUILD INSTALLMENT GROUPS]
// ⚙️ [INÍCIO: LIB - INSTALLMENTS - INSTALLMENTS REMAINING]
export function installmentsRemaining(
  transactions: Transaction[],
  context: InstallmentContext = {},
): number {
  return buildInstallmentGroups(transactions, context).reduce((soma, grupo) => soma + grupo.remaining, 0);
}

/**
 * Comprometimento mensal dos parcelamentos ainda ativos (soma do valor da parcela de cada
 * grupo com parcela em aberto).
 */
// ⚙️ [FIM: LIB - INSTALLMENTS - INSTALLMENTS REMAINING]
// ⚙️ [INÍCIO: LIB - INSTALLMENTS - INSTALLMENTS MONTHLY COMMITTED]
export function installmentsMonthlyCommitted(
  transactions: Transaction[],
  context: InstallmentContext = {},
): number {
  return buildInstallmentGroups(transactions, context)
    .filter((grupo) => grupo.remaining > 0)
    .reduce((soma, grupo) => soma + grupo.monthly, 0);
}
// ⚙️ [FIM: LIB - INSTALLMENTS - INSTALLMENTS MONTHLY COMMITTED]
// ⚙️ [INÍCIO: LIB - INSTALLMENTS - DIVIDIR EM PARCELAS]
/** Teto de parcelas do lançamento manual — o MESMO do domínio (`installments.LIMITE_DE_PARCELAS`). */
export const LIMITE_DE_PARCELAS = 48;

export interface ParcelaCalculada {
  numero: number;
  total: number;
  valor: number;
  data: string;
}

/** Arredonda para centavos (mesma precisão do servidor). */
const centavos = (valor: number): number => Math.round(valor * 100) / 100;

/**
 * Divide um valor em `total` parcelas mês a mês — ESPELHO de
 * `backend/app/domain/installments.py::dividir_em_parcelas`.
 *
 * A CONTA é do servidor (fonte única); aqui é só para a **PRÉVIA** da tela ("12x de R$ 208,34"). A
 * soma é sempre o total: a ÚLTIMA parcela absorve a diferença de arredondamento.
 */
export function dividirEmParcelas(
  valorTotal: number,
  total: number,
  dataBase: string,
): ParcelaCalculada[] {
  if (total <= 1 || !dataBase || valorTotal <= 0) return [];

  const porParcela = centavos(valorTotal / total);
  const parcelas: ParcelaCalculada[] = [];
  let acumulado = 0;

  for (let numero = 1; numero <= total; numero += 1) {
    const valor = numero === total ? centavos(valorTotal - acumulado) : porParcela;
    acumulado = centavos(acumulado + valor);
    parcelas.push({ numero, total, valor, data: addMonthsISO(dataBase, numero - 1) });
  }
  return parcelas;
}
// ⚙️ [FIM: LIB - INSTALLMENTS - DIVIDIR EM PARCELAS]
// ⚙️ [INÍCIO: LIB - INSTALLMENTS - CLASSIFICACAO NO CICLO]
/**
 * Classificação do LANÇAMENTO com o contexto do CARTÃO (§C-status): a compra não tem vida própria —
 * ela herda a situação da FATURA do ciclo dela, igual à parcela (`parcelaQuitadaNoCiclo`, §D1=A).
 *
 * - ciclo com `CardStatementPayment` → `paga` (o registro do ciclo é quem quita);
 * - passou do vencimento sem pagamento → `atrasada`;
 * - senão → `pendente` (uma COMPRA nunca está "aberta": nada foi pago ainda);
 * - sem cartão (ou cartão desconhecido) → a regra do `status` (`classificacaoDoLancamento`).
 *
 * Só depende de `cards` + `payments` — as telas paginadas (Transações) NÃO precisam do histórico
 * inteiro do cartão para dizer a situação da linha.
 */
export function classificacaoNoCiclo(t: Transaction, context: InstallmentContext): Classificacao {
  // Cancelada vence TUDO — inclusive o ciclo pago (mesma ordem de `classificacaoDoLancamento`).
  if (t.status === 'cancelled') return 'cancelada';
  if (!t.cardId) return classificacaoDoLancamento(t);
  const card = context.cards?.find((c) => c.id === t.cardId);
  if (!card) return classificacaoDoLancamento(t);

  const referencia = referenceMonthForDate(t.date, card.closingDay);
  const cicloPago = (context.payments ?? []).some(
    (p) => p.cardId === t.cardId && p.referenceMonth === referencia,
  );
  if (cicloPago) return 'paga';

  const ciclo = cycleForMonth(referencia, card.closingDay, card.dueDay);
  return todayISO() > ciclo.dueDate ? 'atrasada' : 'pendente';
}
// ⚙️ [FIM: LIB - INSTALLMENTS - CLASSIFICACAO NO CICLO]
// ⚙️ [FIM: LIB - INSTALLMENTS]

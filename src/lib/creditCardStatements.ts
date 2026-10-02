// ⚙️ [INÍCIO: LIB - CREDITCARDSTATEMENTS]
import type { CardStatementPayment, CreditCard, Transaction } from '../types/index.ts';
import { todayISO } from './format.ts';
import { classificacaoDaFatura } from './financeRules.ts';
import type { ClassificacaoDaFatura } from './financeRules.ts';

/**
 * Motor de FATURAS de cartão de crédito.
 *
 * A fatura é um CICLO de fechamento (dia de fechamento → dia de vencimento), e não o
 * mês calendário. Tudo aqui é DERIVADO das transações do cartão — não existe cópia
 * do valor da fatura em outro lugar (uma fonte de verdade).
 */

// ⚙️ [INÍCIO: LIB - CREDITCARDSTATEMENTS - STATEMENT CYCLE]
export interface StatementCycle {
  /** Mês de referência no formato `YYYY-MM` (mês em que a fatura fecha). */
  referenceMonth: string;
  /** Primeiro dia do ciclo (dia seguinte ao fechamento anterior). */
  periodStart: string;
  /** Data de fechamento. */
  closingDate: string;
  /** Data de vencimento. */
  dueDate: string;
}
// ⚙️ [FIM: LIB - CREDITCARDSTATEMENTS - STATEMENT CYCLE]

// ⚙️ [INÍCIO: LIB - CREDITCARDSTATEMENTS - STATEMENT STATUS]
/** A fatura usa 4 das 5 classificações únicas (§C-status) — nunca é `cancelada`. */
export type StatementStatus = ClassificacaoDaFatura;
// ⚙️ [FIM: LIB - CREDITCARDSTATEMENTS - STATEMENT STATUS]

// ⚙️ [INÍCIO: LIB - CREDITCARDSTATEMENTS - CARD STATEMENT]
export interface CardStatement extends StatementCycle {
  cardId: string;
  /** Rótulo legível (ex.: "Setembro 2026"). */
  label: string;
  purchases: Transaction[];
  total: number;
  paidAmount: number;
  openAmount: number;
  status: StatementStatus;
  /** Dias corridos de atraso — `0` fora do estado `atrasada` (§C-status). */
  daysOverdue: number;
}

const pad = (n: number): string => String(n).padStart(2, '0');
const toISO = (y: number, m: number, d: number): string => `${y}-${pad(m)}-${pad(d)}`;
const daysInMonth = (y: number, m: number): number => new Date(y, m, 0).getDate();
const clampDay = (y: number, m: number, day: number): number =>
  Math.min(Math.max(day, 1), daysInMonth(y, m));

/** Soma (ou subtrai) dias a uma data `YYYY-MM-DD` sem depender de fuso horário. */
export const addDays = (iso: string, days: number): string => {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(y, m - 1, d + days);
  return toISO(date.getFullYear(), date.getMonth() + 1, date.getDate());
};

/** Dias inteiros entre duas datas ISO (negativo quando `end` é anterior a `start`). */
const daysBetween = (start: string, end: string): number => {
  const [y1, m1, d1] = start.split('-').map(Number);
  const [y2, m2, d2] = end.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
};

const MONTHS = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

export const statementLabel = (referenceMonth: string): string => {
  const [y, m] = referenceMonth.split('-').map(Number);
  return `${MONTHS[m - 1]} ${y}`;
};

/** Ciclo de fatura a partir do MÊS de referência. */
// ⚙️ [FIM: LIB - CREDITCARDSTATEMENTS - CARD STATEMENT]
// ⚙️ [INÍCIO: LIB - CREDITCARDSTATEMENTS - CYCLE FOR MONTH]
export function cycleForMonth(referenceMonth: string, closingDay: number, dueDay: number): StatementCycle {
  const [y, m] = referenceMonth.split('-').map(Number);
  const closingDate = toISO(y, m, clampDay(y, m, closingDay));

  let prevMonth = m - 1;
  let prevYear = y;
  if (prevMonth < 1) {
    prevMonth = 12;
    prevYear -= 1;
  }
  const periodStart = addDays(toISO(prevYear, prevMonth, clampDay(prevYear, prevMonth, closingDay)), 1);

  let dueMonth = m;
  let dueYear = y;
  if (dueDay <= closingDay) {
    dueMonth += 1;
    if (dueMonth > 12) {
      dueMonth = 1;
      dueYear += 1;
    }
  }
  const dueDate = toISO(dueYear, dueMonth, clampDay(dueYear, dueMonth, dueDay));

  return { referenceMonth, periodStart, closingDate, dueDate };
}

/** Mês de referência da fatura em que uma compra cai. */
// ⚙️ [FIM: LIB - CREDITCARDSTATEMENTS - CYCLE FOR MONTH]
// ⚙️ [INÍCIO: LIB - CREDITCARDSTATEMENTS - REFERENCE MONTH FOR DATE]
export function referenceMonthForDate(date: string, closingDay: number): string {
  const [y, m, d] = date.split('-').map(Number);
  let year = y;
  let month = m;
  if (d > closingDay) {
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return `${year}-${pad(month)}`;
}

/**
 * Compras do cartão (despesas lançadas naquele cartão).
 *
 * Compras CANCELADAS ficam de fora — mesma regra de `card_purchases` em
 * `backend/app/domain/statements.py`. Sem isso, uma compra cancelada inflava o total da
 * fatura aqui e não no servidor (divergência encontrada ao escrever os testes de paridade).
 */
export const cardPurchases = (cardId: string, transactions: Transaction[]): Transaction[] =>
  transactions.filter((t) => t.cardId === cardId && t.type === 'expense' && t.status !== 'cancelled');

/**
 * Limite ocupado: compras dos ciclos SEM pagamento registrado (§D1=A/§11.3).
 *
 * Derivado do `CardStatementPayment` do ciclo — NÃO do `status` da compra. Uma compra que veio
 * `paid` do provedor não quita a fatura; um ciclo pago zera o em aberto e um ciclo sem pagamento
 * entra pelo total. Assim o cartão do Open Finance mostra limite usado e passivo reais.
 */
export const openCardAmount = (
  card: CreditCard,
  transactions: Transaction[],
  payments: CardStatementPayment[] = [],
): number => {
  const pagos = new Set(
    payments.filter((p) => p.cardId === card.id).map((p) => p.referenceMonth),
  );
  return cardPurchases(card.id, transactions)
    .filter((t) => !pagos.has(referenceMonthForDate(t.date, card.closingDay)))
    .reduce((sum, t) => sum + t.amount, 0);
};

/** Pagamento do ciclo informado (ou `undefined` se o ciclo ainda não foi pago). */
const paymentFor = (
  payments: CardStatementPayment[] | undefined,
  cardId: string,
  referenceMonth: string,
): CardStatementPayment | undefined =>
  payments?.find((p) => p.cardId === cardId && p.referenceMonth === referenceMonth);

/**
 * Monta uma fatura a partir do ciclo e das compras que caem nele.
 *
 * `payment` é o `CardStatementPayment` do ciclo (quando existe). §D1=A: a quitação vem DESSE
 * registro, nunca do `status` da compra — uma compra `POSTED`/`paid` do provedor não pode fazer
 * a fatura parecer paga.
 */
// ⚙️ [FIM: LIB - CREDITCARDSTATEMENTS - REFERENCE MONTH FOR DATE]
// ⚙️ [INÍCIO: LIB - CREDITCARDSTATEMENTS - BUILD STATEMENT]
function buildStatement(
  card: CreditCard,
  referenceMonth: string,
  purchases: Transaction[],
  payment?: CardStatementPayment,
): CardStatement {
  const cycle = cycleForMonth(referenceMonth, card.closingDay, card.dueDay);
  const total = purchases.reduce((sum, t) => sum + t.amount, 0);
  const paidAmount = payment ? Math.min(total, payment.amount) : 0;
  const openAmount = total - paidAmount;
  const today = todayISO();

  // CLASSIFICAÇÃO ÚNICA (`aberta`/`pendente`/`atrasada`/`paga`) — a MESMA regra do servidor
  // (`domain/finance_rules.py::classificacao_da_fatura`). "Fechada" deixou de existir como rótulo
  // próprio: ciclo fechado e não pago é "pendente".
  const status: StatementStatus = classificacaoDaFatura({
    total,
    openAmount,
    closingDate: cycle.closingDate,
    dueDate: cycle.dueDate,
    hoje: today,
  });

  return {
    ...cycle,
    cardId: card.id,
    label: statementLabel(referenceMonth),
    purchases: [...purchases].sort((a, b) => a.date.localeCompare(b.date)),
    total,
    paidAmount,
    openAmount,
    status,
    // DIAS EM ATRASO (`0` fora do estado `atrasada`) — A MESMA regra do servidor
    // (`domain/statements.py::build_statement`).
    daysOverdue: status === 'atrasada' ? Math.max(0, daysBetween(cycle.dueDate, today)) : 0,
  };
}

/** Desloca um mês de referência `YYYY-MM` em `delta` meses. */
// ⚙️ [FIM: LIB - CREDITCARDSTATEMENTS - BUILD STATEMENT]
// ⚙️ [INÍCIO: LIB - CREDITCARDSTATEMENTS - SHIFT MONTH]
export function shiftMonth(referenceMonth: string, delta: number): string {
  const [y, m] = referenceMonth.split('-').map(Number);
  const total = y * 12 + (m - 1) + delta;
  return `${Math.floor(total / 12)}-${pad((total % 12) + 1)}`;
}

/**
 * Faturas do cartão (passadas, atual e próximas), da mais antiga para a mais recente.
 * Meses sem compras aparecem com total zero para dar contexto às "Próximas faturas".
 */
// ⚙️ [FIM: LIB - CREDITCARDSTATEMENTS - SHIFT MONTH]
// ⚙️ [INÍCIO: LIB - CREDITCARDSTATEMENTS - STATEMENTS FOR CARD]
export function statementsForCard(
  card: CreditCard,
  transactions: Transaction[],
  payments: CardStatementPayment[] = [],
): CardStatement[] {
  const purchases = cardPurchases(card.id, transactions);
  const byMonth = new Map<string, Transaction[]>();
  purchases.forEach((t) => {
    const ref = referenceMonthForDate(t.date, card.closingDay);
    byMonth.set(ref, [...(byMonth.get(ref) ?? []), t]);
  });

  const currentRef = referenceMonthForDate(todayISO(), card.closingDay);
  const minRef = shiftMonth(currentRef, -12);
  const months = [...new Set([...byMonth.keys(), currentRef])]
    .filter((ref) => ref >= minRef)
    .sort();

  const [y0, m0] = months[0].split('-').map(Number);
  const [y1, m1] = months[months.length - 1].split('-').map(Number);

  const all: string[] = [];
  let y = y0;
  let m = m0;
  while (y < y1 || (y === y1 && m <= m1)) {
    all.push(`${y}-${pad(m)}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }

  return all.map((ref) => buildStatement(card, ref, byMonth.get(ref) ?? [], paymentFor(payments, card.id, ref)));
}

/** Fatura do ciclo atual (a que o usuário precisa acompanhar agora). */
// ⚙️ [FIM: LIB - CREDITCARDSTATEMENTS - STATEMENTS FOR CARD]
// ⚙️ [INÍCIO: LIB - CREDITCARDSTATEMENTS - CURRENT STATEMENT FOR CARD]
export function currentStatementForCard(
  card: CreditCard,
  transactions: Transaction[],
  payments: CardStatementPayment[] = [],
): CardStatement {
  const ref = referenceMonthForDate(todayISO(), card.closingDay);
  const purchases = cardPurchases(card.id, transactions).filter(
    (t) => referenceMonthForDate(t.date, card.closingDay) === ref,
  );
  return buildStatement(card, ref, purchases, paymentFor(payments, card.id, ref));
}

/** Faturas futuras (a partir do próximo ciclo). */
// ⚙️ [FIM: LIB - CREDITCARDSTATEMENTS - CURRENT STATEMENT FOR CARD]
// ⚙️ [INÍCIO: LIB - CREDITCARDSTATEMENTS - FUTURE STATEMENTS FOR CARD]
export function futureStatementsForCard(
  card: CreditCard,
  transactions: Transaction[],
  payments: CardStatementPayment[] = [],
): CardStatement[] {
  const currentRef = referenceMonthForDate(todayISO(), card.closingDay);
  return statementsForCard(card, transactions, payments).filter((s) => s.referenceMonth > currentRef);
}
// ⚙️ [FIM: LIB - CREDITCARDSTATEMENTS - FUTURE STATEMENTS FOR CARD]

// ⚙️ [FIM: LIB - CREDITCARDSTATEMENTS]

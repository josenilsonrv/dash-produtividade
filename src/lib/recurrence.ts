// ⚙️ [INÍCIO: LIB - RECURRENCE]
import type { RecurrenceFrequency, RecurrenceRule } from '../types/index.ts';
import { todayISO } from './format.ts';

/**
 * Motor de RECORRÊNCIA (§15).
 *
 * A geração é IDEMPOTENTE: cada ocorrência tem uma chave determinística
 * (`ruleId:data`) e nunca é criada duas vezes, mesmo rodando o motor repetidas vezes.
 */

export const RECURRENCE_LABEL: Record<RecurrenceFrequency, string> = {
  weekly: 'Semanal',
  biweekly: 'Quinzenal',
  monthly: 'Mensal',
  quarterly: 'Trimestral',
  semiannual: 'Semestral',
  annual: 'Anual',
  custom: 'Personalizado',
};

const pad = (n: number): string => String(n).padStart(2, '0');
const toISO = (y: number, m: number, d: number): string => `${y}-${pad(m)}-${pad(d)}`;
const daysInMonth = (y: number, m: number): number => new Date(y, m, 0).getDate();
const clampDay = (y: number, m: number, day: number): number => Math.min(Math.max(day, 1), daysInMonth(y, m));

/** Soma dias a uma data `YYYY-MM-DD`. */
export const addDaysISO = (iso: string, days: number): string => {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d + days);
  return toISO(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
};

/** Soma meses preservando o dia (ou o `preferredDay`, com ajuste de fim de mês). */
export const addMonthsISO = (iso: string, months: number, preferredDay?: number): string => {
  const [y, m, d] = iso.split('-').map(Number);
  const total = y * 12 + (m - 1) + months;
  const year = Math.floor(total / 12);
  const month = (total % 12) + 1;
  return toISO(year, month, clampDay(year, month, preferredDay ?? d));
};

/** Próxima data APÓS `fromDate`, conforme a frequência da regra. */
// ⚙️ [INÍCIO: LIB - RECURRENCE - NEXT OCCURRENCE DATE]
export function nextOccurrenceDate(rule: RecurrenceRule, fromDate: string): string {
  switch (rule.frequency) {
    case 'weekly':
      return addDaysISO(fromDate, 7);
    case 'biweekly':
      return addDaysISO(fromDate, 14);
    case 'quarterly':
      return addMonthsISO(fromDate, 3, rule.dueDay);
    case 'semiannual':
      return addMonthsISO(fromDate, 6, rule.dueDay);
    case 'annual':
      return addMonthsISO(fromDate, 12, rule.dueDay);
    case 'custom':
      return addDaysISO(fromDate, Math.max(rule.intervalDays ?? 30, 1));
    case 'monthly':
    default:
      return addMonthsISO(fromDate, 1, rule.dueDay);
  }
}

/** Próxima data da regra a partir de `from` (a primeira ocorrência ainda por vir). */
// ⚙️ [FIM: LIB - RECURRENCE - NEXT OCCURRENCE DATE]
// ⚙️ [INÍCIO: LIB - RECURRENCE - NEXT DUE DATE]
export function nextDueDate(rule: RecurrenceRule, from: string = todayISO()): string | null {
  let cursor = rule.startDate;
  let guard = 0;
  while (cursor < from && guard < 400) {
    cursor = nextOccurrenceDate(rule, cursor);
    guard += 1;
  }
  if (rule.endDate && cursor > rule.endDate) return null;
  return cursor;
}

/** Equivalente mensal aproximado (para medir o comprometimento da regra). */
// ⚙️ [FIM: LIB - RECURRENCE - NEXT DUE DATE]
// ⚙️ [INÍCIO: LIB - RECURRENCE - MONTHLY EQUIVALENT]
export function monthlyEquivalent(rule: RecurrenceRule): number {
  const amount = rule.template.amount;
  switch (rule.frequency) {
    case 'weekly':
      return (amount * 52) / 12;
    case 'biweekly':
      return (amount * 26) / 12;
    case 'quarterly':
      return amount / 3;
    case 'semiannual':
      return amount / 6;
    case 'annual':
      return amount / 12;
    case 'custom':
      return (amount * 30) / Math.max(rule.intervalDays ?? 30, 1);
    case 'monthly':
    default:
      return amount;
  }
}

/*
 * A geração de ocorrências (e a conversão em lançamento) NÃO fica mais aqui.
 *
 * `pendingOccurrences` e `occurrenceToTransaction` foram removidas: a regra vive no
 * servidor (`backend/app/domain/recurrence.py`, exposta em `POST /api/recurrences/run`).
 * Manter uma segunda cópia no cliente permitiria gerar a mesma ocorrência duas vezes.
 *
 * O que permanece neste módulo é o que a UI ainda usa: rótulos, próxima data e
 * equivalente mensal de uma regra.
 */
// ⚙️ [FIM: LIB - RECURRENCE - MONTHLY EQUIVALENT]
// ⚙️ [FIM: LIB - RECURRENCE]

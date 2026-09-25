// ⚙️ [INÍCIO: LIB - RECURRENCE]
import { describe, expect, it } from 'vitest';
import {
  RECURRENCE_LABEL,
  addDaysISO,
  addMonthsISO,
  monthlyEquivalent,
  nextDueDate,
  nextOccurrenceDate,
} from './recurrence.ts';
import type { RecurrenceFrequency, RecurrenceRule } from '../types/index.ts';

/**
 * Paridade com `backend/app/domain/recurrence.py`.
 *
 * A geração de ocorrências roda no servidor; o que ficou aqui é o que a UI usa para
 * rotular e prever uma regra — e tem de concordar com o cálculo do backend.
 */
const rule = (overrides: Partial<RecurrenceRule> = {}): RecurrenceRule => ({
  id: 'rule1',
  active: true,
  frequency: 'monthly' as RecurrenceFrequency,
  startDate: '2025-01-05',
  dueDay: 5,
  template: {
    type: 'expense',
    description: 'Aluguel',
    amount: 2200,
    categoryId: 'cat1',
    accountId: 'acc1',
    isFixed: true,
    tags: ['fixo'],
  },
  ...overrides,
});

// 🧪 [INÍCIO: TESTE - RECURRENCE ARITM TICA DE DATAS]
describe('recurrence — aritmética de datas', () => {
  it('addDaysISO soma e subtrai dias', () => {
    expect(addDaysISO('2025-01-01', 7)).toBe('2025-01-08');
    expect(addDaysISO('2025-01-01', -1)).toBe('2024-12-31');
  });

  it('addMonthsISO preserva o dia e ajusta o fim do mês', () => {
    expect(addMonthsISO('2025-01-31', 1)).toBe('2025-02-28');
    expect(addMonthsISO('2024-01-31', 1)).toBe('2024-02-29'); // ano bissexto
    expect(addMonthsISO('2025-01-05', 1, 15)).toBe('2025-02-15');
  });
});
// 🧪 [FIM: TESTE - RECURRENCE ARITM TICA DE DATAS]

// 🧪 [INÍCIO: TESTE - RECURRENCE PR XIMA OCORR NCIA POR FREQU NCIA]
describe('recurrence — próxima ocorrência por frequência', () => {
  it('respeita cada frequência', () => {
    expect(nextOccurrenceDate(rule({ frequency: 'weekly' }), '2025-01-01')).toBe('2025-01-08');
    expect(nextOccurrenceDate(rule({ frequency: 'biweekly' }), '2025-01-01')).toBe('2025-01-15');
    expect(nextOccurrenceDate(rule({ frequency: 'monthly' }), '2025-01-05')).toBe('2025-02-05');
    expect(nextOccurrenceDate(rule({ frequency: 'quarterly' }), '2025-01-05')).toBe('2025-04-05');
    expect(nextOccurrenceDate(rule({ frequency: 'semiannual' }), '2025-01-05')).toBe('2025-07-05');
    expect(nextOccurrenceDate(rule({ frequency: 'annual' }), '2025-01-05')).toBe('2026-01-05');
    expect(nextOccurrenceDate(rule({ frequency: 'custom', intervalDays: 10 }), '2025-01-05')).toBe('2025-01-15');
    // Sem intervalo definido, o personalizado usa 30 dias.
    expect(nextOccurrenceDate(rule({ frequency: 'custom' }), '2025-01-05')).toBe('2025-02-04');
  });
});
// 🧪 [FIM: TESTE - RECURRENCE PR XIMA OCORR NCIA POR FREQU NCIA]

// 🧪 [INÍCIO: TESTE - RECURRENCE PR XIMA DATA E EQUIVALENTE MENSAL]
describe('recurrence — próxima data e equivalente mensal', () => {
  it('nextDueDate avança até a primeira data a partir de `from`', () => {
    expect(nextDueDate(rule(), '2025-03-01')).toBe('2025-03-05');
    expect(nextDueDate(rule(), '2025-01-05')).toBe('2025-01-05');
  });

  it('nextDueDate devolve null quando passou do fim da regra', () => {
    expect(nextDueDate(rule({ endDate: '2025-02-05' }), '2025-03-01')).toBeNull();
  });

  it('monthlyEquivalent aproxima o comprometimento mensal', () => {
    expect(monthlyEquivalent(rule())).toBe(2200);
    expect(monthlyEquivalent(rule({ frequency: 'annual' }))).toBeCloseTo(2200 / 12, 6);
    expect(monthlyEquivalent(rule({ frequency: 'quarterly' }))).toBeCloseTo(2200 / 3, 6);
    expect(monthlyEquivalent(rule({ frequency: 'custom', intervalDays: 30 }))).toBeCloseTo(2200, 6);
  });

  it('todo frequência tem rótulo', () => {
    const frequencies: RecurrenceFrequency[] = [
      'weekly', 'biweekly', 'monthly', 'quarterly', 'semiannual', 'annual', 'custom',
    ];
    frequencies.forEach((frequency) => {
      expect(RECURRENCE_LABEL[frequency]).toBeTruthy();
    });
  });
});
// 🧪 [FIM: TESTE - RECURRENCE PR XIMA DATA E EQUIVALENTE MENSAL]
// ⚙️ [FIM: LIB - RECURRENCE]

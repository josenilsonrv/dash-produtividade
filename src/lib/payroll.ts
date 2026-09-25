// ⚙️ [INÍCIO: LIB - PAYROLL]
import type { Employee, ProLabore, RecurrenceFrequency } from '../types/index.ts';

/**
 * Folha de pagamento gerencial (§33 Colaboradores / §34 Pró-labore).
 *
 * Fonte ÚNICA do valor mensal da folha: o Pró-labore e o Planejamento Tributário
 * precisam do mesmo número, então o cálculo mora aqui em vez de ser repetido.
 */

/** Equivalente mensal de um valor recorrente conforme a frequência. */
export function monthlyEquivalentOf(frequency: RecurrenceFrequency, amount: number): number {
  switch (frequency) {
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
    default:
      return amount;
  }
}

/** Total mensal do pró-labore ATIVO. */
export const monthlyProLabore = (list: ProLabore[]): number =>
  list.filter((p) => p.active).reduce((sum, p) => sum + monthlyEquivalentOf(p.frequency, p.amount), 0);

/** Total mensal de salários dos colaboradores ATIVOS. */
export const monthlySalaries = (employees: Employee[]): number =>
  employees.filter((employee) => employee.active).reduce((sum, employee) => sum + employee.salary, 0);

/** Folha mensal somada (pró-labore + salários) — base dos encargos. */
export const monthlyPayroll = (list: ProLabore[], employees: Employee[]): number =>
  monthlyProLabore(list) + monthlySalaries(employees);
// ⚙️ [FIM: LIB - PAYROLL]

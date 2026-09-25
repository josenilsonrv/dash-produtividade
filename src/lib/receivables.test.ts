// ⚙️ [INÍCIO: LIB - RECEIVABLES]
import { describe, expect, it } from 'vitest';
import { receivableTotals } from './receivables.ts';
import type { Receivable } from '../types/index.ts';

const recebivel = (overrides: Partial<Receivable> = {}): Receivable => ({
  id: 'r1',
  clientId: 'c1',
  description: 'Serviço',
  amount: 100,
  dueDate: '2026-09-10',
  status: 'open',
  ...overrides,
});

describe('receivableTotals — contas a receber (§M4)', () => {
  it('soma em aberto + atrasado e ignora recebido/cancelado', () => {
    const totais = receivableTotals(
      [
        // Em aberto e ainda no prazo: entra no total, mas NAO em "atrasado".
        recebivel({ id: 'a', amount: 200, status: 'open', dueDate: '2026-10-01' }),
        // Atrasado (vencido): entra no total E em "atrasado".
        recebivel({ id: 'b', amount: 150, status: 'overdue', dueDate: '2026-09-01' }),
        recebivel({ id: 'c', amount: 999, status: 'received' }),
        recebivel({ id: 'd', amount: 500, status: 'cancelled' }),
      ],
      '2026-09-15',
    );

    expect(totais).toEqual({ open: 350, overdue: 150 });
  });

  it('atrasado é o vencido e ainda em aberto (dueDate antes de hoje)', () => {
    const totais = receivableTotals(
      [
        recebivel({ id: 'vencido', amount: 80, status: 'open', dueDate: '2026-09-01' }),
        recebivel({ id: 'futuro', amount: 120, status: 'open', dueDate: '2026-10-01' }),
      ],
      '2026-09-15',
    );

    expect(totais.open).toBe(200);
    expect(totais.overdue).toBe(80);
  });
});
// ⚙️ [FIM: LIB - RECEIVABLES]

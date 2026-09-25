// ⚙️ [INÍCIO: LIB - RECEIVABLES]
import type { Receivable } from '../types/index.ts';

/**
 * Situação das CONTAS A RECEBER — dono único do cálculo (§M4: a tela não soma).
 *
 * `receivables` é uma coleção PRÓPRIA (tabela `receivables`), com status próprio
 * (`open`/`overdue`/`received`/`cancelled`) — não confundir com o status de `transactions`.
 * A soma mora aqui para ter dono: a trava `src/lib/travaCalculos.test.ts` vigia somas com status
 * literal em `pages/`/`components/`, e antes o Dashboard fazia isso inline.
 */
// ⚙️ [INÍCIO: LIB - RECEIVABLES - RECEIVABLE TOTALS]
export interface ReceivableTotals {
  /** Em aberto + atrasado — o que ainda se espera receber. */
  open: number;
  /** Vencido (dueDate antes de `today`) e ainda em aberto. Recebido/cancelado nunca entram. */
  overdue: number;
}
// ⚙️ [FIM: LIB - RECEIVABLES - RECEIVABLE TOTALS]

// ⚙️ [INÍCIO: LIB - RECEIVABLES - RECEIVABLE TOTALS]
export function receivableTotals(receivables: Receivable[], today: string): ReceivableTotals {
  const pending = receivables.filter((r) => r.status === 'open' || r.status === 'overdue');
  return {
    open: pending.reduce((sum, r) => sum + r.amount, 0),
    overdue: pending.filter((r) => r.dueDate < today).reduce((sum, r) => sum + r.amount, 0),
  };
}
// ⚙️ [FIM: LIB - RECEIVABLES - RECEIVABLE TOTALS]
// ⚙️ [FIM: LIB - RECEIVABLES]

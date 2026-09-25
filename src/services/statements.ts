// 🔄 [INÍCIO: SERVIÇO - STATEMENTS]
import { api } from './api.ts';
import type { CardStatementPayment } from '../types/index.ts';

/**
 * Fatura de cartão no SERVIDOR.
 *
 * Pagar a fatura tem de ser uma operação do backend, não uma sequência de escritas disparadas
 * pelo navegador. O cliente antigo tentava marcar as compras como `paid` (`PUT /api/transactions`)
 * e criar o `CardStatementPayment` via coleção (`POST /api/cardStatementPayments`) — mas os dois
 * caminhos são DOMAIN_MANAGED/read-only: davam 409/404 e o pagamento NUNCA persistia.
 *
 * `POST /api/statements/pay` é o ÚNICO caminho (§D3): debita a conta uma vez pelo valor em aberto,
 * grava o registro do ciclo e é idempotente (pagar o mesmo ciclo de novo → 409).
 */
// 🔄 [INÍCIO: SERVIÇO - STATEMENTS - PAY STATEMENT INPUT]
export interface PayStatementInput {
  cardId: string;
  /** Mês de referência da fatura (`YYYY-MM`). */
  referenceMonth: string;
  accountId?: string;
  /** Valor a pagar; sem ele o servidor usa o valor em aberto do ciclo. */
  amount?: number;
  workspaceId?: string;
}
// 🔄 [FIM: SERVIÇO - STATEMENTS - PAY STATEMENT INPUT]

// 🔄 [INÍCIO: SERVIÇO - STATEMENTS - PAY STATEMENT RESULT]
export interface PayStatementResult {
  payment: CardStatementPayment;
  /** Quantas compras do ciclo pertenciam à fatura (não muda o `status` delas). */
  purchasesPaid: number;
}

/** Paga a fatura de um ciclo (`POST /api/statements/pay`). */
// 🔄 [FIM: SERVIÇO - STATEMENTS - PAY STATEMENT RESULT]
// 🔄 [INÍCIO: SERVIÇO - STATEMENTS - PAY STATEMENT]
export function payStatement(input: PayStatementInput): Promise<PayStatementResult> {
  return api.post<PayStatementResult>('/statements/pay', input);
}
// 🔄 [FIM: SERVIÇO - STATEMENTS - PAY STATEMENT]
// 🔄 [FIM: SERVIÇO - STATEMENTS]

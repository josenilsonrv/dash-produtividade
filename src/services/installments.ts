// 🔄 [INÍCIO: SERVIÇO - INSTALLMENTS]
import { api } from './api.ts';

/**
 * ANTECIPAÇÃO de parcelas (§9/A + Modelo 1).
 *
 * Antecipar é quitação REAL: a parcela é trazida para o ciclo em que a quitação aconteceu e conta
 * normalmente NAQUELE ciclo. O servidor faz tudo numa ação de domínio:
 *
 * - parcela de CARTÃO → move a competência para o ciclo alvo (padrão: ciclo atual) e paga o ciclo
 *   uma vez (`CardStatementPayment`), sem mexer no `status` da compra (`POST /api/statements/pay`);
 * - parcela SEM cartão → vira paga (efeito no caixa) com a data no mês da quitação.
 *
 * O cliente NÃO pode fazer isso com `PUT /api/transactions`: parâmetros `date`/`status` de
 * lançamento importado são FATOS (§50) e a resposta seria 409.
 */
// 🔄 [INÍCIO: SERVIÇO - INSTALLMENTS - ANTECIPAR PARCELAS INPUT]
export interface AnteciparParcelasInput {
  /** Parcelas em aberto a antecipar. */
  transactionIds: string[];
  /** Ciclo/mês alvo (`YYYY-MM`); sem ele o servidor usa o ciclo ATUAL do cartão. */
  targetMonth?: string;
  /** Conta que paga o ciclo; sem ela o servidor usa a conta do cartão. */
  accountId?: string;
  workspaceId?: string;
}
// 🔄 [FIM: SERVIÇO - INSTALLMENTS - ANTECIPAR PARCELAS INPUT]

// 🔄 [INÍCIO: SERVIÇO - INSTALLMENTS - ANTECIPAR PARCELAS RESULT]
export interface AnteciparParcelasResult {
  /** Quantas parcelas foram movidas. */
  moved: number;
  transactionIds: string[];
  /** Ciclos que foram pagos agora (vazio quando já estavam pagos). */
  payments: { referenceMonth: string; amount: number }[];
}

/** Antecipa parcelas (`POST /api/transactions/anticipate`). */
// 🔄 [FIM: SERVIÇO - INSTALLMENTS - ANTECIPAR PARCELAS RESULT]
// 🔄 [INÍCIO: SERVIÇO - INSTALLMENTS - ANTECIPAR PARCELAS]
export function anteciparParcelas(
  input: AnteciparParcelasInput,
): Promise<AnteciparParcelasResult> {
  return api.post<AnteciparParcelasResult>('/transactions/anticipate', input);
}

/**
 * CANCELA parcelas em aberto (`POST /api/transactions/installments/cancel`).
 *
 * `status` de lançamento importado é FATO (§50): o `PUT /api/transactions` responderia **409** e a
 * tela mostraria "sucesso" até a próxima sincronização. A ação de domínio é autorizada a isso.
 */
// 🔄 [FIM: SERVIÇO - INSTALLMENTS - ANTECIPAR PARCELAS]
// 🔄 [INÍCIO: SERVIÇO - INSTALLMENTS - CANCELAR PARCELAS INPUT]
export interface CancelarParcelasInput {
  transactionIds: string[];
  workspaceId?: string;
}
// 🔄 [FIM: SERVIÇO - INSTALLMENTS - CANCELAR PARCELAS INPUT]

// 🔄 [INÍCIO: SERVIÇO - INSTALLMENTS - CANCELAR PARCELAS RESULT]
export interface CancelarParcelasResult {
  cancelled: number;
  transactionIds: string[];
  /** Parcelas ignoradas por já estarem quitadas/canceladas. */
  ignored: string[];
}
// 🔄 [FIM: SERVIÇO - INSTALLMENTS - CANCELAR PARCELAS RESULT]

// 🔄 [INÍCIO: SERVIÇO - INSTALLMENTS - CANCELAR PARCELAS]
export function cancelarParcelas(
  input: CancelarParcelasInput,
): Promise<CancelarParcelasResult> {
  return api.post<CancelarParcelasResult>('/transactions/installments/cancel', input);
}

/** EDITA parcelas em aberto: descrição e/ou valor (`POST /api/transactions/installments/edit`). */
// 🔄 [FIM: SERVIÇO - INSTALLMENTS - CANCELAR PARCELAS]
// 🔄 [INÍCIO: SERVIÇO - INSTALLMENTS - EDITAR PARCELAS INPUT]
export interface EditarParcelasInput {
  transactionIds: string[];
  /** Texto base; o domínio compõe `"<base> - Parcela N/M"`. */
  descriptionBase?: string;
  /** Novo valor de CADA parcela. */
  amount?: number;
  workspaceId?: string;
}
// 🔄 [FIM: SERVIÇO - INSTALLMENTS - EDITAR PARCELAS INPUT]

// 🔄 [INÍCIO: SERVIÇO - INSTALLMENTS - EDITAR PARCELAS RESULT]
export interface EditarParcelasResult {
  edited: number;
  transactionIds: string[];
  ignored: string[];
}
// 🔄 [FIM: SERVIÇO - INSTALLMENTS - EDITAR PARCELAS RESULT]

// 🔄 [INÍCIO: SERVIÇO - INSTALLMENTS - EDITAR PARCELAS]
export function editarParcelas(input: EditarParcelasInput): Promise<EditarParcelasResult> {
  return api.post<EditarParcelasResult>('/transactions/installments/edit', input);
}
// 🔄 [FIM: SERVIÇO - INSTALLMENTS - EDITAR PARCELAS]
// 🔄 [FIM: SERVIÇO - INSTALLMENTS]

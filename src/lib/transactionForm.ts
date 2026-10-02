// ⚙️ [INÍCIO: LIB - TRANSACTIONFORM]
import { generateId } from './id.ts';
import { todayISO } from './format.ts';
import { motivoPagamentoForaDaContaCorrente } from './saldo.ts';
import { LIMITE_DE_PARCELAS } from './installments.ts';
import type { Account, Transaction } from '../types/index.ts';

/**
 * Estado do formulário de lançamento (transação).
 * Fonte única compartilhada pelo modal e pelo cadastro rápido das páginas
 * operacionais — evita dois formulários fazendo a mesma coisa.
 */
// ⚙️ [INÍCIO: LIB - TRANSACTIONFORM - TRANSACTION FORM STATE]
export interface TransactionFormState {
  type: Transaction['type'];
  description: string;
  amount: string;
  date: string;
  categoryId: string;
  subcategoryId: string;
  costCenterId: string;
  accountId: string;
  toAccountId: string;
  cardId: string;
  status: Transaction['status'];
  tags: string;
  notes: string;
  isFixed: boolean;
  isRecurring: boolean;
  /**
   * Quantidade de PARCELAS como texto (`1` = à vista). A DIVISÃO é do SERVIDOR
   * (`POST /api/transactions/installments/create`): aqui só se decide SE o lançamento é parcelado.
   */
  installments: string;
}

export const emptyTransactionForm = (
  overrides: Partial<TransactionFormState> = {},
): TransactionFormState => ({
  type: 'expense',
  description: '',
  // Máscara de dinheiro: o campo já abre em `0,00` (padrão do app).
  amount: '0,00',
  date: todayISO(),
  categoryId: '',
  subcategoryId: '',
  costCenterId: '',
  accountId: '',
  toAccountId: '',
  cardId: '',
  status: 'paid',
  tags: '',
  notes: '',
  isFixed: false,
  isRecurring: false,
  installments: '1',
  ...overrides,
});

/** Converte uma transação existente no estado do formulário (edição). */
export const transactionToForm = (t: Transaction): TransactionFormState => ({
  type: t.type,
  description: t.description,
  amount: String(t.amount),
  date: t.date,
  categoryId: t.categoryId,
  subcategoryId: t.subcategoryId ?? '',
  costCenterId: t.costCenterId ?? '',
  accountId: t.accountId,
  toAccountId: t.toAccountId ?? '',
  cardId: t.cardId ?? '',
  status: t.status,
  tags: t.tags.join(', '),
  notes: t.notes ?? '',
  isFixed: t.isFixed,
  isRecurring: t.isRecurring ?? false,
  // Editar NUNCA re-parcela: o parcelamento é da CRIAÇÃO (grupo/fatos não se reescrevem, §50).
  installments: '1',
});

/**
 * Validação compartilhada: devolve os erros por campo.
 *
 * `accounts` é a lista de contas da tela. Ela é o que permite conferir o TIPO da conta escolhida — a
 * regra do §59 (pago só em conta corrente). Sem a lista, o tipo não está no formulário e a regra não
 * roda (o servidor recusa de qualquer forma, com 422).
 */
// ⚙️ [FIM: LIB - TRANSACTIONFORM - TRANSACTION FORM STATE]
// ⚙️ [INÍCIO: LIB - TRANSACTIONFORM - VALIDATE TRANSACTION FORM]
export function validateTransactionForm(
  form: TransactionFormState,
  accounts: Account[] = [],
): Record<string, string> {
  const next: Record<string, string> = {};
  if (!form.description.trim()) next.description = 'Informe a descrição.';
  const amount = Number(form.amount.replace(',', '.'));
  if (!amount || amount <= 0) next.amount = 'Informe um valor maior que zero.';
  if (!form.date) next.date = 'Informe a data.';
  if (form.type === 'transfer') {
    // Transferencia entre contas proprias admite UM lado so (§47: o outro banco nao e conhecido) e
    // tambem as DUAS pontas na MESMA conta — e o que acontece quando o dinheiro apenas fica guardado
    // na conta e depois e resgatado para ela. O efeito no saldo e neutro por construcao (debita e
    // credita a mesma conta), entao nao ha o que proibir.
    if (!form.accountId && !form.toAccountId) {
      next.accountId = 'Informe a conta de origem ou de destino.';
    }
  } else {
    if (!form.accountId) next.accountId = 'Selecione a conta.';
    if (!form.categoryId) next.categoryId = 'Selecione a categoria.';
  }
  /*
   * PARCELAS: só uma DESPESA parcela, e o limite é o MESMO do domínio
   * (`installments.LIMITE_DE_PARCELAS`). A conta é do servidor — a tela só evita um 422 previsível.
   */
  const parcelas = Number(form.installments || '1');
  if (parcelas > 1) {
    if (form.type !== 'expense') {
      next.installments = 'Só uma despesa pode ser parcelada.';
    } else if (!Number.isInteger(parcelas) || parcelas > LIMITE_DE_PARCELAS) {
      next.installments = `Informe de 2 a ${LIMITE_DE_PARCELAS} parcelas.`;
    }
  }

  /*
   * §59: PAGO só em CONTA CORRENTE — o espelho do servidor (`domain/balances.py`), para a tela
   * avisar antes de enviar. O erro sai no campo da conta que o usuário preencheu (na transferência
   * pode ser a de destino: uma das pontas tem de ser corrente).
   */
  const campoDaConta = form.type === 'transfer' && !form.accountId ? 'toAccountId' : 'accountId';
  if (accounts.length > 0 && !next[campoDaConta]) {
    const motivo = motivoPagamentoForaDaContaCorrente(form, accounts);
    if (motivo) next[campoDaConta] = motivo;
  }
  return next;
}

/** Monta a transação a partir do formulário (preservando dados de parcelamento na edição). */
// ⚙️ [FIM: LIB - TRANSACTIONFORM - VALIDATE TRANSACTION FORM]
// ⚙️ [INÍCIO: LIB - TRANSACTIONFORM - FORM TO TRANSACTION]
export function formToTransaction(
  form: TransactionFormState,
  existing?: Transaction | null,
): Transaction {
  const amount = Number(form.amount.replace(',', '.'));
  return {
    id: existing?.id ?? generateId(),
    type: form.type,
    description: form.description.trim(),
    amount,
    date: form.date,
    categoryId: form.type === 'transfer' ? form.categoryId || 'cat10' : form.categoryId,
    // §M9/D1: a categoria do formulário é ESCOLHA DO USUÁRIO — nasce marcada como `manual` para
    // nenhuma regra/palavra-chave reclassificar. Na edição, preserva a origem da decisão existente.
    categorySource: existing ? existing.categorySource : 'manual',
    subcategoryId: form.subcategoryId || undefined,
    costCenterId: form.costCenterId || undefined,
    accountId: form.accountId,
    toAccountId: form.type === 'transfer' ? form.toAccountId || undefined : undefined,
    cardId: form.type === 'expense' ? form.cardId || undefined : undefined,
    status: form.status,
    tags: form.tags.split(',').map((tag) => tag.trim()).filter(Boolean),
    notes: form.notes.trim() || undefined,
    isFixed: form.isFixed,
    isRecurring: form.isRecurring,
    installmentGroup: existing?.installmentGroup,
    installmentNumber: existing?.installmentNumber,
    installmentTotal: existing?.installmentTotal,
  };
}
// ⚙️ [FIM: LIB - TRANSACTIONFORM - FORM TO TRANSACTION]
// ⚙️ [FIM: LIB - TRANSACTIONFORM]

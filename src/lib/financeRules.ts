// ⚙️ [INÍCIO: LIB - FINANCERULES]
/**
 * FONTE ÚNICA da CLASSIFICAÇÃO de um lançamento (contrato §3).
 *
 * Um lançamento é classificado por uma FUNÇÃO PURA de `{type, status, cardId}`. Nenhum módulo de
 * cálculo — e nenhuma tela — redefine essa regra: todos chamam daqui. Antes cada arquivo repetia
 * o filtro à mão (`isPaid`, `=== 'paid' || cardId`, `!= cancelled`), e os totais divergiam entre
 * telas.
 *
 * As quatro dimensões do contrato, por lançamento:
 * - **Resultado**  → `contaComoReceita` / `contaComoDespesa` (e o mês, em `mesDeCompetencia`);
 * - **Caixa**      → `efeitoNoCaixa` (a conta só muda com o que está PAGO e sem cartão);
 * - **Fatura**     → `estaNaFatura` (compra de cartão não cancelada);
 * - **Parcela**    → `parcelaQuitada` (pelo ciclo/fatura, não pelo `status` do provedor).
 *
 * Regras de ouro (não rediscutir):
 * - Compra no CARTÃO **nunca** movimenta a conta: o dinheiro sai UMA vez, no pagamento da fatura
 *   (§D2). Por isso `efeitoNoCaixa` devolve `0` para `cardId`.
 * - Despesa de cartão entra no RESULTADO pela **competência** (data da compra), independente do
 *   `status` — o `status` é a situação no provedor (§D1=A / D7).
 * - `cancelled` não entra em nada.
 * - Despesa/receita pendente **sem** cartão é **previsto** (contas a pagar/receber), nunca realizado.
 * - **EQUIVALÊNCIA** (§59/§47): o Saldo (§Saldo — contas correntes) = receitas − despesas. É por isso
 *   que a receita só entra em conta corrente (como a despesa) e o crédito sem contrapartida (§47)
 *   conta como receita.
 * - Antecipação redefine a competência/ciclo da parcela para o ciclo em que a quitação aconteceu
 *   (Modelo 1 do plano): por isso a competência segue sempre `t.date`.
 */
import type { Transaction } from '../types/index.ts';

/** Lançamento já PAGO — a definição única de "aconteceu" (§M5). */
// ⚙️ [INÍCIO: LIB - FINANCERULES - IS PAID]
export function isPaid(transaction: Transaction): boolean {
  return transaction.status === 'paid';
}

/** Lançamento que ainda não aconteceu (`pending`/`overdue`). */
// ⚙️ [FIM: LIB - FINANCERULES - IS PAID]
// ⚙️ [INÍCIO: LIB - FINANCERULES - IS EXPECTED]
export function isExpected(transaction: Transaction): boolean {
  return transaction.status === 'pending' || transaction.status === 'overdue';
}

/** Entra como RECEITA no resultado: `income` pago (cancelado nunca). */
// ⚙️ [FIM: LIB - FINANCERULES - IS EXPECTED]
// ⚙️ [INÍCIO: LIB - FINANCERULES - CREDITO SEM CONTRAPARTIDA]
/**
 * CRÉDITO SEM CONTRAPARTIDA (§47): a transferência com a MESMA conta nas duas pontas.
 *
 * A outra ponta não é uma conta do app (resgate do cofrinho, dinheiro que veio de fora): o valor
 * ENTRA na conta e não existe despesa do outro lado para cancelar — é um INFLUXO real, e é por isso
 * que ele conta como RECEITA (fonte única com `domain/finance_rules.py::credito_sem_contrapartida`).
 */
export function creditoSemContrapartida(transaction: Transaction): boolean {
  if (transaction.type !== 'transfer') return false;
  return Boolean(transaction.accountId) && transaction.accountId === transaction.toAccountId;
}
// ⚙️ [FIM: LIB - FINANCERULES - CREDITO SEM CONTRAPARTIDA]

// ⚙️ [INÍCIO: LIB - FINANCERULES - CONTA COMO RECEITA]
/**
 * Entra como RECEITA no resultado: `income` pago ou CRÉDITO SEM CONTRAPARTIDA (§47).
 *
 * Contar o crédito sem contrapartida como receita é o que faz a EQUIVALÊNCIA do produto fechar: o
 * Saldo (§Saldo — soma das contas correntes) = receitas − despesas, independente das movimentações,
 * porque o §59 garante que as duas pontas do resultado estão numa conta corrente e todo o dinheiro
 * que entra numa delas é receita.
 */
export function contaComoReceita(transaction: Transaction): boolean {
  if (!isPaid(transaction)) return false;
  return transaction.type === 'income' || creditoSemContrapartida(transaction);
}
// ⚙️ [FIM: LIB - FINANCERULES - CONTA COMO RECEITA]

/**
 * Entra como DESPESA no resultado: `expense` pago **ou** compra no cartão (competência, §D7).
 *
 * A compra de cartão entra mesmo `pending`: ela é despesa do mês da compra. `cancelled` fica de
 * fora — nem a compra de cartão cancelada é despesa (§3).
 */
// ⚙️ [INÍCIO: LIB - FINANCERULES - CONTA COMO DESPESA]
export function contaComoDespesa(transaction: Transaction): boolean {
  if (transaction.type !== 'expense' || transaction.status === 'cancelled') return false;
  return isPaid(transaction) || Boolean(transaction.cardId);
}

/**
 * Quanto o lançamento move o CAIXA (a conta) — `0` quando não move.
 *
 * Só o PAGO e SEM cartão move; `transfer` não altera o total (o dinheiro troca de conta). Espelho
 * de `domain/balances.py::apply_effect`.
 */
// ⚙️ [FIM: LIB - FINANCERULES - CONTA COMO DESPESA]
// ⚙️ [INÍCIO: LIB - FINANCERULES - EFEITO NO CAIXA]
export function efeitoNoCaixa(transaction: Transaction): number {
  if (!isPaid(transaction) || transaction.cardId) return 0;
  if (transaction.type === 'income') return transaction.amount;
  if (transaction.type === 'expense') return -transaction.amount;
  /*
   * Origem e DESTINO na MESMA conta (§47): vale a ponta de DESTINO — o valor entra na conta e
   * nada é debitado dela (a outra ponta não é uma conta do app). Mesma regra de
   * `domain/balances.py::apply_effect`; é o MESMO crédito que `creditoSemContrapartida`, que conta
   * como RECEITA (é o que faz o Saldo fechar com receitas − despesas).
   */
  if (creditoSemContrapartida(transaction)) return transaction.amount;
  return 0;
}

/**
 * PREVISTO: pendente/atrasado SEM cartão e que não seja transferência (§M5).
 *
 * A transferência pendente é neutra, e a compra de cartão pendente já é DESPESA por competência —
 * o previsto de caixa é a FUTURA fatura, não a compra.
 */
// ⚙️ [FIM: LIB - FINANCERULES - EFEITO NO CAIXA]
// ⚙️ [INÍCIO: LIB - FINANCERULES - E PREVISTO]
export function ePrevisto(transaction: Transaction): boolean {
  if (transaction.type === 'transfer') return false;
  return isExpected(transaction) && !transaction.cardId;
}

/** Compra de CARTÃO não cancelada: entra na fatura do ciclo da data da compra. */
// ⚙️ [FIM: LIB - FINANCERULES - E PREVISTO]
// ⚙️ [INÍCIO: LIB - FINANCERULES - ESTA NA FATURA]
export function estaNaFatura(transaction: Transaction): boolean {
  return transaction.type === 'expense' && Boolean(transaction.cardId) && transaction.status !== 'cancelled';
}

/** Mês de competência do lançamento (`YYYY-MM`) — a data da compra/quitação. */
// ⚙️ [FIM: LIB - FINANCERULES - ESTA NA FATURA]
// ⚙️ [INÍCIO: LIB - FINANCERULES - MES DE COMPETENCIA]
export function mesDeCompetencia(transaction: Transaction): string {
  return transaction.date.slice(0, 7);
}

/**
 * A parcela está QUITADA?
 *
 * - Compra de cartão: quitada quando o CICLO dela foi pago (`cicloPago` vem do
 *   `CardStatementPayment` do ciclo — §D1=A). O `status` do provedor **não** define isso.
 * - Sem cartão: quitada quando está paga (`status === 'paid'`).
 * - Cancelada nunca está quitada.
 *
 * A antecipação (Modelo 1) traz a parcela para o ciclo da quitação: o `cicloPago` é o do ciclo em
 * que a parcela passou a estar, então ela conta normalmente como quitada NAQUELE ciclo.
 */
// ⚙️ [FIM: LIB - FINANCERULES - MES DE COMPETENCIA]
// ⚙️ [INÍCIO: LIB - FINANCERULES - PARCELA QUITADA]
export function parcelaQuitada(transaction: Transaction, cicloPago: boolean): boolean {
  if (transaction.status === 'cancelled') return false;
  if (transaction.cardId) return cicloPago;
  return isPaid(transaction);
}
// ⚙️ [FIM: LIB - FINANCERULES - PARCELA QUITADA]
// ⚙️ [INÍCIO: LIB - FINANCERULES - CLASSIFICACAO]
/**
 * CLASSIFICAÇÃO ÚNICA (§C-status): o MESMO vocabulário — `aberta`, `pendente`, `atrasada`, `paga`
 * (e `cancelada`) — para a FATURA, para a COMPRA de cartão e para qualquer LANÇAMENTO, venha ele de
 * sincronização, de importação de arquivo ou de digitação manual. Antes cada tela tinha o seu
 * vocabulário ("Fechada"/"Vencida" na fatura, "Atrasado" no lançamento, "A receber" nas métricas) e
 * a mesma situação aparecia com três nomes diferentes.
 *
 * Espelho exato de `backend/app/domain/finance_rules.py` (paridade em `test_calculos_parity.py`).
 */
export type Classificacao = 'aberta' | 'pendente' | 'atrasada' | 'paga' | 'cancelada';

/** A FATURA nunca é `cancelada`: usa 4 dos 5 estados (um ciclo não se cancela). */
export type ClassificacaoDaFatura = Exclude<Classificacao, 'cancelada'>;

export const CLASSIFICACAO_LABEL: Record<Classificacao, string> = {
  aberta: 'Aberta',
  pendente: 'Pendente',
  atrasada: 'Atrasada',
  paga: 'Paga',
  cancelada: 'Cancelada',
};

/**
 * Rótulo do `status` ARMAZENADO do lançamento (o que o usuário ESCOLHE no formulário e nos
 * filtros) — o MESMO vocabulário da classificação (§C-status), para a tela nunca dizer "Pago" de um
 * lado e "Paga" do outro.
 */
export const STATUS_LABEL: Record<Transaction['status'], string> = {
  paid: 'Paga',
  pending: 'Pendente',
  overdue: 'Atrasada',
  cancelled: 'Cancelada',
};

/**
 * Classificação do CICLO da fatura: `aberta` → `pendente` → `atrasada` → `paga`.
 *
 * - `paga`: existe pagamento que zerou o em aberto — quem manda é o `CardStatementPayment` do ciclo
 *   (§D1=A), NUNCA o `status` das compras;
 * - `aberta`: o ciclo ainda não fechou (ou não há nada a pagar nele);
 * - `pendente`: já fechou e ainda não venceu — fechada é "pendente" (nada foi pago);
 * - `atrasada`: passou do vencimento sem pagamento.
 */
// ⚙️ [FIM: LIB - FINANCERULES - CLASSIFICACAO]
// ⚙️ [INÍCIO: LIB - FINANCERULES - CLASSIFICACAO DA FATURA]
export function classificacaoDaFatura(input: {
  total: number;
  openAmount: number;
  closingDate: string;
  dueDate: string;
  hoje: string;
}): ClassificacaoDaFatura {
  if (input.total > 0 && input.openAmount === 0) return 'paga';
  if (input.total === 0) return 'aberta';
  if (input.hoje > input.dueDate) return 'atrasada';
  if (input.hoje > input.closingDate) return 'pendente';
  return 'aberta';
}

/**
 * Classificação de um LANÇAMENTO — a MESMA escala da fatura.
 *
 * - `cancelada` nunca entra em nada;
 * - compra de CARTÃO (`cardId`) herda a classificação do CICLO (`ciclo`), quando o chamador a
 *   conhece: a compra fica `pendente` enquanto a fatura não for paga e vira `paga` quando for — sem
 *   reescrever o `status` que veio do provedor (§50). O ciclo `aberta` conta como `pendente` (a
 *   compra não está "aberta": nada foi pago ainda);
 * - sem cartão e sem ciclo: `paga` (`paid`), `atrasada` (`overdue`) ou `pendente`.
 */
// ⚙️ [FIM: LIB - FINANCERULES - CLASSIFICACAO DA FATURA]
// ⚙️ [INÍCIO: LIB - FINANCERULES - CLASSIFICACAO DO LANCAMENTO]
export function classificacaoDoLancamento(
  transaction: Transaction,
  ciclo?: Classificacao | null,
): Classificacao {
  if (transaction.status === 'cancelled') return 'cancelada';
  if (transaction.cardId && ciclo) return ciclo === 'aberta' ? 'pendente' : ciclo;
  if (transaction.status === 'paid') return 'paga';
  if (transaction.status === 'overdue') return 'atrasada';
  return 'pendente';
}
// ⚙️ [FIM: LIB - FINANCERULES - CLASSIFICACAO DO LANCAMENTO]
// ⚙️ [FIM: LIB - FINANCERULES]

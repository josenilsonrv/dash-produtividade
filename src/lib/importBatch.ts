// ⚙️ [INÍCIO: LIB - IMPORTBATCH]
import type { ImportJob, Transaction } from '../types/index.ts';

/**
 * CONSULTA DO LOTE (Histórico de Importações) — regra pura, sem React/DOM.
 *
 * O `ImportJob` não guarda o texto das linhas (só contadores, `transactionIds` e `possibleItems`),
 * mas TODAS as origens gravam, no próprio lançamento, o `importJobId` (§46) e o
 * `originalDescription` (§53). O detalhe de um lote é, portanto, DERIVÁVEL sem schema novo:
 * `transactions.filter((t) => t.importJobId === job.id)`.
 *
 * Esta é a **peça única** que a tela do Histórico consome (H6) e é testável sem DOM (H7).
 */

/** Uma linha do lote, já com o veredito de "renomeado". */
// ⚙️ [INÍCIO: LIB - IMPORTBATCH - LINHA DO LOTE]
export interface LinhaDoLote {
  transaction: Transaction;
  renomeada: boolean;
}
// ⚙️ [FIM: LIB - IMPORTBATCH - LINHA DO LOTE]

// ⚙️ [INÍCIO: LIB - IMPORTBATCH - RESUMO DO LOTE]
export interface ResumoDoLote {
  total: number;
  renomeados: number;
}

/** Nome de origem do lançamento: o original quando existe, senão o título atual (§53). */
// ⚙️ [FIM: LIB - IMPORTBATCH - RESUMO DO LOTE]
// ⚙️ [INÍCIO: LIB - IMPORTBATCH - NOME DE ORIGEM]
export function nomeDeOrigem(transaction: Transaction): string {
  return transaction.originalDescription?.trim() || transaction.description;
}

/**
 * Renomeado (H3): existe nome original guardado **e** ele difere do título atual.
 * O nome de origem nunca muda (§53); quando o usuário edita o título, eles divergem.
 */
// ⚙️ [FIM: LIB - IMPORTBATCH - NOME DE ORIGEM]
// ⚙️ [INÍCIO: LIB - IMPORTBATCH - FOI RENOMEADA]
export function foiRenomeada(transaction: Transaction): boolean {
  const original = transaction.originalDescription?.trim();
  return Boolean(original) && original !== transaction.description;
}

/**
 * Lançamentos do lote, na ORDEM da importação (`job.transactionIds`); inclui, defensivamente,
 * qualquer transação com `importJobId === job.id` que não esteja nessa lista.
 *
 * A lista derivada mostra só o que **existe hoje**: lançamento removido/desfeito não aparece
 * (por isso `job.imported` pode ser maior que `linhas.length` — a tela avisa).
 */
// ⚙️ [FIM: LIB - IMPORTBATCH - FOI RENOMEADA]
// ⚙️ [INÍCIO: LIB - IMPORTBATCH - TRANSACOES DO LOTE]
export function transacoesDoLote(
  transactions: Transaction[],
  job: Pick<ImportJob, 'id' | 'transactionIds'>,
): LinhaDoLote[] {
  const doLote = new Map<string, Transaction>();
  for (const transaction of transactions) {
    if (transaction.importJobId === job.id) doLote.set(transaction.id, transaction);
  }

  const linhas: LinhaDoLote[] = [];
  const vistos = new Set<string>();
  for (const id of job.transactionIds ?? []) {
    const transaction = doLote.get(id);
    if (!transaction) continue; // removido/desfeito: não existe mais.
    linhas.push({ transaction, renomeada: foiRenomeada(transaction) });
    vistos.add(id);
  }

  // Defensivo: transação do lote que não está em `transactionIds` (lote antigo/ajuste manual).
  for (const transaction of transactions) {
    if (transaction.importJobId === job.id && !vistos.has(transaction.id)) {
      linhas.push({ transaction, renomeada: foiRenomeada(transaction) });
    }
  }

  return linhas;
}

/** Total e quantos foram renomeados, para o cabeçalho do detalhe. */
// ⚙️ [FIM: LIB - IMPORTBATCH - TRANSACOES DO LOTE]
// ⚙️ [INÍCIO: LIB - IMPORTBATCH - RESUMO DO LOTE]
export function resumoDoLote(linhas: LinhaDoLote[]): ResumoDoLote {
  return {
    total: linhas.length,
    renomeados: linhas.filter((linha) => linha.renomeada).length,
  };
}
// ⚙️ [FIM: LIB - IMPORTBATCH - RESUMO DO LOTE]
// ⚙️ [FIM: LIB - IMPORTBATCH]

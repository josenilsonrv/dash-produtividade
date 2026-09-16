import type { ImportJob, Transaction, TransactionSource } from '../types/index.ts';

/**
 * Origem do lançamento (§46).
 *
 * Fonte única do rótulo e da regra "isto é importado?": antes o filtro dependia de uma TAG
 * (`['importado']`) que só o import por arquivo adicionava — então Mercado Pago e Open
 * Finance ficavam invisíveis no filtro e na Conciliação.
 */

export const SOURCE_LABEL: Record<TransactionSource, string> = {
  manual: 'Manual',
  ofx: 'OFX',
  csv: 'CSV',
  xlsx: 'Excel',
  pdf: 'PDF',
  mercadopago: 'Mercado Pago',
  openfinance: 'Open Finance',
  recurrence: 'Recorrência',
  receivable: 'Conta a receber',
  profit: 'Distribuição de lucros',
  stock: 'Estoque',
  payroll: 'Folha de pagamento',
};

/** Formato do lote de importação -> origem do lançamento. */
const SOURCE_BY_FORMAT: Record<ImportJob['format'], TransactionSource> = {
  OFX: 'ofx',
  CSV: 'csv',
  Excel: 'xlsx',
  PDF: 'pdf',
  'Open Finance': 'openfinance',
  'Mercado Pago': 'mercadopago',
};

export const sourceFromFormat = (format: ImportJob['format']): TransactionSource =>
  SOURCE_BY_FORMAT[format] ?? 'manual';

/** Rótulo humano da origem (aceita `undefined` para lançamentos antigos). */
export const sourceLabel = (source?: TransactionSource): string =>
  (source && SOURCE_LABEL[source]) || 'Manual';

/**
 * Como a categoria foi decidida (§45/§46) — o rastro que o backend grava na sincronização e
 * que o import por arquivo também passou a gravar.
 */
export const CATEGORY_SOURCE_LABEL: Record<string, string> = {
  rule: 'Regra permanente',
  provider: 'Categoria do banco',
  learned: 'Aprendido (mesma descrição)',
  keyword: 'Palavras-chave',
  fallback: 'Primeira do tipo',
  manual: 'Definida por você',
  system: 'Decisão do sistema',
};

export const categorySourceLabel = (source?: string): string =>
  (source && CATEGORY_SOURCE_LABEL[source]) || 'Automática';

/**
 * A decisão de categoria é do USUÁRIO (`manual`) ou de uma AÇÃO DE SISTEMA (`system`)?
 *
 * Nenhuma das duas é sobrescrita por regra/palavra-chave/reprocessamento (§M9/D4).
 *
 * No "Restaurar", porém, elas se comportam diferente: `manual` é restaurável (o Restaurar é o
 * desfazer EXPLÍCITO da escolha do usuário), enquanto `system` é estrutural (folha/estoque/lucros/
 * recebíveis) e **não** se restaura.
 */
export const categoriaNaoSobrescrivivel = (source?: string): boolean =>
  source === 'manual' || source === 'system';

/** A decisão é de SISTEMA (não se desfaz nem pelo "Restaurar")? */
export const categoriaDeSistema = (source?: string): boolean => source === 'system';

/** O lançamento veio de fora (importado/sincronizado), e não digitado ou gerado? */
export function isImported(transaction: Pick<Transaction, 'source' | 'tags'>): boolean {
  if (transaction.source) {
    // `recurrence`, `receivable`, `profit`, `stock` e `payroll` são GERADOS pelo próprio app —
    // não são importação (por isso escapam da trava de fatos do §50).
    return (
      transaction.source !== 'manual' &&
      transaction.source !== 'recurrence' &&
      transaction.source !== 'receivable' &&
      transaction.source !== 'profit' &&
      transaction.source !== 'stock' &&
      transaction.source !== 'payroll'
    );
  }
  // Compatibilidade: registros anteriores à coluna `source` tinham a tag `importado`.
  return (transaction.tags ?? []).includes('importado');
}

/**
 * Campos-FATO de um lançamento importado (§50): aconteceram — não se reescrevem.
 *
 * Espelha `backend/app/domain/provenance.py`. O backend recusa a alteração (409) e a tela
 * trava os campos, para o usuário não editar algo que não será aceito. Vale no Pessoal e na
 * Empresa: o extrato é o extrato.
 */
export const FACT_FIELDS = [
  'amount',
  'date',
  'type',
  'status',
  'accountId',
  'toAccountId',
  'cardId',
] as const;

export type FactField = (typeof FACT_FIELDS)[number];

export const FACT_LOCK_MESSAGE =
  'Lançamento importado é um fato: valor, data, tipo e conta não mudam. Só o título, a categoria e as anotações podem ser ajustados.';

/** Este campo é um FATO que precisa ser travado (só quando o lançamento é importado)? */
export const isLockedFact = (
  field: FactField,
  transaction?: Pick<Transaction, 'source' | 'tags'> | null,
): boolean => Boolean(transaction && isImported(transaction) && FACT_FIELDS.includes(field));

/**
 * Devolve o lançamento com os FATOS do original preservados (§50).
 *
 * Cai na mesma regra do backend, mas no cliente: mesmo que algum campo travado escape pela
 * interface, o que é gravado continua sendo o fato registrado na importação.
 */
export const keepFacts = (
  original: Transaction,
  edited: Transaction,
): Transaction => {
  if (!isImported(original)) return edited;
  return {
    ...edited,
    type: original.type,
    amount: original.amount,
    date: original.date,
    accountId: original.accountId,
    toAccountId: original.toAccountId,
    cardId: original.cardId,
    status: original.status,
  };
};

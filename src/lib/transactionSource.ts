// ⚙️ [INÍCIO: LIB - TRANSACTIONSOURCE]
import type { Category, ImportJob, Transaction, TransactionSource } from '../types/index.ts';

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
  detected: 'Identificada pelo app',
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
// ⚙️ [INÍCIO: LIB - TRANSACTIONSOURCE - IS IMPORTED]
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
 *
 * A **situação** (`status`) NÃO está aqui: corrigir "pendente → pago" é decisão do dono do dado
 * e não reescreve o extrato (valor, data e contraparte continuam os mesmos). Num lançamento do
 * Mercado Pago, o provedor continua informando a situação — mas só sobrescreve o que você não
 * assumiu (ver o `userEdited`).
 */
export const FACT_FIELDS = [
  'amount',
  'date',
  'type',
  'accountId',
  'toAccountId',
  'cardId',
] as const;
// ⚙️ [FIM: LIB - TRANSACTIONSOURCE - IS IMPORTED]

// ⚙️ [INÍCIO: LIB - TRANSACTIONSOURCE - FACT FIELD]
export type FactField = (typeof FACT_FIELDS)[number];

export const FACT_LOCK_MESSAGE =
  'Lançamento importado é um fato: valor, data, tipo e conta não mudam. Só o título, a categoria e as anotações podem ser ajustados.';

/** Mesma regra, para o caso em que a transferência entre contas próprias libera o TIPO (§47). */
export const FACT_LOCK_MESSAGE_TRANSFERENCIA =
  'Lançamento importado é um fato: valor, data e conta não mudam. Nesta transferência entre contas próprias o tipo pode ser ajustado — a outra conta não é conhecida.';

/**
 * MARCA da transferência entre contas do PRÓPRIO titular (§47). É gravada na importação
 * (Mercado Pago e Open Finance) e espelha `provenance.TAG_TRANSFERENCIA_INTERNA` no servidor.
 */
export const TAG_TRANSFERENCIA_INTERNA = 'transferencia-interna';

/** Chave ESTÁVEL (§48) da categoria "Transferências" — marca os lançamentos anteriores à tag. */
const CHAVE_TRANSFERENCIA = 'transferencias';

/**
 * Fatos que uma transferência entre contas próprias admite ajustar (§47): o TIPO (a ponta única
 * entra como receita/despesa porque a outra conta não é conhecida) e o destino, quando ela vira
 * `transfer`. Espelha `provenance.FATOS_DA_TRANSFERENCIA_INTERNA`.
 */
export const FATOS_DA_TRANSFERENCIA_INTERNA = ['type', 'toAccountId'] as const;

/**
 * Este lançamento é uma transferência entre contas do PRÓPRIO titular (§47)?
 *
 * A marca vem da importação; a chave estável da categoria "Transferências" cobre os lançamentos
 * importados antes de a tag existir — sem migração de dados.
 */
// ⚙️ [FIM: LIB - TRANSACTIONSOURCE - FACT FIELD]
// ⚙️ [INÍCIO: LIB - TRANSACTIONSOURCE - PODE AJUSTAR TIPO]
export function podeAjustarTipo(
  transaction: Pick<Transaction, 'source' | 'tags' | 'categoryId'>,
  categories: Category[] = [],
): boolean {
  if (!isImported(transaction)) return false;
  if ((transaction.tags ?? []).includes(TAG_TRANSFERENCIA_INTERNA)) return true;
  const chave = categories.find((c) => c.id === transaction.categoryId)?.categoryKey;
  return chave === CHAVE_TRANSFERENCIA;
}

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
 *
 * `liberar` são os fatos que ESTE lançamento admite ajustar (ver `FATOS_DA_TRANSFERENCIA_INTERNA`)
 * — hoje só a transferência entre contas próprias, e só o tipo/destino.
 */
export const keepFacts = (
  original: Transaction,
  edited: Transaction,
  options: { liberar?: readonly FactField[] } = {},
): Transaction => {
  if (!isImported(original)) return edited;
  const liberados = new Set<FactField>(options.liberar ?? []);
  const preservado: Transaction = { ...edited };
  if (!liberados.has('type')) preservado.type = original.type;
  if (!liberados.has('amount')) preservado.amount = original.amount;
  if (!liberados.has('date')) preservado.date = original.date;
  if (!liberados.has('accountId')) preservado.accountId = original.accountId;
  if (!liberados.has('toAccountId')) preservado.toAccountId = original.toAccountId;
  if (!liberados.has('cardId')) preservado.cardId = original.cardId;
  return preservado;
};

/**
 * Mudança em LOTE sobre os alvos selecionados (`{ categoryId }`, `{ status }`, ...).
 *
 * Cada alvo passa por `keepFacts` (§50): o lote NUNCA reescreve valor, data, tipo, conta ou
 * cartão de um lançamento importado — só o que é do usuário muda. Sem isso, "aplicar em lote"
 * seria um caminho paralelo de edição, fora da regra do modal.
 */
// ⚙️ [FIM: LIB - TRANSACTIONSOURCE - PODE AJUSTAR TIPO]
// ⚙️ [INÍCIO: LIB - TRANSACTIONSOURCE - MUDANCA EM LOTE]
export function mudancaEmLote(
  alvos: Transaction[],
  mudanca: Partial<Transaction>,
  options: { liberar?: readonly FactField[] } = {},
): Transaction[] {
  return alvos.map((alvo) => keepFacts(alvo, { ...alvo, ...mudanca }, options));
}
// ⚙️ [FIM: LIB - TRANSACTIONSOURCE - MUDANCA EM LOTE]
// ⚙️ [FIM: LIB - TRANSACTIONSOURCE]

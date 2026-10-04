// ⚙️ [INÍCIO: LIB - TRANSACTIONSOURCE]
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
  detected: 'Identificada pelo app',
  manual: 'Definida por você',
  system: 'Decisão do sistema',
};

export const categorySourceLabel = (source?: string): string =>
  (source && CATEGORY_SOURCE_LABEL[source]) || 'Automática';

/**
 * §64 — "SEM CATEGORIA" aos olhos do produto: vazio OU o chute final antigo ("primeira do tipo",
 * `categorySource === 'fallback'`). É a MESMA régua do filtro `?semCategoria=true` do servidor — a
 * linha entra na fatia "Não categorizadas" e deve ser EXIBIDA como tal. Antes a coluna mostrava o
 * nome da categoria do CHUTE (o `categoryId` que o fallback gravou), contradizendo o filtro.
 */
export const estaSemCategoria = (
  transaction: Pick<Transaction, 'categoryId' | 'categorySource'>,
): boolean => !transaction.categoryId || transaction.categorySource === 'fallback';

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
 * São fatos o **valor**, a **data** e o **cartão**. O **tipo**, o **destino** e a **conta de
 * ORIGEM** NÃO estão aqui: a direção de uma ponta única (transferência entre contas próprias) é
 * leitura nossa, não fato do extrato — quem sabe de onde o dinheiro saiu de verdade é o dono do
 * dado. O valor de ORIGEM da conta fica guardado em `originalAccountId` (fato no servidor).
 *
 * A **situação** (`status`) também NÃO está: corrigir "pendente → pago" é decisão de quem
 * organiza e não reescreve o extrato (valor, data e contraparte continuam os mesmos). Num
 * lançamento do Mercado Pago, o provedor continua informando a situação — mas só sobrescreve o
 * que você não assumiu (ver o `userEdited`).
 */
export const FACT_FIELDS = ['amount', 'date', 'cardId'] as const;
// ⚙️ [FIM: LIB - TRANSACTIONSOURCE - IS IMPORTED]

// ⚙️ [INÍCIO: LIB - TRANSACTIONSOURCE - FACT FIELD]
export type FactField = (typeof FACT_FIELDS)[number];

export const FACT_LOCK_MESSAGE =
  'Lançamento importado: valor, data e cartão vêm do extrato e não mudam. Tipo, conta de origem, destino, título, categoria e anotações são a sua organização — e o vínculo com a importação fica registrado.';
// ⚙️ [FIM: LIB - TRANSACTIONSOURCE - FACT FIELD]
// ⚙️ [INÍCIO: LIB - TRANSACTIONSOURCE - KEEP FACTS]

/** Este campo é um FATO que precisa ser travado (só quando o lançamento é importado)? */
export const isLockedFact = (
  field: FactField,
  transaction?: Pick<Transaction, 'source' | 'tags'> | null,
): boolean => Boolean(transaction && isImported(transaction) && FACT_FIELDS.includes(field));

/**
 * Devolve o lançamento com os FATOS e o VÍNCULO do original preservados (§50/§53).
 *
 * Cai na mesma regra do backend, mas no cliente: mesmo que algum campo travado escape pela
 * interface, o que é gravado continua sendo o fato do extrato. Tipo, destino e a CONTA de origem
 * NÃO são revertidos: são a organização do usuário (§47) — o vínculo abaixo é o que mantém o
 * rastro de onde a linha veio.
 *
 * O VÍNCULO (`importJobId`, `externalId`, `fitid`, `originalDescription`) é preservado mesmo
 * quando todo o resto muda — é ele que mantém o lançamento rastreável até a importação original
 * (o painel Origem da tela usa exatamente esses campos).
 */
export const keepFacts = (original: Transaction, edited: Transaction): Transaction => {
  if (!isImported(original)) return edited;
  return {
    ...edited,
    // FATOS do extrato: aconteceram, não se reescrevem. A CONTA de origem NÃO entra (§47): o
    // usuário pode ajustá-la (o valor de ORIGEM continua em `originalAccountId`, no servidor).
    amount: original.amount,
    date: original.date,
    cardId: original.cardId,
    // VÍNCULO com a importação: o rastro nunca se perde.
    importJobId: original.importJobId,
    externalId: original.externalId,
    fitid: original.fitid,
    originalDescription: original.originalDescription,
  };
};

/**
 * Mudança em LOTE sobre os alvos selecionados (`{ categoryId }`, `{ status }`, ...).
 *
 * Cada alvo passa por `keepFacts` (§50): o lote NUNCA reescreve valor, data ou cartão de
 * um lançamento importado — só o que é do usuário muda (tipo, conta de origem, destino, título,
 * categoria, situação). Sem isso, "aplicar em lote" seria um caminho paralelo de edição, fora da regra do
 * modal.
 */
// ⚙️ [FIM: LIB - TRANSACTIONSOURCE - KEEP FACTS]
// ⚙️ [INÍCIO: LIB - TRANSACTIONSOURCE - MUDANCA EM LOTE]
export function mudancaEmLote(alvos: Transaction[], mudanca: Partial<Transaction>): Transaction[] {
  return alvos.map((alvo) => keepFacts(alvo, { ...alvo, ...mudanca }));
}
// ⚙️ [FIM: LIB - TRANSACTIONSOURCE - MUDANCA EM LOTE]
// ⚙️ [FIM: LIB - TRANSACTIONSOURCE]

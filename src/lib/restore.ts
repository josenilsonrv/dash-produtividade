// ⚙️ [INÍCIO: LIB - RESTORE]
import type { Category, CategoryKeyword, CategoryRule, Transaction } from '../types/index.ts';
import { resolveCategory } from './categorizer.ts';
import { categoriaDeSistema } from './transactionSource.ts';

/**
 * RESTAURAR (§53) — as duas opções que a janela de edição oferece.
 *
 * O que veio do provedor é FATO (§50) e não se reescreve. Mas duas coisas são **do usuário** e
 * podem ser devolvidas ao estado original:
 *
 * - **`categories`** — desfaz a escolha manual e volta à **categorização automática**, pelo mesmo
 *   caminho que a importação usa: regra permanente > categoria aprendida > palavras-chave >
 *   primeira do tipo. Nada é inventado: é o que o app decidiria hoje se o lançamento chegasse agora.
 * - **`data`** — devolve o **título original** (a legenda que veio do banco/arquivo) e reclassifica
 *   a partir dele, porque a regra é casada com o nome. Só o que é do usuário é mexido: os fatos
 *   (valor, data, tipo, conta) continuam intocados.
 *
 * Função **pura**: a tela só aplica o resultado com `updateTransaction`.
 */

// ⚙️ [INÍCIO: LIB - RESTORE - RESTORE SCOPE]
export type RestoreScope = 'categories' | 'data';
// ⚙️ [FIM: LIB - RESTORE - RESTORE SCOPE]

// ⚙️ [INÍCIO: LIB - RESTORE - RESTORE INPUT]
export interface RestoreInput {
  transaction: Transaction;
  categories: Category[];
  transactions: Transaction[];
  rules?: CategoryRule[];
  /** Dicionário de palavras-chave (§P12) — o de/para vem do DADO, não do código. */
  keywords?: CategoryKeyword[];
}

/** O nome pelo qual as regras são casadas: o original quando existe, senão o título atual. */
const nomeDeOrigem = (t: Transaction): string =>
  t.originalDescription?.trim() || t.description;

/**
 * O que o "Restaurar" devolve. `null` = não há o que restaurar (a tela avisa em vez de gravar
 * um valor igual ao que já estava lá).
 */
// ⚙️ [FIM: LIB - RESTORE - RESTORE INPUT]
// ⚙️ [INÍCIO: LIB - RESTORE - RESTORED TRANSACTION]
export function restoredTransaction(
  scope: RestoreScope,
  { transaction, categories, transactions, rules = [], keywords = [] }: RestoreInput,
): Partial<Transaction> | null {
  // Transferência não tem categoria (o par é identificado pelo grupo, §52).
  if (transaction.type === 'transfer') return null;

  const decisao = resolveCategory(
    nomeDeOrigem(transaction),
    transaction.type,
    categories,
    transactions,
    rules,
    transaction.source,
    keywords,
  );
  const categoriaAutomatica =
    decisao.categoryId && decisao.categoryId !== transaction.categoryId
      ? { categoryId: decisao.categoryId, categorySource: decisao.source }
      : {};

  if (scope === 'categories') {
    // §M9/D4: decisão de SISTEMA é estrutural (folha/estoque/lucros/recebíveis) — o "Restaurar"
    // NÃO a desfaz. `manual` continua restaurável: restaurar é o desfazer explícito do usuário.
    if (categoriaDeSistema(transaction.categorySource)) return null;
    // §47: "Identificada pelo app" (transferência entre contas próprias) não é escolha do
    // usuário nem resultado da cadeia (regra/palavra-chave/aprendizado): não há o que restaurar.
    if (transaction.categorySource === 'detected') return null;
    // Só faz sentido quando houve escolha manual (ou quando a categoria automática mudou).
    if (!decisao.categoryId) return null;
    if (transaction.categorySource !== 'manual' && !categoriaAutomatica.categoryId) return null;
    return { categoryId: decisao.categoryId, categorySource: decisao.source };
  }

  // Devolver o título original NÃO pode reclassificar uma decisão de sistema (§M9/D4).
  const podeReclassificar = !categoriaDeSistema(transaction.categorySource);
  const original = transaction.originalDescription?.trim();
  const devolveNome = Boolean(original) && original !== transaction.description;
  if (!devolveNome && !(podeReclassificar && categoriaAutomatica.categoryId)) return null;

  return {
    ...(devolveNome ? { description: original } : {}),
    ...(podeReclassificar ? categoriaAutomatica : {}),
  };
}
// ⚙️ [FIM: LIB - RESTORE - RESTORED TRANSACTION]
// ⚙️ [FIM: LIB - RESTORE]

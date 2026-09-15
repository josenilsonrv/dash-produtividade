import type { Category, CategoryRule, Transaction } from '../types/index.ts';
import { resolveCategory } from './categorizer.ts';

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

export type RestoreScope = 'categories' | 'data';

export interface RestoreInput {
  transaction: Transaction;
  categories: Category[];
  transactions: Transaction[];
  rules?: CategoryRule[];
}

/** O nome pelo qual as regras são casadas: o original quando existe, senão o título atual. */
const nomeDeOrigem = (t: Transaction): string =>
  t.originalDescription?.trim() || t.description;

/**
 * O que o "Restaurar" devolve. `null` = não há o que restaurar (a tela avisa em vez de gravar
 * um valor igual ao que já estava lá).
 */
export function restoredTransaction(
  scope: RestoreScope,
  { transaction, categories, transactions, rules = [] }: RestoreInput,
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
  );
  const categoriaAutomatica =
    decisao.categoryId && decisao.categoryId !== transaction.categoryId
      ? { categoryId: decisao.categoryId, categorySource: decisao.source }
      : {};

  if (scope === 'categories') {
    // Só faz sentido quando houve escolha manual (ou quando a categoria automática mudou).
    if (!decisao.categoryId) return null;
    if (transaction.categorySource !== 'manual' && !categoriaAutomatica.categoryId) return null;
    return { categoryId: decisao.categoryId, categorySource: decisao.source };
  }

  const original = transaction.originalDescription?.trim();
  const devolveNome = Boolean(original) && original !== transaction.description;
  if (!devolveNome && !categoriaAutomatica.categoryId) return null;

  return {
    ...(devolveNome ? { description: original } : {}),
    ...categoriaAutomatica,
  };
}

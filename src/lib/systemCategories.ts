// ⚙️ [INÍCIO: LIB - SYSTEMCATEGORIES]
import type { Category } from '../types/index.ts';

/**
 * Categorias de SISTEMA no modo local (§R1) — porte de `backend/app/domain/system_categories.py`.
 *
 * São as categorias que o próprio app cria para si: o Estoque precisa de onde lançar a compra e a
 * venda; a Folha, de onde lançar o salário. Pedir que a pessoa invente um nome antes de usar o
 * recurso é atrito à toa.
 *
 * A identidade é a **chave estável** (`categoryKey`) — nunca o nome. Se o usuário tiver uma
 * categoria chamada "Estoque" que não seja a de sistema, ela é ignorada.
 */

export const CHAVE_ESTOQUE = 'estoque';
export const CHAVE_FOLHA = 'folha';
export const CHAVE_SALDO_INICIAL = 'saldo-inicial';

/** Definição de uma categoria de sistema (o que criar na primeira vez que faltar). */
export interface DefinicaoDeCategoriaSistema {
  chave: string;
  nome: string;
  type: Category['type'];
  icon: Category['icon'];
  color: string;
}

export const DEFINICAO_ESTOQUE: DefinicaoDeCategoriaSistema = {
  chave: CHAVE_ESTOQUE,
  nome: 'Estoque',
  type: 'expense',
  icon: 'basket',
  color: '#f97316',
};

export const DEFINICAO_FOLHA: DefinicaoDeCategoriaSistema = {
  chave: CHAVE_FOLHA,
  nome: 'Folha de pagamento',
  type: 'expense',
  icon: 'users',
  color: '#0ea5e9',
};

/** Categoria de sistema pela chave estável — `undefined` quando ainda não existe. */
export const DEFINICAO_SALDO_INICIAL: DefinicaoDeCategoriaSistema = {
  chave: CHAVE_SALDO_INICIAL,
  nome: 'Saldo inicial',
  type: 'income',
  icon: 'wallet',
  color: '#3b82f6',
};

export const categoriaDeSistema = (
  categories: Category[],
  chave: string,
): Category | undefined =>
  categories.find((categoria) => (categoria.categoryKey ?? '') === chave);

/** Monta a categoria para criar (sem `id`): o chamador gera o id pelo ponto único. */
export const novaCategoriaDeSistema = (
  definicao: DefinicaoDeCategoriaSistema,
): Omit<Category, 'id'> => ({
  name: definicao.nome,
  type: definicao.type,
  icon: definicao.icon,
  color: definicao.color,
  categoryKey: definicao.chave,
  subcategories: [],
});
// ⚙️ [FIM: LIB - SYSTEMCATEGORIES]

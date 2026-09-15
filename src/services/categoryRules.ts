import { api } from './api.ts';
import { db } from './db.ts';
import type { CategoryRule, CategoryRuleInput } from '../types/index.ts';

/**
 * Camada das regras de categorização persistente (§45).
 *
 * Criar uma regra tem efeito no SERVIDOR (ela pode reclassificar os lançamentos
 * existentes), então passa por `api.post` em vez do `create` da coleção genérica — e a
 * resposta diz quantos lançamentos foram ajustados. As demais operações (pausar, excluir)
 * usam a coleção, que já cuida do cache e da fila de escrita.
 */

export interface CategoryRuleResult {
  rule: CategoryRule;
  created: boolean;
  /** Quantos lançamentos existentes foram reclassificados (`applyNow`). */
  applied: number;
}

/** Cria a regra aprendida uma vez e recarrega o cache local. */
export async function createCategoryRule(input: CategoryRuleInput): Promise<CategoryRuleResult> {
  const resposta = await api.post<CategoryRuleResult>('/categoryRules', input);
  await db.categoryRules.sync();
  return resposta;
}

/** Pausa/reativa a regra (a categoria e os lançamentos ficam como estão). */
export function setCategoryRuleActive(rule: CategoryRule, active: boolean): void {
  db.categoryRules.update(rule.id, { active });
}

/** Remove a regra (não mexe na categoria nem nos lançamentos já feitos). */
export function removeCategoryRule(id: string): void {
  db.categoryRules.remove(id);
}

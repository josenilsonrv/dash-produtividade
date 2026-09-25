// 🔄 [INÍCIO: SERVIÇO - CATEGORYRULES]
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
  /**
   * Quantos lançamentos a regra alcançaria, mas foram **respeitados** por já terem sido editados
   * pelo usuário (`userEdited`, §50) — o efeito fica auditável na mensagem.
   */
  ignored?: number;
}

/** Cria a regra aprendida uma vez e recarrega o cache local. */
export async function createCategoryRule(input: CategoryRuleInput): Promise<CategoryRuleResult> {
  const resposta = await api.post<CategoryRuleResult>('/categoryRules', input);
  await db.categoryRules.sync();
  return resposta;
}

/**
 * Atualiza a regra na coleção (write-through).
 *
 * Usada para mudar a categoria, o tipo, a origem ou o estado ativa/pausada. Note que editar
 * NÃO reaplica a regra ao histórico: os lançamentos já categorizados ficam como estão.
 */
export function updateCategoryRule(rule: CategoryRule): void {
  db.categoryRules.update(rule.id, rule);
}

/** Remove a regra (não mexe na categoria nem nos lançamentos já feitos). */
export function removeCategoryRule(id: string): void {
  db.categoryRules.remove(id);
}
// 🔄 [FIM: SERVIÇO - CATEGORYRULES]

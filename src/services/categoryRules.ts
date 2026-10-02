// 🔄 [INÍCIO: SERVIÇO - CATEGORYRULES]
import { api } from './api.ts';
import { db } from './db.ts';
import type { AlcanceDaRegra } from '../lib/categorizer.ts';
import type { CategoryRule, CategoryRuleInput } from '../types/index.ts';

/**
 * Camada das regras de categorização persistente (§45).
 *
 * Criar uma regra tem efeito no SERVIDOR (ela pode reclassificar os lançamentos
 * existentes), então passa por `api.post` em vez do `create` da coleção genérica — e a
 * resposta diz quantos lançamentos foram ajustados. As demais operações (pausar, excluir)
 * usam a coleção, que já cuida do cache e da fila de escrita.
 */

// 🔄 [INÍCIO: SERVIÇO - CATEGORYRULES - CATEGORY RULE RESULT]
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
  /**
   * Aviso do SERVIDOR (§47): origem = destino na transferência vira **crédito sem contrapartida**
   * (conta como RECEITA e soma no Saldo). Vem `null` quando não há o que avisar.
   */
  warning?: string | null;
}

/** Cria a regra aprendida uma vez e recarrega o cache local. */
// 🔄 [FIM: SERVIÇO - CATEGORYRULES - CATEGORY RULE RESULT]
// 🔄 [INÍCIO: SERVIÇO - CATEGORYRULES - CREATE CATEGORY RULE]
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
// 🔄 [FIM: SERVIÇO - CATEGORYRULES - CREATE CATEGORY RULE]
// 🔄 [INÍCIO: SERVIÇO - CATEGORYRULES - UPDATE CATEGORY RULE]
export function updateCategoryRule(rule: CategoryRule): void {
  db.categoryRules.update(rule.id, rule);
}

/** Remove a regra (não mexe na categoria nem nos lançamentos já feitos). */
// 🔄 [FIM: SERVIÇO - CATEGORYRULES - UPDATE CATEGORY RULE]
// 🔄 [INÍCIO: SERVIÇO - CATEGORYRULES - REMOVE CATEGORY RULE]
export function removeCategoryRule(id: string): void {
  db.categoryRules.remove(id);
}
// 🔄 [FIM: SERVIÇO - CATEGORYRULES - REMOVE CATEGORY RULE]

// 🔄 [INÍCIO: SERVIÇO - CATEGORYRULES - FETCH RULE PREVIEW]
/**
 * Prévia do ALCANCE de uma palavra de regra (§45): quantos lançamentos já existentes ela pegaria.
 *
 * O cálculo é do SERVIDOR (`GET /api/categoryRules/preview`, dono `domain/categorization.py::
 * alcance_da_regra`, paridade em `test_categorization_parity.py`) — a tela deixa de varrer a coleção
 * inteira de `transactions` só para contar o que a regra pegaria.
 */
export function fetchRulePreview(
  workspaceId: string,
  key: string,
  type: CategoryRule['type'],
): Promise<AlcanceDaRegra> {
  const parametros = new URLSearchParams({ workspaceId, key, type });
  return api.get<AlcanceDaRegra>(`/categoryRules/preview?${parametros.toString()}`);
}
// 🔄 [FIM: SERVIÇO - CATEGORYRULES - FETCH RULE PREVIEW]
// 🔄 [FIM: SERVIÇO - CATEGORYRULES]

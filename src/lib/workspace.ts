// ⚙️ [INÍCIO: LIB - WORKSPACE]
/**
 * Escolha do workspace atual.
 *
 * O id NUNCA pode ser inventado: toda escrita vai para a API com `workspaceId`, e o backend
 * recusa (403) um workspace que não pertença ao usuário autenticado. Então a escolha sai
 * SEMPRE da lista que veio do servidor — a preferência salva só decide dentro dela.
 */
import type { Workspace } from '../types/index.ts';

/**
 * Devolve o workspace que deve estar ativo.
 *
 * - `idSalvo` ainda existe na lista? É ele (a pessoa continua onde estava).
 * - Senão, o primeiro da lista (o escolhido foi removido ou o cache era de outro usuário).
 * - Lista vazia? `null` — não há workspace nenhum para usar.
 */
export function escolherWorkspace(lista: Workspace[], idSalvo: string): Workspace | null {
  if (lista.length === 0) return null;
  return lista.find((workspace) => workspace.id === idSalvo) ?? lista[0];
}
// ⚙️ [FIM: LIB - WORKSPACE]

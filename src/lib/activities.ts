// ⚙️ [INÍCIO: LIB - ACTIVITIES]
/**
 * ATIVIDADES — operações LONGAS que o app mostra na faixa global ("o que está acontecendo").
 *
 * O sintoma relatado era: desfazer importação, conciliar em lote, sincronizar e excluir em lote
 * demoravam e **não diziam o que estavam fazendo** — a única faixa global só mostrava
 * "Sincronizando…" (contagem de requisições em voo). Uma ATIVIDADE é um rótulo NOMEADO do trabalho,
 * opcionalmente com progresso (`processed`/`total`), publicado no `SyncStatus` (`collection.ts`) para
 * o `SyncBanner` desenhar.
 *
 * Módulo PURO (sem React): a régua do progresso e o texto podem ser testados sem DOM.
 */

/** Distância que o valor pode ter do rótulo — usada pelo smoke para achar o bloco sem backend. */
// ⚙️ [INÍCIO: LIB - ACTIVITIES - ATIVIDADE]
export interface Activity {
  /** Identificador do PONTO da operação (ex.: `exclusao-em-lote`, `desfazer-importacao`). */
  id: string;
  /** O que está sendo feito, para o usuário ler (ex.: "Excluindo 80 lançamentos"). */
  label: string;
  /** Detalhe da etapa atual (ex.: "Gravando os lançamentos") — opcional. */
  stage?: string;
  /** Quanto já saiu do caminho (denominador `total`). */
  processed?: number;
  /** Tamanho do trabalho — sem ele a barra fica indeterminada (spinner + rótulo). */
  total?: number;
}
// ⚙️ [FIM: LIB - ACTIVITIES - ATIVIDADE]

// ⚙️ [INÍCIO: LIB - ACTIVITIES - PROGRESSO DA ATIVIDADE]
/**
 * Progresso da atividade em % (0-100). Sem `total` (ainda não dá para medir) fica em 0 — a tela
 * mostra só o rótulo. Mesma régua de `importStatus.progressoDoLote`.
 */
export function progressoDaAtividade(activity: { total?: number; processed?: number }): number {
  const total = Math.max(0, Number(activity.total ?? 0));
  const feitos = Math.max(0, Number(activity.processed ?? 0));
  if (total <= 0) return 0;
  return Math.min(100, Math.round((feitos / total) * 100));
}
// ⚙️ [FIM: LIB - ACTIVITIES - PROGRESSO DA ATIVIDADE]

// ⚙️ [INÍCIO: LIB - ACTIVITIES - TEXTO DA ATIVIDADE]
/** Texto do rótulo com a etapa (quando houver): "Excluindo lançamentos — gravando…". */
export function textoDaAtividade(activity: Activity): string {
  return activity.stage ? `${activity.label} — ${activity.stage}` : activity.label;
}
// ⚙️ [FIM: LIB - ACTIVITIES - TEXTO DA ATIVIDADE]
// ⚙️ [FIM: LIB - ACTIVITIES]

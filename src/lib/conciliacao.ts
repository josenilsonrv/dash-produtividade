// ⚙️ [INÍCIO: LIB - CONCILIACAO]
/**
 * Regras PURAS da Conciliação em CASCATA (§44) — sem React/DOM.
 *
 * A cascata tem ETAPAS fixas e a ordem importa: TRIAGEM → RECEITA → TRANSFERÊNCIA → CATEGORIA →
 * CONCLUÍDO. Aqui vivem os rótulos, a ordem e o "sugerido" de cada etapa (a CONTA que já vem
 * pré-selecionada na receita, por exemplo).
 */
import type { EtapaDaConciliacao } from '../services/conciliation.ts';
import type { Account, Transaction } from '../types/index.ts';

/** A ordem em que a cascata é desenhada (triagem primeiro; concluídos por último). */
// ⚙️ [INÍCIO: LIB - CONCILIACAO - ORDEM]
export const ORDEM_DA_CASCATA: EtapaDaConciliacao[] = [
  'triagem',
  'receita',
  'transferencia',
  'categoria',
  'concluido',
];
// ⚙️ [FIM: LIB - CONCILIACAO - ORDEM]

/** Título de cada bloco. */
// ⚙️ [INÍCIO: LIB - CONCILIACAO - ROTULOS]
export const TITULO_DA_ETAPA: Record<EtapaDaConciliacao, string> = {
  triagem: 'Triagem',
  receita: 'Receita — definir a conta',
  transferencia: 'Transferência — definir as pontas',
  categoria: 'Categorias',
  concluido: 'Concluídos',
};

/** Frase de apoio de cada bloco. */
export const DESCRICAO_DA_ETAPA: Record<EtapaDaConciliacao, string> = {
  triagem: 'Diga o que cada lançamento importado/sincronizado é: receita, transferência ou despesa.',
  receita: 'Escolha em qual conta o dinheiro entrou.',
  transferencia: 'Defina a conta de ORIGEM (o que sai) e de DESTINO (o que entra).',
  categoria: 'Dê uma categoria às despesas e às receitas.',
  concluido: 'Revisados — já saíram da cascata.',
};
// ⚙️ [FIM: LIB - CONCILIACAO - ROTULOS]

/** O item já terminou a cascata? */
// ⚙️ [INÍCIO: LIB - CONCILIACAO - ESTA CONCLUIDO]
export function estaConcluido(item: Pick<Transaction, 'reconciled'> & { etapa?: EtapaDaConciliacao }): boolean {
  return item.etapa === 'concluido' || Boolean(item.reconciled);
}
// ⚙️ [FIM: LIB - CONCILIACAO - ESTA CONCLUIDO]

/**
 * A CONTA que já vem pré-selecionada na etapa RECEITA (§44): a conta do próprio lançamento quando
 * ela existe; senão a primeira CONTA CORRENTE (é onde o dinheiro "pago/recebido" vive, §59); e,
 * em último caso, a primeira conta do workspace. O usuário confirma com um clique — mas pode
 * trocar.
 */
// ⚙️ [INÍCIO: LIB - CONCILIACAO - CONTA SUGERIDA]
export function contaSugerida(
  item: Pick<Transaction, 'accountId'>,
  contas: Account[],
): string {
  if (item.accountId && contas.some((c) => c.id === item.accountId)) return item.accountId;
  const corrente = contas.find((c) => c.type === 'checking');
  return corrente?.id ?? contas[0]?.id ?? '';
}
// ⚙️ [FIM: LIB - CONCILIACAO - CONTA SUGERIDA]
// ⚙️ [FIM: LIB - CONCILIACAO]
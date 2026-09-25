// ⚙️ [INÍCIO: LIB - INVENTORYLAUNCH]
import type { Transaction } from '../types/index.ts';
import {
  chaveDoLancamento,
  lancamentoDoMovimento,
  naturezaDoMovimento,
  valorDoMovimento,
} from './inventoryFlow.ts';
import type {
  ContextoDoLancamento,
  MovimentoDeEstoque,
  ProdutoDeEstoque,
} from './inventoryFlow.ts';

/**
 * Decisão de lançar uma movimentação de estoque no financeiro (§54/R2).
 *
 * A regra de negócio fica PURA aqui — sem depender de `db`, React ou estado — para ser testável
 * isoladamente. O chamador (AppContext) só resolve o que falta antes de gravar:
 *
 * - `PRECISA_CONTA`: ainda não há conta (buscar a padrão do perfil);
 * - `PRECISA_CATEGORIA`: ainda não há categoria (usar/criar a de sistema "Estoque").
 *
 * As recusas (`ja_lancado`, `movimento_sem_produto`, `movimento_sem_dinheiro`) valem como
 * resposta final: nada é gravado.
 */

// ⚙️ [INÍCIO: LIB - INVENTORYLAUNCH - DECISAO DE LANCAMENTO]
export interface DecisaoDeLancamento {
  created: boolean;
  reason: string;
  transaction?: Transaction;
}

export const PRECISA_CONTA = 'precisa_conta';
export const PRECISA_CATEGORIA = 'precisa_categoria';
// ⚙️ [FIM: LIB - INVENTORYLAUNCH - DECISAO DE LANCAMENTO]

// ⚙️ [INÍCIO: LIB - INVENTORYLAUNCH - DECIDIR LANCAMENTO DE ESTOQUE]
export function decidirLancamentoDeEstoque(
  produto: ProdutoDeEstoque | undefined,
  movimentacao: MovimentoDeEstoque,
  contexto: ContextoDoLancamento,
  chavesExistentes: ReadonlySet<string>,
): DecisaoDeLancamento {
  // 1) Idempotência: a chave é a própria movimentação — registrar duas vezes não duplica.
  if (chavesExistentes.has(chaveDoLancamento(movimentacao))) {
    return { created: false, reason: 'ja_lancado' };
  }
  // 2) Sem produto não há valor a lançar.
  if (!produto) return { created: false, reason: 'movimento_sem_produto' };
  // 3) Perda/quebra/ajuste mexem só na QUANTIDADE: recusa ANTES de demandar conta/categoria.
  if (naturezaDoMovimento(movimentacao) === null || valorDoMovimento(produto, movimentacao) <= 0) {
    return { created: false, reason: 'movimento_sem_dinheiro' };
  }
  // 4) Conta e categoria: o chamador resolve os padrões quando faltam.
  if (!contexto.accountId) return { created: false, reason: PRECISA_CONTA };
  if (!contexto.categoryId) return { created: false, reason: PRECISA_CATEGORIA };

  const transaction = lancamentoDoMovimento(produto, movimentacao, contexto);
  if (!transaction) return { created: false, reason: 'movimento_sem_dinheiro' };
  return { created: true, reason: '', transaction };
}
// ⚙️ [FIM: LIB - INVENTORYLAUNCH - DECIDIR LANCAMENTO DE ESTOQUE]
// ⚙️ [FIM: LIB - INVENTORYLAUNCH]

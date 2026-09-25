// ⚙️ [INÍCIO: LIB - INVENTORYFLOW]
import type { Transaction, TransactionSource } from '../types/index.ts';

/**
 * ESTOQUE no modo local (§54) — porte de `backend/app/domain/inventory.py`.
 *
 * A regra não vem da tela de origem: vem de **para onde o dinheiro foi**.
 *
 * - comprou de um fornecedor que não existe no app -> o dinheiro **saiu** -> **custo**;
 * - vendeu para um cliente que não existe no app -> o dinheiro **entrou** -> **receita**;
 * - perdeu/quebrou/ajustou inventário -> o dinheiro **não andou** -> **nenhum lançamento**.
 *
 * A DRE fica na forma padrão (sem competência/CMV). O modo local usa ESTE módulo para o cálculo
 * e a chave de idempotência — o mesmo que o servidor faz, para os dois nunca divergirem.
 */

/** Fonte dos lançamentos calculados pelo estoque (família de `receivable`/`profit`). */
export const SOURCE_ESTOQUE: TransactionSource = 'stock';

/** Motivos que mexem só na QUANTIDADE (não movem dinheiro, logo não geram lançamento). */
export const MOTIVOS_SEM_DINHEIRO = ['perda', 'quebra', 'ajuste', 'inventario', 'inventário'] as const;

const NATUREZA_POR_TIPO: Record<string, 'income' | 'expense'> = {
  in: 'expense', // entrou mercadoria, saiu dinheiro
  out: 'income', // saiu mercadoria, entrou dinheiro
};

// ⚙️ [INÍCIO: LIB - INVENTORYFLOW - MOVIMENTO DE ESTOQUE]
export interface MovimentoDeEstoque {
  id: string;
  type: string;
  quantity: number;
  date?: string;
  notes?: string | null;
}
// ⚙️ [FIM: LIB - INVENTORYFLOW - MOVIMENTO DE ESTOQUE]

// ⚙️ [INÍCIO: LIB - INVENTORYFLOW - PRODUTO DE ESTOQUE]
export interface ProdutoDeEstoque {
  name?: string;
  cost?: number;
  price?: number;
}
// ⚙️ [FIM: LIB - INVENTORYFLOW - PRODUTO DE ESTOQUE]

// ⚙️ [INÍCIO: LIB - INVENTORYFLOW - CONTEXTO DO LANCAMENTO]
export interface ContextoDoLancamento {
  workspaceId: string;
  accountId: string;
  categoryId: string;
  subcategoryId?: string | null;
  costCenterId?: string | null;
}

/** O motivo é a primeira palavra das observações — mesma leitura do servidor. */
const motivoDe = (movimentacao: MovimentoDeEstoque): string =>
  String(movimentacao.notes ?? '').trim().toLowerCase().split(/\s+/)[0] ?? '';

/** `expense`/`income` — ou `null` quando a movimentação não mexeu no dinheiro. */
// ⚙️ [FIM: LIB - INVENTORYFLOW - CONTEXTO DO LANCAMENTO]
// ⚙️ [INÍCIO: LIB - INVENTORYFLOW - NATUREZA DO MOVIMENTO]
export function naturezaDoMovimento(movimentacao: MovimentoDeEstoque): 'income' | 'expense' | null {
  if ((MOTIVOS_SEM_DINHEIRO as readonly string[]).includes(motivoDe(movimentacao))) return null;
  return NATUREZA_POR_TIPO[movimentacao.type] ?? null;
}

/** Quanto vale em dinheiro: custo de aquisição na entrada, preço de venda na saída. */
// ⚙️ [FIM: LIB - INVENTORYFLOW - NATUREZA DO MOVIMENTO]
// ⚙️ [INÍCIO: LIB - INVENTORYFLOW - VALOR DO MOVIMENTO]
export function valorDoMovimento(produto: ProdutoDeEstoque, movimentacao: MovimentoDeEstoque): number {
  const quantidade = Math.abs(Number(movimentacao.quantity) || 0);
  const unitario = Number((movimentacao.type === 'out' ? produto.price : produto.cost) ?? 0) || 0;
  return Math.round(unitario * quantidade * 100) / 100;
}

/** Chave de idempotência: registrar a mesma movimentação duas vezes não duplica o lançamento. */
export const chaveDoLancamento = (movimentacao: MovimentoDeEstoque): string =>
  `estoque:${movimentacao.id}`;

/**
 * O lançamento que a movimentação gera — ou `null` quando ela não mexe no caixa (ou quando falta
 * conta/categoria: melhor não gravar do que gravar errado).
 */
// ⚙️ [FIM: LIB - INVENTORYFLOW - VALOR DO MOVIMENTO]
// ⚙️ [INÍCIO: LIB - INVENTORYFLOW - LANCAMENTO DO MOVIMENTO]
export function lancamentoDoMovimento(
  produto: ProdutoDeEstoque,
  movimentacao: MovimentoDeEstoque,
  contexto: ContextoDoLancamento,
): Transaction | null {
  const natureza = naturezaDoMovimento(movimentacao);
  const valor = valorDoMovimento(produto, movimentacao);
  if (!natureza || valor <= 0 || !contexto.accountId || !contexto.categoryId) return null;

  const nome = String(produto.name ?? '').trim() || 'Estoque';
  const titulo = `${natureza === 'expense' ? 'Compra' : 'Venda'} de estoque — ${nome}`;
  const chave = chaveDoLancamento(movimentacao);

  return {
    id: chave,
    workspaceId: contexto.workspaceId,
    type: natureza,
    description: titulo,
    // §53: nasce com o nome original — o estoque é gerado pelo app, e o título já é o original.
    originalDescription: titulo,
    amount: valor,
    date: movimentacao.date ?? '',
    categoryId: contexto.categoryId,
    // §M9/D1: a categoria do Estoque é decisão de SISTEMA — nunca reclassificada.
    categorySource: 'system',
    subcategoryId: contexto.subcategoryId ?? undefined,
    costCenterId: contexto.costCenterId ?? undefined,
    accountId: contexto.accountId,
    status: 'paid',
    tags: ['estoque'],
    isFixed: false,
    notes: movimentacao.notes ?? undefined,
    source: SOURCE_ESTOQUE,
    externalId: chave,
    reconciled: true,
  };
}
// ⚙️ [FIM: LIB - INVENTORYFLOW - LANCAMENTO DO MOVIMENTO]
// ⚙️ [FIM: LIB - INVENTORYFLOW]

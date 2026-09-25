// ⚙️ [INÍCIO: LIB - INVENTORYFLOW]
import { describe, expect, it } from 'vitest';
import {
  chaveDoLancamento,
  lancamentoDoMovimento,
  naturezaDoMovimento,
  valorDoMovimento,
} from './inventoryFlow.ts';
import type { MovimentoDeEstoque } from './inventoryFlow.ts';

const PRODUTO = { name: 'Camiseta', cost: 50, price: 100 };

const movimento = (campos: Partial<MovimentoDeEstoque> = {}): MovimentoDeEstoque => ({
  id: 'mov1',
  type: 'in',
  quantity: 10,
  date: '2026-09-10',
  notes: '',
  ...campos,
});

const lancar = (m: MovimentoDeEstoque) =>
  lancamentoDoMovimento(PRODUTO, m, {
    workspaceId: 'w1',
    accountId: 'acc1',
    categoryId: 'catEstoque',
  });

describe('estoque no modo local (§54)', () => {
  it('compra vira custo pelo custo de aquisição', () => {
    const m = movimento({ type: 'in', quantity: 10 });

    expect(naturezaDoMovimento(m)).toBe('expense');
    expect(valorDoMovimento(PRODUTO, m)).toBe(500);

    const lancamento = lancar(m);
    expect(lancamento?.type).toBe('expense');
    expect(lancamento?.amount).toBe(500);
    expect(lancamento?.source).toBe('stock');
    expect(lancamento?.accountId).toBe('acc1');
    // §53: o lançamento nasce com o nome original preenchido.
    expect(lancamento?.originalDescription).toBe(lancamento?.description);
  });

  it('venda vira receita pelo preço de venda', () => {
    const m = movimento({ type: 'out', quantity: 4 });

    expect(naturezaDoMovimento(m)).toBe('income');
    expect(valorDoMovimento(PRODUTO, m)).toBe(400);
    expect(lancar(m)?.type).toBe('income');
  });

  it('perda, quebra e ajuste não geram lançamento', () => {
    for (const motivo of ['perda', 'quebra', 'ajuste', 'inventario']) {
      const m = movimento({ type: 'out', notes: motivo });
      expect(naturezaDoMovimento(m)).toBeNull();
      expect(lancar(m)).toBeNull();
    }
  });

  it('a chave de idempotência vem da movimentação de estoque', () => {
    const m = movimento();
    expect(chaveDoLancamento(m)).toBe('estoque:mov1');
    expect(lancar(m)?.externalId).toBe('estoque:mov1');
    expect(lancar(m)?.id).toBe('estoque:mov1');
  });

  it('não inventa lançamento sem conta ou sem categoria', () => {
    const m = movimento();
    expect(
      lancamentoDoMovimento(PRODUTO, m, { workspaceId: 'w1', accountId: '', categoryId: 'cat1' }),
    ).toBeNull();
    expect(
      lancamentoDoMovimento(PRODUTO, m, { workspaceId: 'w1', accountId: 'acc1', categoryId: '' }),
    ).toBeNull();
  });

  it('quantidade zerada não vale dinheiro', () => {
    expect(lancar(movimento({ quantity: 0 }))).toBeNull();
  });
});
// ⚙️ [FIM: LIB - INVENTORYFLOW]

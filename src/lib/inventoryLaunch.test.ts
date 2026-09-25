// ⚙️ [INÍCIO: LIB - INVENTORYLAUNCH]
import { describe, expect, it } from 'vitest';
import {
  PRECISA_CATEGORIA,
  PRECISA_CONTA,
  decidirLancamentoDeEstoque,
} from './inventoryLaunch.ts';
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

const CONTEXTO = { workspaceId: 'w1', accountId: 'acc1', categoryId: 'catEstoque' };

const decidir = (
  movimentacao: MovimentoDeEstoque = movimento(),
  contexto: Partial<typeof CONTEXTO> = {},
  chaves: string[] = [],
  produto: typeof PRODUTO | undefined = PRODUTO,
) =>
  decidirLancamentoDeEstoque(
    produto,
    movimentacao,
    { ...CONTEXTO, ...contexto },
    new Set(chaves),
  );

describe('decisão de lançar estoque no financeiro (§54/R2)', () => {
  it('lança a compra como custo com a chave de idempotência', () => {
    const decisao = decidir();

    expect(decisao.created).toBe(true);
    expect(decisao.transaction?.type).toBe('expense');
    expect(decisao.transaction?.amount).toBe(500);
    expect(decisao.transaction?.source).toBe('stock');
    expect(decisao.transaction?.externalId).toBe('estoque:mov1');
  });

  it('é idempotente pela chave `estoque:<id>`', () => {
    const decisao = decidir(movimento(), {}, ['estoque:mov1']);

    expect(decisao.created).toBe(false);
    expect(decisao.reason).toBe('ja_lancado');
    expect(decisao.transaction).toBeUndefined();
  });

  it('recusa perda/quebra/ajuste sem sequer pedir conta ou categoria', () => {
    const decisao = decidir(movimento({ type: 'out', notes: 'perda' }), {
      accountId: '',
      categoryId: '',
    });

    expect(decisao.created).toBe(false);
    expect(decisao.reason).toBe('movimento_sem_dinheiro');
  });

  it('recusa sem produto', () => {
    const decisao = decidirLancamentoDeEstoque(undefined, movimento(), CONTEXTO, new Set());

    expect(decisao.reason).toBe('movimento_sem_produto');
  });

  it('pede a conta padrão quando não vem conta', () => {
    expect(decidir(movimento(), { accountId: '' }).reason).toBe(PRECISA_CONTA);
  });

  it('pede a categoria de sistema quando não vem categoria', () => {
    expect(decidir(movimento(), { categoryId: '' }).reason).toBe(PRECISA_CATEGORIA);
  });

  it('não inventa lançamento de quantidade zerada', () => {
    expect(decidir(movimento({ quantity: 0 })).reason).toBe('movimento_sem_dinheiro');
  });
});
// ⚙️ [FIM: LIB - INVENTORYLAUNCH]

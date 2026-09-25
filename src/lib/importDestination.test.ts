// ⚙️ [INÍCIO: LIB - IMPORTDESTINATION]
import { describe, expect, it } from 'vitest';
import { destinoDoLote, montarItensDoLote } from './importDestination.ts';
import type { LinhaDaPrevia } from './importDestination.ts';

const LINHA: LinhaDaPrevia = {
  type: 'expense',
  description: 'Mercado',
  amount: 200,
  date: '2026-09-10',
};

describe('importDestination — destino do lote (§I1)', () => {
  it('destino CARTAO envia o cardId e NÃO o accountId', () => {
    expect(destinoDoLote('card', 'acc1', 'card1')).toEqual({ cardId: 'card1' });
    expect(destinoDoLote('card', 'acc1', 'card1').accountId).toBeUndefined();
  });

  it('destino CONTA envia o accountId e NÃO o cardId', () => {
    expect(destinoDoLote('account', 'acc1', 'card1')).toEqual({ accountId: 'acc1' });
    expect(destinoDoLote('account', 'acc1', 'card1').cardId).toBeUndefined();
  });

  it('sem destino escolhido o campo vai como undefined (não string vazia)', () => {
    expect(destinoDoLote('card', 'acc1', '')).toEqual({ cardId: undefined });
    expect(destinoDoLote('account', '', 'card1')).toEqual({ accountId: undefined });
  });

  it('cada item recebe o portador certo: cartão no modo cartão', () => {
    const itens = montarItensDoLote([LINHA], 'card', 'acc1', 'card1');

    expect(itens).toHaveLength(1);
    expect(itens[0].cardId).toBe('card1');
    expect(itens[0].accountId).toBeUndefined();
    expect(itens[0].tags).toEqual(['importado']);
    expect(itens[0].status).toBe('paid');
  });

  it('cada item recebe o portador certo: conta no modo conta', () => {
    const itens = montarItensDoLote([LINHA], 'account', 'acc1', 'card1');

    expect(itens[0].accountId).toBe('acc1');
    expect(itens[0].cardId).toBeUndefined();
  });

  it('leva as parcelas da prévia da fatura', () => {
    const parcela: LinhaDaPrevia = {
      ...LINHA,
      description: 'TV Samsung',
      installmentGroup: 'card1|tv samsung|10',
      installmentNumber: 3,
      installmentTotal: 10,
    };

    const itens = montarItensDoLote([parcela], 'card', '', 'card1');

    expect(itens[0].installmentNumber).toBe(3);
    expect(itens[0].installmentTotal).toBe(10);
    expect(itens[0].installmentGroup).toBe('card1|tv samsung|10');
  });

  it('só envia o override de categoria quando o usuário escolheu à mão', () => {
    const itens = montarItensDoLote([LINHA, LINHA], 'account', 'acc1', '', { 1: 'cat9' });

    expect(itens[0].categoryId).toBeUndefined();
    expect(itens[1].categoryId).toBe('cat9');
    expect(itens[1].categorySource).toBe('manual');
  });
});
// ⚙️ [FIM: LIB - IMPORTDESTINATION]

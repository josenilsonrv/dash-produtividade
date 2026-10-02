// 🧪 [INÍCIO: TESTE - ACCOUNTMOVEMENT]
import { describe, expect, it } from 'vitest';
import { movimentoDaConta } from './accountMovement.ts';
import type { Transaction } from '../types/index.ts';

/** Lançamento mínimo: só o que o movimento da conta usa. */
const tx = (overrides: Partial<Transaction> = {}): Transaction => ({
  id: 't1',
  type: 'expense',
  description: 'Lançamento',
  amount: 100,
  date: '2026-10-02',
  categoryId: 'cat1',
  accountId: 'a1',
  status: 'paid',
  tags: [],
  isFixed: false,
  ...overrides,
});

// 🧪 [INÍCIO: TESTE - ACCOUNTMOVEMENT - MOVIMENTO DA CONTA]
describe('movimentoDaConta — o que move cada conta', () => {
  it('receita paga credita e despesa paga debita a conta', () => {
    const mov = movimentoDaConta('a1', [
      tx({ id: 'r', type: 'income', amount: 500, accountId: 'a1' }),
      tx({ id: 'd', type: 'expense', amount: 120, accountId: 'a1' }),
    ]);
    expect(mov.entradas).toBe(500);
    expect(mov.saidas).toBe(120);
    expect(mov.movimento).toBe(380);
  });

  it('a transferência debita a ORIGEM e credita o DESTINO (as duas contas veem o movimento)', () => {
    const transferencia = tx({ id: 'tr', type: 'transfer', amount: 1249.2, accountId: 'a1', toAccountId: 'a2' });

    const origem = movimentoDaConta('a1', [transferencia]);
    expect(origem.transferenciasSaiu).toBe(1249.2);
    expect(origem.transferenciasEntrou).toBe(0);
    expect(origem.movimento).toBe(-1249.2);

    const destino = movimentoDaConta('a2', [transferencia]);
    expect(destino.transferenciasEntrou).toBe(1249.2);
    expect(destino.transferenciasSaiu).toBe(0);
    expect(destino.movimento).toBe(1249.2);
  });

  it('quem não é nenhuma das pontas não vê nada', () => {
    const mov = movimentoDaConta('a3', [
      tx({ id: 'tr', type: 'transfer', amount: 50, accountId: 'a1', toAccountId: 'a2' }),
    ]);
    expect(mov).toEqual({ entradas: 0, saidas: 0, transferenciasEntrou: 0, transferenciasSaiu: 0, movimento: 0 });
  });

  it('transferência com a MESMA conta nas duas pontas (§47) só CREDITA o destino', () => {
    const mov = movimentoDaConta('a1', [
      tx({ id: 'tr', type: 'transfer', amount: 300, accountId: 'a1', toAccountId: 'a1' }),
    ]);
    expect(mov.transferenciasEntrou).toBe(300);
    expect(mov.transferenciasSaiu).toBe(0);
    expect(mov.movimento).toBe(300);
  });

  it('pendente, atrasado e cancelado não movem a conta (só o PAGO move)', () => {
    const mov = movimentoDaConta('a1', [
      tx({ id: 'p', type: 'expense', amount: 90, status: 'pending' }),
      tx({ id: 'o', type: 'expense', amount: 90, status: 'overdue' }),
      tx({ id: 'c', type: 'expense', amount: 90, status: 'cancelled' }),
      tx({ id: 't', type: 'transfer', amount: 90, status: 'pending', accountId: 'a1', toAccountId: 'a2' }),
    ]);
    expect(mov).toEqual({ entradas: 0, saidas: 0, transferenciasEntrou: 0, transferenciasSaiu: 0, movimento: 0 });
  });

  it('compra no CARTÃO não move a conta (§D2), mesmo paga', () => {
    const mov = movimentoDaConta('a1', [
      tx({ id: 'cartao', type: 'expense', amount: 200, accountId: 'a1', cardId: 'card1' }),
    ]);
    expect(mov.saidas).toBe(0);
    expect(mov.movimento).toBe(0);
  });

  it('sem conta escolhida o movimento é zero (não soma o mundo)', () => {
    const mov = movimentoDaConta('', [tx({ id: 'd', type: 'expense', amount: 10 })]);
    expect(mov.movimento).toBe(0);
  });

  it('arredonda para centavos (sem artefato de float)', () => {
    const mov = movimentoDaConta('a1', [
      tx({ id: 'a', type: 'income', amount: 0.1 }),
      tx({ id: 'b', type: 'income', amount: 0.2 }),
    ]);
    expect(mov.entradas).toBe(0.3);
  });
});
// 🧪 [FIM: TESTE - ACCOUNTMOVEMENT - MOVIMENTO DA CONTA]
// 🧪 [FIM: TESTE - ACCOUNTMOVEMENT]

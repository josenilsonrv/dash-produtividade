// ⚙️ [INÍCIO: LIB - TRANSACTIONFORM]
import { describe, expect, it } from 'vitest';
import { emptyTransactionForm, validateTransactionForm } from './transactionForm.ts';

describe('validação do lançamento', () => {
  it('exige conta e categoria fora da transferência', () => {
    const erros = validateTransactionForm(
      emptyTransactionForm({ amount: '10', description: 'Compra' }),
    );
    expect(erros.accountId).toBeTruthy();
    expect(erros.categoryId).toBeTruthy();
  });

  it('aceita transferência com um lado só (§47)', () => {
    // Entrada na conta: só o destino é conhecido (o outro banco não está no app).
    const entrada = emptyTransactionForm({
      type: 'transfer',
      amount: '500',
      description: 'Pix',
      accountId: '',
      toAccountId: 'acc1',
    });
    expect(validateTransactionForm(entrada)).toEqual({});

    // Saída da conta: só a origem.
    const saida = emptyTransactionForm({
      type: 'transfer',
      amount: '500',
      description: 'Pix',
      accountId: 'acc1',
      toAccountId: '',
    });
    expect(validateTransactionForm(saida)).toEqual({});
  });

  it('recusa transferência sem nenhuma conta', () => {
    const erros = validateTransactionForm(
      emptyTransactionForm({ type: 'transfer', amount: '5', description: 'Pix' }),
    );
    expect(erros.accountId).toBeTruthy();
  });

  it('recusa transferência com a mesma conta nas duas pontas', () => {
    const erros = validateTransactionForm(
      emptyTransactionForm({
        type: 'transfer',
        amount: '5',
        description: 'Pix',
        accountId: 'acc1',
        toAccountId: 'acc1',
      }),
    );
    expect(erros.toAccountId).toBeTruthy();
  });
});
// ⚙️ [FIM: LIB - TRANSACTIONFORM]

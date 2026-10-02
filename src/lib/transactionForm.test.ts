// ⚙️ [INÍCIO: LIB - TRANSACTIONFORM]
import { describe, expect, it } from 'vitest';
import { emptyTransactionForm, validateTransactionForm } from './transactionForm.ts';
import { LIMITE_DE_PARCELAS } from './installments.ts';
import type { Account } from '../types/index.ts';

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

  it('aceita a MESMA conta nas duas pontas (guardar e resgatar na conta corrente)', () => {
    // O dinheiro so fica guardado na conta e depois e resgatado para ela: origem = destino. O
    // efeito no saldo e neutro por construcao, entao a transferencia e valida.
    const erros = validateTransactionForm(
      emptyTransactionForm({
        type: 'transfer',
        amount: '5',
        description: 'Resgate',
        accountId: 'acc1',
        toAccountId: 'acc1',
      }),
    );
    expect(erros).toEqual({});
  });
});
// 🧪 [INÍCIO: TESTE - PAGO SO EM CONTA CORRENTE]
/**
 * §59 — PAGO só em conta corrente (o espelho de `domain/balances.py`).
 *
 * A lista de contas entra na validação porque o TIPO da conta não está no formulário: é ela que
 * permite avisar antes de enviar. O servidor recusa com 422 de qualquer forma.
 */
describe('§59 — pago só em conta corrente', () => {
  const contaTeste = (id: string, type: Account['type']): Account => ({
    id,
    name: id,
    institution: 'Banco',
    type,
    balance: 0,
    color: '#000000',
    icon: 'wallet',
    currency: 'BRL',
  });
  const contas = [
    contaTeste('corrente', 'checking'),
    contaTeste('poupanca', 'savings'),
    contaTeste('cofrinho', 'investment'),
  ];
  const despesa = (accountId: string, status: 'paid' | 'pending' = 'paid') =>
    emptyTransactionForm({
      amount: '10',
      description: 'Compra',
      categoryId: 'cat1',
      accountId,
      status,
    });

  it('recusa despesa paga em conta que não entra no Saldo', () => {
    expect(validateTransactionForm(despesa('poupanca'), contas).accountId).toContain('conta corrente');
  });

  it('aceita a mesma despesa na conta corrente', () => {
    expect(validateTransactionForm(despesa('corrente'), contas)).toEqual({});
  });

  it('não bloqueia o que ainda não foi pago', () => {
    expect(validateTransactionForm(despesa('poupanca', 'pending'), contas)).toEqual({});
  });

  it('na transferência paga o erro sai na ponta que o usuário preencheu (§47)', () => {
    // Só o destino preenchido: é a única ponta — e precisa ser corrente.
    const erros = validateTransactionForm(
      emptyTransactionForm({
        type: 'transfer',
        amount: '5',
        description: 'Pix',
        accountId: '',
        toAccountId: 'poupanca',
      }),
      contas,
    );
    expect(erros.toAccountId).toContain('conta corrente');

    // Com a origem corrente (aporte) a mesma transferência passa.
    expect(
      validateTransactionForm(
        emptyTransactionForm({
          type: 'transfer',
          amount: '5',
          description: 'Aporte',
          accountId: 'corrente',
          toAccountId: 'cofrinho',
        }),
        contas,
      ),
    ).toEqual({});
  });

  it('a RECEITA segue o mesmo critério da despesa (§59)', () => {
    // Sem isso uma receita fora da conta corrente entraria no Resultado sem estar no Saldo — e a
    // equivalência (Saldo = receitas − despesas) não fecharia.
    const receita = (accountId: string, status: 'paid' | 'pending' = 'paid') =>
      emptyTransactionForm({
        type: 'income',
        amount: '10',
        description: 'Pix recebido',
        categoryId: 'cat1',
        accountId,
        status,
      });

    expect(validateTransactionForm(receita('poupanca'), contas).accountId).toContain('conta corrente');
    expect(validateTransactionForm(receita('corrente'), contas)).toEqual({});
    // O que ainda não foi recebido não mexe no Saldo: qualquer conta serve.
    expect(validateTransactionForm(receita('poupanca', 'pending'), contas)).toEqual({});
  });
});
// 🧪 [FIM: TESTE - PAGO SO EM CONTA CORRENTE]
// 🧪 [INÍCIO: TESTE - PARCELAS NA VALIDACAO]
describe('validação do parcelamento (§C/§M3)', () => {
  const base = { amount: '1000', description: 'TV', accountId: 'acc1', categoryId: 'cat1' };

  it('por padrão é à vista (`installments` = 1) e passa', () => {
    expect(emptyTransactionForm(base).installments).toBe('1');
    expect(validateTransactionForm(emptyTransactionForm(base))).toEqual({});
  });

  it('aceita de 2 até o LIMITE de parcelas numa DESPESA', () => {
    expect(validateTransactionForm(emptyTransactionForm({ ...base, installments: '12' }))).toEqual({});
    expect(
      validateTransactionForm(
        emptyTransactionForm({ ...base, installments: String(LIMITE_DE_PARCELAS) }),
      ),
    ).toEqual({});
  });

  it('recusa acima do limite e quantidade que não é inteira', () => {
    const acima = validateTransactionForm(
      emptyTransactionForm({ ...base, installments: String(LIMITE_DE_PARCELAS + 1) }),
    );
    expect(acima.installments).toBeTruthy();

    const fracionado = validateTransactionForm(
      emptyTransactionForm({ ...base, installments: '2.5' }),
    );
    expect(fracionado.installments).toBeTruthy();
  });

  it('só DESPESA parcela — receita e transferência são recusadas', () => {
    const receita = validateTransactionForm(
      emptyTransactionForm({ ...base, type: 'income', installments: '3' }),
    );
    expect(receita.installments).toBeTruthy();

    const transferencia = validateTransactionForm(
      emptyTransactionForm({
        type: 'transfer',
        amount: '1000',
        description: 'Resgate',
        accountId: 'acc1',
        toAccountId: 'acc2',
        installments: '3',
      }),
    );
    expect(transferencia.installments).toBeTruthy();
  });
});
// 🧪 [FIM: TESTE - PARCELAS NA VALIDACAO]
// ⚙️ [FIM: LIB - TRANSACTIONFORM]

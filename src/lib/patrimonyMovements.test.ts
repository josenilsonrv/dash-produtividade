// ⚙️ [INÍCIO: LIB - PATRIMONYMOVEMENTS]
import { describe, expect, it } from 'vitest';
import {
  ehMovimentacaoDePatrimonio,
  historicoDaSubcategoria,
  movimentacaoPatrimonioDoMes,
  tipoDaMovimentacao,
} from './patrimonyMovements.ts';
import type { Transaction } from '../types/index.ts';

/**
 * MOVIMENTAÇÃO DE PATRIMÔNIO (§Saldo / §22).
 *
 * Aporte/resgate são `transfer` (NEUTROS em receitas/despesas); rendimento é `income` (receita).
 * Aqui se trava a DERIVAÇÃO do tipo pelo lançamento e a linha do mês do Dashboard.
 */
const tx = (overrides: Partial<Transaction> = {}): Transaction =>
  ({
    id: 't1',
    type: 'transfer',
    description: 'Aporte — CDB',
    amount: 100,
    date: '2026-09-10',
    categoryId: 'catTr',
    accountId: 'acc1',
    status: 'paid',
    tags: [],
    isFixed: false,
    investmentId: 'inv1',
    ...overrides,
  }) as Transaction;

// ⚙️ [INÍCIO: TESTE - TIPO DA MOVIMENTACAO]
describe('tipo da movimentação vem do PRÓPRIO lançamento', () => {
  it('transfer com conta de ORIGEM é aporte (o dinheiro saiu da conta)', () => {
    expect(tipoDaMovimentacao(tx({ accountId: 'acc1', toAccountId: '' }))).toBe('aporte');
  });

  it('transfer com DESTINO é resgate (o dinheiro entrou na conta)', () => {
    expect(tipoDaMovimentacao(tx({ accountId: '', toAccountId: 'acc1' }))).toBe('resgate');
  });

  it('income vinculado é rendimento', () => {
    expect(tipoDaMovimentacao(tx({ type: 'income', accountId: '' }))).toBe('rendimento');
  });

  it('lançamento SEM vínculo não é movimentação de patrimônio', () => {
    const comum = tx({ investmentId: undefined, type: 'expense' });
    expect(ehMovimentacaoDePatrimonio(comum)).toBe(false);
    expect(tipoDaMovimentacao(comum)).toBe('');
  });
});
// ⚙️ [FIM: TESTE - TIPO DA MOVIMENTACAO]

// 🧪 [INÍCIO: TESTE - HISTORICO E MES]
describe('histórico da subcategoria e a linha do mês', () => {
  const lancamentos: Transaction[] = [
    tx({ id: 'a', date: '2026-09-10', amount: 100 }), // aporte (setembro)
    tx({ id: 'b', date: '2026-09-20', amount: 40, accountId: '', toAccountId: 'acc1' }), // resgate
    tx({ id: 'c', date: '2026-09-25', amount: 30, type: 'income', accountId: '' }), // rendimento
    tx({ id: 'd', date: '2026-08-05', amount: 900 }), // aporte de AGOSTO
    tx({ id: 'e', date: '2026-09-11', amount: 70, investmentId: undefined, goalId: 'g1' }), // aporte de OUTRA subcategoria
    tx({ id: 'f', date: '2026-09-12', amount: 500, investmentId: undefined, type: 'expense' }), // sem vínculo
  ];

  it('só os lançamentos DA subcategoria, do mais recente para o mais antigo', () => {
    const historico = historicoDaSubcategoria(lancamentos, 'investmentId', 'inv1');
    expect(historico.map((t) => t.id)).toEqual(['c', 'b', 'a', 'd']);
  });

  it('aporte e resgate NÃO entram em receitas/despesas; rendimento entra como receita', () => {
    const mes = movimentacaoPatrimonioDoMes(lancamentos, '2026-09');
    // A linha do mês é o TOTAL movimentado, de todas as subcategorias (100 do investimento +
    // 70 da meta): é o que o Dashboard mostra como "Movimentação de patrimônio do mês".
    expect(mes.aportes).toBe(170);
    expect(mes.resgates).toBe(40);
    // O líquido é o que saiu do caixa para o patrimônio.
    expect(mes.liquido).toBe(130);
    // O rendimento é informado à parte — ele já aparece em RECEITAS (ganho real).
    expect(mes.rendimentos).toBe(30);
  });

  it('o mês é respeitado: agosto não entra na linha de setembro', () => {
    expect(movimentacaoPatrimonioDoMes(lancamentos, '2026-08')).toEqual({
      aportes: 900,
      resgates: 0,
      liquido: 900,
      rendimentos: 0,
    });
  });
});
// 🧪 [FIM: TESTE - HISTORICO E MES]
// 🧪 [INÍCIO: TESTE - MOVIMENTACAO POR CONTA DE INVESTIMENTO]
describe('movimentação por CONTA de investimento (por TIPO, §22)', () => {
  const cofrinho = new Set(['cofrinho']);
  const semVinculo = { investmentId: undefined, goalId: undefined, patrimonyItemId: undefined };

  it('transfer corrente → conta investimento é APORTE', () => {
    const t = tx({ ...semVinculo, accountId: 'corrente', toAccountId: 'cofrinho' });
    expect(ehMovimentacaoDePatrimonio(t, cofrinho)).toBe(true);
    expect(tipoDaMovimentacao(t, cofrinho)).toBe('aporte');
  });

  it('transfer conta investimento → corrente é RESGATE', () => {
    const t = tx({ ...semVinculo, accountId: 'cofrinho', toAccountId: 'corrente' });
    expect(tipoDaMovimentacao(t, cofrinho)).toBe('resgate');
  });

  it('vale para QUALQUER conta investment — e não para outra conta', () => {
    const t = tx({ ...semVinculo, accountId: 'corrente', toAccountId: 'cofrinho' });
    expect(tipoDaMovimentacao(t, new Set(['outra']))).toBe('');
  });

  it('sem o conjunto de contas, mantém o comportamento antigo (só vínculo)', () => {
    const t = tx({ ...semVinculo, accountId: 'corrente', toAccountId: 'cofrinho' });
    expect(ehMovimentacaoDePatrimonio(t)).toBe(false);
    expect(tipoDaMovimentacao(t)).toBe('');
  });

  it('a linha do mês soma o resgate vindo da conta de investimento', () => {
    const mes = movimentacaoPatrimonioDoMes(
      [tx({ ...semVinculo, accountId: 'cofrinho', toAccountId: 'corrente', amount: 250 })],
      '2026-09',
      cofrinho,
    );
    expect(mes.resgates).toBe(250);
    expect(mes.liquido).toBe(-250);
  });
});
// 🧪 [FIM: TESTE - MOVIMENTACAO POR CONTA DE INVESTIMENTO]
// ⚙️ [FIM: LIB - PATRIMONYMOVEMENTS]

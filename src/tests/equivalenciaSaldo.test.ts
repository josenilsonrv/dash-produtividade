// 🧪 [INÍCIO: TESTE - EQUIVALENCIA SALDO]
import { describe, expect, it } from 'vitest';
import { efeitoNoCaixa } from '../lib/financeRules.ts';
import { saldoEmContasCorrentes } from '../lib/saldo.ts';
import { monthTotals } from '../lib/totals.ts';
import type { Account, Transaction } from '../types/index.ts';

/**
 * LEI DO PRODUTO (§59/§47/§Saldo) — o SALDO é EQUIVALENTE ao resultado.
 *
 * "Independente das movimentações, o balanço entre total de receitas e despesas" tem de ser o Saldo:
 * Saldo (soma das contas correntes) = Σ receitas − Σ despesas. A lei se sustenta em três peças que
 * este teste prova juntas:
 *
 * 1. **§59** — receita E despesa pagas só em conta corrente (o outro lado é recusado pelo servidor,
 *    `domain/balances.py::motivo_de_pagamento_invalido` + `src/lib/saldo.ts`): os dois lados do
 *    resultado caem dentro do Saldo;
 * 2. **§47** — o crédito sem contrapartida (transferência com a MESMA conta nas duas pontas: dinheiro
 *    que entrou de fora, ex. resgate do cofrinho) conta como RECEITA — é o que faz a igualdade fechar
 *    quando o dinheiro entra por um lançamento que NÃO é `income`;
 * 3. o saldo de cada conta é o EFEITO NO CAIXA dos lançamentos (fonte única `financeRules`).
 *
 * Fronteira conhecida: o APORTE/RESGATE entre contas DIFERENTES fica de fora da igualdade de
 * propósito — ali o dinheiro troca de conta (o Saldo cai e o patrimônio sobe, §22) e o resultado não
 * muda; o teste do fim fixa isso.
 */
const conta = (id: string, type: Account['type']): Account => ({
  id,
  name: id,
  institution: 'Banco',
  type,
  balance: 0,
  color: '#000000',
  icon: 'wallet',
  currency: 'BRL',
});

const lancamento = (over: Partial<Transaction>): Transaction => ({
  id: 't',
  type: 'income',
  description: 'Lançamento',
  amount: 0,
  date: '2026-09-10',
  categoryId: 'cat1',
  accountId: 'cc',
  status: 'paid',
  tags: [],
  isFixed: false,
  ...over,
});

/** O saldo de cada conta como o SERVIDOR o grava: a soma dos efeitos no caixa dos seus lançamentos. */
const comSaldoDoServidor = (contas: Account[], lancamentos: Transaction[]): Account[] =>
  contas.map((a) => ({
    ...a,
    balance: lancamentos.reduce(
      (soma, t) => soma + (t.accountId === a.id || t.toAccountId === a.id ? efeitoNoCaixa(t) : 0),
      0,
    ),
  }));

describe('equivalência — Saldo = receitas − despesas (§59/§47/§Saldo)', () => {
  it('fecha com receita, despesa e crédito sem contrapartida na conta corrente', () => {
    const contas = [conta('cc', 'checking'), conta('poupanca', 'savings'), conta('cofrinho', 'investment')];
    const lancamentos = [
      lancamento({ id: 'r1', type: 'income', amount: 1000 }),
      lancamento({ id: 'd1', type: 'expense', amount: 250 }),
      // §47: resgate do cofrinho — a MESMA conta nas duas pontas: ENTRA na conta e é receita.
      lancamento({ id: 'm1', type: 'transfer', amount: 400, toAccountId: 'cc' }),
    ];

    const totais = monthTotals(lancamentos);
    expect(totais.receitas).toBe(1400); // 1000 + 400 (crédito sem contrapartida)
    expect(totais.despesas).toBe(250);
    expect(saldoEmContasCorrentes(comSaldoDoServidor(contas, lancamentos))).toBe(1150);
    expect(saldoEmContasCorrentes(comSaldoDoServidor(contas, lancamentos))).toBe(totais.saldo);
  });

  it('o aporte entre contas DIFERENTES não entra no resultado (o dinheiro só mudou de lugar)', () => {
    const aporte = lancamento({ id: 'a1', type: 'transfer', amount: 150, toAccountId: 'cofrinho' });
    expect(efeitoNoCaixa(aporte)).toBe(0);
    expect(monthTotals([aporte])).toEqual({ receitas: 0, despesas: 0, saldo: 0 });
    // O dinheiro saiu da corrente (o Saldo cai) e o patrimônio sobe — a igualdade não se aplica a
    // movimentação entre as PRÓPRIAS contas.
    expect(saldoEmContasCorrentes(comSaldoDoServidor([conta('cc', 'checking')], [aporte]))).toBe(0);
  });
});
// 🧪 [FIM: TESTE - EQUIVALENCIA SALDO]

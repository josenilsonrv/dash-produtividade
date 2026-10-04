// ⚙️ [INÍCIO: LIB - SALDO]
import { describe, expect, it } from 'vitest';
import { avisoSaldoSemPontoDePartida, contasCorrentes, ehContaCorrente, motivoPagamentoForaDaContaCorrente, saldoEmContasCorrentes } from './saldo.ts';
import { buildPatrimony } from './patrimony.ts';
import type { Account } from '../types/index.ts';

/**
 * SALDO = SÓ CONTA CORRENTE.
 *
 * O Saldo é o dinheiro disponível nas contas marcadas como CONTA CORRENTE, acumulado de todos
 * os meses e anos. Poupança, carteira digital, dinheiro e investimento NÃO entram (são
 * patrimônio). Transferir da corrente para a poupança REDUZ o Saldo.
 */
// ⚙️ [INÍCIO: LIB - SALDO - CONTA DE TESTE]
const conta = (overrides: Partial<Account> = {}): Account => ({
  id: 'acc1',
  name: 'Conta',
  institution: 'Banco',
  type: 'checking',
  balance: 0,
  color: '#000000',
  icon: 'wallet',
  currency: 'BRL',
  ...overrides,
});
// ⚙️ [FIM: LIB - SALDO - CONTA DE TESTE]

// 🧪 [INÍCIO: TESTE - SALDO CONTA CORRENTE]
describe('saldo — só a conta corrente conta', () => {
  it('reconhece o tipo "Conta corrente" e recusa os demais', () => {
    expect(ehContaCorrente(conta({ type: 'checking' }))).toBe(true);
    expect(ehContaCorrente(conta({ type: 'savings' }))).toBe(false);
    expect(ehContaCorrente(conta({ type: 'digital' }))).toBe(false);
    expect(ehContaCorrente(conta({ type: 'cash' }))).toBe(false);
    expect(ehContaCorrente(conta({ type: 'investment' }))).toBe(false);
  });

  it('separa as contas correntes das demais', () => {
    const contas = [
      conta({ id: 'a', type: 'checking' }),
      conta({ id: 'b', type: 'savings' }),
      conta({ id: 'c', type: 'checking' }),
    ];
    expect(contasCorrentes(contas).map((c) => c.id)).toEqual(['a', 'c']);
  });

  it('soma o saldo de TODAS as contas correntes (pode haver mais de uma)', () => {
    expect(
      saldoEmContasCorrentes([
        conta({ id: 'a', type: 'checking', balance: 1000 }),
        conta({ id: 'b', type: 'checking', balance: 250.5 }),
      ]),
    ).toBe(1250.5);
  });

  it('ignora poupança, carteira digital, dinheiro e investimento', () => {
    expect(
      saldoEmContasCorrentes([
        conta({ id: 'a', type: 'checking', balance: 1000 }),
        conta({ id: 'b', type: 'savings', balance: 999999 }),
        conta({ id: 'c', type: 'digital', balance: 999999 }),
        conta({ id: 'd', type: 'cash', balance: 999999 }),
        conta({ id: 'e', type: 'investment', balance: 999999 }),
      ]),
    ).toBe(1000);
  });

  it('é ACUMULADO: o saldo de cada conta já traz todos os meses/anos', () => {
    expect(saldoEmContasCorrentes([conta({ type: 'checking', balance: 4700 })])).toBe(4700);
  });

  it('transferir da corrente para a poupança reduz o Saldo', () => {
    // A transferência já foi aplicada nos saldos: a corrente caiu e a poupança subiu.
    const contas = [
      conta({ id: 'corrente', type: 'checking', balance: 4000 }),
      conta({ id: 'poupanca', type: 'savings', balance: 1000 }),
    ];
    expect(saldoEmContasCorrentes(contas)).toBe(4000);
  });

  it('sem conta corrente, o Saldo é zero (só há patrimônio)', () => {
    expect(saldoEmContasCorrentes([conta({ type: 'savings', balance: 500 })])).toBe(0);
    expect(saldoEmContasCorrentes([])).toBe(0);
  });

  it('aceita conta corrente negativa (cheque especial)', () => {
    expect(
      saldoEmContasCorrentes([
        conta({ id: 'a', type: 'checking', balance: 100 }),
        conta({ id: 'b', type: 'checking', balance: -250 }),
      ]),
    ).toBe(-150);
  });

  it('arredonda a soma a 2 casas (ruído de ponto flutuante)', () => {
    expect(
      saldoEmContasCorrentes([
        conta({ id: 'a', type: 'checking', balance: 0.1 }),
        conta({ id: 'b', type: 'checking', balance: 0.2 }),
      ]),
    ).toBe(0.3);
  });
});
// 🧪 [FIM: TESTE - SALDO CONTA CORRENTE]

/**
 * TRAVA ANTI-REGRESSÃO: o Saldo tem DONO único (src/lib/saldo.ts). Nenhuma tela volta a somar
 * `account.balance` de todas as contas por conta própria — o Saldo é só conta corrente.
 */
// 🧪 [INÍCIO: TESTE - TRAVA SALDO CONTA CORRENTE]
describe('trava — o Saldo tem dono único', () => {
  const TELAS = import.meta.glob('../pages/*.tsx', {
    query: '?raw',
    import: 'default',
    eager: true,
  }) as Record<string, string>;

  const fonte = (nome: string): string =>
    Object.entries(TELAS).find(([arquivo]) => arquivo.endsWith('/' + nome))?.[1] ?? '';

  /** Todo o código de PRODUÇÃO do front (os próprios testes ficam de fora). */
  const FONTES: Record<string, string> = Object.fromEntries(
    Object.entries({
      ...(import.meta.glob('../pages/**/*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>),
      ...(import.meta.glob('../components/**/*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>),
      ...(import.meta.glob('../context/**/*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>),
      ...(import.meta.glob('../hooks/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>),
      ...(import.meta.glob('../lib/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>),
      ...(import.meta.glob('../services/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>),
    }).filter(([arquivo]) => !/\.test\./.test(arquivo)),
  );

  it('as telas que mostram Saldo usam o dono do cálculo, sem soma local', () => {
    const infratores: string[] = [];
    for (const nome of [
      'DashboardPage.tsx',
      'AccountsPage.tsx',
      'AIAssistantPage.tsx',
      'CashFlowPage.tsx',
      'StatementPage.tsx',
    ]) {
      const texto = fonte(nome);
      if (!texto) {
        infratores.push(nome + ': nao encontrado');
        continue;
      }
      if (!texto.includes('saldoEmContasCorrentes')) infratores.push(nome + ': nao usa saldoEmContasCorrentes');
      if (/accounts\.reduce\([^;]{0,80}?\.balance/.test(texto)) infratores.push(nome + ': soma saldo localmente');
    }
    expect(infratores).toEqual([]);
  });

  /**
   * §F1: o saldo tem UM escritor — o SERVIDOR (`domain/balances.py`). O front que voltar a
   * gravar `balance` (com `update`/`updateLocal`) recria os dois escritores do número mais
   * importante do app.
   */
  it('nenhum arquivo do front GRAVA o saldo da conta', () => {
    const infratores = Object.entries(FONTES)
      .filter(([, texto]) => /accounts\.update(Local)?\([\s\S]{0,80}?balance/.test(texto))
      .map(([arquivo]) => arquivo);
    expect(infratores).toEqual([]);
  });

  /**
   * O front também não APLICA o efeito no saldo: ao escrever, ele recarrega as contas e exibe o
   * número que o servidor devolveu (`accounts.refresh()`). Se `applyEffect`/`adjustAccount`
   * voltarem, a conta paralela volta junto.
   */
  it('nenhum arquivo do front aplica efeito no saldo', () => {
    const infratores = Object.entries(FONTES)
      .filter(([, texto]) => /\b(applyEffect|adjustAccount)\s*\(/.test(texto))
      .map(([arquivo]) => arquivo);
    expect(infratores).toEqual([]);
  });
});
// 🧪 [FIM: TESTE - TRAVA SALDO CONTA CORRENTE]
// 🧪 [INÍCIO: TESTE - SALDO X PATRIMONIO]
/**
 * A FRONTEIRA (§22): o Saldo é SÓ conta corrente; o Patrimônio são as contas categorizadas como
 * Investimento (+ bens − dívidas). As demais contas (`bankTotal`) são INFORMAÇÃO, não ativo.
 */
describe('Saldo × Patrimônio — a fronteira', () => {
  const contas = [
    conta({ id: 'corrente', type: 'checking', balance: 4000 }),
    conta({ id: 'poupanca', type: 'savings', balance: 1000 }),
    conta({ id: 'carteira', type: 'digital', balance: 250 }),
  ];

  it('bankTotal é a soma de TODAS as contas (informação, não ativo)', () => {
    expect(buildPatrimony(contas, [], []).bankTotal).toBe(5250);
  });

  it('contas que NÃO são de investimento não entram no Patrimônio', () => {
    const snapshot = buildPatrimony(contas, [], []);
    expect(snapshot.investmentAccounts).toBe(0);
    expect(snapshot.assets).toBe(0);
    expect(snapshot.net).toBe(0);
  });

  it('checkingTotal é o SALDO: só as contas correntes', () => {
    const snapshot = buildPatrimony(contas, [], []);
    expect(snapshot.checkingTotal).toBe(4000);
    expect(snapshot.checkingTotal).toBe(saldoEmContasCorrentes(contas));
  });

  it('transferir da corrente para a poupança derruba o Saldo e mantém o Patrimônio', () => {
    // A transferência já foi aplicada nos saldos: a corrente caiu, a poupança subiu.
    const depois = [
      conta({ id: 'corrente', type: 'checking', balance: 3000 }),
      conta({ id: 'poupanca', type: 'savings', balance: 2000 }),
      conta({ id: 'carteira', type: 'digital', balance: 250 }),
    ];
    const antesSnapshot = buildPatrimony(contas, [], []);
    const depoisSnapshot = buildPatrimony(depois, [], []);

    expect(depoisSnapshot.checkingTotal).toBe(3000);
    expect(depoisSnapshot.checkingTotal).toBeLessThan(antesSnapshot.checkingTotal);
    expect(depoisSnapshot.bankTotal).toBe(antesSnapshot.bankTotal); // o dinheiro não sumiu
    expect(depoisSnapshot.net).toBe(antesSnapshot.net);
  });

  it('transferir da corrente para uma conta de INVESTIMENTO sobe o Patrimônio', () => {
    const antes = buildPatrimony([conta({ id: 'corrente', type: 'checking', balance: 4000 })], [], []);
    const depois = buildPatrimony(
      [
        conta({ id: 'corrente', type: 'checking', balance: 3000 }),
        conta({ id: 'cofrinho', type: 'investment', balance: 1000 }),
      ],
      [],
      [],
    );

    expect(depois.checkingTotal).toBe(3000); // o Saldo cai
    expect(depois.investmentAccounts).toBe(1000); // o Patrimônio sobe
    expect(depois.net).toBeGreaterThan(antes.net); // o dinheiro não sumiu — mudou de lugar
  });
});
// 🧪 [FIM: TESTE - SALDO X PATRIMONIO]
// 🧪 [INÍCIO: TESTE - PAGO SO EM CONTA CORRENTE]
/**
 * §59 — PAGO/RECEBIDO só em conta corrente.
 *
 * É a consequência da definição acima: se o Saldo é a soma das contas correntes, um lançamento
 * **pago** fora delas (ou sem conta) movimenta dinheiro que o Saldo nunca vê. Vale para os DOIS lados
 * do resultado — DESPESA e RECEITA, com o mesmo critério: é o que faz o Saldo fechar com
 * receitas − despesas, independente das movimentações. O critério é o MESMO do servidor
 * (`domain/balances.py::motivo_de_pagamento_invalido`) — aqui para a tela avisar antes.
 */
describe('§59 — pago/recebido só em conta corrente', () => {
  const corrente = conta({ id: 'corrente', type: 'checking' });
  const poupanca = conta({ id: 'poupanca', type: 'savings' });
  const cofrinho = conta({ id: 'cofrinho', type: 'investment' });
  const contas = [corrente, poupanca, cofrinho];

  it('recusa despesa PAGA em conta que não entra no Saldo', () => {
    const motivo = motivoPagamentoForaDaContaCorrente(
      { type: 'expense', status: 'paid', accountId: 'poupanca' },
      contas,
    );
    expect(motivo).toContain('conta corrente');
  });

  it('aceita despesa PAGA na conta corrente', () => {
    expect(
      motivoPagamentoForaDaContaCorrente(
        { type: 'expense', status: 'paid', accountId: 'corrente' },
        contas,
      ),
    ).toBeNull();
  });

  it('não mexe com o que ainda NÃO foi pago', () => {
    expect(
      motivoPagamentoForaDaContaCorrente(
        { type: 'expense', status: 'pending', accountId: 'poupanca' },
        contas,
      ),
    ).toBeNull();
  });

  it('transferência paga precisa de UMA ponta corrente (aporte e resgate valem)', () => {
    // Aporte: sai da corrente e entra no investimento — o Saldo sente (cai).
    expect(
      motivoPagamentoForaDaContaCorrente(
        { type: 'transfer', status: 'paid', accountId: 'corrente', toAccountId: 'cofrinho' },
        contas,
      ),
    ).toBeNull();
    // Nenhuma ponta corrente: o dinheiro andaria sem o Saldo sentir.
    expect(
      motivoPagamentoForaDaContaCorrente(
        { type: 'transfer', status: 'paid', accountId: 'poupanca', toAccountId: 'cofrinho' },
        contas,
      ),
    ).toContain('conta corrente');
  });

  it('recusa RECEITA PAGA fora da conta corrente e mantém o cartão de fora (§D2)', () => {
    // A receita segue o MESMO critério da despesa: os dois lados do resultado passam pela conta
    // corrente — é o que faz o Saldo fechar com receitas − despesas.
    expect(
      motivoPagamentoForaDaContaCorrente(
        { type: 'income', status: 'paid', accountId: 'cofrinho' },
        contas,
      ),
    ).toContain('conta corrente');
    expect(
      motivoPagamentoForaDaContaCorrente(
        { type: 'income', status: 'paid', accountId: 'corrente' },
        contas,
      ),
    ).toBeNull();
    // Compra no cartão é fato do extrato: não sai de conta nenhuma.
    expect(
      motivoPagamentoForaDaContaCorrente(
        { type: 'expense', status: 'paid', accountId: 'poupanca', cardId: 'card1' },
        contas,
      ),
    ).toBeNull();
  });

  it('conta desconhecida não bloqueia: quem decide é o servidor', () => {
    expect(
      motivoPagamentoForaDaContaCorrente(
        { type: 'expense', status: 'paid', accountId: 'accX' },
        contas,
      ),
    ).toBeNull();
  });
});
// 🧪 [FIM: TESTE - PAGO SO EM CONTA CORRENTE]

// 🧪 [INÍCIO: TESTE - AVISO SALDO SEM PONTO DE PARTIDA]
/**
 * §61 — o aviso do saldo NEGATIVO sem ponto de partida (o dinheiro que já existia antes da janela
 * importada). O Dashboard usa isto para montar o insight; a DETECÇÃO é do servidor.
 */
describe('§61 — aviso de saldo negativo sem ponto de partida', () => {
  const moeda = (valor: number): string => `R$ ${valor.toFixed(2)}`;

  it('não avisa quando não há conta negativa', () => {
    expect(avisoSaldoSemPontoDePartida(undefined, moeda)).toBeNull();
    expect(avisoSaldoSemPontoDePartida([], moeda)).toBeNull();
    expect(avisoSaldoSemPontoDePartida([{ id: 'a', name: 'Conta', balance: 10 }], moeda)).toBeNull();
  });

  it('avisa UMA conta negativa com o nome e o valor', () => {
    const aviso = avisoSaldoSemPontoDePartida(
      [{ id: 'a', name: 'Mercado Pago', balance: -300 }],
      moeda,
    );
    expect(aviso?.title).toBe('Saldo negativo sem ponto de partida');
    expect(aviso?.text).toContain('"Mercado Pago"');
    expect(aviso?.text).toContain('R$ -300.00');
    expect(aviso?.text).toContain('Saldo inicial');
  });

  it('avisa VÁRIAS contas pela quantidade e pela soma (ignora as positivas)', () => {
    const aviso = avisoSaldoSemPontoDePartida(
      [
        { id: 'a', name: 'A', balance: -300 },
        { id: 'b', name: 'B', balance: -100 },
        { id: 'c', name: 'C', balance: 500 },
      ],
      moeda,
    );
    expect(aviso?.text).toContain('2 contas');
    expect(aviso?.text).toContain('R$ -400.00');
  });
});
// 🧪 [FIM: TESTE - AVISO SALDO SEM PONTO DE PARTIDA]
// ⚙️ [FIM: LIB - SALDO]
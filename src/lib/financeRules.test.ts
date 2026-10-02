// ⚙️ [INÍCIO: LIB - FINANCERULES]
import { describe, expect, it } from 'vitest';
import {
  contaComoDespesa,
  contaComoReceita,
  creditoSemContrapartida,
  efeitoNoCaixa,
  ePrevisto,
  estaNaFatura,
  isExpected,
  isPaid,
  mesDeCompetencia,
  parcelaQuitada,
} from './financeRules.ts';
import type { Transaction } from '../types/index.ts';

const tx = (overrides: Partial<Transaction> = {}): Transaction => ({
  id: 't1',
  type: 'expense',
  description: 'Lançamento',
  amount: 100,
  date: '2026-09-10',
  categoryId: 'cat1',
  accountId: 'acc1',
  status: 'paid',
  tags: [],
  isFixed: false,
  ...overrides,
});

/**
 * TABELA-VERDADE COMPLETA (§3): `type × status × cardId` — nenhuma combinação sem resposta.
 *
 * Os valores esperados foram escritos a partir do CONTRATO (não da implementação), para o teste
 * pegar qualquer divergência entre os dois.
 */
// 🧪 [INÍCIO: TESTE - ROW]
interface Row {
  type: Transaction['type'];
  status: Transaction['status'];
  card: boolean;
  receita: boolean;
  despesa: boolean;
  caixa: number;
  previsto: boolean;
  fatura: boolean;
}

const CARD = 'card1';
const matrix: Row[] = [
  // income ------------------------------------------------------------------------------------
  { type: 'income', status: 'paid', card: false, receita: true, despesa: false, caixa: 100, previsto: false, fatura: false },
  { type: 'income', status: 'paid', card: true, receita: true, despesa: false, caixa: 0, previsto: false, fatura: false },
  { type: 'income', status: 'pending', card: false, receita: false, despesa: false, caixa: 0, previsto: true, fatura: false },
  { type: 'income', status: 'pending', card: true, receita: false, despesa: false, caixa: 0, previsto: false, fatura: false },
  { type: 'income', status: 'overdue', card: false, receita: false, despesa: false, caixa: 0, previsto: true, fatura: false },
  { type: 'income', status: 'overdue', card: true, receita: false, despesa: false, caixa: 0, previsto: false, fatura: false },
  { type: 'income', status: 'cancelled', card: false, receita: false, despesa: false, caixa: 0, previsto: false, fatura: false },
  { type: 'income', status: 'cancelled', card: true, receita: false, despesa: false, caixa: 0, previsto: false, fatura: false },
  // expense -----------------------------------------------------------------------------------
  { type: 'expense', status: 'paid', card: false, receita: false, despesa: true, caixa: -100, previsto: false, fatura: false },
  { type: 'expense', status: 'paid', card: true, receita: false, despesa: true, caixa: 0, previsto: false, fatura: true },
  { type: 'expense', status: 'pending', card: false, receita: false, despesa: false, caixa: 0, previsto: true, fatura: false },
  { type: 'expense', status: 'pending', card: true, receita: false, despesa: true, caixa: 0, previsto: false, fatura: true },
  { type: 'expense', status: 'overdue', card: false, receita: false, despesa: false, caixa: 0, previsto: true, fatura: false },
  { type: 'expense', status: 'overdue', card: true, receita: false, despesa: true, caixa: 0, previsto: false, fatura: true },
  { type: 'expense', status: 'cancelled', card: false, receita: false, despesa: false, caixa: 0, previsto: false, fatura: false },
  { type: 'expense', status: 'cancelled', card: true, receita: false, despesa: false, caixa: 0, previsto: false, fatura: false },
  // transfer ----------------------------------------------------------------------------------
  { type: 'transfer', status: 'paid', card: false, receita: false, despesa: false, caixa: 0, previsto: false, fatura: false },
  { type: 'transfer', status: 'paid', card: true, receita: false, despesa: false, caixa: 0, previsto: false, fatura: false },
  { type: 'transfer', status: 'pending', card: false, receita: false, despesa: false, caixa: 0, previsto: false, fatura: false },
  { type: 'transfer', status: 'pending', card: true, receita: false, despesa: false, caixa: 0, previsto: false, fatura: false },
  { type: 'transfer', status: 'overdue', card: false, receita: false, despesa: false, caixa: 0, previsto: false, fatura: false },
  { type: 'transfer', status: 'overdue', card: true, receita: false, despesa: false, caixa: 0, previsto: false, fatura: false },
  { type: 'transfer', status: 'cancelled', card: false, receita: false, despesa: false, caixa: 0, previsto: false, fatura: false },
  { type: 'transfer', status: 'cancelled', card: true, receita: false, despesa: false, caixa: 0, previsto: false, fatura: false },
];
// 🧪 [FIM: TESTE - ROW]

// 🧪 [INÍCIO: TESTE - FINANCE RULES TABELA VERDADE DO CONTRATO 3]
describe('financeRules — tabela-verdade do contrato (§3)', () => {
  it('cobre TODAS as combinações de type × status × cartão', () => {
    const tipos: Transaction['type'][] = ['income', 'expense', 'transfer'];
    const status: Transaction['status'][] = ['paid', 'pending', 'overdue', 'cancelled'];
    const esperado = tipos.length * status.length * 2;
    expect(matrix).toHaveLength(esperado);
    expect(new Set(matrix.map((r) => `${r.type}|${r.status}|${r.card}`)).size).toBe(esperado);
  });

  it.each(matrix)(
    '$type / $status / cartão=$card → receita=$receita despesa=$despesa caixa=$caixa previsto=$previsto fatura=$fatura',
    ({ type, status, card, receita, despesa, caixa, previsto, fatura }) => {
      const t = tx({ type, status, cardId: card ? CARD : undefined });
      expect(contaComoReceita(t)).toBe(receita);
      expect(contaComoDespesa(t)).toBe(despesa);
      expect(efeitoNoCaixa(t)).toBe(caixa);
      expect(ePrevisto(t)).toBe(previsto);
      expect(estaNaFatura(t)).toBe(fatura);
    },
  );

  it('isPaid/isExpected são as definições de "aconteceu" e "previsto"', () => {
    expect(isPaid(tx({ status: 'paid' }))).toBe(true);
    expect(isPaid(tx({ status: 'pending' }))).toBe(false);
    expect(isExpected(tx({ status: 'pending' }))).toBe(true);
    expect(isExpected(tx({ status: 'overdue' }))).toBe(true);
    expect(isExpected(tx({ status: 'paid' }))).toBe(false);
    expect(isExpected(tx({ status: 'cancelled' }))).toBe(false);
  });

  it('mesDeCompetencia é o mês da data (antecipação redefine pela data)', () => {
    expect(mesDeCompetencia(tx({ date: '2026-09-10' }))).toBe('2026-09');
    expect(mesDeCompetencia(tx({ date: '2027-01-01' }))).toBe('2027-01');
  });
});
// 🧪 [FIM: TESTE - FINANCE RULES TABELA VERDADE DO CONTRATO 3]

// 🧪 [INÍCIO: TESTE - FINANCE RULES PARCELA QUITADA 9 A ANTECIPA O]
describe('financeRules — parcela quitada (§9/A + antecipação Modelo 1)', () => {
  it('parcela de cartão é quitada pelo CICLO, não pelo status do provedor', () => {
    const compra = tx({ type: 'expense', cardId: CARD, status: 'pending' });
    expect(parcelaQuitada(compra, true)).toBe(true);
    expect(parcelaQuitada(compra, false)).toBe(false);

    // Mesmo com o status `paid` do provedor, o ciclo NÃO pago mantém a parcela em aberto.
    const pagaNoProvedor = tx({ type: 'expense', cardId: CARD, status: 'paid' });
    expect(parcelaQuitada(pagaNoProvedor, false)).toBe(false);
  });

  it('parcela cancelada nunca está quitada, mesmo com o ciclo pago', () => {
    const cancelada = tx({ type: 'expense', cardId: CARD, status: 'cancelled' });
    expect(parcelaQuitada(cancelada, true)).toBe(false);
  });

  it('parcela SEM cartão é quitada pelo status (realização real)', () => {
    expect(parcelaQuitada(tx({ type: 'expense', status: 'paid' }), false)).toBe(true);
    expect(parcelaQuitada(tx({ type: 'expense', status: 'pending' }), false)).toBe(false);
    expect(parcelaQuitada(tx({ type: 'expense', status: 'cancelled' }), false)).toBe(false);
  });
});
// 🧪 [FIM: TESTE - FINANCE RULES PARCELA QUITADA 9 A ANTECIPA O]

// 🧪 [INÍCIO: TESTE - FINANCE RULES TRANSFERENCIA PARA A MESMA CONTA]
describe('financeRules — transferência para a MESMA conta (§47)', () => {
  it('vale a ponta de DESTINO: o valor ENTRA na conta', () => {
    const mesma = tx({ type: 'transfer', accountId: 'acc1', toAccountId: 'acc1', amount: 200 });
    expect(efeitoNoCaixa(mesma)).toBe(200);
    // Entre contas DIFERENTES (ou sem destino) o caixa segue neutro.
    expect(efeitoNoCaixa(tx({ type: 'transfer', accountId: 'acc1', toAccountId: 'acc2' }))).toBe(0);
    expect(efeitoNoCaixa(tx({ type: 'transfer', accountId: 'acc1' }))).toBe(0);
  });

  it('o crédito sem contrapartida CONTA COMO RECEITA (§59/§47)', () => {
    // Dinheiro que entrou na conta vindo de fora (resgate do cofrinho): é RECEITA — é o que faz o
    // Saldo (as contas correntes) fechar com receitas − despesas, independente das movimentações.
    const mesma = tx({ type: 'transfer', accountId: 'acc1', toAccountId: 'acc1', amount: 200 });
    expect(creditoSemContrapartida(mesma)).toBe(true);
    expect(contaComoReceita(mesma)).toBe(true);

    // Transferência entre contas DIFERENTES segue neutra no resultado: o dinheiro só mudou de lugar.
    const aporte = tx({ type: 'transfer', accountId: 'acc1', toAccountId: 'acc2', amount: 200 });
    expect(creditoSemContrapartida(aporte)).toBe(false);
    expect(contaComoReceita(aporte)).toBe(false);

    // Pendente ainda não aconteceu: não é receita.
    expect(
      contaComoReceita(tx({ type: 'transfer', accountId: 'acc1', toAccountId: 'acc1', status: 'pending' })),
    ).toBe(false);
  });
});
// 🧪 [FIM: TESTE - FINANCE RULES TRANSFERENCIA PARA A MESMA CONTA]
// ⚙️ [FIM: LIB - FINANCERULES]

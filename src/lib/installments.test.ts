// ⚙️ [INÍCIO: LIB - INSTALLMENTS]
import { describe, expect, it } from 'vitest';
import {
  buildInstallmentGroups,
  classificacaoNoCiclo,
  dividirEmParcelas,
  installmentsMonthlyCommitted,
  installmentsRemaining,
} from './installments.ts';
import type { CardStatementPayment, CreditCard, Transaction } from '../types/index.ts';

/**
 * Guardas dos indicadores de parcelamento.
 *
 * O "Parcelamentos Futuros" do Dashboard tem de sair da MESMA conta da tela de Parcelamentos
 * — antes ele era um número fixo no código (`formatCurrency(1300)`), que aparecia mesmo com o
 * sistema todo zerado.
 *
 * §9/A: a parcela de CARTÃO é quitada pelo CICLO (fatura paga), não pelo `status` do provedor.
 * Por isso o contexto de cartão (`cards`/`payments`) entra nos testes.
 */
const parcela = (overrides: Partial<Transaction> = {}): Transaction => ({
  id: 't1',
  type: 'expense',
  description: 'Notebook - Parcela 1/10',
  amount: 300,
  date: '2025-01-10',
  categoryId: 'cat11',
  accountId: 'acc1',
  status: 'paid',
  tags: [],
  isFixed: false,
  installmentGroup: 'inst1',
  installmentNumber: 1,
  installmentTotal: 10,
  ...overrides,
});

const cartao = (overrides: Partial<CreditCard> = {}): CreditCard =>
  ({
    id: 'card1',
    workspaceId: 'w1',
    name: 'Cartão',
    bank: '',
    brand: '',
    limit: 5000,
    closingDay: 22,
    dueDay: 1,
    last4: '',
    color: '#000000',
    accountId: 'acc1',
    ...overrides,
  }) as CreditCard;

const pagamento = (referenceMonth: string, cardId = 'card1'): CardStatementPayment =>
  ({
    id: `p-${referenceMonth}`,
    workspaceId: 'w1',
    cardId,
    referenceMonth,
    paidAt: '2025-01-25',
    amount: 300,
    accountId: 'acc1',
  }) as CardStatementPayment;

// 🧪 [INÍCIO: TESTE - INSTALLMENTS AGRUPAMENTO FONTE NICA]
describe('installments — agrupamento (fonte única)', () => {
  it('agrupa por `installmentGroup` e calcula o progresso', () => {
    // Parcelas SEM cartão: a quitação é pelo status (realização real).
    const grupos = buildInstallmentGroups([
      parcela({ id: 'a', installmentNumber: 1, status: 'paid' }),
      parcela({ id: 'b', installmentNumber: 2, status: 'paid' }),
      parcela({ id: 'c', installmentNumber: 3, status: 'pending', date: '2025-03-10' }),
      parcela({ id: 'd', installmentNumber: 4, status: 'overdue', date: '2025-04-10' }),
      parcela({ id: 'e', installmentNumber: 5, status: 'cancelled', date: '2025-05-10' }),
    ]);

    expect(grupos).toHaveLength(1);
    const grupo = grupos[0];
    expect(grupo.title).toBe('Notebook');
    expect(grupo.total).toBe(10);
    expect(grupo.paid).toBe(2);
    expect(grupo.cancelled).toBe(1);
    expect(grupo.paidAmount).toBe(600);
    expect(grupo.openItems).toHaveLength(2);
    // Só as EM ABERTO (pendente + atrasada): a paga e a cancelada não são dívida futura.
    expect(grupo.remaining).toBe(600);
  });

  it('ordena do maior saldo devedor para o menor', () => {
    const grupos = buildInstallmentGroups([
      parcela({ id: 'x1', installmentGroup: 'inst1', installmentNumber: 1, amount: 100, status: 'pending' }),
      parcela({ id: 'y1', installmentGroup: 'inst2', installmentNumber: 1, amount: 900, status: 'pending' }),
    ]);

    expect(grupos.map((g) => g.id)).toEqual(['inst2', 'inst1']);
  });

  it('soma as parcelas em aberto pelo valor REAL de cada uma', () => {
    // Última parcela ajustada (arredondamento): a soma não pode assumir N x valor da 1ª.
    const grupos = buildInstallmentGroups([
      parcela({ id: 'a', installmentNumber: 1, amount: 300, status: 'paid' }),
      parcela({ id: 'b', installmentNumber: 2, amount: 250.5, status: 'pending' }),
    ]);

    expect(grupos[0].monthly).toBe(300);
    expect(grupos[0].remaining).toBe(250.5);
  });

  it('ignora lançamentos sem `installmentGroup`', () => {
    expect(buildInstallmentGroups([parcela({ installmentGroup: undefined })])).toEqual([]);
  });
});
// 🧪 [FIM: TESTE - INSTALLMENTS AGRUPAMENTO FONTE NICA]

// 🧪 [INÍCIO: TESTE - INSTALLMENTS INDICADORES DO DASHBOARD]
describe('installments — indicadores do Dashboard', () => {
  it('sem parcelamento o previsto é ZERO (nada de valor fixo)', () => {
    expect(installmentsRemaining([])).toBe(0);
    expect(installmentsMonthlyCommitted([])).toBe(0);
  });

  it('com tudo pago ou cancelado o saldo devedor é ZERO', () => {
    const quitado = [
      parcela({ id: 'a', installmentNumber: 1, status: 'paid' }),
      parcela({ id: 'b', installmentNumber: 2, status: 'cancelled' }),
    ];

    expect(installmentsRemaining(quitado)).toBe(0);
    expect(installmentsMonthlyCommitted(quitado)).toBe(0);
  });

  it('soma o saldo devedor e o comprometimento mensal dos grupos ativos', () => {
    const lancamentos = [
      parcela({ id: 'a', installmentGroup: 'inst1', installmentNumber: 1, amount: 300, status: 'paid' }),
      parcela({ id: 'b', installmentGroup: 'inst1', installmentNumber: 2, amount: 300, status: 'pending' }),
      parcela({ id: 'c', installmentGroup: 'inst2', installmentNumber: 1, amount: 150, status: 'pending' }),
      parcela({ id: 'd', installmentGroup: 'inst2', installmentNumber: 2, amount: 150, status: 'pending' }),
    ];

    expect(installmentsRemaining(lancamentos)).toBe(600);
    expect(installmentsMonthlyCommitted(lancamentos)).toBe(450);
  });
});
// 🧪 [FIM: TESTE - INSTALLMENTS INDICADORES DO DASHBOARD]

// 🧪 [INÍCIO: TESTE - INSTALLMENTS QUITA O PELO C I C L O DA FATUR]
describe('installments — quitação pelo CICLO da fatura (§9/A)', () => {
  it('a parcela do cartão só é quitada quando o CICLO dela foi pago', () => {
    const grupos = buildInstallmentGroups(
      [
        parcela({ id: 'a', installmentNumber: 1, date: '2025-01-10', cardId: 'card1' }),
        parcela({ id: 'b', installmentNumber: 2, date: '2025-02-10', cardId: 'card1' }),
      ],
      // Só o ciclo de janeiro (ref 2025-01) foi pago.
      { cards: [cartao()], payments: [pagamento('2025-01')] },
    );

    expect(grupos[0].paid).toBe(1);
    expect(grupos[0].remaining).toBe(300);
    expect(grupos[0].openItems.map((i) => i.id)).toEqual(['b']);
  });

  it('status `paid` do provedor NÃO quita a parcela (quem manda é o ciclo)', () => {
    const grupos = buildInstallmentGroups(
      [parcela({ id: 'a', date: '2025-03-10', cardId: 'card1', status: 'paid' })],
      { cards: [cartao()], payments: [] },
    );

    expect(grupos[0].paid).toBe(0);
    expect(grupos[0].remaining).toBe(300);
  });

  it('o dia de fechamento decide o ciclo da parcela', () => {
    // Fechamento dia 22: a compra de 25/01 cai no ciclo 2025-02 (não em 2025-01).
    const grupos = buildInstallmentGroups(
      [parcela({ id: 'a', date: '2025-01-25', cardId: 'card1' })],
      { cards: [cartao()], payments: [pagamento('2025-01')] },
    );

    expect(grupos[0].paid).toBe(0);
  });

  it('sem o cartão no contexto a parcela fica ABERTA (não há ciclo a consultar)', () => {
    const grupos = buildInstallmentGroups([parcela({ id: 'a', cardId: 'card1' })], {
      payments: [pagamento('2025-01')],
    });

    expect(grupos[0].paid).toBe(0);
    expect(grupos[0].remaining).toBe(300);
  });
});
// 🧪 [FIM: TESTE - INSTALLMENTS QUITA O PELO C I C L O DA FATUR]
// 🧪 [INÍCIO: TESTE - INSTALLMENTS CLASSIFICACAO NO CICLO]
describe('installments — classificação da compra pelo CICLO (§C-status)', () => {
  const contexto = { cards: [cartao()], payments: [pagamento('2025-01')] };

  it('a compra é PAGA quando o ciclo dela foi pago (o `status` do provedor não decide)', () => {
    const compra = parcela({ cardId: 'card1', date: '2025-01-10', status: 'pending' });
    expect(classificacaoNoCiclo(compra, contexto)).toBe('paga');
  });

  it('a compra é ATRASADA quando o ciclo venceu sem pagamento', () => {
    const compra = parcela({ cardId: 'card1', date: '2025-01-10' });
    // 10/01 cai no ciclo 2025-01, que vence em 01/02/2025 (já passou).
    expect(classificacaoNoCiclo(compra, { cards: [cartao()], payments: [] })).toBe('atrasada');
  });

  it('a compra é PENDENTE no ciclo que ainda não venceu (compra nunca está "aberta")', () => {
    const compra = parcela({ cardId: 'card1', date: '2030-01-10' });
    expect(classificacaoNoCiclo(compra, { cards: [cartao()], payments: [] })).toBe('pendente');
  });

  it('cancelada vence o ciclo pago', () => {
    const compra = parcela({ cardId: 'card1', date: '2025-01-10', status: 'cancelled' });
    expect(classificacaoNoCiclo(compra, contexto)).toBe('cancelada');
  });

  it('sem cartão (ou cartão desconhecido) vale a regra do `status`', () => {
    expect(classificacaoNoCiclo(parcela({ status: 'paid' }), {})).toBe('paga');
    expect(classificacaoNoCiclo(parcela({ status: 'pending' }), {})).toBe('pendente');
    expect(classificacaoNoCiclo(parcela({ status: 'overdue' }), {})).toBe('atrasada');
    expect(classificacaoNoCiclo(parcela({ cardId: 'outro' }), contexto)).toBe('paga');
  });
});
// 🧪 [FIM: TESTE - INSTALLMENTS CLASSIFICACAO NO CICLO]
// 🧪 [INÍCIO: TESTE - INSTALLMENTS DIVIDIR EM PARCELAS]
describe('installments — divisão em parcelas (espelho do domínio)', () => {
  it('divide em partes iguais e a ÚLTIMA absorve o arredondamento', () => {
    const parcelas = dividirEmParcelas(1000, 4, '2026-01-10');
    expect(parcelas.map((p) => p.valor)).toEqual([250, 250, 250, 250]);
    expect(parcelas.map((p) => p.numero)).toEqual([1, 2, 3, 4]);
    expect(parcelas.map((p) => p.total)).toEqual([4, 4, 4, 4]);
  });

  it('a soma continua EXATA quando a divisão não é por igual', () => {
    const parcelas = dividirEmParcelas(100, 3, '2026-01-10');
    expect(parcelas[0].valor).toBe(33.33);
    expect(parcelas[2].valor).toBe(33.34); // absorve o centavo
    const soma = parcelas.reduce((total, p) => total + p.valor, 0);
    expect(Math.round(soma * 100) / 100).toBe(100);
  });

  it('as datas andam MÊS a mês a partir da data da compra', () => {
    expect(dividirEmParcelas(300, 3, '2026-01-10').map((p) => p.data)).toEqual([
      '2026-01-10',
      '2026-02-10',
      '2026-03-10',
    ]);
    // Fim de mês é ajustado (31/01 + 1 mês = 28/02).
    expect(dividirEmParcelas(200, 2, '2026-01-31')[1].data).toBe('2026-02-28');
  });

  it('uma parcela (à vista) ou valor/data inválidos devolvem lista vazia', () => {
    expect(dividirEmParcelas(100, 1, '2026-01-10')).toEqual([]);
    expect(dividirEmParcelas(0, 3, '2026-01-10')).toEqual([]);
    expect(dividirEmParcelas(100, 3, '')).toEqual([]);
  });
});
// 🧪 [FIM: TESTE - INSTALLMENTS DIVIDIR EM PARCELAS]
// ⚙️ [FIM: LIB - INSTALLMENTS]

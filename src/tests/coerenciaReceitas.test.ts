// 🧪 [INÍCIO: TESTE - COERENCIA RECEITAS]
import { describe, expect, it } from 'vitest';
import { buildDre } from '../lib/dre.ts';
import { statusBreakdown } from '../lib/reportSections.ts';
import { creditosSemContrapartidaTotal, monthTotals } from '../lib/totals.ts';
import type { Category, Transaction } from '../types/index.ts';

/**
 * COERÊNCIA ENTRE TELAS — "Receitas" é UM número (§3/§47).
 *
 * Caso real (set/2026): a importação do Mercado Pago trouxe 157 movimentações do cofrinho para a
 * carteira. Ensinadas como transferência para a MESMA conta, viraram CRÉDITO SEM CONTRAPARTIDA
 * (§47) — R$ 6.143,72 de receita que o Dashboard e a DRE somavam e a lista de Recebimentos (por
 * `type`) não mostrava: dois números para a MESMA competência (8.763,18 × 2.619,46).
 *
 * Depois da correção as telas fecham: o card "Recebido" usa `monthTotals` (contrato §3), a
 * diferença aparece NOMEADA (`creditosSemContrapartidaTotal`) e a SITUAÇÃO (a receber/atrasado)
 * continua sendo a do tipo `income`.
 */
const categoria = (id: string, name: string, type: Category['type']): Category => ({
  id,
  name,
  icon: 'wallet',
  color: '#000000',
  type,
  subcategories: [],
});

const tx = (over: Partial<Transaction>): Transaction => ({
  id: 't',
  type: 'income',
  description: 'Lançamento',
  amount: 0,
  date: '2026-09-10',
  categoryId: 'catRec',
  accountId: 'cc',
  status: 'paid',
  tags: [],
  isFixed: false,
  ...over,
});

const CATEGORIAS = [
  categoria('catRec', 'Pix recebido', 'income'),
  categoria('catDesp', 'Compras', 'expense'),
  categoria('catTransf', 'Transferências', 'transfer'),
];

const SETEMBRO: Transaction[] = [
  tx({ id: 'r1', description: 'Pix', amount: 2619.46 }),
  tx({ id: 'd1', type: 'expense', description: 'Compras', amount: 1023.44, categoryId: 'catDesp' }),
  // §47: cofrinho -> carteira com a MESMA conta nas duas pontas = crédito sem contrapartida.
  tx({
    id: 'c1',
    type: 'transfer',
    description: 'Saldo Mercado Pago',
    amount: 6143.72,
    toAccountId: 'cc',
    categoryId: 'catTransf',
  }),
  // Aporte entre contas DIFERENTES: neutro (não entra no resultado, §22).
  tx({
    id: 'a1',
    type: 'transfer',
    description: 'Aporte',
    amount: 500,
    accountId: 'cc',
    toAccountId: 'cofrinho',
    categoryId: 'catTransf',
  }),
  // Receita PENDENTE: situação "a receber" — nunca receita do mês (§3).
  tx({ id: 'p1', description: 'Cliente', amount: 300, status: 'pending' }),
];

describe('coerência de "Receitas" entre as telas (§3/§47)', () => {
  it('o total do Dashboard (contrato) inclui o crédito sem contrapartida', () => {
    const totais = monthTotals(SETEMBRO);
    expect(totais.receitas).toBe(8763.18);
    expect(totais.despesas).toBe(1023.44);
    expect(totais.saldo).toBe(7739.74);
  });

  it('a DRE chega ao MESMO total de receitas do Dashboard', () => {
    const dre = buildDre('2026-09', SETEMBRO, CATEGORIAS);
    expect(dre.totals.grossRevenue + dre.totals.financialIncome).toBe(
      monthTotals(SETEMBRO).receitas,
    );
  });

  it('o card "Recebido" fecha com a LISTA por tipo + os créditos nomeados', () => {
    const listaPorTipo = SETEMBRO.filter((t) => t.type === 'income' && t.status === 'paid').reduce(
      (soma, t) => soma + t.amount,
      0,
    );
    const creditos = creditosSemContrapartidaTotal(SETEMBRO);
    expect(listaPorTipo).toBe(2619.46);
    expect(creditos).toBe(6143.72);
    expect(listaPorTipo + creditos).toBe(monthTotals(SETEMBRO).receitas);
  });

  it('a SITUAÇÃO continua sendo a do tipo: a receita pendente não virou recebida', () => {
    const status = statusBreakdown(SETEMBRO.filter((t) => t.type === 'income'), 'income');
    expect(status.paid).toBe(2619.46);
    expect(status.pending).toBe(300);
  });

  it('transferência entre contas DIFERENTES não infla receita nem despesa', () => {
    expect(creditosSemContrapartidaTotal(SETEMBRO.filter((t) => t.id === 'a1'))).toBe(0);
    expect(monthTotals(SETEMBRO.filter((t) => t.id === 'a1')).receitas).toBe(0);
  });
});
// 🧪 [FIM: TESTE - COERENCIA RECEITAS]

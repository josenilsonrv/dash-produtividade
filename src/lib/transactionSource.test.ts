// ⚙️ [INÍCIO: LIB - TRANSACTIONSOURCE]
import { describe, expect, it } from 'vitest';
import {
  categoriaDeSistema,
  categoriaNaoSobrescrivivel,
  estaSemCategoria,
  isImported,
  keepFacts,
  mudancaEmLote,
  sourceFromFormat,
  sourceLabel,
  categorySourceLabel,
} from './transactionSource.ts';
import type { Transaction } from '../types/index.ts';

const lancamento = (campos: Partial<Transaction> = {}): Transaction =>
  ({
    id: 't1',
    type: 'expense',
    description: 'Saldo Mercado Pago',
    amount: 5,
    date: '2026-09-16',
    categoryId: 'catAli',
    accountId: 'acc1',
    status: 'paid',
    tags: ['importado'],
    source: 'mercadopago',
    ...campos,
  }) as Transaction;

// 🧪 [INÍCIO: TESTE - ORIGEM DO LAN AMENTO 46]
describe('origem do lançamento (§46)', () => {
  it('traduz o formato do lote para a origem', () => {
    expect(sourceFromFormat('OFX')).toBe('ofx');
    expect(sourceFromFormat('CSV')).toBe('csv');
    expect(sourceFromFormat('Excel')).toBe('xlsx');
    expect(sourceFromFormat('PDF')).toBe('pdf');
    expect(sourceFromFormat('Open Finance')).toBe('openfinance');
    expect(sourceFromFormat('Mercado Pago')).toBe('mercadopago');
  });

  it('rotula a origem com um nome legível', () => {
    expect(sourceLabel('mercadopago')).toBe('Mercado Pago');
    expect(sourceLabel('openfinance')).toBe('Open Finance');
    expect(sourceLabel(undefined)).toBe('Manual');
  });

  it('considera importado só o que veio de fora', () => {
    expect(isImported({ source: 'mercadopago', tags: [] })).toBe(true);
    expect(isImported({ source: 'ofx', tags: [] })).toBe(true);
    expect(isImported({ source: 'manual', tags: [] })).toBe(false);
    expect(isImported({ source: 'recurrence', tags: [] })).toBe(false);
    // Gerado pelo recebimento de uma Conta a Receber (§49) — não é importação.
    expect(isImported({ source: 'receivable', tags: [] })).toBe(false);
    // Gerado pelo registro de uma Distribuição de Lucros (§49) — também não.
    expect(isImported({ source: 'profit', tags: [] })).toBe(false);
    // Calculados pelo PRÓPRIO app a partir de um cadastro (§54 estoque / §55 folha): também não
    // são importação — por isso NÃO caem na trava de fatos do §50 e continuam editáveis.
    expect(isImported({ source: 'stock', tags: [] })).toBe(false);
    expect(isImported({ source: 'payroll', tags: [] })).toBe(false);
  });

  it('usa a tag legada quando a origem ainda não existe (registro antigo)', () => {
    expect(isImported({ tags: ['importado'] })).toBe(true);
    expect(isImported({ tags: [] })).toBe(false);
  });

  it('rotula como a categoria foi decidida', () => {
    expect(categorySourceLabel('rule')).toBe('Regra permanente');
    expect(categorySourceLabel('provider')).toBe('Categoria do banco');
    expect(categorySourceLabel('manual')).toBe('Definida por você');
    expect(categorySourceLabel('system')).toBe('Decisão do sistema');
    // "Identificada pelo app" (§47): a transferência entre contas próprias não veio de
    // palavra-chave nem de "primeira do tipo" — o app a reconheceu.
    expect(categorySourceLabel('detected')).toBe('Identificada pelo app');
    expect(categorySourceLabel('')).toBe('Automática');
    expect(categorySourceLabel(undefined)).toBe('Automática');
  });

  it('reconhece o que está SEM CATEGORIA para o filtro/exibição (§64)', () => {
    // Vazio: o comportamento novo da §64 (o importado sem regra/palavra-chave).
    expect(estaSemCategoria({ categoryId: '', categorySource: '' })).toBe(true);
    // Chute final antigo ("primeira do tipo"): mesmo tendo `categoryId`, conta como sem categoria.
    expect(estaSemCategoria({ categoryId: 'cat1', categorySource: 'fallback' })).toBe(true);
    // Decisão real: fora do filtro.
    expect(estaSemCategoria({ categoryId: 'cat1', categorySource: 'rule' })).toBe(false);
    expect(estaSemCategoria({ categoryId: 'cat1', categorySource: 'manual' })).toBe(false);
    expect(estaSemCategoria({ categoryId: 'cat1', categorySource: 'keyword' })).toBe(false);
  });

  it('reconhece a decisão NÃO sobrescrevível (manual e sistema) — §M9/D4', () => {
    expect(categoriaNaoSobrescrivivel('manual')).toBe(true);
    expect(categoriaNaoSobrescrivivel('system')).toBe(true);
    expect(categoriaNaoSobrescrivivel('rule')).toBe(false);
    expect(categoriaNaoSobrescrivivel('')).toBe(false);
    expect(categoriaNaoSobrescrivivel(undefined)).toBe(false);
    // Só o sistema é estrutural (não se restaura); manual é restaurável por definição.
    expect(categoriaDeSistema('system')).toBe(true);
    expect(categoriaDeSistema('manual')).toBe(false);
  });
});
// 🧪 [FIM: TESTE - ORIGEM DO LAN AMENTO 46]

// 🧪 [INÍCIO: TESTE - TIPO E DESTINO SAO DO USUARIO]
describe('tipo e destino são do USUÁRIO (§50)', () => {
  it('keepFacts não reverte tipo, destino nem a conta de origem — só valor, data e cartão', () => {
    const original = lancamento({ type: 'expense', toAccountId: 'acc1' });
    const editado = lancamento({
      type: 'income',
      toAccountId: 'acc9',
      accountId: 'accInv',
      amount: 99,
    });

    const salvo = keepFacts(original, editado);

    // A organização do usuário passa (tipo, destino e a CONTA de origem — §47).
    expect(salvo.type).toBe('income');
    expect(salvo.toAccountId).toBe('acc9');
    expect(salvo.accountId).toBe('accInv');
    // O fato do extrato continua o do original.
    expect(salvo.amount).toBe(5);
    expect(salvo.date).toBe('2026-09-16');
    expect(salvo.status).toBe('paid');
  });

  it('o VÍNCULO com a importação nunca se perde (lote, provedor e nome original)', () => {
    const original = lancamento({
      importJobId: 'job1',
      externalId: 'ext-1',
      fitid: 'FIT-1',
      originalDescription: 'COMPRA CARTAO XYZ 123',
    });
    // A tela manda tudo trocado (título novo, tipo novo, valor novo, sem os campos de vínculo).
    const editado = lancamento({
      description: 'Padaria',
      type: 'income',
      amount: 99,
      date: '2026-10-01',
      accountId: 'acc9',
      importJobId: undefined,
      externalId: undefined,
      fitid: undefined,
      originalDescription: 'Padaria',
    });

    const salvo = keepFacts(original, editado);

    expect(salvo.description).toBe('Padaria'); // o título é do usuário
    expect(salvo.type).toBe('income'); // e o tipo também
    // O rastro continua ligado à importação original.
    expect(salvo.importJobId).toBe('job1');
    expect(salvo.externalId).toBe('ext-1');
    expect(salvo.fitid).toBe('FIT-1');
    expect(salvo.originalDescription).toBe('COMPRA CARTAO XYZ 123');
  });

  it('lançamento manual continua livre (a trava é do importado)', () => {
    const original = lancamento({ source: 'manual' });
    const editado = lancamento({ type: 'income' });
    expect(keepFacts(original, editado).type).toBe('income');
  });
});
// 🧪 [FIM: TESTE - TIPO E DESTINO SAO DO USUARIO]

// 🧪 [INÍCIO: TESTE - SITUA O DO LAN AMENTO CORRIGIR O STATUS DO U]
describe('situação do lançamento: corrigir o status é do USUÁRIO (§50)', () => {
  it('keepFacts NÃO reverte a situação — só valor, data e cartão são fato', () => {
    const original = lancamento({ status: 'pending' });
    const editado = lancamento({ status: 'paid', amount: 99, date: '2026-10-01' });

    const salvo = keepFacts(original, editado);

    // A correção do usuário passa (antes ficava presa em "pending").
    expect(salvo.status).toBe('paid');
    // E os fatos continuam os do extrato.
    expect(salvo.amount).toBe(5);
    expect(salvo.date).toBe('2026-09-16');
  });

  it('mudancaEmLote aplica a situação em TODOS e preserva os fatos de cada um', () => {
    const alvos = [
      lancamento({ id: 'a', status: 'pending' }),
      lancamento({ id: 'b', status: 'overdue', amount: 42, date: '2026-09-01' }),
    ];

    const mudados = mudancaEmLote(alvos, { status: 'paid' });

    expect(mudados.map((t) => t.status)).toEqual(['paid', 'paid']);
    // Nenhum fato foi reescrito pelo lote (é o que separa "aplicar em lote" de edição livre).
    expect(mudados.map((t) => t.amount)).toEqual([5, 42]);
    expect(mudados.map((t) => t.date)).toEqual(['2026-09-16', '2026-09-01']);
    expect(mudados.map((t) => t.accountId)).toEqual(['acc1', 'acc1']);
  });

  it('mudancaEmLote aplica o TIPO (não é fato) e preserva valor, data e cartão', () => {
    const alvos = [lancamento({ id: 'a', type: 'expense' })];

    const mudados = mudancaEmLote(alvos, { type: 'income' });

    // Organização do usuário: passa pelo lote.
    expect(mudados[0].type).toBe('income');
    // O fato do extrato segue intacto.
    expect(mudados[0].amount).toBe(5);
    expect(mudados[0].date).toBe('2026-09-16');
    expect(mudados[0].accountId).toBe('acc1');
  });
});
// 🧪 [FIM: TESTE - SITUA O DO LAN AMENTO CORRIGIR O STATUS DO U]
// ⚙️ [FIM: LIB - TRANSACTIONSOURCE]

// ⚙️ [INÍCIO: LIB - TRANSACTIONSOURCE]
import { describe, expect, it } from 'vitest';
import {
  categoriaDeSistema,
  categoriaNaoSobrescrivivel,
  FATOS_DA_TRANSFERENCIA_INTERNA,
  isImported,
  keepFacts,
  mudancaEmLote,
  podeAjustarTipo,
  sourceFromFormat,
  sourceLabel,
  categorySourceLabel,
} from './transactionSource.ts';
import type { Category, Transaction } from '../types/index.ts';

const CATEGORIAS = [
  { id: 'catTr', name: 'Transferências', categoryKey: 'transferencias', type: 'both' },
  { id: 'catAli', name: 'Alimentação', categoryKey: 'alimentacao', type: 'expense' },
] as unknown as Category[];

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

// 🧪 [INÍCIO: TESTE - TIPO AJUST VEL NA TRANSFER NCIA ENTRE CONTAS]
describe('tipo ajustável na transferência entre contas próprias (§47)', () => {
  it('libera só quando há a MARCA da coleta', () => {
    expect(podeAjustarTipo(lancamento({ tags: ['importado'] }), CATEGORIAS)).toBe(false);
    expect(
      podeAjustarTipo(lancamento({ tags: ['importado', 'transferencia-interna'] }), CATEGORIAS),
    ).toBe(true);
  });

  it('reconhece os lançamentos anteriores pela CHAVE da categoria "Transferências"', () => {
    // Sem a tag (importado antes de a marca existir), a categoria estável (§48) decide.
    expect(podeAjustarTipo(lancamento({ categoryId: 'catTr' }), CATEGORIAS)).toBe(true);
  });

  it('não vale para lançamento manual nem para outra categoria', () => {
    expect(
      podeAjustarTipo(lancamento({ source: 'manual', categoryId: 'catTr' }), CATEGORIAS),
    ).toBe(false);
    expect(podeAjustarTipo(lancamento({ categoryId: 'catAli' }), CATEGORIAS)).toBe(false);
  });

  it('keepFacts libera o tipo SEMPRE só quando pedido', () => {
    const original = lancamento({ type: 'expense', accountId: 'acc1' });
    const editado = lancamento({ type: 'income', accountId: 'acc9', amount: 99 });

    // Sem liberação: o fato vence (valor, conta e tipo voltam ao original).
    const travado = keepFacts(original, editado);
    expect(travado.type).toBe('expense');
    expect(travado.amount).toBe(5);
    expect(travado.accountId).toBe('acc1');

    // Com a liberação da transferência interna: o tipo passa; o resto continua fato.
    const liberado = keepFacts(original, editado, { liberar: FATOS_DA_TRANSFERENCIA_INTERNA });
    expect(liberado.type).toBe('income');
    expect(liberado.amount).toBe(5);
    expect(liberado.accountId).toBe('acc1');
    expect(liberado.date).toBe('2026-09-16');
    expect(liberado.status).toBe('paid');
  });

  it('lançamento manual continua livre (a trava é do importado)', () => {
    const original = lancamento({ source: 'manual' });
    const editado = lancamento({ type: 'income' });
    expect(keepFacts(original, editado).type).toBe('income');
  });
// 🧪 [FIM: TESTE - TIPO AJUST VEL NA TRANSFER NCIA ENTRE CONTAS]

// 🧪 [INÍCIO: TESTE - SITUA O DO LAN AMENTO CORRIGIR O STATUS DO U]
describe('situação do lançamento: corrigir o status é do USUÁRIO (§50)', () => {
  it('keepFacts NÃO reverte a situação — só valor, data, tipo e conta são fato', () => {
    const original = lancamento({ status: 'pending' });
    const editado = lancamento({ status: 'paid', amount: 99, date: '2026-10-01' });

    const salvo = keepFacts(original, editado);

    // A correção do usuário passa (antes ficava presa em "pending").
    expect(salvo.status).toBe('paid');
    // E os fatos continuam os do extrato.
    expect(salvo.amount).toBe(5);
    expect(salvo.date).toBe('2026-09-16');
    expect(salvo.type).toBe('expense');
    expect(salvo.accountId).toBe('acc1');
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

  it('mudancaEmLote respeita a liberação do TIPO (transferência entre contas próprias, §47)', () => {
    const alvos = [lancamento({ id: 'a', type: 'expense', categoryId: 'catTr' })];

    // Sem liberação, o tipo é fato e volta ao original.
    expect(mudancaEmLote(alvos, { type: 'income' })[0].type).toBe('expense');
    // Com a liberação da ponta única, o tipo passa.
    expect(
      mudancaEmLote(alvos, { type: 'income' }, { liberar: FATOS_DA_TRANSFERENCIA_INTERNA })[0].type,
    ).toBe('income');
  });
});

});
// 🧪 [FIM: TESTE - SITUA O DO LAN AMENTO CORRIGIR O STATUS DO U]
// ⚙️ [FIM: LIB - TRANSACTIONSOURCE]

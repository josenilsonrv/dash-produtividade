// ⚙️ [INÍCIO: LIB - CATEGORIZER]
import { describe, expect, it } from 'vitest';
import {
  alcanceDaRegra,
  bestCategoryId,
  chaveCasa,
  ehRotuloEstrutural,
  fatorPreferencial,
  fatoresDaSelecao,
  LIMITE_DA_CHAVE,
  regraCasada,
  resolveCategory,
  ruleCategoryId,
  suggestCategoryId,
  textoDaChave,
  validarChaveDaRegra,
} from './categorizer.ts';
import type { Category, CategoryKeyword, CategoryRule, Counterparty, Transaction } from '../types/index.ts';

const CATEGORIAS = [
  { id: 'c1', name: 'Transporte', categoryKey: 'transporte', icon: 'car', color: '#6366f1', type: 'expense', subcategories: [] },
  { id: 'c2', name: 'Alimentação', categoryKey: 'alimentacao', icon: 'car', color: '#6366f1', type: 'expense', subcategories: [] },
  { id: 'c3', name: 'Compras', categoryKey: 'compras', icon: 'car', color: '#6366f1', type: 'expense', subcategories: [] },
  { id: 'c4', name: 'Salário', categoryKey: 'salario', icon: 'wallet', color: '#22c55e', type: 'income', subcategories: [] },
] as unknown as Category[];

/**
 * Mesmos VETORES do backend (`test_naming_parity.py`): a mesma lista, com prioridade e tipo.
 * Aqui é um recorte do dicionário semeado — o teste prova a REGRA, não a semente inteira.
 */
const PALAVRAS: CategoryKeyword[] = [
  { id: 'kw1', term: 'mercado livre', categoryKey: 'compras', priority: 1, type: 'expense', active: true },
  { id: 'kw2', term: 'mercado', categoryKey: 'alimentacao', priority: 3, type: 'expense', active: true },
  { id: 'kw3', term: 'uber', categoryKey: 'transporte', priority: 4, type: 'expense', active: true },
  { id: 'kw4', term: 'salario', categoryKey: 'salario', priority: 5, type: 'income', active: true },
  { id: 'kw5', term: 'supermercado', categoryKey: 'alimentacao', priority: 2, type: 'expense', active: true },
];

const REGRA: CategoryRule = {
  id: 'r1',
  kind: 'merchant',
  pattern: 'Uber do Brasil',
  matchKey: 'uber do brasil',
  aliases: [],
  categoryId: 'c1',
  type: 'expense',
  source: '',
  active: true,
  createdAt: '',
  updatedAt: '',
};

const tx = (campos: Partial<Transaction>): Transaction =>
  ({
    id: 't1',
    workspaceId: 'w1',
    type: 'expense',
    description: 'Padaria da esquina',
    amount: 25,
    date: '2026-09-10',
    categoryId: 'c3',
    accountId: 'a1',
    status: 'paid',
    tags: [],
    source: 'ofx',
    ...campos,
  }) as Transaction;

// 🧪 [INÍCIO: TESTE - CATEGORIZA O PERSISTENTE 45]
describe('categorização persistente (§45)', () => {
  it('a regra vence a legenda que mudou', () => {
    expect(ruleCategoryId('UBER *TRIP BRASIL', 'expense', [REGRA])).toBe('c1');
  });

  it('a regra vence o aprendizado e as palavras-chave', () => {
    expect(bestCategoryId('Uber do Brasil', 'expense', CATEGORIAS, [], [REGRA], undefined, PALAVRAS)).toBe('c1');
  });

  it('regra de despesa não categoriza receita', () => {
    expect(ruleCategoryId('Uber do Brasil', 'income', [REGRA])).toBeUndefined();
  });

  it('regra pausada é ignorada', () => {
    expect(ruleCategoryId('Uber do Brasil', 'expense', [{ ...REGRA, active: false }])).toBeUndefined();
  });

  it('casamento por alias aprendido', () => {
    expect(ruleCategoryId('UBER *TRIP 9931', 'expense', [{ ...REGRA, aliases: ['uber trip'] }])).toBe('c1');
  });

  it('regra restrita a um provedor não vaza para o arquivo (§45)', () => {
    const doMp: CategoryRule = { ...REGRA, source: 'mercadopago' };

    expect(ruleCategoryId('Uber do Brasil', 'expense', [doMp], 'csv')).toBeUndefined();
    expect(ruleCategoryId('Uber do Brasil', 'expense', [doMp], 'mercadopago')).toBe('c1');
    // Sem origem na regra, vale para todos — inclusive o arquivo.
    expect(ruleCategoryId('Uber do Brasil', 'expense', [REGRA], 'csv')).toBe('c1');
  });

  it('fator preferencial é estabelecimento > pessoa > instituição', () => {
    const fator = fatorPreferencial([
      { kind: 'institution', name: 'Nubank' },
      { kind: 'person', name: 'Maria Souza' },
      { kind: 'merchant', name: 'Uber do Brasil' },
    ]);
    expect(fator?.kind).toBe('merchant');
    expect(fatorPreferencial([{ kind: 'institution', name: 'Nubank' }])?.name).toBe('Nubank');
    expect(fatorPreferencial([])).toBeUndefined();
  });
});
// 🧪 [FIM: TESTE - CATEGORIZA O PERSISTENTE 45]

// 🧪 [INÍCIO: TESTE - REGRA DE TRANSFERENCIA 47]
describe('regra de transferência (§47)', () => {
  const REGRA_TRANSFER: CategoryRule = {
    ...REGRA,
    id: 'r-transfer',
    kind: 'institution',
    pattern: 'Pix recebido',
    matchKey: 'pix recebido',
    categoryId: 'c9',
    type: 'transfer',
    toAccountId: 'a-destino',
  };

  it('casa QUALQUER direção (a ponta única importada entra como receita/despesa)', () => {
    expect(regraCasada('Pix recebido', 'income', [REGRA_TRANSFER])?.type).toBe('transfer');
    expect(regraCasada('Pix recebido', 'expense', [REGRA_TRANSFER])?.toAccountId).toBe('a-destino');
    expect(ruleCategoryId('Pix recebido', 'income', [REGRA_TRANSFER])).toBe('c9');
  });

  it('a regra de categoria (sem transfer) continua presa ao tipo', () => {
    expect(regraCasada('Uber do Brasil', 'income', [REGRA])).toBeUndefined();
  });

  it('a prévia de alcance de uma transferência conta TODOS os tipos', () => {
    const transacoes = [
      tx({ id: 'a', description: 'Pix recebido', type: 'income' }),
      tx({ id: 'b', description: 'Pix recebido', type: 'expense' }),
      tx({ id: 'c', description: 'Pix recebido', type: 'transfer' }),
    ];

    expect(alcanceDaRegra('pix recebido', transacoes, 'transfer').total).toBe(3);
    expect(alcanceDaRegra('pix recebido', transacoes, 'expense').total).toBe(1);
  });
});
// 🧪 [FIM: TESTE - REGRA DE TRANSFERENCIA 47]

// 🧪 [INÍCIO: TESTE - DICION RIO COMO D A D O P12]
describe('dicionário como DADO (§P12)', () => {
  it('respeita a PRIORIDADE: "mercado livre" vence "mercado"', () => {
    // Antes o navegador dizia Alimentação e o servidor dizia Compras; agora há UMA resposta.
    expect(suggestCategoryId('Mercado Livre', 'expense', CATEGORIAS, PALAVRAS)).toBe('c3');
    expect(suggestCategoryId('MERCADO LIVRE*123', 'expense', CATEGORIAS, PALAVRAS)).toBe('c3');
    expect(suggestCategoryId('Supermercado Extra', 'expense', CATEGORIAS, PALAVRAS)).toBe('c2');
  });

  it('respeita o TIPO: palavra de receita não casa despesa', () => {
    expect(suggestCategoryId('Salário mensal', 'income', CATEGORIAS, PALAVRAS)).toBe('c4');
    expect(suggestCategoryId('Salário mensal', 'expense', CATEGORIAS, PALAVRAS)).toBeUndefined();
  });

  it('casa por PALAVRA (fronteira): "das" não casa "vendas"', () => {
    const palavras: CategoryKeyword[] = [
      { id: 'x', term: 'das', categoryKey: 'impostos', priority: 1, type: 'expense', active: true },
    ];
    const categorias = [
      ...CATEGORIAS,
      { id: 'c9', name: 'Impostos', categoryKey: 'impostos', type: 'expense' },
    ] as unknown as Category[];
    expect(suggestCategoryId('Vendas da loja', 'expense', categorias, palavras)).toBeUndefined();
    expect(suggestCategoryId('DAS MEI 2026', 'expense', categorias, palavras)).toBe('c9');
  });

  it('palavra desligada é ignorada', () => {
    const desligada = PALAVRAS.map((p) => (p.term === 'uber' ? { ...p, active: false } : p));
    expect(suggestCategoryId('Uber do Brasil', 'expense', CATEGORIAS, desligada)).toBeUndefined();
  });

  it('SEM o dado não há adivinhação: nenhum termo vive no código', () => {
    // Se houvesse RULES embutido, "Mercado Livre" casaria sem `keywords`.
    expect(suggestCategoryId('Mercado Livre', 'expense', CATEGORIAS, [])).toBeUndefined();
    expect(suggestCategoryId('Uber do Brasil', 'expense', CATEGORIAS)).toBeUndefined();
  });
});
// 🧪 [FIM: TESTE - DICION RIO COMO D A D O P12]

// 🧪 [INÍCIO: TESTE - RASTRO DA DECIS O 46]
describe('rastro da decisão (§46)', () => {
  it('resolveCategory devolve o RASTRO da decisão', () => {
    expect(resolveCategory('UBER *TRIP BRASIL', 'expense', CATEGORIAS, [], [REGRA], 'csv')).toEqual({
      categoryId: 'c1',
      source: 'rule',
    });
    expect(
      resolveCategory('Mercado Livre', 'expense', CATEGORIAS, [], [], undefined, PALAVRAS),
    ).toEqual({ categoryId: 'c3', source: 'keyword' });
    expect(
      resolveCategory('Descrição sem palavra-chave', 'expense', CATEGORIAS, [], [], undefined, PALAVRAS).source,
    ).toBe('fallback');
  });

  it('o aprendizado (mesma descrição) vence a palavra-chave', () => {
    const historico = [tx({ description: 'Padaria da esquina', type: 'expense', categoryId: 'c1' })];
    expect(
      resolveCategory('Padaria da esquina', 'expense', CATEGORIAS, historico, [], undefined, PALAVRAS),
    ).toEqual({ categoryId: 'c1', source: 'learned' });
  });

  it('a memória é do ESTABELECIMENTO/NOME: ajustar o TIPO do lançamento não a apaga (§50)', () => {
    // O usuário organizou o lançamento antigo como RECEITA. O próximo extrato com o mesmo nome
    // (despesa) continua herdando a categoria — o tipo é organização, não identidade do nome.
    const historico = [tx({ description: 'Padaria da esquina', type: 'income', categoryId: 'c1' })];
    expect(
      resolveCategory('Padaria da esquina', 'expense', CATEGORIAS, historico, [], undefined, PALAVRAS),
    ).toEqual({ categoryId: 'c1', source: 'learned' });
  });

  it('na mesma descrição vence a decisão mais RECENTE (paridade com o servidor)', () => {
    const historico = [
      tx({ id: 'antigo', description: 'Padaria da esquina', date: '2026-01-10', categoryId: 'c1' }),
      tx({ id: 'novo', description: 'Padaria da esquina', date: '2026-09-10', categoryId: 'c2' }),
    ];
    expect(
      resolveCategory('Padaria da esquina', 'expense', CATEGORIAS, historico, [], undefined, PALAVRAS)
        .categoryId,
    ).toBe('c2');
  });
});
// 🧪 [FIM: TESTE - RASTRO DA DECIS O 46]

// 🧪 [INÍCIO: TESTE - PALAVRA DA REGRA LITERAL COM TETO 45]
describe('palavra da regra: literal, com teto (§45)', () => {
  it('aceita palavra simples ou frase — o que se cobra é o teto de caracteres', () => {
    expect(textoDaChave('  saldo   mercado pago ')).toBe('saldo mercado pago');
    expect(validarChaveDaRegra('Netflix')).toBeUndefined();
    expect(validarChaveDaRegra('saldo mercado pago')).toBeUndefined();
    expect(validarChaveDaRegra('')).toBe('Informe a palavra da regra.');
    expect(validarChaveDaRegra('   ')).toBe('Informe a palavra da regra.');
    // O teto é INCLUSIVO e é o mesmo do servidor (`LIMITE_DA_CHAVE`).
    expect(validarChaveDaRegra('p'.repeat(LIMITE_DA_CHAVE))).toBeUndefined();
    expect(validarChaveDaRegra('p'.repeat(LIMITE_DA_CHAVE + 1))).toContain(String(LIMITE_DA_CHAVE));
  });

  it('casa pelo texto literal, mesmo sendo UMA palavra (Netflix)', () => {
    const regra: CategoryRule = { ...REGRA, kind: 'unknown', pattern: 'Netflix', matchKey: 'netflix' };
    expect(ruleCategoryId('NETFLIX.COM', 'expense', [regra])).toBe('c1');
    expect(ruleCategoryId('Netflix Assinatura', 'expense', [regra])).toBe('c1');
  });

  it('"saldo" alcança "Saldo Mercado Pago" (contém) e a prévia conta isso', () => {
    expect(chaveCasa('saldo', 'saldo mercado pago')).toBe(true);
    const alcance = alcanceDaRegra(
      'saldo',
      [
        tx({ id: 'a', description: 'Saldo Mercado Pago', type: 'expense' }),
        tx({ id: 'b', description: 'Saldo Mercado Pago', type: 'income' }),
        tx({ id: 'c', description: 'Netflix', type: 'expense' }),
      ],
      'both',
    );
    expect(alcance.total).toBe(2);
    expect(alcance.despesas).toBe(1);
    expect(alcance.receitas).toBe(1);
    expect(alcance.nomes).toEqual(['Saldo Mercado Pago', 'Saldo Mercado Pago']);
  });

  it('a prévia respeita o TIPO escolhido', () => {
    const transacoes = [
      tx({ id: 'a', description: 'Saldo Mercado Pago', type: 'expense' }),
      tx({ id: 'b', description: 'Saldo Mercado Pago', type: 'income' }),
    ];
    expect(alcanceDaRegra('saldo', transacoes, 'expense').total).toBe(1);
    expect(alcanceDaRegra('saldo', transacoes, 'income').total).toBe(1);
    expect(alcanceDaRegra('saldo', transacoes, 'both').total).toBe(2);
    // Palavra vazia não alcança nada (a tela mostra o erro antes).
    expect(alcanceDaRegra('', transacoes).total).toBe(0);
  });

  it('reconhece o rótulo de MEIO DE PAGAMENTO (aviso, nunca bloqueio)', () => {
    expect(ehRotuloEstrutural('Saldo Mercado Pago')).toBe(true);
    expect(ehRotuloEstrutural('Pix')).toBe(true);
    expect(ehRotuloEstrutural('Cartão de crédito')).toBe(true);
    // Nomes de contraparte — inclusive de UMA palavra — não são rótulo de instrumento.
    expect(ehRotuloEstrutural('Netflix')).toBe(false);
    expect(ehRotuloEstrutural('Uber')).toBe(false);
    expect(ehRotuloEstrutural('Deepseerwea')).toBe(false);
  });
});
// 🧪 [FIM: TESTE - PALAVRA DA REGRA LITERAL COM TETO 45]
// 🧪 [INÍCIO: TESTE - FATORES DA SELECAO]
describe('fatores da seleção — "Tornar permanente" em lote (§45)', () => {
  const criarFator = (
    kind: Counterparty['kind'],
    name: string,
    id?: string,
  ): Counterparty => ({ kind, name, id });

  it('deduplica o MESMO fator (kind + nome normalizado) e junta os itens', () => {
    const itens = [
      { id: 't1', fator: criarFator('merchant', 'Uber') },
      { id: 't2', fator: criarFator('merchant', '  UBER  ') },
      { id: 't3', fator: criarFator('merchant', 'Netflix') },
    ];
    const grupos = fatoresDaSelecao(itens, (item) => item.fator);
    expect(grupos.map(({ fator }) => fator.name)).toEqual(['Uber', 'Netflix']);
    expect(grupos[0].itens.map(({ id }) => id)).toEqual(['t1', 't2']);
  });

  it('a seleção MISTA (o antigo "Selecionar todos") devolve um grupo por estabelecimento', () => {
    const itens = ['Padaria', 'Uber', 'Netflix'].map((name, indice) => ({
      id: `t${indice}`,
      fator: criarFator('merchant', name),
    }));
    expect(fatoresDaSelecao(itens, (item) => item.fator)).toHaveLength(3);
  });

  it('tipos diferentes do mesmo nome são regras distintas (a chave tem o kind)', () => {
    const itens = [
      { id: 't1', fator: criarFator('merchant', 'Ana') },
      { id: 't2', fator: criarFator('person', 'Ana') },
    ];
    expect(fatoresDaSelecao(itens, (item) => item.fator)).toHaveLength(2);
  });

  it('ignora item sem fator e fator sem nome', () => {
    const selecao: { id: string; fator: Counterparty | undefined }[] = [
      { id: 't1', fator: undefined },
      { id: 't2', fator: criarFator('unknown', '   ') },
      { id: 't3', fator: criarFator('unknown', 'Pix recebido') },
    ];
    const grupos = fatoresDaSelecao(selecao, (item) => item.fator);
    expect(grupos.map(({ itens }) => itens[0].id)).toEqual(['t3']);
  });
});
// 🧪 [FIM: TESTE - FATORES DA SELECAO]
// ⚙️ [FIM: LIB - CATEGORIZER]

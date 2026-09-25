// ⚙️ [INÍCIO: LIB - IMPORTDEDUP]
import { describe, expect, it } from 'vitest';
import {
  classifyCandidates,
  classifyCandidatesCruzado,
  descriptionSimilarity,
  findDuplicate,
  findDuplicateEntreContas,
  hashString,
  indexarExistentes,
  normalizeText,
  summarizeLevels,
  transactionHash,
} from './importDedup.ts';
import type { DedupCandidate, DedupSource } from './importDedup.ts';
import type { Transaction } from '../types/index.ts';

/** Lançamento completo (o que já existe na base). */
const tx = (overrides: Partial<Transaction> = {}): Transaction => ({
  id: 't1',
  type: 'expense',
  description: 'Lançamento',
  amount: 10,
  date: '2025-01-05',
  categoryId: 'cat1',
  accountId: 'acc1',
  status: 'paid',
  tags: [],
  isFixed: false,
  ...overrides,
});

/** Linha vinda de um extrato (o que se quer importar). */
// 🧪 [INÍCIO: TESTE - CANDIDATE]
type Candidate = DedupSource & DedupCandidate;

const row = (overrides: Partial<Candidate> = {}): Candidate => ({
  accountId: 'acc1',
  date: '2025-01-05',
  amount: 10,
  description: 'Café',
  ...overrides,
});

/**
 * Paridade com `backend/app/domain/dedup.py`.
 *
 * Os vetores do hash foram gerados executando a MESMA função no Node e são usados também
 * nos testes do Python — se os dois lados divergirem, um dos dois testes quebra.
 */
// 🧪 [FIM: TESTE - CANDIDATE]
// 🧪 [INÍCIO: TESTE - IMPORT DEDUP PARIDADE COM O BACKEND]
describe('importDedup — paridade com o backend', () => {
  it('hashString (djb2) produz os vetores compartilhados com o Python', () => {
    expect(hashString('hello world')).toBe('3551c8c1');
    expect(hashString('w1|acc1|2025-01-05|8500.00|salario')).toBe('f5273444');
    expect(hashString('alimentacao saude')).toBe('087d8355');
    expect(hashString('')).toBe('00001505');
  });

  it('normalizeText tira acentos, pontuação e espaços repetidos', () => {
    expect(normalizeText('Salário')).toBe('salario');
    expect(normalizeText('Pão de Açúcar!!')).toBe('pao de acucar');
    expect(normalizeText('  Uber - Viagem   centro  ')).toBe('uber viagem centro');
  });

  it('transactionHash usa o mesmo vetor do Node/Python', () => {
    const transaction = {
      workspaceId: 'w1',
      accountId: 'acc1',
      date: '2025-01-05',
      amount: 8500,
      description: 'Salário',
    };
    expect(transactionHash(transaction)).toBe('f5273444');
  });

  it('descriptionSimilarity é o Jaccard das palavras com mais de 2 letras', () => {
    expect(descriptionSimilarity('Supermercado Extra', 'Supermercado Extra')).toBe(1);
    expect(descriptionSimilarity('Supermercado Extra', 'Supermercado Pão de Açúcar')).toBe(0.25);
    expect(descriptionSimilarity('', 'qualquer coisa')).toBe(0);
  });
});
// 🧪 [FIM: TESTE - IMPORT DEDUP PARIDADE COM O BACKEND]

// 🧪 [INÍCIO: TESTE - IMPORT DEDUP PRIORIDADE DA DEDUPLICA O]
describe('importDedup — prioridade da deduplicação', () => {
  const existing = [
    tx({ id: 't1', description: 'A', externalId: 'ext-1' }),
    tx({ id: 't2', date: '2025-01-06', amount: 20, description: 'B', fitid: 'FIT-2' }),
  ];

  it('externalId tem prioridade máxima', () => {
    expect(findDuplicate(row({ externalId: 'ext-1' }), existing)).toEqual({
      level: 'externalId',
      transactionId: 't1',
    });
  });

  it('depois FITID, depois hash exato', () => {
    expect(findDuplicate(row({ fitid: 'FIT-2' }), existing)).toEqual({
      level: 'fitid',
      transactionId: 't2',
    });

    const porHash = [tx({ id: 't1', workspaceId: 'w1', description: 'Café' })];
    expect(
      findDuplicate(row({ workspaceId: 'w1', description: 'cafe' }), porHash),
    ).toEqual({ level: 'hash', transactionId: 't1' });
  });

  it('por fim similaridade (mesmo valor, data próxima e Jaccard >= 0,6)', () => {
    const descricao = 'Supermercado Pão de Açúcar';
    const porSimilaridade = [tx({ id: 't1', amount: 100, description: descricao })];
    const candidato = row({
      date: '2025-01-06',
      amount: 100,
      description: 'Supermercado Pão de Açúcar Centro',
    });

    expect(descriptionSimilarity(descricao, candidato.description)).toBeGreaterThanOrEqual(0.6);
    expect(findDuplicate(candidato, porSimilaridade)).toEqual({ level: 'similar', transactionId: 't1' });
  });

  it('ignora o que está fora da janela de dias ou tem valor diferente', () => {
    const porSimilaridade = [tx({ id: 't1', amount: 100, description: 'Supermercado Extra' })];

    expect(findDuplicate(row({ date: '2025-03-05', amount: 100, description: 'Supermercado Extra' }), porSimilaridade)).toBeNull();
    expect(findDuplicate(row({ date: '2025-01-06', amount: 999, description: 'Supermercado Extra' }), porSimilaridade)).toBeNull();
  });
});
// 🧪 [FIM: TESTE - IMPORT DEDUP PRIORIDADE DA DEDUPLICA O]

// 🧪 [INÍCIO: TESTE - IMPORT DEDUP CLASSIFICA O DO LOTE]
describe('importDedup — classificação do lote', () => {
  it('separa novas das duplicadas e resume por nível', () => {
    const existing = [tx({ id: 't1', workspaceId: 'w1', description: 'Café', fitid: 'F1' })];
    const candidates = [
      row({ workspaceId: 'w1', description: 'Café', fitid: 'F1' }),
      row({ workspaceId: 'w1', date: '2025-02-10', amount: 55, description: 'Livro novo' }),
    ];

    const { unique, duplicates } = classifyCandidates(candidates, existing);
    expect(unique).toHaveLength(1);
    expect(unique[0].description).toBe('Livro novo');
    expect(duplicates).toHaveLength(1);
    expect(duplicates[0].match.level).toBe('fitid');
    expect(summarizeLevels(duplicates)).toEqual({ externalId: 0, fitid: 1, hash: 0, similar: 0 });
  });

  it('reimportar o mesmo arquivo marca tudo como duplicado', () => {
    const rows = [
      row({ workspaceId: 'w1', description: 'Café' }),
      row({ workspaceId: 'w1', date: '2025-01-06', amount: 20, description: 'Pão' }),
    ];

    const primeira = classifyCandidates(rows, []);
    expect(primeira.unique).toHaveLength(2);
    expect(primeira.duplicates).toHaveLength(0);

    const jaImportado = primeira.unique.map((item, index) => tx({ id: `t${index}`, ...item }));
    const segunda = classifyCandidates(rows, jaImportado);
    expect(segunda.unique).toHaveLength(0);
    expect(segunda.duplicates).toHaveLength(2);
  });
});

/**
 * ROBUSTEZ com histórico grande (§UX): a prévia estima as duplicadas NO NAVEGADOR a cada
 * render, então a comparação precisa ser barata. Antes, cada linha varria a lista inteira
 * (`filter` por portador) e recalculava o hash de todos os lançamentos da conta: medido, 2.000
 * linhas contra 5.000 lançamentos levavam ~4 s e congelavam a janela.
 */
// 🧪 [FIM: TESTE - IMPORT DEDUP CLASSIFICA O DO LOTE]
// 🧪 [INÍCIO: TESTE - IMPORT DEDUP NDICE DOS LAN AMENTOS EXISTENTE]
describe('importDedup — índice dos lançamentos existentes', () => {
  it('o índice devolve o mesmo resultado da busca direta (mesma evidência, mesma ordem)', () => {
    const existing = [
      tx({ id: 't1', workspaceId: 'w1', description: 'Cafe', externalId: 'EXT-1' }),
      tx({ id: 't2', workspaceId: 'w1', description: 'Pao', fitid: 'FIT-1' }),
      tx({
        id: 't3',
        workspaceId: 'w1',
        description: 'Supermercado Extra',
        date: '2025-03-05',
        amount: 100,
      }),
      tx({ id: 't4', workspaceId: 'outra', description: 'Cafe', externalId: 'EXT-1' }),
    ];
    const indice = indexarExistentes(existing);
    const casos: Candidate[] = [
      row({ workspaceId: 'w1', externalId: 'EXT-1' }),
      row({ workspaceId: 'w1', fitid: 'FIT-1' }),
      row({ workspaceId: 'w1', date: '2025-03-05', amount: 100, description: 'Supermercado Extra' }),
      row({
        workspaceId: 'w1',
        date: '2025-03-06',
        amount: 100,
        description: 'Supermercado Extra ME',
      }),
      row({ workspaceId: 'outra', externalId: 'EXT-1' }),
      row({ workspaceId: 'w1', date: '2025-09-09', amount: 77, description: 'Nada a ver' }),
    ];

    for (const caso of casos) {
      expect(findDuplicate(caso, existing, indice)).toEqual(findDuplicate(caso, existing));
    }
  });

  it('aguenta milhares de linhas contra milhares de lançamentos (sem travar a prévia)', () => {
    const existing = Array.from({ length: 3000 }, (_, indice) =>
      tx({
        id: `t${indice}`,
        workspaceId: 'w1',
        description: `LANCAMENTO ANTIGO ${indice}`,
        amount: 10 + (indice % 500),
        date: '2026-07-01',
      }),
    );
    const rows = Array.from({ length: 1000 }, (_, indice) =>
      row({
        workspaceId: 'w1',
        description: `LANCAMENTO ANTIGO ${indice}`,
        amount: 10 + (indice % 500),
        date: '2026-07-01',
      }),
    );

    const inicio = performance.now();
    const { duplicates } = classifyCandidates(rows, existing);
    const decorrido = performance.now() - inicio;

    // Todas as 1.000 linhas JÁ existem (mesma data/valor/descrição)…
    expect(duplicates).toHaveLength(1000);
    // …e a estimativa continua barata (a varredura antiga levava segundos neste tamanho).
    expect(decorrido).toBeLessThan(1000);
  });
});
// 🧪 [FIM: TESTE - IMPORT DEDUP NDICE DOS LAN AMENTOS EXISTENTE]


// 🧪 [INÍCIO: TESTE - IMPORT DEDUP ESCOPO POR WORKSPACE]
describe('importDedup — escopo por workspace', () => {
  it('não trata como duplicata uma linha de OUTRO workspace', () => {
    // O mesmo arquivo importado em duas empresas não pode ser descartado na segunda:
    // o FITID/ID externo do banco se repete, mas o lançamento é de outro workspace.
    const outraEmpresa = [tx({ id: 't1', workspaceId: 'w2', fitid: 'FIT-1', externalId: 'EXT-1' })];

    expect(findDuplicate(row({ workspaceId: 'w1', fitid: 'FIT-1' }), outraEmpresa)).toBeNull();
    expect(findDuplicate(row({ workspaceId: 'w1', externalId: 'EXT-1' }), outraEmpresa)).toBeNull();
  });

  it('continua detectando duplicata dentro do MESMO workspace', () => {
    const mesmaEmpresa = [tx({ id: 't1', workspaceId: 'w1', fitid: 'FIT-1', externalId: 'EXT-1' })];

    expect(findDuplicate(row({ workspaceId: 'w1', fitid: 'FIT-1' }), mesmaEmpresa)).toEqual({
      level: 'fitid',
      transactionId: 't1',
    });
    expect(findDuplicate(row({ workspaceId: 'w1', externalId: 'EXT-1' }), mesmaEmpresa)).toEqual({
      level: 'externalId',
      transactionId: 't1',
    });
  });
});
// 🧪 [FIM: TESTE - IMPORT DEDUP ESCOPO POR WORKSPACE]

// 🧪 [INÍCIO: TESTE - IMPORT DEDUP DUPLICATA E N T R E C O N T A S]
describe('importDedup — duplicata ENTRE CONTAS (§R4)', () => {
  const existente = tx({
    id: 't1',
    workspaceId: 'w1',
    accountId: 'acc1',
    date: '2025-01-05',
    amount: 100,
    description: 'Supermercado Pão de Açúcar',
  });

  it('detecta a mesma compra em contas diferentes', () => {
    const candidato = row({
      workspaceId: 'w1',
      accountId: 'acc2',
      date: '2025-01-06',
      amount: 100,
      description: 'Supermercado Pão de Açúcar Centro',
    });

    expect(findDuplicateEntreContas(candidato, [existente])).toEqual({
      level: 'similar',
      transactionId: 't1',
    });
  });

  it('a própria conta NÃO é duplicata cruzada (isso é o dedup normal)', () => {
    const candidato = row({
      workspaceId: 'w1',
      accountId: 'acc1',
      date: '2025-01-06',
      amount: 100,
      description: 'Supermercado Pão de Açúcar',
    });

    expect(findDuplicateEntreContas(candidato, [existente])).toBeNull();
  });

  it('valor fora da tolerância ou data distante não casa', () => {
    expect(
      findDuplicateEntreContas(
        row({ workspaceId: 'w1', accountId: 'acc2', date: '2025-01-06', amount: 150, description: 'Supermercado Pão de Açúcar' }),
        [existente],
      ),
    ).toBeNull();
    expect(
      findDuplicateEntreContas(
        row({ workspaceId: 'w1', accountId: 'acc2', date: '2025-03-06', amount: 100, description: 'Supermercado Pão de Açúcar' }),
        [existente],
      ),
    ).toBeNull();
  });

  it('o dedup cruzado separa a linha para conciliação', () => {
    const candidato = row({
      workspaceId: 'w1',
      accountId: 'acc2',
      date: '2025-01-06',
      amount: 100,
      description: 'Supermercado Pão de Açúcar Centro',
    });

    const resultado = classifyCandidatesCruzado([candidato], [existente]);

    expect(resultado.unique).toHaveLength(0);
    expect(resultado.duplicates).toHaveLength(1);
  });
});
// 🧪 [FIM: TESTE - IMPORT DEDUP DUPLICATA E N T R E C O N T A S]

// 🧪 [INÍCIO: TESTE - IMPORT DEDUP PORTADOR CONTA OU CART O P2]
describe('importDedup — portador conta ou cartão (§P2)', () => {
  it('transactionHash usa o cartão quando não há conta (paridade com o Python)', () => {
    const card1 = {
      workspaceId: 'w1',
      accountId: '',
      cardId: 'card1',
      date: '2025-01-05',
      amount: 100,
      description: 'Mercado',
    };
    const card2 = { ...card1, cardId: 'card2' };

    expect(transactionHash(card1)).toBe('7598f4cb');
    expect(transactionHash(card2)).toBe('89120c0c');
    expect(transactionHash(card1)).not.toBe(transactionHash(card2));
  });

  it('dois cartões com a mesma compra NÃO são duplicata', () => {
    const existente = tx({
      id: 't1',
      workspaceId: 'w1',
      accountId: '',
      cardId: 'card1',
      date: '2025-01-05',
      amount: 100,
      description: 'Mercado',
    });
    const outroCartao = row({
      workspaceId: 'w1',
      accountId: '',
      cardId: 'card2',
      date: '2025-01-05',
      amount: 100,
      description: 'Mercado',
    });

    expect(findDuplicate(outroCartao, [existente])).toBeNull();
  });

  it('o MESMO cartão com a mesma compra é duplicata (hash)', () => {
    const existente = tx({
      id: 't1',
      workspaceId: 'w1',
      accountId: '',
      cardId: 'card1',
      date: '2025-01-05',
      amount: 100,
      description: 'Mercado',
    });
    const mesma = row({
      workspaceId: 'w1',
      accountId: '',
      cardId: 'card1',
      date: '2025-01-05',
      amount: 100,
      description: 'Mercado',
    });

    expect(findDuplicate(mesma, [existente])).toEqual({ level: 'hash', transactionId: 't1' });
  });

  it('compra de cartão fica fora da dedup cruzada', () => {
    const existente = tx({
      id: 't1',
      workspaceId: 'w1',
      accountId: '',
      cardId: 'card1',
      date: '2025-01-05',
      amount: 100,
      description: 'Supermercado Extra',
    });
    const candidato = row({
      workspaceId: 'w1',
      accountId: '',
      cardId: 'card2',
      date: '2025-01-06',
      amount: 100,
      description: 'Supermercado Extra',
    });

    expect(findDuplicateEntreContas(candidato, [existente])).toBeNull();
  });
});
// 🧪 [FIM: TESTE - IMPORT DEDUP PORTADOR CONTA OU CART O P2]

// ⚙️ [FIM: LIB - IMPORTDEDUP]

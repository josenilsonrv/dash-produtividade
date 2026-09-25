// ⚙️ [INÍCIO: LIB - IMPORTBATCH]
import { describe, expect, it } from 'vitest';
import { nomeDeOrigem, resumoDoLote, transacoesDoLote } from './importBatch.ts';
import type { Transaction } from '../types/index.ts';

const tx = (id: string, campos: Partial<Transaction> = {}): Transaction =>
  ({
    id,
    workspaceId: 'w1',
    type: 'expense',
    description: 'Padaria da esquina',
    amount: 25,
    date: '2026-09-10',
    categoryId: 'cat9',
    accountId: 'a1',
    status: 'paid',
    tags: [],
    source: 'ofx',
    importJobId: 'job1',
    ...campos,
  }) as Transaction;

describe('Consulta do lote (Histórico de Importações)', () => {
  it('nome de origem usa o original quando existe e o título atual quando não', () => {
    expect(nomeDeOrigem(tx('t1', { description: 'Padaria', originalDescription: 'COMPRA CARTAO XYZ' }))).toBe(
      'COMPRA CARTAO XYZ',
    );
    // Sem original guardado (ou vazio/só espaços) o nome de origem é o próprio título.
    expect(nomeDeOrigem(tx('t2', { description: 'Padaria', originalDescription: '' }))).toBe('Padaria');
    expect(nomeDeOrigem(tx('t3', { description: 'Padaria', originalDescription: '   ' }))).toBe('Padaria');
  });

  it('ordena pelo `transactionIds` do lote, mesmo com a lista de transações embaralhada', () => {
    const transactions = [tx('t3'), tx('t1'), tx('t2')];

    const linhas = transacoesDoLote(transactions, { id: 'job1', transactionIds: ['t1', 't2', 't3'] });

    expect(linhas.map((linha) => linha.transaction.id)).toEqual(['t1', 't2', 't3']);
  });

  it('inclui defensivamente a transação do lote ausente de `transactionIds`', () => {
    // `t9` tem `importJobId === job1` mas não veio na lista do job (lote antigo/ajuste).
    const transactions = [tx('t1'), tx('t9'), tx('outro', { importJobId: 'job2' })];

    const linhas = transacoesDoLote(transactions, { id: 'job1', transactionIds: ['t1'] });

    expect(linhas.map((linha) => linha.transaction.id)).toEqual(['t1', 't9']);
  });

  it('ignora lançamento removido/desfeito que ainda está em `transactionIds`', () => {
    // O job lista `t1` e `t2`, mas `t2` não existe mais (foi desfeito/absorvido).
    const linhas = transacoesDoLote([tx('t1')], { id: 'job1', transactionIds: ['t1', 't2'] });

    expect(linhas.map((linha) => linha.transaction.id)).toEqual(['t1']);
  });

  it('marca `renomeada` só quando o nome original difere do título atual', () => {
    const linhas = transacoesDoLote(
      [
        tx('t1', { description: 'Padaria do Zé', originalDescription: 'COMPRA CARTAO XYZ' }),
        tx('t2', { description: 'Padaria do Zé', originalDescription: 'Padaria do Zé' }),
        tx('t3', { description: 'Padaria do Zé', originalDescription: '' }),
        tx('t4', { description: 'Digitei na mão' }),
      ],
      { id: 'job1', transactionIds: ['t1', 't2', 't3', 't4'] },
    );

    expect(linhas.map((linha) => linha.renomeada)).toEqual([true, false, false, false]);
  });

  it('resume total e renomeados do lote', () => {
    const linhas = transacoesDoLote(
      [
        tx('t1', { description: 'Novo nome', originalDescription: 'Antigo' }),
        tx('t2', { description: 'Igual', originalDescription: 'Igual' }),
        tx('t3', { description: 'Sem original', originalDescription: '' }),
      ],
      { id: 'job1', transactionIds: ['t1', 't2', 't3'] },
    );

    expect(resumoDoLote(linhas)).toEqual({ total: 3, renomeados: 1 });
  });

  it('lote sem lançamentos devolve lista vazia e resumo zerado', () => {
    const linhas = transacoesDoLote([], { id: 'job1', transactionIds: [] });

    expect(linhas).toEqual([]);
    expect(resumoDoLote(linhas)).toEqual({ total: 0, renomeados: 0 });
  });

  it('lote sem `transactionIds` usa só o que existe por `importJobId`', () => {
    const linhas = transacoesDoLote([tx('t1'), tx('t2')], { id: 'job1' });

    expect(linhas.map((linha) => linha.transaction.id)).toEqual(['t1', 't2']);
  });
});
// ⚙️ [FIM: LIB - IMPORTBATCH]

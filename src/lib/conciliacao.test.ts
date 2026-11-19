// ⚙️ [INÍCIO: LIB - CONCILIACAO]
import { describe, expect, it } from 'vitest';
import {
  classeDoValor,
  contaSugerida,
  direcaoDaTransferencia,
  ehMovimentacaoPropria,
  estadoDaFila,
  estaConcluido,
  ordenarItens,
  ORDEM_DA_CASCATA,
  pontasCompletas,
  problemaDaResolucao,
  resolucaoInicialDoItem,
  rotuloDaEtapaDoItem,
  rotuloDoTipo,
  semanticaDoTipo,
  textoDoValor,
  tipoDoServidor,
  tipoInicialDoItem,
  TIPOS_DA_TRIAGEM,
  valorComSinal,
} from './conciliacao.ts';
import type { Account } from '../types/index.ts';

const conta = (parcial: Partial<Account>): Account => ({
  id: 'x',
  name: 'Conta',
  institution: '',
  type: 'checking',
  balance: 0,
  color: '#000',
  icon: 'wallet',
  currency: 'BRL',
  ...parcial,
});

describe('conciliacao — conta sugerida (§44)', () => {
  it('prefere a conta do próprio lançamento quando ela existe', () => {
    const contas = [conta({ id: 'a' }), conta({ id: 'b' })];
    expect(contaSugerida({ accountId: 'b' }, contas)).toBe('b');
  });

  it('sem conta válida, cai na primeira CONTA CORRENTE (§59)', () => {
    const contas = [conta({ id: 'poup', type: 'savings' }), conta({ id: 'corr', type: 'checking' })];
    expect(contaSugerida({ accountId: 'inexistente' }, contas)).toBe('corr');
  });

  it('sem corrente, usa a primeira conta do workspace', () => {
    const contas = [conta({ id: 'poup', type: 'savings' })];
    expect(contaSugerida({ accountId: '' }, contas)).toBe('poup');
  });

  it('sem contas, devolve vazio (o formulário não quebra)', () => {
    expect(contaSugerida({ accountId: '' }, [])).toBe('');
  });
});

describe('conciliacao — estado e rótulos (§44)', () => {
  it('a cascata tem triagem primeiro e concluído por último', () => {
    expect(ORDEM_DA_CASCATA[0]).toBe('triagem');
    expect(ORDEM_DA_CASCATA.at(-1)).toBe('concluido');
  });

  it('a lista de tipos da Triagem cobre receita, despesa, transferência, resgate e aplicação', () => {
    expect(TIPOS_DA_TRIAGEM.map((opcao) => opcao.valor)).toEqual([
      'income',
      'expense',
      'transfer',
      'resgate',
      'aplicacao',
    ]);
    for (const opcao of TIPOS_DA_TRIAGEM) {
      expect(opcao.rotulo).toBeTruthy();
      expect(opcao.icone).toBeTruthy();
    }
  });

  it('Resgate/Aplicação são `transfer` no servidor e têm semântica própria', () => {
    expect(tipoDoServidor('income')).toBe('income');
    expect(tipoDoServidor('expense')).toBe('expense');
    expect(tipoDoServidor('transfer')).toBe('transfer');
    expect(tipoDoServidor('resgate')).toBe('transfer');
    expect(tipoDoServidor('aplicacao')).toBe('transfer');
    expect(semanticaDoTipo('resgate')).toBe('resgate');
    expect(semanticaDoTipo('aplicacao')).toBe('aplicacao');
    expect(semanticaDoTipo('transfer')).toBeUndefined();
    expect(ehMovimentacaoPropria('resgate')).toBe(true);
    expect(ehMovimentacaoPropria('expense')).toBe(false);
  });

  it('o chip da linha diz em que ponto o item parou', () => {
    expect(rotuloDaEtapaDoItem({ etapa: 'triagem', reconciled: false })).toBe('A definir');
    expect(rotuloDaEtapaDoItem({ etapa: 'receita', reconciled: false })).toBe('Falta a conta');
    expect(rotuloDaEtapaDoItem({ etapa: 'transferencia', reconciled: false })).toBe(
      'Falta a outra ponta',
    );
    expect(rotuloDaEtapaDoItem({ etapa: 'categoria', reconciled: false })).toBe(
      'Falta a categoria',
    );
    expect(rotuloDaEtapaDoItem({ etapa: 'concluido', reconciled: true })).toBe('Concluído');
  });

  it('está concluído pela etapa OU pelo espelho `reconciled`', () => {
    expect(estaConcluido({ etapa: 'concluido' })).toBe(true);
    expect(estaConcluido({ reconciled: true })).toBe(true);
    expect(estaConcluido({ etapa: 'categoria', reconciled: false })).toBe(false);
  });
});
// ⚙️ [INÍCIO: LIB - CONCILIACAO - TESTE ESTADO DA FILA]
describe('conciliacao — estado da fila (vazio só com DADO)', () => {
  it('com dados na mão, a fila está pronta', () => {
    expect(estadoDaFila({ dados: { grupos: {} } })).toBe('pronto');
  });

  it('sem dados e sem erro, está CARREGANDO — nunca "vazio"', () => {
    expect(estadoDaFila({ dados: null })).toBe('carregando');
  });

  it('sem dados e com erro, é ERRO (a tela pede "Tentar de novo")', () => {
    expect(estadoDaFila({ dados: null, erro: 'sem conexão' })).toBe('erro');
  });

  it('com dados antigos, um erro de revalidação NÃO apaga o que está na tela', () => {
    expect(estadoDaFila({ dados: { grupos: {} }, erro: 'sem conexão' })).toBe('pronto');
  });
});
// ⚙️ [FIM: LIB - CONCILIACAO - TESTE ESTADO DA FILA]
// ⚙️ [INÍCIO: LIB - CONCILIACAO - TESTE VALOR E DIRECAO]
const formatarBRL = (valor: number): string =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(valor);

describe('conciliacao — sinal e direção (§44)', () => {
  it('despesa mostra o menos ANTES (como no extrato)', () => {
    expect(valorComSinal({ type: 'expense', amount: 2 })).toBe(-2);
    const texto = textoDoValor({ type: 'expense', amount: 2 }, formatarBRL);
    expect(texto.startsWith('-')).toBe(true);
    expect(texto).toContain('2,00');
    expect(texto).not.toMatch(/2,00\s*-/);
  });

  it('receita mostra o + ANTES', () => {
    expect(valorComSinal({ type: 'income', amount: 2 })).toBe(2);
    const texto = textoDoValor({ type: 'income', amount: 2 }, formatarBRL);
    expect(texto.startsWith('+')).toBe(true);
    expect(texto).toContain('2,00');
  });

  it('despesa marcada como transferência continua sendo SAÍDA (falta o destino)', () => {
    const item = { type: 'transfer' as const, amount: 2, accountId: 'accA', toAccountId: '' };
    expect(direcaoDaTransferencia(item)).toBe('saida');
    expect(valorComSinal(item)).toBe(-2);
    expect(textoDoValor(item, formatarBRL).startsWith('-')).toBe(true);
    expect(rotuloDoTipo(item)).toBe('Transferência (saída)');
    expect(classeDoValor(item)).toContain('red');
  });

  it('receita marcada como transferência vira ENTRADA (falta a origem)', () => {
    const item = { type: 'transfer' as const, amount: 2, accountId: '', toAccountId: 'accA' };
    expect(direcaoDaTransferencia(item)).toBe('entrada');
    expect(valorComSinal(item)).toBe(2);
    expect(textoDoValor(item, formatarBRL).startsWith('+')).toBe(true);
    expect(rotuloDoTipo(item)).toBe('Transferência (entrada)');
    expect(classeDoValor(item)).toContain('green');
  });

  it('transferência com as DUAS pontas é neutra', () => {
    const item = { type: 'transfer' as const, amount: 2, accountId: 'accA', toAccountId: 'accB' };
    expect(direcaoDaTransferencia(item)).toBe('neutra');
    expect(textoDoValor(item, formatarBRL)).not.toMatch(/^[+-]/);
    expect(rotuloDoTipo(item)).toBe('Transferência');
  });
});
  it('a etiqueta Resgate/Aplicação vence o rótulo genérico de transferência', () => {
    expect(
      rotuloDoTipo({ type: 'transfer', tags: ['resgate'], accountId: 'acc', toAccountId: '' }),
    ).toBe('Resgate');
    expect(
      rotuloDoTipo({ type: 'transfer', tags: ['aplicacao'], accountId: '', toAccountId: 'acc' }),
    ).toBe('Aplicação');
  });

  it('transferência sem NENHUMA ponta é neutra (não inventa direção)', () => {
    const item = { type: 'transfer' as const, amount: 2, accountId: '', toAccountId: '' };
    expect(direcaoDaTransferencia(item)).toBe('neutra');
    expect(textoDoValor(item, formatarBRL)).not.toMatch(/^[+-]/);
  });
// ⚙️ [FIM: LIB - CONCILIACAO - TESTE VALOR E DIRECAO]


// ⚙️ [INÍCIO: LIB - CONCILIACAO - TESTE PONTAS COMPLETAS]
describe('conciliacao — pontas completas na TRIAGEM (§44)', () => {
  it('a SAÍDA (despesa) já tem a origem; falta o destino', () => {
    const item = { type: 'expense' as const, accountId: 'accA' };
    expect(pontasCompletas(item)).toBe(false);
    expect(pontasCompletas(item, { destinoId: 'accB' })).toBe(true);
  });

  it('a ENTRADA (receita) já tem o destino; falta a origem', () => {
    const item = { type: 'income' as const, accountId: 'accA' };
    expect(pontasCompletas(item)).toBe(false);
    expect(pontasCompletas(item, { origemId: 'accB' })).toBe(true);
  });

  it('transferência importada com as duas pontas já está completa', () => {
    expect(
      pontasCompletas({ type: 'transfer' as const, accountId: 'accA', toAccountId: 'accB' }),
    ).toBe(true);
    expect(pontasCompletas({ type: 'transfer' as const, accountId: 'accA' })).toBe(false);
  });

  it('sem a conta conhecida e sem a ponta escolhida, não conclui', () => {
    expect(pontasCompletas({ type: 'expense' as const, accountId: '' })).toBe(false);
    expect(pontasCompletas({ type: 'expense' as const, accountId: '' }, { destinoId: '' })).toBe(
      false,
    );
  });
});
// ⚙️ [FIM: LIB - CONCILIACAO - TESTE PONTAS COMPLETAS]


// ⚙️ [INÍCIO: LIB - CONCILIACAO - TESTE ORDENACAO]
describe('conciliacao — ordenação da janela carregada', () => {
  const itens = [
    { id: 'a', date: '2026-09-01', amount: 10 },
    { id: 'b', date: '2026-09-03', amount: 30 },
    { id: 'c', date: '2026-09-02', amount: 20 },
  ];

  it('recentes/antigas usam a data e o id como desempate', () => {
    expect(ordenarItens(itens, 'recentes').map((item) => item.id)).toEqual(['b', 'c', 'a']);
    expect(ordenarItens(itens, 'antigas').map((item) => item.id)).toEqual(['a', 'c', 'b']);
  });

  it('maior/menor usam o valor', () => {
    expect(ordenarItens(itens, 'maior').map((item) => item.id)).toEqual(['b', 'c', 'a']);
    expect(ordenarItens(itens, 'menor').map((item) => item.id)).toEqual(['a', 'c', 'b']);
  });
});
// ⚙️ [FIM: LIB - CONCILIACAO - TESTE ORDENACAO]


// ⚙️ [INÍCIO: LIB - CONCILIACAO - TESTE RESOLUCAO]
describe('conciliacao — resolução única da Triagem (§44)', () => {
  const contas = [
    conta({ id: 'corr', type: 'checking' }),
    conta({ id: 'inv', type: 'investment' }),
  ];

  it('na TRIAGEM nada vem marcado (a leitura do provedor não é fato)', () => {
    expect(tipoInicialDoItem({ type: 'expense', tags: [], etapa: 'triagem' })).toBe('');
    expect(tipoInicialDoItem({ type: 'income', tags: [] })).toBe('');
  });

  it('nas etapas antigas a modal abre no ponto em que o item parou', () => {
    expect(tipoInicialDoItem({ type: 'income', tags: [], etapa: 'receita' })).toBe('income');
    expect(tipoInicialDoItem({ type: 'transfer', tags: [], etapa: 'transferencia' })).toBe(
      'transfer',
    );
    expect(tipoInicialDoItem({ type: 'transfer', tags: ['resgate'], etapa: 'transferencia' })).toBe(
      'resgate',
    );
    expect(tipoInicialDoItem({ type: 'expense', tags: [], etapa: 'categoria' })).toBe('expense');
  });

  it('a receita sugere a conta onde o dinheiro entrou', () => {
    const resolucao = resolucaoInicialDoItem(
      { type: 'income', tags: [], accountId: 'corr', toAccountId: '', categoryId: '', etapa: 'receita' },
      contas,
    );
    expect(resolucao).toMatchObject({ tipo: 'income', accountId: 'corr', toAccountId: '' });
  });

  it('o Resgate sugere o investimento como ORIGEM e a conta do extrato como DESTINO', () => {
    const resolucao = resolucaoInicialDoItem(
      {
        type: 'income',
        tags: ['resgate'],
        accountId: 'corr',
        toAccountId: '',
        categoryId: '',
        etapa: 'transferencia',
      },
      contas,
    );
    expect(resolucao).toMatchObject({
      tipo: 'resgate',
      accountId: 'inv',
      toAccountId: 'corr',
    });
  });

  it('valida: tipo, conta, duas pontas e o par idêntico só em Resgate/Aplicação', () => {
    expect(problemaDaResolucao({ tipo: '', accountId: '', toAccountId: '', categoryId: '' })).toBe(
      'Escolha o que este lançamento é.',
    );
    expect(
      problemaDaResolucao({ tipo: 'income', accountId: '', toAccountId: '', categoryId: '' }),
    ).toContain('conta');
    expect(
      problemaDaResolucao({ tipo: 'transfer', accountId: 'corr', toAccountId: '', categoryId: '' }),
    ).toContain('duas pontas');
    // Transferência comum com a MESMA conta: bloqueia (vira receita, §47).
    expect(
      problemaDaResolucao({
        tipo: 'transfer',
        accountId: 'corr',
        toAccountId: 'corr',
        categoryId: '',
      }),
    ).toContain('Resgate ou Aplicação');
    // Resgate com a MESMA conta: permitido (movimentação NEUTRA).
    expect(
      problemaDaResolucao({
        tipo: 'resgate',
        accountId: 'corr',
        toAccountId: 'corr',
        categoryId: '',
      }),
    ).toBeNull();
  });
});
// ⚙️ [FIM: LIB - CONCILIACAO - TESTE RESOLUCAO]


// ⚙️ [FIM: LIB - CONCILIACAO]
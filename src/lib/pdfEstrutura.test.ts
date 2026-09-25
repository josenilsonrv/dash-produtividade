// ⚙️ [INÍCIO: LIB - PDFESTRUTURA]
import { describe, expect, it } from 'vitest';
import {
  configDoModelo,
  estruturaDoLote,
  modeloCompativel,
  modeloDeColunas,
  modeloDeLinhas,
  pendenciasDoModelo,
  ROTULO_DO_PAPEL,
  trocarPapelColuna,
  trocarPapelLinha,
} from './pdfEstrutura.ts';
import type { ColunaDoPdf, ElementoDoPdf } from '../services/importPdf.ts';

const coluna = (index: number, sugestao: ColunaDoPdf['sugestao'], header = ''): ColunaDoPdf => ({
  index,
  header,
  startX: index * 10,
  tipo: 'text',
  ordinal: 0,
  classificacao: '',
  amostra: [],
  sugestao,
});

const COLUNAS: ColunaDoPdf[] = [
  coluna(0, 'date', 'Data'),
  coluna(1, 'description', 'Descrição'),
  coluna(2, 'amount', 'Valor'),
  coluna(3, 'ignore', 'Saldo'),
];

const ELEMENTOS: ElementoDoPdf[] = [
  { order: 0, text: '15/08/2026', tipo: 'date', sugestao: 'date' },
  { order: 1, text: 'SUPERMERCADO ABC', tipo: 'text', sugestao: 'description' },
  { order: 2, text: '-R$ 50,00', tipo: 'money', sugestao: 'amount' },
  { order: 3, text: 'Saldo: R$ 950,00', tipo: 'money', sugestao: 'ignore' },
];

// 🧪 [INÍCIO: TESTE - R TULOS DOS PAP IS]
describe('rótulos dos papéis', () => {
  it('usa os mesmos quatro papéis do contrato', () => {
    expect(Object.keys(ROTULO_DO_PAPEL)).toEqual(['date', 'description', 'amount', 'ignore']);
    expect(ROTULO_DO_PAPEL.amount).toBe('VALOR DA MOVIMENTAÇÃO');
  });
});
// 🧪 [FIM: TESTE - R TULOS DOS PAP IS]

// 🧪 [INÍCIO: TESTE - MODELO DE COLUNAS MODELO DE LINHAS]
describe('modeloDeColunas / modeloDeLinhas', () => {
  it('monta o modelo de colunas a partir da sugestão do servidor', () => {
    const modelo = modeloDeColunas(COLUNAS, { organization: 'TABLE', signature: 'abc' });

    expect(modelo.mode).toBe('columns');
    expect(modelo.columns.map((item) => item.role)).toEqual([
      'date',
      'description',
      'amount',
      'ignore',
    ]);
    expect(modelo.signature).toBe('abc');
  });

  it('monta o modelo de linhas (leitura vertical)', () => {
    const modelo = modeloDeLinhas(ELEMENTOS, { organization: 'MULTILINE', groupDate: true });

    expect(modelo.mode).toBe('lines');
    expect(modelo.lines.map((item) => item.role)).toEqual([
      'date',
      'description',
      'amount',
      'ignore',
    ]);
    expect(modelo.groupDate).toBe(true);
  });
});
// 🧪 [FIM: TESTE - MODELO DE COLUNAS MODELO DE LINHAS]

// 🧪 [INÍCIO: TESTE - TROCAR PAPEL]
describe('trocarPapel', () => {
  it('troca o papel da coluna escolhida e preserva as demais', () => {
    const modelo = trocarPapelColuna(modeloDeColunas(COLUNAS), 3, 'ignore');

    expect(modelo.columns[3].role).toBe('ignore');
    expect(modelo.columns[2].role).toBe('amount');
  });

  it('troca o papel de um elemento da leitura vertical', () => {
    const modelo = trocarPapelLinha(modeloDeLinhas(ELEMENTOS), 3, 'amount');

    expect(modelo.lines[3].role).toBe('amount');
  });
});
// 🧪 [FIM: TESTE - TROCAR PAPEL]

// 🧪 [INÍCIO: TESTE - PENDENCIAS DO MODELO]
describe('pendenciasDoModelo', () => {
  it('aceita o modelo completo (1 data + descrição + valor)', () => {
    expect(pendenciasDoModelo(modeloDeColunas(COLUNAS))).toBeNull();
  });

  it('recusa duas datas', () => {
    const modelo = modeloDeColunas([
      ...COLUNAS,
      { ...coluna(4, 'date', 'Data 2') },
    ]);
    expect(pendenciasDoModelo(modelo)).toMatch(/exatamente UM elemento como DATA/);
  });

  it('recusa modelo sem valor da movimentação', () => {
    const modelo = modeloDeColunas(
      COLUNAS.map((item) =>
        item.sugestao === 'amount' ? { ...item, sugestao: 'ignore' as const } : item,
      ),
    );
    expect(pendenciasDoModelo(modelo)).toMatch(/VALOR DA MOVIMENTAÇÃO/);
  });

  it('recusa modelo sem descrição', () => {
    const modelo = modeloDeLinhas([
      { order: 0, text: '', tipo: 'date', sugestao: 'date' },
      { order: 1, text: '', tipo: 'money', sugestao: 'amount' },
    ]);
    expect(pendenciasDoModelo(modelo)).toMatch(/DESCRIÇÃO/);
  });
});
// 🧪 [FIM: TESTE - PENDENCIAS DO MODELO]

// 🧪 [INÍCIO: TESTE - CONFIG DO MODELO]
describe('configDoModelo', () => {
  it('entrega o modelo no formato do servidor, com assinatura', () => {
    const modelo = modeloDeColunas(COLUNAS, { organization: 'TABLE', signature: 'sig1' });
    const config = configDoModelo(modelo);

    expect(config.mode).toBe('columns');
    expect(config.signature).toBe('sig1');
    expect(config.lines).toEqual([]);
    expect(config.columns?.[2]).toMatchObject({ index: 2, role: 'amount', header: 'Valor' });
  });

  it('no modo linhas nao manda colunas', () => {
    const config = configDoModelo(modeloDeLinhas(ELEMENTOS, { organization: 'MULTILINE' }));

    expect(config.columns).toEqual([]);
    expect(config.lines?.[0]).toEqual({ order: 0, role: 'date' });
  });
});
// 🧪 [FIM: TESTE - CONFIG DO MODELO]

// 🧪 [INÍCIO: TESTE - MODELO COMPATIVEL 19]
describe('modeloCompativel (§19)', () => {
  const analise = {
    signature: 'sig-1',
    organization: 'TABLE' as const,
    columns: COLUNAS,
  };

  it('reconhece pela assinatura igual', () => {
    expect(modeloCompativel({ signature: 'sig-1' }, analise)).toBe(true);
  });

  it('recusa documento de organizacao diferente', () => {
    expect(
      modeloCompativel({ signature: 'outro', organization: 'MULTILINE' }, analise),
    ).toBe(false);
  });

  it('aceita quando metade dos cabeçalhos casa', () => {
    const modelo = { columns: [{ header: 'Data' }, { header: 'Saldo' }] };
    expect(modeloCompativel(modelo, analise)).toBe(true);
  });

  it('recusa modelo sem cabecalho em comum', () => {
    const modelo = { columns: [{ header: 'Cotação' }, { header: 'Prazo' }] };
    expect(modeloCompativel(modelo, analise)).toBe(false);
  });
});
// 🧪 [FIM: TESTE - MODELO COMPATIVEL 19]

// 🧪 [INÍCIO: TESTE - ESTRUTURA DO LOTE D10]
describe('estruturaDoLote (§D10)', () => {
  it('lote PDF importado com modelo usa a estrutura do contrato', () => {
    expect(estruturaDoLote({ id: 'job1', format: 'PDF' }, { job1: {} })).toBe('contrato');
  });

  it('lote PDF sem modelo mantem a tabela completa', () => {
    expect(estruturaDoLote({ id: 'job2', format: 'PDF' }, {})).toBe('completa');
  });

  it('lote de outra origem nunca vira contrato', () => {
    expect(estruturaDoLote({ id: 'job3', format: 'OFX' }, { job3: {} })).toBe('completa');
  });
});
// 🧪 [FIM: TESTE - ESTRUTURA DO LOTE D10]
// ⚙️ [FIM: LIB - PDFESTRUTURA]

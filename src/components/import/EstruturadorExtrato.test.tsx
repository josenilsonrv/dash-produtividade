// 🧪 [INÍCIO: TESTE - ESTRUTURADOREXTRATO]
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { EstruturadorExtrato } from './EstruturadorExtrato.tsx';
import { modeloDeColunas } from '../../lib/pdfEstrutura.ts';
import type { PdfAnalise } from '../../services/importPdf.ts';

/**
 * Render do CONFIGURADOR (§6) — sem DOM: `renderToString` basta para travar a apresentação.
 *
 * O que este teste protege (foi queixa de uso): as LEGENDAS aparecem na HORIZONTAL (uma por
 * coluna, com o seletor de função) e cada LINHA de exemplo é uma movimentação separada — antes a
 * tela listava uma coluna por linha e os valores vinham concatenados, o que confundia.
 */
const COLUNAS: PdfAnalise['columns'] = [
  {
    index: 0,
    header: 'Data',
    startX: 30,
    endX: 120,
    tipo: 'date',
    ordinal: 0,
    classificacao: '',
    amostra: [],
    sugestao: 'date',
  },
  {
    index: 1,
    header: 'Descrição',
    startX: 120,
    endX: 300,
    tipo: 'text',
    ordinal: 0,
    classificacao: '',
    amostra: [],
    sugestao: 'description',
  },
  {
    index: 2,
    header: 'Valor',
    startX: 300,
    endX: 400,
    tipo: 'money',
    ordinal: 0,
    classificacao: 'TRANSACTION_AMOUNT',
    amostra: [],
    sugestao: 'amount',
  },
  {
    index: 3,
    header: 'Saldo',
    startX: 400,
    endX: 480,
    tipo: 'money',
    ordinal: 1,
    classificacao: 'BALANCE',
    amostra: [],
    sugestao: 'ignore',
  },
];

const ANALISE: PdfAnalise = {
  fileName: 'extrato.pdf',
  chars: 100,
  organization: 'TABLE',
  confidence: 'high',
  ambiguous: false,
  columns: COLUNAS,
  lines: [],
  sample: [
    ['15/08/2026', 'SUPERMERCADO ABC', '-R$ 50,00', 'R$ 950,00'],
    ['16/08/2026', 'FARMACIA CENTRAL', '-R$ 30,00', 'R$ 920,00'],
  ],
  suggestedConfig: null,
  avisos: [],
  signature: 'sig',
};

const render = (): string =>
  renderToString(
    <EstruturadorExtrato
      analise={ANALISE}
      modelo={modeloDeColunas(COLUNAS, { organization: 'TABLE', signature: 'sig' })}
      onChangeModelo={vi.fn()}
      modelosSalvos={[]}
      onUsarModelo={vi.fn()}
      onExcluirModelo={vi.fn()}
      salvar={false}
      onChangeSalvar={vi.fn()}
      nomeModelo=""
      onChangeNomeModelo={vi.fn()}
    />,
  );

// 🧪 [INÍCIO: TESTE - ESTRUTURADOR EXTRATO 6]
describe('EstruturadorExtrato (§6)', () => {
  it('mostra as legendas na horizontal, uma coluna por legenda', () => {
    const html = render();
    const posicoes = COLUNAS.map((coluna) => html.indexOf(`>${coluna.header}<`));

    expect(posicoes.every((posicao) => posicao >= 0)).toBe(true);
    expect(posicoes).toEqual([...posicoes].sort((a, b) => a - b));
  });

  it('mostra SÓ as legendas — as movimentações ficam na lista da prévia (§UX)', () => {
    const html = render();

    // Cada legenda aparece na sua coluna, com o seletor de Função ao lado.
    expect(html.match(/>Data</g)?.length).toBeGreaterThan(0);
    expect(html.match(/>Valor</g)?.length).toBeGreaterThan(0);
    expect(html).toContain('Função da coluna 1');
    // As movimentações NÃO são repetidas nesta seção (elas já estão na lista da prévia).
    expect(html).not.toContain('SUPERMERCADO ABC');
    expect(html).not.toContain('FARMACIA CENTRAL');
    expect(html).not.toContain('-R$ 50,00');
  });

  it('oferece as quatro funções e distingue o que é dinheiro e o que é saldo', () => {
    const html = render();

    expect(html).toContain('VALOR DA MOVIMENTAÇÃO');
    expect(html).toContain('IGNORAR');
    expect(html).toContain('dinheiro');
    expect(html).toContain('· saldo');
  });
});

/**
 * §T7: com MAIS DE UMA coluna de dinheiro sem rótulo claro, a lista de valores reais de cada
 * coluna é o que permite ao usuário decidir qual é a movimentação — antes a tela só dizia
 * "alguns valores são incertos" e não mostrava com o que comparar.
 */
// 🧪 [FIM: TESTE - ESTRUTURADOR EXTRATO 6]
// 🧪 [INÍCIO: TESTE - ESTRUTURADOR EXTRATO COLUNAS DE DINHEIRO AMB]
describe('EstruturadorExtrato — colunas de dinheiro ambíguas (§T7)', () => {
  const COLUNAS_AMBIGUAS: PdfAnalise['columns'] = [
    {
      index: 0,
      header: 'Data',
      startX: 30,
      endX: 120,
      tipo: 'date',
      ordinal: 0,
      classificacao: '',
      amostra: [],
      sugestao: 'date',
    },
    {
      index: 1,
      header: '',
      startX: 120,
      endX: 300,
      tipo: 'money',
      ordinal: 0,
      classificacao: 'TRANSACTION_AMOUNT',
      amostra: ['10,00', '7,55', '32,90'],
      sugestao: 'amount',
    },
    {
      index: 2,
      header: '',
      startX: 300,
      endX: 400,
      tipo: 'money',
      ordinal: 1,
      classificacao: 'BALANCE',
      amostra: ['39,83', '12,00', '99,99'],
      sugestao: 'ignore',
    },
  ];

  const ANALISE_AMBIGUA: PdfAnalise = {
    fileName: 'extrato.pdf',
    chars: 100,
    organization: 'TABLE',
    confidence: 'low',
    ambiguous: true,
    columns: COLUNAS_AMBIGUAS,
    lines: [],
    sample: [],
    suggestedConfig: null,
    avisos: [],
    signature: 'sig-2',
  };

  it('mostra os valores de cada coluna de dinheiro para o usuário decidir', () => {
    const html = renderToString(
      <EstruturadorExtrato
        analise={ANALISE_AMBIGUA}
        modelo={modeloDeColunas(COLUNAS_AMBIGUAS, { organization: 'TABLE', signature: 'sig-2' })}
        onChangeModelo={vi.fn()}
        modelosSalvos={[]}
        onUsarModelo={vi.fn()}
        onExcluirModelo={vi.fn()}
        salvar={false}
        onChangeSalvar={vi.fn()}
        nomeModelo=""
        onChangeNomeModelo={vi.fn()}
      />,
    );

    expect(html).toContain('10,00 · 7,55 · 32,90');
    expect(html).toContain('39,83 · 12,00 · 99,99');
    expect(html).toContain('· saldo');
    expect(html).toContain('· movimentação');
    expect(html).toContain('compare os valores de cada coluna');
  });
});
// 🧪 [FIM: TESTE - ESTRUTURADOR EXTRATO COLUNAS DE DINHEIRO AMB]
// 🧪 [FIM: TESTE - ESTRUTURADOREXTRATO]

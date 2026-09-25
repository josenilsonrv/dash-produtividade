// 🧪 [INÍCIO: TESTE - IMPORTPDF]
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { analisarPdf, previewPdf } from './importPdf.ts';

const PREVIA = {
  fileName: 'extrato.pdf',
  rows: [
    { date: '2026-09-04', description: 'MERCADO SAO JOSE', amount: 123.45, type: 'expense' },
    { date: '2026-09-05', description: 'SALARIO', amount: 8500, type: 'income' },
  ],
  ignored: 2,
  chars: 180,
};

// 🧪 [INÍCIO: TESTE - PREVIEW PDF]
describe('previewPdf', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('envia o arquivo como multipart e devolve o que o servidor leu', async () => {
    const chamadas: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        chamadas.push({ url, init });
        return new Response(JSON.stringify(PREVIA), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );

    const arquivo = new File(['conteudo do extrato'], 'extrato.pdf', { type: 'application/pdf' });
    const previa = await previewPdf(arquivo, 'wPDF');

    expect(previa.rows).toHaveLength(2);
    expect(previa.rows[0].description).toBe('MERCADO SAO JOSE');
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0].url).toContain('/imports/pdf');
    expect(chamadas[0].init.method).toBe('POST');

    const corpo = chamadas[0].init.body as FormData;
    expect(corpo).toBeInstanceOf(FormData);
    expect(corpo.get('workspaceId')).toBe('wPDF');
    expect(corpo.get('file')).toBeInstanceOf(File);
  });

  it('não define Content-Type à mão (o boundary é do navegador)', async () => {
    let cabecalhos: Record<string, string> = {};
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        cabecalhos = (init.headers ?? {}) as Record<string, string>;
        return new Response(JSON.stringify(PREVIA), { status: 200 });
      }),
    );

    await previewPdf(new File(['x'], 'x.pdf', { type: 'application/pdf' }), '');

    expect(cabecalhos['Content-Type']).toBeUndefined();
    expect(cabecalhos.Authorization).toBeUndefined(); // sem sessão: nenhum token injetado
  });

  it('propaga a mensagem do servidor quando o PDF não tem lancamento (OCR)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ detail: 'Nenhum lancamento reconhecido no PDF.' }), {
          status: 422,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    await expect(
      previewPdf(new File(['x'], 'scan.pdf', { type: 'application/pdf' }), 'wPDF'),
    ).rejects.toThrow(/PDF/);
  });

  it('no modo FATURA envia modo, ano do ciclo e cardId (compras do cartão)', async () => {
    const chamadas: { init: RequestInit }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        chamadas.push({ init });
        return new Response(JSON.stringify(PREVIA), { status: 200 });
      }),
    );

    await previewPdf(new File(['x'], 'fatura.pdf', { type: 'application/pdf' }), 'wFat', {
      modo: 'fatura',
      anoPadrao: 2026,
      cardId: 'card1',
    });

    const corpo = chamadas[0].init.body as FormData;
    expect(corpo.get('modo')).toBe('fatura');
    expect(corpo.get('anoPadrao')).toBe('2026');
    expect(corpo.get('cardId')).toBe('card1');
  });

  it('no modo EXTRATO não envia modo/ano/cardId (default do servidor)', async () => {
    const chamadas: { init: RequestInit }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        chamadas.push({ init });
        return new Response(JSON.stringify(PREVIA), { status: 200 });
      }),
    );

    await previewPdf(new File(['x'], 'extrato.pdf', { type: 'application/pdf' }), 'wPDF', {
      modo: 'extrato',
    });

    const corpo = chamadas[0].init.body as FormData;
    expect(corpo.get('modo')).toBe('extrato');
    expect(corpo.get('anoPadrao')).toBeNull();
    expect(corpo.get('cardId')).toBeNull();
  });

  it('envia o MODELO configurado como JSON no campo `config` (§5)', async () => {
    const chamadas: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        chamadas.push({ url, init });
        return new Response(JSON.stringify(PREVIA), { status: 200 });
      }),
    );

    const config = {
      organization: 'TABLE' as const,
      mode: 'columns' as const,
      columns: [
        { index: 0, role: 'date' as const, header: 'Data' },
        { index: 1, role: 'amount' as const, header: 'Valor' },
        { index: 2, role: 'ignore' as const, header: 'Saldo' },
      ],
    };

    await previewPdf(new File(['x'], 'extrato.pdf', { type: 'application/pdf' }), 'wPDF', {
      anoPadrao: 2026,
      config,
    });

    const corpo = chamadas[0].init.body as FormData;
    expect(JSON.parse(String(corpo.get('config')))).toEqual(config);
  });

  it('sem modelo NAO envia `config` (extração automática)', async () => {
    const chamadas: { init: RequestInit }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        chamadas.push({ init });
        return new Response(JSON.stringify(PREVIA), { status: 200 });
      }),
    );

    await previewPdf(new File(['x'], 'extrato.pdf', { type: 'application/pdf' }), 'wPDF');

    expect((chamadas[0].init.body as FormData).get('config')).toBeNull();
  });
});
// 🧪 [FIM: TESTE - PREVIEW PDF]

// 🧪 [INÍCIO: TESTE - ANALISAR PDF]
describe('analisarPdf', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('manda o arquivo para /imports/pdf/analisar e devolve a estrutura', async () => {
    const chamadas: { url: string; init: RequestInit }[] = [];
    const analise = {
      fileName: 'extrato.pdf',
      chars: 120,
      organization: 'TABLE',
      confidence: 'high',
      ambiguous: false,
      columns: [{ index: 0, header: 'Data', startX: 0, tipo: 'date', ordinal: 0, classificacao: '', amostra: [], sugestao: 'date' }],
      lines: [],
      sample: [['15/08/2026']],
      suggestedConfig: { mode: 'columns' },
      avisos: [],
      signature: 'sig-1',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        chamadas.push({ url, init });
        return new Response(JSON.stringify(analise), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );

    const resposta = await analisarPdf(
      new File(['x'], 'extrato.pdf', { type: 'application/pdf' }),
      'wPDF',
      { anoPadrao: 2026 },
    );

    expect(resposta.organization).toBe('TABLE');
    expect(chamadas[0].url).toContain('/imports/pdf/analisar');
    const corpo = chamadas[0].init.body as FormData;
    expect(corpo.get('workspaceId')).toBe('wPDF');
    expect(corpo.get('anoPadrao')).toBe('2026');
  });
});
// 🧪 [FIM: TESTE - ANALISAR PDF]

// 🧪 [FIM: TESTE - IMPORTPDF]

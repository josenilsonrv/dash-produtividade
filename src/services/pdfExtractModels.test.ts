// 🧪 [INÍCIO: TESTE - PDFEXTRACTMODELS]
import { beforeEach, describe, expect, it } from 'vitest';
import {
  listarModelos,
  modeloReconhecido,
  registrarUsoDoLote,
  removerModelo,
  salvarModelo,
  usoDoLote,
  usosDosLotes,
} from './pdfExtractModels.ts';
import type { ColunaDoPdf } from './importPdf.ts';

/** Espelho mínimo do `localStorage` (o app persiste modelos nele, §18). */
// 🧪 [INÍCIO: TESTE - STUB LOCAL STORAGE]
function stubLocalStorage(): void {
  const memoria = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (chave: string) => memoria.get(chave) ?? null,
      setItem: (chave: string, valor: string) => {
        memoria.set(chave, valor);
      },
      removeItem: (chave: string) => {
        memoria.delete(chave);
      },
    },
  });
}

const COLUNAS = [
  { index: 0, role: 'date' as const, header: 'Data' },
  { index: 1, role: 'description' as const, header: 'Descrição' },
  { index: 2, role: 'amount' as const, header: 'Valor' },
];

const DADOS = {
  nome: 'Mercado Pago — Extrato mensal',
  signature: 'sig-1',
  organization: 'TABLE' as const,
  mode: 'columns' as const,
  columns: COLUNAS,
  lines: [],
  groupDate: false,
};
// 🧪 [FIM: TESTE - STUB LOCAL STORAGE]

// 🧪 [INÍCIO: TESTE - MODELOS DE EXTRA O SALVOS 18 19]
describe('modelos de extração salvos (§18/§19)', () => {
  beforeEach(() => {
    stubLocalStorage();
  });

  it('salva e lista o modelo com assinatura', () => {
    const modelo = salvarModelo(DADOS);

    expect(modelo.id).toBeTruthy();
    expect(listarModelos()).toHaveLength(1);
    expect(listarModelos()[0].nome).toBe('Mercado Pago — Extrato mensal');
    expect(listarModelos()[0].signature).toBe('sig-1');
  });

  it('atualiza o mesmo modelo em vez de duplicar', () => {
    const primeiro = salvarModelo(DADOS);
    const segundo = salvarModelo({ ...DADOS, id: primeiro.id, nome: 'Outro nome' });

    expect(listarModelos()).toHaveLength(1);
    expect(segundo.id).toBe(primeiro.id);
    expect(segundo.criadoEm).toBe(primeiro.criadoEm);
    expect(listarModelos()[0].nome).toBe('Outro nome');
  });

  it('remove o modelo', () => {
    const modelo = salvarModelo(DADOS);
    removerModelo(modelo.id);

    expect(listarModelos()).toHaveLength(0);
  });

  it('reconhece o modelo pela assinatura do documento', () => {
    salvarModelo(DADOS);
    const analise = {
      signature: 'sig-1',
      organization: 'TABLE' as const,
      columns: [] as ColunaDoPdf[],
    };

    expect(modeloReconhecido(analise)?.nome).toBe('Mercado Pago — Extrato mensal');
  });

  it('nao reconhece modelo de outro documento', () => {
    salvarModelo(DADOS);
    const analise = {
      signature: 'sig-outra',
      organization: 'MULTILINE' as const,
      columns: [] as ColunaDoPdf[],
    };

    expect(modeloReconhecido(analise)).toBeNull();
  });

  it('registra e le o modelo usado por lote (§D10)', () => {
    registrarUsoDoLote('job1', {
      nome: 'Mercado Pago — Extrato mensal',
      mode: 'columns',
      columns: COLUNAS,
      lines: [],
    });

    expect(usoDoLote('job1')?.nome).toBe('Mercado Pago — Extrato mensal');
    expect(usoDoLote('job-desconhecido')).toBeNull();
    expect(Object.keys(usosDosLotes())).toEqual(['job1']);
  });

  it('sem lote informado nao registra nada', () => {
    registrarUsoDoLote('', { nome: 'x', mode: 'columns', columns: [], lines: [] });

    expect(usosDosLotes()).toEqual({});
  });
});
// 🧪 [FIM: TESTE - MODELOS DE EXTRA O SALVOS 18 19]
// 🧪 [FIM: TESTE - PDFEXTRACTMODELS]

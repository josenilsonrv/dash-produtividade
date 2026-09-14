/**
 * Leitura de extrato em PDF (feita no SERVIDOR).
 *
 * O PDF não é interpretado no navegador: o backend extrai o texto e devolve os lançamentos
 * candidatos, que entram no MESMO preview/confirmação/deduplicação do OFX e do CSV. PDF
 * digitalizado (imagem) não tem texto — o backend responde 422 explicando que precisaria de
 * OCR, e a mensagem aparece na tela.
 */
import { api } from './api.ts';

export interface PdfRow {
  date: string;
  description: string;
  amount: number;
  type: 'income' | 'expense';
}

export interface PdfPreview {
  fileName: string;
  rows: PdfRow[];
  /** Linhas que não eram lançamento (cabeçalho, saldo, rodapé). */
  ignored: number;
  chars: number;
}

export function previewPdf(file: File, workspaceId: string): Promise<PdfPreview> {
  const form = new FormData();
  form.append('file', file);
  if (workspaceId) form.append('workspaceId', workspaceId);
  return api.postForm<PdfPreview>('/imports/pdf', form);
}

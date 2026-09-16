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
  /** Parcelas (§1.3) — presentes no modo fatura quando a linha traz `PARCELA n/m`. */
  installmentGroup?: string;
  installmentNumber?: number;
  installmentTotal?: number;
}

export interface PdfPreview {
  fileName: string;
  rows: PdfRow[];
  /** Linhas que não eram lançamento (cabeçalho, saldo, resumo da fatura, pagamento...). */
  ignored: number;
  chars: number;
}

/** Opções do leitor: `modo` escolhe extrato ou fatura (§P3); `anoPadrao` é o ano do ciclo. */
export interface PdfPreviewOptions {
  modo?: 'extrato' | 'fatura';
  /** Ano usado nas datas `dd/mm` sem ano (no modo fatura, o ano do ciclo). */
  anoPadrao?: number;
  /** Cartão da fatura — vai no grupo determinístico das parcelas. */
  cardId?: string;
}

export function previewPdf(
  file: File,
  workspaceId: string,
  opcoes: PdfPreviewOptions = {},
): Promise<PdfPreview> {
  const form = new FormData();
  form.append('file', file);
  if (workspaceId) form.append('workspaceId', workspaceId);
  if (opcoes.modo) form.append('modo', opcoes.modo);
  if (opcoes.anoPadrao) form.append('anoPadrao', String(opcoes.anoPadrao));
  if (opcoes.cardId) form.append('cardId', opcoes.cardId);
  return api.postForm<PdfPreview>('/imports/pdf', form);
}

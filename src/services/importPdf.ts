// 🔄 [INÍCIO: SERVIÇO - IMPORTPDF]
/**
 * Leitura de extrato em PDF (feita no SERVIDOR).
 *
 * O PDF não é interpretado no navegador: o backend extrai o texto e devolve os lançamentos
 * candidatos, que entram no MESMO preview/confirmação/deduplicação do OFX e do CSV. PDF
 * digitalizado (imagem) não tem texto — o backend responde 422 explicando que precisaria de
 * OCR, e a mensagem aparece na tela.
 *
 * Duas etapas, ambas opcionais para o usuário:
 * 1. `analisarPdf` — a ESTRUTURA do documento (colunas/elementos + papel SUGERIDO), usada pelo
 *    configurador (§3/§6). Não extrai nada.
 * 2. `previewPdf` — a extração. Vai AUTOMÁTICA ou orientada por `config` (o MODELO que o
 *    usuário definiu, §5), que tem prioridade sobre a inferência espacial do servidor (§12).
 */
import { api } from './api.ts';

/** Papel que o usuário atribui a um elemento do PDF (§5/§9/§10). */
// 🔄 [INÍCIO: SERVIÇO - IMPORTPDF - PAPEL DO ELEMENTO]
export type PapelDoElemento = 'date' | 'description' | 'amount' | 'ignore';

/** Organização aparente do documento (§8) — inferida pelo servidor. */
// 🔄 [FIM: SERVIÇO - IMPORTPDF - PAPEL DO ELEMENTO]
// 🔄 [INÍCIO: SERVIÇO - IMPORTPDF - ORGANIZACAO DO EXTRATO]
export type OrganizacaoDoExtrato = 'TABLE' | 'LIST' | 'GROUPED_DATE' | 'MULTILINE' | 'UNKNOWN';
// 🔄 [FIM: SERVIÇO - IMPORTPDF - ORGANIZACAO DO EXTRATO]

// 🔄 [INÍCIO: SERVIÇO - IMPORTPDF - COLUNA DO PDF]
export interface ColunaDoPdf {
  index: number;
  header: string;
  /** Posição (e fim) da faixa da coluna no PDF — vem do agrupamento por coordenadas. */
  startX: number;
  endX?: number;
  /** `date` | `money` | `text` | `empty`. */
  tipo: string;
  ordinal: number;
  /** Classificação do valor monetário (§15): `TRANSACTION_AMOUNT`, `BALANCE`, ... */
  classificacao: string;
  amostra: string[];
  sugestao: PapelDoElemento;
}
// 🔄 [FIM: SERVIÇO - IMPORTPDF - COLUNA DO PDF]

// 🔄 [INÍCIO: SERVIÇO - IMPORTPDF - ELEMENTO DO PDF]
export interface ElementoDoPdf {
  order: number;
  text: string;
  tipo: string;
  sugestao: PapelDoElemento;
}

/** O MODELO de extração: onde está a DATA, a DESCRIÇÃO e o VALOR, e o que IGNORAR (§5/§11). */
// 🔄 [FIM: SERVIÇO - IMPORTPDF - ELEMENTO DO PDF]
// 🔄 [INÍCIO: SERVIÇO - IMPORTPDF - PDF CONFIG]
export interface PdfConfig {
  version?: number;
  organization?: OrganizacaoDoExtrato;
  mode?: 'columns' | 'lines';
  columns?: {
    index: number;
    role: PapelDoElemento;
    header?: string;
    tipo?: string;
    ordinal?: number;
  }[];
  lines?: { order: number; role: PapelDoElemento }[];
  /** A data agrupadora vale para as movimentações seguintes (§21). */
  groupDate?: boolean;
  /** Assinatura estrutural do documento (§18) — reconhece o modelo em PDFs futuros (§19). */
  signature?: string;
}
// 🔄 [FIM: SERVIÇO - IMPORTPDF - PDF CONFIG]

// 🔄 [INÍCIO: SERVIÇO - IMPORTPDF - PDF ANALISE]
export interface PdfAnalise {
  fileName: string;
  chars: number;
  organization: OrganizacaoDoExtrato;
  confidence: string;
  ambiguous: boolean;
  columns: ColunaDoPdf[];
  lines: ElementoDoPdf[];
  sample: string[][];
  suggestedConfig: PdfConfig | null;
  avisos: string[];
  signature: string;
}
// 🔄 [FIM: SERVIÇO - IMPORTPDF - PDF ANALISE]

// 🔄 [INÍCIO: SERVIÇO - IMPORTPDF - PDF ROW]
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

/** Uma linha que ficou de fora da extração, com o MOTIVO (§T5). */
// 🔄 [FIM: SERVIÇO - IMPORTPDF - PDF ROW]
// 🔄 [INÍCIO: SERVIÇO - IMPORTPDF - CANDIDATO IGNORADO]
export interface CandidatoIgnorado {
  raw: string;
  reason: string;
}
// 🔄 [FIM: SERVIÇO - IMPORTPDF - CANDIDATO IGNORADO]

// 🔄 [INÍCIO: SERVIÇO - IMPORTPDF - PDF PREVIEW]
export interface PdfPreview {
  fileName: string;
  rows: PdfRow[];
  /** Linhas que não eram lançamento — a SOMA das duas contagens abaixo (contrato antigo). */
  ignored: number;
  /**
   * Linhas FORA DA TABELA: resumo, cabeçalho repetido e rodapé. Não é movimentação perdida — é
   * ruído do documento. Contagem separada de `naoReconhecidas` (§T5): somar as duas numa frase
   * só fazia a tela mentir sobre o que exigia ação do usuário.
   */
  foraDaTabela?: number;
  /** Linhas que PARECIAM movimentação, mas não tinham data ou valor reconhecível (§T5). */
  naoReconhecidas?: number;
  /** Motivos agregados: `{ REPEATED_HEADER: 2, WITHOUT_DATE: 1 }` (§T5). */
  motivos?: Record<string, number>;
  /** Observabilidade da extração — inclui `ignoredCandidates` (cada linha e seu motivo). */
  diagnostics?: {
    extractionMode?: string;
    ignoredCandidates?: CandidatoIgnorado[];
    [chave: string]: unknown;
  };
  chars: number;
  /** `USER_CONFIGURED` | `AUTOMATIC` | `AUTOMATIC_LEGACY` (§29). */
  extractionMode?: string;
  organization?: OrganizacaoDoExtrato | null;
  confidence?: string;
  /** Avisos para a tela — inclusive a sugestão de configurar a estrutura (§28). */
  avisos?: string[];
}

/** Opções do leitor: `modo` escolhe extrato ou fatura (§P3); `anoPadrao` é o ano do ciclo. */
// 🔄 [FIM: SERVIÇO - IMPORTPDF - PDF PREVIEW]
// 🔄 [INÍCIO: SERVIÇO - IMPORTPDF - PDF PREVIEW OPTIONS]
export interface PdfPreviewOptions {
  modo?: 'extrato' | 'fatura';
  /** Ano usado nas datas `dd/mm` sem ano (no modo fatura, o ano do ciclo). */
  anoPadrao?: number;
  /** Cartão da fatura — vai no grupo determinístico das parcelas. */
  cardId?: string;
  /** Modelo de extração definido pelo usuário (omitido = extração automática). */
  config?: PdfConfig | null;
}
// 🔄 [FIM: SERVIÇO - IMPORTPDF - PDF PREVIEW OPTIONS]

// 🔄 [INÍCIO: SERVIÇO - IMPORTPDF - ANALISAR PDF]
export function analisarPdf(
  file: File,
  workspaceId: string,
  opcoes: { anoPadrao?: number } = {},
): Promise<PdfAnalise> {
  const form = new FormData();
  form.append('file', file);
  if (workspaceId) form.append('workspaceId', workspaceId);
  if (opcoes.anoPadrao) form.append('anoPadrao', String(opcoes.anoPadrao));
  return api.postForm<PdfAnalise>('/imports/pdf/analisar', form);
}
// 🔄 [FIM: SERVIÇO - IMPORTPDF - ANALISAR PDF]

// 🔄 [INÍCIO: SERVIÇO - IMPORTPDF - PREVIEW PDF]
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
  if (opcoes.config) form.append('config', JSON.stringify(opcoes.config));
  return api.postForm<PdfPreview>('/imports/pdf', form);
}
// 🔄 [FIM: SERVIÇO - IMPORTPDF - PREVIEW PDF]

// 🔄 [FIM: SERVIÇO - IMPORTPDF]

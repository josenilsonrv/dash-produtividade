// ⚙️ [INÍCIO: LIB - PDFESTRUTURA]
/**
 * MODELO de extração do PDF — regra PURA (sem React/DOM), testável.
 *
 * "Modelo" × "molde" (plano `unificacao-importacao` §12): o **modelo** é a receita de leitura
 * (onde estão DATA, DESCRIÇÃO e VALOR; o que IGNORAR) e pertence à COLETA; o **molde**
 * (`ingest.normalizar`, no servidor) é a forma canônica e não é tocado por nada daqui.
 *
 * Este módulo concentra o que o configurador (§5/§6) e a visualização do lote (§D10) precisam,
 * para o componente ser só apresentação.
 */
import type {
  ColunaDoPdf,
  ElementoDoPdf,
  OrganizacaoDoExtrato,
  PapelDoElemento,
  PdfConfig,
} from '../services/importPdf.ts';

/** Os quatro papéis que o usuário pode atribuir (§5). */
export const PAPEIS: PapelDoElemento[] = ['date', 'description', 'amount', 'ignore'];

/** Rótulo do papel como a tela mostra (§5/§9/§10). */
export const ROTULO_DO_PAPEL: Record<PapelDoElemento, string> = {
  date: 'DATA',
  description: 'DESCRIÇÃO',
  amount: 'VALOR DA MOVIMENTAÇÃO',
  ignore: 'IGNORAR',
};

/** Rótulo curto (tabelas e resumos). */
export const ROTULO_CURTO_DO_PAPEL: Record<PapelDoElemento, string> = {
  date: 'Data',
  description: 'Descrição',
  amount: 'Valor da movimentação',
  ignore: 'Ignorar',
};

export interface ColunaDoModelo {
  index: number;
  role: PapelDoElemento;
  header: string;
  tipo?: string;
  ordinal?: number;
}

export interface ElementoDoModelo {
  order: number;
  role: PapelDoElemento;
}

/** O modelo em edição no configurador (colunas OU linhas/elementos). */
export interface ModeloEstrutura {
  mode: 'columns' | 'lines';
  columns: ColunaDoModelo[];
  lines: ElementoDoModelo[];
  groupDate: boolean;
  organization?: OrganizacaoDoExtrato;
  signature?: string;
}

/** Modelo a partir das colunas detectadas, usando o papel SUGERIDO pelo servidor (§6/§9). */
export function modeloDeColunas(
  colunas: ColunaDoPdf[],
  extras: { organization?: OrganizacaoDoExtrato; signature?: string; groupDate?: boolean } = {},
): ModeloEstrutura {
  return {
    mode: 'columns',
    columns: colunas.map((coluna) => ({
      index: coluna.index,
      role: coluna.sugestao,
      header: coluna.header,
      tipo: coluna.tipo,
      ordinal: coluna.ordinal,
    })),
    lines: [],
    groupDate: Boolean(extras.groupDate),
    organization: extras.organization,
    signature: extras.signature,
  };
}

/** Modelo a partir dos elementos detectados (leitura vertical, §10). */
export function modeloDeLinhas(
  elementos: ElementoDoPdf[],
  extras: { organization?: OrganizacaoDoExtrato; signature?: string; groupDate?: boolean } = {},
): ModeloEstrutura {
  return {
    mode: 'lines',
    columns: [],
    lines: elementos.map((elemento) => ({ order: elemento.order, role: elemento.sugestao })),
    groupDate: Boolean(extras.groupDate),
    organization: extras.organization,
    signature: extras.signature,
  };
}


/** Troca o papel de UMA coluna (o configurador chama a cada `<select>`). */
export function trocarPapelColuna(
  modelo: ModeloEstrutura,
  index: number,
  role: PapelDoElemento,
): ModeloEstrutura {
  return {
    ...modelo,
    columns: modelo.columns.map((coluna) =>
      coluna.index === index ? { ...coluna, role } : coluna,
    ),
  };
}

/** Troca o papel de UM elemento da leitura vertical. */
export function trocarPapelLinha(
  modelo: ModeloEstrutura,
  order: number,
  role: PapelDoElemento,
): ModeloEstrutura {
  return {
    ...modelo,
    lines: modelo.lines.map((linha) => (linha.order === order ? { ...linha, role } : linha)),
  };
}

/**
 * O modelo fecha o contrato? Exatamente UMA data, ao menos UMA descrição e ao menos UM valor
 * (§1/§33). Devolve `null` quando está tudo certo e a mensagem quando falta algo.
 */
export function pendenciasDoModelo(modelo: ModeloEstrutura): string | null {
  const papeis =
    modelo.mode === 'lines'
      ? modelo.lines.map((item) => item.role)
      : modelo.columns.map((item) => item.role);
  if (papeis.filter((papel) => papel === 'date').length !== 1) {
    return 'Marque exatamente UM elemento como DATA.';
  }
  if (!papeis.includes('description')) return 'Marque ao menos UM elemento como DESCRIÇÃO.';
  if (!papeis.includes('amount')) {
    return 'Marque ao menos UM elemento como VALOR DA MOVIMENTAÇÃO.';
  }
  return null;
}

/** O modelo no formato que o servidor consome (`POST /api/imports/pdf`, campo `config`). */
export function configDoModelo(modelo: ModeloEstrutura): PdfConfig {
  return {
    version: 1,
    organization: modelo.organization ?? 'UNKNOWN',
    mode: modelo.mode,
    groupDate: modelo.groupDate,
    signature: modelo.signature ?? '',
    columns:
      modelo.mode === 'columns'
        ? modelo.columns.map((coluna) => ({
            index: coluna.index,
            role: coluna.role,
            header: coluna.header,
            tipo: coluna.tipo,
            ordinal: coluna.ordinal,
          }))
        : [],
    lines: modelo.mode === 'lines' ? modelo.lines.map((linha) => ({ ...linha })) : [],
  };
}

const normalizarCabecalho = (valor?: string): string =>
  (valor ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

/**
 * O modelo salvo casa com o documento analisado? (§19)
 *
 * Assinatura igual é correspondência FORTE; mesma organização com pelo menos METADE dos
 * cabeçalhos reconhecidos é aceitável. Nunca se aplica um modelo só porque o arquivo veio da
 * mesma instituição.
 */
export function modeloCompativel(
  modelo: { signature?: string; organization?: string; columns?: { header?: string }[] },
  analise: { signature: string; organization: OrganizacaoDoExtrato; columns: ColunaDoPdf[] },
): boolean {
  if (modelo.signature && analise.signature && modelo.signature === analise.signature) return true;
  if (modelo.organization && modelo.organization !== analise.organization) return false;
  const esperados = (modelo.columns ?? [])
    .map((coluna) => normalizarCabecalho(coluna.header))
    .filter(Boolean);
  if (esperados.length === 0 || analise.columns.length === 0) return false;
  const disponiveis = new Set(analise.columns.map((coluna) => normalizarCabecalho(coluna.header)));
  const comuns = esperados.filter((header) => disponiveis.has(header)).length;
  return comuns / esperados.length >= 0.5;
}

/**
 * Estrutura de VISUALIZAÇÃO do lote expandido (§D10).
 *
 * O lote importado com um MODELO do usuário é exibido com a MESMA estrutura configurada —
 * `Data | Descrição | Valor` —, porque as demais informações (saldo, ID, agência) foram
 * IGNORADAS na extração. Lote de outra origem ou importado automaticamente mantém a tabela
 * completa: nada muda fora do PDF Extrato.
 */
export const COLUNAS_DO_CONTRATO = ['Data', 'Descrição', 'Valor'] as const;

export function estruturaDoLote(
  job: { id?: string; format?: string },
  modelosPorLote: Record<string, unknown>,
): 'contrato' | 'completa' {
  const id = job.id ?? '';
  return job.format === 'PDF' && id && modelosPorLote[id] ? 'contrato' : 'completa';
}

// ⚙️ [FIM: LIB - PDFESTRUTURA]

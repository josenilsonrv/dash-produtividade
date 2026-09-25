// 🔄 [INÍCIO: SERVIÇO - PDFEXTRACTMODELS]
/**
 * Modelos de extração do PDF SALVOS (§18/§19) e o registro de qual modelo cada lote usou (§D10).
 *
 * Persistência no `localStorage` (`src/services/storage.ts`) — decisão registrada no plano:
 * a tabela `importTemplates` foi aposentada sem uso (§13 do plano de unificação) e o modelo do
 * PDF é uma PREFERÊNCIA de leitura, não um dado financeiro. Sem migração, sem recurso novo na
 * API. Se o navegador limpar o storage, o único efeito é o lote voltar à tabela completa.
 */
import { generateId } from '../lib/id.ts';
import { modeloCompativel, type ColunaDoModelo, type ElementoDoModelo } from '../lib/pdfEstrutura.ts';
import { load, save } from './storage.ts';
import type { ColunaDoPdf, OrganizacaoDoExtrato, PapelDoElemento } from './importPdf.ts';

/** Modelo salvo pelo usuário, reutilizável em extratos semelhantes (§18). */
// 🔄 [INÍCIO: SERVIÇO - PDFEXTRACTMODELS - MODELO SALVO]
export interface ModeloSalvo {
  id: string;
  nome: string;
  /** Assinatura estrutural do documento (§18): reconhece o modelo em PDFs futuros (§19). */
  signature: string;
  organization: OrganizacaoDoExtrato;
  mode: 'columns' | 'lines';
  columns: ColunaDoModelo[];
  lines: ElementoDoModelo[];
  groupDate: boolean;
  criadoEm: string;
  atualizadoEm: string;
}

/** Qual modelo (e com que nome) foi usado num lote — para a visualização do detalhe (§D10). */
// 🔄 [FIM: SERVIÇO - PDFEXTRACTMODELS - MODELO SALVO]
// 🔄 [INÍCIO: SERVIÇO - PDFEXTRACTMODELS - USO DO MODELO]
export interface UsoDoModelo {
  modeloId?: string;
  nome: string;
  /** O modelo aplicado, congelado: continua legível mesmo se o modelo salvo for apagado. */
  mode: 'columns' | 'lines';
  columns: ColunaDoModelo[];
  lines: ElementoDoModelo[];
}

const CHAVE = 'pdfExtractModels';
const CHAVE_USO = 'pdfExtractUsage';
// 🔄 [FIM: SERVIÇO - PDFEXTRACTMODELS - USO DO MODELO]

// 🔄 [INÍCIO: SERVIÇO - PDFEXTRACTMODELS - LISTAR MODELOS]
export function listarModelos(): ModeloSalvo[] {
  const modelos = load<ModeloSalvo[]>(CHAVE, []);
  return Array.isArray(modelos) ? modelos : [];
}

/**
 * Cria ou atualiza um modelo salvo (§18). `id` presente = atualização.
 * Não vincula o modelo ao nome do arquivo: a identidade é a ASSINATURA do documento (§18).
 */
// 🔄 [FIM: SERVIÇO - PDFEXTRACTMODELS - LISTAR MODELOS]
// 🔄 [INÍCIO: SERVIÇO - PDFEXTRACTMODELS - SALVAR MODELO]
export function salvarModelo(dados: {
  id?: string;
  nome: string;
  signature: string;
  organization: OrganizacaoDoExtrato;
  mode: 'columns' | 'lines';
  columns: ColunaDoModelo[];
  lines: ElementoDoModelo[];
  groupDate: boolean;
}): ModeloSalvo {
  const agora = new Date().toISOString();
  const modelos = listarModelos();
  const existente = dados.id ? modelos.find((item) => item.id === dados.id) : undefined;
  const modelo: ModeloSalvo = {
    id: existente?.id ?? dados.id ?? generateId(),
    nome: dados.nome.trim() || 'Modelo de extração',
    signature: dados.signature,
    organization: dados.organization,
    mode: dados.mode,
    columns: dados.columns,
    lines: dados.lines,
    groupDate: dados.groupDate,
    criadoEm: existente?.criadoEm ?? agora,
    atualizadoEm: agora,
  };
  save(CHAVE, [modelo, ...modelos.filter((item) => item.id !== modelo.id)]);
  return modelo;
}
// 🔄 [FIM: SERVIÇO - PDFEXTRACTMODELS - SALVAR MODELO]

// 🔄 [INÍCIO: SERVIÇO - PDFEXTRACTMODELS - REMOVER MODELO]
export function removerModelo(id: string): void {
  save(
    CHAVE,
    listarModelos().filter((item) => item.id !== id),
  );
}

/** Modelo salvo compatível com o documento analisado (§19) — `null` quando não há. */
// 🔄 [FIM: SERVIÇO - PDFEXTRACTMODELS - REMOVER MODELO]
// 🔄 [INÍCIO: SERVIÇO - PDFEXTRACTMODELS - MODELO RECONHECIDO]
export function modeloReconhecido(analise: {
  signature: string;
  organization: OrganizacaoDoExtrato;
  columns: ColunaDoPdf[];
}): ModeloSalvo | null {
  return listarModelos().find((modelo) => modeloCompativel(modelo, analise)) ?? null;
}
// 🔄 [FIM: SERVIÇO - PDFEXTRACTMODELS - MODELO RECONHECIDO]

// 🔄 [INÍCIO: SERVIÇO - PDFEXTRACTMODELS - REGISTRAR USO DO LOTE]
export function registrarUsoDoLote(jobId: string, uso: UsoDoModelo): void {
  if (!jobId) return;
  const usos = load<Record<string, UsoDoModelo>>(CHAVE_USO, {});
  save(CHAVE_USO, { ...(usos ?? {}), [jobId]: uso });
}
// 🔄 [FIM: SERVIÇO - PDFEXTRACTMODELS - REGISTRAR USO DO LOTE]

// 🔄 [INÍCIO: SERVIÇO - PDFEXTRACTMODELS - USO DO LOTE]
export function usoDoLote(jobId: string): UsoDoModelo | null {
  const usos = load<Record<string, UsoDoModelo>>(CHAVE_USO, {});
  return usos?.[jobId] ?? null;
}

/** Todos os usos registrados — o detalhe do lote consulta de uma vez (§11 do plano H). */
// 🔄 [FIM: SERVIÇO - PDFEXTRACTMODELS - USO DO LOTE]
// 🔄 [INÍCIO: SERVIÇO - PDFEXTRACTMODELS - USOS DOS LOTES]
export function usosDosLotes(): Record<string, UsoDoModelo> {
  return load<Record<string, UsoDoModelo>>(CHAVE_USO, {}) ?? {};
}

/** Papel de cada coluna, quando o modelo tem colunas (usado pelo detalhe do lote). */
// 🔄 [FIM: SERVIÇO - PDFEXTRACTMODELS - USOS DOS LOTES]
// 🔄 [INÍCIO: SERVIÇO - PDFEXTRACTMODELS - PAPEIS DAS COLUNAS]
export function papeisDasColunas(uso: UsoDoModelo): Record<number, PapelDoElemento> {
  return Object.fromEntries(uso.columns.map((coluna) => [coluna.index, coluna.role]));
}
// 🔄 [FIM: SERVIÇO - PDFEXTRACTMODELS - PAPEIS DAS COLUNAS]
// 🔄 [FIM: SERVIÇO - PDFEXTRACTMODELS]

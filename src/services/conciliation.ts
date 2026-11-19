// 🔄 [INÍCIO: SERVIÇO - CONCILIATION]
/**
 * Conciliação em CASCATA (§44).
 *
 * O lançamento IMPORTADO/sincronizado percorre: TRIAGEM → RECEITA (falta a conta) →
 * TRANSFERÊNCIA (faltam as pontas) → CATEGORIA (falta a categoria) → CONCLUÍDO.
 *
 * A leitura é do SERVIDOR (`GET /conciliation/queue`, agrupado por etapa + contadores) e cada ação
 * passa pelo FLUXO ÚNICO do servidor (`domain.lancamentos.atualizar`, §50) + a trava §59.
 */
import { api } from './api.ts';
import { buscarFatia, invalidarFatia, lerFatiaDoCache } from './queries.ts';
import type { Transaction } from '../types/index.ts';

/** Motivo do caso: falta o DESTINO ou a conta de origem citada não existe mais. */
export type MotivoDaTransferencia = 'SEM_DESTINO' | 'SEM_ORIGEM' | 'ORIGEM_INEXISTENTE';

/** As etapas da cascata (§44) — `triagem` é a coluna NULA (ainda não classificada). */
export type EtapaDaConciliacao = 'triagem' | 'receita' | 'transferencia' | 'categoria' | 'concluido';

/** O tipo que a TRIAGEM decide. */
export type TipoDaTriagem = 'income' | 'expense' | 'transfer';

/** Semantica da transferencia: resgate (volta do investimento/pote) ou aplicacao (vai para ele). */
export type TransferKind = 'resgate' | 'aplicacao';

/** Um item da cascata: o lançamento INTEIRO + a etapa em que ele está. */
export interface ItemDaConciliacao extends Transaction {
  etapa: EtapaDaConciliacao;
  /** Presente quando é transferência sem contraparte (§44). */
  motivo?: MotivoDaTransferencia;
}

/** A cascata inteira: os itens agrupados por etapa + os contadores do conjunto completo. */
export interface FilaDaConciliacao {
  grupos: Record<EtapaDaConciliacao, ItemDaConciliacao[]>;
  counts: Record<EtapaDaConciliacao, number>;
  /** Contadores SEM filtro — a tela mostra “3 de 120” sem mentir. */
  countsTotais?: Record<EtapaDaConciliacao, number>;
  /**
   * Janela (em dias) aplicada ao bloco **Concluídos** na leitura (`0` = sem janela). Vem do
   * servidor para a tela poder dizer o que está mostrando (etapa F do carregamento).
   */
  diasConcluidos?: number;
}

/** Um caso de transferência sem contraparte — o que a Conciliação mostra. */
export interface TransferenciaSemContraparte {
  transactionId: string;
  date: string;
  description: string;
  amount: number;
  accountId: string;
  toAccountId: string;
  accountExists: boolean;
  toAccountExists: boolean;
  motivo: MotivoDaTransferencia;
  reconciled: boolean;
}

/** A resolução: definir a(s) conta(s) que falta(m) OU converter em saída/entrada real. */
export interface ResolucaoDeTransferencia {
  origemId?: string;
  destinoId?: string;
  converterPara?: 'income' | 'expense';
  accountId?: string;
}

/** GET /api/conciliation/queue — a cascata agrupada por etapa (§44). */
export function fetchFilaDaConciliacao(
  workspaceId: string,
  limite = 200,
): Promise<FilaDaConciliacao> {
  const params = new URLSearchParams({ workspaceId, limite: String(limite) });
  return api.get<FilaDaConciliacao>(`/conciliation/queue?${params.toString()}`);
}

/*
 * FILA INSTANTÂNEA AO VOLTAR (etapa E do carregamento).
 *
 * A tela guarda a última fila desta sessão (cache por workspace, da camada de FATIAS) e a pinta na
 * hora; a revalidação vem por trás. Antes, toda visita recomeçava do zero e o usuário encarava o
 * esqueleto/espera mesmo quando nada tinha mudado.
 */
// 🔄 [INÍCIO: SERVIÇO - CONCILIATION - FILA EM CACHE]
const RECURSO_DA_FILA = 'conciliation/queue';

/** Janela padrão do bloco Concluídos (dias). `0` = sem janela (histórico inteiro). */
export const DIAS_CONCLUIDOS_PADRAO = 30;

// 🔄 [INÍCIO: SERVIÇO - CONCILIATION - FILTROS]
export type TipoDoFiltro = '' | 'income' | 'expense' | 'transfer';

export interface FiltrosDaConciliacao {
  busca?: string;
  de?: string;
  ate?: string;
  conta?: string;
  tipo?: TipoDoFiltro;
  valorMin?: number | '';
  valorMax?: number | '';
}

export const FILTROS_VAZIOS: FiltrosDaConciliacao = {
  busca: '',
  de: '',
  ate: '',
  conta: '',
  tipo: '',
  valorMin: '',
  valorMax: '',
};

/** Params do servidor — vazios NÃO entram na URL (nem na chave de cache). */
export function filtrosParaParams(
  filtros: FiltrosDaConciliacao,
): Record<string, string | number> {
  const params: Record<string, string | number> = {};
  const busca = String(filtros.busca ?? '').trim();
  if (busca) params.busca = busca;
  if (filtros.de) params.de = filtros.de;
  if (filtros.ate) params.ate = filtros.ate;
  if (filtros.conta) params.conta = filtros.conta;
  if (filtros.tipo) params.tipo = filtros.tipo;
  for (const chave of ['valorMin', 'valorMax'] as const) {
    const valor = filtros[chave];
    if (valor === '' || valor == null) continue;
    const numero = Number(valor);
    if (Number.isFinite(numero)) params[chave] = numero;
  }
  return params;
}

/** Quantos filtros estão ativos (o chip “N filtros” da tela). */
export function filtrosAtivos(filtros: FiltrosDaConciliacao): number {
  return Object.keys(filtrosParaParams(filtros)).length;
}

/** A tela está filtrada? (o cache instantâneo só vale para a fila SEM filtro). */
export function temFiltros(filtros: FiltrosDaConciliacao): boolean {
  return filtrosAtivos(filtros) > 0;
}
// 🔄 [FIM: SERVIÇO - CONCILIATION - FILTROS]

/** A fila já conhecida nesta sessão (`null` = "ainda não sei" — nunca "vazio"). */
export function lerFilaEmCache(
  limite = 200,
  diasConcluidos = DIAS_CONCLUIDOS_PADRAO,
): FilaDaConciliacao | null {
  return lerFatiaDoCache<FilaDaConciliacao>(RECURSO_DA_FILA, { limite, diasConcluidos });
}

/**
 * Relê a fila do SERVIDOR descartando o cache antes: aqui queremos o estado ATUAL (o cache serve
 * para pintar a tela, não para responder à revalidação). Duas chamadas simultâneas continuam
 * virando UMA requisição (dedupe em voo da camada de fatias).
 *
 * `diasConcluidos` recorta o bloco **Concluídos** no servidor (§44/etapa F): é o bloco que cresce
 * sem parar e já foi revisado quando foi concluído.
 */
export function carregarFila(
  limite = 200,
  diasConcluidos = DIAS_CONCLUIDOS_PADRAO,
  filtros: FiltrosDaConciliacao = FILTROS_VAZIOS,
): Promise<FilaDaConciliacao> {
  invalidarFatia('conciliation');
  return buscarFatia<FilaDaConciliacao>(RECURSO_DA_FILA, {
    limite,
    diasConcluidos,
    ...filtrosParaParams(filtros),
  });
}
// 🔄 [FIM: SERVIÇO - CONCILIATION - FILA EM CACHE]

/** As PONTAS que a própria linha da TRIAGEM pode completar (§44, Fase 2). */
export interface PontasDaTransferencia {
  origemId?: string;
  destinoId?: string;
}

/**
 * RESOLUÇÃO ÚNICA da Triagem (§44): o que a modal responde para concluir o item de uma vez.
 *
 * - `tipo` é o que o lançamento É (receita/despesa/transferência);
 * - `transferKind` só vale na transferência e marca Resgate/Aplicação (§45);
 * - receita/despesa levam a CONTA (`accountId`) e, opcionalmente, a CATEGORIA (`categoryId`);
 *   sem categoria, `semCategoria` conclui explicitamente (§64);
 * - transferência leva as DUAS pontas (`accountId` = origem; `toAccountId` = destino) — e elas
 *   PODEM ser a mesma conta quando `transferKind` é resgate/aplicação (aí a movimentação é neutra).
 */
// 🔄 [INÍCIO: SERVIÇO - CONCILIATION - RESOLUCAO]
export interface ResolucaoDaConciliacao {
  tipo: TipoDaTriagem;
  transferKind?: TransferKind;
  accountId?: string;
  toAccountId?: string;
  categoryId?: string;
  semCategoria?: boolean;
}

/**
 * POST /api/conciliation/{id}/classify — a escrita ÚNICA da Triagem: tipo + pontas + conta +
 * categoria, concluindo o item na mesma transação. A régua (validações, §59, §50) é a do servidor.
 */
export function resolverConciliacao(
  transactionId: string,
  resolucao: ResolucaoDaConciliacao,
): Promise<Transaction> {
  const payload: Record<string, unknown> = {
    type: resolucao.tipo,
    semCategoria: Boolean(resolucao.semCategoria),
  };
  if (resolucao.tipo === 'transfer') {
    if (resolucao.transferKind) payload.transferKind = resolucao.transferKind;
    if (resolucao.accountId) payload.origemId = resolucao.accountId;
    if (resolucao.toAccountId) payload.destinoId = resolucao.toAccountId;
  } else {
    if (resolucao.accountId) payload.accountId = resolucao.accountId;
    if (resolucao.categoryId) payload.categoryId = resolucao.categoryId;
  }
  return api.post<Transaction>(
    `/conciliation/${encodeURIComponent(transactionId)}/classify`,
    payload,
  );
}
// 🔄 [FIM: SERVIÇO - CONCILIATION - RESOLUCAO]

/**
 * POST /api/conciliation/{id}/classify — TRIAGEM: diz se é receita, transferência ou despesa.
 *
 * Com `pontas`, a MESMA escrita completa a transferência (origem + destino) e conclui o item —
 * é o "Conciliar (1 passo)" da linha. Sem elas, o comportamento é o de sempre (a transferência
 * segue para a etapa das pontas).
 */
export function classificarConciliacao(
  transactionId: string,
  tipo: TipoDaTriagem,
  semCategoria = false,
  transferKind?: TransferKind,
  pontas?: PontasDaTransferencia,
): Promise<Transaction> {
  return api.post<Transaction>(`/conciliation/${encodeURIComponent(transactionId)}/classify`, {
    type: tipo,
    semCategoria,
    ...(transferKind ? { transferKind } : {}),
    ...(pontas?.origemId ? { origemId: pontas.origemId } : {}),
    ...(pontas?.destinoId ? { destinoId: pontas.destinoId } : {}),
  });
}

/** POST /api/conciliation/{id}/account — etapa RECEITA: escolhe a conta onde o dinheiro entrou. */
export function definirContaDaReceita(
  transactionId: string,
  accountId: string,
): Promise<Transaction> {
  return api.post<Transaction>(`/conciliation/${encodeURIComponent(transactionId)}/account`, {
    accountId,
  });
}

/** POST /api/conciliation/{id}/category — etapa CATEGORIA: define a categoria e conclui o item. */
export function definirCategoriaDaConciliacao(
  transactionId: string,
  categoryId: string,
): Promise<Transaction> {
  return api.post<Transaction>(`/conciliation/${encodeURIComponent(transactionId)}/category`, {
    categoryId,
  });
}

/** POST /api/conciliation/{id}/discard — descarta um lançamento que não deveria existir (§44). */
export function descartarDaConciliacao(transactionId: string): Promise<{ ok: boolean }> {
  return api.post<{ ok: boolean }>(`/conciliation/${encodeURIComponent(transactionId)}/discard`);
}

/** GET /api/conciliation/transfers — a lista (detecção, leitura pura). */
export function fetchTransferenciasSemContraparte(
  workspaceId: string,
): Promise<TransferenciaSemContraparte[]> {
  return api.get<TransferenciaSemContraparte[]>(
    `/conciliation/transfers?workspaceId=${encodeURIComponent(workspaceId)}`,
  );
}

/** POST /api/conciliation/transfers/{id}/resolve — resolve o caso pelo fluxo único de escrita. */
export function resolverTransferencia(
  transactionId: string,
  resolucao: ResolucaoDeTransferencia,
): Promise<unknown> {
  return api.post(`/conciliation/transfers/${encodeURIComponent(transactionId)}/resolve`, resolucao);
}

/**
 * §44 — CONCILIAÇÃO EM LOTE: aplica a MESMA ação a vários itens numa ÚNICA operação do servidor.
 *
 * Antes a tela fazia `for (id of ids) await acao(id)`: N requisições, N commits e N re-bases do saldo
 * do workspace (a demora relatada). Aqui é 1 requisição; o servidor reaplica a régua unitária item a
 * item e re-baseia as contas tocadas UMA vez.
 */
// 🔄 [INÍCIO: SERVIÇO - CONCILIATION - EM LOTE RESULT]
export type AcaoDaConciliacaoEmLote = 'classify' | 'account' | 'category' | 'resolveTransfer';

export interface ConciliacaoEmLoteResult {
  /** Quantos itens foram atualizados. */
  updated: number;
  /** Quantas contas `app` tiveram o saldo re-baseado pela soma dos lançamentos (§F1). */
  saldosReconciliados: number;
}
// 🔄 [FIM: SERVIÇO - CONCILIATION - EM LOTE RESULT]
// 🔄 [INÍCIO: SERVIÇO - CONCILIATION - CONCILIAR EM LOTE]
export function conciliarEmLoteRequest(payload: {
  action: AcaoDaConciliacaoEmLote;
  transactionIds: string[];
  params?: Record<string, unknown>;
}): Promise<ConciliacaoEmLoteResult> {
  return api.post<ConciliacaoEmLoteResult>('/conciliation/bulk', payload);
}
// 🔄 [FIM: SERVIÇO - CONCILIATION - CONCILIAR EM LOTE]


// 🔄 [INÍCIO: SERVIÇO - CONCILIATION - APLICAR AOS SEMELHANTES]
/**
 * Uma NOMENCLATURA ensinada: o mesmo par (`kind` + palavra) da regra permanente (§45).
 *
 * O `counterpartyId`, quando existe, é o casamento mais forte (o provedor entrega uma identidade).
 */
export interface NomenclaturaDaConciliacao {
  kind: string;
  pattern: string;
  counterpartyId?: string;
}

export interface AplicarSemelhantesResult {
  /** Lançamentos de mesmo nome encontrados (inclui os respeitados). */
  matched: number;
  /** Quantos foram atualizados. */
  updated: number;
  /** Quantos foram respeitados por já terem sido editados à mão (§50). */
  ignored: number;
  /** Quantas contas `app` tiveram o saldo re-baseado (§F1). */
  saldosReconciliados: number;
}

/**
 * POST /api/conciliation/apply-similar — replica a decisão nos lançamentos JÁ existentes de mesmo
 * nome, SEM criar regra permanente.
 *
 * `referenceIds` são os itens que a modal acabou de conciliar (ficam de fora — não são "outros");
 * `params` é o MESMO corpo do `/classify` (tipo + conta/categoria ou pontas + semântica).
 */
export function aplicarAosSemelhantesRequest(payload: {
  referenceIds: string[];
  keys: NomenclaturaDaConciliacao[];
  params: Record<string, unknown>;
}): Promise<AplicarSemelhantesResult> {
  return api.post<AplicarSemelhantesResult>('/conciliation/apply-similar', payload);
}
// 🔄 [FIM: SERVIÇO - CONCILIATION - APLICAR AOS SEMELHANTES]
// 🔄 [FIM: SERVIÇO - CONCILIATION]
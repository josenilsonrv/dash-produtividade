// ⚙️ [INÍCIO: LIB - CONCILIACAO]
/**
 * Regras PURAS da Conciliação em CASCATA (§44) — sem React/DOM.
 *
 * A cascata tem ETAPAS fixas e a ordem importa: TRIAGEM → RECEITA → TRANSFERÊNCIA → CATEGORIA →
 * CONCLUÍDO. Aqui vivem os rótulos, a ordem e o "sugerido" de cada etapa (a CONTA que já vem
 * pré-selecionada na receita, por exemplo).
 */
import type { EtapaDaConciliacao, FilaDaConciliacao, TransferKind } from '../services/conciliation.ts';
import type { Account, Transaction } from '../types/index.ts';
import type { IconName } from './icons.tsx';

/** A ordem em que a cascata é desenhada (triagem primeiro; concluídos por último). */
// ⚙️ [INÍCIO: LIB - CONCILIACAO - ORDEM]
export const ORDEM_DA_CASCATA: EtapaDaConciliacao[] = [
  'triagem',
  'receita',
  'transferencia',
  'categoria',
  'concluido',
];
// ⚙️ [FIM: LIB - CONCILIACAO - ORDEM]

/**
 * O QUE CADA LANÇAMENTO PODE SER na Triagem (§44) — a lista ÚNICA de opções da tela.
 *
 * Resgate/Aplicação continuam `transfer` no banco (não entram em receita/despesa); a diferença é a
 * SEMÂNTICA (`transferKind`), gravada em `tags` e ensinável por regra permanente (§45).
 */
// ⚙️ [INÍCIO: LIB - CONCILIACAO - TIPOS DA TRIAGEM]
export type TipoDaResolucao = 'income' | 'expense' | 'transfer' | 'resgate' | 'aplicacao';

export interface OpcaoDaTriagem {
  valor: TipoDaResolucao;
  rotulo: string;
  descricao: string;
  icone: IconName;
  grupo: 'resultado' | 'movimentacao';
}

export const TIPOS_DA_TRIAGEM: OpcaoDaTriagem[] = [
  {
    valor: 'income',
    rotulo: 'Receita',
    descricao: 'O dinheiro entrou',
    icone: 'trendingUp',
    grupo: 'resultado',
  },
  {
    valor: 'expense',
    rotulo: 'Despesa',
    descricao: 'O dinheiro saiu',
    icone: 'trendingDown',
    grupo: 'resultado',
  },
  {
    valor: 'transfer',
    rotulo: 'Transferência',
    descricao: 'Entre duas contas suas',
    icone: 'switch',
    grupo: 'movimentacao',
  },
  {
    valor: 'resgate',
    rotulo: 'Resgate',
    descricao: 'Voltou de um investimento/pote',
    icone: 'piggyBank',
    grupo: 'movimentacao',
  },
  {
    valor: 'aplicacao',
    rotulo: 'Aplicação',
    descricao: 'Foi para um investimento/pote',
    icone: 'target',
    grupo: 'movimentacao',
  },
];

/** A resolução é uma movimentação entre contas (transferência/resgate/aplicação)? */
export function ehMovimentacaoPropria(tipo: TipoDaResolucao | ''): boolean {
  return tipo === 'transfer' || tipo === 'resgate' || tipo === 'aplicacao';
}

/** O `tipo` que o SERVIDOR entende (`transfer` para as duas semânticas de investimento). */
export function tipoDoServidor(tipo: TipoDaResolucao): 'income' | 'expense' | 'transfer' {
  if (tipo === 'income' || tipo === 'expense') return tipo;
  return 'transfer';
}

/** A semântica de investimento/pote (ou nada, na transferência comum). */
export function semanticaDoTipo(tipo: TipoDaResolucao | ''): TransferKind | undefined {
  return tipo === 'resgate' || tipo === 'aplicacao' ? tipo : undefined;
}
// ⚙️ [FIM: LIB - CONCILIACAO - TIPOS DA TRIAGEM]

/** Rótulo CURTO do ponto em que o item parou — o chip da linha (não é uma etapa de trabalho). */
// ⚙️ [INÍCIO: LIB - CONCILIACAO - ROTULO DA ETAPA]
export function rotuloDaEtapaDoItem(
  item: Pick<Transaction, 'reconciled'> & { etapa?: EtapaDaConciliacao },
): string {
  switch (item.etapa) {
    case 'receita':
      return 'Falta a conta';
    case 'transferencia':
      return 'Falta a outra ponta';
    case 'categoria':
      return 'Falta a categoria';
    case 'concluido':
      return 'Concluído';
    default:
      return 'A definir';
  }
}
// ⚙️ [FIM: LIB - CONCILIACAO - ROTULO DA ETAPA]

/**
 * O `tipo` que a modal já deixa marcado quando o item foi parcialmente resolvido.
 *
 * Na TRIAGEM nada vem marcado (a leitura do provedor não é fato, §50) — quem decide é o usuário.
 * Nas etapas antigas a decisão já foi tomada: receita, transferência (com a semântica em `tags`) ou
 * categoria (o tipo do próprio lançamento).
 */
// ⚙️ [INÍCIO: LIB - CONCILIACAO - TIPO INICIAL]
export function tipoInicialDoItem(
  item: Pick<Transaction, 'type' | 'tags'> & { etapa?: EtapaDaConciliacao },
): TipoDaResolucao | '' {
  if (item.etapa === 'receita') return 'income';
  if (item.etapa === 'transferencia') {
    if (item.tags?.includes('resgate')) return 'resgate';
    if (item.tags?.includes('aplicacao')) return 'aplicacao';
    return 'transfer';
  }
  if (item.etapa === 'categoria') {
    if (item.type === 'income') return 'income';
    if (item.type === 'expense') return 'expense';
    return 'transfer';
  }
  // CONCLUÍDO: o item já tem tipo (e, na movimentação, a semântica) — a modal abre preenchida para
  // uma REVISÃO, sem obrigar o usuário a recomeçar.
  if (item.etapa === 'concluido') {
    if (item.type === 'income') return 'income';
    if (item.type === 'expense') return 'expense';
    if (item.tags?.includes('resgate')) return 'resgate';
    if (item.tags?.includes('aplicacao')) return 'aplicacao';
    return 'transfer';
  }
  return '';
}
// ⚙️ [FIM: LIB - CONCILIACAO - TIPO INICIAL]

/** O que a modal edita: tipo escolhido + pontas/conta/categoria já preenchidas. */
// ⚙️ [INÍCIO: LIB - CONCILIACAO - RESOLUCAO DO ITEM]
export interface ResolucaoDoItem {
  tipo: TipoDaResolucao | '';
  /** ORIGEM na movimentação; CONTA na receita/despesa. */
  accountId: string;
  /** DESTINO na movimentação (vazio em receita/despesa). */
  toAccountId: string;
  categoryId: string;
  /** Receita/despesa SEM categoria: conclui explicitamente assim (§64). */
  semCategoria?: boolean;
}

/** A primeira conta de INVESTIMENTO — a ponta natural de um Resgate/Aplicação. */
export function contaDeInvestimento(contas: Account[]): string {
  return contas.find((conta) => conta.type === 'investment')?.id ?? '';
}

/**
 * Estado INICIAL da modal: aproveita o que a linha já sabe (etapa, sinal do extrato, categoria e
 * conta sugerida) e sugere a ponta de investimento no Resgate/Aplicação. Nada é gravado aqui.
 */
export function resolucaoInicialDoItem(
  item: Pick<Transaction, 'type' | 'tags' | 'accountId' | 'toAccountId' | 'categoryId'> & {
    etapa?: EtapaDaConciliacao;
  },
  contas: Account[],
): ResolucaoDoItem {
  const tipo = tipoInicialDoItem(item);
  if (ehMovimentacaoPropria(tipo)) {
    // A direção vem do SINAL do extrato: despesa = a conta é a ORIGEM; receita = é o DESTINO.
    let origem = item.type === 'income' ? '' : item.accountId ?? '';
    let destino = item.type === 'income' ? item.accountId ?? '' : item.toAccountId ?? '';
    const investimento = contaDeInvestimento(contas);
    if (tipo === 'resgate' && !origem) origem = investimento;
    if (tipo === 'aplicacao' && !destino) destino = investimento;
    return { tipo, accountId: origem, toAccountId: destino, categoryId: '' };
  }
  return {
    tipo,
    // A conta conhecida pode estar no DESTINO (transferência que entrou): a revisão usa a mesma.
    accountId: contaSugerida({ accountId: item.accountId || item.toAccountId || '' }, contas),
    toAccountId: '',
    categoryId: item.categoryId ?? '',
  };
}
// ⚙️ [FIM: LIB - CONCILIACAO - RESOLUCAO DO ITEM]

/**
 * O que impede a resolução de ser gravada. É a régua ÚNICA da modal (o botão "Conciliar" só habilita
 * quando devolve `null`) — a validação do servidor continua sendo a final.
 */
// ⚙️ [INÍCIO: LIB - CONCILIACAO - PROBLEMA DA RESOLUCAO]
export function problemaDaResolucao(resolucao: ResolucaoDoItem): string | null {
  if (!resolucao.tipo) return 'Escolha o que este lançamento é.';
  if (resolucao.tipo === 'income') {
    return resolucao.accountId ? null : 'Escolha em qual conta o dinheiro entrou.';
  }
  if (resolucao.tipo === 'expense') {
    return resolucao.accountId ? null : 'Escolha de qual conta o dinheiro saiu.';
  }
  if (!resolucao.accountId || !resolucao.toAccountId) {
    return 'Escolha as duas pontas da movimentação.';
  }
  if (resolucao.accountId === resolucao.toAccountId && !semanticaDoTipo(resolucao.tipo)) {
    return 'Para a MESMA conta, marque Resgate ou Aplicação — a transferência comum não é neutra.';
  }
  return null;
}
// ⚙️ [FIM: LIB - CONCILIACAO - PROBLEMA DA RESOLUCAO]

/** O item já terminou a cascata? */
// ⚙️ [INÍCIO: LIB - CONCILIACAO - ESTA CONCLUIDO]
export function estaConcluido(item: Pick<Transaction, 'reconciled'> & { etapa?: EtapaDaConciliacao }): boolean {
  return item.etapa === 'concluido' || Boolean(item.reconciled);
}
// ⚙️ [FIM: LIB - CONCILIACAO - ESTA CONCLUIDO]

/**
 * A CONTA que já vem pré-selecionada na etapa RECEITA (§44): a conta do próprio lançamento quando
 * ela existe; senão a primeira CONTA CORRENTE (é onde o dinheiro "pago/recebido" vive, §59); e,
 * em último caso, a primeira conta do workspace. O usuário confirma com um clique — mas pode
 * trocar.
 */
// ⚙️ [INÍCIO: LIB - CONCILIACAO - CONTA SUGERIDA]
export function contaSugerida(
  item: Pick<Transaction, 'accountId'>,
  contas: Account[],
): string {
  if (item.accountId && contas.some((c) => c.id === item.accountId)) return item.accountId;
  const corrente = contas.find((c) => c.type === 'checking');
  return corrente?.id ?? contas[0]?.id ?? '';
}
// ⚙️ [FIM: LIB - CONCILIACAO - CONTA SUGERIDA]
/**
 * SITUAÇÃO DA CARGA da fila — o que a tela pode AFIRMAR sobre o "vazio".
 *
 * Existe por um defeito de experiência real: a Conciliação buscava a fila no servidor e, enquanto
 * esperava (ou quando a busca falhava), renderizava os grupos VAZIOS — a tela dizia "Tudo triado" e
 * "Nenhuma transferência aguardando as pontas" sem ter resposta nenhuma. O usuário via uma tela
 * vazia, sem sinal de carregamento, e concluía que o app tinha travado.
 *
 * Regra: **vazio só se prova com DADO**. Sem dados e sem erro, a fila está sendo montada — nunca
 * "concluída". Com dados antigos em mãos, um erro de revalidação não apaga o que já está na tela.
 */
// ⚙️ [INÍCIO: LIB - CONCILIACAO - ESTADO DA FILA]
export type EstadoDaFila = 'carregando' | 'erro' | 'pronto';

export interface CargaDaFila<T> {
  /** A fila recebida do servidor (`null` enquanto não há resposta). */
  dados: T | null;
  /** Mensagem da última falha — só importa quando NÃO há dados. */
  erro?: string | null;
}

export function estadoDaFila<T>(carga: CargaDaFila<T>): EstadoDaFila {
  if (carga.dados) return 'pronto';
  if (carga.erro) return 'erro';
  return 'carregando';
}
// ⚙️ [FIM: LIB - CONCILIACAO - ESTADO DA FILA]
/**
 * ATUALIZAÇÃO OTIMISTA da fila (etapa B do carregamento): o item muda de etapa na TELA no mesmo
 * instante do clique, e o servidor confirma por trás.
 *
 * Antes, o item só saía do bloco depois de `refreshAfterSync()` + uma nova leitura da fila — 2 a 3
 * segundos em que o usuário clicava de novo, achando que o clique "não tinha pegado". As funções
 * aqui são PURAS: devolvem uma fila NOVA (nunca mutam a recebida) e, quando o item não está na
 * lista (ou já está na etapa de destino), devolvem a MESMA referência — o `setState` então não
 * re-renderiza à toa.
 */
// ⚙️ [INÍCIO: LIB - CONCILIACAO - OTIMISTA]
export type DestinoDoItem = EtapaDaConciliacao | 'remover';

/** Etapa em que o item está na fila (ou `undefined` quando ele não está na lista). */
// ⚙️ [INÍCIO: LIB - CONCILIACAO - ETAPA DO ITEM]
export function etapaDoItemNaFila(
  fila: FilaDaConciliacao,
  id: string,
): EtapaDaConciliacao | undefined {
  return ORDEM_DA_CASCATA.find((etapa) => fila.grupos[etapa].some((item) => item.id === id));
}
// ⚙️ [FIM: LIB - CONCILIACAO - ETAPA DO ITEM]

/** Move o item de bloco e acerta os CONTADORES do conjunto completo (não só os da lista). */
// ⚙️ [INÍCIO: LIB - CONCILIACAO - MOVER ITEM]
export function moverItemDaFila(
  fila: FilaDaConciliacao,
  id: string,
  destino: EtapaDaConciliacao,
): FilaDaConciliacao {
  const origem = etapaDoItemNaFila(fila, id);
  if (!origem || origem === destino) return fila;
  const item = fila.grupos[origem].find((linha) => linha.id === id);
  if (!item) return fila;

  const grupos = { ...fila.grupos };
  grupos[origem] = fila.grupos[origem].filter((linha) => linha.id !== id);
  grupos[destino] = [{ ...item, etapa: destino }, ...fila.grupos[destino]];

  const counts = { ...fila.counts };
  counts[origem] = Math.max(0, (counts[origem] ?? 0) - 1);
  counts[destino] = (counts[destino] ?? 0) + 1;
  return { grupos, counts };
}
// ⚙️ [FIM: LIB - CONCILIACAO - MOVER ITEM]

/** Tira o item da fila (descartado ou resolvido fora dela) e acerta o contador da etapa. */
// ⚙️ [INÍCIO: LIB - CONCILIACAO - REMOVER ITEM]
export function removerItemDaFila(fila: FilaDaConciliacao, id: string): FilaDaConciliacao {
  const etapa = etapaDoItemNaFila(fila, id);
  if (!etapa) return fila;

  const grupos = { ...fila.grupos };
  grupos[etapa] = fila.grupos[etapa].filter((linha) => linha.id !== id);

  const counts = { ...fila.counts };
  counts[etapa] = Math.max(0, (counts[etapa] ?? 0) - 1);
  return { grupos, counts };
}
// ⚙️ [FIM: LIB - CONCILIACAO - REMOVER ITEM]

/** Aplica o destino escolhido (`'remover'` = some da fila). */
// ⚙️ [INÍCIO: LIB - CONCILIACAO - APLICAR DESTINO]
export function aplicarDestinoNaFila(
  fila: FilaDaConciliacao,
  id: string,
  destino: DestinoDoItem,
): FilaDaConciliacao {
  return destino === 'remover' ? removerItemDaFila(fila, id) : moverItemDaFila(fila, id, destino);
}
// ⚙️ [FIM: LIB - CONCILIACAO - APLICAR DESTINO]
// ⚙️ [FIM: LIB - CONCILIACAO - OTIMISTA]
// ⚙️ [INÍCIO: LIB - CONCILIACAO - VALOR E DIRECAO]
export type DirecaoDaTransferencia = 'saida' | 'entrada' | 'neutra';

export const ROTULO_DO_TIPO: Record<Transaction['type'], string> = {
  income: 'Receita',
  expense: 'Despesa',
  transfer: 'Transferência',
};

type ItemDeValor = Pick<Transaction, 'type' | 'amount'> &
  Partial<Pick<Transaction, 'accountId' | 'toAccountId'>>;

/**
 * DIREÇÃO de uma transferência pela ponta CONHECIDA — o que o extrato já disse.
 *
 * - falta o DESTINO -> o dinheiro SAIU da conta do lançamento (despesa marcada como transferência);
 * - falta a ORIGEM -> o dinheiro ENTROU na conta do lançamento (receita marcada como transferência);
 * - as duas pontas -> transferência resolvida (neutra).
 */
export function direcaoDaTransferencia(
  item: Pick<Transaction, 'type'> & Partial<Pick<Transaction, 'accountId' | 'toAccountId'>>,
): DirecaoDaTransferencia {
  if (item.type !== 'transfer') return 'neutra';
  // Sem NENHUMA ponta não há direção a inferir — neutra (não inventa saída).
  if (!item.accountId && !item.toAccountId) return 'neutra';
  if (!item.toAccountId) return 'saida';
  if (!item.accountId) return 'entrada';
  return 'neutra';
}

/** Valor ASSINADO para exibição — o menos vai à ESQUERDA, como no extrato. */
export function valorComSinal(item: ItemDeValor): number {
  const valor = Math.abs(Number(item.amount) || 0);
  if (item.type === 'expense') return -valor;
  if (item.type === 'income') return valor;
  return direcaoDaTransferencia(item) === 'saida' ? -valor : valor;
}

/** Texto do valor com o sinal do extrato (`- R$ 2,00` / `+ R$ 2,00`). */
export function textoDoValor(item: ItemDeValor, formatar: (valor: number) => string): string {
  const valor = Math.abs(Number(item.amount) || 0);
  if (item.type === 'income') return `+ ${formatar(valor)}`;
  if (item.type === 'expense') return formatar(-valor);
  const direcao = direcaoDaTransferencia(item);
  if (direcao === 'saida') return formatar(-valor);
  if (direcao === 'entrada') return `+ ${formatar(valor)}`;
  return formatar(valor);
}

/** Cor do valor pela direção (despesa/saída em vermelho; receita/entrada em verde). */
export function classeDoValor(item: ItemDeValor): string {
  if (item.type === 'income') return 'text-green-600 dark:text-green-400';
  if (item.type === 'expense') return 'text-red-500 dark:text-red-400';
  const direcao = direcaoDaTransferencia(item);
  if (direcao === 'saida') return 'text-red-500 dark:text-red-400';
  if (direcao === 'entrada') return 'text-green-600 dark:text-green-400';
  return 'text-gray-600 dark:text-gray-300';
}

/** Rótulo do tipo — transferência pendente diz de que lado está a conta conhecida. */
export function rotuloDoTipo(
  item: Pick<Transaction, 'type'> &
    Partial<Pick<Transaction, 'accountId' | 'toAccountId' | 'tags'>>,
): string {
  if (item.type !== 'transfer') return ROTULO_DO_TIPO[item.type];
  if (item.tags?.includes('resgate')) return 'Resgate';
  if (item.tags?.includes('aplicacao')) return 'Aplicação';
  const direcao = direcaoDaTransferencia(item);
  if (direcao === 'saida') return 'Transferência (saída)';
  if (direcao === 'entrada') return 'Transferência (entrada)';
  return ROTULO_DO_TIPO.transfer;
}
// ⚙️ [FIM: LIB - CONCILIACAO - VALOR E DIRECAO]


/**
 * As DUAS pontas ficam completas com o que a linha já tem + o que o usuário escolheu?
 *
 * A conta conhecida depende do sinal: numa SAÍDA ela é a ORIGEM; numa ENTRADA, o DESTINO (a mesma
 * troca que o servidor faz em `_dados_classify`). A tela usa esta régua para decidir o destino
 * OTIMISTA do item — "concluído" quando as pontas existem; senão, etapa Transferência.
 */
// ⚙️ [INÍCIO: LIB - CONCILIACAO - PONTAS COMPLETAS]
export function pontasCompletas(
  item: Pick<Transaction, 'type'> & Partial<Pick<Transaction, 'accountId' | 'toAccountId'>>,
  pontas?: { origemId?: string; destinoId?: string },
): boolean {
  const origemBase = item.type === 'income' ? '' : item.accountId ?? '';
  const destinoBase = item.type === 'income' ? item.accountId ?? '' : item.toAccountId ?? '';
  const origem = pontas?.origemId || origemBase;
  const destino = pontas?.destinoId || destinoBase;
  return Boolean(origem && destino);
}
// ⚙️ [FIM: LIB - CONCILIACAO - PONTAS COMPLETAS]


// ⚙️ [INÍCIO: LIB - CONCILIACAO - ORDENACAO]
export type OrdemDaConciliacao = 'recentes' | 'antigas' | 'maior' | 'menor';

/** Ordena a janela já carregada (o padrão do servidor é data desc). */
export function ordenarItens<T extends Pick<Transaction, 'id' | 'date' | 'amount'>>(
  itens: T[],
  ordem: OrdemDaConciliacao,
): T[] {
  const porData = (a: T, b: T) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id);
  const copia = [...itens];
  switch (ordem) {
    case 'antigas':
      return copia.sort(porData);
    case 'maior':
      return copia.sort((a, b) => b.amount - a.amount || porData(a, b));
    case 'menor':
      return copia.sort((a, b) => a.amount - b.amount || porData(a, b));
    default:
      return copia.sort((a, b) => porData(b, a));
  }
}
// ⚙️ [FIM: LIB - CONCILIACAO - ORDENACAO]


// ⚙️ [FIM: LIB - CONCILIACAO]
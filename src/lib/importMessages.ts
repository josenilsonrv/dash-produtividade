// ⚙️ [INÍCIO: LIB - IMPORTMESSAGES]
/**
 * Mensagens de falha das importações.
 *
 * Antes o toast da importação mostrava SEMPRE o mesmo texto genérico
 * ("Não foi possível importar o lote. Nada foi gravado.") e a mensagem real do servidor — o
 * `detail` do FastAPI, que explica o MOTIVO (conta/cartão ausente, estrutura que não casa,
 * tempo esgotado) — ficava só no `console.error`. Quem estava na tela não tinha como saber o que
 * corrigir.
 *
 * Módulo PURO (sem React, sem rede) de propósito: é assim que a regra pode ser testada sem DOM
 * — o projeto não usa `@testing-library`/jsdom.
 */

/** Texto de reserva quando o erro não traz mensagem (mantém o comportamento antigo). */
export const MENSAGEM_PADRAO_DA_IMPORTACAO =
  'Não foi possível importar o lote. Nada foi gravado.';

/**
 * A mensagem que deve aparecer na tela: a do SERVIDOR quando existir, senão a de reserva.
 *
 * `ApiError extends Error`, então o `detail` do FastAPI entra pelo caminho normal; o texto de
 * reserva só é usado quando o erro não tem mensagem útil (string vazia, objeto sem `message`).
 */
// ⚙️ [INÍCIO: LIB - IMPORTMESSAGES - MENSAGEM DA FALHA DE IMPORTACAO]
export function mensagemDaFalhaDeImportacao(
  erro: unknown,
  padrao: string = MENSAGEM_PADRAO_DA_IMPORTACAO,
): string {
  if (typeof erro === 'string' && erro.trim()) return erro.trim();
  if (erro instanceof Error && erro.message.trim()) return erro.message.trim();
  return padrao;
}

/**
 * Marca o status HTTP junto da mensagem, quando o erro veio da API.
 *
 * O status é o primeiro dado que se procura no console (`422` de destino, `403` de workspace,
 * `500`, tempo esgotado). Os dois canais (Toast e console) usam o mesmo texto para não divergirem.
 */
// ⚙️ [FIM: LIB - IMPORTMESSAGES - MENSAGEM DA FALHA DE IMPORTACAO]
// ⚙️ [INÍCIO: LIB - IMPORTMESSAGES - DETALHE DA FALHA DE IMPORTACAO]
export function detalheDaFalhaDeImportacao(erro: unknown): string {
  const mensagem = mensagemDaFalhaDeImportacao(erro);
  const status =
    typeof erro === 'object' && erro !== null && 'status' in erro
      ? Number((erro as { status: unknown }).status)
      : Number.NaN;
  return Number.isFinite(status) ? `HTTP ${status}: ${mensagem}` : mensagem;
}
// ⚙️ [FIM: LIB - IMPORTMESSAGES - DETALHE DA FALHA DE IMPORTACAO]
// ⚙️ [FIM: LIB - IMPORTMESSAGES]

// ⚙️ [INÍCIO: LIB - RETRY]
/**
 * Quando vale tentar de novo uma requisição.
 *
 * Motivo concreto: o backend no plano gratuito do Render **hiberna por inatividade**, e a
 * primeira requisição depois disso falha ou demora dezenas de segundos. Nesse caso repetir é
 * o comportamento certo; insistir num 401/403/422 não é — o erro não passa com repetição.
 */
// ⚙️ [INÍCIO: LIB - RETRY - VALE TENTAR DE NOVO]
export function valeTentarDeNovo(erro: unknown): boolean {
  const status = (erro as { status?: unknown } | null)?.status;

  // Sem status = o `fetch` rejeitou (rede fora, servidor dormindo, DNS): vale tentar.
  if (typeof status !== 'number') return true;

  return status >= 500 || status === 408 || status === 429;
}

/**
 * A falha tem cara de "servidor hibernando" (cold start do plano gratuito)?
 *
 * Serve só para ROTULAR o estado na UI (`waking` → "Acordando o servidor…"). Um `500` de
 * aplicação é falha de verdade e não pode ser anunciado como "só uma espera": foi assim que um
 * erro de schema passou por lentidão e, no passo seguinte, por "sem conexão".
 *
 * Quem decide se REPETE continua sendo `valeTentarDeNovo` (5xx ainda repete — decisão do
 * projeto, coberta por teste).
 */
// ⚙️ [FIM: LIB - RETRY - VALE TENTAR DE NOVO]
// ⚙️ [INÍCIO: LIB - RETRY - PARECE COLD START]
export function pareceColdStart(erro: unknown): boolean {
  const status = (erro as { status?: unknown } | null)?.status;

  // Sem status = o `fetch` rejeitou (servidor dormindo, rede, DNS, timeout).
  if (typeof status !== 'number') return true;

  return status === 408 || status === 429 || status === 502 || status === 503 || status === 504;
}

/**
 * Pausas entre as tentativas, em milissegundos (crescentes).
 *
 * A soma (~52 s) é escolhida para cobrir um **cold start do plano gratuito**: o serviço
 * hibernado pode levar dezenas de segundos para responder. Preferimos esperar com um aviso a
 * mostrar erro e tela vazia na primeira visita do dia.
 */
export const ESPERAS_DE_RETENTATIVA = [2000, 5000, 10000, 15000, 20000];
// ⚙️ [FIM: LIB - RETRY - PARECE COLD START]
// ⚙️ [FIM: LIB - RETRY]

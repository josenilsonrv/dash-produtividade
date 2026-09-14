/**
 * Quando vale tentar de novo uma requisição.
 *
 * Motivo concreto: o backend no plano gratuito do Render **hiberna por inatividade**, e a
 * primeira requisição depois disso falha ou demora dezenas de segundos. Nesse caso repetir é
 * o comportamento certo; insistir num 401/403/422 não é — o erro não passa com repetição.
 */
export function valeTentarDeNovo(erro: unknown): boolean {
  const status = (erro as { status?: unknown } | null)?.status;

  // Sem status = o `fetch` rejeitou (rede fora, servidor dormindo, DNS): vale tentar.
  if (typeof status !== 'number') return true;

  return status >= 500 || status === 408 || status === 429;
}

/**
 * Pausas entre as tentativas, em milissegundos (crescentes).
 *
 * A soma (~52 s) é escolhida para cobrir um **cold start do plano gratuito**: o serviço
 * hibernado pode levar dezenas de segundos para responder. Preferimos esperar com um aviso a
 * mostrar erro e tela vazia na primeira visita do dia.
 */
export const ESPERAS_DE_RETENTATIVA = [2000, 5000, 10000, 15000, 20000];

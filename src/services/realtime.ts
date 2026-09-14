/**
 * Canal de tempo real (WebSocket).
 *
 * O servidor manda apenas um AVISO curto (`{"type": "transactions.changed"}`) — nenhum dado
 * financeiro passa por aqui. Ao receber, a tela recarrega pela API, que continua sendo o único
 * lugar com autorização (dono/workspace). Assim o WebSocket não vira uma segunda superfície de
 * dados para auditar.
 *
 * Reconecta sozinho com espera crescente: em produção o servidor hiberna (plano gratuito) e a
 * conexão cai — sem isso o app ficaria "surdo" até um F5.
 */
import { getAuthToken } from './api.ts';

export interface EventoTempoReal {
  type: string;
  /** De onde veio a mudança (`mercadopago`, `openfinance`, ...). Útil para log/telemetria. */
  source?: string;
  /** Detalhe do erro — presente em `auth.error` (sessão recusada pelo backend). */
  detail?: string;
}

/** Espera entre tentativas, em ms (crescente, com teto). */
const ESPERAS = [1000, 2000, 5000, 10000, 20000, 30000];

/** Intervalo do "ping" que mantém a conexão viva (proxies derrubam conexão ociosa). */
const INTERVALO_DO_PING = 25000;

/**
 * URL do canal, derivada da mesma base da API.
 *
 * `VITE_API_URL` aponta para a API (`https://.../api`); o endpoint do canal é `/api/ws`. Sem a
 * variável, usa a própria origem (o proxy do Vite em desenvolvimento).
 */
export function urlDoTempoReal(): string {
  const base = (import.meta.env.VITE_API_URL as string | undefined) ?? '/api';
  const absoluta = base.startsWith('http') ? base : `${window.location.origin}${base}`;
  const url = new URL(`${absoluta.replace(/\/+$/, '')}/ws`);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';

  const token = getAuthToken();
  if (token) url.searchParams.set('token', token);
  return url.toString();
}

/** Abre o canal e devolve a função que o fecha. Reconecta sozinho até ser fechado. */
export function conectarTempoReal(aoReceber: (evento: EventoTempoReal) => void): () => void {
  let socket: WebSocket | null = null;
  let tentativa = 0;
  let encerrado = false;
  let reconexao: number | undefined;
  let ping: number | undefined;

  const pararPing = (): void => window.clearInterval(ping);

  const abrir = (): void => {
    if (encerrado) return;

    socket = new WebSocket(urlDoTempoReal());

    socket.onopen = () => {
      tentativa = 0;
      pararPing();
      ping = window.setInterval(() => socket?.send('ping'), INTERVALO_DO_PING);
    };

    socket.onmessage = (mensagem) => {
      try {
        const evento = JSON.parse(mensagem.data as string) as EventoTempoReal;
        // Sessão inválida: o backend recusa DEPOIS do accept. Não adianta reconectar — quem
        // resolve é o login (o portão de sessão remonta o app com o token novo).
        if (evento?.type === 'auth.error') {
          encerrado = true;
          console.warn('[FinControl] canal de tempo real recusado:', evento.detail);
          return;
        }
        if (evento?.type) aoReceber(evento);
      } catch {
        /* mensagem inesperada: ignora, o canal é só um aviso */
      }
    };

    socket.onerror = () => socket?.close();

    socket.onclose = () => {
      pararPing();
      if (encerrado) return;
      const espera = ESPERAS[Math.min(tentativa, ESPERAS.length - 1)];
      tentativa += 1;
      reconexao = window.setTimeout(abrir, espera);
    };
  };

  abrir();

  return () => {
    encerrado = true;
    window.clearTimeout(reconexao);
    pararPing();
    socket?.close();
  };
}

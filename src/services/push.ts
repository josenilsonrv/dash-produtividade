// 🔄 [INÍCIO: SERVIÇO - PUSH]
/**
 * Inscrição do DISPOSITIVO para Web Push (lembretes das metas).
 *
 * O backend guarda o `endpoint` + chaves e envia as mensagens quando a meta muda de situação
 * (atenção/atraso/conclusão). A chave VAPID vem do SERVIDOR (`GET /api/push/key`), nunca de uma
 * variável `VITE_*`: trocar o par no servidor não exige novo build do site.
 *
 * Sem Push API (navegador antigo, HTTP fora de localhost) ou com permissão bloqueada, a tela mostra
 * o motivo e o app continua funcionando — os avisos ficam só na central.
 */
import { api } from './api.ts';

/** Situação da inscrição neste dispositivo. */
export type EstadoDoPush = 'indisponivel' | 'bloqueado' | 'ativo' | 'inativo';

/** Resultado do envio (teste e lembretes) — o mesmo contador do backend. */
export interface ResultadoDoPush {
  ok?: boolean;
  sent: number;
  failed: number;
  removed: number;
  skipped: number;
  subscriptions: number;
}

// 🔄 [INÍCIO: SERVIÇO - PUSH - DISPONIVEL]
/** Web Push exige contexto seguro (HTTPS/localhost) e o service worker registrado. */
export function pushSuportado(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    typeof window !== 'undefined' &&
    'PushManager' in window &&
    typeof Notification !== 'undefined'
  );
}

/** Chave VAPID pública (base64url) -> bytes que o `subscribe` exige. */
export function urlBase64ToUint8Array(base64: string) {
  const preenchimento = '='.repeat((4 - (base64.length % 4)) % 4);
  const normalizado = (base64 + preenchimento).replace(/-/g, '+').replace(/_/g, '/');
  const bruto = atob(normalizado);
  const bytes = new Uint8Array(bruto.length);
  for (let indice = 0; indice < bruto.length; indice += 1) {
    bytes[indice] = bruto.charCodeAt(indice);
  }
  return bytes;
}
// 🔄 [FIM: SERVIÇO - PUSH - DISPONIVEL]

// 🔄 [INÍCIO: SERVIÇO - PUSH - ESTADO]
/** `ativo` só quando ESTE navegador já tem uma inscrição válida. */
export async function estadoDoPush(): Promise<EstadoDoPush> {
  if (!pushSuportado()) return 'indisponivel';
  if (Notification.permission === 'denied') return 'bloqueado';
  const registro = await navigator.serviceWorker.ready;
  const assinatura = await registro.pushManager.getSubscription();
  return assinatura ? 'ativo' : 'inativo';
}
// 🔄 [FIM: SERVIÇO - PUSH - ESTADO]

// 🔄 [INÍCIO: SERVIÇO - PUSH - ATIVAR]
/**
 * Pede a permissão, inscreve o navegador com a chave VAPID do servidor e guarda a inscrição.
 *
 * Inscrever de novo um dispositivo que já tinha inscrição REAPROVEITA a assinatura existente
 * (o servidor faz upsert pelo `endpoint`) — sem duplicar o envio.
 */
export async function ativarPush(): Promise<EstadoDoPush> {
  if (!pushSuportado()) return 'indisponivel';
  const permissao = await Notification.requestPermission();
  if (permissao !== 'granted') return permissao === 'denied' ? 'bloqueado' : 'inativo';

  const { publicKey } = await api.get<{ publicKey: string }>('/push/key');
  const registro = await navigator.serviceWorker.ready;
  const existente = await registro.pushManager.getSubscription();
  const assinatura =
    existente ??
    (await registro.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    }));

  const dados = assinatura.toJSON();
  await api.post('/push/subscriptions', {
    endpoint: dados.endpoint,
    keys: dados.keys,
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
  });
  return 'ativo';
}
// 🔄 [FIM: SERVIÇO - PUSH - ATIVAR]

// 🔄 [INÍCIO: SERVIÇO - PUSH - DESATIVAR]
/** Cancela a inscrição no navegador E remove do servidor (para de receber de verdade). */
export async function desativarPush(): Promise<EstadoDoPush> {
  if (!pushSuportado()) return 'indisponivel';
  const registro = await navigator.serviceWorker.ready;
  const assinatura = await registro.pushManager.getSubscription();
  if (assinatura) {
    const endpoint = assinatura.endpoint;
    await assinatura.unsubscribe();
    await api.delete(`/push/subscriptions?endpoint=${encodeURIComponent(endpoint)}`);
  }
  return 'inativo';
}
// 🔄 [FIM: SERVIÇO - PUSH - DESATIVAR]

// 🔄 [INÍCIO: SERVIÇO - PUSH - TESTE]
/** Envia uma notificação de teste para os dispositivos do usuário. */
export function enviarPushDeTeste(): Promise<ResultadoDoPush> {
  return api.post<ResultadoDoPush>('/push/test');
}
// 🔄 [FIM: SERVIÇO - PUSH - TESTE]
// 🔄 [FIM: SERVIÇO - PUSH]

// 🧪 [INÍCIO: TESTE - PUSH]
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ativarPush,
  desativarPush,
  estadoDoPush,
  pushSuportado,
  urlBase64ToUint8Array,
} from './push.ts';

/**
 * Inscrição do DISPOSITIVO para Web Push. Não há navegador real aqui: o teste trava o CONTRATO —
 * a chave VAPID vem do servidor, a assinatura é enviada com `endpoint`/`keys` e desligar cancela
 * no navegador E remove no servidor (senão o push continuaria chegando).
 */
const assinaturaFalsa = () => {
  const dados = {
    endpoint: 'https://push.example/ep1',
    keys: { p256dh: 'chave-p', auth: 'segredo-a' },
  };
  return {
    endpoint: dados.endpoint,
    toJSON: () => dados,
    unsubscribe: vi.fn(async () => true),
  };
};

function ambienteComSuporte() {
  const registro = {
    pushManager: {
      getSubscription: vi.fn(async () => null as unknown),
      subscribe: vi.fn(async (_opcoes: PushSubscriptionOptionsInit) => assinaturaFalsa()),
    },
  };
  vi.stubGlobal('navigator', {
    serviceWorker: { ready: Promise.resolve(registro) },
    userAgent: 'vitest',
  });
  vi.stubGlobal('window', { PushManager: function PushManager() {} });
  vi.stubGlobal('Notification', {
    permission: 'default',
    requestPermission: vi.fn(async () => 'granted'),
  });
  return registro;
}

function stubFetch() {
  const chamadas: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      chamadas.push({ url, init });
      if (String(url).includes('/push/key')) {
        return new Response(JSON.stringify({ publicKey: 'AQAB' }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 201 });
    }),
  );
  return chamadas;
}

describe('push - disponibilidade', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sem Push API o estado é indisponível', async () => {
    vi.stubGlobal('navigator', {});

    expect(pushSuportado()).toBe(false);
    expect(await estadoDoPush()).toBe('indisponivel');
  });

  it('converte a chave VAPID de base64url para bytes', () => {
    expect(Array.from(urlBase64ToUint8Array('AQAB'))).toEqual([1, 0, 1]);
    expect(Array.from(urlBase64ToUint8Array('-_8'))).toEqual([0xfb, 0xff]);
  });
});

describe('push - inscrição do dispositivo', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('ativarPush usa a chave do SERVIDOR e envia endpoint + chaves', async () => {
    const registro = ambienteComSuporte();
    const chamadas = stubFetch();

    expect(await ativarPush()).toBe('ativo');

    expect(chamadas[0].url).toContain('/push/key');
    const subscribe = registro.pushManager.subscribe;
    expect(subscribe).toHaveBeenCalledTimes(1);
    const opcoes = subscribe.mock.calls[0][0];
    expect(opcoes.userVisibleOnly).toBe(true);
    expect(Array.from(opcoes.applicationServerKey as Uint8Array)).toEqual([1, 0, 1]);

    const envio = chamadas.find((chamada) => chamada.url.includes('/push/subscriptions'));
    expect(envio?.init.method).toBe('POST');
    expect(JSON.parse(String(envio?.init.body))).toEqual({
      endpoint: 'https://push.example/ep1',
      keys: { p256dh: 'chave-p', auth: 'segredo-a' },
      userAgent: 'vitest',
    });
  });

  it('com permissão bloqueada não inscreve e devolve "bloqueado"', async () => {
    ambienteComSuporte();
    stubFetch();
    (Notification as unknown as { requestPermission: () => Promise<string> }).requestPermission =
      async () => 'denied';

    expect(await ativarPush()).toBe('bloqueado');
  });

  it('desativarPush cancela no navegador e remove no servidor', async () => {
    const registro = ambienteComSuporte();
    const assinatura = assinaturaFalsa();
    registro.pushManager.getSubscription.mockResolvedValue(assinatura);
    const chamadas = stubFetch();

    expect(await estadoDoPush()).toBe('ativo');
    expect(await desativarPush()).toBe('inativo');

    expect(assinatura.unsubscribe).toHaveBeenCalledTimes(1);
    expect(chamadas[0].url).toContain('/push/subscriptions?endpoint=');
    expect(chamadas[0].url).toContain(encodeURIComponent('https://push.example/ep1'));
    expect(chamadas[0].init.method).toBe('DELETE');
  });
});
// 🧪 [FIM: TESTE - PUSH]

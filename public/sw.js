// 🚀 [INÍCIO: BUILD - SW]
/* Service worker do FINCONTROL.
 *
 * Existe para o app ser INSTALÁVEL: o Chrome exige um service worker com handler de
 * `fetch` para oferecer a instalação como aplicativo. Ele NÃO guarda cache nenhum de
 * propósito — assim nunca serve uma versão antiga do app depois de um deploy.
 * (Se um dia quisermos funcionamento offline de verdade, o lugar de cachear é aqui,
 * e aí é preciso versionar o cache e limpá-lo no `activate`.)
 */
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', () => {
  /* Sem `respondWith`: o navegador resolve a requisição normalmente. */
});

// 🚀 [INÍCIO: BUILD - SW - PUSH]
/*
 * WEB PUSH dos lembretes das metas.
 *
 * O backend envia `{ title, body, tag, url, type }`; aqui a mensagem vira notificação do sistema.
 * `tag` igual SUBSTITUI a notificação anterior (o mesmo lembrete não se acumula na gaveta).
 * O clique foca uma janela já aberta do app ou abre uma nova — o app é uma SPA, então a URL é `/`.
 */
self.addEventListener('push', (event) => {
  let dados = { title: 'FINCONTROL', body: 'Novo aviso.', url: '/', tag: 'fincontrol' };
  try {
    dados = { ...dados, ...(event.data ? event.data.json() : {}) };
  } catch (erro) {
    /* Corpo inesperado: mantém o aviso genérico em vez de perder a notificação. */
  }
  event.waitUntil(
    self.registration.showNotification(dados.title, {
      body: dados.body,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: dados.tag,
      data: { url: dados.url || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const destino =
    (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    (async () => {
      const clientes = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const cliente of clientes) {
        if (cliente.url.startsWith(self.location.origin)) {
          await cliente.focus();
          return;
        }
      }
      await self.clients.openWindow(destino);
    })(),
  );
});
// 🚀 [FIM: BUILD - SW - PUSH]
// 🚀 [FIM: BUILD - SW]

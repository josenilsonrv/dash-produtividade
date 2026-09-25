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
// 🚀 [FIM: BUILD - SW]

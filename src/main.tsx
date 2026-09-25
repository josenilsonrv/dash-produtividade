// 🚀 [INÍCIO: APP - MAIN]
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

const container = document.getElementById('app');
if (!container) {
  throw new Error('Não foi possível encontrar o contêiner #app no DOM.');
}

createRoot(container).render(<App />);

/*
 * Registra o service worker que torna o app instalável ("Adicionar à Tela de Início").
 * Ele não guarda cache (ver `public/sw.js`), então não há risco de servir versão antiga.
 *
 * Observação: o navegador só registra service worker em contexto seguro — HTTPS ou
 * localhost. Testar pelo celular num IP da rede local (http://192.168.x.x) NÃO habilita
 * a instalação; nesse caso use um túnel HTTPS ou um build publicado.
 */
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((error: unknown) => {
      console.error('[FinControl] falha ao registrar o service worker:', error);
    });
  });
}
// 🚀 [FIM: APP - MAIN]

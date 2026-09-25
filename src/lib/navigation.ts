// ⚙️ [INÍCIO: LIB - NAVIGATION]
/**
 * Navegação entre telas por EVENTO.
 *
 * O app não tem router: a tela atual é um `useState` dentro do `MainLayout` (ver docs/frontend.md).
 * Isso funciona para o menu, mas deixava as TELAS sem como pedir navegação — foi assim que o botão
 * "Ver todas" do Dashboard ficou inerte (a auditoria `botoesAudit` reprova botão sem intenção).
 *
 * Este módulo é a ponte mínima: a tela publica o id de destino e o shell escuta. Sem dependência
 * nova e sem virar rota — a decisão de "qual tela mostrar" continua sendo do `MainLayout`.
 */
export const NAVEGACAO_EVENTO = 'fincontrol:navegar';

/** Publica o pedido de navegação (no-op no SSR, onde não existe `window`). */
// ⚙️ [INÍCIO: LIB - NAVIGATION - NAVEGAR PARA]
export function navegarPara(pagina: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<string>(NAVEGACAO_EVENTO, { detail: pagina }));
}

/** Escuta pedidos de navegação. Devolve a função que cancela a inscrição. */
// ⚙️ [FIM: LIB - NAVIGATION - NAVEGAR PARA]
// ⚙️ [INÍCIO: LIB - NAVIGATION - ASSINAR NAVEGACAO]
export function assinarNavegacao(handler: (pagina: string) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const ouvinte = (evento: Event) => handler((evento as CustomEvent<string>).detail);
  window.addEventListener(NAVEGACAO_EVENTO, ouvinte);
  return () => window.removeEventListener(NAVEGACAO_EVENTO, ouvinte);
}
// ⚙️ [FIM: LIB - NAVIGATION - ASSINAR NAVEGACAO]
// ⚙️ [FIM: LIB - NAVIGATION]

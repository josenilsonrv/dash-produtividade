// 🔄 [INÍCIO: HOOK - USEEEMVISTA]
import { useEffect, useRef, useState } from 'react';

/**
 * `useEmVista` — devolve um `ref` e um booleano que diz se o elemento está na VIEWPORT.
 *
 * É o GATILHO de rolagem do §6: usado para (a) scroll infinito (carregar a próxima fatia quando a
 * sentinela no fim da lista aparece) e (b) adiar cards/agregações abaixo da dobra (`habilitado` do
 * `useConsultaFatiada`). ROLAGEM NUNCA "resolve" agregado — só decide QUANDO carregar.
 *
 * SSR-safe: sem `IntersectionObserver` (SSR/smoke) o hook fica inerte (`emVista` continua `false`),
 * sem lançar. `once` (padrão `true`) faz o booleano ficar `true` após a 1ª interseção (cards);
 * `once: false` reflete a visão atual (sentinela de scroll infinito).
 */
// 🔄 [INÍCIO: HOOK - USEEEMVISTA - OPCOES]
export interface EmVistaOpcoes {
  /** `true` = vira `true` e não volta (padrão). `false` = acompanha a viewport (scroll infinito). */
  once?: boolean;
  /** Margem extra ao redor da viewport (ex.: `200px` para pré-carregar antes de encostar). */
  rootMargin?: string;
  threshold?: number;
}
// 🔄 [FIM: HOOK - USEEEMVISTA - OPCOES]
// 🔄 [INÍCIO: HOOK - USEEEMVISTA - USE EM VISTA]
export function useEmVista<T extends Element = HTMLDivElement>(
  opcoes: EmVistaOpcoes = {},
): { ref: React.RefObject<T | null>; emVista: boolean } {
  const { once = true, rootMargin = '0px', threshold = 0 } = opcoes;
  const ref = useRef<T | null>(null);
  const [emVista, setEmVista] = useState(false);

  useEffect(() => {
    const elemento = ref.current;
    if (!elemento || typeof IntersectionObserver === 'undefined') return;

    const observador = new IntersectionObserver(
      (entradas) => {
        const visivel = entradas.some((entrada) => entrada.isIntersecting);
        setEmVista((anterior) => (once ? anterior || visivel : visivel));
        if (visivel && once) observador.disconnect();
      },
      { rootMargin, threshold },
    );
    observador.observe(elemento);
    return () => observador.disconnect();
  }, [once, rootMargin, threshold]);

  return { ref, emVista };
}
// 🔄 [FIM: HOOK - USEEEMVISTA - USE EM VISTA]
// 🔄 [FIM: HOOK - USEEEMVISTA]

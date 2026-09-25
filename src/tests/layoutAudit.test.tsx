// 🧪 [INÍCIO: TESTE - LAYOUTAUDIT]
import { renderToString } from 'react-dom/server';
import type { ComponentType } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { AppProvider } from '../context/AppContext.tsx';
import { AuthProvider } from '../context/AuthContext.tsx';
import { TELAS } from './telas.ts';

/**
 * AUDITORIA DE LAYOUT/ESTRUTURA (SSR) - roda nas 33 telas.
 *
 * Renderiza a tela de verdade (mesma cadeia `AuthProvider > AppProvider > Tela` do app e do
 * smoke) e falha quando algo "sai esquisito": texto quebrado (NaN/undefined/[object Object] /
 * Infinity), tela em branco, `id` duplicado, `<img>` sem `alt` e os AVISOS que o React emite
 * quando o layout esta errado (lista sem `key`, elemento aninhado de forma invalida como
 * `<button>` dentro de `<button>`, prop invalida indo para o DOM).
 *
 * Por que capturar `console.error` e um jeito confiavel: o React avisa exatamente os defeitos de
 * estrutura que, sem navegador, nao dariam para medir - e uma nova implementacao que os
 * introduza reprova aqui automaticamente.
 */
const AVISOS_DE_LAYOUT: { padrao: RegExp; oQueE: string }[] = [
  { padrao: /unique "key"/i, oQueE: 'lista sem key (nos nao reaproveitados / lista reordenando sozinha)' },
  { padrao: /validateDOMNesting/i, oQueE: 'elemento aninhado de formainvalida' },
  { padrao: /cannot appear as a descendant/i, oQueE: 'elemento aninhado de forma invalida' },
  { padrao: /Received .NaN./i, oQueE: 'atributo recebeu NaN' },
  { padrao: /Invalid DOM property/i, oQueE: 'propriedade DOM invalida' },
  { padrao: /does not recognize the .* prop on a DOM element/i, oQueE: 'prop nao reconhecida indo para o DOM' },
];

/** Marcas de dado quebrado que o usuario veria literalmente na tela. */
const MARCAS_QUEBRADAS = ['NaN', 'undefined', '[object Object]', 'Infinity'];

// 🧪 [INÍCIO: TESTE - RENDER]
interface Render {
  html: string;
  avisos: string[];
}
// 🧪 [FIM: TESTE - RENDER]

// 🧪 [INÍCIO: TESTE - RENDERIZAR]
function renderizar(Tela: ComponentType): Render {
  const avisos: string[] = [];
  const espiao = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    avisos.push(args.map((arg) => (typeof arg === 'string' ? arg : String(arg))).join(' '));
  });
  let html = '';
  try {
    html = renderToString(
      <AuthProvider>
        <AppProvider>
          <Tela />
        </AppProvider>
      </AuthProvider>,
    );
  } finally {
    espiao.mockRestore();
  }
  return { html, avisos };
}

/** Texto visivel (tags removidas): e onde um NaN/undefined apareceria para o usuario. */
const textoVisivel = (html: string): string => html.replace(/<[^>]*>/g, ' ');
// 🧪 [FIM: TESTE - RENDERIZAR]

// 🧪 [INÍCIO: TESTE - AUDITORIA DE LAYOUT ESTRUTURA DAS TELAS S S ]
describe('auditoria de layout - estrutura das telas (SSR)', () => {
  it('o ambiente e SSR (as telas renderizam direto, sem esperar o backend)', () => {
    expect(import.meta.env.SSR).toBe(true);
  });

  for (const [nome, Tela] of Object.entries(TELAS)) {
    it(`"${nome}": renderiza de verdade, sem aviso de layout e sem texto quebrado`, () => {
      const { html, avisos } = renderizar(Tela);

      expect(html.length, `"${nome}" renderizou vazio (tela em branco)`).toBeGreaterThan(200);

      const problemas = AVISOS_DE_LAYOUT.filter(({ padrao }) =>
        avisos.some((aviso) => padrao.test(aviso)),
      ).map(({ oQueE }) => oQueE);
      expect(problemas, `"${nome}": ${problemas.join('; ')}`).toEqual([]);

      const texto = textoVisivel(html);
      const quebrados = MARCAS_QUEBRADAS.filter((marca) => texto.includes(marca));
      expect(quebrados, `"${nome}" mostra "${quebrados.join(`, "`)}" na tela`).toEqual([]);
    });
  }
});
// 🧪 [FIM: TESTE - AUDITORIA DE LAYOUT ESTRUTURA DAS TELAS S S ]

// 🧪 [INÍCIO: TESTE - AUDITORIA DE LAYOUT INVARIANTES DE H T M L T]
describe('auditoria de layout - invariantes de HTML (todas as telas)', () => {
  for (const [nome, Tela] of Object.entries(TELAS)) {
    it(`"${nome}": sem id duplicado e sem <img> sem alt`, () => {
      const { html } = renderizar(Tela);

      const ids = Array.from(html.matchAll(/\sid="([^"]+)"/g)).map((m) => m[1]);
      const duplicados = ids.filter((id, indice) => ids.indexOf(id) !== indice);
      expect(duplicados, `"${nome}" tem id duplicado: ${[...new Set(duplicados)].join(', ')}`).toEqual([]);

      const imagensSemAlt = Array.from(html.matchAll(/<img\b[^>]*>/g))
        .map((m) => m[0])
        .filter((tag) => !/\balt=/.test(tag));
      expect(imagensSemAlt, `"${nome}" tem <img> sem alt`).toEqual([]);
    });
  }
});
// 🧪 [FIM: TESTE - AUDITORIA DE LAYOUT INVARIANTES DE H T M L T]
// 🧪 [FIM: TESTE - LAYOUTAUDIT]

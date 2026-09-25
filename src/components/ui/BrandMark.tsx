// 🎨 [INÍCIO: COMPONENTE - BRANDMARK]
import React, { useId } from 'react';

// 🎨 [INÍCIO: COMPONENTE - BRANDMARK - BRAND MARK PROPS]
export interface BrandMarkProps {
  /** Classes de tamanho/arredondamento do quadrado (ex.: `w-10 h-10`). */
  className?: string;
  /** Rótulo acessível; sem ele a marca é decorativa (o texto ao lado já diz o nome). */
  title?: string;
}

/**
 * Marca do FINCONTROL.
 *
 * Mesma geometria de `public/favicon.svg` (e de `scripts/generate-icons.py`): o "F" em
 * retângulos sobre o gradiente da marca.
 *
 * Por que existe: cada tela desenhava a marca com a letra **"F" como texto** dentro de um
 * quadrado. Isso dependia da fonte do sistema, ficava cortado em tamanhos pequenos e não
 * batia com o ícone instalado/favicon — no celular a marca "não aparecia direito". Agora
 * favicon, ícone do app e telas usam o MESMO desenho.
 */
// 🎨 [FIM: COMPONENTE - BRANDMARK - BRAND MARK PROPS]
// 🎨 [INÍCIO: COMPONENTE - BRANDMARK - BRAND MARK]
export const BrandMark: React.FC<BrandMarkProps> = ({ className = 'w-10 h-10', title }) => {
  // `useId` evita dois `id` iguais quando a marca aparece na mesma página (login + topo).
  const gradiente = `marca-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;

  return (
    <svg
      viewBox="0 0 512 512"
      className={`${className} shrink-0`}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      <defs>
        <linearGradient id={gradiente} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#6366f1" />
          <stop offset="1" stopColor="#8b5cf6" />
        </linearGradient>
      </defs>
      <rect width="512" height="512" rx="112" fill={`url(#${gradiente})`} />
      <g fill="#ffffff">
        <rect x="170" y="106" width="58" height="300" />
        <rect x="170" y="106" width="172" height="58" />
        <rect x="170" y="227" width="128" height="58" />
      </g>
    </svg>
  );
};
// 🎨 [FIM: COMPONENTE - BRANDMARK - BRAND MARK]
// 🎨 [FIM: COMPONENTE - BRANDMARK]

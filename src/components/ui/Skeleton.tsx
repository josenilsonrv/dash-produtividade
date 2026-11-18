// 🎨 [INÍCIO: COMPONENTE - SKELETON]
/**
 * Bloco de ESPERA (esqueleto).
 *
 * A tela mostra a FORMA do conteúdo enquanto a resposta não chega, em vez de um vazio que parece
 * "nada para fazer" ou "travou". É puramente visual: fica fora da árvore de acessibilidade
 * (`aria-hidden`), porque quem espera é anunciado pelo texto que acompanha (ex.: "Carregando a
 * conciliação…").
 */
// 🎨 [INÍCIO: COMPONENTE - SKELETON - SKELETON PROPS]
export interface SkeletonProps {
  /** Classes de largura/altura (ex.: `w-24`, `w-full`). */
  className?: string;
  /** Quantas linhas empilhar (mínimo 1). */
  linhas?: number;
}
// 🎨 [FIM: COMPONENTE - SKELETON - SKELETON PROPS]

// 🎨 [INÍCIO: COMPONENTE - SKELETON - SKELETON]
export const Skeleton: React.FC<SkeletonProps> = ({ className = 'w-full', linhas = 1 }) => (
  <div className="space-y-2" aria-hidden="true">
    {Array.from({ length: Math.max(1, linhas) }, (_, indice) => (
      <div
        key={indice}
        className={`h-3 rounded-full bg-gray-200/80 dark:bg-gray-700/60 animate-pulse ${className}`}
      />
    ))}
  </div>
);
// 🎨 [FIM: COMPONENTE - SKELETON - SKELETON]
// 🎨 [FIM: COMPONENTE - SKELETON]
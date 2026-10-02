// 🧪 [INÍCIO: TESTE - USEEEMVISTA]
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { useEmVista } from '../hooks/useEmVista.ts';

/**
 * O hook de rolagem (§6) tem de ser INERTE no SSR/smoke (sem `IntersectionObserver`): o render não
 * pode lançar nem imprimir lixo. Sem a viewport, `emVista` fica `false` (nada carrega "no vácuo").
 */
// 🧪 [INÍCIO: TESTE - USEEEMVISTA - SSR]
const Demonstracao: React.FC = () => {
  const { ref, emVista } = useEmVista<HTMLDivElement>({ once: false, rootMargin: '200px' });
  return <div ref={ref}>{emVista ? 'visto' : 'fora'}</div>;
};

describe('useEmVista', () => {
  it('no SSR (sem IntersectionObserver) fica inerte e não lança', () => {
    const html = renderToString(<Demonstracao />);
    expect(html).toContain('fora');
    expect(html).not.toContain('NaN');
  });
});
// 🧪 [FIM: TESTE - USEEEMVISTA - SSR]
// 🧪 [FIM: TESTE - USEEEMVISTA]

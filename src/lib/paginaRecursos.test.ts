// 🧪 [INÍCIO: TESTE - PAGINARECURSOS]
import { describe, expect, it } from 'vitest';
import { RECURSOS_DA_PAGINA } from './paginaRecursos.ts';

/**
 * Trava a cobertura do T3: TODA tela do `switch` do MainLayout precisa ter uma entrada no mapa.
 * Esquecer uma tela ao adicionar uma nova deixaria as coleções dela sem hidratar (tela vazia em
 * silêncio) — exatamente o que o carregamento sob demanda quer evitar.
 *
 * O fonte do MainLayout é lido como TEXTO (`?raw` do Vite) — mesmo padrão das outras travas que
 * comparam arquivo cru, e sem depender de tipos do Node.
 */
// 🧪 [INÍCIO: TESTE - PAGINARECURSOS - PAGINAS DO MAINLAYOUT]
const FONTE_MAINLAYOUT = import.meta.glob('../components/layout/MainLayout.tsx', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

function paginasDoMainLayout(): string[] {
  const texto = Object.values(FONTE_MAINLAYOUT)[0] ?? '';
  const ids = new Set<string>();
  // `case 'dashboard': return <...>` — só as telas (o `default` não tem aspas).
  for (const match of texto.matchAll(/case '([a-zA-Z]+)':/g)) ids.add(match[1]);
  return [...ids];
}
// 🧪 [FIM: TESTE - PAGINARECURSOS - PAGINAS DO MAINLAYOUT]

describe('paginaRecursos (T3)', () => {
  it('cobre TODAS as telas do switch do MainLayout', () => {
    const telas = paginasDoMainLayout();
    expect(telas.length).toBeGreaterThan(20);
    const faltando = telas.filter((id) => !(id in RECURSOS_DA_PAGINA));
    expect(faltando, `telas sem mapa de recursos: ${faltando.join(', ')}`).toEqual([]);
  });

  it('não mapeia ids que não são telas do switch', () => {
    const telas = new Set(paginasDoMainLayout());
    const orfaos = Object.keys(RECURSOS_DA_PAGINA).filter((id) => !telas.has(id));
    expect(orfaos, `páginas no mapa que não existem no switch: ${orfaos.join(', ')}`).toEqual([]);
  });

  it('só lista nomes de recurso não vazios', () => {
    for (const [pagina, recursos] of Object.entries(RECURSOS_DA_PAGINA)) {
      expect(recursos.length, `${pagina} sem recursos`).toBeGreaterThan(0);
      expect(recursos.every((recurso) => typeof recurso === 'string' && recurso.length > 0)).toBe(true);
    }
  });

  /*
   * TELAS MIGRADAS PARA FATIA (§3): as telas de volume leem `transactions` por FATIA
   * (`useConsultaFatiada`, por período/limit) e NÃO podem continuar declarando a coleção inteira em
   * `RECURSOS_DA_PAGINA` — senão o `MainLayout` volta a hidratar o histórico todo ao abrir a tela.
   * Cada tela migrada entra nesta lista; é a trava que prova o aceite da Etapa 1.
   */
  it('telas migradas para FATIA não hidratam a coleção de transactions inteira', () => {
    const migradas = ['transactions', 'statement', 'reconciliation', 'revenues', 'receivables', 'profitDistribution', 'cards', 'expenses', 'costs', 'fixedExpenses', 'variableExpenses', 'installments', 'dre', 'costCenters', 'accounts', 'patrimony', 'inventory', 'proLabore', 'taxPlanning', 'recurring', 'assistant', 'dashboard', 'import', 'budget', 'reports'];
    for (const pagina of migradas) {
      expect(RECURSOS_DA_PAGINA[pagina], `${pagina} sem mapa`).toBeDefined();
      expect(
        RECURSOS_DA_PAGINA[pagina].includes('transactions'),
        `${pagina} ainda hidrata transactions inteira`,
      ).toBe(false);
    }
  });
});
// 🧪 [FIM: TESTE - PAGINARECURSOS]


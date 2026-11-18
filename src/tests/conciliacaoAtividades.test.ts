// 🧪 [INÍCIO: TESTE - CONCILIACAOATIVIDADES]
import { describe, expect, it } from 'vitest';

/**
 * A FAIXA GLOBAL (etapa D do carregamento): o usuário precisa saber O QUE está acontecendo.
 *
 * O defeito guardado aqui: no item a item só o botão daquela linha desabilitava — sem spinner, sem
 * faixa, sem progresso. A faixa (`SyncBanner`) já existia e era usada só nas ações em LOTE; agora a
 * carga da fila e a ação unitária publicam atividade com nome próprio.
 */
const PAGE = (): string => {
  const arquivos = import.meta.glob('../pages/**/*.tsx', {
    query: '?raw',
    import: 'default',
    eager: true,
  }) as Record<string, string>;
  return arquivos['../pages/ReconciliationPage.tsx'] ?? '';
};

// 🧪 [INÍCIO: TESTE - CONCILIACAO ATIVIDADES]
describe('Conciliação — atividades na faixa global', () => {
  it('a carga da fila publica "Carregando a conciliação"', () => {
    const pagina = PAGE();
    expect(pagina).toContain("comAtividade('conciliacao-fila', 'Carregando a conciliação'");
  });

  it('a ação unitária publica "Conciliando o lançamento"', () => {
    const pagina = PAGE();
    expect(pagina).toContain("comAtividade('conciliacao-item', 'Conciliando o lançamento'");
  });

  it('o LOTE mantém a atividade própria (com a contagem no rótulo)', () => {
    const pagina = PAGE();
    expect(pagina).toContain("comAtividade('conciliacao-em-lote'");
    expect(pagina).toContain('${ids.length} lançamento(s)');
  });

  it('os três caminhos usam IDs distintos (não se sobrescrevem na faixa)', () => {
    const pagina = PAGE();
    const ids = new Set(
      [...pagina.matchAll(/comAtividade\('([^']+)'/g)].map((achado) => achado[1]),
    );
    expect(ids.has('conciliacao-fila')).toBe(true);
    expect(ids.has('conciliacao-item')).toBe(true);
    expect(ids.has('conciliacao-em-lote')).toBe(true);
    expect(pagina).toContain("import { comAtividade } from '../services/collection.ts'");
  });
});
// 🧪 [FIM: TESTE - CONCILIACAO ATIVIDADES]
// 🧪 [FIM: TESTE - CONCILIACAOATIVIDADES]
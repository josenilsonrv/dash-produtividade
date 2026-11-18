// 🧪 [INÍCIO: TESTE - CONCILIACAO ORGANIZACAO]
import { describe, expect, it } from 'vitest';

/**
 * ETAPA 4: a lista organizada — linha com tipo/conta (etiquetas), valor assinado, contagem por
 * bloco, ordenação e mensagens de vazio que distinguem "sem nada" de "nada com esses filtros".
 */
const PAGINAS = import.meta.glob('../pages/*.tsx', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const pagina = PAGINAS['../pages/ReconciliationPage.tsx'] ?? '';

describe('Conciliação — lista organizada', () => {
  it('cada linha mostra o TIPO e a CONTA, com valor assinado', () => {
    expect(pagina).toContain('EtiquetasDoItem');
    expect(pagina).toContain('rotuloDoTipo');
    expect(pagina).toContain('textoDoValor');
    expect(pagina).toContain('classeDoValor');
  });

  it('o cabeçalho de cada bloco mostra a contagem (filtrada x total)', () => {
    expect(pagina).toContain('tituloComContagem');
    for (const etapa of ['triagem', 'receita', 'transferencia', 'categoria', 'concluido']) {
      expect(pagina).toContain(`tituloComContagem('${etapa}')`);
    }
  });

  it('a ordem da janela é escolhida na tela', () => {
    expect(pagina).toContain('ordenarItens');
    expect(pagina).toContain('Mais antigas');
    expect(pagina).toContain('Maior valor');
    expect(pagina).toContain('Menor valor');
  });

  it('o vazio diferencia filtro de fila realmente vazia', () => {
    expect(pagina).toContain('Nenhum lançamento com os filtros');
    expect(pagina).toContain('Nenhuma receita com os filtros aplicados');
    expect(pagina).toContain('Nenhuma transferência com os filtros aplicados');
  });
});
// 🧪 [FIM: TESTE - CONCILIACAO ORGANIZACAO]
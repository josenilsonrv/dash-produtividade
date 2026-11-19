// 🧪 [INÍCIO: TESTE - CONCILIACAO ORGANIZACAO]
import { describe, expect, it } from 'vitest';

/**
 * A lista organizada: linha com tipo/conta (etiquetas), valor assinado, contagem no card, ordem
 * escolhida na tela e mensagens de vazio que distinguem “sem nada” de “nada com esses filtros”.
 *
 * Depois da unificação (§44) existe UM card — a Triagem — e o histórico de concluídos é uma ABA.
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
    expect(pagina).toContain('textoDoValor(item, formatCurrency)');
    expect(pagina).toContain('classeDoValor(item)');
    expect(pagina).not.toContain('formatCurrency(item.amount)');
  });

  it('o cabeçalho do card mostra a contagem (filtrada x total)', () => {
    expect(pagina).toContain('Triagem (');
    expect(pagina).toContain('totalDaSituacao');
    expect(pagina).toContain('totalGeralDaSituacao');
  });

  it('as abas separam Pendentes, Concluídos e Todas', () => {
    expect(pagina).toContain("value: 'pendentes'");
    expect(pagina).toContain("value: 'concluido'");
    expect(pagina).toContain("value: 'todas'");
    expect(pagina).toContain('Pendentes');
    expect(pagina).toContain('Concluídos');
  });

  it('a ordem da janela é escolhida na tela', () => {
    expect(pagina).toContain('ordenarItens');
    expect(pagina).toContain('Mais antigas');
    expect(pagina).toContain('Maior valor');
    expect(pagina).toContain('Menor valor');
  });

  it('o vazio diferencia filtro de fila realmente vazia', () => {
    expect(pagina).toContain('Nenhum lançamento com os filtros');
    expect(pagina).toContain('Nada para conciliar');
    expect(pagina).toContain('Nenhum lançamento concluído');
  });

  it('o histórico de concluídos respeita a janela de dias do servidor', () => {
    expect(pagina).toContain('diasConcluidos');
    expect(pagina).toContain('Mostrando os últimos');
  });
});
// 🧪 [FIM: TESTE - CONCILIACAO ORGANIZACAO]
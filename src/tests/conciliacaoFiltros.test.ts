// 🧪 [INÍCIO: TESTE - CONCILIACAO FILTROS]
import { describe, expect, it } from 'vitest';

/**
 * ETAPA 2: a fila tem filtros de termo/nome, período, conta, tipo, faixa de valor, etapa e ordem.
 * A régua é a do SERVIDOR (o termo reusa a busca de Transações) e a tela mostra a contagem
 * filtrada sem esconder o total ("X de Y").
 */
const ARQUIVOS = import.meta.glob('../{pages,services}/*.ts*', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const pagina = ARQUIVOS['../pages/ReconciliationPage.tsx'] ?? '';
const servico = ARQUIVOS['../services/conciliation.ts'] ?? '';

describe('Conciliação — filtros da fila', () => {
  it('a tela oferece termo/nome, período, conta, tipo, faixa, etapa e ordem', () => {
    expect(pagina).toContain('Buscar por termo (nome/descrição)');
    expect(pagina).toContain('Data inicial');
    expect(pagina).toContain('Data final');
    // `type="date"` ignora placeholder: o hint vai em rótulo VISÍVEL (De/Até) + title descritivo.
    expect(pagina).toContain('Data inicial (a partir de)');
    expect(pagina).toContain('Data final (até)');
    expect(pagina).toContain('min={filtros.de || undefined}');
    expect(pagina).toContain('max={filtros.ate || undefined}');
    expect(pagina).toContain('Todas as contas');
    expect(pagina).toContain('Todos os tipos');
    expect(pagina).toContain('Valor mínimo');
    expect(pagina).toContain('Valor máximo');
    // A ETAPA virou ABAS (o mesmo `SegmentedControl` das outras seções).
    expect(pagina).toContain("label: 'Todas'");
    expect(pagina).toContain('ROTULO_CURTO_DA_ETAPA');
    expect(pagina).toContain('Mais recentes');
  });

  it('usa a barra de filtros PADRÃO das outras seções (§44)', () => {
    expect(pagina).toContain('DataListPanel');
    expect(pagina).toContain('ListFilterBar');
    expect(pagina).toContain('FILTER_INPUT_CLASS');
    // O grid/estilo próprios saíram: um dono só para os campos.
    expect(pagina).not.toContain('CLASSE_FILTRO');
  });

  it('o termo vai para o SERVIDOR pela mesma régua da busca de Transações', () => {
    expect(pagina).toContain('filtrosAplicados');
    expect(servico).toContain('FiltrosDaConciliacao');
    expect(servico).toContain('filtrosParaParams');
    expect(servico).toContain('countsTotais');
  });

  it('dá para limpar e a tela mostra quantos filtros estão ativos', () => {
    expect(pagina).toContain('Limpar filtros');
    expect(pagina).toContain('filtro(s) ativo(s)');
    expect(pagina).toContain('tituloComContagem');
  });

  it('a etapa filtra os blocos sem perder o estado da fila', () => {
    expect(pagina).toContain('classeDoBloco');
    expect(pagina).toContain("classeDoBloco('triagem')");
    expect(pagina).toContain("classeDoBloco('concluido')");
  });
});
// 🧪 [FIM: TESTE - CONCILIACAO FILTROS]
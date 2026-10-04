// 🧪 [INÍCIO: TESTE - CONCILIACAONAOCATEGORIZADAS]
import { describe, expect, it } from 'vitest';

/**
 * Travas da seção "Não categorizadas" da Conciliação (§64/§45) — auditoria estática, como
 * `transacoesJanelaEFiltro`/`layoutMobile`.
 *
 * A régua "sem categoria" é do SERVIDOR (`?semCategoria=true`, idêntica à da tela de Transações), a
 * categorização passa pelo FLUXO ÚNICO (`mudancaEmLote` + `updateTransaction`, §50) e a opção
 * "tornar permanente" cria a REGRA (§45) pelo servidor. Tudo isso precisa continuar ligado.
 */
const ARQUIVOS = (): Record<string, string> => ({
  ...import.meta.glob('../pages/**/*.tsx', { query: '?raw', import: 'default', eager: true }),
});

const fonte = (caminho: string): string => ARQUIVOS()[caminho] ?? '';

// 🧪 [INÍCIO: TESTE - CONCILIACAO NAO CATEGORIZADAS]
describe('Conciliação — seção "Não categorizadas" (§64/§45)', () => {
  const pagina = (): string => fonte('../pages/ReconciliationPage.tsx');

  it('lê a fatia do servidor pela régua "sem categoria" (lista + contador)', () => {
    const texto = pagina();
    expect(texto).toContain("'transactions/count'");
    expect(texto).toContain('semCategoria: true');
    // A MESMA régua na lista e na contagem.
    expect(texto.match(/semCategoria: true/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    expect(texto).toContain('naoCategorizadasCount');
  });

  it('mostra a métrica e o card "Não categorizadas"', () => {
    const texto = pagina();
    expect(texto).toContain("label: 'Não categorizadas'");
    expect(texto).toContain('Não categorizadas (a verificar)');
  });

  it('categoriza cada linha pelo FLUXO ÚNICO (preserva os fatos §50)', () => {
    const texto = pagina();
    expect(texto).toContain('categorizarLinha');
    expect(texto).toContain('categoriasDoTipo');
    expect(texto).toContain('mudancaEmLote');
    expect(texto).toContain('updateTransaction');
    expect(texto).toContain("categorySource: 'manual'");
  });

  it('tem seleção em LOTE com "Aplicar categoria"', () => {
    const texto = pagina();
    expect(texto).toContain('applyBulkCategory');
    expect(texto).toContain('categoriasParaLote');
    expect(texto).toContain('selecionadas.includes(t.id)');
    expect(texto).toContain('Aplicar categoria');
  });

  it('oferece "Tornar permanente" (regra §45) por linha e no lote', () => {
    const texto = pagina();
    expect(texto).toContain('Tornar permanente');
    expect(texto).toContain('addCategoryRule');
    expect(texto).toContain('fetchRulePreview');
    expect(texto).toContain('fatorPreferencial');
    expect(texto).toContain('validarChaveDaRegra');
    expect(texto).toContain('textoDaChave');
  });

  it('o `<select>` de categoria por linha reseta após escolher (`value=""`)', () => {
    const texto = pagina();
    expect(texto).toContain('value=""');
    expect(texto).toContain('Categoria...');
    expect(texto).toContain('aria-label={`Categoria de ${t.description}`}');
  });
});
// 🧪 [FIM: TESTE - CONCILIACAO NAO CATEGORIZADAS]
// 🧪 [FIM: TESTE - CONCILIACAONAOCATEGORIZADAS]

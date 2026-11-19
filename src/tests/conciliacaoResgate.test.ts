// 🧪 [INÍCIO: TESTE - CONCILIACAO RESGATE E APLICACAO]
import { describe, expect, it } from 'vitest';

/**
 * RESGATE e APLICAÇÃO são TRANSFERÊNCIAS neutras (§44/§45): o dinheiro só muda de lugar — não entra
 * em receita nem em despesa. A diferença é a SEMÂNTICA (`transferKind`), que agora também é ENSINADA
 * pela regra permanente e, com as duas pontas na MESMA conta, deixa a movimentação NEUTRA.
 */
const ARQUIVOS = import.meta.glob('../{pages,lib,services,components}/**/*.ts*', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const pagina = ARQUIVOS['../pages/ReconciliationPage.tsx'] ?? '';
const modal = ARQUIVOS['../components/forms/ConciliationFormModal.tsx'] ?? '';
const lib = ARQUIVOS['../lib/conciliacao.ts'] ?? '';
const servico = ARQUIVOS['../services/conciliation.ts'] ?? '';

describe('Conciliação — Resgate/Aplicação e regra permanente', () => {
  it('a modal oferece Resgate e Aplicação além da transferência', () => {
    expect(modal).toContain('TIPOS_DA_TRIAGEM');
    expect(lib).toContain("valor: 'resgate'");
    expect(lib).toContain("valor: 'aplicacao'");
    expect(modal).toContain('Resgate');
    expect(modal).toContain('Aplicação');
    expect(modal).toContain('semanticaDoTipo');
  });

  it('as duas semânticas continuam `transfer` no servidor (neutras no resultado)', () => {
    expect(lib).toContain("tipo === 'resgate' || tipo === 'aplicacao'");
    expect(servico).toContain("transferKind?: TransferKind");
    expect(pagina).toContain('semanticaDoTipo');
  });

  it('permite as DUAS pontas na MESMA conta em Resgate/Aplicação e avisa que é NEUTRA', () => {
    expect(modal).toContain('Mesma conta nas duas pontas');
    expect(modal).toContain('movimentação NEUTRA');
    expect(modal).toContain('A regra mantém a movimentação NEUTRA');
  });

  it('a transferência COMUM com a mesma conta é bloqueada (vira receita, §47)', () => {
    expect(lib).toContain('problemaDaResolucao');
    expect(lib).toContain('Resgate ou Aplicação');
    expect(lib).toContain('transferência comum não é neutra');
    expect(modal).toContain('Para a MESMA conta, marque Resgate ou Aplicação');
  });

  it('a permanência ensina as pontas + a semântica e pode aplicar ao histórico', () => {
    expect(pagina).toContain('addCategoryRule');
    expect(pagina).toContain('transferKind: semanticaDoTipo');
    expect(pagina).toContain('applyNow: permanencia.aplicarAgora');
    expect(modal).toContain('Tornar permanente');
    expect(modal).toContain('Aplicar também aos lançamentos já existentes');
  });

  it('a etiqueta Resgate/Aplicação vem das tags do lançamento', () => {
    expect(lib).toContain("item.tags?.includes('resgate')");
    expect(lib).toContain("item.tags?.includes('aplicacao')");
  });
});
// 🧪 [FIM: TESTE - CONCILIACAO RESGATE E APLICACAO]
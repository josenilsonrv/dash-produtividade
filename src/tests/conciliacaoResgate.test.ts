// 🧪 [INÍCIO: TESTE - CONCILIACAO RESGATE E APLICACAO]
import { describe, expect, it } from 'vitest';

/**
 * RESGATE e APLICAÇÃO são TRANSFERÊNCIAS neutras (§44): o dinheiro só muda de conta — não entra
 * em receita nem em despesa. A diferença é a SEMÂNTICA (etiqueta) e a ponta que falta.
 *
 * Aqui também fica a trava da opção "Tornar permanente", que precisa estar VISÍVEL e aceitar a
 * descrição como chave quando a importação não trouxe contraparte.
 */
const PAGINAS = import.meta.glob('../pages/*.tsx', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const pagina = PAGINAS['../pages/ReconciliationPage.tsx'] ?? '';

describe('Conciliação — Resgate/Aplicação e regra permanente', () => {
  it('a triagem oferece Resgate e Aplicação além de transferência', () => {
    expect(pagina).toContain('triarSemantica');
    expect(pagina).toContain("triarSemantica(t, 'resgate'");
    expect(pagina).toContain("triarSemantica(t, 'aplicacao'");
    expect(pagina).toContain('transferKind');
    expect(pagina).toContain('Resgate');
    expect(pagina).toContain('Aplicação');
  });

  it('o LOTE tem rótulo próprio e a seleção não perde cliques rápidos', () => {
    expect(pagina).toContain('Resgate (lote)');
    expect(pagina).toContain('Aplicação (lote)');
    expect(pagina).toContain('Resgate (este)');
    expect(pagina).toContain('Aplicação (este)');
    expect(pagina).toContain('Ações para');
    expect(pagina).toContain('selecionado(s):');
    expect(pagina).toContain('setLista((atual) =>');
  });

  it('a etapa TRANSFERÊNCIA também marca Resgate/Aplicação (linha e lote)', () => {
    // A LINHA da etapa das pontas usa a MESMA escrita da Triagem (classify + transferKind),
    // levando junto as pontas já escolhidas nos seletores.
    expect(pagina).toContain("triarSemantica(t, 'resgate', false, pontasDoItem(t))");
    expect(pagina).toContain("triarSemantica(t, 'aplicacao', false, pontasDoItem(t))");
    // O LOTE da etapa das pontas tem handler próprio e manda transferKind no classify.
    expect(pagina).toContain('aplicarTransferenciaSemanticaLote');
    expect(pagina).toContain("aplicarTransferenciaSemanticaLote('resgate')");
    expect(pagina).toContain("aplicarTransferenciaSemanticaLote('aplicacao')");
    expect(pagina).toContain('transferKind: kind');
    // Os rótulos aparecem nas DUAS seções (Triagem e Transferência).
    expect((pagina.match(/Resgate \(lote\)/g) ?? []).length).toBeGreaterThanOrEqual(2);
    expect((pagina.match(/Aplicação \(lote\)/g) ?? []).length).toBeGreaterThanOrEqual(2);
  });

  it('as duas semânticas continuam sendo `transfer` (neutras no resultado)', () => {
    expect(pagina).toContain("classificarConciliacao(item.id, 'transfer', false, kind");
    expect(pagina).toContain("'transferencia'");
  });

  it('a etiqueta mostra Resgate/Aplicação e a outra ponta é investimento/pote', () => {
    expect(pagina).toContain("item.tags?.includes('resgate')");
    expect(pagina).toContain("item.tags?.includes('aplicacao')");
    expect(pagina).toContain('Resgate: escolha a conta do outro lado');
    expect(pagina).toContain('Aplicação: escolha a conta do outro lado');
  });

  it('a TRIAGEM também oferece Tornar permanente (regra de transferência)', () => {
    expect(pagina).toContain('permanentesTriagem');
    expect(pagina).toContain('lotePermanenteTriagem');
    expect(pagina).toContain('ensinarTransferencia');
    expect(pagina).toContain("type: 'transfer'");
    expect(pagina).toContain("categoryId: ''");
  });

  it('“Tornar permanente” fica visível e usa a descrição quando não há contraparte', () => {
    expect(pagina).toContain('Tornar permanente');
    expect(pagina).toContain('fatorDaRegra');
    expect(pagina).toContain("kind: 'unknown'");
    expect(pagina).toContain('ANTES de escolher a categoria');
  });
});
// 🧪 [FIM: TESTE - CONCILIACAO RESGATE E APLICACAO]
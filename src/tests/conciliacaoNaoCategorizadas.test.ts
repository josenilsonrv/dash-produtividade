// 🧪 [INÍCIO: TESTE - CONCILIACAONAOCATEGORIZADAS]
import { describe, expect, it } from 'vitest';

/**
 * Travas da Conciliação em CASCATA (§44) — auditoria estática, como
 * `transacoesJanelaEFiltro`/`layoutMobile`.
 *
 * A fila vem do SERVIDOR (`GET /api/conciliation/queue`), a escrita passa pelo FLUXO ÚNICO
 * (`classify`/`account`/`category`/`discard`/`resolve`, §50/§59) e a etapa de CATEGORIA mantém o
 * "Tornar permanente" (§45). Tudo isso precisa continuar ligado.
 */
const PAGE = (): string => {
  const arquivos = import.meta.glob('../pages/**/*.tsx', {
    query: '?raw',
    import: 'default',
    eager: true,
  }) as Record<string, string>;
  return arquivos['../pages/ReconciliationPage.tsx'] ?? '';
};

const SERVICO = (): string => {
  const arquivos = import.meta.glob('../services/**/*.ts', {
    query: '?raw',
    import: 'default',
    eager: true,
  }) as Record<string, string>;
  return arquivos['../services/conciliation.ts'] ?? '';
};

// 🧪 [INÍCIO: TESTE - CONCILIACAO EM CASCATA]
describe('Conciliação — cascata (§44)', () => {
  it('lê a fila do SERVIDOR (`conciliation/queue`)', () => {
    const pagina = PAGE();
    // A leitura passa pelo serviço (`carregarFila`, que chama `/conciliation/queue` com cache e
    // revalidação) — o nome antigo era `fetchFilaDaConciliacao` (etapa E do carregamento).
    expect(pagina).toContain('carregarFila');
    expect(SERVICO()).toContain('/conciliation/queue');
  });

  it('tem as 4 etapas da cascata + concluídos', () => {
    const pagina = PAGE();
    expect(pagina).toContain('BLOCO TRIAGEM');
    expect(pagina).toContain('BLOCO RECEITA');
    expect(pagina).toContain('BLOCO TRANSFERENCIA');
    expect(pagina).toContain('BLOCO CATEGORIA');
    expect(pagina).toContain('BLOCO CONCLUIDOS');
  });

  it('a TRIAGEM oferece os 3 tipos + sem categoria + descartar', () => {
    const pagina = PAGE();
    expect(pagina).toContain('classificarConciliacao');
    expect(pagina).toContain('descartarDaConciliacao');
    expect(pagina).toContain('É receita');
    expect(pagina).toContain('É transferência');
    expect(pagina).toContain('É despesa');
    expect(pagina).toContain('Sem categoria');
    expect(pagina).toContain('Descartar');
  });

  it('as DUPLICATAS entram na triagem (o par "já existe" + decidir)', () => {
    const pagina = PAGE();
    expect(pagina).toContain('PossivelCorrespondencia');
    expect(pagina).toContain('É duplicata');
    expect(pagina).toContain('Não é');
    expect(pagina).toContain('confirmPossibleItem');
    expect(pagina).toContain('dismissPossibleItem');
  });

  it('a etapa RECEITA usa a conta SUGERIDA (um clique para confirmar)', () => {
    const pagina = PAGE();
    expect(pagina).toContain('definirContaDaReceita');
    expect(pagina).toContain('contaSugerida');
    expect(pagina).toContain('Confirmar conta');
  });

  it('a etapa TRANSFERÊNCIA define as PONTAS e converte em saída/entrada real', () => {
    const pagina = PAGE();
    expect(pagina).toContain('resolverTransferencia');
    expect(pagina).toContain('origemId');
    expect(pagina).toContain('destinoId');
    expect(pagina).toContain('É saída real');
    expect(pagina).toContain('É entrada real');
  });

  it('a TRIAGEM conclui a transferência com as pontas na MESMA linha ("1 passo")', () => {
    const pagina = PAGE();
    expect(pagina).toContain('pontasCompletas');
    expect(pagina).toContain('Conciliar (1 passo)');
    expect(pagina).toContain('Só marcar transferência');
    expect(pagina).toContain('setPontasAbertas');
  });

  it('os CONCLUÍDOS vivem num bloco próprio, com animação', () => {
    const pagina = PAGE();
    expect(pagina).toContain('AnimatePresence');
    expect(pagina).toContain('motion');
    expect(pagina).toContain('BLOCO CONCLUIDOS');
  });

  it('tem seleção em LOTE na triagem, na conta, na transferência e na categoria', () => {
    const pagina = PAGE();
    expect(pagina).toContain('aplicarTriagemLote');
    expect(pagina).toContain('aplicarContaLote');
    expect(pagina).toContain('aplicarTransferenciaLote');
    expect(pagina).toContain('aplicarCategoriaLote');
  });
});
// 🧪 [FIM: TESTE - CONCILIACAO EM CASCATA]

// 🧪 [INÍCIO: TESTE - CONCILIACAO CATEGORIA]
describe('Conciliação — etapa CATEGORIA (§64/§45)', () => {
  const pagina = (): string => PAGE();

  it('define a categoria pelo SERVIÇO e conclui o item', () => {
    expect(pagina()).toContain('definirCategoriaDaConciliacao');
    expect(pagina()).toContain('categoriasDoTipo');
  });

  it('categoriza por linha e em LOTE ("Aplicar categoria")', () => {
    const texto = pagina();
    expect(texto).toContain('aplicarCategoriaLote');
    expect(texto).toContain('categoriasParaLote');
    expect(texto).toContain('selCategoria.includes(t.id)');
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
// 🧪 [FIM: TESTE - CONCILIACAO CATEGORIA]

// 🧪 [INÍCIO: TESTE - CONCILIACAO SERVICO]
describe('Conciliação — serviço (rotas §44)', () => {
  it('expõe as rotas da cascata no serviço', () => {
    const servico = SERVICO();
    expect(servico).toContain('/classify');
    expect(servico).toContain('/account');
    expect(servico).toContain('/category');
    expect(servico).toContain('/discard');
  });
});
// 🧪 [FIM: TESTE - CONCILIACAO SERVICO]

// 🧪 [INÍCIO: TESTE - CONCILIACAO SELECAO DO BLOCO]
/**
 * SELEÇÃO DO BLOCO — a caixinha de cada linha não se anunciava como ação, e a barra de LOTE só
 * aparecia DEPOIS de marcar (ovo e galinha: ninguém descobria o lote nem o "Tornar permanente").
 * Cada bloco ganhou a caixa MESTRA com contagem e estado parcial, e as linhas passaram a marcar
 * ao clicar no texto (inclusive na Categoria, que era a única fora do `<label>`).
 */
describe('Conciliação — seleção do bloco (descoberta do lote)', () => {
  it('cada um dos 4 blocos tem a caixa mestra com contagem', () => {
    const pagina = PAGE();
    expect(pagina).toContain('SelecaoDoBloco');
    // Uso em JSX (`<SelecaoDoBloco` + espaço/quebra) — não o tipo `<SelecaoDoBlocoProps>`.
    expect(pagina.match(/<SelecaoDoBloco[\s>]/g)?.length).toBe(4);
    expect(pagina).toContain('Selecionar todos (');
    expect(pagina).toContain('Desmarcar os ');
  });

  it('a caixa mestra mostra o estado PARCIAL e alterna marcar/limpar', () => {
    const pagina = PAGE();
    expect(pagina).toContain('elemento.indeterminate = algumas');
    expect(pagina).toContain('selecionar(todas ? [] : ids)');
    expect(pagina).toContain('marcada(s) — as ações para');
  });

  it('a linha diz o que a marcação faz (título) e a de Categoria é clicável no texto', () => {
    const pagina = PAGE();
    expect(pagina.match(/title="Selecionar para resolver em lote"/g)?.length ?? 0).toBeGreaterThanOrEqual(4);
    expect(pagina).toContain('cursor-pointer select-none');
  });
});
// 🧪 [FIM: TESTE - CONCILIACAO SELECAO DO BLOCO]

// 🧪 [INÍCIO: TESTE - CONCILIACAO PERMANENTE EM LOTE]
/**
 * "TORNAR PERMANENTE" COM SELEÇÃO MISTA (§45).
 *
 * O checkbox do lote só ligava quando TODOS os selecionados tinham o mesmo
 * estabelecimento/pessoa — com "Selecionar todos" ele ficava desabilitado. Agora o lote cria
 * UMA regra por fator (a mesma régua do item): a seleção mista funciona.
 */
describe('Conciliação — "Tornar permanente" com seleção mista (§45)', () => {
  it('o lote cria UMA regra por fator (não exige mais o fator comum)', () => {
    const pagina = PAGE();
    expect(pagina).toContain('fatoresDaSelecao');
    expect(pagina).toContain('fatoresValidosTriagem.length > 0');
    expect(pagina).toContain('fatoresVisiveisCategoria');
    expect(pagina).toContain('estabelecimentos/descrições');
  });
});
// 🧪 [FIM: TESTE - CONCILIACAO PERMANENTE EM LOTE]
// 🧪 [FIM: TESTE - CONCILIACAONAOCATEGORIZADAS]
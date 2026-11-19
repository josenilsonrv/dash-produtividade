// 🧪 [INÍCIO: TESTE - CONCILIACAONAOCATEGORIZADAS]
import { describe, expect, it } from 'vitest';

/**
 * Travas da Conciliação UNIFICADA (§44/§45) — auditoria estática.
 *
 * A tela deixou de ter etapas separadas: UMA lista de pendentes e UMA modal que resolve tudo (o que
 * é, as pontas ou a conta, a categoria e a permanência). A fila continua vindo do SERVIDOR
 * (`GET /api/conciliation/queue`), a escrita passa pelo FLUXO ÚNICO (`/classify` + `/bulk`, §50/§59)
 * e as duplicatas entram na mesma lista.
 */
const ARQUIVOS = import.meta.glob('../{pages,services,components}/**/*.ts*', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const PAGINA = ARQUIVOS['../pages/ReconciliationPage.tsx'] ?? '';
const MODAL = ARQUIVOS['../components/forms/ConciliationFormModal.tsx'] ?? '';
const SERVICO = ARQUIVOS['../services/conciliation.ts'] ?? '';

// 🧪 [INÍCIO: TESTE - CONCILIACAO UNIFICADA]
describe('Conciliação — uma seção, uma decisão (§44)', () => {
  it('lê a fila do SERVIDOR (`conciliation/queue`, com cache e revalidação)', () => {
    expect(PAGINA).toContain('carregarFila');
    expect(PAGINA).toContain('lerFilaEmCache');
    expect(SERVICO).toContain('/conciliation/queue');
  });

  it('tem UM bloco (Triagem) — as etapas separadas deixaram de existir', () => {
    expect(PAGINA).toContain('BLOCO TRIAGEM');
    expect(PAGINA).not.toContain('BLOCO RECEITA');
    expect(PAGINA).not.toContain('BLOCO TRANSFERENCIA');
    expect(PAGINA).not.toContain('BLOCO CATEGORIA');
  });

  it('a lista junta as etapas do servidor e a decisão passa pela modal única', () => {
    expect(PAGINA).toContain('grupos?.triagem');
    expect(PAGINA).toContain('grupos?.receita');
    expect(PAGINA).toContain('grupos?.transferencia');
    expect(PAGINA).toContain('grupos?.categoria');
    expect(PAGINA).toContain('<ConciliationFormModal');
    expect(PAGINA).toContain('resolverConciliacao');
    expect(PAGINA).toContain('aplicarResolucao');
  });

  it('as DUPLICATAS entram na lista (o par "já existe" + decidir)', () => {
    expect(PAGINA).toContain('PossivelCorrespondencia');
    expect(PAGINA).toContain('É duplicata');
    expect(PAGINA).toContain('Não é');
    expect(PAGINA).toContain('confirmPossibleItem');
    expect(PAGINA).toContain('dismissPossibleItem');
  });

  it('descartar continua pelo servidor', () => {
    expect(PAGINA).toContain('descartarDaConciliacao');
    expect(SERVICO).toContain('/discard');
  });

  it('o LOTE é UMA operação do servidor', () => {
    expect(PAGINA).toContain('Conciliar selecionados');
    expect(PAGINA).toContain('conciliarEmLoteRequest');
    expect(SERVICO).toContain('/conciliation/bulk');
  });

  it('a permanência cria UMA regra por estabelecimento/descrição', () => {
    expect(PAGINA).toContain('fatoresDaSelecao');
    expect(PAGINA).toContain('addCategoryRule');
    expect(PAGINA).toContain('textoDaChave');
    expect(MODAL).toContain('estabelecimentos/descrições');
  });

  it('a linha mostra em que ponto o item parou (chip, não etapa de trabalho)', () => {
    expect(PAGINA).toContain('rotuloDaEtapaDoItem');
    expect(PAGINA).toContain('itensVisiveis');
  });
});
// 🧪 [FIM: TESTE - CONCILIACAO UNIFICADA]

// 🧪 [INÍCIO: TESTE - CONCILIACAO MODAL]
describe('Modal única — tipo, pontas/conta, categoria e permanência (§44/§45)', () => {
  it('oferece os CINCO tipos (inclusive Resgate e Aplicação)', () => {
    expect(MODAL).toContain('TIPOS_DA_TRIAGEM');
    expect(MODAL).toContain('Resgate');
    expect(MODAL).toContain('Aplicação');
  });

  it('receita/despesa pedem a CONTA; a categoria conclui (ou "sem categoria", §64)', () => {
    expect(MODAL).toContain('Conta onde o dinheiro entrou');
    expect(MODAL).toContain('Conta de onde o dinheiro saiu');
    expect(MODAL).toContain('Sem categoria (concluir assim)');
    expect(MODAL).toContain('categoriasDoTipo');
  });

  it('a movimentação pede as DUAS pontas, com inversão e aviso de mesma conta', () => {
    expect(MODAL).toContain('Conta de origem');
    expect(MODAL).toContain('Conta de destino');
    expect(MODAL).toContain('inverterPontas');
    expect(MODAL).toContain('Mesma conta nas duas pontas');
  });

  it('a PERMANÊNCIA vive na modal, com prévia do alcance e "aplicar ao histórico"', () => {
    expect(MODAL).toContain('Tornar permanente');
    expect(MODAL).toContain('Aplicar também aos lançamentos já existentes');
    expect(MODAL).toContain('fetchRulePreview');
    expect(MODAL).toContain('validarChaveDaRegra');
  });

  it('o item único pode ser DESCARTADO pela própria modal', () => {
    expect(MODAL).toContain('deleteLabel="Descartar"');
    expect(MODAL).toContain('onDiscard');
  });
});
// 🧪 [FIM: TESTE - CONCILIACAO MODAL]

// 🧪 [INÍCIO: TESTE - CONCILIACAO SERVICO]
describe('Conciliação — serviço (escrita única §44)', () => {
  it('expõe a resolução única e mantém as rotas históricas', () => {
    expect(SERVICO).toContain('resolverConciliacao');
    expect(SERVICO).toContain('/classify');
    expect(SERVICO).toContain('/transfers');
    expect(SERVICO).toContain('/discard');
  });
});
// 🧪 [FIM: TESTE - CONCILIACAO SERVICO]
// 🧪 [FIM: TESTE - CONCILIACAONAOCATEGORIZADAS]
// 🧪 [INÍCIO: TESTE - TRANSACOESJANELAEFILTRO]
import { describe, expect, it } from 'vitest';

/**
 * Travas da tela de Transações (auditoria estática, como `layoutMobile`/`botoesAudit`).
 *
 * Cada regra aqui nasceu de um defeito real. A primeira: com a contagem do servidor indisponível
 * (backend antigo respondendo 404 em `/transactions/count`), o fallback `total = itens na tela`
 * tornava falsa a condição de "tem mais" e a lista travava nos 20 do primeiro lote — sem botão e
 * sem rolagem, ou seja, o histórico inteiro ficava inalcançável em silêncio.
 */
const ARQUIVOS = (): Record<string, string> => ({
  ...import.meta.glob('../pages/**/*.tsx', { query: '?raw', import: 'default', eager: true }),
});

const fonte = (caminho: string): string => ARQUIVOS()[caminho] ?? '';

// 🧪 [INÍCIO: TESTE - TRANSACOES PAGINACAO SEM CONTAGEM]
describe('Transações — a lista nunca esconde o histórico', () => {
  const pagina = (): string => fonte('../pages/TransactionsPage.tsx');

  it('a decisão de "tem mais" vem do helper, não do tamanho do lote carregado', () => {
    expect(pagina()).toContain('estadoDaPaginacao');
    // O fallback que travava a lista: `total` caindo para "o que já está na tela".
    expect(pagina()).not.toContain('contagem?.total ?? filteredTransactions.length');
  });

  it('a ROLAGEM é quem pede o próximo lote (e usa `podeCarregarMais`)', () => {
    expect(pagina()).toContain('if (!podeCarregarMais) return;');
    expect(pagina()).toContain('sentinelaRef');
  });

  it('a legenda e o aviso da contagem aparecem na tela', () => {
    expect(pagina()).toContain('{textoDaPaginacao}');
    expect(pagina()).toContain('{avisoDaContagem}');
  });

  it('não existe botão "Mostrar mais" (o carregamento é automático pela rolagem)', () => {
    expect(pagina()).not.toContain('Mostrar mais {');
  });
});
// 🧪 [FIM: TESTE - TRANSACOES PAGINACAO SEM CONTAGEM]
// 🧪 [INÍCIO: TESTE - TRANSACOES JANELA NO CADASTRO]
describe('Transações — o cadastro volta a ser JANELA (sem painel ao lado)', () => {
  const pagina = (): string => fonte('../pages/TransactionsPage.tsx');

  it('abre a JANELA e não tem cadastro AO LADO', () => {
    expect(pagina()).toContain('<TransactionFormModal isOpen={modalOpen}');
    expect(pagina()).not.toContain('aside={');
    expect(pagina()).not.toContain('variant="panel"');
    expect(pagina()).not.toContain('OperationalPageLayout');
  });

  it('o cabeçalho tem o botão que abre a janela ("Nova Transação")', () => {
    const texto = pagina();
    expect(texto).toContain('Nova Transação');
    expect(texto).toContain('onClick={openNew}');
    // A string de classe é a mesma do botão padrão das seções (auditoria `botoesAudit`).
    expect(texto).toContain('size="sm" className="w-full sm:w-auto"');
  });
});
// 🧪 [FIM: TESTE - TRANSACOES JANELA NO CADASTRO]
// 🧪 [INÍCIO: TESTE - TRANSACOES FILTRO DE MES]
describe('Transações — filtro de mês/ano', () => {
  const pagina = (): string => fonte('../pages/TransactionsPage.tsx');

  it('as opções do mês vêm do servidor e o padrão é "Todos os meses"', () => {
    const texto = pagina();
    expect(texto).toContain("useConsultaFatiada<string[]>('transactions/months')");
    expect(texto).toContain('Todos os meses');
    expect(texto).toContain('formatMonthLabel');
  });

  it('o mês escolhido vira from/to na régua ÚNICA (lista, contagem e resumo)', () => {
    const texto = pagina();
    expect(texto).toContain('from: `${filter.month}-01`');
    expect(texto).toContain('to: `${filter.month}-31`');
    // Uma régua só (`filtrosBase`): a lista (com `limit`), a contagem e o resumo (§66) a reusam.
    expect(texto.match(/\.\.\.intervaloDoMes,/g)?.length).toBe(1);
    expect(texto).toContain("'transactions/count', filtrosBase");
    expect(texto).toContain("'transactions/summary', filtrosBase");
  });

  it('os filtros que já existiam continuam na tela (nada foi perdido)', () => {
    const texto = pagina();
    for (const opcao of [
      'Todas as origens',
      'Todas categorias',
      'Todas contas',
      'Todos os tipos',
      'Todos status',
    ]) {
      expect(texto, `filtro ausente: ${opcao}`).toContain(opcao);
    }
    expect(texto).toContain('placeholder="Buscar..."');
  });
});
// 🧪 [FIM: TESTE - TRANSACOES FILTRO DE MES]
// 🧪 [INÍCIO: TESTE - TRANSACOES FILTRO SEM CATEGORIA]
describe('Transações — filtro "Não categorizadas" (§64)', () => {
  const pagina = (): string => fonte('../pages/TransactionsPage.tsx');

  it('tem a opção "Não categorizadas" com valor sentinela', () => {
    const texto = pagina();
    expect(texto).toContain("const SEM_CATEGORIA = '__sem_categoria__'");
    expect(texto).toContain('Não categorizadas (a verificar)');
    expect(texto).toContain('<option value={SEM_CATEGORIA}>');
  });

  it('o sentinela vira `semCategoria` na régua ÚNICA (mesma para lista, contagem e resumo)', () => {
    const texto = pagina();
    // Declarado UMA vez em `filtrosBase` — lista, `/count` e `/summary` o reusam.
    expect(
      texto.match(/semCategoria: filter\.category === SEM_CATEGORIA \? true : undefined,/g)?.length,
    ).toBe(1);
    // O sentinela NUNCA vai como id de categoria.
    expect(texto).not.toContain('categoryId: filter.category || undefined');
  });

  it('a coluna mostra "Não categorizada" quando vazio OU chute final (§64)', () => {
    const texto = pagina();
    expect(texto).toContain('estaSemCategoria');
    expect(texto).toContain("estaSemCategoria(t) ? 'Não categorizada'");
  });
});
// 🧪 [FIM: TESTE - TRANSACOES FILTRO SEM CATEGORIA]
// 🧪 [INÍCIO: TESTE - TRANSACOES BUSCA MOBILE E TOTAL]
describe('Transações — busca (§65)', () => {
  const pagina = (): string => fonte('../pages/TransactionsPage.tsx');

  it('o campo de busca fica ACIMA do filtro de mês no mobile (ordem visual)', () => {
    const texto = pagina();
    // `order-first` no mobile; `sm:order-none` devolve a posição original no desktop.
    expect(texto).toContain('order-first sm:order-none');
  });

  it('a busca continua indo para o servidor (régua única)', () => {
    const texto = pagina();
    // Declarada UMA vez em `filtrosBase` — lista, `/count` e `/summary` a reusam.
    expect(texto.match(/search: filter\.search\.trim\(\) \|\| undefined,/g)?.length).toBe(1);
  });
});
// 🧪 [FIM: TESTE - TRANSACOES BUSCA MOBILE E TOTAL]
// 🧪 [INÍCIO: TESTE - TRANSACOES VALORES POR TIPO E CATEGORIA]
describe('Transações — valores por tipo e categoria (§66)', () => {
  const pagina = (): string => fonte('../pages/TransactionsPage.tsx');

  it('lê o resumo do servidor pela MESMA régua dos filtros', () => {
    const texto = pagina();
    expect(texto).toContain("'transactions/summary'");
    // A lista, a contagem e o resumo partem do MESMO `filtrosBase` (a lista só acrescenta `limit`).
    expect(texto).toContain('filtrosBase');
    expect(texto).toContain('limit: limite');
  });

  it('mostra TODOS os tipos e TODAS as categorias (mesmo zerados)', () => {
    const texto = pagina();
    expect(texto).toContain('totaisPorTipo');
    expect(texto).toContain('categoriasComValor');
    expect(texto).toContain('<PageMetrics');
    expect(texto).toContain('Por categoria');
  });
});
// 🧪 [FIM: TESTE - TRANSACOES VALORES POR TIPO E CATEGORIA]
// 🧪 [FIM: TESTE - TRANSACOESJANELAEFILTRO]

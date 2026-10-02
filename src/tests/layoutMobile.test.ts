// 🧪 [INÍCIO: TESTE - LAYOUTMOBILE]
import { describe, expect, it } from 'vitest';

/**
 * AUDITORIA DE LAYOUT MOBILE - convencoes que impedem vazamento e aperto em telas pequenas.
 *
 * Sem navegador nao da para MEDIR a tela; o que da para travar (e e o que causa o problema na
 * pratica) sao as escolhas que produzem rolagem horizontal / colunas apertadas. Cada regra abaixo
 * nasceu de um defeito real ou de uma convencao que o projeto ja adotou.
 */
const ARQUIVOS = (): Record<string, string> => ({
  ...import.meta.glob('../pages/**/*.tsx', { query: '?raw', import: 'default', eager: true }),
  ...import.meta.glob('../components/**/*.tsx', { query: '?raw', import: 'default', eager: true }),
});

const linhaDe = (texto: string, indice: number): number => texto.slice(0, indice).split('\n').length;

/** `true` quando o trecho esta dentro de um template literal (string de impressao, etc.). */
const dentroDeTemplate = (texto: string, indice: number): boolean =>
  (texto.slice(0, indice).match(/`/g)?.length ?? 0) % 2 === 1;

const temOverflow = (trecho: string): boolean => /overflow-(x-)?auto/.test(trecho);

// 🧪 [INÍCIO: TESTE - LAYOUT MOBILE NADA VAZA PARA OS LADOS]
describe('layout mobile - nada vaza para os lados', () => {
  it('nenhuma tela usa largura de viewport em classe (w-screen/min-w-screen/100vw)', () => {
    const infratores: string[] = [];
    for (const [arquivo, texto] of Object.entries(ARQUIVOS())) {
      texto.split(/\r?\n/).forEach((linha, indice) => {
        if (/\bw-screen|min-w-screen|\b100vw\b/.test(linha)) infratores.push(`${arquivo}:${indice + 1}`);
      });
    }
    expect(infratores, `Largura de viewport (vaza no celular): ${infratores.join(', ')}`).toEqual([]);
  });

  it('largura minima maior que a tela so dentro de um container que rola', () => {
    // Largura minima em px e o padrao CERTO para tabela larga - desde que quem role seja o proprio
    // container (`overflow-auto`). Fora dele, em 360px, o conteudo empurra a pagina para o lado.
    const infratores: string[] = [];
    for (const [arquivo, texto] of Object.entries(ARQUIVOS())) {
      const linhas = texto.split(/\r?\n/);
      linhas.forEach((linha, indice) => {
        for (const achado of linha.matchAll(/min-w-\[\s*(\d+)px\s*\]/g)) {
          if (Number(achado[1]) <= 320) continue;
          const janela = linhas.slice(Math.max(0, indice - 3), indice + 1).join(' ');
          if (!temOverflow(janela)) infratores.push(`${arquivo}:${indice + 1}`);
        }
      });
    }
    expect(infratores, `Largura minima fixa sem rolagem: ${infratores.join(', ')}`).toEqual([]);
  });
});
// 🧪 [FIM: TESTE - LAYOUT MOBILE NADA VAZA PARA OS LADOS]

// 🧪 [INÍCIO: TESTE - LAYOUT MOBILE COLUNAS]
describe('layout mobile - colunas', () => {
  it('grade de 3 ou mais colunas so existe a partir de um breakpoint (mobile fica 1 ou 2)', () => {
    const infratores: string[] = [];
    for (const [arquivo, texto] of Object.entries(ARQUIVOS())) {
      texto.split(/\r?\n/).forEach((linha, indice) => {
        for (const achado of linha.matchAll(/(\S*?)grid-cols-([3-9])/g)) {
          const prefixo = achado[1];
          if (!/(^|:)$/.test(prefixo) && !/(sm|md|lg|xl):$/.test(prefixo)) {
            infratores.push(`${arquivo}:${indice + 1} (grid-cols-${achado[2]})`);
          }
        }
      });
    }
    expect(infratores, `Grade sem breakpoint: ${infratores.join(', ')}`).toEqual([]);
  });
});
// 🧪 [FIM: TESTE - LAYOUT MOBILE COLUNAS]

// 🧪 [INÍCIO: TESTE - LAYOUT MOBILE CONTEUDO LARGO ROLA DENTRO DO ]
describe('layout mobile - conteudo largo rola dentro do proprio container', () => {
  it('toda tabela RENDERIZADA esta dentro de um container que rola', () => {
    const infratores: string[] = [];
    for (const [arquivo, texto] of Object.entries(ARQUIVOS())) {
      let indice = texto.indexOf('<table');
      while (indice >= 0) {
        // Tabela em template literal (relatorio de impressao) nao passa pela tela: ignora.
        if (!dentroDeTemplate(texto, indice)) {
          const antes = texto.slice(Math.max(0, indice - 220), indice);
          if (!temOverflow(antes)) infratores.push(`${arquivo}:${linhaDe(texto, indice)}`);
        }
        indice = texto.indexOf('<table', indice + 1);
      }
    }
    expect(infratores, `Tabela sem rolagem propria: ${infratores.join(', ')}`).toEqual([]);
  });
});
// 🧪 [FIM: TESTE - LAYOUT MOBILE CONTEUDO LARGO ROLA DENTRO DO ]

// 🧪 [INÍCIO: TESTE - LAYOUT MOBILE SHELL MENU INFERIOR E AREA SEG]
describe('layout mobile - shell (menu inferior e area segura)', () => {
  const shell = (): string => ARQUIVOS()['../components/layout/MainLayout.tsx'] ?? '';

  it('mantem o espaco do menu inferior e da area segura do aparelho', () => {
    const texto = shell();
    expect(texto).toContain('pb-nav');
    expect(texto).toContain('pb-safe');
  });

  it('rotulos do menu inferior sao truncados (5 itens em 360px nao estouram)', () => {
    expect(shell(), 'o rotulo do item deve ter truncate').toMatch(/text-\[11px\][^`]*truncate/);
  });
});
// 🧪 [FIM: TESTE - LAYOUT MOBILE SHELL MENU INFERIOR E AREA SEG]

// 🧪 [INÍCIO: TESTE - LAYOUT MOBILE CADASTRO NO CELULAR]
describe('layout mobile - cadastro no celular', () => {
  it('toda tela com cadastro lateral oferece o botao que abre a janela no celular', () => {
    const infratores: string[] = [];
    for (const [arquivo, texto] of Object.entries(ARQUIVOS())) {
      if (!/(^|\n)\s*aside=\{/.test(texto)) continue;
      if (!texto.includes('mobileEntryLabel')) infratores.push(arquivo);
    }
    expect(
      infratores,
      `Cadastro sem botao no celular (mobileEntryLabel): ${infratores.join(', ')}`,
    ).toEqual([]);
  });

  // 🧪 [INÍCIO: TESTE - LAYOUT MOBILE JANELA FECHA AO SALVAR]
  /*
   * A janela do celular precisa FECHAR ao salvar. Sem controle da abertura, o `OperationalPageLayout`
   * usa o estado INTERNO e a janela continuava aberta depois do cadastro — o usuario salvava e ficava
   * preso na modal (o botao parecia "nao fazer nada"). A guarda exige o MESMO contrato nas duas
   * pontas: `onMobileEntryOpenChange` (a pagina MANDA fechar) e `setEntradaAberta(false)` no caminho
   * de SUCESSO (fecha so quando salvou; erro de validacao continua na janela, com os avisos a vista).
   */
  it('a janela de cadastro do celular FECHA ao salvar (aside controlada)', () => {
    const infratores: string[] = [];
    for (const [arquivo, texto] of Object.entries(ARQUIVOS())) {
      if (!/(^|\n)\s*aside=\{/.test(texto)) continue;
      if (!texto.includes('onMobileEntryOpenChange')) {
        infratores.push(`${arquivo} (sem onMobileEntryOpenChange)`);
      } else if (!texto.includes('setEntradaAberta(false)')) {
        infratores.push(`${arquivo} (nao fecha ao salvar)`);
      }
    }
    expect(infratores, `Janela do celular que nao fecha ao salvar: ${infratores.join(', ')}`).toEqual([]);
  });
  // 🧪 [FIM: TESTE - LAYOUT MOBILE JANELA FECHA AO SALVAR]

  it('o layout so mostra a janela no celular e mantem o cadastro ao lado no desktop', () => {
    const layout = ARQUIVOS()['../components/layout/OperationalPageLayout.tsx'] ?? '';
    expect(layout).toContain('mobileEntryLabel');
    expect(layout).toContain('lg:hidden');
    expect(layout).toContain('hidden lg:block');
  });
});
// 🧪 [FIM: TESTE - LAYOUT MOBILE CADASTRO NO CELULAR]

// 🧪 [INÍCIO: TESTE - LAYOUT MOBILE LEITURA DOS NOMES DE CONTA]
describe('layout mobile - leitura dos nomes de conta', () => {
  it('o nome da conta NAO e truncado e os valores do mes saem da linha no celular', () => {
    const contas = ARQUIVOS()['../pages/AccountsPage.tsx'] ?? '';
    // `truncate` + valores `nowrap` ao lado espremiam o nome a poucos caracteres em 360px
    // (a "carteira principal" nem aparecia): o nome quebra linha e os valores vao para o `sm`.
    expect(contas).not.toMatch(/truncate">\{account\.name\}/);
    expect(contas).toContain('break-words">{account.name}');
    expect(contas).toContain('whitespace-nowrap hidden sm:block');
  });
});
// 🧪 [FIM: TESTE - LAYOUT MOBILE LEITURA DOS NOMES DE CONTA]
// 🧪 [INÍCIO: TESTE - LAYOUT MOBILE PADROES QUE NAO PODEM REGREDIR]
describe('layout mobile - padroes que nao podem regredir', () => {
  const fonte = (caminho: string): string => ARQUIVOS()[caminho] ?? '';

  it('o "+" do menu inferior abre a JANELA de nova transacao e, ao salvar, vai para Transacoes', () => {
    const main = fonte('../components/layout/MainLayout.tsx');
    expect(main).toContain('setNovaTransacao(true)');
    expect(main).toContain('<TransactionFormModal');
    expect(main).toContain("onSaved={() => setCurrentPage('transactions')}");
    // A janela precisa avisar quem a abriu que o lancamento foi SALVO (e nao cancelado).
    expect(fonte('../components/forms/TransactionFormModal.tsx')).toContain('onSaved?.()');
  });

  it('a barra lateral anima so a LARGURA e os rotulos nao montam/desmontam', () => {
    const main = fonte('../components/layout/MainLayout.tsx');
    expect(main).toContain('transition-[width]');
    // `transition-all` animava padding/bordas junto e dava a sensacao de "pulo" ao abrir.
    expect(main).not.toContain('transition-all duration-300');
    // Rotulo montado/desmontado era a outra metade do pulo: agora ele so perde a opacidade.
    expect(main).not.toContain('{sidebarOpen && <span>{item.label}</span>}');
    expect(main).toContain('whitespace-nowrap transition-opacity');
  });

  it('o painel expandido abre logo abaixo do PROPRIO card (nao da linha)', () => {
    const relatorios = fonte('../pages/ReportsPage.tsx');
    expect(relatorios).toContain('col-span-full');
    expect(relatorios).not.toContain('reportRows');

    const metas = fonte('../pages/GoalsPage.tsx');
    expect(metas).toContain('md:col-span-2 xl:col-span-3');
    expect(metas).not.toContain('GOALS_PER_ROW');
  });

  it('Investimentos segue o padrao das secoes (OperationalPageLayout + cadastro ao lado)', () => {
    const investimentos = fonte('../pages/InvestmentsPage.tsx');
    expect(investimentos).toContain('OperationalPageLayout');
    // O cadastro da secao vive no PAINEL (`aside`), nao mais numa janela/`actions`.
    expect(investimentos).toContain('aside={');
    expect(investimentos).toContain('mobileEntryLabel');
  });
});
// 🧪 [FIM: TESTE - LAYOUT MOBILE PADROES QUE NAO PODEM REGREDIR]
// 🧪 [INÍCIO: TESTE - LAYOUT MOBILE AJUSTES FINOS DE U X]
describe('layout mobile - ajustes finos de UX', () => {
  const fonte = (caminho: string): string => ARQUIVOS()[caminho] ?? '';

  it('a barra lateral nao "balanca": sem transition-all nos itens, largura menor e expansao mais lenta', () => {
    const main = fonte('../components/layout/MainLayout.tsx');
    // Item `w-full` com `transition-all` animava a PROPRIA largura enquanto a barra animava.
    expect(main).not.toContain('transition-all duration-200');
    expect(main).toContain('transition-colors duration-200');
    expect(main).toContain("'w-56' : 'w-20'");
    expect(main).toContain('transition-[width] duration-500');
    // `shrink-0`: sem isto o flex podia comprimir a barra (o "encolher sozinho").
    expect(main).toContain('flex-col shrink-0');
  });

  it('o painel expandido se le como UM bloco com o card (sem titulo repetido)', () => {
    const relatorios = fonte('../components/reports/ReportExpandedPanel.tsx');
    // O titulo/descricao repetidos eram o que fazia parecer "card duplicado".
    expect(relatorios).not.toContain('{section.title}');
    expect(relatorios).not.toContain('{section.desc}');

    const metas = fonte('../components/goals/GoalExpandedPanel.tsx');
    expect(metas).not.toContain('{goal.name}');

    // Colado no card acima: cancela o gap e remove o topo arredondado/borda do painel.
    for (const arquivo of ['../pages/ReportsPage.tsx', '../pages/GoalsPage.tsx']) {
      const texto = fonte(arquivo);
      expect(texto, `${arquivo} sem -mt-4`).toContain('-mt-4');
      expect(texto, `${arquivo} sem colagem do painel`).toContain('[&>div>div]:rounded-t-none');
    }
  });

  it('o cadastro de Investimentos e um PAINEL ao lado (variant "panel")', () => {
    const investimentos = fonte('../pages/InvestmentsPage.tsx');
    expect(investimentos).toContain('variant="panel"');
    expect(investimentos).toContain('onMobileEntryOpenChange');
  });
});
// 🧪 [FIM: TESTE - LAYOUT MOBILE AJUSTES FINOS DE U X]
// 🧪 [FIM: TESTE - LAYOUTMOBILE]

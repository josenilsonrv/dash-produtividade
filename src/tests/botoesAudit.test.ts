// 🧪 [INÍCIO: TESTE - BOTOESAUDIT]
import { describe, expect, it } from 'vitest';

/**
 * AUDITORIA DE BOTOES - inventario e sanidade de TODOS os `<button>`/`<Button>` do app.
 *
 * O sistema tem mais de 160 botoes espalhados por telas e componentes. Sem esta auditoria, um botao
 * novo pode entrar sem rotulo acessivel (inutil para leitor de tela) ou sem intencao explicita
 * (`onClick`/`type`/`disabled`) e ninguem percebe - foi a origem de varios relatos de "botei um botao
 * e ele nao faz nada".
 *
 * Duas regras DETERMINISTICAS:
 * 1. todo botao precisa de rotulo: texto visivel, uma expressao (`{item.label}`) ou
 *    `aria-label`/`title`/`aria-labelledby`. Botao so com icone e sem rotulo reprova;
 * 2. todo botao precisa declarar intencao: `onClick`, `type` (submit/reset) ou `disabled`.
 *
 * O parser respeita `{}` (arrow functions com `=>` nao fecham a tag) e strings, para nao confundir
 * `onClick={() => ...}` com o fim da tag.
 */

// 🧪 [INÍCIO: TESTE - BOTAO]
interface Botao {
  arquivo: string;
  linha: number;
  tag: string;
  filhos: string;
}
// 🧪 [FIM: TESTE - BOTAO]

// 🧪 [INÍCIO: TESTE - ACHAR FIM DA TAG]
function acharFimDaTag(texto: string, inicio: number): number {
  let profundidade = 0;
  let aspas: string | null = null;
  for (let i = inicio; i < texto.length; i++) {
    const c = texto[i];
    if (aspas) {
      if (c === aspas) aspas = null;
      continue;
    }
    if (c === '"' || c === "'") {
      aspas = c;
    } else if (c === '{') {
      profundidade += 1;
    } else if (c === '}') {
      profundidade -= 1;
    } else if (c === '>' && profundidade === 0) {
      return i;
    }
  }
  return -1;
}
// 🧪 [FIM: TESTE - ACHAR FIM DA TAG]

// 🧪 [INÍCIO: TESTE - LINHA DE]
function linhaDe(texto: string, indice: number): number {
  return texto.slice(0, indice).split('\n').length;
}
// 🧪 [FIM: TESTE - LINHA DE]

// 🧪 [INÍCIO: TESTE - EXTRAIR BOTOES]
function extrairBotoes(arquivo: string, texto: string): Botao[] {
  const botoes: Botao[] = [];
  const regex = /<(button|Button)\b/g;
  let achado: RegExpExecArray | null;
  while ((achado = regex.exec(texto)) !== null) {
    const fimTag = acharFimDaTag(texto, achado.index);
    if (fimTag < 0) continue;
    const tag = texto.slice(achado.index, fimTag + 1);
    const autoFechado = /\/\s*>$/.test(tag);
    let filhos = '';
    if (!autoFechado) {
      const fim = texto.indexOf(`</${achado[1]}>`, fimTag);
      if (fim > 0) filhos = texto.slice(fimTag + 1, fim);
    }
    botoes.push({ arquivo, linha: linhaDe(texto, achado.index), tag, filhos });
  }
  return botoes;
}

const ARQUIVOS = (): Record<string, string> => ({
  ...import.meta.glob('../pages/**/*.tsx', { query: '?raw', import: 'default', eager: true }),
  ...import.meta.glob('../components/**/*.tsx', { query: '?raw', import: 'default', eager: true }),
  ...import.meta.glob('../context/**/*.tsx', { query: '?raw', import: 'default', eager: true }),
});

const inventario = (): Botao[] =>
  Object.entries(ARQUIVOS()).flatMap(([arquivo, texto]) => extrairBotoes(arquivo, texto));

const temRotulo = (botao: Botao): boolean => {
  if (/\b(aria-label|aria-labelledby|ariaLabel|title)\s*=/.test(botao.tag)) return true;
  // Texto literal dentro dos filhos (ex.: <span>Salvar</span>).
  const semTags = botao.filhos.replace(/<[^>]*>/g, ' ');
  if (/[a-zA-ZÀ-ÿ]{2,}/.test(semTags.replace(/\{[^{}]*\}/g, ' '))) return true;
  // Expressao que pode virar texto (ex.: {item.label}) - o rotulo existe em tempo de execucao.
  return /\{[^{}]*[a-zA-Z_$][^{}]*\}/.test(botao.filhos);
};

/**
 * Botao SO com icone = nao ha como o usuario saber o que ele faz sem rotulo.
 *
 * `filhosSemTags` remove os elementos; se sobrar alguma expressao (`{item.label}`) o rotulo existe
 * em tempo de execucao e o botao NAO e "mudo" - por isso removemos `{...}` e conferimos se sobrou
 * algo. Sem essa conferencia, os itens de menu (`<span>{item.label}</span>`) apareciam como
 * falsos positivos.
 */
const soIcone = (botao: Botao): boolean => {
  if (!/<(Icon|svg)\b/.test(botao.filhos)) return false;
  const filhosSemTags = botao.filhos.replace(/<[^>]*>/g, '');
  const temExpressao = /\{[^{}]*\}/.test(filhosSemTags);
  return !temExpressao && filhosSemTags.trim() === '';
};

const temIntencao = (botao: Botao): boolean =>
  /\bonClick\s*=/.test(botao.tag) || /\btype\s*=/.test(botao.tag) || /\bdisabled\b/.test(botao.tag);

const chave = (botao: Botao): string => `${botao.arquivo}:${botao.linha}`;
// 🧪 [FIM: TESTE - EXTRAIR BOTOES]

// 🧪 [INÍCIO: TESTE - AUDITORIA DE BOTOES ROTULO ACESSIVEL]
describe('auditoria de botoes - rotulo acessivel', () => {
  it('todo botao tem texto, expressao de rotulo ou aria-label/title', () => {
    const semRotulo = inventario()
      .filter((botao) => !temRotulo(botao))
      .map(chave);
    expect(semRotulo, `Botoes sem rotulo: ${semRotulo.join(', ')}`).toEqual([]);
  });

  it('botao so com icone sempre tem rotulo (aria-label/title)', () => {
    const iconesMudos = inventario()
      .filter((botao) => soIcone(botao) && !/\b(aria-label|aria-labelledby|ariaLabel|title)\s*=/.test(botao.tag))
      .map(chave);
    expect(iconesMudos, `Botoes so com icone e sem rotulo: ${iconesMudos.join(', ')}`).toEqual([]);
  });
});
// 🧪 [FIM: TESTE - AUDITORIA DE BOTOES ROTULO ACESSIVEL]

// 🧪 [INÍCIO: TESTE - AUDITORIA DE BOTOES INTENCAO DECLARADA]
describe('auditoria de botoes - intencao declarada', () => {
  it('todo botao declara onClick, type ou disabled', () => {
    const inertes = inventario()
      .filter((botao) => !temIntencao(botao))
      .map(chave);
    expect(inertes, `Botoes sem onClick/type/disabled: ${inertes.join(', ')}`).toEqual([]);
  });

  it('o inventario cobre o sistema inteiro (guarda contra glob quebrado)', () => {
    const botoes = inventario();
    expect(botoes.length, 'esperado um conjunto grande de botoes').toBeGreaterThan(100);
  });
});
// 🧪 [FIM: TESTE - AUDITORIA DE BOTOES INTENCAO DECLARADA]
// 🧪 [INÍCIO: TESTE - AUDITORIA DE BOTOES PADRAO DO BOTAO DE]
describe('auditoria de botoes - padrao do botao de "novo" das secoes', () => {
  /**
   * Todo botao que ADICIONA registro numa secao usa a MESMA string de atributos:
   *
   *     size="sm" className="w-full sm:w-auto"
   *
   * `size="sm"` deixa compacto como os demais botoes de cabecalho; `w-full sm:w-auto` ocupa a
   * largura toda no celular e volta ao tamanho do conteudo a partir de `sm` — o mesmo comportamento
   * do botao que fica ABAIXO do titulo (`OperationalPageLayout` -> `mobileEntryLabel`).
   *
   * A guarda compara a string LITERAL (ordem dos atributos inclusive): se alguem ajustar um so
   * lugar, os botoes deixam de ser identicos e o teste acusa.
   */
  const PADRAO = 'size="sm" className="w-full sm:w-auto"';
  /*
   * Sobrou UM só botão de "novo" no cabeçalho do sistema: o que o `OperationalPageLayout` mostra no
   * CELULAR (abaixo do título) para abrir a janela do cadastro. As seções (Transações, Investimentos,
   * Cartões) deixaram de ter botão próprio — o cadastro vive no PAINEL ao lado (`aside`), o padrão
   * de Despesas.
   */
  const BOTOES_DE_SECAO = ['../components/layout/OperationalPageLayout.tsx'];

  it('o botao que abre a janela do cadastro no celular usa a classe padrao', () => {
    const infratores = BOTOES_DE_SECAO.filter(
      (arquivo) => !(ARQUIVOS()[arquivo] ?? '').includes(PADRAO),
    );
    expect(infratores, `Fora do padrao ${PADRAO}: ${infratores.join(', ')}`).toEqual([]);
  });
});
// 🧪 [FIM: TESTE - AUDITORIA DE BOTOES PADRAO DO BOTAO DE]
// 🧪 [FIM: TESTE - BOTOESAUDIT]

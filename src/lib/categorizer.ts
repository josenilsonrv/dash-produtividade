// ⚙️ [INÍCIO: LIB - CATEGORIZER]
import type { Category, CategoryKeyword, CategoryRule, Counterparty, Transaction } from '../types/index.ts';
import { normalizeText } from './importDedup.ts';

/** Forma usada pelo casamento de REGRA (§45): minúsculas, sem acento. Mantida como era. */
const normalize = (value: string): string =>
  value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/**
 * Chave estável -> nome canônico (mesma tabela inversa de `naming.CHAVE_POR_NOME` no backend).
 *
 * Serve para categorias ANTERIORES à coluna `categoryKey`: o dicionário aponta para a CHAVE e a
 * resolução ainda encontra a categoria pelo nome canônico.
 */
const NOME_POR_CHAVE: Record<string, string> = {
  moradia: 'Moradia',
  alimentacao: 'Alimentação',
  transporte: 'Transporte',
  saude: 'Saúde',
  educacao: 'Educação',
  lazer: 'Lazer',
  assinaturas: 'Assinaturas',
  salario: 'Salário',
  freelance: 'Freelance',
  investimentos: 'Investimentos',
  compras: 'Compras',
  impostos: 'Impostos',
  transferencias: 'Transferências',
};

/** Tipo da palavra/categoria vale para o lançamento? (`both` vale para os dois.) */
const tipoCompativel = (valor: string | undefined, type: Transaction['type']): boolean => {
  const tipo = valor ?? 'both';
  return tipo === type || tipo === 'both';
};

/** O termo aparece no texto como PALAVRA (fronteira), não no meio de outra palavra. */
const termoCasa = (termo: string, texto: string): boolean => {
  if (!termo || !texto) return false;
  const escapado = termo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![a-z0-9])${escapado}(?![a-z0-9])`).test(texto);
};

/** Chave estável -> id da categoria do usuário (prefere `categoryKey`; cai no nome canônico). */
const idPorChave = (chave: string, categories: Category[]): string | undefined => {
  if (!chave) return undefined;
  const porChave = categories.find((c) => (c.categoryKey ?? '') === chave);
  if (porChave) return porChave.id;
  const nome = NOME_POR_CHAVE[chave];
  return nome ? categories.find((c) => c.name === nome)?.id : undefined;
};

/**
 * Aprendizado: reaproveita a categoria de uma transação anterior com a MESMA descrição
 * (o estabelecimento/nome) — a mais RECENTE vence, como no servidor (`historico_de_categorias`).
 *
 * O TIPO não entra na chave: ele é organização do usuário e pode ser ajustado num lançamento
 * importado (§50). Se a memória dependesse do tipo, reclassificar um lançamento antigo apagaria a
 * categoria aprendida daquele estabelecimento. A preferência por tipo vive nas REGRAS (§45), que
 * vencem o `learned`.
 */
// ⚙️ [INÍCIO: LIB - CATEGORIZER - LEARN CATEGORY ID]
export function learnCategoryId(
  description: string,
  transactions: Transaction[],
): string | undefined {
  const key = normalizeText(description);
  if (!key) return undefined;
  let maisRecente: Transaction | undefined;
  for (const transaction of transactions) {
    if (normalizeText(transaction.description) !== key) continue;
    if (!transaction.categoryId) continue;
    if (!maisRecente || transaction.date >= maisRecente.date) maisRecente = transaction;
  }
  return maisRecente?.categoryId;
}

/**
 * Sugere uma categoria pelo DICIONÁRIO semeado no servidor (`keywords`), respeitando o tipo.
 *
 * A ordem é a `priority` (menor primeiro): "mercado livre" decide antes de "mercado". A palavra
 * e a categoria precisam ser compatíveis com o tipo. Sem `keywords` (ainda não hidratado), não
 * sugere nada — o chamador cai no fallback.
 */
// ⚙️ [FIM: LIB - CATEGORIZER - LEARN CATEGORY ID]
// ⚙️ [INÍCIO: LIB - CATEGORIZER - SUGGEST CATEGORY ID]
export function suggestCategoryId(
  description: string,
  type: Transaction['type'],
  categories: Category[],
  keywords: CategoryKeyword[] = [],
): string | undefined {
  const text = normalizeText(description);
  if (!text) return undefined;

  const ordenadas = [...keywords].sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0));
  for (const palavra of ordenadas) {
    if (palavra.active === false) continue;
    if (!tipoCompativel(palavra.type, type)) continue;
    if (!termoCasa(palavra.term, text)) continue;
    const alvo = idPorChave(palavra.categoryKey, categories);
    if (!alvo) continue;
    const categoria = categories.find((c) => c.id === alvo);
    if (categoria && !tipoCompativel(categoria.type, type)) continue;
    return alvo;
  }
  return undefined;
}

/**
 * Melhor categoria para uma descrição: regra persistida > aprendizado > palavras-chave >
 * fallback do tipo.
 *
 * A regra persistida (§45) vem primeiro porque foi uma escolha EXPLÍCITA do usuário
 * ("sempre categorizar este estabelecimento/pessoa"); `rules` é opcional para os fluxos
 * que não têm as regras em mãos.
 */
// ⚙️ [FIM: LIB - CATEGORIZER - SUGGEST CATEGORY ID]
// ⚙️ [INÍCIO: LIB - CATEGORIZER - BEST CATEGORY ID]
export function bestCategoryId(
  description: string,
  type: Transaction['type'],
  categories: Category[],
  transactions: Transaction[],
  rules: CategoryRule[] = [],
  source?: string,
  keywords: CategoryKeyword[] = [],
): string {
  return resolveCategory(description, type, categories, transactions, rules, source, keywords).categoryId;
}

/**
 * Como a categoria foi decidida — o rastro gravado em `Transaction.categorySource`.
 *
 * `learned` é o reaproveitamento por descrição idêntica (exclusivo do import por arquivo);
 * `fallback` é a última opção (primeira categoria do tipo).
 */
// ⚙️ [FIM: LIB - CATEGORIZER - BEST CATEGORY ID]
// ⚙️ [INÍCIO: LIB - CATEGORIZER - CATEGORY DECISION SOURCE]
export type CategoryDecisionSource = 'rule' | 'learned' | 'keyword' | 'fallback';
// ⚙️ [FIM: LIB - CATEGORIZER - CATEGORY DECISION SOURCE]

// ⚙️ [INÍCIO: LIB - CATEGORIZER - CATEGORY DECISION]
export interface CategoryDecision {
  categoryId: string;
  source: CategoryDecisionSource;
}

/**
 * Mesma ordem de `bestCategoryId`, mas devolvendo TAMBÉM **como** se chegou lá.
 *
 * Existe para o import por arquivo gravar o mesmo rastro que o backend grava na
 * sincronizacao (`rule`/`keyword`) — sem isso, o lançamento por arquivo ficava sem
 * "de onde veio a categoria".
 */
// ⚙️ [FIM: LIB - CATEGORIZER - CATEGORY DECISION]
// ⚙️ [INÍCIO: LIB - CATEGORIZER - RESOLVE CATEGORY]
export function resolveCategory(
  description: string,
  type: Transaction['type'],
  categories: Category[],
  transactions: Transaction[],
  rules: CategoryRule[] = [],
  source?: string,
  keywords: CategoryKeyword[] = [],
): CategoryDecision {
  const byRule = ruleCategoryId(description, type, rules, source);
  if (byRule) return { categoryId: byRule, source: 'rule' };

  const learned = learnCategoryId(description, transactions);
  // Só aprende com uma categoria que ainda existe (a mesma trava do servidor).
  if (learned && categories.some((c) => c.id === learned)) {
    return { categoryId: learned, source: 'learned' };
  }

  const suggested = suggestCategoryId(description, type, categories, keywords);
  if (suggested) return { categoryId: suggested, source: 'keyword' };

  const fallback = categories.find((c) => (type === 'income' ? c.type === 'income' : c.type === 'expense'));
  return { categoryId: fallback?.id ?? (type === 'income' ? 'cat8' : 'cat2'), source: 'fallback' };
}

// ============ categorização persistente por contraparte (§45) ============

/**
 * Ordem de preferência dos fatores: o estabelecimento é o mais específico; a instituição
 * é o último recurso (usada quando o nome da pessoa é o próprio titular).
 */
const ORDEM_DOS_FATORES: Counterparty['kind'][] = ['merchant', 'person', 'institution', 'unknown'];

/** Rótulo humano do fator (para a opção "tornar permanente"). */
export const ROTULO_DO_FATOR: Record<Counterparty['kind'], string> = {
  merchant: 'estabelecimento',
  person: 'pessoa',
  institution: 'instituição',
  unknown: 'por descrição',
};

/** Fator preferencial entre os detectados pela sincronização. */
// ⚙️ [FIM: LIB - CATEGORIZER - RESOLVE CATEGORY]
// ⚙️ [INÍCIO: LIB - CATEGORIZER - FATOR PREFERENCIAL]
export function fatorPreferencial(counterparties?: Counterparty[]): Counterparty | undefined {
  const lista = (counterparties ?? []).filter((fator) => fator.name?.trim());
  for (const kind of ORDEM_DOS_FATORES) {
    const achado = lista.find((fator) => fator.kind === kind);
    if (achado) return achado;
  }
  return lista[0];
}

const PESO_DO_FATOR: Record<Counterparty['kind'], number> = {
  merchant: 0,
  person: 1,
  institution: 2,
  unknown: 3,
};

const normalizarNome = (value: string): string =>
  normalize(value).replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

const tokensDoTexto = (value: string): Set<string> =>
  new Set(normalizarNome(value).split(' ').filter((word) => word.length > 2));

/** Similaridade de Jaccard entre dois nomes (0 a 1) — a mesma do backend. */
// ⚙️ [FIM: LIB - CATEGORIZER - FATOR PREFERENCIAL]

// ⚙️ [INÍCIO: LIB - CATEGORIZER - FATORES DA SELECAO]
/**
 * FATORES DISTINTOS de uma seleção — a régua do lote "Tornar permanente" (§45).
 *
 * Antes o lote exigia UM fator comum e desabilitava o checkbox quando a seleção misturava
 * estabelecimentos ("Selecionar todos" ficava sem saída). Agora o lote cria UMA regra por fator:
 * a chave é a MESMA do servidor (`kind` + nome normalizado) — itens do mesmo estabelecimento
 * viram uma regra só, e tipos diferentes do mesmo nome continuam sendo regras distintas.
 *
 * Cada grupo carrega TODOS os itens da seleção com aquele fator: é daí que a tela tira as pontas
 * da regra de transferência (a conta conhecida de cada lançamento).
 */
export interface FatorDaSelecao<T> {
  fator: Counterparty;
  itens: T[];
}

export function fatoresDaSelecao<T>(
  itens: readonly T[],
  fatorDe: (item: T) => Counterparty | undefined,
): FatorDaSelecao<T>[] {
  const porChave = new Map<string, FatorDaSelecao<T>>();
  for (const item of itens) {
    const fator = fatorDe(item);
    const nome = String(fator?.name ?? '').trim();
    if (!fator || !nome) continue;
    const chave = `${fator.kind}|${normalizarNome(nome)}`;
    const existente = porChave.get(chave);
    if (existente) {
      existente.itens.push(item);
      continue;
    }
    porChave.set(chave, { fator, itens: [item] });
  }
  return [...porChave.values()];
}
// ⚙️ [FIM: LIB - CATEGORIZER - FATORES DA SELECAO]
// ⚙️ [INÍCIO: LIB - CATEGORIZER - SIMILARIDADE DE NOMES]
function similaridadeDeNomes(a: string, b: string): number {
  const ta = tokensDoTexto(a);
  const tb = tokensDoTexto(b);
  if (!ta.size || !tb.size) return 0;
  let intersecao = 0;
  ta.forEach((token) => {
    if (tb.has(token)) intersecao += 1;
  });
  return intersecao / (ta.size + tb.size - intersecao);
}

/**
 * Núcleo do casamento de regra (§45): a CHAVE casa com este texto?
 *
 * Igualdade exata, nome contido (com tamanho útil) ou similaridade alta. É a MESMA regra do
 * servidor (`categorization._casa`) — a prévia de alcance na tela usa este núcleo para mostrar
 * exatamente o que a regra pegaria.
 */
// ⚙️ [FIM: LIB - CATEGORIZER - SIMILARIDADE DE NOMES]
// ⚙️ [INÍCIO: LIB - CATEGORIZER - CHAVE CASA]
export function chaveCasa(chave: string, texto: string, aliases: string[] = []): boolean {
  const alvo = normalizarNome(chave);
  if (!alvo || !texto) return false;
  if (alvo === texto) return true;
  const candidatos = [alvo, ...aliases.map(normalizarNome)];
  for (const candidato of candidatos) {
    if (candidato.length >= 4 && (texto.includes(candidato) || candidato.includes(texto))) return true;
  }
  return similaridadeDeNomes(alvo, texto) >= 0.6;
}
// ⚙️ [FIM: LIB - CATEGORIZER - CHAVE CASA]

// ⚙️ [INÍCIO: LIB - CATEGORIZER - CASA TEXTO]
function casaTexto(regra: CategoryRule, texto: string): boolean {
  return chaveCasa(regra.matchKey || regra.pattern, texto, regra.aliases ?? []);
}

/**
 * Teto da PALAVRA da regra (§45) — o MESMO número do servidor (`categorization.LIMITE_DA_CHAVE`,
 * que espelha o teto da legenda do provedor): uma chave maior que isso nunca casaria por
 * igualdade com o nome registrado na importação. Aqui a tela impede antes de gravar e explica;
 * o servidor responde 422 com o mesmo limite.
 */
export const LIMITE_DA_CHAVE = 120;

/** Palavra da regra como o usuário digitou, só limpa (uma linha, sem espaços repetidos). */
export const textoDaChave = (valor: string): string =>
  (valor ?? '').split(/\s+/).filter(Boolean).join(' ');

/**
 * A palavra da regra serve? Devolve a mensagem de erro, ou `undefined` quando está ok.
 *
 * Aceita palavra simples ou frase: o que se cobra é o teto de caracteres. NÃO truncamos —
 * cortar em silêncio mudaria a chave que o usuário escolheu.
 */
// ⚙️ [FIM: LIB - CATEGORIZER - CASA TEXTO]
// ⚙️ [INÍCIO: LIB - CATEGORIZER - VALIDAR CHAVE DA REGRA]
export function validarChaveDaRegra(valor: string): string | undefined {
  const texto = textoDaChave(valor);
  if (!texto) return 'Informe a palavra da regra.';
  if (texto.length > LIMITE_DA_CHAVE) {
    return `A palavra da regra pode ter no máximo ${LIMITE_DA_CHAVE} caracteres — o mesmo teto da legenda que o provedor envia.`;
  }
  return undefined;
}

/**
 * Rótulos que o PRÓPRIO app inventa para o MEIO DE PAGAMENTO (mesma lista do servidor em
 * `naming.ROTULOS_DE_METODO`/`TIPOS_DE_PAGAMENTO`) e termos de direção.
 *
 * Não são contraparte: são o nome do instrumento. Servem só para AVISAR quando a palavra
 * escolhida tende a alcançar lançamentos de contrapartes diferentes — o usuário segue se
 * quiser, e vê o alcance antes.
 */
const ROTULOS_ESTRUTURAIS = new Set([
  'pix',
  'pix recebido',
  'pix enviado',
  'ted',
  'doc',
  'boleto',
  'transferencia',
  'transferencia/pix',
  'transferencia bancaria',
  'saldo mercado pago',
  'cartao de credito',
  'cartao de debito',
  'cartao visa',
  'cartao mastercard',
  'cartao elo',
  'cartao amex',
  'cartao hipercard',
  'cartao diners',
  'debito automatico',
  'caixa eletronico',
  'carteira digital',
  'voucher',
  'recebido',
  'enviado',
  'pagamento',
  'compra',
  'saldo',
]);

/** A palavra escolhida é um rótulo de instrumento (aviso, nunca bloqueio)? */
export const ehRotuloEstrutural = (texto: string): boolean =>
  ROTULOS_ESTRUTURAIS.has(normalizarNome(texto));
// ⚙️ [FIM: LIB - CATEGORIZER - VALIDAR CHAVE DA REGRA]

// ⚙️ [INÍCIO: LIB - CATEGORIZER - ALCANCE DA REGRA]
export interface AlcanceDaRegra {
  total: number;
  despesas: number;
  receitas: number;
  transferencias: number;
  /** Nomes distintos que casariam hoje (até 5) — o usuário vê o que está pegando. */
  nomes: string[];
}

/**
 * Quantos lançamentos JÁ existentes a palavra alcançaria (§45).
 *
 * Usa o MESMO casamento do motor (`chaveCasa`), sobre o mesmo texto que a regra compara — o
 * fator de contraparte, com a descrição como reserva. É a informação que substitui o antigo
 * bloqueio de "nome genérico": o usuário decide com o número na mão.
 */
// ⚙️ [FIM: LIB - CATEGORIZER - ALCANCE DA REGRA]
// ⚙️ [INÍCIO: LIB - CATEGORIZER - ALCANCE DA REGRA]
export function alcanceDaRegra(
  chave: string,
  transactions: Transaction[],
  type: CategoryRule['type'] = 'both',
): AlcanceDaRegra {
  const alvo = normalizarNome(textoDaChave(chave));
  const alcance: AlcanceDaRegra = {
    total: 0,
    despesas: 0,
    receitas: 0,
    transferencias: 0,
    nomes: [],
  };
  if (!alvo) return alcance;

  // Regra de transferencia (§47) alcanca QUALQUER tipo: a ponta unica importada entra como
  // receita/despesa e passa a valer como transferencia — o usuario ve o total que sera convertido
  // ao marcar "aplicar aos anteriores" (a conversao reacerta o efeito no saldo).
  const semFiltroDeTipo = type === 'both' || type === 'transfer';
  for (const item of transactions) {
    if (!semFiltroDeTipo && item.type !== type) continue;
    const nome = normalizarNome(fatorPreferencial(item.counterparties)?.name ?? item.description);
    if (!chaveCasa(alvo, nome)) continue;
    alcance.total += 1;
    if (item.type === 'expense') alcance.despesas += 1;
    else if (item.type === 'income') alcance.receitas += 1;
    else alcance.transferencias += 1;
    if (alcance.nomes.length < 5) alcance.nomes.push(item.description);
  }
  return alcance;
}

/**
 * Categoria sugerida por uma regra persistida para um texto (mesma ideia do backend:
 * sobrevive à evolução da legenda). Usado no preview de importações por arquivo.
 */
// ⚙️ [FIM: LIB - CATEGORIZER - ALCANCE DA REGRA]
// ⚙️ [INÍCIO: LIB - CATEGORIZER - RULE CATEGORY ID]
/**
 * Regra persistida que casa com o texto (mesma ordem do motor do servidor: `kind` mais específico
 * primeiro). Regras `transfer` (§47) casam QUALQUER tipo — a direção de uma ponta única importada é
 * leitura nossa, não fato do extrato —, por isso a regra existe: converter na próxima importação.
 */
export function regraCasada(
  description: string,
  type: Transaction['type'],
  rules: CategoryRule[] = [],
  source?: string,
): CategoryRule | undefined {
  const texto = normalizarNome(description);
  if (!texto) return undefined;
  const candidatas = rules
    .filter(
      (regra) =>
        regra.active &&
        regra.categoryId &&
        (regra.type === 'both' || regra.type === 'transfer' || regra.type === type) &&
        // Mesma regra do backend (§45): regra sem `source` vale para todos; com `source`,
        // só para a origem dela. Sem isto, uma regra restrita ao MP vazaria para o arquivo.
        (!regra.source || !source || regra.source === source),
    )
    .sort((a, b) => (PESO_DO_FATOR[a.kind as Counterparty['kind']] ?? 9) - (PESO_DO_FATOR[b.kind as Counterparty['kind']] ?? 9));
  for (const regra of candidatas) {
    if (casaTexto(regra, texto)) return regra;
  }
  return undefined;
}

/**
 * Categoria sugerida por uma regra persistida para um texto (mesma ideia do backend:
 * sobrevive à evolução da legenda). Usado no preview de importações por arquivo.
 */
export function ruleCategoryId(
  description: string,
  type: Transaction['type'],
  rules: CategoryRule[] = [],
  source?: string,
): string | undefined {
  return regraCasada(description, type, rules, source)?.categoryId;
}
// ⚙️ [FIM: LIB - CATEGORIZER - RULE CATEGORY ID]

// ⚙️ [FIM: LIB - CATEGORIZER]

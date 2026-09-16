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

/** Aprendizado: reaproveita a categoria de uma transação anterior com a mesma descrição. */
export function learnCategoryId(
  description: string,
  type: Transaction['type'],
  transactions: Transaction[],
): string | undefined {
  const key = normalizeText(description);
  if (!key) return undefined;
  const match = transactions.find(
    (t) => normalizeText(t.description) === key && t.type === type,
  );
  return match?.categoryId;
}

/**
 * Sugere uma categoria pelo DICIONÁRIO semeado no servidor (`keywords`), respeitando o tipo.
 *
 * A ordem é a `priority` (menor primeiro): "mercado livre" decide antes de "mercado". A palavra
 * e a categoria precisam ser compatíveis com o tipo. Sem `keywords` (ainda não hidratado), não
 * sugere nada — o chamador cai no fallback.
 */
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
export type CategoryDecisionSource = 'rule' | 'learned' | 'keyword' | 'fallback';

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

  const learned = learnCategoryId(description, type, transactions);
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
  unknown: 'lançamento',
};

/** Fator preferencial entre os detectados pela sincronização. */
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

function casaTexto(regra: CategoryRule, texto: string): boolean {
  const alvo = normalizarNome(regra.matchKey || regra.pattern);
  if (!alvo || !texto) return false;
  if (alvo === texto) return true;
  const candidatos = [alvo, ...(regra.aliases ?? []).map(normalizarNome)];
  for (const candidato of candidatos) {
    if (candidato.length >= 4 && (texto.includes(candidato) || candidato.includes(texto))) return true;
  }
  return similaridadeDeNomes(alvo, texto) >= 0.6;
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
  const texto = normalizarNome(description);
  if (!texto) return undefined;
  const candidatas = rules
    .filter(
      (regra) =>
        regra.active &&
        regra.categoryId &&
        (regra.type === 'both' || regra.type === type) &&
        // Mesma regra do backend (§45): regra sem `source` vale para todos; com `source`,
        // só para a origem dela. Sem isto, uma regra restrita ao MP vazaria para o arquivo.
        (!regra.source || !source || regra.source === source),
    )
    .sort((a, b) => (PESO_DO_FATOR[a.kind as Counterparty['kind']] ?? 9) - (PESO_DO_FATOR[b.kind as Counterparty['kind']] ?? 9));
  for (const regra of candidatas) {
    if (casaTexto(regra, texto)) return regra.categoryId;
  }
  return undefined;
}


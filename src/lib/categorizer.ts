import type { Category, CategoryRule, Counterparty, Transaction } from '../types/index.ts';

interface Rule {
  categoryName: string;
  terms: string[];
}

const normalize = (value: string): string =>
  value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/**
 * Regras de categorização automática por palavras-chave na descrição.
 * A ordem importa: a primeira regra que casar vence.
 */
const RULES: Rule[] = [
  { categoryName: 'Salário', terms: ['salario', 'folha de pagamento', 'pagamento salario', 'provento', '13o', 'decimo terceiro'] },
  { categoryName: 'Freelance', terms: ['freelance', 'consultoria', 'honorario', 'projeto', 'prestacao de servico'] },
  { categoryName: 'Investimentos', terms: ['dividendo', 'rendimento', 'aplicacao', 'cdb', 'tesouro', 'fii', 'juros', 'resgate'] },
  { categoryName: 'Assinaturas', terms: ['netflix', 'spotify', 'amazon prime', 'disney', 'hbo', 'globoplay', 'youtube', 'icloud', 'deezer', 'crunchyroll', 'assinatura', 'google one'] },
  { categoryName: 'Alimentação', terms: ['supermercado', 'mercado', 'carrefour', 'extra', 'pao de acucar', 'assai', 'atacadao', 'ifood', 'restaurante', 'lanchonete', 'padaria', 'burger', 'pizza', 'delivery', 'mcdonald', 'outback'] },
  { categoryName: 'Transporte', terms: ['uber', '99 ', 'cabify', 'posto', 'combustivel', 'gasolina', 'etanol', 'estacionamento', 'pedagio', 'metro', 'bilhete unico', 'sem parar'] },
  { categoryName: 'Saúde', terms: ['farmacia', 'drogasil', 'drogaria', 'plano de saude', 'unimed', 'consulta', 'clinica', 'laboratorio', 'dentista', 'hospital'] },
  { categoryName: 'Moradia', terms: ['aluguel', 'condominio', 'energia', 'enel', 'cemig', 'equatorial', 'internet', 'vivo', 'claro', 'agua', 'sabesp', 'gas ', 'iptu', 'manutencao', 'faxina'] },
  { categoryName: 'Educação', terms: ['curso', 'udemy', 'alura', 'faculdade', 'mensalidade escolar', 'livraria', 'treinamento', 'escola'] },
  { categoryName: 'Lazer', terms: ['cinema', 'academia', 'ingresso', 'show', 'steam', 'playstation', 'viagem', 'hotel', 'parque', 'smart fit'] },
  { categoryName: 'Compras', terms: ['amazon', 'mercado livre', 'shopee', 'aliexpress', 'zara', 'renner', 'riachuelo', 'centauro', 'roupa', 'eletronic', 'magazine', 'casas bahia'] },
  { categoryName: 'Impostos', terms: ['imposto', 'irrf', 'receita federal', 'das ', 'simples nacional', 'tributo', 'taxa '] },
];

/** Aprendizado: reaproveita a categoria de uma transação anterior com a mesma descrição. */
export function learnCategoryId(
  description: string,
  type: Transaction['type'],
  transactions: Transaction[],
): string | undefined {
  const key = normalize(description.trim());
  if (!key) return undefined;
  const match = transactions.find((t) => normalize(t.description.trim()) === key && t.type === type);
  return match?.categoryId;
}

/** Sugere uma categoria por palavras-chave, respeitando o tipo (receita/despesa). */
export function suggestCategoryId(
  description: string,
  type: Transaction['type'],
  categories: Category[],
): string | undefined {
  const text = normalize(description);
  if (!text) return undefined;

  for (const rule of RULES) {
    const hit = rule.terms.some((term) => text.includes(normalize(term)));
    if (!hit) continue;
    const category = categories.find(
      (c) => c.name === rule.categoryName && (c.type === type || c.type === 'both'),
    );
    if (category) return category.id;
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
): string {
  return resolveCategory(description, type, categories, transactions, rules, source).categoryId;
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
): CategoryDecision {
  const byRule = ruleCategoryId(description, type, rules, source);
  if (byRule) return { categoryId: byRule, source: 'rule' };

  const learned = learnCategoryId(description, type, transactions);
  if (learned) return { categoryId: learned, source: 'learned' };

  const suggested = suggestCategoryId(description, type, categories);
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


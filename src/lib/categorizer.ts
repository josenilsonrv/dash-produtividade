import type { Category, Transaction } from '../types/index.ts';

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
 * Melhor categoria para uma descrição: aprendizado > palavras-chave > fallback do tipo.
 */
export function bestCategoryId(
  description: string,
  type: Transaction['type'],
  categories: Category[],
  transactions: Transaction[],
): string {
  const learned = learnCategoryId(description, type, transactions);
  if (learned) return learned;
  const suggested = suggestCategoryId(description, type, categories);
  if (suggested) return suggested;
  const fallback = categories.find((c) => (type === 'income' ? c.type === 'income' : c.type === 'expense'));
  return fallback?.id ?? (type === 'income' ? 'cat8' : 'cat2');
}

import type { Transaction } from '../types/index.ts';

/**
 * Deduplicação de importações (§43).
 *
 * Prioridade: External ID → FITID (OFX) → Hash → Similaridade.
 * Nada é descartado silenciosamente: cada correspondência vem com o NÍVEL e o
 * lançamento existente que casou, para o usuário decidir na conciliação.
 */

export type DuplicateLevel = 'externalId' | 'fitid' | 'hash' | 'similar';

export interface DuplicateMatch {
  level: DuplicateLevel;
  /** Lançamento já existente que casou. */
  transactionId: string;
}

/** Campos que uma linha importada pode trazer além do lançamento. */
export interface DedupCandidate {
  externalId?: string;
  fitid?: string;
}

export type DedupSource = Pick<Transaction, 'workspaceId' | 'accountId' | 'date' | 'amount' | 'description'> & {
  /** Compra de cartão não tem conta: é o cartão o portador (§P2). */
  cardId?: string;
};

/**
 * Portador do lançamento: a CONTA quando existe, senão o CARTÃO (§P2).
 *
 * Espelho de `backend/app/domain/dedup.py::_portador`. Sem isto, dois cartões diferentes com a
 * mesma data/valor/descrição colidiriam e a compra de cartão seria comparada com a conta errada.
 */
const portador = (t: Pick<DedupSource, 'accountId' | 'cardId'>): string => t.accountId || t.cardId || '';

const pad = (n: number): string => String(n).padStart(2, '0');

const addDays = (iso: string, days: number): string => {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d + days);
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
};

/** Normaliza texto para comparação: sem acento, sem pontuação, espaços únicos. */
export const normalizeText = (value: string): string =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Hash determinístico (djb2) de uma string.
 *
 * Exportado para o teste de PARIDADE com `backend/app/domain/dedup.py`: os dois lados
 * precisam produzir exatamente o mesmo hash para a deduplicação coincidir.
 */
export const hashString = (value: string): string => {
  let hash = 5381;
  for (let i = 0; i < value.length; i += 1) {
    hash = ((hash << 5) + hash + value.charCodeAt(i)) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
};

/**
 * Hash do lançamento: workspace + portador + data + valor + descrição normalizada.
 * É o terceiro critério da prioridade de duplicidade.
 */
export const transactionHash = (t: DedupSource): string =>
  hashString(
    [t.workspaceId ?? '', portador(t), t.date, t.amount.toFixed(2), normalizeText(t.description)].join('|'),
  );

const tokens = (value: string): Set<string> =>
  new Set(normalizeText(value).split(' ').filter((word) => word.length > 2));

/** Similaridade de Jaccard entre duas descrições (0 a 1). */
export function descriptionSimilarity(a: string, b: string): number {
  const ta = tokens(a);
  const tb = tokens(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let intersection = 0;
  ta.forEach((token) => {
    if (tb.has(token)) intersection += 1;
  });
  return intersection / (ta.size + tb.size - intersection);
}

/** Acima disso a linha é tratada como "possível correspondência". */
export const SIMILARITY_THRESHOLD = 0.6;

/** Nome legível de cada nível (usado no histórico e na conciliação). */
export const DUPLICATE_LEVEL_LABEL: Record<DuplicateLevel, string> = {
  externalId: 'ID externo',
  fitid: 'FITID',
  hash: 'Hash',
  similar: 'Similaridade',
};

/** Janela (em dias) usada na comparação por similaridade. */
export const SIMILARITY_WINDOW_DAYS = 3;

/**
 * Mesmo workspace — é o que impede o FITID/ID externo de outro workspace (ou de outra
 * empresa) ser tratado como duplicata. O mesmo arquivo importado em duas empresas tem
 * FITIDs iguais, mas são lançamentos diferentes.
 */
const sameWorkspace = (a: DedupSource, b: DedupSource): boolean =>
  (a.workspaceId ?? '') === (b.workspaceId ?? '');

/** Procura a melhor correspondência de um candidato entre os lançamentos existentes. */
export function findDuplicate(
  candidate: DedupSource & DedupCandidate,
  existing: Transaction[],
): DuplicateMatch | null {
  // 1) External ID
  if (candidate.externalId) {
    const hit = existing.find(
      (t) => t.externalId && t.externalId === candidate.externalId && sameWorkspace(t, candidate),
    );
    if (hit) return { level: 'externalId', transactionId: hit.id };
  }

  // 2) FITID (identificador do OFX)
  if (candidate.fitid) {
    const hit = existing.find(
      (t) => t.fitid && t.fitid === candidate.fitid && sameWorkspace(t, candidate),
    );
    if (hit) return { level: 'fitid', transactionId: hit.id };
  }

  const sameAccount = existing.filter(
    (t) => portador(t) === portador(candidate) && sameWorkspace(t, candidate),
  );

  // 3) Hash exato
  const hash = transactionHash(candidate);
  const byHash = sameAccount.find((t) => transactionHash(t) === hash);
  if (byHash) return { level: 'hash', transactionId: byHash.id };

  // 4) Similaridade (mesmo valor e data próxima)
  const from = addDays(candidate.date, -SIMILARITY_WINDOW_DAYS);
  const to = addDays(candidate.date, SIMILARITY_WINDOW_DAYS);

  let best: { level: DuplicateLevel; transactionId: string; score: number } | null = null;
  for (const t of sameAccount) {
    if (t.date < from || t.date > to) continue;
    if (Math.abs(t.amount - candidate.amount) >= 0.01) continue;
    const score = descriptionSimilarity(t.description, candidate.description);
    if (score >= SIMILARITY_THRESHOLD && (!best || score > best.score)) {
      best = { level: 'similar', transactionId: t.id, score };
    }
  }

  return best ? { level: best.level, transactionId: best.transactionId } : null;
}

export interface DedupResult<T> {
  /** Linhas realmente novas. */
  unique: T[];
  /** Linhas que casaram com algo existente, com o nível da correspondência. */
  duplicates: { item: T; match: DuplicateMatch }[];
}

/**
 * Separa as linhas novas das que já existem.
 *
 * O mesmo arquivo importado duas vezes cai tudo em `duplicates`, porque as linhas
 * da primeira importação já estão em `existing`.
 */
export function classifyCandidates<
  T extends DedupSource & DedupCandidate,
>(candidates: T[], existing: Transaction[]): DedupResult<T> {
  const unique: T[] = [];
  const duplicates: { item: T; match: DuplicateMatch }[] = [];

  candidates.forEach((candidate) => {
    const match = findDuplicate(candidate, existing);
    if (match) duplicates.push({ item: candidate, match });
    else unique.push(candidate);
  });

  return { unique, duplicates };
}

/** Resumo por nível, usado no histórico de importação. */
export const summarizeLevels = (duplicates: { match: DuplicateMatch }[]): Record<DuplicateLevel, number> => {
  const base: Record<DuplicateLevel, number> = { externalId: 0, fitid: 0, hash: 0, similar: 0 };
  duplicates.forEach(({ match }) => {
    base[match.level] += 1;
  });
  return base;
};

/**
 * Duplicata ENTRE CONTAS (§R4) — porte de `domain/dedup.py::find_duplicate_entre_contas`.
 *
 * O comparador normal (`findDuplicate`) exige a MESMA conta — e é por isso que Mercado Pago,
 * banco (Open Finance) e arquivo nunca se enxergavam, mesmo sendo o mesmo dinheiro. Aqui a
 * comparação ignora a conta: mesmo workspace, valor igual (±1 centavo), data a até 3 dias e
 * descrição compatível.
 *
 * A própria conta NÃO entra: isso é o dedup normal.
 */
export function findDuplicateEntreContas(
  candidate: DedupSource & DedupCandidate,
  existing: Transaction[],
): DuplicateMatch | null {
  // Compra de CARTÃO fica fora da comparação CRUZADA (§P2): o portador é o cartão e o dedup
  // normal (por cartão) já cuida. Sem isto, dois cartões diferentes com a mesma compra virariam
  // "duplicata" — exatamente o problema que o P2 corrige.
  if (candidate.cardId) return null;

  const from = addDays(candidate.date, -SIMILARITY_WINDOW_DAYS);
  const to = addDays(candidate.date, SIMILARITY_WINDOW_DAYS);

  let best: { transactionId: string; score: number } | null = null;
  for (const t of existing) {
    if (!sameWorkspace(t, candidate)) continue;
    if (t.cardId) continue;
    if (portador(t) === portador(candidate)) continue;
    if (t.date < from || t.date > to) continue;
    if (Math.abs(t.amount - candidate.amount) >= 0.01) continue;
    const score = descriptionSimilarity(t.description, candidate.description);
    if (score >= SIMILARITY_THRESHOLD && (!best || score > best.score)) {
      best = { transactionId: t.id, score };
    }
  }

  return best ? { level: 'similar', transactionId: best.transactionId } : null;
}

/**
 * `classifyCandidates` + a duplicata ENTRE CONTAS (§R4).
 *
 * Primeiro roda o dedup normal (mesma conta); o que sobra é comparado com as outras contas.
 */
export function classifyCandidatesCruzado<T extends DedupSource & DedupCandidate>(
  candidates: T[],
  existing: Transaction[],
): DedupResult<T> {
  const { unique, duplicates } = classifyCandidates(candidates, existing);
  const novos: T[] = [];

  unique.forEach((candidate) => {
    const match = findDuplicateEntreContas(candidate, existing);
    if (match) duplicates.push({ item: candidate, match });
    else novos.push(candidate);
  });

  return { unique: novos, duplicates };
}

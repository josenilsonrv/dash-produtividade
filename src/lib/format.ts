// ⚙️ [INÍCIO: LIB - FORMAT]
/** Formatação de valores e datas no padrão pt-BR. */

export const formatCurrency = (value: number): string =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);

export const formatDate = (date: string): string =>
  new Date(`${date}T00:00:00`).toLocaleDateString('pt-BR');

export const formatDateShort = (date: string): string =>
  new Date(`${date}T00:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });

/**
 * Hora (`HH:MM`) do instante ISO do lançamento — vazio quando não houver hora.
 *
 * O `occurredAt` chega com o fuso do provedor (`...-03:00`), então convertemos para o fuso do
 * navegador. Valor ausente/ inválido devolve `''` e a tela mostra `—`, sem inventar hora.
 */
export const formatTime = (occurredAt?: string): string => {
  if (!occurredAt) return '';
  const instante = new Date(occurredAt);
  if (Number.isNaN(instante.getTime())) return '';
  return instante.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
};

/** Retorna a chave do mês atual no formato `YYYY-MM`. */
export const getCurrentMonth = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

/** Converte `2025-01` em `Janeiro 2025`. */
export const formatMonthLabel = (monthKey: string): string => {
  const [year, month] = monthKey.split('-');
  const date = new Date(Number(year), Number(month) - 1, 1);
  const label = date.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  return label.charAt(0).toUpperCase() + label.slice(1);
};

/** Meses (`YYYY-MM`) presentes em uma lista de datas, do mais recente ao mais antigo. */
export const monthsFromDates = (dates: string[]): string[] =>
  Array.from(new Set(dates.map((date) => date.slice(0, 7)))).sort().reverse();

/** Lista as chaves de mês (`YYYY-MM`) dos últimos `count` meses, do mais antigo ao atual. */
export const lastMonths = (count: number): string[] => {
  const months: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() - i);
    months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  return months;
};

/** Data de hoje no formato `YYYY-MM-DD` (para inputs date). */
export const todayISO = (): string => new Date().toISOString().split('T')[0];

/**
 * Percentual SEGURO: `parte / total * 100`, com `0` quando não há base (total zero ou inválido).
 *
 * Existe porque dividir por zero devolve `NaN`, e `NaN` vaza para a tela como "NaN%" — foi o que
 * acontecia na carteira de investimentos VAZIA (`totalReturn / totalInvested`). Toda porcentagem do
 * app passa por aqui: um `0` é a resposta honesta ("nada a calcular"), não uma marca quebrada.
 */
export const percentual = (parte: number, total: number): number =>
  Number.isFinite(parte) && Number.isFinite(total) && total !== 0 ? (parte / total) * 100 : 0;

/** Percentual no padrão pt-BR (ex.: `6,2%`); valor não finito vira `0`. */
export const formatPercent = (value: number, digits = 1): string =>
  `${(Number.isFinite(value) ? value : 0).toFixed(digits).replace('.', ',')}%`;
// ⚙️ [FIM: LIB - FORMAT]

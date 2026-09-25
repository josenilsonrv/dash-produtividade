// ⚙️ [INÍCIO: LIB - TAX]
import type { DreResult } from './dre.ts';
import type { TaxProfile, TaxRegime } from '../types/index.ts';

/**
 * Motor do PLANEJAMENTO TRIBUTÁRIO.
 *
 * Princípios (para não afirmar o que não dá para afirmar):
 * 1. Os PERCENTUAIS vêm do perfil salvo pelo usuário — nenhuma tabela legal é
 *    embutida, porque alíquotas e faixas mudam por lei e variam por atividade.
 * 2. Os VALORES-BASE vêm de dados reais: DRE dos meses com movimento e a folha
 *    cadastrada (Colaboradores + Pró-labore).
 * 3. O resultado é ESTIMATIVA GERENCIAL, não apuração fiscal.
 */

// ⚙️ [INÍCIO: LIB - TAX - TAX REGIME META]
export interface TaxRegimeMeta {
  id: TaxRegime;
  label: string;
  short: string;
  /** Base do tributo principal do regime. */
  basis: 'revenue' | 'profit' | 'fixed';
  /** Como a estimativa é montada — texto exibido na tela. */
  description: string;
}

export const TAX_REGIMES: TaxRegimeMeta[] = [
  {
    id: 'mei',
    label: 'MEI',
    short: 'MEI',
    basis: 'fixed',
    description: 'Valor fixo mensal (DAS-MEI), independente do faturamento.',
  },
  {
    id: 'simples',
    label: 'Simples Nacional',
    short: 'Simples',
    basis: 'revenue',
    description: 'Alíquota efetiva informada sobre o faturamento (DAS).',
  },
  {
    id: 'presumido',
    label: 'Lucro Presumido',
    short: 'Presumido',
    basis: 'profit',
    description: 'IRPJ/CSLL sobre a presunção de lucro + tributos sobre a receita e a folha.',
  },
  {
    id: 'real',
    label: 'Lucro Real',
    short: 'Real',
    basis: 'profit',
    description: 'IRPJ/CSLL sobre o lucro apurado + tributos sobre a receita e a folha.',
  },
];

export const getRegimeMeta = (id: TaxRegime): TaxRegimeMeta =>
  TAX_REGIMES.find((regime) => regime.id === id) ?? TAX_REGIMES[1];

/**
 * Valores de REFERÊNCIA usados apenas como placeholder nos campos, para o usuário
 * não começar do zero. Não são gravados e não substituem a orientação do contador.
 */
export const TAX_REFERENCE: Record<TaxRegime, Partial<Record<keyof TaxProfile, number>>> = {
  mei: { meiMonthlyAmount: 76 },
  simples: { effectiveRate: 6 },
  presumido: { presumedRate: 32, irpjRate: 15, csllRate: 9, revenueTaxRate: 3.65, payrollBurden: 20 },
  real: { irpjRate: 15, csllRate: 9, revenueTaxRate: 9.25, payrollBurden: 20 },
};

// ============ PROJEÇÃO ANUAL A PARTIR DA DRE REAL ============
// ⚙️ [FIM: LIB - TAX - TAX REGIME META]

// ⚙️ [INÍCIO: LIB - TAX - TAX PROJECTION]
export interface TaxProjection {
  /** Meses COM MOVIMENTO usados como base (transparência do cálculo). */
  monthsUsed: number;
  annualRevenue: number;
  annualCosts: number;
  annualExpenses: number;
  annualProfit: number;
  /** Folha mensal real (Colaboradores + Pró-labore). */
  monthlyPayroll: number;
  annualPayroll: number;
}

/**
 * Projeta 12 meses: (soma do período ÷ meses com movimento) × 12.
 * Sem nenhum mês com movimento, tudo permanece zero e a tela mostra estado vazio.
 */
// ⚙️ [FIM: LIB - TAX - TAX PROJECTION]
// ⚙️ [INÍCIO: LIB - TAX - PROJECT ANNUAL]
export function projectAnnual(dreMonths: DreResult[], payrollPerMonth: number): TaxProjection {
  const used = dreMonths.filter((month) => month.hasData);
  const factor = used.length > 0 ? 12 / used.length : 0;
  const sum = (pick: (month: DreResult) => number): number =>
    used.reduce((total, month) => total + pick(month), 0) * factor;

  return {
    monthsUsed: used.length,
    annualRevenue: sum((month) => month.totals.grossRevenue),
    annualCosts: sum((month) => month.totals.costs),
    annualExpenses: sum((month) => month.totals.operatingExpenses),
    annualProfit: sum((month) => month.totals.netResult),
    monthlyPayroll: payrollPerMonth,
    annualPayroll: payrollPerMonth * 12,
  };
}

// ============ SUGESTÕES A PARTIR DOS DADOS REAIS ============
// ⚙️ [FIM: LIB - TAX - PROJECT ANNUAL]

// ⚙️ [INÍCIO: LIB - TAX - TAX SUGGESTION]
export interface TaxSuggestion {
  /** Alíquota efetiva (%) = tributos pagos ÷ receita bruta do período. */
  effectiveRate: number;
  taxesPaid: number;
  grossRevenue: number;
  monthsUsed: number;
}

/**
 * Segundo momento de cálculo: em vez de o usuário adivinhar a alíquota, ela é
 * SUGERIDA pelo que já foi efetivamente pago (categoria de imposto na DRE)
 * dividido pela receita bruta do mesmo período.
 */
// ⚙️ [FIM: LIB - TAX - TAX SUGGESTION]
// ⚙️ [INÍCIO: LIB - TAX - SUGGEST EFFECTIVE RATE]
export function suggestEffectiveRate(dreMonths: DreResult[]): TaxSuggestion {
  const used = dreMonths.filter((month) => month.hasData);
  const grossRevenue = used.reduce((total, month) => total + month.totals.grossRevenue, 0);
  const taxesPaid = used.reduce((total, month) => total + month.totals.deductions, 0);

  return {
    effectiveRate: grossRevenue > 0 ? (taxesPaid / grossRevenue) * 100 : 0,
    taxesPaid,
    grossRevenue,
    monthsUsed: used.length,
  };
}

// ============ SIMULAÇÃO E COMPARATIVO ============
// ⚙️ [FIM: LIB - TAX - SUGGEST EFFECTIVE RATE]

// ⚙️ [INÍCIO: LIB - TAX - TAX ESTIMATE]
export interface TaxEstimate {
  regime: TaxRegime;
  label: string;
  basis: TaxRegimeMeta['basis'];
  /** Base de cálculo do ano (faturamento, lucro presumido/apurado ou DAS fixo). */
  baseAmount: number;
  /** Carga estimada no ano. */
  tax: number;
  /** Carga ÷ faturamento projetado, em %. */
  effectiveRateOnRevenue: number;
  /** Resultado projetado após a carga estimada. */
  netAfterTax: number;
  /** Regime declarado no perfil. */
  isCurrent: boolean;
  /** Menor carga entre os regimes comparados. */
  isBest: boolean;
}

/**
 * Carga do regime. Observações de método (nada implícito):
 * - No Simples a folha já está embutida no DAS (anexos III/IV), então os encargos
 *   sobre folha NÃO são somados — evita contar o mesmo valor duas vezes.
 * - No Presumido/Real os encargos patronais são somados por fora.
 */
// ⚙️ [FIM: LIB - TAX - TAX ESTIMATE]
// ⚙️ [INÍCIO: LIB - TAX - TAX OF]
function taxOf(
  regime: TaxRegime,
  profile: TaxProfile,
  projection: TaxProjection,
): { baseAmount: number; tax: number } {
  const revenueTax = (projection.annualRevenue * profile.revenueTaxRate) / 100;
  const payrollTax = (projection.annualPayroll * profile.payrollBurden) / 100;

  switch (regime) {
    case 'mei': {
      const tax = profile.meiMonthlyAmount * 12;
      return { baseAmount: tax, tax };
    }
    case 'simples': {
      const tax = (projection.annualRevenue * profile.effectiveRate) / 100;
      return { baseAmount: projection.annualRevenue, tax };
    }
    case 'presumido': {
      const baseAmount = (projection.annualRevenue * profile.presumedRate) / 100;
      const tax = (baseAmount * (profile.irpjRate + profile.csllRate)) / 100 + revenueTax + payrollTax;
      return { baseAmount, tax };
    }
    case 'real':
    default: {
      const baseAmount = Math.max(projection.annualProfit, 0);
      const tax = (baseAmount * (profile.irpjRate + profile.csllRate)) / 100 + revenueTax + payrollTax;
      return { baseAmount, tax };
    }
  }
}

/** Compara os quatro regimes sobre a MESMA projeção; `isBest` marca a menor carga. */
// ⚙️ [FIM: LIB - TAX - TAX OF]
// ⚙️ [INÍCIO: LIB - TAX - COMPARE REGIMES]
export function compareRegimes(profile: TaxProfile, projection: TaxProjection): TaxEstimate[] {
  const estimates = TAX_REGIMES.map((meta) => {
    const { baseAmount, tax } = taxOf(meta.id, profile, projection);
    return {
      regime: meta.id,
      label: meta.label,
      basis: meta.basis,
      baseAmount,
      tax,
      effectiveRateOnRevenue: projection.annualRevenue > 0 ? (tax / projection.annualRevenue) * 100 : 0,
      netAfterTax: projection.annualProfit - tax,
      isCurrent: meta.id === profile.regime,
      isBest: false,
    };
  });

  const best = estimates.reduce(
    (lowest, item) => (item.tax < lowest.tax ? item : lowest),
    estimates[0],
  );

  return estimates.map((item) => ({ ...item, isBest: item.regime === best.regime }));
}

// ============ CALENDÁRIO DE OBRIGAÇÕES ============
// ⚙️ [FIM: LIB - TAX - COMPARE REGIMES]

// ⚙️ [INÍCIO: LIB - TAX - TAX OBLIGATION]
export interface TaxObligation {
  id: string;
  label: string;
  /** Regra de vencimento em texto, para o usuário conferir a data. */
  rule: string;
  /** Competência (`YYYY-MM`) a que se refere. */
  competence: string;
  dueDate: string;
  regimes: TaxRegime[];
}

const pad = (value: number): string => String(value).padStart(2, '0');
const toISO = (year: number, month: number, day: number): string =>
  `${year}-${pad(month)}-${pad(day)}`;
const lastDayOfMonth = (year: number, month: number): number => new Date(year, month, 0).getDate();
const isWeekend = (year: number, month: number, day: number): boolean => {
  const weekday = new Date(year, month - 1, day).getDay();
  return weekday === 0 || weekday === 6;
};

/** Dia `day` recuando para o dia útil anterior quando cair em sábado/domingo. */
const businessDayOnOrBefore = (year: number, month: number, day: number): string => {
  let current = Math.min(day, lastDayOfMonth(year, month));
  while (isWeekend(year, month, current)) current -= 1;
  return toISO(year, month, current);
};

const lastBusinessDay = (year: number, month: number): string =>
  businessDayOnOrBefore(year, month, lastDayOfMonth(year, month));

/** Dias entre a data de referência e o vencimento (negativo = já venceu). */
export const daysUntil = (dueDate: string, fromISO: string): number => {
  const [y1, m1, d1] = dueDate.split('-').map(Number);
  const [y2, m2, d2] = fromISO.split('-').map(Number);
  return Math.round((Date.UTC(y1, m1 - 1, d1) - Date.UTC(y2, m2 - 1, d2)) / 86400000);
};

/**
 * Próximos vencimentos do regime, com as datas CALCULADAS no calendário real a
 * partir da competência. Obrigações municipais/estaduais ficam nas anotações do perfil.
 */
// ⚙️ [FIM: LIB - TAX - TAX OBLIGATION]
// ⚙️ [INÍCIO: LIB - TAX - BUILD TAX CALENDAR]
export function buildTaxCalendar(regime: TaxRegime, months = 12, from: Date = new Date()): TaxObligation[] {
  const fromISO = toISO(from.getFullYear(), from.getMonth() + 1, from.getDate());
  const list: TaxObligation[] = [];

  for (let index = 0; index < months; index += 1) {
    const total = from.getFullYear() * 12 + from.getMonth() + index;
    const year = Math.floor(total / 12);
    const month = (total % 12) + 1;
    const competence = `${year}-${pad(month)}`;

    // Competência + 1 mês: é quando o tributo do mês vence.
    const nextTotal = year * 12 + month;
    const dueYear = Math.floor(nextTotal / 12);
    const dueMonth = (nextTotal % 12) + 1;

    if (regime === 'simples' || regime === 'mei') {
      list.push({
        id: `das-${competence}`,
        label: regime === 'mei' ? 'DAS-MEI' : 'DAS (Simples Nacional)',
        rule: 'Dia 20 do mês seguinte (antecipado ao dia útil anterior se cair em fim de semana)',
        competence,
        dueDate: businessDayOnOrBefore(dueYear, dueMonth, 20),
        regimes: ['simples', 'mei'],
      });
    } else {
      list.push({
        id: `inss-${competence}`,
        label: 'INSS patronal (folha)',
        rule: 'Dia 20 do mês seguinte (antecipado ao dia útil anterior se cair em fim de semana)',
        competence,
        dueDate: businessDayOnOrBefore(dueYear, dueMonth, 20),
        regimes: ['presumido', 'real'],
      });
      list.push({
        id: `pis-cofins-${competence}`,
        label: 'PIS/COFINS',
        rule: 'Dia 25 do mês seguinte (antecipado ao dia útil anterior se cair em fim de semana)',
        competence,
        dueDate: businessDayOnOrBefore(dueYear, dueMonth, 25),
        regimes: ['presumido', 'real'],
      });
    }

    // IRPJ/CSLL trimestral: apurado no fim de mar/jun/set/dez, pago no mês seguinte.
    if ((regime === 'presumido' || regime === 'real') && month % 3 === 0) {
      const quarter = month / 3;
      list.push({
        id: `irpj-csll-${year}-T${quarter}`,
        label: `IRPJ/CSLL — ${quarter}º trimestre/${year}`,
        rule: 'Último dia útil do mês seguinte ao encerramento do trimestre',
        competence,
        dueDate: lastBusinessDay(dueYear, dueMonth),
        regimes: ['presumido', 'real'],
      });
    }
  }

  return list
    .filter((obligation) => obligation.dueDate >= fromISO)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}
// ⚙️ [FIM: LIB - TAX - BUILD TAX CALENDAR]


// ⚙️ [FIM: LIB - TAX]

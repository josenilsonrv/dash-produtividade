// ⚙️ [INÍCIO: LIB - PATRIMONY]
import type { Account, Investment, PatrimonyItem } from '../types/index.ts';
import { saldoEmContasCorrentes } from './saldo.ts';

/**
 * Patrimônio (§22): Ativos − Passivos = Patrimônio Líquido.
 *
 * Ativos = **contas categorizadas como "Investimento" + bens/itens manuais**. As demais contas
 * **não entram**: o dinheiro do dia a dia é o Saldo (§`saldo.ts`), que tem dono próprio. Assim
 * tudo no Patrimônio tem RASTRO — o valor vive numa conta e os lançamentos a movem.
 *
 * `bankTotal`/`checkingTotal`/`investmentTotal` seguem no retrato apenas como informação. Os
 * passivos incluem a fatura aberta dos cartões quando informada.
 */
// ⚙️ [INÍCIO: LIB - PATRIMONY - PATRIMONY SNAPSHOT]
export interface PatrimonySnapshot {
  bankTotal: number;
  /** SALDO (dono: `saldo.ts`): só as contas correntes. Mesma fonte usada pelas telas. */
  checkingTotal: number;
  /** ATIVO: contas do tipo `investment` (categorizadas pelo usuário). */
  investmentAccounts: number;
  /** Informação: a carteira da tela Investimentos (não é conta — não entra nos ativos). */
  investmentTotal: number;
  manualAssets: number;
  cardDebt: number;
  assets: number;
  liabilities: number;
  net: number;
}
// ⚙️ [FIM: LIB - PATRIMONY - PATRIMONY SNAPSHOT]

// ⚙️ [INÍCIO: LIB - PATRIMONY - BUILD PATRIMONY]
export function buildPatrimony(
  accounts: Account[],
  investments: Investment[],
  items: PatrimonyItem[],
  cardDebt = 0,
): PatrimonySnapshot {
  /*
   * `bankTotal`/`checkingTotal` são INFORMACAO (quanto há nas contas) — NÃO entram nos Ativos.
   * O Ativo do Patrimônio são as contas categorizadas como "Investimento" (`type === 'investment'`),
   * para tudo ter rastro: o valor vive numa conta e os lançamentos a movem (§22).
   */
  const bankTotal = accounts.reduce((s, a) => s + a.balance, 0);
  const checkingTotal = saldoEmContasCorrentes(accounts);
  const investmentAccounts = accounts
    .filter((a) => a.type === 'investment')
    .reduce((s, a) => s + a.balance, 0);
  const investmentTotal = investments.reduce((s, i) => s + i.currentValue, 0);

  const manualAssets = items
    .filter((i) => i.kind === 'asset' && i.category !== 'bank' && i.category !== 'investment')
    .reduce((s, i) => s + i.amount, 0);

  const liabilities = items
    .filter((i) => i.kind === 'liability')
    .reduce((s, i) => s + i.amount, 0) + cardDebt;

  // Ativos do Patrimônio (§22): contas de investimento + bens/itens manuais (as demais contas ficam
  // fora; a carteira de investimentos entra só como informação).
  const assets = investmentAccounts + manualAssets;

  return {
    bankTotal,
    checkingTotal,
    investmentAccounts,
    investmentTotal,
    manualAssets,
    cardDebt,
    assets,
    liabilities,
    net: assets - liabilities,
  };
}

/** Rótulos das categorias de patrimônio. */
export const PATRIMONY_CATEGORY_LABEL: Record<PatrimonyItem['category'], string> = {
  bank: 'Bancos',
  investment: 'Investimentos',
  property: 'Imóveis',
  vehicle: 'Veículos',
  otherAsset: 'Outros ativos',
  loan: 'Empréstimos',
  financing: 'Financiamentos',
  debt: 'Dívidas',
};
// ⚙️ [FIM: LIB - PATRIMONY - BUILD PATRIMONY]
// ⚙️ [FIM: LIB - PATRIMONY]

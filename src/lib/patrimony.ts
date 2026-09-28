// ⚙️ [INÍCIO: LIB - PATRIMONY]
import type { Account, Investment, PatrimonyItem } from '../types/index.ts';
import { saldoEmContasCorrentes } from './saldo.ts';

/**
 * Patrimônio (§22): Ativos − Passivos = Patrimônio Líquido.
 *
 * Bancos e Investimentos são DERIVADOS das contas/carteira — não são digitados de novo,
 * para não existir duas fontes do mesmo número (§54). Os passivos incluem a fatura
 * aberta dos cartões quando informada.
 */
// ⚙️ [INÍCIO: LIB - PATRIMONY - PATRIMONY SNAPSHOT]
export interface PatrimonySnapshot {
  bankTotal: number;
  /** SALDO (dono: `saldo.ts`): só as contas correntes. Mesma fonte usada pelas telas. */
  checkingTotal: number;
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
  // Bancos = TODAS as contas: o patrimônio é a riqueza total (corrente + poupança + digital +
  // dinheiro + investimento). Isso NÃO é o Saldo — o Saldo (§`saldo.ts`) é só a conta corrente.
  // `checkingTotal` vem do dono do cálculo para as telas não recalcularem por conta própria.
  const bankTotal = accounts.reduce((s, a) => s + a.balance, 0);
  const checkingTotal = saldoEmContasCorrentes(accounts);
  const investmentTotal = investments.reduce((s, i) => s + i.currentValue, 0);

  const manualAssets = items
    .filter((i) => i.kind === 'asset' && i.category !== 'bank' && i.category !== 'investment')
    .reduce((s, i) => s + i.amount, 0);

  const liabilities = items
    .filter((i) => i.kind === 'liability')
    .reduce((s, i) => s + i.amount, 0) + cardDebt;

  const assets = bankTotal + investmentTotal + manualAssets;

  return {
    bankTotal,
    checkingTotal,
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

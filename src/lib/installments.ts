import type { Transaction } from '../types/index.ts';

/**
 * FONTE ÚNICA dos parcelamentos.
 *
 * Um parcelamento é um conjunto de lançamentos com o mesmo `installmentGroup` (contrato do
 * `Transaction`: `installmentGroup` / `installmentNumber` / `installmentTotal`). Quem cria
 * esses lançamentos é a importação (arquivo, Open Finance, Mercado Pago — que fatia a compra
 * em N parcelas) e o app reproduz aqui o mesmo agrupamento em todo lugar: a tela de
 * Parcelamentos e os indicadores do Dashboard não podem ter duas contas diferentes.
 */

export interface InstallmentGroup {
  id: string;
  title: string;
  total: number;
  paid: number;
  cancelled: number;
  /** Valor da parcela (a primeira parcela do grupo define o valor mensal). */
  monthly: number;
  paidAmount: number;
  /** Soma das parcelas ainda em ABERTO (nem pagas nem canceladas) = saldo devedor. */
  remaining: number;
  items: Transaction[];
  /** Parcelas em aberto (nem pagas nem canceladas) — alvo de antecipar/editar/cancelar. */
  openItems: Transaction[];
}

const isOpen = (t: Transaction): boolean => t.status !== 'paid' && t.status !== 'cancelled';

/** Agrupa por `installmentGroup`, do maior saldo devedor para o menor. */
export function buildInstallmentGroups(transactions: Transaction[]): InstallmentGroup[] {
  const map = new Map<string, Transaction[]>();

  transactions
    .filter((t) => !!t.installmentGroup)
    .forEach((t) => {
      const key = t.installmentGroup!;
      map.set(key, [...(map.get(key) ?? []), t]);
    });

  return Array.from(map.entries())
    .map(([id, items]) => {
      const sorted = [...items].sort((a, b) => (a.installmentNumber ?? 0) - (b.installmentNumber ?? 0));
      const first = sorted[0];
      const total = first?.installmentTotal ?? sorted.length;
      const paidItems = sorted.filter((i) => i.status === 'paid');
      const cancelledItems = sorted.filter((i) => i.status === 'cancelled');
      const openItems = sorted.filter(isOpen);
      const monthly = first?.amount ?? 0;
      return {
        id,
        title: (first?.description ?? 'Parcelamento').replace(/\s*-\s*Parcela.*$/i, ''),
        total,
        paid: paidItems.length,
        cancelled: cancelledItems.length,
        monthly,
        paidAmount: paidItems.reduce((s, i) => s + i.amount, 0),
        remaining: openItems.reduce((s, i) => s + i.amount, 0),
        items: sorted,
        openItems,
      };
    })
    .sort((a, b) => b.remaining - a.remaining);
}

/**
 * Saldo devedor de todos os parcelamentos — o "Parcelamentos Futuros" do Dashboard.
 *
 * É a soma das parcelas EM ABERTO (nenhum valor fixo, nenhuma média): com tudo quitado ou
 * sem nenhum parcelamento o resultado é `0`.
 */
export function installmentsRemaining(transactions: Transaction[]): number {
  return buildInstallmentGroups(transactions).reduce((soma, grupo) => soma + grupo.remaining, 0);
}

/**
 * Comprometimento mensal dos parcelamentos ainda ativos (soma do valor da parcela de cada
 * grupo com parcela em aberto).
 */
export function installmentsMonthlyCommitted(transactions: Transaction[]): number {
  return buildInstallmentGroups(transactions)
    .filter((grupo) => grupo.remaining > 0)
    .reduce((soma, grupo) => soma + grupo.monthly, 0);
}

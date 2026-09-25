// ⚙️ [INÍCIO: LIB - DIVERGENCE]
import type { Account } from '../types/index.ts';

/**
 * Diagnóstico de divergência de saldo (§51) — o que a tela de Contas mostra.
 *
 * O saldo de uma conta conectada vem do banco. Quem confere é o backend, a cada sincronização:
 * ele reconstrói o que esperava (âncora + lançamentos) e guarda a diferença. Aqui só se LÊ esse
 * resultado. Conta nunca conferida não ganha um "confere" inventado.
 */

/** Centavo de folga: arredondamento não é divergência. */
export const TOLERANCIA = 0.01;

// ⚙️ [INÍCIO: LIB - DIVERGENCE - DIVERGENCE TONE]
export type DivergenceTone = 'ok' | 'warn' | 'unknown';
// ⚙️ [FIM: LIB - DIVERGENCE - DIVERGENCE TONE]

// ⚙️ [INÍCIO: LIB - DIVERGENCE - DIVERGENCE INFO]
export interface DivergenceInfo {
  tone: DivergenceTone;
  /** Texto curto do selo. */
  text: string;
  /** Explicação no `title` (o "porquê" do número). */
  title: string;
  /** Classe de cor do selo no Tailwind. */
  className: string;
}

const moeda = (valor: number): string =>
  valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const COR: Record<DivergenceTone, string> = {
  ok: 'text-emerald-600 dark:text-emerald-400',
  warn: 'text-amber-600 dark:text-amber-400',
  unknown: 'text-gray-400 dark:text-gray-500',
};
// ⚙️ [FIM: LIB - DIVERGENCE - DIVERGENCE INFO]

// ⚙️ [INÍCIO: LIB - DIVERGENCE - DIVERGENCE INFO]
export function divergenceInfo(account: Account): DivergenceInfo | null {
  // Só onde o saldo vem do banco: nas contas `app` o valor é a própria soma dos lançamentos,
  // então ela fecha por construção — conferir seria comparar o app com ele mesmo.
  if (account.balanceSource !== 'institution') return null;

  const quando = account.balanceCheckedAt ? ` Conferido em ${account.balanceCheckedAt}.` : '';

  if (account.balanceDivergence == null) {
    return {
      tone: 'unknown',
      text: 'não conferido',
      title: 'Sincronize a conta para conferir o saldo do banco com os lançamentos do app.',
      className: COR.unknown,
    };
  }

  if (Math.abs(account.balanceDivergence) <= TOLERANCIA) {
    return {
      tone: 'ok',
      text: 'confere',
      title: `O extrato do app fecha com o saldo do banco.${quando}`,
      className: COR.ok,
    };
  }

  const diferenca = account.balanceDivergence;
  return {
    tone: 'warn',
    text: `diferença de ${moeda(Math.abs(diferenca))}`,
    title:
      `O banco informou ${moeda(Math.abs(diferenca))} ` +
      `${diferenca > 0 ? 'a mais' : 'a menos'} do que o app reconstruiu pelos lançamentos.` +
      ` Pode ser lançamento que não foi importado, ou importado duas vezes.${quando}`,
    className: COR.warn,
  };
}
// ⚙️ [FIM: LIB - DIVERGENCE - DIVERGENCE INFO]
// ⚙️ [FIM: LIB - DIVERGENCE]

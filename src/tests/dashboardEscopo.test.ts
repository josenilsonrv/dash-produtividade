// 🧪 [INÍCIO: TESTE - DASHBOARD ESCOPO TUDO X MES]
import { describe, expect, it } from 'vitest';

/**
 * Trava o seletor Tudo x Mes do Dashboard (§C3) — auditoria estática, como
 * `conciliacaoNaoCategorizadas`/`transacoesJanelaEFiltro`.
 *
 * O MESMO estado `scope` governa a fatia de lançamentos, o resumo do SERVIDOR (`dashboard/summary`)
 * e os cálculos do mês: em Tudo o resumo é pedido SEM `month` (all-time). Tendências só valem em Mes.
 */
const ARQUIVOS = (): Record<string, string> => ({
  ...import.meta.glob('../pages/**/*.tsx', { query: '?raw', import: 'default', eager: true }),
});

const fonte = (caminho: string): string => ARQUIVOS()[caminho] ?? '';

// 🧪 [INÍCIO: TESTE - DASHBOARD ESCOPO]
describe('Dashboard — seletor Tudo x Mes (§C3)', () => {
  const pagina = (): string => fonte('../pages/DashboardPage.tsx');

  it('tem o estado `scope` e o SegmentedControl Mes | Tudo', () => {
    const texto = pagina();
    expect(texto).toContain(`const [scope, setScope] = useState<'month' | 'all'>('month')`);
    expect(texto).toContain('SegmentedControl');
    expect(texto).toContain(`{ value: 'month', label: 'Mês' }`);
    expect(texto).toContain(`{ value: 'all', label: 'Tudo' }`);
  });

  it('o resumo do SERVIDOR é pedido no escopo (sem month = all-time)', () => {
    const texto = pagina();
    expect(texto).toContain(`useDashboardSummary(scope === 'month' ? currentMonth : '')`);
  });

  it('a fatia de lançamentos segue o escopo', () => {
    const texto = pagina();
    expect(texto).toContain('intervaloDoEscopo');
  });

  it('a rosca por categoria e as fixas/variaveis usam o SERVIDOR', () => {
    const texto = pagina();
    expect(texto).toContain('resumo?.byCategory');
    expect(texto).toContain('resumo?.fixedExpense');
    expect(texto).toContain('resumo?.variableExpense');
  });

  it('tendencias so aparecem no escopo Mes', () => {
    const texto = pagina();
    expect(texto).toContain(`scope === 'month' ? trendOf(totalIncome, previousIncome) : undefined`);
    expect(texto).toContain(`scope === 'month' ? trendOf(totalExpenses, previousExpenses, false) : undefined`);
  });

  it('o seletor de mes e o titulo seguem o escopo', () => {
    const texto = pagina();
    expect(texto).toContain(`scope === 'month' ? formatMonthLabel(currentMonth) : 'Todos os lançamentos'`);
    expect(texto).toContain('{scope === ');
  });
});
// 🧪 [FIM: TESTE - DASHBOARD ESCOPO]
// 🧪 [FIM: TESTE - DASHBOARD ESCOPO TUDO X MES]
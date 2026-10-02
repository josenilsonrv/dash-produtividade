// 🎨 [INÍCIO: PÁGINA - TAXPLANNING]
import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { Button } from '../components/ui/Button.tsx';
import { Card } from '../components/ui/Card.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { Field, Input, MoneyInput, Select, Textarea } from '../components/ui/Field.tsx';
import { OperationalPageLayout } from '../components/layout/OperationalPageLayout.tsx';
import { QuickEntryPanel } from '../components/layout/QuickEntryPanel.tsx';
import { DataListPanel } from '../components/layout/DataListPanel.tsx';
import { PageMetrics } from '../components/layout/PageMetrics.tsx';
import { Icon } from '../lib/icons.tsx';
import { fetchDre } from '../services/analytics.ts';
import type { DreResult } from '../lib/dre.ts';
import { monthlyPayroll } from '../lib/payroll.ts';
import {
  formatCurrency, formatDate, formatMonthLabel, formatPercent, lastMonths, todayISO,
} from '../lib/format.ts';
import {
  TAX_REFERENCE, TAX_REGIMES, buildTaxCalendar, compareRegimes, daysUntil,
  getRegimeMeta, projectAnnual, suggestEffectiveRate,
} from '../lib/tax.ts';
import type { TaxProfile, TaxRegime } from '../types/index.ts';

// 🎨 [INÍCIO: PÁGINA - TAXPLANNING - PROFILE FORM]
interface ProfileForm {
  regime: TaxRegime;
  effectiveRate: string;
  presumedRate: string;
  irpjRate: string;
  csllRate: string;
  revenueTaxRate: string;
  payrollBurden: string;
  meiMonthlyAmount: string;
  notes: string;
}

/** Campos percentuais do formulário (validados como 0–100). */
const PERCENT_FIELDS = [
  'effectiveRate', 'presumedRate', 'irpjRate', 'csllRate', 'revenueTaxRate', 'payrollBurden',
] as const;

const asText = (value: number | undefined): string => (value && value > 0 ? String(value) : '');

const toForm = (profile: TaxProfile | null): ProfileForm => ({
  regime: profile?.regime ?? 'simples',
  effectiveRate: asText(profile?.effectiveRate),
  presumedRate: asText(profile?.presumedRate),
  irpjRate: asText(profile?.irpjRate),
  csllRate: asText(profile?.csllRate),
  revenueTaxRate: asText(profile?.revenueTaxRate),
  payrollBurden: asText(profile?.payrollBurden),
  // Dinheiro tem máscara: abre em `0,00` quando não há valor salvo.
  meiMonthlyAmount: profile?.meiMonthlyAmount && profile.meiMonthlyAmount > 0
    ? String(profile.meiMonthlyAmount)
    : '0,00',
  notes: profile?.notes ?? '',
});

const toNumber = (value: string): number => {
  const parsed = Number(value.replace(',', '.'));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
};

/** Formata um número para input (vírgula decimal, sem zeros inúteis). */
const toInput = (value: number): string =>
  value.toFixed(2).replace(/\.00$/, '').replace('.', ',');

/** Rótulo da base de cálculo exibida no comparativo. */
const basisLabel = (basis: 'revenue' | 'profit' | 'fixed'): string =>
  basis === 'revenue' ? 'Base: faturamento' : basis === 'profit' ? 'Base: lucro' : 'Base: valor fixo';

/**
 * PLANEJAMENTO TRIBUTÁRIO — estimativa gerencial.
 *
 * NÃO é apuração fiscal: os percentuais são parâmetros do usuário e os valores-base
 * saem da DRE real e da folha cadastrada. A alíquota efetiva é SUGERIDA a partir dos
 * tributos já pagos, e o calendário usa as datas reais dos vencimentos nacionais.
 */
// 🎨 [FIM: PÁGINA - TAXPLANNING - PROFILE FORM]
// 🎨 [INÍCIO: PÁGINA - TAXPLANNING - TAX PLANNING PAGE]
export const TaxPlanningPage: React.FC = () => {
  const {
    currentWorkspace, taxProfile, saveTaxProfile,
    proLaboreList, employees,
  } = useApp();

  const [form, setForm] = useState<ProfileForm>(() => toForm(taxProfile));
  const [errors, setErrors] = useState<Record<string, string>>({});
  // 🎨 [INÍCIO: PÁGINA - TAXPLANNING - JANELA DO CELULAR]
  /*
   * Controla a janela do celular (`mobileEntryLabel`). Sem isto o layout usa o estado INTERNO e a
   * janela continuava aberta depois de salvar — o usuário cadastrava e ficava preso na modal.
   */
  const [entradaAberta, setEntradaAberta] = useState(false);
  // 🎨 [FIM: PÁGINA - TAXPLANNING - JANELA DO CELULAR]

  // Troca de ambiente ou novo salvamento recarrega o formulário.
  useEffect(() => { setForm(toForm(taxProfile)); }, [taxProfile]);

  const months = useMemo(() => lastMonths(12), []);

  /*
   * DRE de cada mês VEM DO SERVIDOR (§F2 / §4 da fase 3): a tela NÃO lê a coleção de `transactions`.
   * UMA leva de requisições (por mês) alimenta a sugestão de alíquota e a projeção anual.
   */
  // 🎨 [INÍCIO: PÁGINA - TAXPLANNING - DRE MONTHS DO SERVIDOR]
  const [dreMonths, setDreMonths] = useState<DreResult[]>([]);
  useEffect(() => {
    let ativo = true;
    Promise.all(
      months.map((month) => fetchDre(currentWorkspace.id, month).catch(() => null)),
    ).then((resultados) => {
      if (!ativo) return;
      setDreMonths(resultados.filter((r): r is DreResult => r !== null));
    }).catch(() => {
      // Sem rede/erro: mantém o que já havia (a tela mostra as métricas disponíveis).
    });
    return () => { ativo = false; };
  }, [months, currentWorkspace.id]);
  // 🎨 [FIM: PÁGINA - TAXPLANNING - DRE MONTHS DO SERVIDOR]

  const payroll = useMemo(() => monthlyPayroll(proLaboreList, employees), [proLaboreList, employees]);
  const suggestion = useMemo(() => suggestEffectiveRate(dreMonths), [dreMonths]);
  const projection = useMemo(() => projectAnnual(dreMonths, payroll), [dreMonths, payroll]);

  // A simulação usa o que está no formulário: o comparativo reage a cada ajuste,
  // não só depois de salvar.
  const profile: TaxProfile = useMemo(() => ({
    id: taxProfile?.id ?? 'rascunho',
    workspaceId: currentWorkspace.id,
    regime: form.regime,
    effectiveRate: toNumber(form.effectiveRate),
    presumedRate: toNumber(form.presumedRate),
    irpjRate: toNumber(form.irpjRate),
    csllRate: toNumber(form.csllRate),
    revenueTaxRate: toNumber(form.revenueTaxRate),
    payrollBurden: toNumber(form.payrollBurden),
    meiMonthlyAmount: toNumber(form.meiMonthlyAmount),
    notes: form.notes,
    updatedAt: taxProfile?.updatedAt ?? todayISO(),
  }), [form, taxProfile, currentWorkspace.id]);

  const estimates = useMemo(() => compareRegimes(profile, projection), [profile, projection]);
  const currentEstimate = estimates.find((item) => item.isCurrent) ?? estimates[0];
  const bestEstimate = estimates.find((item) => item.isBest) ?? estimates[0];
  const savings = currentEstimate.tax - bestEstimate.tax;
  const maxTax = estimates.reduce((max, item) => Math.max(max, item.tax), 0);
  const obligations = useMemo(() => buildTaxCalendar(form.regime, 12), [form.regime]);
  const reference = TAX_REFERENCE[form.regime];
  const regimeMeta = getRegimeMeta(form.regime);
  const hasRevenue = projection.monthsUsed > 0;
  const hasParameters =
    PERCENT_FIELDS.some((key) => profile[key] > 0) || profile.meiMonthlyAmount > 0;

  const set = (key: keyof ProfileForm) => (value: string) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const handleSubmit = () => {
    const next: Record<string, string> = {};
    PERCENT_FIELDS.forEach((key) => {
      const value = form[key].trim();
      if (value === '') return;
      const parsed = Number(value.replace(',', '.'));
      if (!Number.isFinite(parsed) || parsed < 0) next[key] = 'Valor inválido.';
      else if (parsed > 100) next[key] = 'Use no máximo 100.';
    });
    const mei = form.meiMonthlyAmount.trim().replace(',', '.');
    if (mei !== '' && (!Number.isFinite(Number(mei)) || Number(mei) < 0)) {
      next.meiMonthlyAmount = 'Valor inválido.';
    }
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    saveTaxProfile({ ...profile, updatedAt: todayISO() });
    // 🎨 [INÍCIO: PÁGINA - TAXPLANNING - FECHAMENTO DA JANELA]
    setEntradaAberta(false);
    // 🎨 [FIM: PÁGINA - TAXPLANNING - FECHAMENTO DA JANELA]
  };

  if (currentWorkspace.type !== 'business') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Planejamento Tributário</h1>
          <p className="text-gray-500 dark:text-gray-400">Estimativas e regime de tributação</p>
        </div>
        <Card className="p-6">
          <EmptyState
            icon="building"
            title="Módulo do ambiente Empresa"
            description="O Planejamento Tributário usa a DRE e a folha da Empresa. Troque o ambiente no seletor do topo para ver as estimativas."
          />
        </Card>
      </div>
    );
  }

  return (
    <OperationalPageLayout
      title="Planejamento Tributário"
      description="Estimativa gerencial sobre a sua DRE e a sua folha — não substitui a apuração do contador"
      mobileEntryLabel="Perfil tributário"
      mobileEntryOpen={entradaAberta}
      onMobileEntryOpenChange={(aberto) => setEntradaAberta(aberto)}
      aside={
        <QuickEntryPanel
          title="Perfil Tributário"
          subtitle="Os percentuais são seus parâmetros; campo em branco não entra no cálculo."
          onSubmit={handleSubmit}
          submitLabel={taxProfile ? 'Salvar alterações' : 'Salvar perfil'}
        >
          <Field label="Regime" hint={regimeMeta.description}>
            <Select value={form.regime} onChange={(e) => set('regime')(e.target.value as TaxRegime)}>
              {TAX_REGIMES.map((regime) => (
                <option key={regime.id} value={regime.id}>{regime.label}</option>
              ))}
            </Select>
          </Field>

          {form.regime === 'simples' && (
            <Field label="Alíquota efetiva (%)" error={errors.effectiveRate} hint="Aplicada sobre o faturamento (DAS).">
              <Input
                type="number"
                step="0.01"
                min="0"
                max="100"
                value={form.effectiveRate}
                onChange={(e) => set('effectiveRate')(e.target.value)}
                placeholder={asText(reference.effectiveRate) || 'Ex: 6'}
                invalid={!!errors.effectiveRate}
              />
            </Field>
          )}

          {form.regime === 'mei' && (
            <Field label="DAS-MEI mensal (R$)" error={errors.meiMonthlyAmount}>
              <MoneyInput
                value={form.meiMonthlyAmount}
                onChange={set('meiMonthlyAmount')}
                invalid={!!errors.meiMonthlyAmount}
              />
            </Field>
          )}

          {form.regime === 'presumido' && (
            <Field label="Presunção de lucro (%)" error={errors.presumedRate} hint="Aplicada sobre a receita bruta.">
              <Input
                type="number"
                step="0.01"
                min="0"
                max="100"
                value={form.presumedRate}
                onChange={(e) => set('presumedRate')(e.target.value)}
                placeholder={asText(reference.presumedRate) || 'Ex: 32'}
                invalid={!!errors.presumedRate}
              />
            </Field>
          )}

          {(form.regime === 'presumido' || form.regime === 'real') && (
            <>
              <Field label="IRPJ (%)" error={errors.irpjRate}>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  value={form.irpjRate}
                  onChange={(e) => set('irpjRate')(e.target.value)}
                  placeholder={asText(reference.irpjRate) || 'Ex: 15'}
                  invalid={!!errors.irpjRate}
                />
              </Field>
              <Field label="CSLL (%)" error={errors.csllRate}>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  value={form.csllRate}
                  onChange={(e) => set('csllRate')(e.target.value)}
                  placeholder={asText(reference.csllRate) || 'Ex: 9'}
                  invalid={!!errors.csllRate}
                />
              </Field>
              <Field label="Tributos sobre a receita (%)" error={errors.revenueTaxRate} hint="ISS/ICMS/PIS/COFINS.">
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  value={form.revenueTaxRate}
                  onChange={(e) => set('revenueTaxRate')(e.target.value)}
                  placeholder={asText(reference.revenueTaxRate) || 'Ex: 3,65'}
                  invalid={!!errors.revenueTaxRate}
                />
              </Field>
              <Field
                label="Encargos sobre a folha (%)"
                error={errors.payrollBurden}
                hint={payroll > 0 ? `Folha apurada: ${formatCurrency(payroll)}/mês` : 'Sem folha cadastrada.'}
              >
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  value={form.payrollBurden}
                  onChange={(e) => set('payrollBurden')(e.target.value)}
                  placeholder={asText(reference.payrollBurden) || 'Ex: 20'}
                  invalid={!!errors.payrollBurden}
                />
              </Field>
            </>
          )}

          <Field label="Anotações">
            <Textarea
              rows={2}
              value={form.notes}
              onChange={(e) => set('notes')(e.target.value)}
              placeholder="Ex: obrigações municipais, contato do contador"
            />
          </Field>

          <div className="space-y-2">
            <p className="text-xs font-medium text-gray-700 dark:text-gray-300">Sugestões a partir dos seus dados</p>

            {suggestion.grossRevenue <= 0 ? (
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Sem receita lançada nos últimos 12 meses para sugerir uma alíquota.
              </p>
            ) : (
              <div className="flex items-start justify-between gap-2">
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  Alíquota efetiva{' '}
                  <span className="font-semibold text-gray-700 dark:text-gray-200">
                    {formatPercent(suggestion.effectiveRate, 2)}
                  </span>
                  <br />
                  {formatCurrency(suggestion.taxesPaid)} de tributos ÷ {formatCurrency(suggestion.grossRevenue)} de receita
                  em {suggestion.monthsUsed} {suggestion.monthsUsed === 1 ? 'mês' : 'meses'}
                </p>
                {form.regime === 'simples' && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => set('effectiveRate')(toInput(suggestion.effectiveRate))}
                  >
                    Usar
                  </Button>
                )}
              </div>
            )}

            {payroll > 0 && (
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Folha apurada (Colaboradores + Pró-labore):{' '}
                <span className="font-semibold text-gray-700 dark:text-gray-200">{formatCurrency(payroll)}</span>/mês
              </p>
            )}

            <p className="text-xs text-gray-400 dark:text-gray-500">
              Os valores de referência nos campos são apenas ponto de partida — confirme com o seu contador.
            </p>
          </div>
        </QuickEntryPanel>
      }
    >
      <DataListPanel
        metrics={
          <PageMetrics
            items={[
              {
                label: 'Faturamento projetado (12m)',
                value: hasRevenue ? formatCurrency(projection.annualRevenue) : '—',
                tone: 'brand',
                hint: hasRevenue
                  ? `base: ${projection.monthsUsed} ${projection.monthsUsed === 1 ? 'mês' : 'meses'} com movimento × 12`
                  : 'sem lançamentos na base',
              },
              {
                label: `Carga estimada (${regimeMeta.short})`,
                value: hasRevenue && hasParameters ? formatCurrency(currentEstimate.tax) : '—',
                tone: 'negative',
                hint: hasRevenue && hasParameters
                  ? `${formatPercent(currentEstimate.effectiveRateOnRevenue)} do faturamento`
                  : 'informe os parâmetros ao lado',
              },
              {
                label: 'Alíquota efetiva (12m)',
                value: hasRevenue && hasParameters ? formatPercent(currentEstimate.effectiveRateOnRevenue) : '—',
                hint: `regime: ${regimeMeta.short}`,
              },
              {
                label: 'Economia potencial',
                value: !hasRevenue || !hasParameters ? '—' : savings > 0 ? formatCurrency(savings) : 'Já é o menor',
                tone: savings > 0 ? 'positive' : 'default',
                hint: savings > 0 ? `em relação a ${bestEstimate.label}` : 'entre os regimes comparados',
              },
            ]}
          />
        }
      >
        <div className="space-y-6">
          {!hasRevenue ? (
            <EmptyState
              icon="percent"
              title="Sem base para projetar"
              description="Não há lançamento nos últimos 12 meses. Registre receitas para o comparativo ser calculado."
            />
          ) : (
            <section>
              <div className="flex items-center justify-between gap-3 mb-3">
                <h2 className="font-semibold text-gray-900 dark:text-white">Comparativo de regimes</h2>
                <span className="text-xs text-gray-500 dark:text-gray-400">projeção de 12 meses</span>
              </div>

              <div className="space-y-2">
                {estimates.map((item) => (
                  <div
                    key={item.regime}
                    className={`p-3 rounded-xl ${
                      item.isCurrent
                        ? 'bg-indigo-50 dark:bg-indigo-900/20 ring-1 ring-indigo-200/70 dark:ring-indigo-800/60'
                        : 'bg-gray-50 dark:bg-gray-700/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 min-w-0 flex-wrap">
                        <span className="font-medium text-gray-900 dark:text-white">{item.label}</span>
                        {item.isBest && (
                          <span className="px-2 py-0.5 text-xs rounded-full bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400 font-medium">
                            melhor opção
                          </span>
                        )}
                        {item.isCurrent && (
                          <span className="px-2 py-0.5 text-xs rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300 font-medium">
                            atual
                          </span>
                        )}
                      </div>
                      <div className="text-right flex-shrink-0">
                        <p className="font-semibold text-gray-900 dark:text-white whitespace-nowrap">
                          {formatCurrency(item.tax)}
                        </p>
                        <p className="text-xs text-gray-500 dark:text-gray-400 whitespace-nowrap">
                          {formatPercent(item.effectiveRateOnRevenue)} da receita
                        </p>
                      </div>
                    </div>

                    <div className="mt-2 h-1.5 rounded-full bg-gray-200 dark:bg-gray-700 overflow-hidden">
                      <div
                        className={`h-full ${item.isBest ? 'bg-green-500' : 'bg-indigo-500'}`}
                        style={{ width: `${maxTax > 0 ? (item.tax / maxTax) * 100 : 0}%` }}
                      />
                    </div>

                    <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">
                      {basisLabel(item.basis)} {formatCurrency(item.baseAmount)} • resultado após a carga{' '}
                      {formatCurrency(item.netAfterTax)}
                    </p>
                  </div>
                ))}
              </div>

              <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">
                Estimativa gerencial com os parâmetros informados — não é apuração fiscal. Base:{' '}
                {projection.monthsUsed} {projection.monthsUsed === 1 ? 'mês' : 'meses'} com movimento, folha de{' '}
                {formatCurrency(payroll)}/mês.
              </p>
            </section>
          )}

          <section>
            <div className="flex items-center justify-between gap-3 mb-3">
              <h2 className="font-semibold text-gray-900 dark:text-white">Calendário de obrigações</h2>
              <span className="text-xs text-gray-500 dark:text-gray-400">{regimeMeta.label}</span>
            </div>

            {obligations.length === 0 ? (
              <EmptyState icon="calendar" title="Sem vencimentos no período" />
            ) : (
              <div className="space-y-2">
                {obligations.slice(0, 12).map((obligation, index) => {
                  const days = daysUntil(obligation.dueDate, todayISO());
                  return (
                    <div key={obligation.id} className="flex items-start gap-3 p-3 rounded-xl bg-gray-50 dark:bg-gray-700/50">
                      <span className="w-9 h-9 rounded-inner bg-white dark:bg-gray-800 text-indigo-600 dark:text-indigo-300 flex items-center justify-center flex-shrink-0">
                        <Icon name="calendar" size={16} />
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="font-medium text-gray-900 dark:text-white">{obligation.label}</p>
                          {index === 0 && (
                            <span className="px-2 py-0.5 text-xs rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300 font-medium">
                              próximo
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                          competência {formatMonthLabel(obligation.competence)}
                        </p>
                        <p className="text-xs text-gray-400 dark:text-gray-500">{obligation.rule}</p>
                      </div>

                      <div className="text-right flex-shrink-0">
                        <p className="font-medium text-gray-900 dark:text-white whitespace-nowrap">
                          {formatDate(obligation.dueDate)}
                        </p>
                        <p className={`text-xs ${days <= 5 ? 'text-amber-600 dark:text-amber-400' : 'text-gray-500 dark:text-gray-400'}`}>
                          {days === 0 ? 'vence hoje' : `em ${days} ${days === 1 ? 'dia' : 'dias'}`}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">
              Datas calculadas no calendário real, com vencimento antecipado quando cair em fim de semana.
              Obrigações municipais ou estaduais entram nas anotações do perfil.
            </p>
          </section>
        </div>
      </DataListPanel>
    </OperationalPageLayout>
  );
};
// 🎨 [FIM: PÁGINA - TAXPLANNING - TAX PLANNING PAGE]


// 🎨 [FIM: PÁGINA - TAXPLANNING]

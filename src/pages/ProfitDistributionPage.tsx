import { useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { ConfirmDialog } from '../components/ui/ConfirmDialog.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { Field, Input } from '../components/ui/Field.tsx';
import { OperationalPageLayout } from '../components/layout/OperationalPageLayout.tsx';
import { QuickEntryPanel } from '../components/layout/QuickEntryPanel.tsx';
import { DataListPanel } from '../components/layout/DataListPanel.tsx';
import { PageMetrics } from '../components/layout/PageMetrics.tsx';
import { Icon } from '../lib/icons.tsx';
import { buildDre } from '../lib/dre.ts';
import { formatMonthLabel, getCurrentMonth, todayISO } from '../lib/format.ts';
import type { ProfitDistribution } from '../types/index.ts';

interface DistributionForm {
  partner: string;
  amount: string;
  date: string;
  competence: string;
}

const emptyForm = (): DistributionForm => ({
  partner: '',
  amount: '',
  date: todayISO(),
  competence: getCurrentMonth(),
});

/**
 * Distribuição de Lucros (§36).
 * NÃO é despesa operacional da DRE — é rateio do resultado, registrado à parte.
 */
export const ProfitDistributionPage: React.FC = () => {
  const {
    profitDistributions, transactions, categories,
    addProfitDistribution, deleteProfitDistribution, formatCurrency, formatDate,
  } = useApp();

  const [form, setForm] = useState<DistributionForm>(emptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [toDelete, setToDelete] = useState<ProfitDistribution | null>(null);

  const currentMonth = getCurrentMonth();
  const year = currentMonth.slice(0, 4);

  const monthTotal = profitDistributions
    .filter((d) => d.competence === currentMonth)
    .reduce((s, d) => s + d.amount, 0);
  const yearTotal = profitDistributions
    .filter((d) => d.competence.startsWith(year))
    .reduce((s, d) => s + d.amount, 0);

  // O lucro apurado vem da MESMA fonte da DRE.
  const dre = buildDre(currentMonth, transactions, categories);
  const partners = new Set(profitDistributions.map((d) => d.partner.toLowerCase()));

  const handleSubmit = () => {
    const next: Record<string, string> = {};
    if (!form.partner.trim()) next.partner = 'Informe o sócio.';
    const amount = Number(form.amount.replace(',', '.'));
    if (!amount || amount <= 0) next.amount = 'Informe um valor maior que zero.';
    if (!form.date) next.date = 'Informe a data.';
    if (!form.competence) next.competence = 'Informe a competência.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    addProfitDistribution({
      partner: form.partner.trim(),
      amount,
      date: form.date,
      competence: form.competence,
    });
    setForm((prev) => ({ ...prev, partner: '', amount: '' }));
    setErrors({});
  };

  return (
    <OperationalPageLayout
      title="Distribuição de Lucros"
      description="Rateio do resultado entre os sócios — fora da DRE operacional"
      aside={
        <QuickEntryPanel title="Nova Distribuição" onSubmit={handleSubmit} submitLabel="Registrar">
          <Field label="Sócio" error={errors.partner}>
            <Input value={form.partner} onChange={(e) => setForm((p) => ({ ...p, partner: e.target.value }))} placeholder="Ex: Ana Lima" invalid={!!errors.partner} />
          </Field>
          <Field label="Valor (R$)" error={errors.amount}>
            <Input type="number" step="0.01" min="0" value={form.amount} onChange={(e) => setForm((p) => ({ ...p, amount: e.target.value }))} placeholder="0,00" invalid={!!errors.amount} />
          </Field>
          <Field label="Data" error={errors.date}>
            <Input type="date" value={form.date} onChange={(e) => setForm((p) => ({ ...p, date: e.target.value }))} invalid={!!errors.date} />
          </Field>
          <Field label="Competência" error={errors.competence}>
            <Input type="month" value={form.competence} onChange={(e) => setForm((p) => ({ ...p, competence: e.target.value }))} invalid={!!errors.competence} />
          </Field>
        </QuickEntryPanel>
      }
    >
      <DataListPanel
        metrics={
          <PageMetrics
            items={[
              { label: 'Distribuído no mês', value: formatCurrency(monthTotal), tone: 'brand' },
              { label: `Ano ${year}`, value: formatCurrency(yearTotal) },
              { label: 'Sócios', value: String(partners.size) },
              {
                label: 'Lucro apurado (mês)',
                value: formatCurrency(dre.netResult),
                tone: dre.netResult >= 0 ? 'positive' : 'negative',
              },
            ]}
          />
        }
      >
        {profitDistributions.length === 0 ? (
          <EmptyState
            icon="chartPie"
            title="Nenhuma distribuição registrada"
            description="Registre o rateio do lucro entre os sócios. Isso não altera o resultado operacional da DRE."
          />
        ) : (
          <div className="space-y-3">
            {[...profitDistributions]
              .sort((a, b) => b.date.localeCompare(a.date))
              .map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-3 p-3 rounded-xl bg-gray-50 dark:bg-gray-700/50">
                  <div className="min-w-0">
                    <p className="font-medium text-gray-900 dark:text-white truncate">{item.partner}</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      {formatDate(item.date)} • competência {formatMonthLabel(item.competence)}
                    </p>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <p className="font-semibold text-gray-900 dark:text-white whitespace-nowrap">{formatCurrency(item.amount)}</p>
                    <p className="text-xs text-gray-500">fora da DRE operacional</p>
                  </div>
                  <button
                    onClick={() => setToDelete(item)}
                    title="Excluir"
                    aria-label="Excluir distribuição"
                    className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors flex-shrink-0"
                  >
                    <Icon name="trash" size={16} />
                  </button>
                </div>
              ))}
          </div>
        )}
      </DataListPanel>

      <ConfirmDialog
        isOpen={!!toDelete}
        title="Excluir distribuição"
        message={toDelete ? `Excluir a distribuição de "${toDelete.partner}"?` : ''}
        confirmLabel="Excluir"
        onConfirm={() => { if (toDelete) deleteProfitDistribution(toDelete.id); }}
        onClose={() => setToDelete(null)}
      />
    </OperationalPageLayout>
  );
};


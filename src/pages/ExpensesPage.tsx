// 🎨 [INÍCIO: PÁGINA - EXPENSES]
import { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { useWorkspaceConfig } from '../hooks/useWorkspaceConfig.ts';
import { Button } from '../components/ui/Button.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { SegmentedControl } from '../components/ui/SegmentedControl.tsx';
import { FinancialTimeSeriesChart } from '../components/charts/FinancialTimeSeriesChart.tsx';
import { OperationalPageLayout } from '../components/layout/OperationalPageLayout.tsx';
import { QuickEntryPanel } from '../components/layout/QuickEntryPanel.tsx';
import { DataListPanel } from '../components/layout/DataListPanel.tsx';
import { PageMetrics } from '../components/layout/PageMetrics.tsx';
import { TransactionFields } from '../components/forms/TransactionFields.tsx';
import { CategoryManagerModal } from '../components/forms/CategoryManagerModal.tsx';
import { Icon } from '../lib/icons.tsx';
import { downloadText, toCsv } from '../lib/download.ts';
import { formatMonthLabel, getCurrentMonth, monthsFromDates } from '../lib/format.ts';
import { emptyTransactionForm, formToTransaction, validateTransactionForm } from '../lib/transactionForm.ts';
import { contaPadrao } from '../services/settings.ts';
import { contaComoDespesa, fixedExpensesTotal, largestExpense, totalByType } from '../lib/totals.ts';
import { addMonthsISO } from '../lib/recurrence.ts';
import type { TransactionFormState } from '../lib/transactionForm.ts';

// 🎨 [INÍCIO: PÁGINA - EXPENSESPAGE - EXPENSE TAB]
export type ExpenseTab = 'all' | 'fixed' | 'variable';

const inputClass =
  'px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-indigo-500 outline-none';

/**
 * Tela única de Despesas (Pessoal) / Custos (Empresa), com abas Todas | Fixas | Variáveis.
 *
 * Fixa × Variável é uma CLASSIFICAÇÃO (`isFixed`), não uma categoria — por isso as duas
 * visões compartilham a mesma lista. Os rótulos vêm do ambiente ativo (§61).
 */
// 🎨 [FIM: PÁGINA - EXPENSESPAGE - EXPENSE TAB]
// 🎨 [INÍCIO: PÁGINA - EXPENSESPAGE - EXPENSES PAGE]
export const ExpensesPage: React.FC<{ initialTab?: ExpenseTab }> = ({ initialTab = 'all' }) => {
  const { transactions, categories, accounts, costCenters, currentWorkspace, addTransaction, addRecurrenceRule, formatCurrency, formatDate } = useApp();
  const labels = useWorkspaceConfig().expenses;

  const [tab, setTab] = useState<ExpenseTab>(initialTab);
  const [selectedMonth, setSelectedMonth] = useState('');
  const [search, setSearch] = useState('');
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [form, setForm] = useState<TransactionFormState>(() =>
    emptyTransactionForm({ accountId: contaPadrao(accounts) }),
  );

  const expenses = useMemo(
    () => transactions.filter((t) => t.type === 'expense').sort((a, b) => b.date.localeCompare(a.date)),
    [transactions],
  );

  const months = useMemo(() => monthsFromDates(expenses.map((t) => t.date)), [expenses]);
  const month = months.includes(selectedMonth) ? selectedMonth : months[0] ?? getCurrentMonth();
  const monthExpenses = useMemo(() => expenses.filter((t) => t.date.startsWith(month)), [expenses, month]);

  // Números pelo CONTRATO (§3) — a tela só RENDERIZA; nenhuma soma inline (§M4).
  const total = totalByType(monthExpenses, 'expense');
  const fixedTotal = fixedExpensesTotal(monthExpenses);
  const variableTotal = total - fixedTotal;
  const average = months.length > 0 ? totalByType(expenses, 'expense') / months.length : 0;
  const largest = largestExpense(monthExpenses);

  const visible = useMemo(() => {
    const byTab = tab === 'all' ? monthExpenses : monthExpenses.filter((t) => t.isFixed === (tab === 'fixed'));
    const term = search.trim().toLowerCase();
    return term ? byTab.filter((t) => t.description.toLowerCase().includes(term)) : byTab;
  }, [monthExpenses, tab, search]);

  function setField<K extends keyof TransactionFormState>(key: K, value: TransactionFormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  const handleSubmit = () => {
    const next = validateTransactionForm(form);
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    const transaction = formToTransaction({ ...form, type: 'expense' });
    addTransaction(transaction);

    // Marcado como "Recorrente": cria a regra já apontando para a PRÓXIMA competência,
    // para o lançamento recém-criado não ser gerado de novo (§15).
    if (form.isRecurring) {
      const dueDay = Number(transaction.date.slice(8, 10)) || undefined;
      addRecurrenceRule({
        template: {
          type: 'expense',
          description: transaction.description,
          amount: transaction.amount,
          categoryId: transaction.categoryId,
          subcategoryId: transaction.subcategoryId,
          costCenterId: transaction.costCenterId,
          accountId: transaction.accountId,
          cardId: transaction.cardId,
          isFixed: transaction.isFixed,
          tags: transaction.tags,
          notes: transaction.notes,
        },
        frequency: 'monthly',
        dueDay,
        startDate: addMonthsISO(transaction.date, 1, dueDay),
        active: true,
      });
    }

    setForm((prev) => emptyTransactionForm({ accountId: prev.accountId, isFixed: prev.isFixed }));
    setErrors({});
  };

  const handleExport = () => {
    const rows: (string | number)[][] = [
      ['Data', 'Descrição', 'Tipo', 'Categoria', ...(labels.useCostCenter ? ['Centro de custo'] : []), 'Conta', 'Status', 'Valor'],
    ];
    visible.forEach((t) =>
      rows.push([
        t.date,
        t.description,
        t.isFixed ? labels.fixedLabel : labels.variableLabel,
        categories.find((c) => c.id === t.categoryId)?.name ?? '-',
        ...(labels.useCostCenter ? [costCenters.find((c) => c.id === t.costCenterId)?.name ?? '-'] : []),
        accounts.find((a) => a.id === t.accountId)?.name ?? '-',
        t.status,
        t.amount,
      ]),
    );
    downloadText(`${labels.itemSingular}s-${month}.csv`, toCsv(rows), 'text/csv;charset=utf-8');
  };

  const tabOptions = [
    { value: 'all' as ExpenseTab, label: labels.allTab },
    { value: 'fixed' as ExpenseTab, label: labels.fixedTab },
    { value: 'variable' as ExpenseTab, label: labels.variableTab },
  ];

  return (
    <OperationalPageLayout
      title={labels.title}
      description={labels.description}
      mobileEntryLabel="Nova despesa"
      aside={
        <QuickEntryPanel
          title={labels.quickEntryTitle}
          onSubmit={handleSubmit}
          submitLabel="Salvar"
          footer={
            <button
              type="button"
              onClick={() => setCategoryModalOpen(true)}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-indigo-600 dark:text-indigo-300 hover:text-indigo-700 dark:hover:text-indigo-200"
            >
              <Icon name="edit" size={15} /> Categorias de {labels.useCostCenter ? 'custo' : 'despesa'}
            </button>
          }
        >
          <SegmentedControl
            ariaLabel={labels.typeLabel}
            fullWidth
            size="sm"
            options={[
              { value: 'fixed', label: labels.fixedLabel },
              { value: 'variable', label: labels.variableLabel },
            ]}
            value={form.isFixed ? 'fixed' : 'variable'}
            onChange={(value) => setField('isFixed', value === 'fixed')}
          />

          <TransactionFields
            form={form}
            errors={errors}
            onChange={setField}
            showTypeTabs={false}
            showCard
            showCostCenter={labels.useCostCenter}
            showFixedFlags={false}
            layout="stack"
            dateLabel={form.isFixed ? 'Vencimento' : 'Data'}
          />

          {form.isFixed && (
            <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
              <input
                type="checkbox"
                checked={form.isRecurring}
                onChange={(e) => setField('isRecurring', e.target.checked)}
                className="w-4 h-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
              />
              Recorrente
            </label>
          )}
        </QuickEntryPanel>
      }
    >
      <DataListPanel
        metrics={
          <PageMetrics
            items={[
              { label: labels.metrics.total, value: formatCurrency(total), hint: `Média ${formatCurrency(average)} • Maior ${formatCurrency(largest)}` },
              { label: labels.metrics.fixed, value: formatCurrency(fixedTotal) },
              { label: labels.metrics.variable, value: formatCurrency(variableTotal) },
            ]}
          />
        }
        filters={
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <SegmentedControl ariaLabel={labels.title} options={tabOptions} value={tab} onChange={setTab} size="sm" />
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              {months.length > 0 && (
                <select value={month} onChange={(e) => setSelectedMonth(e.target.value)} className={inputClass}>
                  {months.map((m) => (
                    <option key={m} value={m}>{formatMonthLabel(m)}</option>
                  ))}
                </select>
              )}
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Buscar ${labels.itemSingular}...`}
                className={`${inputClass} w-full sm:w-56`}
              />
              <Button variant="secondary" size="sm" onClick={handleExport} disabled={visible.length === 0}>
                <Icon name="download" size={14} /> Exportar
              </Button>
            </div>
          </div>
        }
      >
        {expenses.length === 0 ? (
          <EmptyState
            icon="trendingDown"
            title="Nenhum lançamento cadastrado"
            description="Use o formulário ao lado para registrar o primeiro lançamento."
          />
        ) : visible.length === 0 ? (
          <EmptyState
            icon="search"
            title="Nenhum lançamento encontrado"
            description="Ajuste a busca, a aba ou selecione outro mês."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-gray-200 dark:border-gray-700">
                  <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Data</th>
                  <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Descrição</th>
                  <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase">{labels.typeLabel}</th>
                  <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase hidden sm:table-cell">Categoria</th>
                  {labels.useCostCenter && (
                    <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase hidden lg:table-cell">Centro de custo</th>
                  )}
                  <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase hidden md:table-cell">Conta</th>
                  <th className="text-right px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Valor</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((t) => {
                  /*
                   * A LISTA mostra a SITUAÇÃO do lançamento; o "Total" conta o REALIZADO pelo
                   * contrato (§3): pago ou compra de cartão (competência). Pendente/atrasado SEM
                   * cartão e cancelado ficam de fora — sem esta legenda, a soma das linhas parece
                   * não bater com o Total.
                   */
                  const entraNoTotal = contaComoDespesa(t);
                  return (
                  <tr key={t.id} className="border-b border-gray-100 dark:border-gray-700/50 hover:bg-gray-50 dark:hover:bg-gray-700/30">
                    <td className="px-4 py-3 text-sm text-gray-500 whitespace-nowrap">{formatDate(t.date)}</td>
                    <td className="px-4 py-3 text-sm text-gray-900 dark:text-white">
                      {t.description}
                      {!entraNoTotal && (
                        <span className="block text-xs font-normal text-gray-400 dark:text-gray-500">
                          {t.status === 'pending' ? 'Pendente' : t.status === 'overdue' ? 'Atrasado' : 'Cancelado'} — não entra no Total
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-1 text-xs rounded-full font-medium ${
                          t.isFixed
                            ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300'
                            : 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400'
                        }`}
                      >
                        {t.isFixed ? labels.fixedLabel : labels.variableLabel}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 hidden sm:table-cell">
                      {categories.find((c) => c.id === t.categoryId)?.name ?? '-'}
                    </td>
                    {labels.useCostCenter && (
                      <td className="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 hidden lg:table-cell">
                        {costCenters.find((c) => c.id === t.costCenterId)?.name ?? '-'}
                      </td>
                    )}
                    <td className="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 hidden md:table-cell">
                      {accounts.find((a) => a.id === t.accountId)?.name ?? '-'}
                    </td>
                    <td className="px-4 py-3 text-sm font-semibold text-red-500 text-right whitespace-nowrap">
                      - {formatCurrency(t.amount)}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </DataListPanel>

      <FinancialTimeSeriesChart
        context={currentWorkspace.type}
        initialView={labels.useCostCenter ? 'fixedVariable' : 'incomeExpense'}
      />

      <CategoryManagerModal
        isOpen={categoryModalOpen}
        onClose={() => setCategoryModalOpen(false)}
        type="expense"
      />
    </OperationalPageLayout>
  );
};

/** Gastos Fixos (compatibilidade): abre a tela unificada já na aba de fixas. */
// 🎨 [FIM: PÁGINA - EXPENSESPAGE - EXPENSES PAGE]
// 🎨 [INÍCIO: PÁGINA - EXPENSESPAGE - FIXED EXPENSES PAGE]
export const FixedExpensesPage: React.FC = () => <ExpensesPage initialTab="fixed" />;

/** Gastos Variáveis (compatibilidade): abre a tela unificada já na aba de variáveis. */
// 🎨 [FIM: PÁGINA - EXPENSESPAGE - FIXED EXPENSES PAGE]
// 🎨 [INÍCIO: PÁGINA - EXPENSESPAGE - VARIABLE EXPENSES PAGE]
export const VariableExpensesPage: React.FC = () => <ExpensesPage initialTab="variable" />;
// 🎨 [FIM: PÁGINA - EXPENSESPAGE - VARIABLE EXPENSES PAGE]

// 🎨 [FIM: PÁGINA - EXPENSES]

// 🎨 [INÍCIO: PÁGINA - EXPENSES]
import { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { useWorkspaceConfig } from '../hooks/useWorkspaceConfig.ts';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { SegmentedControl } from '../components/ui/SegmentedControl.tsx';
import { FinancialTimeSeriesChart } from '../components/charts/FinancialTimeSeriesChart.tsx';
import { OperationalPageLayout } from '../components/layout/OperationalPageLayout.tsx';
import { QuickEntryPanel } from '../components/layout/QuickEntryPanel.tsx';
import { DataListPanel } from '../components/layout/DataListPanel.tsx';
import { ListFilterBar } from '../components/layout/ListFilterBar.tsx';
import { PageMetrics } from '../components/layout/PageMetrics.tsx';
import { TransactionFields } from '../components/forms/TransactionFields.tsx';
import { CategoryManagerModal } from '../components/forms/CategoryManagerModal.tsx';
import { Icon } from '../lib/icons.tsx';
import { downloadText, toCsv } from '../lib/download.ts';
import { formatMonthLabel, getCurrentMonth } from '../lib/format.ts';
import { emptyTransactionForm, formToTransaction, validateTransactionForm } from '../lib/transactionForm.ts';
import { contaPadrao } from '../services/settings.ts';
import { useConsultaFatiada } from '../services/queries.ts';
import { useDashboardSummary } from '../hooks/useDashboardSummary.ts';
import { contaComoDespesa, fixedExpensesTotal, largestExpense, totalByType } from '../lib/totals.ts';
import { addMonthsISO } from '../lib/recurrence.ts';
import type { TransactionFormState } from '../lib/transactionForm.ts';
import type { Transaction } from '../types/index.ts';

// 🎨 [INÍCIO: PÁGINA - EXPENSES - EXPENSE TAB]
export type ExpenseTab = 'all' | 'fixed' | 'variable';

/**
 * Tela única de Despesas (Pessoal) / Custos (Empresa), com abas Todas | Fixas | Variáveis.
 *
 * Fixa × Variável é uma CLASSIFICAÇÃO (`isFixed`), não uma categoria — por isso as duas
 * visões compartilham a mesma lista. Os rótulos vêm do ambiente ativo (§61).
 */
// 🎨 [FIM: PÁGINA - EXPENSES - EXPENSE TAB]
// 🎨 [INÍCIO: PÁGINA - EXPENSES - EXPENSES PAGE]
export const ExpensesPage: React.FC<{ initialTab?: ExpenseTab }> = ({ initialTab = 'all' }) => {
  const { categories, accounts, costCenters, currentWorkspace, addTransaction, addRecurrenceRule, formatCurrency, formatDate } = useApp();
  const labels = useWorkspaceConfig().expenses;

  const [tab, setTab] = useState<ExpenseTab>(initialTab);
  const [selectedMonth, setSelectedMonth] = useState('');
  const [search, setSearch] = useState('');
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [form, setForm] = useState<TransactionFormState>(() =>
    emptyTransactionForm({ accountId: contaPadrao(accounts) }),
  );
  // 🎨 [INÍCIO: PÁGINA - EXPENSES - JANELA DO CELULAR]
  /*
   * Controla a janela do celular (`mobileEntryLabel`). Sem isto o layout usa o estado INTERNO e a
   * janela continuava aberta depois de salvar — o usuário cadastrava e ficava preso na modal.
   */
  const [entradaAberta, setEntradaAberta] = useState(false);
  // 🎨 [FIM: PÁGINA - EXPENSES - JANELA DO CELULAR]

  /*
   * FATIA por PERÍODO (§T3 / `services/queries.ts`): a tela NÃO precisa da coleção de transações
   * INTEIRA. O seletor de mês vem de `transactions/months?type=expense` (§3.2) e a lista lê o MÊS
   * selecionado do servidor (`GET /api/transactions?type=expense&from&to`).
   */
  // 🎨 [INÍCIO: PÁGINA - EXPENSES - FATIA POR PERIODO]
  const { dados: mesesServidor } = useConsultaFatiada<string[]>('transactions/months', { type: 'expense' });
  const months = mesesServidor ?? [];
  const month = months.includes(selectedMonth) ? selectedMonth : months[0] ?? getCurrentMonth();

  const { dados: doMesServidor } = useConsultaFatiada<Transaction[]>('transactions', {
    type: 'expense',
    from: `${month}-01`,
    to: `${month}-31`,
  });
  const monthExpenses = doMesServidor ?? [];
  // 🎨 [FIM: PÁGINA - EXPENSES - FATIA POR PERIODO]

  // Números pelo CONTRATO (§3) — a tela só RENDERIZA; nenhuma soma inline (§M4).
  const total = totalByType(monthExpenses, 'expense');
  const fixedTotal = fixedExpensesTotal(monthExpenses);
  const variableTotal = total - fixedTotal;
  // MÉDIA mensal (all-time) vem do SERVIDOR (§4): `expenseAverage` do resumo — nunca somar o histórico aqui.
  const resumo = useDashboardSummary(month);
  const average = resumo?.expenseAverage ?? 0;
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
    const next = validateTransactionForm(form, accounts);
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
    // 🎨 [INÍCIO: PÁGINA - EXPENSES - FECHAMENTO DA JANELA]
    setEntradaAberta(false);
    // 🎨 [FIM: PÁGINA - EXPENSES - FECHAMENTO DA JANELA]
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
      mobileEntryOpen={entradaAberta}
      onMobileEntryOpenChange={(aberto) => setEntradaAberta(aberto)}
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
          <ListFilterBar
            tabs={{ options: tabOptions, value: tab, onChange: setTab, ariaLabel: labels.title }}
            month={{ options: months, value: month, onChange: setSelectedMonth, formatLabel: formatMonthLabel }}
            search={{ value: search, onChange: setSearch, placeholder: `Buscar ${labels.itemSingular}...` }}
            onExport={handleExport}
            exportDisabled={visible.length === 0}
          />
        }
      >
        {monthExpenses.length === 0 ? (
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
// 🎨 [FIM: PÁGINA - EXPENSES - EXPENSES PAGE]
// 🎨 [INÍCIO: PÁGINA - EXPENSES - FIXED EXPENSES PAGE]
export const FixedExpensesPage: React.FC = () => <ExpensesPage initialTab="fixed" />;

/** Gastos Variáveis (compatibilidade): abre a tela unificada já na aba de variáveis. */
// 🎨 [FIM: PÁGINA - EXPENSES - FIXED EXPENSES PAGE]
// 🎨 [INÍCIO: PÁGINA - EXPENSES - VARIABLE EXPENSES PAGE]
export const VariableExpensesPage: React.FC = () => <ExpensesPage initialTab="variable" />;
// 🎨 [FIM: PÁGINA - EXPENSES - VARIABLE EXPENSES PAGE]

// 🎨 [FIM: PÁGINA - EXPENSES]

// 🎨 [INÍCIO: PÁGINA - REVENUES]
import { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { useWorkspaceConfig } from '../hooks/useWorkspaceConfig.ts';
import { Card } from '../components/ui/Card.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { OperationalPageLayout } from '../components/layout/OperationalPageLayout.tsx';
import { QuickEntryPanel } from '../components/layout/QuickEntryPanel.tsx';
import { DataListPanel } from '../components/layout/DataListPanel.tsx';
import { ListFilterBar } from '../components/layout/ListFilterBar.tsx';
import { PageMetrics } from '../components/layout/PageMetrics.tsx';
import { FinancialTimeSeriesChart } from '../components/charts/FinancialTimeSeriesChart.tsx';
import { TransactionFields } from '../components/forms/TransactionFields.tsx';
import { CategoryFormModal } from '../components/forms/CategoryFormModal.tsx';
import { Icon } from '../lib/icons.tsx';
import { downloadText, toCsv } from '../lib/download.ts';
import { formatMonthLabel, getCurrentMonth } from '../lib/format.ts';
import { categoryBreakdownWithColor, statusBreakdown } from '../lib/reportSections.ts';
import { creditosSemContrapartidaTotal, monthTotals } from '../lib/totals.ts';
import { emptyTransactionForm, formToTransaction, validateTransactionForm } from '../lib/transactionForm.ts';
import { contaPadrao } from '../services/settings.ts';
import { useConsultaFatiada } from '../services/queries.ts';
import type { TransactionFormState } from '../lib/transactionForm.ts';
import type { Transaction } from '../types/index.ts';

/**
 * Entradas de caixa no padrão compacto `FAZER | ACOMPANHAR`.
 *
 * A MESMA tela serve os dois ambientes (§61): "Recebimentos" no Pessoal e "Receitas"
 * na Empresa — os rótulos vêm de `useWorkspaceConfig()`.
 */
export const RevenuesPage: React.FC = () => {
  const { categories, accounts, currentWorkspace, addTransaction, formatCurrency, formatDate } = useApp();
  const labels = useWorkspaceConfig().revenues;

  const [selectedMonth, setSelectedMonth] = useState('');
  const [search, setSearch] = useState('');
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [form, setForm] = useState<TransactionFormState>(() =>
    emptyTransactionForm({ type: 'income', accountId: contaPadrao(accounts) }),
  );
  // 🎨 [INÍCIO: PÁGINA - REVENUES - JANELA DO CELULAR]
  /*
   * Controla a janela do celular (`mobileEntryLabel`). Sem isto o layout usa o estado INTERNO e a
   * janela continuava aberta depois de salvar — o usuário cadastrava e ficava preso na modal.
   */
  const [entradaAberta, setEntradaAberta] = useState(false);
  // 🎨 [FIM: PÁGINA - REVENUES - JANELA DO CELULAR]

  /*
   * FATIA por PERÍODO (§T3 / `services/queries.ts`): a tela NÃO precisa da coleção de transações
   * INTEIRA. O seletor de mês vem de `transactions/months?type=income` (só os meses COM receita, §3.2)
   * e a lista lê o MÊS selecionado do servidor (`GET /api/transactions?from&to`). Abrir as Receitas
   * não baixa o histórico todo — o que importa quando a base cresce.
   */
  // 🎨 [INÍCIO: PÁGINA - REVENUES - FATIA POR PERIODO]
  const { dados: mesesServidor } = useConsultaFatiada<string[]>('transactions/months', { type: 'income' });
  const months = mesesServidor ?? [];
  const month = months.includes(selectedMonth) ? selectedMonth : months[0] ?? getCurrentMonth();

  const { dados: doMesServidor } = useConsultaFatiada<Transaction[]>('transactions', {
    from: `${month}-01`,
    to: `${month}-31`,
  });
  /** TODOS os lançamentos do mês: base do CONTRATO (§3), que também enxerga o crédito sem contrapartida. */
  const monthTransactions = doMesServidor ?? [];
  const monthIncome = useMemo(
    () => monthTransactions.filter((t) => t.type === 'income').sort((a, b) => b.date.localeCompare(a.date)),
    [monthTransactions],
  );
  // 🎨 [FIM: PÁGINA - REVENUES - FATIA POR PERIODO]

  /*
   * "Recebido" = o MESMO número do Dashboard e da DRE: `monthTotals` (contrato §3) soma a receita
   * PAGA **e** o CRÉDITO SEM CONTRAPARTIDA (§47 — transferência para a MESMA conta, dinheiro que
   * entrou de fora do app). Antes o card usava só `type === 'income'` e divergia do Dashboard sem
   * explicação: o valor existia no resultado e não na lista.
   */
  const receitasDoMes = useMemo(() => monthTotals(monthTransactions).receitas, [monthTransactions]);
  /** Quanto do "Recebido" veio de crédito sem contrapartida — o que a LISTA (por tipo) não mostra. */
  const creditos = useMemo(
    () => creditosSemContrapartidaTotal(monthTransactions),
    [monthTransactions],
  );

  // Situação do mês pela FONTE ÚNICA de Relatórios (§3). "A receber"/"Atrasado" são a SITUAÇÃO do
  // tipo `income`; o crédito sem contrapartida é sempre pago e já está dentro de `receitasDoMes`.
  const status = useMemo(() => statusBreakdown(monthIncome, 'income'), [monthIncome]);
  const received = receitasDoMes;
  const open = status.pending;
  const overdue = status.overdue;

  /**
   * Composição por categoria pelo CONTRATO (§3 / §P2-7A): só receita RECEBIDA entra.
   *
   * Antes este cálculo somava TODOS os status (inclusive cancelado) e o quadro ficava MAIOR que os
   * cards da própria tela, que usam `statusBreakdown`. A cor vem da categoria cadastrada — trocar a
   * cor em Configurações vale aqui e nas roscas; "Sem categoria" fica no cinza neutro.
   */
  const byCategory = useMemo(
    () => categoryBreakdownWithColor(monthTransactions, 'income', categories),
    [monthTransactions, categories],
  );

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return term ? monthIncome.filter((t) => t.description.toLowerCase().includes(term)) : monthIncome;
  }, [monthIncome, search]);

  function setField<K extends keyof TransactionFormState>(key: K, value: TransactionFormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  const handleSubmit = () => {
    const next = validateTransactionForm(form, accounts);
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    addTransaction(formToTransaction({ ...form, type: 'income' }));
    setForm((prev) => emptyTransactionForm({ type: 'income', accountId: prev.accountId }));
    setErrors({});
    // 🎨 [INÍCIO: PÁGINA - REVENUES - FECHAMENTO DA JANELA]
    setEntradaAberta(false);
    // 🎨 [FIM: PÁGINA - REVENUES - FECHAMENTO DA JANELA]
  };

  const handleExport = () => {
    const rows: (string | number)[][] = [['Data', 'Descrição', 'Categoria', 'Conta', 'Status', 'Valor']];
    visible.forEach((t) =>
      rows.push([
        t.date,
        t.description,
        categories.find((c) => c.id === t.categoryId)?.name ?? '-',
        accounts.find((a) => a.id === t.accountId)?.name ?? '-',
        t.status,
        t.amount,
      ]),
    );
    downloadText(`${labels.itemSingular}s-${month}.csv`, toCsv(rows), 'text/csv;charset=utf-8');
  };

  return (
    <OperationalPageLayout
      title={labels.title}
      description={labels.description}
      mobileEntryLabel="Nova receita"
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
              <Icon name="add" size={15} /> Nova categoria
            </button>
          }
        >
          <TransactionFields
            form={form}
            errors={errors}
            onChange={setField}
            showTypeTabs={false}
            showCard={false}
            showFixedFlags={false}
            layout="stack"
            dateLabel="Data"
          />
        </QuickEntryPanel>
      }
    >
      <DataListPanel
        metrics={
          <div className="space-y-2">
            <PageMetrics
              items={[
                { label: labels.metrics.received, value: formatCurrency(received), tone: 'positive' },
                { label: labels.metrics.open, value: formatCurrency(open) },
                {
                  label: labels.metrics.overdue,
                  value: formatCurrency(overdue),
                  tone: overdue > 0 ? 'negative' : 'default',
                },
              ]}
            />
            {/* A linha que a LISTA não mostra (§47): sem ela o card e o Dashboard divergem. */}
            {creditos > 0 && (
              <p className="text-xs text-amber-700 dark:text-amber-300">
                Inclui {formatCurrency(creditos)} de <strong>crédito sem contrapartida</strong> (§47 —
                transferência para a mesma conta: o dinheiro entrou e conta como receita). São
                transferências, por isso não aparecem na lista abaixo.
              </p>
            )}
          </div>
        }
        filters={
          <ListFilterBar
            summary={<>{visible.length} lançamento{visible.length === 1 ? '' : 's'} em {formatMonthLabel(month)}</>}
            month={{ options: months, value: month, onChange: setSelectedMonth, formatLabel: formatMonthLabel }}
            search={{ value: search, onChange: setSearch, placeholder: `Buscar ${labels.itemSingular}...` }}
            onExport={handleExport}
            exportDisabled={visible.length === 0}
          />
        }
      >
        {monthIncome.length === 0 ? (
          <EmptyState
            icon="trendingUp"
            title="Nenhum lançamento cadastrado"
            description={`Use o formulário ao lado para registrar o primeiro ${labels.itemSingular}.`}
          />
        ) : visible.length === 0 ? (
          <EmptyState
            icon="search"
            title="Nenhum lançamento encontrado"
            description="Ajuste a busca ou selecione outro mês."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-gray-200 dark:border-gray-700">
                  <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Data</th>
                  <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Descrição</th>
                  <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase hidden sm:table-cell">Categoria</th>
                  <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase hidden md:table-cell">Conta</th>
                  <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase hidden lg:table-cell">Status</th>
                  <th className="text-right px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Valor</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((t) => (
                  <tr key={t.id} className="border-b border-gray-100 dark:border-gray-700/50 hover:bg-gray-50 dark:hover:bg-gray-700/30">
                    <td className="px-4 py-3 text-sm text-gray-500 whitespace-nowrap">{formatDate(t.date)}</td>
                    <td className="px-4 py-3 text-sm text-gray-900 dark:text-white">{t.description}</td>
                    <td className="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 hidden sm:table-cell">
                      {categories.find((c) => c.id === t.categoryId)?.name ?? '-'}
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 hidden md:table-cell">
                      {accounts.find((a) => a.id === t.accountId)?.name ?? '-'}
                    </td>
                    <td className="px-4 py-3 hidden lg:table-cell">
                      <span
                        className={`px-2 py-1 text-xs rounded-full font-medium ${
                          t.status === 'paid'
                            ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
                            : t.status === 'pending'
                              ? 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400'
                              : 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'
                        }`}
                      >
                        {t.status === 'paid' ? 'Recebido' : t.status === 'pending' ? 'A receber' : 'Atrasado'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-sm font-semibold text-green-600 text-right whitespace-nowrap">
                      + {formatCurrency(t.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DataListPanel>

      <FinancialTimeSeriesChart context={currentWorkspace.type} initialView="incomeExpense" />

      <Card className="p-5">
        <h3 className="font-semibold text-gray-900 dark:text-white mb-4">{labels.title} por categoria</h3>
        {byCategory.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-gray-400">Sem dados no período.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-3">
            {byCategory.map((item) => (
              <div key={item.id} className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: item.color ?? '#9ca3af' }} />
                  <span className="text-sm text-gray-700 dark:text-gray-200 truncate">{item.name}</span>
                </div>
                <span className="text-sm font-semibold text-gray-900 dark:text-white whitespace-nowrap">{formatCurrency(item.value)}</span>
              </div>
            ))}
          </div>
        )}
      </Card>

      <CategoryFormModal isOpen={categoryModalOpen} onClose={() => setCategoryModalOpen(false)} defaultType="income" />
    </OperationalPageLayout>
  );
};

// 🎨 [FIM: PÁGINA - REVENUES]

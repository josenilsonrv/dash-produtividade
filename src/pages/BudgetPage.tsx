// 🎨 [INÍCIO: PÁGINA - BUDGET]
import { useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useApp } from '../context/AppContext.tsx';
import { Button } from '../components/ui/Button.tsx';
import { Card } from '../components/ui/Card.tsx';
import { ConfirmDialog } from '../components/ui/ConfirmDialog.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { Field, MoneyInput, Select } from '../components/ui/Field.tsx';
import { PageMetrics } from '../components/layout/PageMetrics.tsx';
import { OperationalPageLayout } from '../components/layout/OperationalPageLayout.tsx';
import { DataListPanel } from '../components/layout/DataListPanel.tsx';
import { ItemActionsMenu } from '../components/ui/ItemActionsMenu.tsx';
import { BudgetFormModal } from '../components/forms/BudgetFormModal.tsx';
import { formatMonthLabel, getCurrentMonth, percentual } from '../lib/format.ts';
import { totalByCategory } from '../lib/totals.ts';
import { Icon, resolveIcon } from '../lib/icons.tsx';
import type { Budget } from '../types/index.ts';

/** Orçamento mensal por categoria, calculado pelos lançamentos pagos do mês corrente. */
export const BudgetPage: React.FC = () => {
  const { budgets, categories, transactions, addBudget, formatCurrency, deleteBudget } = useApp();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Budget | null>(null);
  const [toDelete, setToDelete] = useState<Budget | null>(null);
  const [form, setForm] = useState({ categoryId: '', amount: '0,00' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  // Cadastro INLINE no conceito dos Relatórios: card que abre o painel abaixo da linha (um por vez).
  const [novoAberto, setNovoAberto] = useState(false);
  const reduceMotion = useReducedMotion();
  const animacao = reduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : {
        initial: { clipPath: 'inset(0 100% 0 0)', opacity: 0 },
        animate: { clipPath: 'inset(0 0% 0 0)', opacity: 1 },
        exit: { clipPath: 'inset(0 100% 0 0)', opacity: 0 },
      };

  const budgetStatus = useMemo(() => {
    const currentMonth = getCurrentMonth();
    const monthTx = transactions.filter((t) => t.date.startsWith(currentMonth));
    return budgets.map(budget => {
      const cat = categories.find(c => c.id === budget.categoryId);
      // Orçamento = COMPETÊNCIA da categoria pelo CONTRATO (§3): a compra de cartão conta no mês
      // da compra (mesmo pendente) e o gasto cancelado não conta — igual ao Dashboard/DRE.
      const spent = totalByCategory(monthTx, budget.categoryId);
      const percentage = percentual(spent, budget.amount);
      return { ...budget, category: cat, spent, percentage };
    });
  }, [budgets, categories, transactions]);

  const totalBudget = budgets.reduce((s, b) => s + b.amount, 0);
  const totalSpent = budgetStatus.reduce((s, b) => s + b.spent, 0);

  const expenseCategories = categories.filter((c) => c.type === 'expense' || c.type === 'both');
  const availableCategories = expenseCategories.filter(
    (c) => !budgets.some((b) => b.categoryId === c.id),
  );

  /** Cadastro rápido do orçamento do mês. */
  const handleCreate = () => {
    const next: Record<string, string> = {};
    if (!form.categoryId) next.categoryId = 'Selecione a categoria.';
    const amount = Number(form.amount.replace(',', '.'));
    if (!amount || amount <= 0) next.amount = 'Informe um valor maior que zero.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    addBudget({ categoryId: form.categoryId, amount, period: 'monthly' });
    setForm({ categoryId: '', amount: '0,00' });
    setErrors({});
  };

  return (
    <OperationalPageLayout
      title="Orçamento Mensal"
      description={formatMonthLabel(getCurrentMonth())}
    >
      <div className="space-y-6">
        {/* Cadastro no conceito dos cards de Relatórios: o painel abre INLINE abaixo da linha. */}
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card className={`p-5 transition-shadow ${novoAberto ? 'ring-2 ring-indigo-500/60' : 'hover:shadow-lg'}`}>
              <button
                type="button"
                onClick={() => setNovoAberto((prev) => !prev)}
                aria-expanded={novoAberto}
                aria-controls="budget-new-panel"
                className="w-full text-left rounded-inner focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-2xl"><Icon name="add" size={24} /></span>
                  <Icon name={novoAberto ? 'chevronUp' : 'chevronDown'} size={16} />
                </div>
                <p className="font-medium text-gray-900 dark:text-white mt-2">Novo Orçamento</p>
                <p className="text-sm text-gray-500">Limite mensal por categoria</p>
              </button>
            </Card>
          </div>

          <AnimatePresence>
            {novoAberto && (
              <motion.div
                id="budget-new-panel"
                {...animacao}
                transition={{ duration: 0.28, ease: 'easeOut' }}
              >
                <Card className="p-5 lg:p-6">
                  <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
                    <div>
                      <h3 className="font-semibold text-gray-900 dark:text-white inline-flex items-center gap-2">
                        <Icon name="add" size={18} />
                        Novo Orçamento
                      </h3>
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        Cada categoria recebe um limite mensal. O consumo é calculado pelos lançamentos do mês.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setNovoAberto(false)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium text-gray-500 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-colors"
                    >
                      Recolher <Icon name="chevronUp" size={15} />
                    </button>
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleCreate();
                    }}
                    className="space-y-4"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <Field label="Categoria" error={errors.categoryId}>
                        <Select
                          value={form.categoryId}
                          onChange={(e) => setForm((prev) => ({ ...prev, categoryId: e.target.value }))}
                          invalid={!!errors.categoryId}
                        >
                          <option value="">Selecione...</option>
                          {availableCategories.map((c) => (
                            <option key={c.id} value={c.id}>{c.name}</option>
                          ))}
                        </Select>
                      </Field>
                      <Field label="Limite mensal (R$)" error={errors.amount}>
                        <MoneyInput
                          value={form.amount}
                          onChange={(valor) => setForm((prev) => ({ ...prev, amount: valor }))}
                          invalid={!!errors.amount}
                        />
                      </Field>
                    </div>
                    <div className="flex justify-end">
                      <Button type="submit">
                        <Icon name="check" size={16} /> Definir orçamento
                      </Button>
                    </div>
                  </form>
                </Card>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

      <DataListPanel
        metrics={
          <PageMetrics
            items={[
              { label: 'Orçado total', value: formatCurrency(totalBudget), tone: 'brand' },
              { label: 'Gasto', value: formatCurrency(totalSpent), tone: 'negative' },
              {
                label: 'Disponível',
                value: formatCurrency(totalBudget - totalSpent),
                tone: totalBudget - totalSpent >= 0 ? 'positive' : 'negative',
              },
            ]}
          />
        }
      >
      {/* Budget Items */}
      <div className="space-y-3">
        {budgetStatus.length === 0 ? (
          <EmptyState
            icon="list"
            title="Nenhum orçamento definido"
            description="Defina limites mensais por categoria no card &quot;Novo Orçamento&quot;, no topo da página."
          />
        ) : budgetStatus.map(item => {
          const statusColor = item.percentage > 90 ? 'red' : item.percentage > 70 ? 'yellow' : 'green';
          const statusText = item.percentage > 90 ? 'Crítico' : item.percentage > 70 ? 'Atenção' : 'Normal';
          return (
            <Card key={item.id} className="p-5">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl flex items-center justify-center text-lg" style={{ backgroundColor: (item.category?.color || '#3b82f6') + '20' }}>
                    {<Icon name={resolveIcon(item.category?.icon || 'folder')} size={18} />}
                  </div>
                  <div>
                    <p className="font-medium text-gray-900 dark:text-white">{item.category?.name}</p>
                    <p className="text-xs text-gray-500">{formatCurrency(item.spent)} de {formatCurrency(item.amount)}</p>
                  </div>
                </div>
                <div className="text-right">
                  <p className={`text-lg font-bold ${
                    statusColor === 'red' ? 'text-red-500' : statusColor === 'yellow' ? 'text-yellow-500' : 'text-green-500'
                  }`}>{item.percentage.toFixed(0)}%</p>
                  <p className={`text-xs font-medium ${
                    statusColor === 'red' ? 'text-red-400' : statusColor === 'yellow' ? 'text-yellow-500' : 'text-green-500'
                  }`}>{statusText}</p>
                </div>
              </div>
              <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-3">
                <div
                  className={`h-3 rounded-full transition-all duration-500 ${
                    statusColor === 'red' ? 'bg-red-500' : statusColor === 'yellow' ? 'bg-yellow-500' : 'bg-green-500'
                  }`}
                  style={{ width: `${Math.min(item.percentage, 100)}%` }}
                />
              </div>
              <div className="flex justify-between mt-2 text-xs text-gray-500">
                <span>Restante: {formatCurrency(Math.max(item.amount - item.spent, 0))}</span>
                <span>{item.percentage > 100 ? `Excedido em ${formatCurrency(item.spent - item.amount)}` : 'Dentro do limite'}</span>
              </div>
              <div className="mt-3 pt-3 border-t border-gray-100 dark:border-gray-700">
                <ItemActionsMenu
                  onEdit={() => { setEditing(item); setModalOpen(true); }}
                  onDelete={() => setToDelete(item)}
                  itemLabel="orçamento"
                />
              </div>
            </Card>
          );
        })}
      </div>
      </DataListPanel>

      <BudgetFormModal isOpen={modalOpen} onClose={() => setModalOpen(false)} editing={editing} />

      <ConfirmDialog
        isOpen={!!toDelete}
        title="Excluir orçamento"
        message={toDelete ? `Excluir o orçamento de "${categories.find(c => c.id === toDelete.categoryId)?.name ?? 'categoria'}"?` : ''}
        confirmLabel="Excluir"
        onConfirm={() => { if (toDelete) deleteBudget(toDelete.id); }}
        onClose={() => setToDelete(null)}
      />
      </div>
    </OperationalPageLayout>
  );
};
// 🎨 [FIM: PÁGINA - BUDGET]

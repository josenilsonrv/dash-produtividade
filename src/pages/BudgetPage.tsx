import { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { Card } from '../components/ui/Card.tsx';
import { ConfirmDialog } from '../components/ui/ConfirmDialog.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { Field, Input, Select } from '../components/ui/Field.tsx';
import { PageMetrics } from '../components/layout/PageMetrics.tsx';
import { OperationalPageLayout } from '../components/layout/OperationalPageLayout.tsx';
import { QuickEntryPanel } from '../components/layout/QuickEntryPanel.tsx';
import { DataListPanel } from '../components/layout/DataListPanel.tsx';
import { BudgetFormModal } from '../components/forms/BudgetFormModal.tsx';
import { formatMonthLabel, getCurrentMonth } from '../lib/format.ts';
import { totalByCategory } from '../lib/totals.ts';
import { Icon, resolveIcon } from '../lib/icons.tsx';
import type { Budget } from '../types/index.ts';

/** Orçamento mensal por categoria, calculado pelos lançamentos pagos do mês corrente. */
export const BudgetPage: React.FC = () => {
  const { budgets, categories, transactions, addBudget, formatCurrency, deleteBudget } = useApp();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Budget | null>(null);
  const [toDelete, setToDelete] = useState<Budget | null>(null);
  const [form, setForm] = useState({ categoryId: '', amount: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});

  const budgetStatus = useMemo(() => {
    const currentMonth = getCurrentMonth();
    const monthTx = transactions.filter((t) => t.date.startsWith(currentMonth));
    return budgets.map(budget => {
      const cat = categories.find(c => c.id === budget.categoryId);
      // Orçamento = COMPETÊNCIA da categoria pelo CONTRATO (§3): a compra de cartão conta no mês
      // da compra (mesmo pendente) e o gasto cancelado não conta — igual ao Dashboard/DRE.
      const spent = totalByCategory(monthTx, budget.categoryId);
      const percentage = (spent / budget.amount) * 100;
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
    setForm({ categoryId: '', amount: '' });
    setErrors({});
  };

  return (
    <OperationalPageLayout
      title="Orçamento Mensal"
      description={formatMonthLabel(getCurrentMonth())}
      aside={
        <QuickEntryPanel
          title="Novo Orçamento"
          onSubmit={handleCreate}
          submitLabel="Definir orçamento"
          footer={
            <p className="text-xs text-gray-400 dark:text-gray-500">
              Cada categoria recebe um limite mensal. O consumo é calculado pelos lançamentos pagos.
            </p>
          }
        >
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
            <Input
              type="number"
              step="0.01"
              min="0"
              value={form.amount}
              onChange={(e) => setForm((prev) => ({ ...prev, amount: e.target.value }))}
              placeholder="0,00"
              invalid={!!errors.amount}
            />
          </Field>
        </QuickEntryPanel>
      }
    >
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
            description="Defina limites mensais por categoria usando o formulário ao lado."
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
              <div className="flex justify-end gap-1 mt-3 pt-3 border-t border-gray-100 dark:border-gray-700">
                <button onClick={() => { setEditing(item); setModalOpen(true); }} title="Editar" aria-label="Editar" className="p-1.5 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 rounded-lg text-gray-400 hover:text-indigo-600 transition-colors">
                  <Icon name="edit" size={16} />
                </button>
                <button onClick={() => setToDelete(item)} title="Excluir" aria-label="Excluir" className="p-1.5 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg text-gray-400 hover:text-red-600 transition-colors">
                  <Icon name="trash" size={16} />
                </button>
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
    </OperationalPageLayout>
  );
};

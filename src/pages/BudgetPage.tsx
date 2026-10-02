// 🎨 [INÍCIO: PÁGINA - BUDGET]
import { useEffect, useMemo, useRef, useState } from 'react';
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
import { useConsultaFatiada } from '../services/queries.ts';
import { Icon, resolveIcon } from '../lib/icons.tsx';
import type { Budget, Transaction } from '../types/index.ts';

/** Orçamento mensal por categoria, calculado pelos lançamentos pagos do mês corrente. */
export const BudgetPage: React.FC = () => {
  const { budgets, categories, addBudget, formatCurrency, deleteBudget } = useApp();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Budget | null>(null);
  const [toDelete, setToDelete] = useState<Budget | null>(null);
  const [form, setForm] = useState({ categoryId: '', amount: '0,00' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  // Cadastro INLINE: o painel abre no topo e fecha ao clicar FORA, no `Esc` ou no "X".
  const [novoAberto, setNovoAberto] = useState(false);
  const painelRef = useRef<HTMLDivElement>(null);
  const gatilhoRef = useRef<HTMLSpanElement>(null);
  const reduceMotion = useReducedMotion();
  const animacao = reduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : {
        initial: { clipPath: 'inset(0 100% 0 0)', opacity: 0 },
        animate: { clipPath: 'inset(0 0% 0 0)', opacity: 1 },
        exit: { clipPath: 'inset(0 100% 0 0)', opacity: 0 },
      };

  /*
   * Fecha o painel ao clicar FORA dele ou no `Esc` — mesmo padrão de `ItemActionsMenu`. O clique
   * no próprio botão do cabeçalho NÃO conta como "fora": ele continua alternando o painel.
   */
  useEffect(() => {
    if (!novoAberto) return;
    const foraDoPainel = (evento: MouseEvent) => {
      const alvo = evento.target as Node;
      if (painelRef.current?.contains(alvo) || gatilhoRef.current?.contains(alvo)) return;
      setNovoAberto(false);
    };
    const escapar = (evento: KeyboardEvent) => {
      if (evento.key === 'Escape') setNovoAberto(false);
    };
    document.addEventListener('mousedown', foraDoPainel);
    document.addEventListener('keydown', escapar);
    return () => {
      document.removeEventListener('mousedown', foraDoPainel);
      document.removeEventListener('keydown', escapar);
    };
  }, [novoAberto]);

  /*
   * FATIA do MÊS CORRENTE (§4 da fase 3): o orçamento compara o gasto do mês com o limite — lê só o
   * mês do servidor (`GET /api/transactions?from&to`), sem baixar a coleção inteira.
   */
  // 🎨 [INÍCIO: PÁGINA - BUDGET - FATIA DO MES]
  const currentMonth = getCurrentMonth();
  const { dados: doMesServidor } = useConsultaFatiada<Transaction[]>('transactions', {
    from: `${currentMonth}-01`,
    to: `${currentMonth}-31`,
  });
  const monthTx = doMesServidor ?? [];
  // 🎨 [FIM: PÁGINA - BUDGET - FATIA DO MES]

  const budgetStatus = useMemo(() => {
    return budgets.map(budget => {
      const cat = categories.find(c => c.id === budget.categoryId);
      // Orçamento = COMPETÊNCIA da categoria pelo CONTRATO (§3): a compra de cartão conta no mês
      // da compra (mesmo pendente) e o gasto cancelado não conta — igual ao Dashboard/DRE.
      const spent = totalByCategory(monthTx, budget.categoryId);
      const percentage = percentual(spent, budget.amount);
      return { ...budget, category: cat, spent, percentage };
    });
  }, [budgets, categories, monthTx]);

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
      description={formatMonthLabel(currentMonth)}
      actions={
        /*
         * Botão PADRÃO de adicionar (as MESMAS classes de "Nova Transação"/"Novo Investimento").
         * O `<span>` só ancora o "clicar fora" (`contents` não muda layout nem classes do botão).
         */
        <span ref={gatilhoRef} className="contents">
          <Button size="sm" className="w-full sm:w-auto" onClick={() => setNovoAberto((prev) => !prev)}>
            <Icon name="add" size={16} /> Novo Orçamento
          </Button>
        </span>
      }
    >
      <div className="space-y-6">
        {/* Painel INLINE (o efeito de expansão continua) — aberto pelo botão do cabeçalho. */}
        <div className="space-y-4">
          <AnimatePresence>
            {novoAberto && (
              <motion.div
                ref={painelRef}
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
                      aria-label="Fechar"
                      title="Fechar"
                      className="p-2 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
                    >
                      <Icon name="close" size={18} />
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
            description="Defina limites mensais por categoria no botão &quot;Novo Orçamento&quot;, no topo da página."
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

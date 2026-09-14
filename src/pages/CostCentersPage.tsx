import { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { Button } from '../components/ui/Button.tsx';
import { Card } from '../components/ui/Card.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { ConfirmDialog } from '../components/ui/ConfirmDialog.tsx';
import { Field, Input } from '../components/ui/Field.tsx';
import { OperationalPageLayout } from '../components/layout/OperationalPageLayout.tsx';
import { QuickEntryPanel } from '../components/layout/QuickEntryPanel.tsx';
import { DataListPanel } from '../components/layout/DataListPanel.tsx';
import { PageMetrics } from '../components/layout/PageMetrics.tsx';
import { Icon } from '../lib/icons.tsx';
import { formatMonthLabel, getCurrentMonth, monthsFromDates } from '../lib/format.ts';
import type { CostCenter } from '../types/index.ts';

interface CenterLine {
  category: string;
  amount: number;
}

interface CenterGroup {
  id: string;
  name: string;
  color?: string;
  /** `undefined` quando as despesas não têm centro de custo atribuído. */
  center?: CostCenter;
  fixed: CenterLine[];
  variable: CenterLine[];
  fixedTotal: number;
  variableTotal: number;
  total: number;
}

const UNASSIGNED = '__unassigned__';

/**
 * Centros de custo (§29): agrupador gerencial INDEPENDENTE da categoria.
 * Cada centro mostra seus custos Fixos e Variáveis, separados por categoria.
 */
export const CostCentersPage: React.FC = () => {
  const { transactions, categories, costCenters, addCostCenter, updateCostCenter, deleteCostCenter, formatCurrency } = useApp();

  const [name, setName] = useState('');
  const [nameError, setNameError] = useState('');
  const [selectedMonth, setSelectedMonth] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [toDelete, setToDelete] = useState<CostCenter | null>(null);

  const expenses = useMemo(
    () => transactions.filter((t) => t.type === 'expense'),
    [transactions],
  );

  const months = useMemo(() => monthsFromDates(expenses.map((t) => t.date)), [expenses]);
  const month = months.includes(selectedMonth) ? selectedMonth : months[0] ?? getCurrentMonth();
  const monthExpenses = useMemo(() => expenses.filter((t) => t.date.startsWith(month)), [expenses, month]);

  const groups = useMemo<CenterGroup[]>(() => {
    const build = (id: string, center?: CostCenter): CenterGroup => {
      const list = monthExpenses.filter((t) => (center ? t.costCenterId === center.id : !t.costCenterId));
      const toLines = (items: typeof list): CenterLine[] => {
        const map = new Map<string, number>();
        items.forEach((t) => {
          const label = categories.find((c) => c.id === t.categoryId)?.name ?? 'Sem categoria';
          map.set(label, (map.get(label) ?? 0) + t.amount);
        });
        return Array.from(map.entries())
          .map(([category, amount]) => ({ category, amount }))
          .sort((a, b) => b.amount - a.amount);
      };

      const fixedItems = list.filter((t) => t.isFixed);
      const variableItems = list.filter((t) => !t.isFixed);
      const fixedTotal = fixedItems.reduce((s, t) => s + t.amount, 0);
      const variableTotal = variableItems.reduce((s, t) => s + t.amount, 0);

      return {
        id,
        name: center?.name ?? 'Sem centro de custo',
        color: center?.color,
        center,
        fixed: toLines(fixedItems),
        variable: toLines(variableItems),
        fixedTotal,
        variableTotal,
        total: fixedTotal + variableTotal,
      };
    };

    const assigned = costCenters.map((center) => build(center.id, center));
    const unassigned = build(UNASSIGNED);
    return [...assigned, unassigned].sort((a, b) => b.total - a.total);
  }, [costCenters, monthExpenses, categories]);

  const totalFixed = groups.reduce((s, g) => s + g.fixedTotal, 0);
  const totalVariable = groups.reduce((s, g) => s + g.variableTotal, 0);
  const total = totalFixed + totalVariable;

  const handleCreate = () => {
    const value = name.trim();
    if (!value) {
      setNameError('Informe o nome do centro de custo.');
      return;
    }
    if (costCenters.some((c) => c.name.toLowerCase() === value.toLowerCase())) {
      setNameError('Já existe um centro de custo com esse nome.');
      return;
    }
    addCostCenter({ name: value });
    setName('');
    setNameError('');
  };

  const handleRename = (id: string) => {
    const value = editingName.trim();
    if (value) updateCostCenter({ ...(costCenters.find((c) => c.id === id) as CostCenter), name: value });
    setEditingId(null);
    setEditingName('');
  };

  const inputClass =
    'px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-indigo-500 outline-none';

  return (
    <OperationalPageLayout
      title="Centros de Custo"
      description="Custos fixos e variáveis por centro de custo do workspace ativo"
      aside={
        <QuickEntryPanel title="Novo Centro de Custo" onSubmit={handleCreate} submitLabel="Adicionar">
          <Field label="Nome" error={nameError}>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex: Marketing"
              invalid={!!nameError}
            />
          </Field>
          <p className="text-xs text-gray-400 dark:text-gray-500">
            Centro de custo é uma classificação gerencial, independente da categoria.
          </p>
        </QuickEntryPanel>
      }
    >
      <DataListPanel
        metrics={
          <PageMetrics
            items={[
              { label: 'Total de custos', value: formatCurrency(total) },
              { label: 'Fixos', value: formatCurrency(totalFixed) },
              { label: 'Variáveis', value: formatCurrency(totalVariable) },
            ]}
          />
        }
        filters={
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <p className="text-sm text-gray-500 dark:text-gray-400">
              {costCenters.length} centro{costCenters.length === 1 ? '' : 's'} cadastrado{costCenters.length === 1 ? '' : 's'} • {formatMonthLabel(month)}
            </p>
            {months.length > 0 && (
              <select value={month} onChange={(e) => setSelectedMonth(e.target.value)} className={inputClass}>
                {months.map((m) => (
                  <option key={m} value={m}>{formatMonthLabel(m)}</option>
                ))}
              </select>
            )}
          </div>
        }
      >
        {costCenters.length === 0 ? (
          <EmptyState
            icon="building"
            title="Nenhum centro de custo cadastrado"
            description="Crie centros como Administrativo, Marketing ou Operações para analisar a estrutura de custos."
          />
        ) : total === 0 ? (
          <EmptyState
            icon="search"
            title="Nenhum custo neste período."
            description="Selecione outro mês ou registre custos informando o centro de custo."
          />
        ) : (
          <div className="space-y-3">
            {groups.map((g) => (
              <Card key={g.id} className="p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    {editingId === g.id ? (
                      <div className="flex items-center gap-2">
                        <Input
                          value={editingName}
                          onChange={(e) => setEditingName(e.target.value)}
                          className="!w-48"
                          autoFocus
                        />
                        <Button size="sm" onClick={() => handleRename(g.id)}>
                          <Icon name="check" size={14} />
                        </Button>
                        <Button size="sm" variant="secondary" onClick={() => { setEditingId(null); setEditingName(''); }}>
                          <Icon name="close" size={14} />
                        </Button>
                      </div>
                    ) : (
                      <p className="font-semibold text-gray-900 dark:text-white inline-flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                          style={{ backgroundColor: g.color ?? '#9ca3af' }}
                        />
                        {g.name}
                      </p>
                    )}
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                      {formatCurrency(g.fixedTotal)} fixos • {formatCurrency(g.variableTotal)} variáveis
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <p className="text-lg font-bold text-gray-900 dark:text-white whitespace-nowrap">
                      {formatCurrency(g.total)}
                    </p>
                    {g.center && editingId !== g.id && (
                      <>
                        <button
                          onClick={() => { setEditingId(g.id); setEditingName(g.name); }}
                          title="Renomear"
                          aria-label="Renomear centro de custo"
                          className="p-1.5 rounded-lg text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-colors"
                        >
                          <Icon name="edit" size={15} />
                        </button>
                        <button
                          onClick={() => setToDelete(g.center as CostCenter)}
                          title="Excluir"
                          aria-label="Excluir centro de custo"
                          className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                        >
                          <Icon name="trash" size={15} />
                        </button>
                      </>
                    )}
                  </div>
                </div>
                {g.total > 0 && (
                  <>
                    <div className="mt-3 flex h-2 rounded-full overflow-hidden bg-gray-200 dark:bg-gray-700">
                      <div className="h-2 bg-indigo-600" style={{ width: `${(g.fixedTotal / g.total) * 100}%` }} />
                      <div className="h-2 bg-amber-500" style={{ width: `${(g.variableTotal / g.total) * 100}%` }} />
                    </div>
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-indigo-600" /> Fixos
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-amber-500" /> Variáveis
                      </span>
                    </div>

                    <div className="mt-3 pt-3 border-t border-gray-100 dark:border-gray-700 grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {(['fixed', 'variable'] as const).map((kind) => {
                        const lines = kind === 'fixed' ? g.fixed : g.variable;
                        const subtotal = kind === 'fixed' ? g.fixedTotal : g.variableTotal;
                        if (lines.length === 0) return null;
                        return (
                          <div key={kind}>
                            <p className="text-xs font-semibold uppercase tracking-wide text-gray-400 mb-2">
                              {kind === 'fixed' ? 'Fixos' : 'Variáveis'}
                            </p>
                            <div className="space-y-1.5">
                              {lines.map((line) => (
                                <div key={line.category} className="flex items-center justify-between gap-3 text-sm">
                                  <span className="text-gray-600 dark:text-gray-300 truncate">{line.category}</span>
                                  <span className="text-gray-900 dark:text-white font-medium whitespace-nowrap">
                                    {formatCurrency(line.amount)}
                                  </span>
                                </div>
                              ))}
                              <div className="flex items-center justify-between gap-3 text-sm pt-1.5 border-t border-gray-100 dark:border-gray-700">
                                <span className="text-xs font-semibold text-gray-500 dark:text-gray-400">Subtotal</span>
                                <span className="font-semibold text-gray-900 dark:text-white">{formatCurrency(subtotal)}</span>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </Card>
            ))}
          </div>
        )}
      </DataListPanel>

      <ConfirmDialog
        isOpen={!!toDelete}
        title="Excluir centro de custo"
        message={toDelete ? `Excluir "${toDelete.name}"? Os lançamentos já feitos continuam existindo, mas ficarão sem centro de custo.` : ''}
        confirmLabel="Excluir"
        onConfirm={() => { if (toDelete) deleteCostCenter(toDelete.id); }}
        onClose={() => setToDelete(null)}
      />
    </OperationalPageLayout>
  );
};


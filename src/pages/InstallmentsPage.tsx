import { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { Button } from '../components/ui/Button.tsx';
import { Card, MetricCard } from '../components/ui/Card.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { ConfirmDialog } from '../components/ui/ConfirmDialog.tsx';
import { FormModal } from '../components/ui/FormModal.tsx';
import { Field, Input } from '../components/ui/Field.tsx';
import { Icon } from '../lib/icons.tsx';
import { downloadText, toCsv } from '../lib/download.ts';
import { formatMonthLabel, getCurrentMonth, monthsFromDates } from '../lib/format.ts';
import type { Transaction } from '../types/index.ts';

interface InstallmentGroup {
  id: string;
  title: string;
  total: number;
  paid: number;
  cancelled: number;
  monthly: number;
  paidAmount: number;
  remaining: number;
  items: Transaction[];
  /** Parcelas em aberto (nem pagas nem canceladas) — alvo de antecipar/editar/cancelar. */
  openItems: Transaction[];
}

/** Parcelamentos: agrupa transações por `installmentGroup` e mostra o progresso. */
export const InstallmentsPage: React.FC = () => {
  const { transactions, categories, updateTransaction, formatCurrency, formatDate } = useApp();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [editGroup, setEditGroup] = useState<InstallmentGroup | null>(null);
  const [editForm, setEditForm] = useState({ description: '', amount: '' });
  const [confirm, setConfirm] = useState<{ kind: 'advance' | 'cancel'; group: InstallmentGroup } | null>(null);

  const groups = useMemo<InstallmentGroup[]>(() => {
    const map = new Map<string, Transaction[]>();
    transactions
      .filter((t) => !!t.installmentGroup)
      .forEach((t) => {
        const key = t.installmentGroup!;
        map.set(key, [...(map.get(key) ?? []), t]);
      });

    return Array.from(map.entries())
      .map(([id, items]) => {
        const sorted = [...items].sort((a, b) => (a.installmentNumber ?? 0) - (b.installmentNumber ?? 0));
        const first = sorted[0];
        const total = first?.installmentTotal ?? sorted.length;
        const paidItems = sorted.filter((i) => i.status === 'paid');
        const cancelledItems = sorted.filter((i) => i.status === 'cancelled');
        const openItems = sorted.filter((i) => i.status !== 'paid' && i.status !== 'cancelled');
        const monthly = first?.amount ?? 0;
        return {
          id,
          title: (first?.description ?? 'Parcelamento').replace(/\s*-\s*Parcela.*$/i, ''),
          total,
          paid: paidItems.length,
          cancelled: cancelledItems.length,
          monthly,
          paidAmount: paidItems.reduce((s, i) => s + i.amount, 0),
          remaining: openItems.length * monthly,
          items: sorted,
          openItems,
        };
      })
      .sort((a, b) => b.remaining - a.remaining);
  }, [transactions]);

  const activeGroups = groups.filter((g) => g.remaining > 0);
  const monthlyCommitted = activeGroups.reduce((s, g) => s + g.monthly, 0);
  const totalPaid = groups.reduce((s, g) => s + g.paidAmount, 0);
  const totalRemaining = groups.reduce((s, g) => s + g.remaining, 0);

  const openEdit = (group: InstallmentGroup) => {
    setEditForm({ description: group.title, amount: String(group.monthly) });
    setEditGroup(group);
  };

  const editAmount = Number(editForm.amount.replace(',', '.'));
  const canApplyEdit = !!editForm.description.trim() && editAmount > 0;

  /** Antecipar: quita agora as parcelas em aberto (debita a conta de cada uma). */
  const handleAdvance = () => {
    if (!confirm) return;
    confirm.group.openItems.forEach((item) => updateTransaction({ ...item, status: 'paid' }));
    setConfirm(null);
  };

  /** Cancelar futuras: marca as parcelas em aberto como canceladas (mantém o histórico). */
  const handleCancelFuture = () => {
    if (!confirm) return;
    confirm.group.openItems.forEach((item) => updateTransaction({ ...item, status: 'cancelled' }));
    setConfirm(null);
  };

  /** Editar futuras: nova descrição/valor apenas nas parcelas em aberto. */
  const handleEditFuture = () => {
    if (!editGroup || !canApplyEdit) return;
    editGroup.openItems.forEach((item) => {
      updateTransaction({
        ...item,
        description: `${editForm.description.trim()} - Parcela ${item.installmentNumber}/${item.installmentTotal}`,
        amount: editAmount,
      });
    });
    setEditGroup(null);
  };

  const months = useMemo(
    () => monthsFromDates(transactions.filter((t) => t.installmentGroup).map((t) => t.date)),
    [transactions],
  );
  const month = months[0] ?? getCurrentMonth();
  const paidThisMonth = transactions.filter(
    (t) => t.installmentGroup && t.status === 'paid' && t.date.startsWith(month),
  );

  const handleExport = () => {
    const rows: (string | number)[][] = [['Parcelamento', 'Parcela', 'Total', 'Data', 'Status', 'Valor']];
    groups.forEach((g) =>
      g.items.forEach((i) =>
        rows.push([g.title, i.installmentNumber ?? '-', g.total, i.date, i.status, i.amount]),
      ),
    );
    downloadText('parcelamentos.csv', toCsv(rows), 'text/csv;charset=utf-8');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Parcelamentos</h1>
          <p className="text-gray-500 dark:text-gray-400">
            {activeGroups.length} parcelamento(s) ativo(s) • {paidThisMonth.length} parcela(s) paga(s) em {formatMonthLabel(month)}
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={handleExport} disabled={groups.length === 0}>
          <Icon name="file" size={14} /> Exportar
        </Button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard title="Comprometido/mês" value={formatCurrency(monthlyCommitted)} icon="calendar" color="#3b82f6" />
        <MetricCard title="Total já pago" value={formatCurrency(totalPaid)} icon="check" color="#22c55e" />
        <MetricCard title="Saldo devedor" value={formatCurrency(totalRemaining)} icon="trendingDown" color="#ef4444" />
        <MetricCard title="Grupos ativos" value={String(activeGroups.length)} icon="creditCard" color="#0ea5e9" />
      </div>

      {groups.length === 0 ? (
        <Card className="p-6">
          <EmptyState
            icon="creditCard"
            title="Nenhum parcelamento encontrado"
            description="Compras parceladas aparecem aqui automaticamente a partir das transações."
          />
        </Card>
      ) : (
        <div className="space-y-4">
          {groups.map((g) => {
            const progress = g.total > 0 ? (g.paid / g.total) * 100 : 0;
            const isOpen = expanded === g.id;
            return (
              <Card key={g.id} className="p-5">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-900 dark:text-white truncate">{g.title}</p>
                    <p className="text-sm text-gray-500">
                      {g.paid}/{g.total} parcelas • {formatCurrency(g.monthly)}/mês
                    </p>
                  </div>
                  <div className="flex items-center gap-4">
                    <div className="text-right">
                      <p className="text-xs text-gray-500">Saldo devedor</p>
                      <p className="text-sm font-semibold text-gray-900 dark:text-white">{formatCurrency(g.remaining)}</p>
                    </div>
                    {g.openItems.length > 0 && (
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => setConfirm({ kind: 'advance', group: g })}
                          title="Antecipar parcelas"
                          aria-label="Antecipar parcelas"
                          className="p-2 rounded-lg text-gray-400 hover:text-green-600 hover:bg-green-50 dark:hover:bg-green-900/20 transition-colors"
                        >
                          <Icon name="check" size={16} />
                        </button>
                        <button
                          onClick={() => openEdit(g)}
                          title="Editar parcelas futuras"
                          aria-label="Editar parcelas futuras"
                          className="p-2 rounded-lg text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-colors"
                        >
                          <Icon name="edit" size={16} />
                        </button>
                        <button
                          onClick={() => setConfirm({ kind: 'cancel', group: g })}
                          title="Cancelar parcelas futuras"
                          aria-label="Cancelar parcelas futuras"
                          className="p-2 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                        >
                          <Icon name="close" size={16} />
                        </button>
                      </div>
                    )}
                    <button
                      onClick={() => setExpanded(isOpen ? null : g.id)}
                      title={isOpen ? 'Recolher parcelas' : 'Ver parcelas'}
                      aria-label={isOpen ? 'Recolher parcelas' : 'Ver parcelas'}
                      className="p-2 rounded-lg text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-colors"
                    >
                      <Icon name={isOpen ? 'chevronUp' : 'chevronDown'} size={18} />
                    </button>
                  </div>
                </div>

                <div className="mt-3">
                  <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2.5">
                    <div className="h-2.5 rounded-full bg-indigo-600 transition-all duration-500" style={{ width: `${Math.min(progress, 100)}%` }} />
                  </div>
                  <p className="text-right text-xs text-gray-500 mt-1">{progress.toFixed(0)}% pago</p>
                </div>

                {isOpen && (
                  <div className="mt-4 pt-4 border-t border-gray-100 dark:border-gray-700 space-y-2">
                    {g.items.map((i) => (
                      <div key={i.id} className="flex items-center justify-between gap-3 text-sm">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-semibold ${
                            i.status === 'paid'
                              ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
                              : 'bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-300'
                          }`}>
                            {i.installmentNumber ?? '-'}
                          </span>
                          <span className="text-gray-600 dark:text-gray-300 truncate">
                            {categories.find((c) => c.id === i.categoryId)?.name ?? 'Parcela'} • {formatDate(i.date)}
                          </span>
                        </div>
                        <span className={`font-medium whitespace-nowrap ${i.status === 'paid' ? 'text-green-600' : 'text-gray-500'}`}>
                          {formatCurrency(i.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        isOpen={!!confirm}
        title={confirm?.kind === 'advance' ? 'Antecipar parcelas' : 'Cancelar parcelas futuras'}
        message={
          confirm
            ? confirm.kind === 'advance'
              ? `Quitar agora ${confirm.group.openItems.length} parcela(s) de "${confirm.group.title}" (${formatCurrency(confirm.group.remaining)})? Elas serão marcadas como pagas e debitadas na conta de cada uma.`
              : `Cancelar ${confirm.group.openItems.length} parcela(s) em aberto de "${confirm.group.title}"? As já pagas continuam no histórico.`
            : ''
        }
        confirmLabel={confirm?.kind === 'advance' ? 'Antecipar' : 'Cancelar parcelas'}
        onConfirm={confirm?.kind === 'advance' ? handleAdvance : handleCancelFuture}
        onClose={() => setConfirm(null)}
      />

      <FormModal
        isOpen={!!editGroup}
        onClose={() => setEditGroup(null)}
        title="Editar parcelas futuras"
        onSubmit={handleEditFuture}
        canSubmit={canApplyEdit}
        submitLabel="Aplicar às futuras"
        size="sm"
      >
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Aplica a {editGroup?.openItems.length ?? 0} parcela(s) em aberto. As já pagas não são alteradas.
        </p>
        <Field label="Descrição">
          <Input
            value={editForm.description}
            onChange={(e) => setEditForm((prev) => ({ ...prev, description: e.target.value }))}
          />
        </Field>
        <Field label="Valor de cada parcela (R$)">
          <Input
            type="number"
            step="0.01"
            min="0"
            value={editForm.amount}
            onChange={(e) => setEditForm((prev) => ({ ...prev, amount: e.target.value }))}
          />
        </Field>
      </FormModal>
    </div>
  );
};

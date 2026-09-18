import { useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { Button } from '../components/ui/Button.tsx';
import { Card, MetricCard } from '../components/ui/Card.tsx';
import { ItemActionsMenu } from '../components/ui/ItemActionsMenu.tsx';
import { ConfirmDialog } from '../components/ui/ConfirmDialog.tsx';
import { FinancialDonutChart } from '../components/charts/FinancialDonutChart.tsx';
import { InvestmentFormModal } from '../components/forms/InvestmentFormModal.tsx';
import { Icon } from '../lib/icons.tsx';
import { formatPercent, percentual } from '../lib/format.ts';
import type { Investment } from '../types/index.ts';

/** Carteira de investimentos: totais, alocação por tipo e lista com edição/exclusão. */
export const InvestmentsPage: React.FC = () => {
  const { investments, formatCurrency, deleteInvestment } = useApp();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Investment | null>(null);
  const [toDelete, setToDelete] = useState<Investment | null>(null);

  const totalInvested = investments.reduce((s, i) => s + i.amount, 0);
  const totalCurrent = investments.reduce((s, i) => s + i.currentValue, 0);
  const totalReturn = totalCurrent - totalInvested;
  // `percentual` devolve 0 quando nao ha base: sem isto, a carteira VAZIA mostrava "NaN%".
  const totalReturnPercent = percentual(totalReturn, totalInvested);

  const allocationData = investments.map(i => ({
    name: i.type,
    value: i.currentValue,
  }));


  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Investimentos</h1>
          <p className="text-gray-500 dark:text-gray-400">Patrimônio investido</p>
        </div>
        <Button onClick={() => { setEditing(null); setModalOpen(true); }}>
          <Icon name="add" size={16} /> Novo Investimento
        </Button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard title="Total Investido" value={formatCurrency(totalInvested)} icon="wallet" color="#3b82f6" />
        <MetricCard title="Valor Atual" value={formatCurrency(totalCurrent)} icon="chartColumn" color="#22c55e" />
        <MetricCard title="Rentabilidade" value={formatCurrency(totalReturn)} icon="trendingUp" color="#0ea5e9" trend={{ value: totalReturnPercent, positive: totalReturn > 0 }} />
        <MetricCard title="% Retorno" value={formatPercent(totalReturnPercent, 2)} icon="target" color="#f59e0b" />
      </div>

      {/* Gráfico em largura total: nada ao lado (conceito de amplitude) */}
      <FinancialDonutChart title="Alocação" data={allocationData} height={320} />

      {/* Investments List */}
      <Card className="p-6">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">Meus Investimentos</h3>
          <div className="space-y-3">
            {investments.map(inv => {
              const returnPercent = percentual(inv.currentValue - inv.amount, inv.amount);
              return (
                <div key={inv.id} className="flex items-center justify-between p-3 rounded-xl bg-gray-50 dark:bg-gray-700/50">
                  <div>
                    <p className="font-medium text-gray-900 dark:text-white">{inv.name}</p>
                    <p className="text-xs text-gray-500">{inv.type} • {inv.institution}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold text-gray-900 dark:text-white">{formatCurrency(inv.currentValue)}</p>
                    <p className={`text-xs font-medium ${returnPercent >= 0 ? 'text-green-600' : 'text-red-500'}`}>
                      {returnPercent >= 0 ? '+' : ''}{formatPercent(returnPercent, 2)}%
                    </p>
                  </div>
                  <ItemActionsMenu
                    onEdit={() => { setEditing(inv); setModalOpen(true); }}
                    onDelete={() => setToDelete(inv)}
                    itemLabel="investimento"
                    className="ml-2"
                  />
                </div>
              );
            })}
          </div>
        </Card>

      <InvestmentFormModal isOpen={modalOpen} onClose={() => setModalOpen(false)} editing={editing} />

      <ConfirmDialog
        isOpen={!!toDelete}
        title="Excluir investimento"
        message={toDelete ? `Excluir o investimento "${toDelete.name}"? Esta ação não pode ser desfeita.` : ''}
        confirmLabel="Excluir"
        onConfirm={() => { if (toDelete) deleteInvestment(toDelete.id); }}
        onClose={() => setToDelete(null)}
      />
    </div>
  );
};

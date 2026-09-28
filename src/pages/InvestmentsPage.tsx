// 🎨 [INÍCIO: PÁGINA - INVESTMENTS]
import { useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { Button } from '../components/ui/Button.tsx';
import { Card, MetricCard } from '../components/ui/Card.tsx';
import { ItemActionsMenu } from '../components/ui/ItemActionsMenu.tsx';
import { ConfirmDialog } from '../components/ui/ConfirmDialog.tsx';
import { FinancialDonutChart } from '../components/charts/FinancialDonutChart.tsx';
import { InvestmentFormModal } from '../components/forms/InvestmentFormModal.tsx';
import { PatrimonyMovementModal } from '../components/forms/PatrimonyMovementModal.tsx';
import { OperationalPageLayout } from '../components/layout/OperationalPageLayout.tsx';
import { Icon } from '../lib/icons.tsx';
import { formatPercent, percentual } from '../lib/format.ts';
import type { Investment } from '../types/index.ts';

/** Carteira de investimentos: totais, alocação por tipo e lista com edição/exclusão. */
export const InvestmentsPage: React.FC = () => {
  const { investments, formatCurrency, deleteInvestment } = useApp();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Investment | null>(null);
  const [toDelete, setToDelete] = useState<Investment | null>(null);
  /** MOVIMENTAÇÃO (§22): aporte/resgate/rendimento da subcategoria escolhida. */
  const [movendo, setMovendo] = useState<Investment | null>(null);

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
    /*
     * Mesmo PADRÃO das demais seções (`OperationalPageLayout`): título, descrição e as ações no
     * cabeçalho — que no celular empilha em vez de espremer o título. Antes o cabeçalho era um
     * `flex items-center justify-between` fixo e o botão ficava fora do padrão da seção.
     */
    <OperationalPageLayout
      title="Investimentos"
      description="Patrimônio investido"
      actions={
        <Button size="sm" className="w-full sm:w-auto" onClick={() => { setEditing(null); setModalOpen(true); }}>
          <Icon name="add" size={16} /> Novo Investimento
        </Button>
      }
    >
      <div className="space-y-6">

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
                <div key={inv.id} className="flex items-center justify-between gap-2 p-3 rounded-xl bg-gray-50 dark:bg-gray-700/50">
                  <div className="min-w-0">
                    <p className="font-medium text-gray-900 dark:text-white break-words">{inv.name}</p>
                    <p className="text-xs text-gray-500 truncate">{inv.type} • {inv.institution}</p>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <p className="font-semibold text-gray-900 dark:text-white whitespace-nowrap">{formatCurrency(inv.currentValue)}</p>
                    <p className={`text-xs font-medium whitespace-nowrap ${returnPercent >= 0 ? 'text-green-600' : 'text-red-500'}`}>
                      {returnPercent >= 0 ? '+' : ''}{formatPercent(returnPercent, 2)}%
                    </p>
                  </div>
                  {/* MOVIMENTAÇÃO (§22): aporte/resgate/rendimento na modal da própria
                      subcategoria — gera o lançamento vinculado que aparece em Transações. */}
                  <button
                    onClick={() => setMovendo(inv)}
                    title="Movimentar (aporte, resgate, rendimento)"
                    aria-label="Movimentar investimento"
                    className="p-1.5 rounded-lg text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-colors flex-shrink-0"
                  >
                    <Icon name="switch" size={16} />
                  </button>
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

      </div>

      {/* Modais fora do empilhamento, como nas demais seções. */}
      <InvestmentFormModal isOpen={modalOpen} onClose={() => setModalOpen(false)} editing={editing} />

      <PatrimonyMovementModal
        isOpen={!!movendo}
        onClose={() => setMovendo(null)}
        alvo="investment"
        alvoId={movendo?.id ?? ''}
        nome={movendo?.name ?? ''}
        valorAtual={movendo?.currentValue ?? 0}
        tipos={['aporte', 'resgate', 'rendimento']}
      />

      <ConfirmDialog
        isOpen={!!toDelete}
        title="Excluir investimento"
        message={toDelete ? `Excluir o investimento "${toDelete.name}"? Esta ação não pode ser desfeita.` : ''}
        confirmLabel="Excluir"
        onConfirm={() => { if (toDelete) deleteInvestment(toDelete.id); }}
        onClose={() => setToDelete(null)}
      />
    </OperationalPageLayout>
  );
};
// 🎨 [FIM: PÁGINA - INVESTMENTS]

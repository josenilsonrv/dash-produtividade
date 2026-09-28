// 🎨 [INÍCIO: PÁGINA - CASHFLOW]
import { useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { Button } from '../components/ui/Button.tsx';
import { MetricCard } from '../components/ui/Card.tsx';
import { FinancialTimeSeriesChart } from '../components/charts/FinancialTimeSeriesChart.tsx';
import { useFinancialChartModel } from '../hooks/useFinancialChartModel.ts';
import { saldoEmContasCorrentes } from '../lib/saldo.ts';

/** Fluxo de Caixa: projeção dos próximos 30/60/90 dias, na fonte única `financialSeries`. */
export const CashFlowPage: React.FC = () => {
  const { accounts, currentWorkspace, formatCurrency } = useApp();
  const [days, setDays] = useState(30);

  // SALDO = só as contas correntes, acumulado (dono do cálculo: `src/lib/saldo.ts`). Mesma base
  // que a projeção usa em `financialSeries` — sem recálculo paralelo.
  // 🎨 [INÍCIO: PÁGINA - CASHFLOW - SALDO ATUAL]
  const currentBalance = saldoEmContasCorrentes(accounts);
  // 🎨 [FIM: PÁGINA - CASHFLOW - SALDO ATUAL]

  // Mesma fonte do gráfico (financialSeries): nada de recálculo paralelo.
  const projection = useFinancialChartModel(currentWorkspace.type, 'projection', { days });
  const projectedDays = projection.points.filter((p) => p.realizado === null || p.realizado === undefined);
  const plannedIncome = projectedDays.reduce((s, p) => s + Number(p.inflow ?? 0), 0);
  const plannedExpense = projectedDays.reduce((s, p) => s + Number(p.outflow ?? 0), 0);
  const projectedClosing = projectedDays.length > 0 ? Number(projectedDays[projectedDays.length - 1].closing ?? 0) : currentBalance;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Fluxo de Caixa</h1>
          <p className="text-gray-500 dark:text-gray-400">Projeção dos próximos {days} dias</p>
        </div>
        <div className="flex gap-2">
          {[30, 60, 90].map((option) => (
            <Button
              key={option}
              variant={days === option ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setDays(option)}
            >
              {option} dias
            </Button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard title="Saldo Atual" value={formatCurrency(currentBalance)} icon="wallet" color="#3b82f6" />
        <MetricCard title="Entradas Previstas" value={formatCurrency(plannedIncome)} icon="trendingUp" color="#22c55e" />
        <MetricCard title="Saídas Previstas" value={formatCurrency(plannedExpense)} icon="trendingDown" color="#ef4444" />
        <MetricCard title="Caixa Projetado" value={formatCurrency(projectedClosing)} icon="chartLine" color="#8b5cf6" />
      </div>

      <FinancialTimeSeriesChart context={currentWorkspace.type} days={days} initialView="balance" />
    </div>
  );
};
// 🎨 [FIM: PÁGINA - CASHFLOW]

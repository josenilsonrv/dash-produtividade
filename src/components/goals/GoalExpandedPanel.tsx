import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { useApp } from '../../context/AppContext.tsx';
import { Card } from '../ui/Card.tsx';
import { Button } from '../ui/Button.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { SegmentedControl } from '../ui/SegmentedControl.tsx';
import { MiniStat } from '../ui/MiniStat.tsx';
import { Icon } from '../../lib/icons.tsx';
import { formatCurrency, formatDate } from '../../lib/format.ts';
import type { Goal, GoalMovementType } from '../../types/index.ts';

type GoalTab = 'summary' | 'movements' | 'evolution';

export interface GoalExpandedPanelProps {
  goal: Goal;
  onCollapse: () => void;
}

/**
 * Painel de gestão da meta/cofrinho, aberto INLINE — mesmo conceito dos Cartões:
 * ver → expandir → entender tudo → recolher (§18/§23).
 */
export const GoalExpandedPanel: React.FC<GoalExpandedPanelProps> = ({ goal, onCollapse }) => {
  const { accounts, goalMovements, addGoalMovement, deleteGoalMovement } = useApp();
  const [tab, setTab] = useState<GoalTab>('summary');
  const [type, setType] = useState<GoalMovementType>('deposit');
  const [amount, setAmount] = useState('');
  const [accountId, setAccountId] = useState(goal.accountId ?? accounts[0]?.id ?? '');

  const movements = useMemo(
    () => goalMovements.filter((m) => m.goalId === goal.id).sort((a, b) => b.date.localeCompare(a.date)),
    [goalMovements, goal.id],
  );

  /** Evolução: acumulado após cada movimentação. */
  const evolution = useMemo(() => {
    let running = 0;
    return [...movements]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((m) => {
        running += m.type === 'deposit' ? m.amount : -m.amount;
        return { ...m, accumulated: running };
      });
  }, [movements]);

  const remaining = Math.max(goal.targetAmount - goal.currentAmount, 0);
  const progress = goal.targetAmount > 0 ? (goal.currentAmount / goal.targetAmount) * 100 : 0;
  const daysLeft = Math.ceil((new Date(`${goal.deadline}T00:00:00`).getTime() - Date.now()) / 86400000);
  const monthsLeft = Math.max(Math.ceil(daysLeft / 30), 1);
  const monthlyNeeded = remaining > 0 ? remaining / monthsLeft : 0;

  const moveAmount = Number(amount.replace(',', '.'));
  const canMove = moveAmount > 0 && (type === 'deposit' || moveAmount <= goal.currentAmount);

  const handleMove = () => {
    if (!canMove) return;
    addGoalMovement({ goalId: goal.id, type, amount: moveAmount, accountId: accountId || undefined });
    setAmount('');
  };

  const tabs = [
    { value: 'summary' as GoalTab, label: 'Resumo' },
    { value: 'movements' as GoalTab, label: 'Movimentações' },
    { value: 'evolution' as GoalTab, label: 'Evolução' },
  ];

  const inputClass =
    'w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm outline-none focus:ring-2 focus:ring-indigo-500';

  return (
    <motion.div
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.2 }}
    >
      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="font-semibold text-gray-900 dark:text-white inline-flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: goal.color }} />
              {goal.name}
              <span className="text-xs font-normal text-gray-400">
                ({goal.priority === 'high' ? 'alta' : goal.priority === 'medium' ? 'média' : 'baixa'})
              </span>
            </p>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Prazo {formatDate(goal.deadline)} • {progress.toFixed(0)}% concluído
            </p>
          </div>
          <button
            onClick={onCollapse}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium text-gray-500 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-colors"
          >
            Recolher <Icon name="chevronUp" size={15} />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
          <MiniStat label="Acumulado" value={formatCurrency(goal.currentAmount)} />
          <MiniStat label="Objetivo" value={formatCurrency(goal.targetAmount)} />
          <MiniStat label="Falta" value={formatCurrency(remaining)} tone={remaining > 0 ? 'negative' : 'positive'} />
          <MiniStat
            label={daysLeft >= 0 ? `Guardar/mês (${monthsLeft}m)` : 'Prazo vencido'}
            value={formatCurrency(monthlyNeeded)}
          />
        </div>

        <div className="mt-4 rounded-inner border border-gray-200/80 dark:border-gray-700/70 p-4">
          <SegmentedControl
            ariaLabel="Tipo de movimentação"
            fullWidth
            size="sm"
            options={[
              { value: 'deposit', label: 'Depositar' },
              { value: 'withdrawal', label: 'Retirar' },
            ]}
            value={type}
            onChange={(value) => setType(value as GoalMovementType)}
          />

          <div className="mt-3 flex flex-col sm:flex-row sm:items-center gap-2">
            <input
              type="number"
              step="0.01"
              min="0"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="Valor (R$)"
              aria-label="Valor da movimentação"
              className={`${inputClass} sm:w-40`}
            />
            <select
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              aria-label="Conta"
              className={`${inputClass} sm:flex-1`}
            >
              <option value="">Sem debitar conta</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>{a.name} - {a.institution}</option>
              ))}
            </select>
            <Button onClick={handleMove} disabled={!canMove}>
              <Icon name={type === 'deposit' ? 'add' : 'download'} size={15} />
              {type === 'deposit' ? 'Depositar' : 'Retirar'}
            </Button>
          </div>

          <p className="text-xs text-gray-400 dark:text-gray-500 mt-2">
            Movimentação de cofrinho <strong>não é despesa nem receita</strong> — apenas move o valor entre a conta e a reserva.
          </p>
        </div>

        <div className="mt-4 overflow-x-auto">
          <SegmentedControl
            ariaLabel="Seções da meta"
            options={tabs}
            value={tab}
            onChange={setTab}
            size="sm"
            className="min-w-max"
          />
        </div>

        <div className="mt-4 pt-4 border-t border-gray-200/80 dark:border-gray-700/70">
          {tab === 'summary' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <MiniStat label="Movimentações" value={String(movements.length)} />
              <MiniStat
                label="Depositado"
                value={formatCurrency(movements.filter((m) => m.type === 'deposit').reduce((s, m) => s + m.amount, 0))}
                tone="positive"
              />
              <MiniStat
                label="Retirado"
                value={formatCurrency(movements.filter((m) => m.type === 'withdrawal').reduce((s, m) => s + m.amount, 0))}
                tone="negative"
              />
            </div>
          )}

          {tab === 'movements' &&
            (movements.length === 0 ? (
              <EmptyState
                icon="piggyBank"
                title="Nenhuma movimentação"
                description="Registre um depósito ou uma retirada no painel acima."
              />
            ) : (
              <div className="space-y-1.5">
                {movements.map((m) => (
                  <div key={m.id} className="flex items-center justify-between gap-3 text-sm">
                    <span className="flex items-center gap-2 min-w-0 text-gray-600 dark:text-gray-300">
                      <Icon
                        name={m.type === 'deposit' ? 'trendingUp' : 'trendingDown'}
                        size={14}
                        className={m.type === 'deposit' ? 'text-green-600' : 'text-amber-500'}
                      />
                      <span className="truncate">
                        {formatDate(m.date)}
                        {m.accountId ? ` • ${accounts.find((a) => a.id === m.accountId)?.name ?? 'conta'}` : ''}
                      </span>
                    </span>
                    <span className="flex items-center gap-2">
                      <span className={`font-medium whitespace-nowrap ${m.type === 'deposit' ? 'text-green-600' : 'text-amber-500'}`}>
                        {m.type === 'deposit' ? '+' : '-'} {formatCurrency(m.amount)}
                      </span>
                      <button
                        onClick={() => deleteGoalMovement(m.id)}
                        title="Excluir movimentação"
                        aria-label="Excluir movimentação"
                        className="p-1 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                      >
                        <Icon name="trash" size={14} />
                      </button>
                    </span>
                  </div>
                ))}
              </div>
            ))}

          {tab === 'evolution' &&
            (evolution.length === 0 ? (
              <EmptyState
                icon="chartLine"
                title="Sem evolução registrada"
                description="A evolução aparece conforme as movimentações forem feitas."
              />
            ) : (
              <div className="space-y-2">
                {evolution.map((m) => {
                  const share = goal.targetAmount > 0 ? (m.accumulated / goal.targetAmount) * 100 : 0;
                  return (
                    <div key={m.id}>
                      <div className="flex items-center justify-between gap-3 text-xs text-gray-500 dark:text-gray-400">
                        <span>{formatDate(m.date)}</span>
                        <span className="font-medium text-gray-900 dark:text-white">{formatCurrency(m.accumulated)}</span>
                      </div>
                      <div className="mt-1 w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2">
                        <div
                          className="h-2 rounded-full transition-all duration-500"
                          style={{ width: `${Math.max(Math.min(share, 100), 0)}%`, backgroundColor: goal.color }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
        </div>
      </Card>
    </motion.div>
  );
};


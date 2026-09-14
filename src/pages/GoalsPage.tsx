import { Fragment, useMemo, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { useApp } from '../context/AppContext.tsx';
import { ConfirmDialog } from '../components/ui/ConfirmDialog.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { Field, Input, Select } from '../components/ui/Field.tsx';
import { OperationalPageLayout } from '../components/layout/OperationalPageLayout.tsx';
import { QuickEntryPanel } from '../components/layout/QuickEntryPanel.tsx';
import { DataListPanel } from '../components/layout/DataListPanel.tsx';
import { PageMetrics } from '../components/layout/PageMetrics.tsx';
import { GoalSummary } from '../components/goals/GoalSummary.tsx';
import { GoalExpandedPanel } from '../components/goals/GoalExpandedPanel.tsx';
import { GoalFormModal } from '../components/forms/GoalFormModal.tsx';
import type { Goal } from '../types/index.ts';

/** Metas por linha no desktop (mesmo ritmo dos Cartões). */
const GOALS_PER_ROW = 3;

/**
 * Metas e Cofrinhos — MESMO conceito da seção de Cartões:
 * grid compacto, um card expandido por vez, detalhes INLINE (sem rota/modal).
 */
export const GoalsPage: React.FC = () => {
  const { goals, goalMovements, addGoal, formatCurrency, deleteGoal } = useApp();

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Goal | null>(null);
  const [toDelete, setToDelete] = useState<Goal | null>(null);
  const [form, setForm] = useState({
    name: '',
    targetAmount: '',
    deadline: '',
    priority: 'medium' as Goal['priority'],
  });
  const [errors, setErrors] = useState<Record<string, string>>({});

  const totalTarget = goals.reduce((s, g) => s + g.targetAmount, 0);
  const totalSaved = goals.reduce((s, g) => s + g.currentAmount, 0);
  const overallProgress = totalTarget > 0 ? (totalSaved / totalTarget) * 100 : 0;

  const movementCount = (goalId: string) => goalMovements.filter((m) => m.goalId === goalId).length;

  const rows = useMemo(() => {
    const chunks: Goal[][] = [];
    for (let i = 0; i < goals.length; i += GOALS_PER_ROW) chunks.push(goals.slice(i, i + GOALS_PER_ROW));
    return chunks;
  }, [goals]);

  /** Cadastro rápido: cor e ícone ficam no modal de edição. */
  const handleCreate = () => {
    const next: Record<string, string> = {};
    if (!form.name.trim()) next.name = 'Informe o nome da meta.';
    const targetAmount = Number(form.targetAmount.replace(',', '.'));
    if (!targetAmount || targetAmount <= 0) next.targetAmount = 'Informe um valor maior que zero.';
    if (!form.deadline) next.deadline = 'Informe o prazo.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    addGoal({
      name: form.name.trim(),
      targetAmount,
      currentAmount: 0,
      deadline: form.deadline,
      priority: form.priority,
      icon: 'target',
      color: '#6366f1',
    });
    setForm((prev) => ({ ...prev, name: '', targetAmount: '', deadline: '' }));
    setErrors({});
  };

  return (
    <OperationalPageLayout
      title="Metas e Cofrinhos"
      description={`${goals.length} metas • reservas que não são despesas`}
      aside={
        <QuickEntryPanel
          title="Nova Meta"
          onSubmit={handleCreate}
          submitLabel="Criar meta"
          footer={
            <p className="text-xs text-gray-400 dark:text-gray-500">
              Cor e ícone podem ser ajustados depois em <strong>Editar</strong>.
            </p>
          }
        >
          <Field label="Nome" error={errors.name}>
            <Input
              value={form.name}
              onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
              placeholder="Ex: Reserva de emergência"
              invalid={!!errors.name}
            />
          </Field>
          <Field label="Valor alvo (R$)" error={errors.targetAmount}>
            <Input
              type="number"
              step="0.01"
              min="0"
              value={form.targetAmount}
              onChange={(e) => setForm((prev) => ({ ...prev, targetAmount: e.target.value }))}
              placeholder="0,00"
              invalid={!!errors.targetAmount}
            />
          </Field>
          <Field label="Prazo" error={errors.deadline}>
            <Input
              type="date"
              value={form.deadline}
              onChange={(e) => setForm((prev) => ({ ...prev, deadline: e.target.value }))}
              invalid={!!errors.deadline}
            />
          </Field>
          <Field label="Prioridade">
            <Select
              value={form.priority}
              onChange={(e) => setForm((prev) => ({ ...prev, priority: e.target.value as Goal['priority'] }))}
            >
              <option value="low">Baixa</option>
              <option value="medium">Média</option>
              <option value="high">Alta</option>
            </Select>
          </Field>
        </QuickEntryPanel>
      }
    >
      <DataListPanel
        metrics={
          <PageMetrics
            items={[
              { label: 'Metas ativas', value: String(goals.length) },
              { label: 'Alvo total', value: formatCurrency(totalTarget), tone: 'brand' },
              { label: 'Acumulado', value: formatCurrency(totalSaved), tone: 'positive' },
              { label: 'Progresso', value: `${overallProgress.toFixed(1)}%` },
            ]}
          />
        }
      >
        {goals.length === 0 ? (
          <EmptyState
            icon="target"
            title="Nenhuma meta cadastrada"
            description="Use o formulário ao lado para criar sua primeira meta ou cofrinho."
          />
        ) : (
          <div className="space-y-6">
            {rows.map((row, rowIndex) => {
              const expanded = expandedId ? row.find((goal) => goal.id === expandedId) ?? null : null;
              return (
                <Fragment key={rowIndex}>
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                    {row.map((goal) => (
                      <GoalSummary
                        key={goal.id}
                        goal={goal}
                        expanded={expandedId === goal.id}
                        movementCount={movementCount(goal.id)}
                        onToggle={() => setExpandedId((prev) => (prev === goal.id ? null : goal.id))}
                        onEdit={() => { setEditing(goal); setModalOpen(true); }}
                        onDelete={() => setToDelete(goal)}
                      />
                    ))}
                  </div>

                  <AnimatePresence>
                    {expanded && (
                      <GoalExpandedPanel
                        key={expanded.id}
                        goal={expanded}
                        onCollapse={() => setExpandedId(null)}
                      />
                    )}
                  </AnimatePresence>
                </Fragment>
              );
            })}
          </div>
        )}
      </DataListPanel>

      <GoalFormModal isOpen={modalOpen} onClose={() => setModalOpen(false)} editing={editing} />

      <ConfirmDialog
        isOpen={!!toDelete}
        title="Excluir meta"
        message={toDelete ? `Excluir a meta "${toDelete.name}"? As movimentações registradas também saem do histórico.` : ''}
        confirmLabel="Excluir"
        onConfirm={() => { if (toDelete) deleteGoal(toDelete.id); }}
        onClose={() => setToDelete(null)}
      />
    </OperationalPageLayout>
  );
};


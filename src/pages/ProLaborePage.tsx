// 🎨 [INÍCIO: PÁGINA - PROLABORE]
import { useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { ConfirmDialog } from '../components/ui/ConfirmDialog.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { Field, Input, MoneyInput, Select } from '../components/ui/Field.tsx';
import { ItemActionsMenu } from '../components/ui/ItemActionsMenu.tsx';
import { OperationalPageLayout } from '../components/layout/OperationalPageLayout.tsx';
import { QuickEntryPanel } from '../components/layout/QuickEntryPanel.tsx';
import { DataListPanel } from '../components/layout/DataListPanel.tsx';
import { PageMetrics } from '../components/layout/PageMetrics.tsx';
import { Icon } from '../lib/icons.tsx';
import { RECURRENCE_LABEL, addMonthsISO } from '../lib/recurrence.ts';
import { monthlyEquivalentOf } from '../lib/payroll.ts';
import { todayISO } from '../lib/format.ts';
import { useConsultaFatiada } from '../services/queries.ts';
import type { ProLabore, RecurrenceFrequency } from '../types/index.ts';

// 🎨 [INÍCIO: PÁGINA - PROLABORE - PRO LABORE FORM]
interface ProLaboreForm {
  partner: string;
  amount: string;
  frequency: RecurrenceFrequency;
  dueDay: string;
  accountId: string;
  costCenterId: string;
  categoryId: string;
  includeInCosts: boolean;
}

const emptyForm = (accountId = ''): ProLaboreForm => ({
  partner: '',
  amount: '0,00',
  frequency: 'monthly',
  dueDay: '',
  accountId,
  costCenterId: '',
  categoryId: '',
  includeInCosts: true,
});

/**
 * Pró-labore (§34) — remuneração dos sócios.
 * Quando marcado "lançar como custo", cria a regra de recorrência (mensal) em Custos.
 */
// 🎨 [FIM: PÁGINA - PROLABORE - PRO LABORE FORM]
// 🎨 [INÍCIO: PÁGINA - PROLABORE - PRO LABORE PAGE]
export const ProLaborePage: React.FC = () => {
  const {
    proLaboreList, accounts, costCenters, categories,
    addProLabore, updateProLabore, deleteProLabore, addRecurrenceRule,
    formatCurrency,
  } = useApp();

  const [form, setForm] = useState<ProLaboreForm>(() => emptyForm(accounts[0]?.id ?? ''));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<ProLabore | null>(null);
  const [toDelete, setToDelete] = useState<ProLabore | null>(null);
  // 🎨 [INÍCIO: PÁGINA - PROLABORE - JANELA DO CELULAR]
  /*
   * Controla a janela do celular (`mobileEntryLabel`). Sem isto o layout usa o estado INTERNO e a
   * janela continuava aberta depois de salvar — o usuário cadastrava e ficava preso na modal.
   */
  const [entradaAberta, setEntradaAberta] = useState(false);
  // 🎨 [FIM: PÁGINA - PROLABORE - JANELA DO CELULAR]

  const activeItems = proLaboreList.filter((p) => p.active);

  /** Equivalente mensal do pró-labore — mesma regra usada pelo Planejamento Tributário. */
  const monthlyTotal = activeItems.reduce((s, p) => s + monthlyEquivalentOf(p.frequency, p.amount), 0);
  /*
   * Ocorrências já geradas pela recorrência = lançamentos com `source='recurrence'`. O TOTAL vem do
   * SERVIDOR (`GET /api/transactions/count?source=recurrence`, §4 da fase 3) — a tela não baixa a
   * coleção inteira só para contá-los.
   */
  // 🎨 [INÍCIO: PÁGINA - PROLABORE - CONTAGEM DE GERADAS]
  const { dados: geradas } = useConsultaFatiada<{ total: number }>('transactions/count', { source: 'recurrence' });
  const generatedCount = geradas?.total ?? 0;
  // 🎨 [FIM: PÁGINA - PROLABORE - CONTAGEM DE GERADAS]

  const expenseCategories = categories.filter((c) => c.type === 'expense');

  const resetForm = () => {
    setEditing(null);
    setForm(emptyForm(accounts[0]?.id ?? ''));
    setErrors({});
  };

  const handleSubmit = () => {
    const next: Record<string, string> = {};
    if (!form.partner.trim()) next.partner = 'Informe o sócio.';
    const amount = Number(form.amount.replace(',', '.'));
    if (!amount || amount <= 0) next.amount = 'Informe um valor maior que zero.';
    if (form.includeInCosts && !form.categoryId) next.categoryId = 'Escolha a categoria do custo.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    const payload = {
      partner: form.partner.trim(),
      amount,
      frequency: form.frequency,
      dueDay: form.dueDay ? Number(form.dueDay) : undefined,
      accountId: form.accountId || undefined,
      costCenterId: form.costCenterId || undefined,
      includeInCosts: form.includeInCosts,
      active: true,
    };

    if (editing) updateProLabore({ ...editing, ...payload });
    else addProLabore(payload);

    // Integração com Custos: gera a recorrência mensal a partir do próximo mês.
    if (form.includeInCosts && form.accountId) {
      const dueDay = payload.dueDay;
      addRecurrenceRule({
        template: {
          type: 'expense',
          description: `Pró-labore - ${payload.partner}`,
          amount,
          categoryId: form.categoryId,
          costCenterId: payload.costCenterId,
          accountId: form.accountId,
          isFixed: true,
          tags: ['pro-labore'],
        },
        frequency: 'monthly',
        dueDay,
        startDate: addMonthsISO(todayISO(), 1, dueDay),
        active: true,
      });
    }

    resetForm();
    // 🎨 [INÍCIO: PÁGINA - PROLABORE - FECHAMENTO DA JANELA]
    setEntradaAberta(false);
    // 🎨 [FIM: PÁGINA - PROLABORE - FECHAMENTO DA JANELA]
  };

  const startEdit = (item: ProLabore) => {
    setEditing(item);
    setForm({
      partner: item.partner,
      amount: String(item.amount),
      frequency: item.frequency,
      dueDay: item.dueDay ? String(item.dueDay) : '',
      accountId: item.accountId ?? '',
      costCenterId: item.costCenterId ?? '',
      categoryId: '',
      includeInCosts: item.includeInCosts,
    });
    setErrors({});
  };

  return (
    <OperationalPageLayout
      title="Pró-labore"
      description={`${activeItems.length} sócio(s) ativo(s)`}
      mobileEntryLabel={editing ? 'Editar pró-labore' : 'Novo pró-labore'}
      mobileEntryOpen={editing ? true : entradaAberta}
      onMobileEntryOpenChange={(aberto) => {
        setEntradaAberta(aberto);
        if (!aberto) resetForm();
      }}
      aside={
        <QuickEntryPanel
          title={editing ? 'Editar Pró-labore' : 'Novo Pró-labore'}
          onSubmit={handleSubmit}
          submitLabel={editing ? 'Salvar alterações' : 'Cadastrar'}
          footer={
            editing ? (
              <button type="button" onClick={resetForm} className="text-sm font-medium text-gray-500 hover:text-gray-700 dark:hover:text-gray-300">
                Cancelar edição
              </button>
            ) : (
              <p className="text-xs text-gray-400 dark:text-gray-500">
                Com "lançar como custo", a regra mensal é criada em Custos/Recorrências.
              </p>
            )
          }
        >
          <Field label="Sócio" error={errors.partner}>
            <Input value={form.partner} onChange={(e) => setForm((p) => ({ ...p, partner: e.target.value }))} placeholder="Ex: Ana Lima" invalid={!!errors.partner} />
          </Field>
          <Field label="Valor (R$)" error={errors.amount}>
            <MoneyInput value={form.amount} onChange={(valor) => setForm((p) => ({ ...p, amount: valor }))} invalid={!!errors.amount} />
          </Field>
          <Field label="Recorrência">
            <Select value={form.frequency} onChange={(e) => setForm((p) => ({ ...p, frequency: e.target.value as RecurrenceFrequency }))}>
              {(Object.keys(RECURRENCE_LABEL) as RecurrenceFrequency[]).map((f) => (
                <option key={f} value={f}>{RECURRENCE_LABEL[f]}</option>
              ))}
            </Select>
          </Field>
          <Field label="Dia de vencimento" hint="1 a 31">
            <Input type="number" min="1" max="31" value={form.dueDay} onChange={(e) => setForm((p) => ({ ...p, dueDay: e.target.value }))} placeholder="Ex: 5" />
          </Field>
          <Field label="Conta de pagamento">
            <Select value={form.accountId} onChange={(e) => setForm((p) => ({ ...p, accountId: e.target.value }))}>
              <option value="">Nenhuma</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>{a.name} - {a.institution}</option>
              ))}
            </Select>
          </Field>
          <Field label="Centro de custo">
            <Select value={form.costCenterId} onChange={(e) => setForm((p) => ({ ...p, costCenterId: e.target.value }))}>
              <option value="">Nenhum</option>
              {costCenters.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </Select>
          </Field>
          <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
            <input
              type="checkbox"
              checked={form.includeInCosts}
              onChange={(e) => setForm((p) => ({ ...p, includeInCosts: e.target.checked }))}
              className="w-4 h-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
            />
            Lançar como custo recorrente
          </label>
          {form.includeInCosts && (
            <Field label="Categoria do custo" error={errors.categoryId}>
              <Select value={form.categoryId} onChange={(e) => setForm((p) => ({ ...p, categoryId: e.target.value }))} invalid={!!errors.categoryId}>
                <option value="">Selecione...</option>
                {expenseCategories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </Select>
            </Field>
          )}
        </QuickEntryPanel>
      }
    >
      <DataListPanel
        metrics={
          <PageMetrics
            items={[
              { label: 'Sócios', value: String(proLaboreList.length) },
              { label: 'Ativos', value: String(activeItems.length), tone: 'positive' },
              { label: 'Total mensal', value: formatCurrency(monthlyTotal), tone: 'negative' },
              { label: 'Em custos', value: String(proLaboreList.filter((p) => p.includeInCosts).length) },
            ]}
          />
        }
      >
        {proLaboreList.length === 0 ? (
          <EmptyState
            icon="coins"
            title="Nenhum pró-labore cadastrado"
            description="Cadastre a remuneração dos sócios para acompanhar o custo mensal."
          />
        ) : (
          <div className="space-y-3">
            {proLaboreList.map((item) => (
              <div key={item.id} className="flex items-center justify-between gap-3 p-3 rounded-xl bg-gray-50 dark:bg-gray-700/50">
                <div className="min-w-0">
                  <p className="font-medium text-gray-900 dark:text-white truncate">
                    {item.partner}
                    {!item.active && <span className="text-xs text-gray-400"> (inativo)</span>}
                  </p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {RECURRENCE_LABEL[item.frequency]}
                    {item.dueDay ? ` • vence dia ${item.dueDay}` : ''}
                    {item.includeInCosts ? ' • entra em custos' : ''}
                  </p>
                </div>

                <div className="text-right flex-shrink-0">
                  <p className="font-semibold text-gray-900 dark:text-white whitespace-nowrap">{formatCurrency(item.amount)}</p>
                  <p className="text-xs text-gray-500">por {RECURRENCE_LABEL[item.frequency].toLowerCase()}</p>
                </div>

                <div className="flex items-center gap-1 ml-2 flex-shrink-0">
                  <button
                    onClick={() => updateProLabore({ ...item, active: !item.active })}
                    title={item.active ? 'Desativar' : 'Ativar'}
                    aria-label={item.active ? 'Desativar pró-labore' : 'Ativar pró-labore'}
                    className="p-1.5 rounded-lg text-gray-400 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-900/20 transition-colors"
                  >
                    <Icon name={item.active ? 'circleAlert' : 'check'} size={16} />
                  </button>
                  <ItemActionsMenu
                    onEdit={() => startEdit(item)}
                    onDelete={() => setToDelete(item)}
                    itemLabel="pró-labore"
                  />
                </div>
              </div>
            ))}
          </div>
        )}

        <p className="text-xs text-gray-400 dark:text-gray-500 mt-4">
          {generatedCount} lançamento(s) gerado(s) por recorrência até agora.
        </p>
      </DataListPanel>

      <ConfirmDialog
        isOpen={!!toDelete}
        title="Excluir pró-labore"
        message={toDelete ? `Excluir o pró-labore de "${toDelete.partner}"?` : ''}
        confirmLabel="Excluir"
        onConfirm={() => {
          if (toDelete) deleteProLabore(toDelete.id);
          if (editing && toDelete && editing.id === toDelete.id) resetForm();
        }}
        onClose={() => setToDelete(null)}
      />
    </OperationalPageLayout>
  );
};
// 🎨 [FIM: PÁGINA - PROLABORE - PRO LABORE PAGE]

// 🎨 [FIM: PÁGINA - PROLABORE]

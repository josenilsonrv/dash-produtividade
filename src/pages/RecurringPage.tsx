// 🎨 [INÍCIO: PÁGINA - RECURRING]
import { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { contaPadrao } from '../services/settings.ts';
import { Button } from '../components/ui/Button.tsx';
import { Card } from '../components/ui/Card.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { ConfirmDialog } from '../components/ui/ConfirmDialog.tsx';
import { Field, Input, MoneyInput, Select } from '../components/ui/Field.tsx';
import { SegmentedControl } from '../components/ui/SegmentedControl.tsx';
import { OperationalPageLayout } from '../components/layout/OperationalPageLayout.tsx';
import { QuickEntryPanel } from '../components/layout/QuickEntryPanel.tsx';
import { DataListPanel } from '../components/layout/DataListPanel.tsx';
import { PageMetrics } from '../components/layout/PageMetrics.tsx';
import { Icon } from '../lib/icons.tsx';
import { todayISO, formatDate } from '../lib/format.ts';
import { useConsultaFatiada } from '../services/queries.ts';
import {
  RECURRENCE_LABEL, monthlyEquivalent, nextDueDate,
} from '../lib/recurrence.ts';
import type { RecurrenceFrequency, RecurrenceRule } from '../types/index.ts';

// 🎨 [INÍCIO: PÁGINA - RECURRING - RULE FORM]
interface RuleForm {
  type: 'income' | 'expense';
  description: string;
  amount: string;
  categoryId: string;
  accountId: string;
  frequency: RecurrenceFrequency;
  dueDay: string;
  startDate: string;
  endDate: string;
}

const MONTHLY_LIKE: RecurrenceFrequency[] = ['monthly', 'quarterly', 'semiannual', 'annual'];

/**
 * Recorrências (§15): regras que repetem um lançamento.
 * A geração é idempotente — nenhuma ocorrência é criada duas vezes.
 */
// 🎨 [FIM: PÁGINA - RECURRING - RULE FORM]
// 🎨 [INÍCIO: PÁGINA - RECURRING - RECURRING PAGE]
export const RecurringPage: React.FC = () => {
  const {
    categories, accounts, recurrenceRules,
    addRecurrenceRule, updateRecurrenceRule, deleteRecurrenceRule, runRecurrences, formatCurrency,
  } = useApp();

  const [toDelete, setToDelete] = useState<RecurrenceRule | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  // 🎨 [INÍCIO: PÁGINA - RECURRING - JANELA DO CELULAR]
  /*
   * Controla a janela do celular (`mobileEntryLabel`). Sem isto o layout usa o estado INTERNO e a
   * janela continuava aberta depois de salvar — o usuário cadastrava e ficava preso na modal.
   */
  const [entradaAberta, setEntradaAberta] = useState(false);
  // 🎨 [FIM: PÁGINA - RECURRING - JANELA DO CELULAR]
  // Geração de ocorrências: gira a seta (ícone `refresh`) e trava o botão enquanto o servidor responde.
  const [gerando, setGerando] = useState(false);
  const [form, setForm] = useState<RuleForm>(() => ({
    type: 'expense',
    description: '',
    amount: '0,00',
    categoryId: '',
    accountId: contaPadrao(accounts),
    frequency: 'monthly',
    dueDay: '',
    startDate: todayISO(),
    endDate: '',
  }));

  function setField<K extends keyof RuleForm>(key: K, value: RuleForm[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  const gerarOcorrencias = async (): Promise<void> => {
    setGerando(true);
    try {
      await runRecurrences();
    } finally {
      setGerando(false);
    }
  };

  const availableCategories = useMemo(
    () => categories.filter((c) => c.type === form.type || c.type === 'both'),
    [categories, form.type],
  );

  const activeRules = recurrenceRules.filter((r) => r.active);
  const monthlyCommitment = activeRules
    .filter((r) => r.template.type === 'expense')
    .reduce((s, r) => s + monthlyEquivalent(r), 0);
  const monthlyIncome = activeRules
    .filter((r) => r.template.type === 'income')
    .reduce((s, r) => s + monthlyEquivalent(r), 0);
  /*
   * Ocorrências já geradas = lançamentos com `source='recurrence'`. O TOTAL vem do SERVIDOR
   * (`GET /api/transactions/count?source=recurrence`, §4 da fase 3) — sem baixar a coleção inteira.
   */
  // 🎨 [INÍCIO: PÁGINA - RECURRING - CONTAGEM DE GERADAS]
  const { dados: geradas } = useConsultaFatiada<{ total: number }>('transactions/count', { source: 'recurrence' });
  const generatedCount = geradas?.total ?? 0;
  // 🎨 [FIM: PÁGINA - RECURRING - CONTAGEM DE GERADAS]

  const handleSubmit = () => {
    const next: Record<string, string> = {};
    if (!form.description.trim()) next.description = 'Informe a descrição.';
    const amount = Number(form.amount.replace(',', '.'));
    if (!amount || amount <= 0) next.amount = 'Informe um valor maior que zero.';
    if (!form.categoryId) next.categoryId = 'Selecione a categoria.';
    if (!form.accountId) next.accountId = 'Selecione a conta.';
    if (!form.startDate) next.startDate = 'Informe a data de início.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    const usesDueDay = MONTHLY_LIKE.includes(form.frequency);
    addRecurrenceRule({
      template: {
        type: form.type,
        description: form.description.trim(),
        amount,
        categoryId: form.categoryId,
        accountId: form.accountId,
        isFixed: true,
        tags: [],
      },
      frequency: form.frequency,
      dueDay: usesDueDay && form.dueDay ? Number(form.dueDay) : undefined,
      startDate: form.startDate,
      endDate: form.endDate || undefined,
      active: true,
    });

    setForm((prev) => ({ ...prev, description: '', amount: '0,00', dueDay: '' }));
    setErrors({});
    // 🎨 [INÍCIO: PÁGINA - RECURRING - FECHAMENTO DA JANELA]
    setEntradaAberta(false);
    // 🎨 [FIM: PÁGINA - RECURRING - FECHAMENTO DA JANELA]
    // Gera imediatamente as ocorrências já vencidas desta regra.
    runRecurrences();
  };

  const handleToggle = (rule: RecurrenceRule) => updateRecurrenceRule({ ...rule, active: !rule.active });

  return (
    <OperationalPageLayout
      title="Recorrências"
      description="Lançamentos que se repetem automaticamente (geração idempotente)"
      mobileEntryLabel="Nova recorrência"
      mobileEntryOpen={entradaAberta}
      onMobileEntryOpenChange={(aberto) => setEntradaAberta(aberto)}
      aside={
        <QuickEntryPanel title="Nova Recorrência" onSubmit={handleSubmit} submitLabel="Criar">
          <SegmentedControl
            ariaLabel="Tipo"
            fullWidth
            size="sm"
            options={[
              { value: 'expense', label: 'Despesa' },
              { value: 'income', label: 'Receita' },
            ]}
            value={form.type}
            onChange={(value) => setForm((prev) => ({ ...prev, type: value as 'income' | 'expense', categoryId: '' }))}
          />

          <Field label="Descrição" error={errors.description}>
            <Input
              value={form.description}
              onChange={(e) => setField('description', e.target.value)}
              placeholder="Ex: Aluguel"
              invalid={!!errors.description}
            />
          </Field>

          <Field label="Valor (R$)" error={errors.amount}>
            <MoneyInput
              value={form.amount}
              onChange={(valor) => setField('amount', valor)}
              invalid={!!errors.amount}
            />
          </Field>

          <Field label="Frequência">
            <Select
              value={form.frequency}
              onChange={(e) => setField('frequency', e.target.value as RecurrenceFrequency)}
            >
              {(Object.keys(RECURRENCE_LABEL) as RecurrenceFrequency[]).map((f) => (
                <option key={f} value={f}>{RECURRENCE_LABEL[f]}</option>
              ))}
            </Select>
          </Field>

          {MONTHLY_LIKE.includes(form.frequency) && (
            <Field label="Dia de vencimento" hint="1 a 31 (ajustado em meses curtos)">
              <Input
                type="number"
                min="1"
                max="31"
                value={form.dueDay}
                onChange={(e) => setField('dueDay', e.target.value)}
                placeholder="Ex: 10"
              />
            </Field>
          )}

          <div className="grid grid-cols-2 gap-3">
            <Field label="Início" error={errors.startDate}>
              <Input
                type="date"
                value={form.startDate}
                onChange={(e) => setField('startDate', e.target.value)}
                invalid={!!errors.startDate}
              />
            </Field>
            <Field label="Fim (opcional)">
              <Input type="date" value={form.endDate} onChange={(e) => setField('endDate', e.target.value)} />
            </Field>
          </div>

          <Field label="Categoria" error={errors.categoryId}>
            <Select
              value={form.categoryId}
              onChange={(e) => setField('categoryId', e.target.value)}
              invalid={!!errors.categoryId}
            >
              <option value="">Selecione...</option>
              {availableCategories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </Select>
          </Field>

          <Field label="Conta" error={errors.accountId}>
            <Select
              value={form.accountId}
              onChange={(e) => setField('accountId', e.target.value)}
              invalid={!!errors.accountId}
            >
              <option value="">Selecione...</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>{a.name} - {a.institution}</option>
              ))}
            </Select>
          </Field>
        </QuickEntryPanel>
      }
    >
      <DataListPanel
        metrics={
          <PageMetrics
            items={[
              { label: 'Regras ativas', value: String(activeRules.length) },
              { label: 'Comprometimento mensal', value: formatCurrency(monthlyCommitment), tone: 'negative' },
              { label: 'Receita recorrente', value: formatCurrency(monthlyIncome), tone: 'positive' },
              { label: 'Lançamentos gerados', value: String(generatedCount) },
            ]}
          />
        }
        filters={
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <p className="text-sm text-gray-500 dark:text-gray-400">
              As ocorrências entram como <strong>pendentes</strong> até você confirmar o pagamento.
            </p>
            <Button variant="secondary" size="sm" disabled={gerando} onClick={() => { void gerarOcorrencias(); }}>
              <Icon name="refresh" size={14} className={gerando ? 'animate-spin' : ''} />
              {gerando ? 'Gerando…' : 'Gerar ocorrências'}
            </Button>
          </div>
        }
      >
        {recurrenceRules.length === 0 ? (
          <EmptyState
            icon="repeat"
            title="Nenhuma recorrência cadastrada"
            description="Crie regras para aluguel, assinaturas, salário e outros lançamentos que se repetem."
          />
        ) : (
          <div className="space-y-3">
            {recurrenceRules.map((rule) => {
              const next = nextDueDate(rule);
              const isIncome = rule.template.type === 'income';
              return (
                <Card key={rule.id} className="p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium text-gray-900 dark:text-white inline-flex items-center gap-2">
                        <Icon name="repeat" size={14} className={rule.active ? 'text-indigo-500' : 'text-gray-400'} />
                        {rule.template.description}
                        {!rule.active && <span className="text-xs text-gray-400">(pausada)</span>}
                      </p>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                        {RECURRENCE_LABEL[rule.frequency]}
                        {rule.dueDay ? ` • dia ${rule.dueDay}` : ''}
                        {' • '}
                        {next ? `próxima em ${formatDate(next)}` : 'sem próxima ocorrência'}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className={`text-sm font-semibold whitespace-nowrap ${isIncome ? 'text-green-600' : 'text-red-500'}`}>
                        {isIncome ? '+ ' : '- '}
                        {formatCurrency(rule.template.amount)}
                      </span>
                      <button
                        onClick={() => handleToggle(rule)}
                        title={rule.active ? 'Pausar' : 'Ativar'}
                        aria-label={rule.active ? 'Pausar recorrência' : 'Ativar recorrência'}
                        className="p-1.5 rounded-lg text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-colors"
                      >
                        <Icon name={rule.active ? 'check' : 'refresh'} size={15} />
                      </button>
                      <button
                        onClick={() => setToDelete(rule)}
                        title="Excluir"
                        aria-label="Excluir recorrência"
                        className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                      >
                        <Icon name="trash" size={15} />
                      </button>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </DataListPanel>

      <ConfirmDialog
        isOpen={!!toDelete}
        title="Excluir recorrência"
        message={toDelete ? `Excluir a recorrência "${toDelete.template.description}"? Os lançamentos já gerados continuam existindo.` : ''}
        confirmLabel="Excluir"
        onConfirm={() => { if (toDelete) deleteRecurrenceRule(toDelete.id); }}
        onClose={() => setToDelete(null)}
      />
    </OperationalPageLayout>
  );
};
// 🎨 [FIM: PÁGINA - RECURRING - RECURRING PAGE]

// 🎨 [FIM: PÁGINA - RECURRING]

// 🎨 [INÍCIO: COMPONENTE - GOALFORMMODAL]
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { FormModal } from '../ui/FormModal.tsx';
import { Field, Input, MoneyInput, Select } from '../ui/Field.tsx';
import { IconPicker } from '../ui/IconPicker.tsx';
import type { IconName } from '../../lib/icons.tsx';
import { useApp } from '../../context/AppContext.tsx';
import type { Goal } from '../../types/index.ts';

// 🎨 [INÍCIO: COMPONENTE - GOALFORMMODAL - GOAL FORM MODAL PROPS]
export interface GoalFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  editing?: Goal | null;
  /** `'panel'` renderiza o cadastro AO LADO (aside) em vez da janela. */
  variant?: 'modal' | 'panel';
  footer?: ReactNode;
}
// 🎨 [FIM: COMPONENTE - GOALFORMMODAL - GOAL FORM MODAL PROPS]

// 🎨 [INÍCIO: COMPONENTE - GOALFORMMODAL - FORM STATE]
interface FormState {
  name: string;
  targetAmount: string;
  currentAmount: string;
  deadline: string;
  accountId: string;
  priority: Goal['priority'];
  icon: IconName;
  color: string;
}

const COLORS = ['#22c55e', '#3b82f6', '#0ea5e9', '#f59e0b', '#ef4444', '#06b6d4', '#ec4899'];

const emptyForm = (): FormState => ({
  name: '',
  targetAmount: '0,00',
  currentAmount: '0,00',
  deadline: '',
  accountId: '',
  priority: 'medium',
  icon: 'target',
  color: '#3b82f6',
});
// 🎨 [FIM: COMPONENTE - GOALFORMMODAL - FORM STATE]

// 🎨 [INÍCIO: COMPONENTE - GOALFORMMODAL - GOAL FORM MODAL]
export const GoalFormModal: React.FC<GoalFormModalProps> = ({ isOpen, onClose, editing, variant, footer }) => {
  const { accounts, addGoal, updateGoal } = useApp();
  const [form, setForm] = useState<FormState>(emptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!isOpen) return;
    setErrors({});
    if (editing) {
      setForm({
        name: editing.name,
        targetAmount: String(editing.targetAmount),
        currentAmount: String(editing.currentAmount),
        deadline: editing.deadline,
        accountId: editing.accountId ?? '',
        priority: editing.priority,
        icon: editing.icon,
        color: editing.color,
      });
    } else {
      setForm(emptyForm());
    }
  }, [isOpen, editing]);

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  const handleSubmit = () => {
    const next: Record<string, string> = {};
    if (!form.name.trim()) next.name = 'Informe o nome da meta.';
    const target = Number(String(form.targetAmount).replace(',', '.'));
    if (!target || target <= 0) next.targetAmount = 'Informe um valor-alvo maior que zero.';
    if (!form.deadline) next.deadline = 'Informe o prazo.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    const payload = {
      name: form.name.trim(),
      targetAmount: target,
      currentAmount: Number(String(form.currentAmount).replace(',', '.')) || 0,
      deadline: form.deadline,
      accountId: form.accountId || undefined,
      priority: form.priority,
      icon: form.icon,
      color: form.color,
    };
    if (editing) updateGoal({ ...payload, id: editing.id });
    else addGoal(payload);
    onClose();
  };

  return (
    <FormModal
      isOpen={isOpen}
      onClose={onClose}
      title={editing ? 'Editar Meta' : 'Nova Meta'}
      onSubmit={handleSubmit}
      submitLabel={editing ? 'Salvar alterações' : 'Criar meta'}
      variant={variant}
      footer={footer}
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Nome" error={errors.name} className="sm:col-span-2">
          <Input value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="Ex: Reserva de emergência" invalid={!!errors.name} />
        </Field>
        <Field label="Valor-alvo (R$)" error={errors.targetAmount}>
          <MoneyInput value={form.targetAmount} onChange={(valor) => set('targetAmount', valor)} invalid={!!errors.targetAmount} />
        </Field>
        <Field label="Valor já guardado (R$)">
          <MoneyInput value={form.currentAmount} onChange={(valor) => set('currentAmount', valor)} />
        </Field>
        <Field label="Prazo" error={errors.deadline}>
          <Input type="date" value={form.deadline} onChange={(e) => set('deadline', e.target.value)} invalid={!!errors.deadline} />
        </Field>
        <Field label="Conta vinculada (opcional)">
          <Select value={form.accountId} onChange={(e) => set('accountId', e.target.value)}>
            <option value="">Nenhuma</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} - {a.institution}</option>)}
          </Select>
        </Field>
        <Field label="Prioridade">
          <Select value={form.priority} onChange={(e) => set('priority', e.target.value as Goal['priority'])}>
            <option value="low">Baixa</option>
            <option value="medium">Média</option>
            <option value="high">Alta</option>
          </Select>
        </Field>
      </div>

      <Field label="Ícone">
        <IconPicker value={form.icon} onChange={(icon) => set('icon', icon)} />
      </Field>

      <Field label="Cor">
        <div className="flex flex-wrap gap-2">
          {COLORS.map((color) => (
            <button
              key={color}
              type="button"
              onClick={() => set('color', color)}
              style={{ backgroundColor: color }}
              aria-label={`Selecionar a cor ${color}`}
              title={color}
              className={`w-8 h-8 rounded-full border-2 transition-transform ${
                form.color === color ? 'border-gray-900 dark:border-white scale-110' : 'border-transparent'
              }`}
            />
          ))}
        </div>
      </Field>
    </FormModal>
  );
};
// 🎨 [FIM: COMPONENTE - GOALFORMMODAL - GOAL FORM MODAL]
// 🎨 [FIM: COMPONENTE - GOALFORMMODAL]

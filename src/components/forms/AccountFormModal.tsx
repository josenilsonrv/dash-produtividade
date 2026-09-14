import { useEffect, useState } from 'react';
import { FormModal } from '../ui/FormModal.tsx';
import { Field, Input, Select } from '../ui/Field.tsx';
import { Icon, iconOptions } from '../../lib/icons.tsx';
import type { IconName } from '../../lib/icons.tsx';
import { useApp } from '../../context/AppContext.tsx';
import type { Account } from '../../types/index.ts';

export interface AccountFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  editing?: Account | null;
}

interface FormState {
  name: string;
  institution: string;
  type: Account['type'];
  balance: string;
  color: string;
  icon: IconName;
  currency: string;
}

const COLORS = ['#3b82f6', '#0ea5e9', '#f97316', '#22c55e', '#06b6d4', '#ef4444', '#3b82f6', '#f59e0b', '#ec4899'];

const emptyForm = (): FormState => ({
  name: '',
  institution: '',
  type: 'checking',
  balance: '0',
  color: '#3b82f6',
  icon: 'wallet',
  currency: 'BRL',
});

export const AccountFormModal: React.FC<AccountFormModalProps> = ({ isOpen, onClose, editing }) => {
  const { addAccount, updateAccount } = useApp();
  const [form, setForm] = useState<FormState>(emptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!isOpen) return;
    setErrors({});
    if (editing) {
      setForm({
        name: editing.name,
        institution: editing.institution,
        type: editing.type,
        balance: String(editing.balance),
        color: editing.color,
        icon: editing.icon,
        currency: editing.currency,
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
    if (!form.name.trim()) next.name = 'Informe o nome da conta.';
    if (!form.institution.trim()) next.institution = 'Informe a instituição.';
    const balance = Number(String(form.balance).replace(',', '.'));
    if (Number.isNaN(balance)) next.balance = 'Saldo inválido.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    const payload = {
      name: form.name.trim(),
      institution: form.institution.trim(),
      type: form.type,
      balance,
      color: form.color,
      icon: form.icon,
      currency: form.currency,
    };

    if (editing) updateAccount({ ...payload, id: editing.id });
    else addAccount(payload);
    onClose();
  };

  return (
    <FormModal
      isOpen={isOpen}
      onClose={onClose}
      title={editing ? 'Editar Conta' : 'Nova Conta'}
      onSubmit={handleSubmit}
      submitLabel={editing ? 'Salvar alterações' : 'Criar conta'}
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Nome" error={errors.name}>
          <Input value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="Ex: Conta Corrente" invalid={!!errors.name} />
        </Field>
        <Field label="Instituição" error={errors.institution}>
          <Input value={form.institution} onChange={(e) => set('institution', e.target.value)} placeholder="Ex: Nubank" invalid={!!errors.institution} />
        </Field>
        <Field label="Tipo">
          <Select value={form.type} onChange={(e) => set('type', e.target.value as Account['type'])}>
            <option value="checking">Conta corrente</option>
            <option value="savings">Poupança</option>
            <option value="digital">Conta digital</option>
            <option value="cash">Dinheiro</option>
            <option value="investment">Investimentos</option>
          </Select>
        </Field>
        <Field label="Saldo (R$)" error={errors.balance}>
          <Input type="number" step="0.01" value={form.balance} onChange={(e) => set('balance', e.target.value)} invalid={!!errors.balance} />
        </Field>
        <Field label="Moeda">
          <Select value={form.currency} onChange={(e) => set('currency', e.target.value)}>
            <option value="BRL">BRL (R$)</option>
            <option value="USD">USD ($)</option>
            <option value="EUR">EUR (€)</option>
          </Select>
        </Field>
      </div>

      <Field label="Ícone">
        <div className="flex flex-wrap gap-2">
          {iconOptions.map((option) => (
            <button
              key={option.name}
              type="button"
              title={option.label}
              onClick={() => set('icon', option.name)}
              className={`w-9 h-9 rounded-xl flex items-center justify-center border transition-colors ${
                form.icon === option.name
                  ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-300'
                  : 'border-gray-200 dark:border-gray-600 text-gray-500 hover:border-gray-300'
              }`}
            >
              <Icon name={option.name} size={18} />
            </button>
          ))}
        </div>
      </Field>

      <Field label="Cor">
        <div className="flex flex-wrap gap-2">
          {COLORS.map((color) => (
            <button
              key={color}
              type="button"
              onClick={() => set('color', color)}
              style={{ backgroundColor: color }}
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

// 🎨 [INÍCIO: COMPONENTE - BUDGETFORMMODAL]
import { useEffect, useState } from 'react';
import { FormModal } from '../ui/FormModal.tsx';
import { Field, MoneyInput, Select } from '../ui/Field.tsx';
import { useApp } from '../../context/AppContext.tsx';
import type { Budget } from '../../types/index.ts';

// 🎨 [INÍCIO: COMPONENTE - BUDGETFORMMODAL - BUDGET FORM MODAL PROPS]
export interface BudgetFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  editing?: Budget | null;
}
// 🎨 [FIM: COMPONENTE - BUDGETFORMMODAL - BUDGET FORM MODAL PROPS]

// 🎨 [INÍCIO: COMPONENTE - BUDGETFORMMODAL - FORM STATE]
interface FormState {
  categoryId: string;
  amount: string;
}
// 🎨 [FIM: COMPONENTE - BUDGETFORMMODAL - FORM STATE]

// 🎨 [INÍCIO: COMPONENTE - BUDGETFORMMODAL - BUDGET FORM MODAL]
export const BudgetFormModal: React.FC<BudgetFormModalProps> = ({ isOpen, onClose, editing }) => {
  const { categories, addBudget, updateBudget } = useApp();
  const [form, setForm] = useState<FormState>({ categoryId: '', amount: '0,00' });
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!isOpen) return;
    setErrors({});
    if (editing) setForm({ categoryId: editing.categoryId, amount: String(editing.amount) });
    else setForm({ categoryId: '', amount: '0,00' });
  }, [isOpen, editing]);

  const handleSubmit = () => {
    const next: Record<string, string> = {};
    if (!form.categoryId) next.categoryId = 'Selecione a categoria.';
    const amount = Number(String(form.amount).replace(',', '.'));
    if (!amount || amount <= 0) next.amount = 'Informe um valor maior que zero.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    const payload = { categoryId: form.categoryId, amount, period: 'monthly' as const };
    if (editing) updateBudget({ ...payload, id: editing.id });
    else addBudget(payload);
    onClose();
  };

  const expenseCategories = categories.filter((c) => c.type === 'expense' || c.type === 'both');

  return (
    <FormModal
      isOpen={isOpen}
      onClose={onClose}
      title={editing ? 'Editar Orçamento' : 'Novo Orçamento'}
      onSubmit={handleSubmit}
      submitLabel={editing ? 'Salvar alterações' : 'Criar orçamento'}
      size="md"
    >
      <Field label="Categoria" error={errors.categoryId}>
        <Select value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })} invalid={!!errors.categoryId}>
          <option value="">Selecione...</option>
          {expenseCategories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
      </Field>

      <Field label="Limite mensal (R$)" error={errors.amount}>
        <MoneyInput value={form.amount} onChange={(valor) => setForm({ ...form, amount: valor })} invalid={!!errors.amount} />
      </Field>
    </FormModal>
  );
};
// 🎨 [FIM: COMPONENTE - BUDGETFORMMODAL - BUDGET FORM MODAL]
// 🎨 [FIM: COMPONENTE - BUDGETFORMMODAL]

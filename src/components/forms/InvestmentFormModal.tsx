// 🎨 [INÍCIO: COMPONENTE - INVESTMENTFORMMODAL]
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { FormModal } from '../ui/FormModal.tsx';
import { Field, Input, MoneyInput, Select } from '../ui/Field.tsx';
import { useApp } from '../../context/AppContext.tsx';
import { todayISO } from '../../lib/format.ts';
import type { Investment } from '../../types/index.ts';

// 🎨 [INÍCIO: COMPONENTE - INVESTMENTFORMMODAL - INVESTMENT FORM MODAL PROPS]
export interface InvestmentFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  editing?: Investment | null;
  /** `'panel'` renderiza o cadastro AO LADO (aside) em vez da janela. */
  variant?: 'modal' | 'panel';
  footer?: ReactNode;
}
// 🎨 [FIM: COMPONENTE - INVESTMENTFORMMODAL - INVESTMENT FORM MODAL PROPS]

// 🎨 [INÍCIO: COMPONENTE - INVESTMENTFORMMODAL - FORM STATE]
interface FormState {
  name: string;
  type: string;
  institution: string;
  amount: string;
  currentValue: string;
  date: string;
}

const TYPES = ['Tesouro', 'CDB', 'Ações', 'ETF', 'Cripto', 'Fundo', 'Poupança', 'Outro'];

const emptyForm = (): FormState => ({
  name: '',
  type: 'CDB',
  institution: '',
  amount: '0,00',
  currentValue: '0,00',
  date: todayISO(),
});
// 🎨 [FIM: COMPONENTE - INVESTMENTFORMMODAL - FORM STATE]

// 🎨 [INÍCIO: COMPONENTE - INVESTMENTFORMMODAL - INVESTMENT FORM MODAL]
export const InvestmentFormModal: React.FC<InvestmentFormModalProps> = ({ isOpen, onClose, editing, variant, footer }) => {
  const { addInvestment, updateInvestment } = useApp();
  const [form, setForm] = useState<FormState>(emptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!isOpen) return;
    setErrors({});
    if (editing) {
      setForm({
        name: editing.name,
        type: editing.type,
        institution: editing.institution,
        amount: String(editing.amount),
        currentValue: String(editing.currentValue),
        date: editing.date,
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
    if (!form.name.trim()) next.name = 'Informe o nome do investimento.';
    const amount = Number(String(form.amount).replace(',', '.'));
    if (!amount || amount <= 0) next.amount = 'Informe o valor aplicado.';
    const currentValue = Number(String(form.currentValue).replace(',', '.'));
    if (!currentValue || currentValue <= 0) next.currentValue = 'Informe o valor atual.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    const payload = {
      name: form.name.trim(),
      type: form.type,
      institution: form.institution.trim(),
      amount,
      currentValue,
      date: form.date,
    };
    if (editing) updateInvestment({ ...payload, id: editing.id });
    else addInvestment(payload);
    onClose();
  };

  return (
    <FormModal
      isOpen={isOpen}
      onClose={onClose}
      title={editing ? 'Editar Investimento' : 'Novo Investimento'}
      onSubmit={handleSubmit}
      submitLabel={editing ? 'Salvar alterações' : 'Adicionar'}
      variant={variant}
      footer={footer}
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Nome" error={errors.name} className="sm:col-span-2">
          <Input value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="Ex: Tesouro Selic 2029" invalid={!!errors.name} />
        </Field>
        <Field label="Tipo">
          <Select value={form.type} onChange={(e) => set('type', e.target.value)}>
            {TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
          </Select>
        </Field>
        <Field label="Instituição">
          <Input value={form.institution} onChange={(e) => set('institution', e.target.value)} placeholder="Ex: XP" />
        </Field>
        <Field label="Valor aplicado (R$)" error={errors.amount}>
          <MoneyInput value={form.amount} onChange={(valor) => set('amount', valor)} invalid={!!errors.amount} />
        </Field>
        <Field label="Valor atual (R$)" error={errors.currentValue}>
          <MoneyInput value={form.currentValue} onChange={(valor) => set('currentValue', valor)} invalid={!!errors.currentValue} />
        </Field>
        <Field label="Data da aplicação">
          <Input type="date" value={form.date} onChange={(e) => set('date', e.target.value)} />
        </Field>
      </div>
    </FormModal>
  );
};
// 🎨 [FIM: COMPONENTE - INVESTMENTFORMMODAL - INVESTMENT FORM MODAL]
// 🎨 [FIM: COMPONENTE - INVESTMENTFORMMODAL]

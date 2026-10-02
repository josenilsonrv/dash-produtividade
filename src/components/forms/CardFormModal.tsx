// 🎨 [INÍCIO: COMPONENTE - CARDFORMMODAL]
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { FormModal } from '../ui/FormModal.tsx';
import { Field, Input, MoneyInput, Select } from '../ui/Field.tsx';
import { useApp } from '../../context/AppContext.tsx';
import type { CreditCard } from '../../types/index.ts';

// 🎨 [INÍCIO: COMPONENTE - CARDFORMMODAL - CARD FORM MODAL PROPS]
export interface CardFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  editing?: CreditCard | null;
  /** `'panel'` renderiza o cadastro AO LADO (aside) em vez da janela. */
  variant?: 'modal' | 'panel';
  footer?: ReactNode;
}
// 🎨 [FIM: COMPONENTE - CARDFORMMODAL - CARD FORM MODAL PROPS]

// 🎨 [INÍCIO: COMPONENTE - CARDFORMMODAL - FORM STATE]
interface FormState {
  name: string;
  bank: string;
  brand: string;
  limit: string;
  closingDay: string;
  dueDay: string;
  last4: string;
  color: string;
  accountId: string;
}

const COLORS = ['#6b21a8', '#f97316', '#0f172a', '#dc2626', '#2563eb', '#059669', '#7c3aed'];

const emptyForm = (): FormState => ({
  name: '',
  bank: '',
  brand: 'Mastercard',
  limit: '0,00',
  closingDay: '1',
  dueDay: '10',
  last4: '',
  color: '#6b21a8',
  accountId: '',
});
// 🎨 [FIM: COMPONENTE - CARDFORMMODAL - FORM STATE]

// 🎨 [INÍCIO: COMPONENTE - CARDFORMMODAL - CARD FORM MODAL]
export const CardFormModal: React.FC<CardFormModalProps> = ({ isOpen, onClose, editing, variant, footer }) => {
  const { accounts, addCard, updateCard } = useApp();
  const [form, setForm] = useState<FormState>(emptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!isOpen) return;
    setErrors({});
    if (editing) {
      setForm({
        name: editing.name,
        bank: editing.bank,
        brand: editing.brand,
        limit: String(editing.limit),
        closingDay: String(editing.closingDay),
        dueDay: String(editing.dueDay),
        last4: editing.last4,
        color: editing.color,
        accountId: editing.accountId,
      });
    } else {
      setForm({ ...emptyForm(), accountId: accounts[0]?.id ?? '' });
    }
  }, [isOpen, editing, accounts]);

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  const handleSubmit = () => {
    const next: Record<string, string> = {};
    if (!form.name.trim()) next.name = 'Informe o nome do cartão.';
    if (!form.bank.trim()) next.bank = 'Informe o banco.';
    const limit = Number(String(form.limit).replace(',', '.'));
    if (!limit || limit <= 0) next.limit = 'Informe um limite maior que zero.';
    const closing = Number(form.closingDay);
    const due = Number(form.dueDay);
    if (!closing || closing < 1 || closing > 31) next.closingDay = 'Dia inválido (1-31).';
    if (!due || due < 1 || due > 31) next.dueDay = 'Dia inválido (1-31).';
    if (form.last4 && !/^\d{4}$/.test(form.last4)) next.last4 = 'Informe os 4 últimos dígitos.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    const payload = {
      name: form.name.trim(),
      bank: form.bank.trim(),
      brand: form.brand,
      limit,
      closingDay: closing,
      dueDay: due,
      last4: form.last4 || '0000',
      color: form.color,
      accountId: form.accountId,
    };

    if (editing) updateCard({ ...payload, id: editing.id });
    else addCard(payload);
    onClose();
  };

  return (
    <FormModal
      isOpen={isOpen}
      onClose={onClose}
      title={editing ? 'Editar Cartão' : 'Novo Cartão'}
      onSubmit={handleSubmit}
      submitLabel={editing ? 'Salvar alterações' : 'Criar cartão'}
      variant={variant}
      footer={footer}
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Nome" error={errors.name}>
          <Input value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="Ex: Nubank Ultravioleta" invalid={!!errors.name} />
        </Field>
        <Field label="Banco" error={errors.bank}>
          <Input value={form.bank} onChange={(e) => set('bank', e.target.value)} placeholder="Ex: Nubank" invalid={!!errors.bank} />
        </Field>
        <Field label="Bandeira">
          <Select value={form.brand} onChange={(e) => set('brand', e.target.value)}>
            <option value="Mastercard">Mastercard</option>
            <option value="Visa">Visa</option>
            <option value="Elo">Elo</option>
            <option value="American Express">American Express</option>
            <option value="Hipercard">Hipercard</option>
          </Select>
        </Field>
        <Field label="Limite (R$)" error={errors.limit}>
          <MoneyInput value={form.limit} onChange={(valor) => set('limit', valor)} invalid={!!errors.limit} />
        </Field>
        <Field label="Dia de fechamento" error={errors.closingDay}>
          <Input type="number" min="1" max="31" value={form.closingDay} onChange={(e) => set('closingDay', e.target.value)} invalid={!!errors.closingDay} />
        </Field>
        <Field label="Dia de vencimento" error={errors.dueDay}>
          <Input type="number" min="1" max="31" value={form.dueDay} onChange={(e) => set('dueDay', e.target.value)} invalid={!!errors.dueDay} />
        </Field>
        <Field label="4 últimos dígitos" error={errors.last4}>
          <Input maxLength={4} value={form.last4} onChange={(e) => set('last4', e.target.value.replace(/\D/g, ''))} placeholder="0000" invalid={!!errors.last4} />
        </Field>
        <Field label="Conta de pagamento">
          <Select value={form.accountId} onChange={(e) => set('accountId', e.target.value)}>
            <option value="">Nenhuma</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} - {a.institution}</option>)}
          </Select>
        </Field>
      </div>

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
// 🎨 [FIM: COMPONENTE - CARDFORMMODAL - CARD FORM MODAL]
// 🎨 [FIM: COMPONENTE - CARDFORMMODAL]

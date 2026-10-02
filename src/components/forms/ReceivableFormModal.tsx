// 🎨 [INÍCIO: COMPONENTE - RECEIVABLEFORMMODAL]
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { FormModal } from '../ui/FormModal.tsx';
import { Field, Input, MoneyInput, Select } from '../ui/Field.tsx';
import { useApp } from '../../context/AppContext.tsx';
import { todayISO } from '../../lib/format.ts';
import type { Receivable } from '../../types/index.ts';

// 🎨 [INÍCIO: COMPONENTE - RECEIVABLEFORMMODAL - RECEIVABLE FORM MODAL PROPS]
export interface ReceivableFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  editing?: Receivable | null;
  /** `'panel'` renderiza o cadastro AO LADO (aside) em vez da janela. */
  variant?: 'modal' | 'panel';
  footer?: ReactNode;
}
// 🎨 [FIM: COMPONENTE - RECEIVABLEFORMMODAL - RECEIVABLE FORM MODAL PROPS]

// 🎨 [INÍCIO: COMPONENTE - RECEIVABLEFORMMODAL - FORM STATE]
interface FormState {
  clientId: string;
  description: string;
  amount: string;
  dueDate: string;
  status: Receivable['status'];
}

const emptyForm = (): FormState => ({
  clientId: '',
  description: '',
  amount: '0,00',
  dueDate: todayISO(),
  status: 'open',
});
// 🎨 [FIM: COMPONENTE - RECEIVABLEFORMMODAL - FORM STATE]

// 🎨 [INÍCIO: COMPONENTE - RECEIVABLEFORMMODAL - RECEIVABLE FORM MODAL]
export const ReceivableFormModal: React.FC<ReceivableFormModalProps> = ({ isOpen, onClose, editing, variant, footer }) => {
  const { clients, addReceivable, updateReceivable } = useApp();
  const [form, setForm] = useState<FormState>(emptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!isOpen) return;
    setErrors({});
    if (editing) {
      setForm({
        clientId: editing.clientId,
        description: editing.description,
        amount: String(editing.amount),
        dueDate: editing.dueDate,
        status: editing.status,
      });
    } else {
      setForm({ ...emptyForm(), clientId: clients[0]?.id ?? '' });
    }
  }, [isOpen, editing, clients]);

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  const handleSubmit = () => {
    const next: Record<string, string> = {};
    if (!form.clientId) next.clientId = 'Selecione o cliente.';
    if (!form.description.trim()) next.description = 'Informe a descrição.';
    const amount = Number(String(form.amount).replace(',', '.'));
    if (!amount || amount <= 0) next.amount = 'Informe um valor maior que zero.';
    if (!form.dueDate) next.dueDate = 'Informe o vencimento.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    const payload = {
      clientId: form.clientId,
      description: form.description.trim(),
      amount,
      dueDate: form.dueDate,
      status: form.status,
    };
    if (editing) updateReceivable({ ...payload, id: editing.id });
    else addReceivable(payload);
    onClose();
  };

  return (
    <FormModal
      isOpen={isOpen}
      onClose={onClose}
      title={editing ? 'Editar Recebível' : 'Novo Recebível'}
      onSubmit={handleSubmit}
      submitLabel={editing ? 'Salvar alterações' : 'Adicionar'}
      size="md"
      variant={variant}
      footer={footer}
    >
      <Field label="Cliente" error={errors.clientId}>
        <Select value={form.clientId} onChange={(e) => set('clientId', e.target.value)} invalid={!!errors.clientId}>
          <option value="">Selecione...</option>
          {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
      </Field>
      <Field label="Descrição" error={errors.description}>
        <Input value={form.description} onChange={(e) => set('description', e.target.value)} placeholder="Ex: Consultoria" invalid={!!errors.description} />
      </Field>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Valor (R$)" error={errors.amount}>
          <MoneyInput value={form.amount} onChange={(valor) => set('amount', valor)} invalid={!!errors.amount} />
        </Field>
        <Field label="Vencimento" error={errors.dueDate}>
          <Input type="date" value={form.dueDate} onChange={(e) => set('dueDate', e.target.value)} invalid={!!errors.dueDate} />
        </Field>
      </div>
      <Field label="Status">
        <Select value={form.status} onChange={(e) => set('status', e.target.value as Receivable['status'])}>
          <option value="open">Em aberto</option>
          <option value="received">Recebido</option>
          <option value="overdue">Atrasado</option>
          <option value="cancelled">Cancelado</option>
        </Select>
      </Field>
    </FormModal>
  );
};
// 🎨 [FIM: COMPONENTE - RECEIVABLEFORMMODAL - RECEIVABLE FORM MODAL]
// 🎨 [FIM: COMPONENTE - RECEIVABLEFORMMODAL]

// 🎨 [INÍCIO: COMPONENTE - CLIENTFORMMODAL]
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { FormModal } from '../ui/FormModal.tsx';
import { Field, Input, Select } from '../ui/Field.tsx';
import { useApp } from '../../context/AppContext.tsx';
import type { Client } from '../../types/index.ts';

// 🎨 [INÍCIO: COMPONENTE - CLIENTFORMMODAL - CLIENT FORM MODAL PROPS]
export interface ClientFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  editing?: Client | null;
  /** `'panel'` renderiza o cadastro AO LADO (aside) em vez da janela. */
  variant?: 'modal' | 'panel';
  footer?: ReactNode;
}
// 🎨 [FIM: COMPONENTE - CLIENTFORMMODAL - CLIENT FORM MODAL PROPS]

// 🎨 [INÍCIO: COMPONENTE - CLIENTFORMMODAL - FORM STATE]
interface FormState {
  name: string;
  email: string;
  phone: string;
  type: Client['type'];
  document: string;
}

const emptyForm = (): FormState => ({ name: '', email: '', phone: '', type: 'pf', document: '' });
// 🎨 [FIM: COMPONENTE - CLIENTFORMMODAL - FORM STATE]

// 🎨 [INÍCIO: COMPONENTE - CLIENTFORMMODAL - CLIENT FORM MODAL]
export const ClientFormModal: React.FC<ClientFormModalProps> = ({ isOpen, onClose, editing, variant, footer }) => {
  const { addClient, updateClient } = useApp();
  const [form, setForm] = useState<FormState>(emptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!isOpen) return;
    setErrors({});
    if (editing) {
      setForm({
        name: editing.name,
        email: editing.email,
        phone: editing.phone,
        type: editing.type,
        document: editing.document ?? '',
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
    if (!form.name.trim()) next.name = 'Informe o nome.';
    if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) next.email = 'E-mail inválido.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    const payload = {
      name: form.name.trim(),
      email: form.email.trim(),
      phone: form.phone.trim(),
      type: form.type,
      document: form.document.trim() || undefined,
    };
    if (editing) updateClient({ ...payload, id: editing.id });
    else addClient(payload);
    onClose();
  };

  return (
    <FormModal
      isOpen={isOpen}
      onClose={onClose}
      title={editing ? 'Editar Cliente' : 'Novo Cliente'}
      onSubmit={handleSubmit}
      submitLabel={editing ? 'Salvar alterações' : 'Criar cliente'}
      variant={variant}
      footer={footer}
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Nome" error={errors.name} className="sm:col-span-2">
          <Input value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="Ex: Empresa ABC Ltda" invalid={!!errors.name} />
        </Field>
        <Field label="Tipo">
          <Select value={form.type} onChange={(e) => set('type', e.target.value as Client['type'])}>
            <option value="pf">Pessoa Física</option>
            <option value="pj">Pessoa Jurídica</option>
          </Select>
        </Field>
        <Field label={form.type === 'pj' ? 'CNPJ' : 'CPF'}>
          <Input value={form.document} onChange={(e) => set('document', e.target.value)} placeholder="Opcional" />
        </Field>
        <Field label="E-mail" error={errors.email}>
          <Input type="email" value={form.email} onChange={(e) => set('email', e.target.value)} placeholder="contato@email.com" invalid={!!errors.email} />
        </Field>
        <Field label="Telefone">
          <Input value={form.phone} onChange={(e) => set('phone', e.target.value)} placeholder="(11) 99999-0000" />
        </Field>
      </div>
    </FormModal>
  );
};
// 🎨 [FIM: COMPONENTE - CLIENTFORMMODAL - CLIENT FORM MODAL]
// 🎨 [FIM: COMPONENTE - CLIENTFORMMODAL]

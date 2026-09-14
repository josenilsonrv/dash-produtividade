import { useEffect, useState } from 'react';
import { FormModal } from '../ui/FormModal.tsx';
import { TransactionFields } from './TransactionFields.tsx';
import { useApp } from '../../context/AppContext.tsx';
import {
  emptyTransactionForm, formToTransaction, transactionToForm, validateTransactionForm,
} from '../../lib/transactionForm.ts';
import type { TransactionFormState } from '../../lib/transactionForm.ts';
import type { Transaction } from '../../types/index.ts';

export interface TransactionFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  editing?: Transaction | null;
}

export const TransactionFormModal: React.FC<TransactionFormModalProps> = ({ isOpen, onClose, editing }) => {
  const { costCenters, addTransaction, updateTransaction } = useApp();
  const [form, setForm] = useState<TransactionFormState>(emptyTransactionForm);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!isOpen) return;
    setErrors({});
    setForm(editing ? transactionToForm(editing) : emptyTransactionForm());
  }, [isOpen, editing]);

  function set<K extends keyof TransactionFormState>(key: K, value: TransactionFormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  const handleSubmit = () => {
    const next = validateTransactionForm(form);
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    const transaction = formToTransaction(form, editing);
    if (editing) updateTransaction(transaction);
    else addTransaction(transaction);
    onClose();
  };

  return (
    <FormModal
      isOpen={isOpen}
      onClose={onClose}
      title={editing ? 'Editar Transação' : 'Nova Transação'}
      onSubmit={handleSubmit}
      submitLabel={editing ? 'Salvar alterações' : 'Salvar Transação'}
    >
      <TransactionFields
        form={form}
        errors={errors}
        onChange={set}
        showCostCenter={costCenters.length > 0}
      />
    </FormModal>
  );
};


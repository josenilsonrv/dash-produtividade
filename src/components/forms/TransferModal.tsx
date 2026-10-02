// 🎨 [INÍCIO: COMPONENTE - TRANSFERMODAL]
import { useEffect, useMemo, useState } from 'react';
import { FormModal } from '../ui/FormModal.tsx';
import { Field, Input, MoneyInput, Select } from '../ui/Field.tsx';
import { useApp } from '../../context/AppContext.tsx';
import { formatCurrency, todayISO } from '../../lib/format.ts';
import { emptyTransactionForm, formToTransaction, validateTransactionForm } from '../../lib/transactionForm.ts';
import type { TransactionFormState } from '../../lib/transactionForm.ts';

/**
 * TRANSFERIR ENTRE CONTAS — o atalho da tela de Contas.
 *
 * Cria um lançamento `transfer` pelo **caminho único** de escrita (`addTransaction`): o valor sai da
 * conta de ORIGEM e entra na de DESTINO (`domain/balances.py::apply_effect`, §47), aparece em
 * **Transações** e nas **movimentações das duas contas**.
 *
 * A transferência é **NEUTRA no resultado** (§3 — não é receita nem despesa); o que ela muda é o
 * SALDO das contas envolvidas. O §59 continua valendo: uma transferência **paga** precisa de uma
 * conta corrente em uma das pontas (é o que o `validateTransactionForm` avisa antes de enviar).
 *
 * Contas com o saldo vindo do BANCO (Open Finance, `balanceSource === 'institution'`) ficam de fora:
 * o app não é quem calcula o saldo delas, então um lançamento aqui não moveria nada (§48) — é a
 * mesma regra das demais telas que movimentam conta.
 */
// 🎨 [INÍCIO: COMPONENTE - TRANSFERMODAL - PROPS]
export interface TransferModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Conta de origem sugerida — vem da linha de onde o usuário abriu o atalho. */
  origemId?: string;
}
// 🎨 [FIM: COMPONENTE - TRANSFERMODAL - PROPS]

// 🎨 [INÍCIO: COMPONENTE - TRANSFERMODAL - TRANSFER MODAL]
export const TransferModal: React.FC<TransferModalProps> = ({ isOpen, onClose, origemId }) => {
  const { accounts, addTransaction } = useApp();

  /** Só contas cujo saldo o APP calcula (mesma régua do cadastro de saldo inicial). */
  const contasQueMovem = useMemo(
    () => accounts.filter((account) => account.balanceSource !== 'institution'),
    [accounts],
  );

  const [form, setForm] = useState<TransactionFormState>(() =>
    emptyTransactionForm({ type: 'transfer', description: 'Transferência' }),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});

  /** Abrir (ou trocar a conta de origem) recomeça o formulário. */
  useEffect(() => {
    if (!isOpen) return;
    const origem = contasQueMovem.find((account) => account.id === origemId)?.id ?? contasQueMovem[0]?.id ?? '';
    const destino = contasQueMovem.find((account) => account.id !== origem)?.id ?? '';
    setForm(
      emptyTransactionForm({
        type: 'transfer',
        description: 'Transferência',
        accountId: origem,
        toAccountId: destino,
        date: todayISO(),
      }),
    );
    setErrors({});
  }, [isOpen, origemId, contasQueMovem]);

  const handleSubmit = () => {
    const next = validateTransactionForm(form, accounts);
    // Aqui o par é sempre entre contas DIFERENTES: a mesma conta nas duas pontas é o §47
    // (crédito sem contrapartida) e não é o que este atalho faz.
    if (!form.accountId) next.accountId = 'Escolha a conta de origem.';
    if (!form.toAccountId) next.toAccountId = 'Escolha a conta de destino.';
    if (form.accountId && form.toAccountId && form.accountId === form.toAccountId) {
      next.toAccountId = 'A conta de destino precisa ser diferente da conta de origem.';
    }
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    addTransaction(formToTransaction(form), 'Transferência registrada!');
    const origem = form.accountId;
    setForm(
      emptyTransactionForm({ type: 'transfer', description: 'Transferência', accountId: origem, date: todayISO() }),
    );
    onClose();
  };

  return (
    <FormModal
      isOpen={isOpen}
      onClose={onClose}
      title="Transferir entre contas"
      onSubmit={handleSubmit}
      submitLabel="Transferir"
      canSubmit={contasQueMovem.length >= 2}
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Conta de origem" error={errors.accountId}>
          <Select
            value={form.accountId}
            onChange={(e) => setForm((prev) => ({ ...prev, accountId: e.target.value }))}
            invalid={!!errors.accountId}
          >
            <option value="">Selecione...</option>
            {contasQueMovem.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name} — {formatCurrency(account.balance)}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Conta de destino" error={errors.toAccountId}>
          <Select
            value={form.toAccountId}
            onChange={(e) => setForm((prev) => ({ ...prev, toAccountId: e.target.value }))}
            invalid={!!errors.toAccountId}
          >
            <option value="">Selecione...</option>
            {contasQueMovem.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name} — {formatCurrency(account.balance)}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Field label="Valor (R$)" error={errors.amount}>
          <MoneyInput
            value={form.amount}
            onChange={(valor) => setForm((prev) => ({ ...prev, amount: valor }))}
            invalid={!!errors.amount}
          />
        </Field>
        <Field label="Data" error={errors.date}>
          <Input
            type="date"
            value={form.date}
            onChange={(e) => setForm((prev) => ({ ...prev, date: e.target.value }))}
          />
        </Field>
        <Field label="Situação">
          <Select
            value={form.status}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, status: e.target.value as TransactionFormState['status'] }))
            }
          >
            <option value="paid">Pago (move o saldo agora)</option>
            <option value="pending">Pendente (só quando quitar)</option>
          </Select>
        </Field>
      </div>

      <Field label="Descrição" error={errors.description}>
        <Input
          value={form.description}
          onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
          placeholder="Transferência"
          invalid={!!errors.description}
        />
      </Field>

      <p className="text-xs text-gray-500 dark:text-gray-400">
        A transferência <strong>não entra em receitas/despesas</strong> (o dinheiro só troca de conta):
        ela move o saldo das duas contas e aparece em <strong>Transações</strong>. Numa transferência
        paga, uma das pontas precisa ser uma conta <strong>corrente</strong> (§59).
        {contasQueMovem.length < 2 && <> É preciso ter pelo menos duas contas com o saldo calculado pelo app.</>}
      </p>
    </FormModal>
  );
};
// 🎨 [FIM: COMPONENTE - TRANSFERMODAL - TRANSFER MODAL]
// 🎨 [FIM: COMPONENTE - TRANSFERMODAL]

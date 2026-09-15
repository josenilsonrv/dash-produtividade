import { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { Field, Input, Select } from '../components/ui/Field.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { ConfirmDialog } from '../components/ui/ConfirmDialog.tsx';
import { PageMetrics } from '../components/layout/PageMetrics.tsx';
import { OperationalPageLayout } from '../components/layout/OperationalPageLayout.tsx';
import { QuickEntryPanel } from '../components/layout/QuickEntryPanel.tsx';
import { DataListPanel } from '../components/layout/DataListPanel.tsx';
import { AccountFormModal } from '../components/forms/AccountFormModal.tsx';
import { divergenceInfo } from '../lib/divergence.ts';
import { loadProfile, saveProfile } from '../services/settings.ts';
import { getCurrentMonth } from '../lib/format.ts';
import { Icon, resolveIcon } from '../lib/icons.tsx';
import type { Account } from '../types/index.ts';

/** Rótulos dos tipos de conta (mesma nomenclatura do formulário). */
const ACCOUNT_TYPE_LABEL: Record<Account['type'], string> = {
  checking: 'Corrente',
  savings: 'Poupança',
  digital: 'Carteira digital',
  cash: 'Dinheiro',
  investment: 'Investimento',
};

/** Contas: saldos, movimento do mês, conta padrão da importação e diagnóstico de divergência. */
export const AccountsPage: React.FC = () => {
  const { accounts, transactions, addAccount, formatCurrency, deleteAccount } = useApp();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Account | null>(null);
  const [toDelete, setToDelete] = useState<Account | null>(null);
  const [form, setForm] = useState({ name: '', institution: '', type: 'checking' as Account['type'], balance: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});

  const accountStats = useMemo(() => {
    return accounts.map(account => {
      const monthTx = transactions.filter(t => t.accountId === account.id && t.date.startsWith(getCurrentMonth()));
      const income = monthTx.filter(t => t.type === 'income' && t.status === 'paid').reduce((s, t) => s + t.amount, 0);
      const expenses = monthTx.filter(t => t.type === 'expense' && t.status === 'paid').reduce((s, t) => s + t.amount, 0);
      return { ...account, income, expenses };
    });
  }, [accounts, transactions]);

  const totalBalance = accounts.reduce((s, a) => s + a.balance, 0);
  const monthIncome = accountStats.reduce((s, a) => s + a.income, 0);
  const monthExpenses = accountStats.reduce((s, a) => s + a.expenses, 0);

  /** Conta padrão da importação/cadastro rápido (§48). */
  const [contaPadrao, setContaPadrao] = useState(() => loadProfile().defaultAccountId ?? '');

  const definirComoPadrao = (accountId: string) => {
    saveProfile({ ...loadProfile(), defaultAccountId: accountId });
    setContaPadrao(accountId);
  };

  /** Cadastro rápido: cor e ícone ficam no modal de edição. */
  const handleCreate = () => {
    const next: Record<string, string> = {};
    if (!form.name.trim()) next.name = 'Informe o nome da conta.';
    if (!form.institution.trim()) next.institution = 'Informe a instituição.';
    const balance = Number(form.balance.replace(',', '.'));
    if (form.balance.trim() && !Number.isFinite(balance)) next.balance = 'Valor inválido.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    addAccount({
      name: form.name.trim(),
      institution: form.institution.trim(),
      type: form.type,
      balance: Number.isFinite(balance) ? balance : 0,
      color: '#6366f1',
      icon: 'wallet',
      currency: 'BRL',
    });
    setForm((prev) => ({ ...prev, name: '', institution: '', balance: '' }));
    setErrors({});
  };

  return (
    <OperationalPageLayout
      title="Contas"
      description={`${accounts.length} contas • saldo total ${formatCurrency(totalBalance)}`}
      aside={
        <QuickEntryPanel
          title="Nova Conta"
          onSubmit={handleCreate}
          submitLabel="Criar conta"
          footer={
            <p className="text-xs text-gray-400 dark:text-gray-500">
              Cor e ícone podem ser ajustados depois em <strong>Editar</strong>.
            </p>
          }
        >
          <Field label="Nome" error={errors.name}>
            <Input
              value={form.name}
              onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
              placeholder="Ex: Conta Corrente"
              invalid={!!errors.name}
            />
          </Field>
          <Field label="Instituição" error={errors.institution}>
            <Input
              value={form.institution}
              onChange={(e) => setForm((prev) => ({ ...prev, institution: e.target.value }))}
              placeholder="Ex: Nubank"
              invalid={!!errors.institution}
            />
          </Field>
          <Field label="Tipo">
            <Select
              value={form.type}
              onChange={(e) => setForm((prev) => ({ ...prev, type: e.target.value as Account['type'] }))}
            >
              <option value="checking">Corrente</option>
              <option value="savings">Poupança</option>
              <option value="digital">Carteira digital</option>
              <option value="cash">Dinheiro</option>
              <option value="investment">Investimento</option>
            </Select>
          </Field>
          <Field label="Saldo inicial (R$)" error={errors.balance}>
            <Input
              type="number"
              step="0.01"
              value={form.balance}
              onChange={(e) => setForm((prev) => ({ ...prev, balance: e.target.value }))}
              placeholder="0,00"
              invalid={!!errors.balance}
            />
          </Field>
        </QuickEntryPanel>
      }
    >
      <DataListPanel
        metrics={
          <PageMetrics
            items={[
              { label: 'Saldo total', value: formatCurrency(totalBalance), tone: 'brand' },
              { label: 'Receitas do mês', value: formatCurrency(monthIncome), tone: 'positive' },
              { label: 'Despesas do mês', value: formatCurrency(monthExpenses), tone: 'negative' },
              { label: 'Contas', value: String(accounts.length) },
            ]}
          />
        }
      >
        {accounts.length === 0 ? (
          <EmptyState
            icon="landmark"
            title="Nenhuma conta cadastrada"
            description="Use o formulário ao lado para criar a primeira conta."
          />
        ) : (
          <div className="space-y-3">
            {accountStats.map(account => (
              <div
                key={account.id}
                className="flex items-center justify-between gap-3 p-3 rounded-xl bg-gray-50 dark:bg-gray-700/50"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-10 h-10 rounded-inner flex items-center justify-center flex-shrink-0"
                    style={{ backgroundColor: `${account.color}20`, color: account.color }}
                  >
                    <Icon name={resolveIcon(account.icon)} size={18} />
                  </div>
                  <div className="min-w-0">
                    <p className="font-medium text-gray-900 dark:text-white truncate">{account.name}</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                      {account.institution} • {ACCOUNT_TYPE_LABEL[account.type]}
                      {account.balanceSource === 'institution' && (
                        <> • <span title="O saldo desta conta vem do banco (Open Finance)">saldo do banco</span></>
                      )}
                      {/*
                        Diagnóstico de divergência (§51): o backend confere a cada sincronização
                        o saldo do banco com o que o app reconstrói. Aqui só se mostra o
                        resultado — inclusive "não conferido", que não é o mesmo que "confere".
                      */}
                      {(() => {
                        const divergencia = divergenceInfo(account);
                        if (!divergencia) return null;
                        return (
                          <>
                            {' '}• <span className={divergencia.className} title={divergencia.title}>{divergencia.text}</span>
                          </>
                        );
                      })()}
                      {contaPadrao === account.id && <> • <span className="text-amber-600 dark:text-amber-400">padrão</span></>}
                    </p>
                  </div>
                </div>

                <div className="text-right flex-shrink-0">
                  <p className="font-semibold text-gray-900 dark:text-white whitespace-nowrap">
                    {formatCurrency(account.balance)}
                  </p>
                  <p className="text-xs whitespace-nowrap">
                    <span className="text-green-600 dark:text-green-400">+{formatCurrency(account.income)}</span>
                    <span className="text-gray-400"> · </span>
                    <span className="text-red-500">-{formatCurrency(account.expenses)}</span>
                  </p>
                </div>

                <div className="flex items-center gap-1 ml-2 flex-shrink-0">
                  <button
                    onClick={() => definirComoPadrao(account.id)}
                    title={contaPadrao === account.id ? 'Esta é a conta padrão' : 'Definir como conta padrão'}
                    aria-label="Definir como conta padrão"
                    className={`p-1.5 rounded-lg transition-colors ${
                      contaPadrao === account.id
                        ? 'text-amber-500'
                        : 'text-gray-400 hover:text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-900/20'
                    }`}
                  >
                    <Icon name={contaPadrao === account.id ? 'badgeCheck' : 'check'} size={16} />
                  </button>
                  <button
                    onClick={() => { setEditing(account); setModalOpen(true); }}
                    title="Editar"
                    aria-label="Editar conta"
                    className="p-1.5 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 rounded-lg text-gray-400 hover:text-indigo-600 transition-colors"
                  >
                    <Icon name="edit" size={16} />
                  </button>
                  <button
                    onClick={() => setToDelete(account)}
                    title="Excluir"
                    aria-label="Excluir conta"
                    className="p-1.5 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg text-gray-400 hover:text-red-600 transition-colors"
                  >
                    <Icon name="trash" size={16} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </DataListPanel>

      <AccountFormModal isOpen={modalOpen} onClose={() => setModalOpen(false)} editing={editing} />

      <ConfirmDialog
        isOpen={!!toDelete}
        title="Excluir conta"
        message={toDelete ? `Excluir a conta "${toDelete.name}"? Esta ação não pode ser desfeita.` : ''}
        confirmLabel="Excluir"
        onConfirm={() => { if (toDelete) deleteAccount(toDelete.id); }}
        onClose={() => setToDelete(null)}
      />
    </OperationalPageLayout>
  );
};

// 🎨 [INÍCIO: PÁGINA - ACCOUNTS]
import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { Field, Input, MoneyInput, Select } from '../components/ui/Field.tsx';
import { Button } from '../components/ui/Button.tsx';
import { FormModal } from '../components/ui/FormModal.tsx';
import { ItemActionsMenu } from '../components/ui/ItemActionsMenu.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { ConfirmDialog } from '../components/ui/ConfirmDialog.tsx';
import { PageMetrics } from '../components/layout/PageMetrics.tsx';
import { OperationalPageLayout } from '../components/layout/OperationalPageLayout.tsx';
import { QuickEntryPanel } from '../components/layout/QuickEntryPanel.tsx';
import { DataListPanel } from '../components/layout/DataListPanel.tsx';
import { AccountFormModal } from '../components/forms/AccountFormModal.tsx';
import { divergenceInfo } from '../lib/divergence.ts';
import { loadProfile, saveProfile } from '../services/settings.ts';
import { getCurrentMonth, todayISO } from '../lib/format.ts';
import { totalByType } from '../lib/totals.ts';
import { saldoEmContasCorrentes } from '../lib/saldo.ts';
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
  const { accounts, transactions, addAccount, formatCurrency, deleteAccount, registrarSaldoInicial } = useApp();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Account | null>(null);
  const [toDelete, setToDelete] = useState<Account | null>(null);
  const [form, setForm] = useState({ name: '', institution: '', type: 'checking' as Account['type'] });
  const [errors, setErrors] = useState<Record<string, string>>({});

  /*
   * SALDO INICIAL (§Saldo): não é campo da conta — é uma RECEITA datada. O estado abaixo é do
   * formulário que registra esse lançamento.
   */
  // 🎨 [INÍCIO: PÁGINA - ACCOUNTS - SALDO INICIAL]
  const [saldoInicialOpen, setSaldoInicialOpen] = useState(false);
  const [saldoInicial, setSaldoInicial] = useState({ accountId: '', amount: '0,00', date: todayISO() });
  const [errosSaldoInicial, setErrosSaldoInicial] = useState<Record<string, string>>({});

  /**
   * Só as contas cujo saldo o APP calcula: numa conta do Open Finance quem manda é o banco
   * (`balanceSource === 'institution'`), então um lançamento aqui não moveria o saldo — seria
   * uma linha no extrato que não fecha. Melhor não oferecer.
   */
  const contasComSaldoDoApp = useMemo(
    () => accounts.filter((account) => account.balanceSource !== 'institution'),
    [accounts],
  );

  // Abre já com a primeira conta elegível escolhida (o usuário pode trocar).
  useEffect(() => {
    if (!saldoInicialOpen || saldoInicial.accountId) return;
    const primeira = contasComSaldoDoApp[0];
    if (primeira) setSaldoInicial((prev) => ({ ...prev, accountId: primeira.id }));
  }, [saldoInicialOpen, saldoInicial.accountId, contasComSaldoDoApp]);

  const handleRegistrarSaldoInicial = () => {
    const next: Record<string, string> = {};
    if (!saldoInicial.accountId) next.conta = 'Escolha a conta.';
    const valor = Number(saldoInicial.amount.replace(',', '.'));
    if (!Number.isFinite(valor) || valor === 0) next.valor = 'Informe o valor do saldo inicial.';
    setErrosSaldoInicial(next);
    if (Object.keys(next).length > 0) return;

    registrarSaldoInicial({ accountId: saldoInicial.accountId, amount: valor, date: saldoInicial.date });
    setSaldoInicialOpen(false);
    setSaldoInicial((prev) => ({ ...prev, amount: '0,00' }));
    setErrosSaldoInicial({});
  };
  // 🎨 [FIM: PÁGINA - ACCOUNTS - SALDO INICIAL]

  const accountStats = useMemo(() => {
    return accounts.map(account => {
      const monthTx = transactions.filter(t => t.accountId === account.id && t.date.startsWith(getCurrentMonth()));
      const income = totalByType(monthTx, 'income');
      const expenses = totalByType(monthTx, 'expense');
      return { ...account, income, expenses };
    });
  }, [accounts, transactions]);

  // Saldo = só as contas correntes: o dono do cálculo é src/lib/saldo.ts.
  const totalBalance = saldoEmContasCorrentes(accounts);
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
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    addAccount({
      name: form.name.trim(),
      institution: form.institution.trim(),
      type: form.type,
      color: '#6366f1',
      icon: 'wallet',
      currency: 'BRL',
    });
    setForm((prev) => ({ ...prev, name: '', institution: '' }));
    setErrors({});
  };

  return (
    <OperationalPageLayout
      title="Contas"
      description={`${accounts.length} contas • saldo em conta corrente ${formatCurrency(totalBalance)}`}
      mobileEntryLabel="Nova conta"
      aside={
        <QuickEntryPanel
          title="Nova Conta"
          onSubmit={handleCreate}
          submitLabel="Criar conta"
          footer={
            <div className="space-y-2">
              <p className="text-xs text-gray-400 dark:text-gray-500">
                Cor e ícone podem ser ajustados depois em <strong>Editar</strong>.
              </p>
              {/*
                O saldo inicial agora é um LANÇAMENTO (§Saldo), não um campo: fica ao lado do
                cadastro porque é a primeira coisa que a pessoa quer fazer depois de criar a conta.
              */}
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setSaldoInicialOpen(true)}
                disabled={contasComSaldoDoApp.length === 0}
                className="w-full"
              >
                <Icon name="wallet" size={14} /> Registrar saldo inicial
              </Button>
            </div>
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
        </QuickEntryPanel>
      }
    >
      <DataListPanel
        metrics={
          <PageMetrics
            items={[
              { label: 'Saldo em conta corrente', value: formatCurrency(totalBalance), tone: 'brand' },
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
                    <p className="font-medium text-gray-900 dark:text-white break-words">{account.name}</p>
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
                  {/* No celular a linha de entradas/saidas some: ao lado do nome, com `whitespace-nowrap`, ela espremia o nome a poucos caracteres (a "carteira principal" nem aparecia). */}`n                  <p className="text-xs whitespace-nowrap hidden sm:block">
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
                  <ItemActionsMenu
                    onEdit={() => { setEditing(account); setModalOpen(true); }}
                    onDelete={() => setToDelete(account)}
                    itemLabel="conta"
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </DataListPanel>

      <AccountFormModal isOpen={modalOpen} onClose={() => setModalOpen(false)} editing={editing} />

      {/*
        SALDO INICIAL como RECEITA (§Saldo): o valor entra no histórico (Receitas/Transações) e
        passa a compor o saldo da conta pelo caminho único de escrita — sem número digitado na
        conta para divergir da soma dos lançamentos.
      */}
      <FormModal
        isOpen={saldoInicialOpen}
        onClose={() => setSaldoInicialOpen(false)}
        title="Registrar saldo inicial"
        onSubmit={handleRegistrarSaldoInicial}
        submitLabel="Registrar saldo inicial"
      >
        <Field
          label="Conta"
          error={errosSaldoInicial.conta}
          hint="Entra como receita na categoria “Saldo inicial” e passa a compor o saldo."
        >
          <Select
            value={saldoInicial.accountId}
            onChange={(e) => setSaldoInicial((prev) => ({ ...prev, accountId: e.target.value }))}
            invalid={!!errosSaldoInicial.conta}
          >
            <option value="">Selecione...</option>
            {contasComSaldoDoApp.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name} - {account.institution}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Valor (R$)" error={errosSaldoInicial.valor} hint="Pode ser negativo (cheque especial).">
            <MoneyInput
              value={saldoInicial.amount}
              onChange={(valor) => setSaldoInicial((prev) => ({ ...prev, amount: valor }))}
              invalid={!!errosSaldoInicial.valor}
              permitirNegativo
            />
          </Field>
          <Field label="Data">
            <Input
              type="date"
              value={saldoInicial.date}
              onChange={(e) => setSaldoInicial((prev) => ({ ...prev, date: e.target.value }))}
            />
          </Field>
        </div>
      </FormModal>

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
// 🎨 [FIM: PÁGINA - ACCOUNTS]

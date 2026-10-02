// 🎨 [INÍCIO: PÁGINA - ACCOUNTS]
import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useApp } from '../context/AppContext.tsx';
import { Field, Input, MoneyInput, Select } from '../components/ui/Field.tsx';
import { Button } from '../components/ui/Button.tsx';
import { FormModal } from '../components/ui/FormModal.tsx';
import { ItemActionsMenu } from '../components/ui/ItemActionsMenu.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { ConfirmDialog } from '../components/ui/ConfirmDialog.tsx';
import { MiniStat } from '../components/ui/MiniStat.tsx';
import { PageMetrics } from '../components/layout/PageMetrics.tsx';
import { OperationalPageLayout } from '../components/layout/OperationalPageLayout.tsx';
import { QuickEntryPanel } from '../components/layout/QuickEntryPanel.tsx';
import { DataListPanel } from '../components/layout/DataListPanel.tsx';
import { ListFilterBar } from '../components/layout/ListFilterBar.tsx';
import { AccountFormModal } from '../components/forms/AccountFormModal.tsx';
import { TransferModal } from '../components/forms/TransferModal.tsx';
import type { SegmentedOption } from '../components/ui/SegmentedControl.tsx';
import { divergenceInfo } from '../lib/divergence.ts';
import { loadProfile, saveProfile } from '../services/settings.ts';
import { formatDate, formatMonthLabel, getCurrentMonth, monthsFromDates, todayISO } from '../lib/format.ts';
import { downloadText, toCsv } from '../lib/download.ts';
import { isPaid, totalByType } from '../lib/totals.ts';
import { movimentoDaConta } from '../lib/accountMovement.ts';
import { pertenceAConta } from '../lib/transactionAccount.ts';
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

  /*
   * FILTROS (mesmo padrão de Despesas/Receitas): mês + tipo + busca. O MÊS escolhido manda no
   * movimento de cada conta — as entradas/saídas saem SEMPRE dos lançamentos (§61, lastro), nunca de
   * um número digitado. O saldo acumulado continua vindo do servidor (`saldoEmContasCorrentes`).
   */
  // 🎨 [INÍCIO: PÁGINA - ACCOUNTS - FILTROS]
  const [selectedMonth, setSelectedMonth] = useState('');
  const [search, setSearch] = useState('');
  const [typeTab, setTypeTab] = useState<'all' | Account['type']>('all');

  /** Conta com o painel de movimentações aberto — um por vez, como em Relatórios. */
  const [expandedId, setExpandedId] = useState<string | null>(null);
  /** Atalho de transferência (aberto pelo cabeçalho ou pela linha da conta). */
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferOrigem, setTransferOrigem] = useState('');
  const reduceMotion = useReducedMotion();

  const alternarMovimentacoes = (accountId: string) =>
    setExpandedId((prev) => (prev === accountId ? null : accountId));

  const abrirTransferencia = (accountId: string) => {
    setTransferOrigem(accountId);
    setTransferOpen(true);
  };

  /** Revelação do painel de movimentações — mesmo sweep da esquerda para a direita dos Relatórios. */
  const animacaoPainel = reduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : {
        initial: { clipPath: 'inset(0 100% 0 0)', opacity: 0 },
        animate: { clipPath: 'inset(0 0% 0 0)', opacity: 1 },
        exit: { clipPath: 'inset(0 100% 0 0)', opacity: 0 },
      };

  /** Meses presentes nos lançamentos — a fonte do filtro (como em Despesas/Receitas). */
  const months = useMemo(() => monthsFromDates(transactions.map((t) => t.date)), [transactions]);
  const month = months.includes(selectedMonth) ? selectedMonth : months[0] ?? getCurrentMonth();

  /** Todos os lançamentos do mês — base do movimento de CADA conta e do extrato dela. */
  const monthTransactions = useMemo(
    () => transactions.filter((t) => t.date.startsWith(month)),
    [transactions, month],
  );

  /**
   * Movimento de CADA conta no mês selecionado, somado dos lançamentos:
   * - `income`/`expenses` — o RESULTADO do contrato (§3, por conta) que a linha já mostrava;
   * - `movimento` — o CAIXA da conta (`movimentoDaConta`), que inclui as TRANSFERÊNCIAS nas DUAS
   *   pontas: é o que faz a tela refletir uma transferência em cada conta envolvida;
   * - `lancamentos` — o extrato da conta no mês (as duas pontas, `pertenceAConta`), para o lastro.
   * O cálculo tem dono único (`totalByType`/`movimentoDaConta`) — a tela só exibe.
   */
  const accountStats = useMemo(
    () =>
      accounts.map((account) => {
        const daConta = monthTransactions.filter((t) => t.accountId === account.id);
        const income = totalByType(daConta, 'income');
        const expenses = totalByType(daConta, 'expense');
        const movimento = movimentoDaConta(account.id, monthTransactions);
        const lancamentos = monthTransactions
          .filter((t) => pertenceAConta(t, account.id))
          .sort((a, b) => b.date.localeCompare(a.date));
        return { ...account, income, expenses, movimento, lancamentos };
      }),
    [accounts, monthTransactions],
  );

  /** Contas que passam nos filtros de TIPO (abas) e de BUSCA (nome/instituição). */
  const visiveis = useMemo(() => {
    const term = search.trim().toLowerCase();
    return accountStats.filter((account) => {
      const casaTipo = typeTab === 'all' || account.type === typeTab;
      const casaBusca =
        !term ||
        account.name.toLowerCase().includes(term) ||
        account.institution.toLowerCase().includes(term);
      return casaTipo && casaBusca;
    });
  }, [accountStats, typeTab, search]);

  /** Abas por TIPO de conta — `Todas` + um rótulo por tipo (mesma nomenclatura do formulário). */
  const typeOptions: SegmentedOption<'all' | Account['type']>[] = [
    { value: 'all', label: 'Todas' },
    ...(Object.keys(ACCOUNT_TYPE_LABEL) as Account['type'][]).map((type) => ({
      value: type,
      label: ACCOUNT_TYPE_LABEL[type],
    })),
  ];

  /** Exporta as contas VISÍVEIS com o movimento do mês (CSV, padrão pt-BR). */
  const handleExport = () => {
    const rows: (string | number)[][] = [
      [
        'Conta', 'Instituição', 'Tipo', 'Saldo',
        `Entradas ${month}`, `Saídas ${month}`,
        `Transf. recebidas ${month}`, `Transf. enviadas ${month}`, 'Movimento do mês',
      ],
    ];
    visiveis.forEach((account) => {
      const { entradas, saidas, transferenciasEntrou, transferenciasSaiu, movimento } = account.movimento;
      rows.push([
        account.name,
        account.institution,
        ACCOUNT_TYPE_LABEL[account.type],
        account.balance,
        entradas,
        saidas,
        transferenciasEntrou,
        transferenciasSaiu,
        movimento,
      ]);
    });
    downloadText(`contas-${month}.csv`, toCsv(rows), 'text/csv;charset=utf-8');
  };
  // 🎨 [FIM: PÁGINA - ACCOUNTS - FILTROS]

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
      actions={
        <Button
          variant="secondary"
          size="sm"
          className="w-full sm:w-auto"
          onClick={() => abrirTransferencia('')}
          disabled={contasComSaldoDoApp.length < 2}
        >
          <Icon name="switch" size={14} /> Transferir
        </Button>
      }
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
              { label: 'Entradas do mês', value: formatCurrency(monthIncome), tone: 'positive', hint: formatMonthLabel(month) },
              { label: 'Saídas do mês', value: formatCurrency(monthExpenses), tone: 'negative', hint: formatMonthLabel(month) },
              { label: 'Contas', value: String(accounts.length) },
            ]}
          />
        }
        filters={
          <ListFilterBar
            summary={
              <>
                {visiveis.length} conta{visiveis.length === 1 ? '' : 's'} em {formatMonthLabel(month)}
                {visiveis.length !== accounts.length ? ` • ${accounts.length} no total` : ''}
              </>
            }
            tabs={{ options: typeOptions, value: typeTab, onChange: setTypeTab, ariaLabel: 'Tipo de conta' }}
            month={{ options: months, value: month, onChange: setSelectedMonth, formatLabel: formatMonthLabel }}
            search={{ value: search, onChange: setSearch, placeholder: 'Buscar conta...' }}
            onExport={handleExport}
            exportDisabled={visiveis.length === 0}
          />
        }
      >
        {accounts.length === 0 ? (
          <EmptyState
            icon="landmark"
            title="Nenhuma conta cadastrada"
            description="Use o formulário ao lado para criar a primeira conta."
          />
        ) : visiveis.length === 0 ? (
          <EmptyState
            icon="search"
            title="Nenhuma conta encontrada"
            description="Ajuste a busca, o tipo ou selecione outro mês."
          />
        ) : (
          <div className="space-y-3">
            {visiveis.map(account => {
              const aberto = expandedId === account.id;
              const painelId = `movimentacoes-${account.id}`;
              const { entradas, saidas, transferenciasEntrou, transferenciasSaiu, movimento } = account.movimento;
              return (
              <div
                key={account.id}
                className={`rounded-xl bg-gray-50 dark:bg-gray-700/50 overflow-hidden ${aberto ? 'ring-2 ring-indigo-500/60' : ''}`}
              >
                <div className="flex items-center justify-between gap-3 p-3">
                  {/*
                    Clicar na conta abre o painel de movimentações logo abaixo (mesmo conceito dos
                    cards de Relatórios). O bloco tem BOTÃO próprio em vez de um clique no container:
                    a linha já tem outros botões (conta padrão, transferir, ⋮) e aninhar botão em
                    botão é HTML inválido.
                  */}
                  <button
                    type="button"
                    onClick={() => alternarMovimentacoes(account.id)}
                    aria-expanded={aberto}
                    aria-controls={painelId}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left rounded-inner focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  >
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
                  </button>

                <div className="text-right flex-shrink-0">
                  <p className="font-semibold text-gray-900 dark:text-white whitespace-nowrap">
                    {formatCurrency(account.balance)}
                  </p>
                  {/* No celular a linha de entradas/saidas some: ao lado do nome, com `whitespace-nowrap`, ela espremia o nome a poucos caracteres (a "carteira principal" nem aparecia). */}
                  <p className="text-xs whitespace-nowrap hidden sm:block">
                    <span className="text-green-600 dark:text-green-400">+{formatCurrency(account.income)}</span>
                    <span className="text-gray-400"> · </span>
                    <span className="text-red-500">-{formatCurrency(account.expenses)}</span>
                  </p>
                  {(transferenciasEntrou > 0 || transferenciasSaiu > 0) && (
                    <p className="text-xs whitespace-nowrap hidden sm:block text-indigo-600 dark:text-indigo-300">
                      <Icon name="switch" size={11} className="inline -mt-0.5" />{' '}
                      {transferenciasEntrou > 0 && <>+{formatCurrency(transferenciasEntrou)}</>}
                      {transferenciasEntrou > 0 && transferenciasSaiu > 0 && <span className="text-gray-400"> · </span>}
                      {transferenciasSaiu > 0 && <>-{formatCurrency(transferenciasSaiu)}</>}
                    </p>
                  )}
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
                    expandOnHover
                    iconActions={[
                      {
                        label: `Transferir de ${account.name}`,
                        icon: 'switch',
                        onClick: () => abrirTransferencia(account.id),
                      },
                      {
                        label: aberto
                          ? `Recolher movimentações de ${account.name}`
                          : `Ver movimentações de ${account.name}`,
                        icon: aberto ? 'chevronUp' : 'chevronDown',
                        onClick: () => alternarMovimentacoes(account.id),
                      },
                    ]}
                  />
                </div>
                </div>

                {/* PAINEL de movimentações — mesmo formato dos cards de Relatórios. */}
                <AnimatePresence initial={false}>
                  {aberto && (
                    <motion.div
                      id={painelId}
                      {...animacaoPainel}
                      transition={{ duration: 0.45, ease: 'easeOut' }}
                      className="border-t border-gray-200/80 dark:border-gray-700/70 p-3"
                    >
                      <div className="flex justify-end -mt-1 mb-2">
                        <button
                          type="button"
                          onClick={() => setExpandedId(null)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium text-gray-500 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-colors"
                        >
                          Recolher <Icon name="chevronUp" size={15} />
                        </button>
                      </div>

                      <p className="text-xs text-gray-400 dark:text-gray-500 mb-3">
                        {account.institution} • {ACCOUNT_TYPE_LABEL[account.type]} · {formatMonthLabel(month)} ·{' '}
                        {account.lancamentos.length} lançamento{account.lancamentos.length === 1 ? '' : 's'}
                      </p>

                      <p className="text-sm font-semibold text-gray-900 dark:text-white">Movimentação do mês</p>
                      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-2">
                        <MiniStat label="Entradas (caixa)" value={formatCurrency(entradas)} tone="positive" />
                        <MiniStat label="Saídas (caixa)" value={formatCurrency(saidas)} tone="negative" />
                        <MiniStat label="Transferências recebidas" value={formatCurrency(transferenciasEntrou)} tone="positive" />
                        <MiniStat label="Transferências enviadas" value={formatCurrency(transferenciasSaiu)} tone="negative" />
                      </div>
                      <p className="text-xs text-gray-400 dark:text-gray-500 mt-2">
                        Movimento do mês: <span className="font-medium">{formatCurrency(movimento)}</span> · Saldo da conta:{' '}
                        <span className="font-medium">{formatCurrency(account.balance)}</span>
                      </p>

                      {/* EXTRATO DA CONTA */}
                      {account.lancamentos.length === 0 ? (
                        <EmptyState
                          icon="switch"
                          title="Sem lançamentos no mês"
                          description={`Nenhuma entrada, saída ou transferência nesta conta em ${formatMonthLabel(month)}.`}
                        />
                      ) : (
                        <div className="mt-3 max-h-[60vh] overflow-auto">
                          <table className="w-full">
                            <thead className="sticky top-0 bg-gray-50 dark:bg-gray-700/50">
                              <tr>
                                <th className="text-left px-3 py-2 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">Data</th>
                                <th className="text-left px-3 py-2 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">Descrição</th>
                                <th className="text-left px-3 py-2 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase hidden sm:table-cell">Tipo</th>
                                <th className="text-right px-3 py-2 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">Valor</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100 dark:divide-gray-700/50">
                              {account.lancamentos.map((t) => (
                                <tr key={t.id}>
                                  <td className="px-3 py-2 text-sm text-gray-600 dark:text-gray-300 whitespace-nowrap">{formatDate(t.date)}</td>
                                  <td className="px-3 py-2 text-sm text-gray-900 dark:text-white break-words">
                                    {t.description}
                                    {(!isPaid(t) || t.cardId) && (
                                      <span className="block text-xs font-normal text-gray-400 dark:text-gray-500">
                                        {t.cardId ? 'Compra no cartão — não move a conta' : 'Não pago — não move a conta'}
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-3 py-2 text-sm text-gray-600 dark:text-gray-300 hidden sm:table-cell">
                                    {t.type === 'income' ? 'Entrada' : t.type === 'transfer' ? 'Transferência' : 'Saída'}
                                  </td>
                                  <td
                                    className={`px-3 py-2 text-sm text-right tabular-nums whitespace-nowrap ${
                                      t.type === 'income'
                                        ? 'text-green-600'
                                        : t.type === 'transfer'
                                          ? 'text-indigo-600 dark:text-indigo-300'
                                          : 'text-red-500'
                                    }`}
                                  >
                                    {t.type === 'income' ? '+' : t.type === 'transfer' ? '⇄' : '-'} {formatCurrency(t.amount)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
              );
            })}
          </div>
        )}
      </DataListPanel>

      <AccountFormModal isOpen={modalOpen} onClose={() => setModalOpen(false)} editing={editing} />

      {/* Atalho de TRANSFERÊNCIA: cria o lançamento `transfer` pelo caminho único de escrita. */}
      <TransferModal isOpen={transferOpen} onClose={() => setTransferOpen(false)} origemId={transferOrigem} />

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

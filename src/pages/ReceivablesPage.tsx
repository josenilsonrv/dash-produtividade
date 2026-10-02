// 🎨 [INÍCIO: PÁGINA - RECEIVABLES]
import { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { ConfirmDialog } from '../components/ui/ConfirmDialog.tsx';
import { ItemActionsMenu } from '../components/ui/ItemActionsMenu.tsx';
import { ReceivableFormModal } from '../components/forms/ReceivableFormModal.tsx';
import { OperationalPageLayout } from '../components/layout/OperationalPageLayout.tsx';
import { DataListPanel } from '../components/layout/DataListPanel.tsx';
import { PageMetrics } from '../components/layout/PageMetrics.tsx';
import { Icon } from '../lib/icons.tsx';
import { todayISO } from '../lib/format.ts';
import { generateId } from '../lib/id.ts';
import { contaPadrao } from '../services/settings.ts';
import { useConsultaFatiada } from '../services/queries.ts';
import type { Receivable, Transaction } from '../types/index.ts';

// 🎨 [INÍCIO: PÁGINA - RECEIVABLES - EFFECTIVE STATUS]
type EffectiveStatus = 'open' | 'received' | 'overdue' | 'cancelled';

const statusLabel: Record<EffectiveStatus, string> = {
  open: 'Em aberto',
  received: 'Recebido',
  overdue: 'Atrasado',
  cancelled: 'Cancelado',
};

const statusBadge: Record<EffectiveStatus, string> = {
  received: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400',
  overdue: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400',
  cancelled: 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300',
  open: 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400',
};

/** Contas a Receber: carteira de recebíveis do workspace ativo (padrão compacto). */
// 🎨 [FIM: PÁGINA - RECEIVABLES - EFFECTIVE STATUS]
// 🎨 [INÍCIO: PÁGINA - RECEIVABLES - RECEIVABLES PAGE]
export const ReceivablesPage: React.FC = () => {
  const {
    clients, receivables, accounts, categories,
    addTransaction, updateReceivable, deleteReceivable, formatCurrency, formatDate, pushToast,
  } = useApp();

  const [statusFilter, setStatusFilter] = useState<'' | EffectiveStatus>('');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Receivable | null>(null);
  const [toDelete, setToDelete] = useState<Receivable | null>(null);
  // 🎨 [INÍCIO: PÁGINA - RECEIVABLES - JANELA DO CELULAR]
  /*
   * Controla a janela do celular (`mobileEntryLabel`). Sem isto o layout usa o estado INTERNO e a
   * janela continuava aberta depois de salvar — o usuário cadastrava e ficava preso na modal.
   */
  const [entradaAberta, setEntradaAberta] = useState(false);
  // 🎨 [FIM: PÁGINA - RECEIVABLES - JANELA DO CELULAR]

  // 🎨 [INÍCIO: PÁGINA - RECEIVABLES - PAINEL DO CADASTRO]
  /*
   * O formulário do recebível (criar E editar) vive no PAINEL ao lado (`ReceivableFormModal` em modo
   * `panel`): não há mais modal do cadastro da própria seção. `versaoDoCadastro` REMONTA o painel a
   * cada save/cancelar — é o que devolve o formulário ao estado limpo, já que os campos pertencem ao
   * componente, não à página.
   */
  const [versaoDoCadastro, setVersaoDoCadastro] = useState(0);

  /** Fecha a janela do celular, encerra a edição e devolve o painel ao formulário limpo. */
  const fecharCadastro = () => {
    setEditing(null);
    // 🎨 [INÍCIO: PÁGINA - RECEIVABLES - FECHAMENTO DA JANELA]
    setEntradaAberta(false);
    // 🎨 [FIM: PÁGINA - RECEIVABLES - FECHAMENTO DA JANELA]
    setVersaoDoCadastro((v) => v + 1);
  };
  // 🎨 [FIM: PÁGINA - RECEIVABLES - PAINEL DO CADASTRO]

  const today = todayISO();

  /*
   * FATIA do DIA (§T3 / `services/queries.ts`): a tela NÃO precisa da coleção de transações INTEIRA.
   * O único uso de `transactions` aqui é a idempotência do recebimento (`externalId` `recv:<id>`), e
   * o lançamento criado nasce com a data de HOJE — então basta a fatia de hoje, não o histórico.
   */
  // 🎨 [INÍCIO: PÁGINA - RECEIVABLES - FATIA DO DIA]
  const { dados: doDiaServidor } = useConsultaFatiada<Transaction[]>('transactions', {
    from: today,
    to: today,
  });
  // 🎨 [FIM: PÁGINA - RECEIVABLES - FATIA DO DIA]

  const withStatus = useMemo(
    () =>
      receivables.map((r) => ({
        receivable: r,
        status: (r.status === 'open' && r.dueDate < today ? 'overdue' : r.status) as EffectiveStatus,
        client: clients.find((c) => c.id === r.clientId),
      })),
    [receivables, clients, today],
  );

  const filtered = useMemo(
    () =>
      withStatus
        .filter((row) => (statusFilter ? row.status === statusFilter : true))
        .filter((row) => {
          const q = search.trim().toLowerCase();
          if (!q) return true;
          return row.receivable.description.toLowerCase().includes(q) || (row.client?.name.toLowerCase().includes(q) ?? false);
        })
        .sort((a, b) => a.receivable.dueDate.localeCompare(b.receivable.dueDate)),
    [withStatus, statusFilter, search],
  );

  const sum = (status: EffectiveStatus) =>
    withStatus.filter((row) => row.status === status).reduce((s, row) => s + row.receivable.amount, 0);

  /**
   * Recebimento de uma conta a receber (§49): além de mudar o status, **lança a receita no
   * fluxo** — sem isso o recebível ficava "recebido" e o extrato, as receitas, o DRE e o
   * saldo não sabiam de nada.
   *
   * O `externalId` `recv:<id>` é a chave de idempotência: marcar duas vezes não duplica.
   */
  const receber = (receivable: Receivable) => {
    const externalId = `recv:${receivable.id}`;
    const contaId = contaPadrao(accounts);

    if (!contaId) {
      pushToast('Crie uma conta antes de marcar como recebido.', 'error');
      return;
    }

    if (!(doDiaServidor ?? []).some((t) => t.externalId === externalId)) {
      const categoria = categories.find((c) => c.type === 'income');
      const lancamento: Transaction = {
        id: generateId(),
        type: 'income',
        description: receivable.description,
        amount: receivable.amount,
        date: today,
        categoryId: categoria?.id ?? '',
        // §M9/D1: a categoria vem da ação de SISTEMA (Contas a receber) — não reclassifica.
        categorySource: 'system',
        accountId: contaId,
        status: 'paid',
        tags: ['recebível'],
        isFixed: false,
        externalId,
        source: 'receivable',
      };
      addTransaction(lancamento);
    }

    updateReceivable({ ...receivable, status: 'received' });
    pushToast('Recebimento lançado no extrato.', 'success');
  };

  const inputClass =
    'px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-indigo-500 outline-none';

  return (
    <OperationalPageLayout
      title="Contas a Receber"
      description={`${receivables.length} recebíveis • ${clients.length} clientes`}
      mobileEntryLabel={editing ? 'Editar recebível' : 'Novo recebível'}
      mobileEntryOpen={editing ? true : entradaAberta}
      onMobileEntryOpenChange={(aberto) => {
        setEntradaAberta(aberto);
        if (!aberto) { setEditing(null); setVersaoDoCadastro((v) => v + 1); }
      }}
      aside={
        /*
         * Cadastro da seção AO LADO (padrão de Despesas): o MESMO formulário cria e edita — o modal
         * deixou de existir. `key` remonta o painel a cada save/cancelar para limpar os campos.
         */
        <ReceivableFormModal
          key={versaoDoCadastro}
          variant="panel"
          isOpen
          onClose={fecharCadastro}
          editing={editing}
        />
      }
    >
      <DataListPanel
        metrics={
          <PageMetrics
            items={[
              { label: 'A receber', value: formatCurrency(sum('open')), tone: 'brand' },
              { label: 'Vencido', value: formatCurrency(sum('overdue')), tone: sum('overdue') > 0 ? 'negative' : 'default' },
              { label: 'Recebido', value: formatCurrency(sum('received')), tone: 'positive' },
              { label: 'Carteira', value: formatCurrency(withStatus.reduce((s, row) => s + row.receivable.amount, 0)) },
            ]}
          />
        }
        filters={
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as '' | EffectiveStatus)}
              className={inputClass}
              aria-label="Filtrar por status"
            >
              <option value="">Todos os status</option>
              <option value="open">Em aberto</option>
              <option value="overdue">Atrasado</option>
              <option value="received">Recebido</option>
              <option value="cancelled">Cancelado</option>
            </select>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por cliente ou descrição..."
              className={`${inputClass} w-full sm:w-64`}
            />
          </div>
        }
      >
        {filtered.length === 0 ? (
          <EmptyState
            icon="dollar"
            title={receivables.length === 0 ? 'Nenhum recebível cadastrado' : 'Nenhum recebível encontrado'}
            description={
              receivables.length === 0
                ? 'Use o formulário ao lado para registrar valores a receber dos seus clientes.'
                : 'Ajuste o filtro de status ou a busca.'
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-gray-200 dark:border-gray-700">
                  <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Cliente</th>
                  <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Descrição</th>
                  <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase hidden sm:table-cell">Vencimento</th>
                  <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Status</th>
                  <th className="text-right px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Valor</th>
                  <th className="text-right px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Ações</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(({ receivable: r, status, client }) => (
                  <tr key={r.id} className="border-b border-gray-100 dark:border-gray-700/50 hover:bg-gray-50 dark:hover:bg-gray-700/30">
                    <td className="px-4 py-3 text-sm text-gray-900 dark:text-white">{client?.name ?? 'Cliente removido'}</td>
                    <td className="px-4 py-3 text-sm text-gray-600 dark:text-gray-300">{r.description}</td>
                    <td className="px-4 py-3 text-sm text-gray-500 whitespace-nowrap hidden sm:table-cell">{formatDate(r.dueDate)}</td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-1 text-xs rounded-full font-medium ${statusBadge[status]}`}>{statusLabel[status]}</span>
                    </td>
                    <td className="px-4 py-3 text-sm font-semibold text-gray-900 dark:text-white text-right whitespace-nowrap">{formatCurrency(r.amount)}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        {status !== 'received' && (
                          <button
                            onClick={() => receber(r)}
                            title="Marcar como recebido (lança a receita)"
                            aria-label="Marcar como recebido"
                            className="p-1.5 hover:bg-green-50 dark:hover:bg-green-900/20 rounded-lg text-gray-400 hover:text-green-600 transition-colors"
                          >
                            <Icon name="check" size={16} />
                          </button>
                        )}
                        <ItemActionsMenu
                          onEdit={() => setEditing(r)}
                          onDelete={() => setToDelete(r)}
                          itemLabel="recebível"
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DataListPanel>

      <ConfirmDialog
        isOpen={!!toDelete}
        title="Excluir recebível"
        message={toDelete ? `Excluir "${toDelete.description}"? Esta ação não pode ser desfeita.` : ''}
        confirmLabel="Excluir"
        onConfirm={() => { if (toDelete) deleteReceivable(toDelete.id); }}
        onClose={() => setToDelete(null)}
      />
    </OperationalPageLayout>
  );
};
// 🎨 [FIM: PÁGINA - RECEIVABLES - RECEIVABLES PAGE]

// 🎨 [FIM: PÁGINA - RECEIVABLES]

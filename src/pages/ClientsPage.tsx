// 🎨 [INÍCIO: PÁGINA - CLIENTS]
import { useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { Button } from '../components/ui/Button.tsx';
import { Card } from '../components/ui/Card.tsx';
import { ConfirmDialog } from '../components/ui/ConfirmDialog.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { ItemActionsMenu } from '../components/ui/ItemActionsMenu.tsx';
import { PageMetrics } from '../components/layout/PageMetrics.tsx';
import { OperationalPageLayout } from '../components/layout/OperationalPageLayout.tsx';
import { DataListPanel } from '../components/layout/DataListPanel.tsx';
import { ClientFormModal } from '../components/forms/ClientFormModal.tsx';
import { ReceivableFormModal } from '../components/forms/ReceivableFormModal.tsx';
import { formatDate } from '../lib/format.ts';
import { Icon } from '../lib/icons.tsx';
import type { Client, Receivable } from '../types/index.ts';

/** Clientes (Empresa) + carteira de recebíveis, com cadastro rápido e indicadores da carteira. */
export const ClientsPage: React.FC = () => {
  const { clients, receivables, formatCurrency, deleteClient, updateReceivable, deleteReceivable } = useApp();
  const [editingClient, setEditingClient] = useState<Client | null>(null);
  const [clientToDelete, setClientToDelete] = useState<Client | null>(null);
  const [recModal, setRecModal] = useState(false);
  const [editingRec, setEditingRec] = useState<Receivable | null>(null);
  const [recToDelete, setRecToDelete] = useState<Receivable | null>(null);
  // 🎨 [INÍCIO: PÁGINA - CLIENTS - JANELA DO CELULAR]
  /*
   * Controla a janela do celular (`mobileEntryLabel`). Sem isto o layout usa o estado INTERNO e a
   * janela continuava aberta depois de salvar — o usuário cadastrava e ficava preso na modal.
   */
  const [entradaAberta, setEntradaAberta] = useState(false);
  // 🎨 [FIM: PÁGINA - CLIENTS - JANELA DO CELULAR]

  // 🎨 [INÍCIO: PÁGINA - CLIENTS - PAINEL DO CADASTRO]
  /*
   * O formulário do cliente (criar E editar) vive no PAINEL ao lado (`ClientFormModal` em modo
   * `panel`): não há mais modal do cadastro da própria seção. `versaoDoCadastro` REMONTA o painel a
   * cada save/cancelar — é o que devolve o formulário ao estado limpo, já que os campos pertencem ao
   * componente, não à página.
   */
  const [versaoDoCadastro, setVersaoDoCadastro] = useState(0);

  /** Fecha a janela do celular, encerra a edição e devolve o painel ao formulário limpo. */
  const fecharCadastro = () => {
    setEditingClient(null);
    // 🎨 [INÍCIO: PÁGINA - CLIENTS - FECHAMENTO DA JANELA]
    setEntradaAberta(false);
    // 🎨 [FIM: PÁGINA - CLIENTS - FECHAMENTO DA JANELA]
    setVersaoDoCadastro((v) => v + 1);
  };
  // 🎨 [FIM: PÁGINA - CLIENTS - PAINEL DO CADASTRO]

  // Indicadores da carteira (derivados, nunca digitados).
  const pendingTotal = receivables.filter((r) => r.status === 'open').reduce((s, r) => s + r.amount, 0);
  const receivedTotal = receivables.filter((r) => r.status === 'received').reduce((s, r) => s + r.amount, 0);

  return (
    <OperationalPageLayout
      title="Clientes"
      description={`${clients.length} clientes cadastrados`}
      mobileEntryLabel={editingClient ? 'Editar cliente' : 'Novo cliente'}
      mobileEntryOpen={editingClient ? true : entradaAberta}
      onMobileEntryOpenChange={(aberto) => {
        setEntradaAberta(aberto);
        if (!aberto) { setEditingClient(null); setVersaoDoCadastro((v) => v + 1); }
      }}
      aside={
        /*
         * Cadastro da seção AO LADO (padrão de Despesas): o MESMO formulário cria e edita — o modal
         * deixou de existir. `key` remonta o painel a cada save/cancelar para limpar os campos.
         */
        <ClientFormModal
          key={versaoDoCadastro}
          variant="panel"
          isOpen
          onClose={fecharCadastro}
          editing={editingClient}
        />
      }
    >
      <DataListPanel
        metrics={
          <PageMetrics
            items={[
              { label: 'Clientes', value: String(clients.length) },
              { label: 'A receber', value: formatCurrency(pendingTotal), tone: 'brand' },
              { label: 'Recebido', value: formatCurrency(receivedTotal), tone: 'positive' },
              {
                label: 'Carteira',
                value: formatCurrency(pendingTotal + receivedTotal),
              },
            ]}
          />
        }
      >
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {clients.map(client => {
          const clientReceivables = receivables.filter(r => r.clientId === client.id);
          const totalPending = clientReceivables.filter(r => r.status === 'open').reduce((s, r) => s + r.amount, 0);
          return (
            <Card key={client.id} className="p-5">
              <div className="flex items-start justify-between mb-3">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-full bg-indigo-100 dark:bg-indigo-900/30 flex items-center justify-center text-lg font-bold text-indigo-600">
                    {client.name.charAt(0)}
                  </div>
                  <div>
                    <p className="font-semibold text-gray-900 dark:text-white">{client.name}</p>
                    <p className="text-xs text-gray-500">{client.type === 'pj' ? 'Pessoa Jurídica' : 'Pessoa Física'}</p>
                  </div>
                </div>
                <ItemActionsMenu
                  onEdit={() => setEditingClient(client)}
                  onDelete={() => setClientToDelete(client)}
                  itemLabel="cliente"
                />
              </div>
              <div className="space-y-1 text-sm">
                <p className="text-gray-600 dark:text-gray-300"><Icon name="mail" size={14} className="inline -mt-0.5" /> {client.email}</p>
                <p className="text-gray-600 dark:text-gray-300"><Icon name="phone" size={14} className="inline -mt-0.5" /> {client.phone}</p>
                {client.document && <p className="text-gray-600 dark:text-gray-300"><Icon name="list" size={14} className="inline -mt-0.5" /> {client.document}</p>}
              </div>
              {totalPending > 0 && (
                <div className="mt-3 pt-3 border-t border-gray-100 dark:border-gray-700">
                  <p className="text-xs text-gray-500">A receber</p>
                  <p className="text-lg font-bold text-green-600">{formatCurrency(totalPending)}</p>
                </div>
              )}
            </Card>
          );
        })}
      </div>

      {/* Recebíveis do cliente */}
      <div className="mt-6 pt-4 border-t border-gray-200/80 dark:border-gray-700/70">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white">Recebíveis</h3>
          <Button size="sm" onClick={() => { setEditingRec(null); setRecModal(true); }}>
            <Icon name="add" size={14} /> Novo Recebível
          </Button>
        </div>

        {receivables.length === 0 ? (
          <EmptyState icon="dollar" title="Nenhum recebível" description="Cadastre valores a receber dos seus clientes." />
        ) : (
          <div className="space-y-2">
            {receivables.map(r => {
              const client = clients.find(c => c.id === r.clientId);
              return (
                <div key={r.id} className="flex items-center justify-between gap-3 p-3 rounded-xl bg-gray-50 dark:bg-gray-700/50">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{r.description}</p>
                    <p className="text-xs text-gray-500">{client?.name ?? 'Cliente removido'} • vence {formatDate(r.dueDate)}</p>
                  </div>
                  <div className="flex items-center gap-3 flex-shrink-0">
                    <span className={`px-2 py-1 text-xs rounded-full font-medium ${
                      r.status === 'received' ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
                      : r.status === 'overdue' ? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'
                      : r.status === 'cancelled' ? 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300'
                      : 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400'
                    }`}>
                      {r.status === 'received' ? 'Recebido' : r.status === 'overdue' ? 'Atrasado' : r.status === 'cancelled' ? 'Cancelado' : 'Em aberto'}
                    </span>
                    <span className="text-sm font-semibold text-gray-900 dark:text-white">{formatCurrency(r.amount)}</span>
                    <div className="flex items-center gap-1">
                      {r.status !== 'received' && (
                        <button onClick={() => updateReceivable({ ...r, status: 'received' })} title="Marcar como recebido" aria-label="Marcar como recebido" className="p-1.5 hover:bg-green-50 dark:hover:bg-green-900/20 rounded-lg text-gray-400 hover:text-green-600 transition-colors">
                          <Icon name="check" size={16} />
                        </button>
                      )}
                      <ItemActionsMenu
                        onEdit={() => { setEditingRec(r); setRecModal(true); }}
                        onDelete={() => setRecToDelete(r)}
                        itemLabel="recebível"
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      </DataListPanel>

      <ReceivableFormModal isOpen={recModal} onClose={() => setRecModal(false)} editing={editingRec} />

      <ConfirmDialog
        isOpen={!!clientToDelete}
        title="Excluir cliente"
        message={clientToDelete ? `Excluir o cliente "${clientToDelete.name}"? Esta ação não pode ser desfeita.` : ''}
        confirmLabel="Excluir"
        onConfirm={() => { if (clientToDelete) deleteClient(clientToDelete.id); }}
        onClose={() => setClientToDelete(null)}
      />

      <ConfirmDialog
        isOpen={!!recToDelete}
        title="Excluir recebível"
        message={recToDelete ? `Excluir o recebível "${recToDelete.description}"?` : ''}
        confirmLabel="Excluir"
        onConfirm={() => { if (recToDelete) deleteReceivable(recToDelete.id); }}
        onClose={() => setRecToDelete(null)}
      />
    </OperationalPageLayout>
  );
};
// 🎨 [FIM: PÁGINA - CLIENTS]

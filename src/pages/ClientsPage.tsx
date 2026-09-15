import { useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { Button } from '../components/ui/Button.tsx';
import { Card } from '../components/ui/Card.tsx';
import { ConfirmDialog } from '../components/ui/ConfirmDialog.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { Field, Input, Select } from '../components/ui/Field.tsx';
import { PageMetrics } from '../components/layout/PageMetrics.tsx';
import { OperationalPageLayout } from '../components/layout/OperationalPageLayout.tsx';
import { QuickEntryPanel } from '../components/layout/QuickEntryPanel.tsx';
import { DataListPanel } from '../components/layout/DataListPanel.tsx';
import { ClientFormModal } from '../components/forms/ClientFormModal.tsx';
import { ReceivableFormModal } from '../components/forms/ReceivableFormModal.tsx';
import { formatDate } from '../lib/format.ts';
import { Icon } from '../lib/icons.tsx';
import type { Client, Receivable } from '../types/index.ts';

/** Clientes (Empresa) + carteira de recebíveis, com cadastro rápido e indicadores da carteira. */
export const ClientsPage: React.FC = () => {
  const { clients, receivables, addClient, formatCurrency, deleteClient, updateReceivable, deleteReceivable } = useApp();
  const [clientModal, setClientModal] = useState(false);
  const [editingClient, setEditingClient] = useState<Client | null>(null);
  const [clientToDelete, setClientToDelete] = useState<Client | null>(null);
  const [recModal, setRecModal] = useState(false);
  const [editingRec, setEditingRec] = useState<Receivable | null>(null);
  const [recToDelete, setRecToDelete] = useState<Receivable | null>(null);
  const [form, setForm] = useState({ name: '', type: 'pj' as Client['type'], email: '', phone: '', document: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Indicadores da carteira (derivados, nunca digitados).
  const pendingTotal = receivables.filter((r) => r.status === 'open').reduce((s, r) => s + r.amount, 0);
  const receivedTotal = receivables.filter((r) => r.status === 'received').reduce((s, r) => s + r.amount, 0);

  /** Cadastro rápido do cliente (documento/e-mail são opcionais). */
  const handleCreate = () => {
    const next: Record<string, string> = {};
    if (!form.name.trim()) next.name = 'Informe o nome do cliente.';
    if (form.email.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email.trim())) next.email = 'E-mail inválido.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    addClient({
      name: form.name.trim(),
      type: form.type,
      email: form.email.trim(),
      phone: form.phone.trim(),
      document: form.document.trim() || undefined,
    });
    setForm((prev) => ({ ...prev, name: '', email: '', phone: '', document: '' }));
    setErrors({});
  };

  return (
    <OperationalPageLayout
      title="Clientes"
      description={`${clients.length} clientes cadastrados`}
      aside={
        <QuickEntryPanel title="Novo Cliente" onSubmit={handleCreate} submitLabel="Cadastrar">
          <Field label="Nome" error={errors.name}>
            <Input
              value={form.name}
              onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
              placeholder="Ex: Empresa ABC Ltda"
              invalid={!!errors.name}
            />
          </Field>
          <Field label="Tipo">
            <Select
              value={form.type}
              onChange={(e) => setForm((prev) => ({ ...prev, type: e.target.value as Client['type'] }))}
            >
              <option value="pj">Pessoa jurídica</option>
              <option value="pf">Pessoa física</option>
            </Select>
          </Field>
          <Field label="E-mail" error={errors.email}>
            <Input
              type="email"
              value={form.email}
              onChange={(e) => setForm((prev) => ({ ...prev, email: e.target.value }))}
              placeholder="contato@empresa.com"
              invalid={!!errors.email}
            />
          </Field>
          <Field label="Telefone">
            <Input
              value={form.phone}
              onChange={(e) => setForm((prev) => ({ ...prev, phone: e.target.value }))}
              placeholder="(11) 99999-0000"
            />
          </Field>
          <Field label="Documento" hint="Opcional (CNPJ/CPF)">
            <Input
              value={form.document}
              onChange={(e) => setForm((prev) => ({ ...prev, document: e.target.value }))}
            />
          </Field>
        </QuickEntryPanel>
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
                <div className="flex items-center gap-1">
                  <button onClick={() => { setEditingClient(client); setClientModal(true); }} title="Editar" aria-label="Editar" className="p-1.5 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 rounded-lg text-gray-400 hover:text-indigo-600 transition-colors">
                    <Icon name="edit" size={16} />
                  </button>
                  <button onClick={() => setClientToDelete(client)} title="Excluir" aria-label="Excluir" className="p-1.5 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg text-gray-400 hover:text-red-600 transition-colors">
                    <Icon name="trash" size={16} />
                  </button>
                </div>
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
                      <button onClick={() => { setEditingRec(r); setRecModal(true); }} title="Editar" aria-label="Editar" className="p-1.5 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 rounded-lg text-gray-400 hover:text-indigo-600 transition-colors">
                        <Icon name="edit" size={16} />
                      </button>
                      <button onClick={() => setRecToDelete(r)} title="Excluir" aria-label="Excluir" className="p-1.5 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg text-gray-400 hover:text-red-600 transition-colors">
                        <Icon name="trash" size={16} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      </DataListPanel>

      <ClientFormModal isOpen={clientModal} onClose={() => setClientModal(false)} editing={editingClient} />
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

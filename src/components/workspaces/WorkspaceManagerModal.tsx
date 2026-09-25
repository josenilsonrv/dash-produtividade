// 🎨 [INÍCIO: COMPONENTE - WORKSPACEMANAGERMODAL]
import { useState } from 'react';
import { Modal } from '../ui/Modal.tsx';
import { Button } from '../ui/Button.tsx';
import { Field, Input, Select } from '../ui/Field.tsx';
import { Icon } from '../../lib/icons.tsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import { ItemActionsMenu } from '../ui/ItemActionsMenu.tsx';
import { useApp } from '../../context/AppContext.tsx';
import type { Workspace } from '../../types/index.ts';

// 🎨 [INÍCIO: COMPONENTE - WORKSPACEMANAGERMODAL - WORKSPACE MANAGER MODAL PROPS]
export interface WorkspaceManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
}
// 🎨 [FIM: COMPONENTE - WORKSPACEMANAGERMODAL - WORKSPACE MANAGER MODAL PROPS]

// 🎨 [INÍCIO: COMPONENTE - WORKSPACEMANAGERMODAL - WORKSPACE MANAGER MODAL]
export const WorkspaceManagerModal: React.FC<WorkspaceManagerModalProps> = ({ isOpen, onClose }) => {
  const {
    workspaces, currentWorkspace, setCurrentWorkspace,
    addWorkspace, updateWorkspace, deleteWorkspace,
  } = useApp();

  const [name, setName] = useState('');
  const [type, setType] = useState<Workspace['type']>('business');
  const [editing, setEditing] = useState<Workspace | null>(null);
  const [toDelete, setToDelete] = useState<Workspace | null>(null);

  const handleCreate = () => {
    if (!name.trim()) return;
    const created = addWorkspace({ name: name.trim(), type });
    setCurrentWorkspace(created);
    setName('');
    setType('business');
  };

  const saveEdit = () => {
    if (editing && editing.name.trim()) updateWorkspace({ ...editing, name: editing.name.trim() });
    setEditing(null);
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Empresas e workspaces" size="lg">
      <div className="space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:items-end">
          <Field label="Nome" className="sm:col-span-2">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex: Empresa B" />
          </Field>
          <Field label="Tipo">
            <Select value={type} onChange={(e) => setType(e.target.value as Workspace['type'])}>
              <option value="business">Empresa</option>
              <option value="personal">Pessoal</option>
            </Select>
          </Field>
        </div>
        <div className="flex justify-end">
          <Button size="sm" onClick={handleCreate} disabled={!name.trim()}>
            <Icon name="add" size={14} /> Criar
          </Button>
        </div>

        <div className="space-y-2 pt-4 border-t border-gray-200 dark:border-gray-700">
          <p className="text-sm font-semibold text-gray-900 dark:text-white">Workspaces</p>
          {workspaces.map((ws) => (
            <div key={ws.id} className="flex items-center justify-between gap-3 p-3 rounded-xl bg-gray-50 dark:bg-gray-700/50">
              {editing?.id === ws.id ? (
                <>
                  <input
                    value={editing.name}
                    onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                    className="flex-1 px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm"
                  />
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <Button size="sm" onClick={saveEdit}>Salvar</Button>
                    <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>Cancelar</Button>
                  </div>
                </>
              ) : (
                <>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-gray-900 dark:text-white truncate">
                      {ws.name}
                      {ws.id === currentWorkspace.id && (
                        <span className="ml-2 text-xs font-medium text-indigo-600 dark:text-indigo-400">(atual)</span>
                      )}
                    </p>
                    <p className="text-xs text-gray-500">{ws.type === 'business' ? 'Empresa' : 'Pessoal'}</p>
                  </div>
                  <div className="flex items-center gap-1 flex-shrink-0">
                    {ws.id !== currentWorkspace.id && (
                      <Button size="sm" variant="ghost" onClick={() => setCurrentWorkspace(ws)}>Acessar</Button>
                    )}
                    <ItemActionsMenu
                      onEdit={() => setEditing(ws)}
                      onDelete={() => setToDelete(ws)}
                      itemLabel="espaço"
                    />
                  </div>
                </>
              )}
            </div>
          ))}
        </div>

        <p className="text-xs text-gray-500 dark:text-gray-400">
          Cada empresa tem os seus próprios dados (contas, transações, clientes, colaboradores…).
          Ao excluir, todos os dados daquela empresa são removidos.
        </p>
      </div>

      <ConfirmDialog
        isOpen={!!toDelete}
        title="Excluir empresa"
        message={toDelete ? `Excluir "${toDelete.name}" e TODOS os seus dados? Esta ação é irreversível.` : ''}
        confirmLabel="Excluir tudo"
        onConfirm={() => { if (toDelete) deleteWorkspace(toDelete.id); }}
        onClose={() => setToDelete(null)}
      />
    </Modal>
  );
};
// 🎨 [FIM: COMPONENTE - WORKSPACEMANAGERMODAL - WORKSPACE MANAGER MODAL]
// 🎨 [FIM: COMPONENTE - WORKSPACEMANAGERMODAL]

import { useEffect, useState } from 'react';
import { Modal } from '../ui/Modal.tsx';
import { Button } from '../ui/Button.tsx';
import { Field, Input, Select } from '../ui/Field.tsx';
import { Icon } from '../../lib/icons.tsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import { useApp } from '../../context/AppContext.tsx';
import {
  createTemplate, deleteTemplate, listTemplates, updateTemplate,
} from '../../services/importTemplates.ts';
import type { ImportTemplate as Template } from '../../types/index.ts';

const emptyForm = (): Omit<Template, 'id'> => ({
  name: '',
  format: 'CSV',
  dateColumn: 'Data',
  amountColumn: 'Valor',
  descriptionColumn: 'Descrição',
});

export interface ImportTemplateModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ImportTemplateModal: React.FC<ImportTemplateModalProps> = ({ isOpen, onClose }) => {
  const { pushToast } = useApp();
  const [templates, setTemplates] = useState<Template[]>([]);
  const [form, setForm] = useState<Omit<Template, 'id'>>(emptyForm);
  const [editing, setEditing] = useState<Template | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [toDelete, setToDelete] = useState<Template | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setTemplates(listTemplates());
    setFormOpen(false);
    setEditing(null);
    setForm(emptyForm());
  }, [isOpen]);

  const refresh = () => setTemplates(listTemplates());

  const handleSave = () => {
    if (!form.name.trim()) {
      pushToast('Informe o nome do modelo.', 'warning');
      return;
    }
    if (editing) updateTemplate({ ...form, id: editing.id });
    else createTemplate(form);
    refresh();
    setFormOpen(false);
    setEditing(null);
    setForm(emptyForm());
    pushToast('Modelo salvo.', 'success');
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Modelos de importação" size="lg">
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Salve mapeamentos de colunas para reutilizar nas próximas importações.
          </p>
          <Button size="sm" onClick={() => { setEditing(null); setForm(emptyForm()); setFormOpen(true); }}>
            <Icon name="add" size={14} /> Novo modelo
          </Button>
        </div>

        {formOpen && (
          <div className="p-4 rounded-xl border border-gray-200 dark:border-gray-700 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Nome do modelo">
                <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ex: Extrato Nubank" />
              </Field>
              <Field label="Formato">
                <Select value={form.format} onChange={(e) => setForm({ ...form, format: e.target.value as Template['format'] })}>
                  <option value="CSV">CSV</option>
                  <option value="Excel">Excel</option>
                </Select>
              </Field>
              <Field label="Coluna de data">
                <Input value={form.dateColumn} onChange={(e) => setForm({ ...form, dateColumn: e.target.value })} />
              </Field>
              <Field label="Coluna de valor">
                <Input value={form.amountColumn} onChange={(e) => setForm({ ...form, amountColumn: e.target.value })} />
              </Field>
              <Field label="Coluna de descrição" className="sm:col-span-2">
                <Input value={form.descriptionColumn} onChange={(e) => setForm({ ...form, descriptionColumn: e.target.value })} />
              </Field>
            </div>
            <div className="flex justify-end gap-3">
              <Button variant="secondary" size="sm" onClick={() => { setFormOpen(false); setEditing(null); }}>Cancelar</Button>
              <Button size="sm" onClick={handleSave}>Salvar modelo</Button>
            </div>
          </div>
        )}

        {templates.length === 0 && !formOpen ? (
          <p className="text-sm text-gray-500 text-center py-6">Nenhum modelo salvo ainda.</p>
        ) : (
          <div className="space-y-2">
            {templates.map((t) => (
              <div key={t.id} className="flex items-center justify-between gap-3 p-3 rounded-xl bg-gray-50 dark:bg-gray-700/50">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{t.name}</p>
                  <p className="text-xs text-gray-500">{t.format} • {t.dateColumn} / {t.amountColumn} / {t.descriptionColumn}</p>
                </div>
                <div className="flex items-center gap-1 flex-shrink-0">
                  <button onClick={() => { setEditing(t); setForm({ ...t }); setFormOpen(true); }} title="Editar" aria-label="Editar" className="p-1.5 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 rounded-lg text-gray-400 hover:text-indigo-600 transition-colors">
                    <Icon name="edit" size={16} />
                  </button>
                  <button onClick={() => setToDelete(t)} title="Excluir" aria-label="Excluir" className="p-1.5 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg text-gray-400 hover:text-red-600 transition-colors">
                    <Icon name="trash" size={16} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <ConfirmDialog
        isOpen={!!toDelete}
        title="Excluir modelo"
        message={toDelete ? `Excluir o modelo "${toDelete.name}"?` : ''}
        confirmLabel="Excluir"
        onConfirm={() => { if (toDelete) { deleteTemplate(toDelete.id); refresh(); } }}
        onClose={() => setToDelete(null)}
      />
    </Modal>
  );
};

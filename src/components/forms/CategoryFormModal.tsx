// 🎨 [INÍCIO: COMPONENTE - CATEGORYFORMMODAL]
import { useEffect, useState } from 'react';
import { FormModal } from '../ui/FormModal.tsx';
import { Field, Input, Select } from '../ui/Field.tsx';
import { IconPicker } from '../ui/IconPicker.tsx';
import type { IconName } from '../../lib/icons.tsx';
import { useApp } from '../../context/AppContext.tsx';
import { useWorkspaceConfig } from '../../hooks/useWorkspaceConfig.ts';
import { tipoEscolhido } from '../../lib/categoryForm.ts';
import type { Category } from '../../types/index.ts';

// 🎨 [INÍCIO: COMPONENTE - CATEGORYFORMMODAL - CATEGORY FORM MODAL PROPS]
export interface CategoryFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  editing?: Category | null;
  /** Quando informado, trava o tipo (usado ao gerenciar despesas/custos). */
  fixedType?: Category['type'];
  /**
   * Tipo já selecionado ao CRIAR (o seletor continua visível). Existe para a tela de Receitas
   * não abrir o formulário com "Despesa" marcada — o seletor segue ali para escolher
   * Transferência ou Ambos quando fizer sentido.
   */
  defaultType?: Category['type'];
  /** Rótulo usado no título (ex.: "custo" na Empresa, "despesa" no Pessoal). */
  noun?: string;
}
// 🎨 [FIM: COMPONENTE - CATEGORYFORMMODAL - CATEGORY FORM MODAL PROPS]

// 🎨 [INÍCIO: COMPONENTE - CATEGORYFORMMODAL - FORM STATE]
interface FormState {
  name: string;
  icon: IconName;
  color: string;
  type: Category['type'];
  subcategories: string;
}

// Paleta do seletor de cor da categoria. Sem duplicatas: o indigo (`#6366f1`) precisa ser
// escolhível — é a cor default do tema/backend e a cor que as roscas usam quando a categoria
// não tem cor própria (§P2/5A).
const COLORS = ['#3b82f6', '#f59e0b', '#6366f1', '#ef4444', '#0ea5e9', '#ec4899', '#14b8a6', '#22c55e', '#f97316', '#64748b'];

const emptyForm = (): FormState => ({
  name: '',
  icon: 'folder',
  color: '#3b82f6',
  type: 'expense',
  subcategories: '',
});
// 🎨 [FIM: COMPONENTE - CATEGORYFORMMODAL - FORM STATE]

// 🎨 [INÍCIO: COMPONENTE - CATEGORYFORMMODAL - CATEGORY FORM MODAL]
export const CategoryFormModal: React.FC<CategoryFormModalProps> = ({ isOpen, onClose, editing, fixedType, defaultType, noun }) => {
  const { addCategory, updateCategory } = useApp();
  const { type: workspaceType } = useWorkspaceConfig();
  const [form, setForm] = useState<FormState>(emptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Na Empresa a mesma categoria de saída chama-se "Custo".
  const expenseLabel = workspaceType === 'business' ? 'Custo' : 'Despesa';
  const title = editing ? 'Editar Categoria' : 'Nova Categoria';
  const subject = noun ? ` de ${noun}` : '';

  useEffect(() => {
    if (!isOpen) return;
    setErrors({});
    if (editing) {
      setForm({
        name: editing.name,
        icon: editing.icon,
        color: editing.color,
        type: editing.type,
        subcategories: editing.subcategories.map((s) => s.name).join(', '),
      });
    } else {
      setForm({ ...emptyForm(), type: fixedType ?? defaultType ?? 'expense' });
    }
  }, [isOpen, editing, fixedType, defaultType]);

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  const handleSubmit = () => {
    const next: Record<string, string> = {};
    if (!form.name.trim()) next.name = 'Informe o nome da categoria.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    const subcategories = form.subcategories
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((name, index) => ({ id: `${editing?.id ?? 'cat'}-sub-${index}-${name.toLowerCase().replace(/\s+/g, '-')}`, name }));

    const payload = {
      name: form.name.trim(),
      icon: form.icon,
      color: form.color,
      type: tipoEscolhido(form.type, fixedType),
      subcategories,
    };
    if (editing) updateCategory({ ...payload, id: editing.id });
    else addCategory(payload);
    onClose();
  };

  return (
    <FormModal
      isOpen={isOpen}
      onClose={onClose}
      title={`${title}${subject}`}
      onSubmit={handleSubmit}
      submitLabel={editing ? 'Salvar alterações' : 'Criar categoria'}
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Nome" error={errors.name}>
          <Input value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="Ex: Alimentação" invalid={!!errors.name} />
        </Field>
        {!fixedType && (
          <Field label="Tipo">
            <Select value={form.type} onChange={(e) => set('type', e.target.value as Category['type'])}>
              <option value="expense">{expenseLabel}</option>
              <option value="income">Receita</option>
              <option value="transfer">Transferência</option>
              <option value="both">Ambos</option>
            </Select>
          </Field>
        )}
        <Field label="Subcategorias" hint="Separe por vírgula" className="sm:col-span-2">
          <Input value={form.subcategories} onChange={(e) => set('subcategories', e.target.value)} placeholder="Supermercado, Restaurante, Delivery" />
        </Field>
      </div>

      <Field label="Ícone">
        <IconPicker value={form.icon} onChange={(icon) => set('icon', icon)} />
      </Field>

      <Field label="Cor">
        <div className="flex flex-wrap gap-2">
          {COLORS.map((color) => (
            <button
              key={color}
              type="button"
              onClick={() => set('color', color)}
              style={{ backgroundColor: color }}
              aria-label={`Selecionar a cor ${color}`}
              title={color}
              className={`w-8 h-8 rounded-full border-2 transition-transform ${
                form.color === color ? 'border-gray-900 dark:border-white scale-110' : 'border-transparent'
              }`}
            />
          ))}
        </div>
      </Field>
    </FormModal>
  );
};
// 🎨 [FIM: COMPONENTE - CATEGORYFORMMODAL - CATEGORY FORM MODAL]
// 🎨 [FIM: COMPONENTE - CATEGORYFORMMODAL]

// 🎨 [INÍCIO: COMPONENTE - CATEGORYMANAGERMODAL]
import { useState } from 'react';
import { useApp } from '../../context/AppContext.tsx';
import { useWorkspaceConfig } from '../../hooks/useWorkspaceConfig.ts';
import { Modal } from '../ui/Modal.tsx';
import { Button } from '../ui/Button.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import { ItemActionsMenu } from '../ui/ItemActionsMenu.tsx';
import { Icon, resolveIcon } from '../../lib/icons.tsx';
import { ROTULO_DO_FATOR } from '../../lib/categorizer.ts';
import { CategoryFormModal } from './CategoryFormModal.tsx';
import type { Category, CategoryRule } from '../../types/index.ts';

// 🎨 [INÍCIO: COMPONENTE - CATEGORYMANAGERMODAL - CATEGORY MANAGER MODAL PROPS]
export interface CategoryManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Tipo de categoria gerenciado (nas telas de saída: `expense`). */
  type: Category['type'];
}

/** Rótulo humano do fator da regra (vazio = qualquer contraparte). */
const rotuloDoFator = (kind: CategoryRule['kind']): string =>
  kind ? ROTULO_DO_FATOR[kind] : 'lançamento';

/**
 * Gerencia as categorias de um tipo: criar, EDITAR e excluir.
 * O nome acompanha o ambiente — "despesa" no Pessoal e "custo" na Empresa.
 *
 * Mostra também as REGRAS de categorização permanente (§45) daquelas categorias, para o
 * usuário ver o que foi aprendido (e poder pausar/excluir).
 */
// 🎨 [FIM: COMPONENTE - CATEGORYMANAGERMODAL - CATEGORY MANAGER MODAL PROPS]
// 🎨 [INÍCIO: COMPONENTE - CATEGORYMANAGERMODAL - CATEGORY MANAGER MODAL]
export const CategoryManagerModal: React.FC<CategoryManagerModalProps> = ({ isOpen, onClose, type }) => {
  const { categories, categoryRules, deleteCategory, updateCategoryRule, deleteCategoryRule } = useApp();
  const { type: workspaceType } = useWorkspaceConfig();

  const [editing, setEditing] = useState<Category | null>(null);
  const [creating, setCreating] = useState(false);
  const [toDelete, setToDelete] = useState<Category | null>(null);

  const noun =
    type === 'expense'
      ? workspaceType === 'business' ? 'custo' : 'despesa'
      : type === 'transfer' ? 'transferência' : 'receita';
  const list = categories.filter((c) => c.type === type || c.type === 'both');
  const regras = categoryRules.filter((regra) => list.some((c) => c.id === regra.categoryId));

  return (
    <>
      <Modal isOpen={isOpen} onClose={onClose} title={`Categorias de ${noun}`} size="md">
        <div className="space-y-2">
          {list.length === 0 ? (
            <EmptyState
              icon="folder"
              title="Nenhuma categoria cadastrada"
              description={`Crie a primeira categoria de ${noun} para classificar os lançamentos.`}
            />
          ) : (
            list.map((category) => (
              <div
                key={category.id}
                className="flex items-center justify-between gap-3 px-3 py-2 rounded-inner border border-gray-200/80 dark:border-gray-700/70"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-7 h-7 rounded-inner flex items-center justify-center flex-shrink-0"
                    style={{ backgroundColor: `${category.color}22`, color: category.color }}
                  >
                    <Icon name={resolveIcon(category.icon)} size={15} />
                  </span>
                  <span className="min-w-0">
                    <span className="text-sm text-gray-900 dark:text-white truncate block">{category.name}</span>
                    {category.subcategories.length > 0 && (
                      <span className="text-xs text-gray-400 dark:text-gray-500 truncate block">
                        {category.subcategories.length} subcategoria{category.subcategories.length > 1 ? 's' : ''}
                      </span>
                    )}
                  </span>
                  {category.type === 'both' && (
                    <span className="text-xs text-gray-400 flex-shrink-0">(ambos)</span>
                  )}
                </span>

                <ItemActionsMenu
                  onEdit={() => setEditing(category)}
                  onDelete={() => setToDelete(category)}
                  itemLabel="categoria"
                  size={15}
                />
              </div>
            ))
          )}

          {regras.length > 0 && (
            <div className="pt-3 space-y-2">
              <p className="text-xs font-medium text-gray-500 dark:text-gray-400">
                Categorização permanente ({regras.length})
              </p>
              {regras.map((regra) => (
                <div
                  key={regra.id}
                  className="flex items-center justify-between gap-3 px-3 py-2 rounded-inner border border-gray-200/80 dark:border-gray-700/70"
                >
                  <span className="min-w-0">
                    <span className="text-sm text-gray-900 dark:text-white truncate block">{regra.pattern}</span>
                    <span className="text-xs text-gray-400 dark:text-gray-500 truncate block">
                      {rotuloDoFator(regra.kind)} → {categories.find((c) => c.id === regra.categoryId)?.name ?? 'categoria removida'}
                      {regra.source ? ` · ${regra.source}` : ' · todos os provedores'}
                    </span>
                  </span>
                  <span className="flex items-center gap-1 flex-shrink-0">
                    <button
                      onClick={() => updateCategoryRule({ ...regra, active: !regra.active })}
                      title={regra.active ? 'Pausar' : 'Ativar'}
                      aria-label={regra.active ? 'Pausar regra' : 'Ativar regra'}
                      className="p-1.5 rounded-lg text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-colors"
                    >
                      <Icon name={regra.active ? 'check' : 'refresh'} size={15} />
                    </button>
                    <button
                      onClick={() => deleteCategoryRule(regra.id)}
                      title="Excluir"
                      aria-label="Excluir regra"
                      className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                    >
                      <Icon name="trash" size={15} />
                    </button>
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="pt-3">
            <Button variant="secondary" className="w-full" onClick={() => setCreating(true)}>
              <Icon name="add" size={15} /> Nova categoria de {noun}
            </Button>
          </div>
        </div>
      </Modal>

      <CategoryFormModal
        isOpen={creating || !!editing}
        onClose={() => { setCreating(false); setEditing(null); }}
        editing={editing}
        /*
         * `defaultType` (e NAO `fixedType`): o seletor de Tipo continua visivel e a ESCOLHA e salva.
         * Com o tipo travado no da tela, reclassificar uma categoria (ex.: uma "Transferencia" que
         * o banco marcou assim mas nao era) ficava impossivel - o botao "nao fazia nada".
         */
        defaultType={type}
        noun={noun}
      />

      <ConfirmDialog
        isOpen={!!toDelete}
        title="Excluir categoria"
        message={toDelete ? `Excluir a categoria "${toDelete.name}"? As regras de categorização permanente e os orçamentos dessa categoria serão removidos; os lançamentos continuam, mas ficarão sem categoria.` : ''}
        confirmLabel="Excluir"
        onConfirm={() => { if (toDelete) deleteCategory(toDelete.id); }}
        onClose={() => setToDelete(null)}
      />
    </>
  );
};
// 🎨 [FIM: COMPONENTE - CATEGORYMANAGERMODAL - CATEGORY MANAGER MODAL]
// 🎨 [FIM: COMPONENTE - CATEGORYMANAGERMODAL]

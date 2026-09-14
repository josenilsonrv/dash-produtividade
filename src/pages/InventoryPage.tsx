import { useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { Button } from '../components/ui/Button.tsx';
import { ConfirmDialog } from '../components/ui/ConfirmDialog.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { Field, Input } from '../components/ui/Field.tsx';
import { SegmentedControl } from '../components/ui/SegmentedControl.tsx';
import { OperationalPageLayout } from '../components/layout/OperationalPageLayout.tsx';
import { QuickEntryPanel } from '../components/layout/QuickEntryPanel.tsx';
import { DataListPanel } from '../components/layout/DataListPanel.tsx';
import { PageMetrics } from '../components/layout/PageMetrics.tsx';
import { Icon } from '../lib/icons.tsx';
import { todayISO } from '../lib/format.ts';
import type { InventoryMovementType, InventoryProduct } from '../types/index.ts';

interface ProductForm {
  name: string;
  sku: string;
  category: string;
  cost: string;
  price: string;
  quantity: string;
  minStock: string;
}

const emptyForm = (): ProductForm => ({ name: '', sku: '', category: '', cost: '', price: '', quantity: '', minStock: '' });

const MOVEMENT_LABEL: Record<InventoryMovementType, string> = { in: 'Entrada', out: 'Saída', adjust: 'Ajuste' };

/**
 * Estoque (§35): produtos + movimentos de entrada/saída/ajuste.
 * O saldo do produto é sempre recalculado pelo movimento.
 */
export const InventoryPage: React.FC = () => {
  const {
    inventoryProducts, inventoryMovements, addInventoryProduct, updateInventoryProduct,
    deleteInventoryProduct, addInventoryMovement, deleteInventoryMovement, formatCurrency, formatDate,
  } = useApp();

  const [form, setForm] = useState<ProductForm>(emptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<InventoryProduct | null>(null);
  const [toDelete, setToDelete] = useState<InventoryProduct | null>(null);
  const [movingId, setMovingId] = useState<string | null>(null);
  const [move, setMove] = useState<{ type: InventoryMovementType; quantity: string }>({ type: 'in', quantity: '' });

  const stockValue = inventoryProducts.reduce((s, p) => s + p.cost * p.quantity, 0);
  const saleValue = inventoryProducts.reduce((s, p) => s + p.price * p.quantity, 0);
  const lowStock = inventoryProducts.filter((p) => p.quantity <= p.minStock);

  const resetForm = () => {
    setEditing(null);
    setForm(emptyForm());
    setErrors({});
  };

  const handleSubmit = () => {
    const next: Record<string, string> = {};
    if (!form.name.trim()) next.name = 'Informe o nome.';
    if (!form.sku.trim()) next.sku = 'Informe o SKU.';
    const cost = Number(form.cost.replace(',', '.'));
    if (!cost || cost <= 0) next.cost = 'Informe o custo.';
    const price = Number(form.price.replace(',', '.'));
    if (!price || price <= 0) next.price = 'Informe o preço.';
    const quantity = Number(form.quantity.replace(',', '.'));
    if (form.quantity.trim() && (!Number.isFinite(quantity) || quantity < 0)) next.quantity = 'Quantidade inválida.';
    const minStock = Number(form.minStock.replace(',', '.'));
    if (form.minStock.trim() && (!Number.isFinite(minStock) || minStock < 0)) next.minStock = 'Valor inválido.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    const payload = {
      name: form.name.trim(),
      sku: form.sku.trim(),
      category: form.category.trim() || 'Geral',
      cost,
      price,
      quantity: Number.isFinite(quantity) ? quantity : 0,
      minStock: Number.isFinite(minStock) ? minStock : 0,
    };

    if (editing) updateInventoryProduct({ ...editing, ...payload });
    else addInventoryProduct(payload);

    resetForm();
  };

  const startEdit = (product: InventoryProduct) => {
    setEditing(product);
    setForm({
      name: product.name,
      sku: product.sku,
      category: product.category,
      cost: String(product.cost),
      price: String(product.price),
      quantity: String(product.quantity),
      minStock: String(product.minStock),
    });
    setErrors({});
  };

  const handleMove = (product: InventoryProduct) => {
    const quantity = Number(move.quantity.replace(',', '.'));
    if (!Number.isFinite(quantity) || quantity < 0) return;
    addInventoryMovement({ productId: product.id, type: move.type, quantity, date: todayISO() });
    setMove({ type: move.type, quantity: '' });
  };

  return (
    <OperationalPageLayout
      title="Estoque"
      description={`${inventoryProducts.length} produto(s) • ${lowStock.length} abaixo do mínimo`}
      aside={
        <QuickEntryPanel
          title={editing ? 'Editar Produto' : 'Novo Produto'}
          onSubmit={handleSubmit}
          submitLabel={editing ? 'Salvar alterações' : 'Adicionar'}
          footer={
            editing ? (
              <button type="button" onClick={resetForm} className="text-sm font-medium text-gray-500 hover:text-gray-700 dark:hover:text-gray-300">
                Cancelar edição
              </button>
            ) : (
              <p className="text-xs text-gray-400 dark:text-gray-500">Movimentos de estoque não geram lançamento financeiro.</p>
            )
          }
        >
          <Field label="Produto" error={errors.name}>
            <Input value={form.name} onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))} placeholder="Ex: Camiseta básica" invalid={!!errors.name} />
          </Field>
          <Field label="SKU" error={errors.sku}>
            <Input value={form.sku} onChange={(e) => setForm((p) => ({ ...p, sku: e.target.value }))} placeholder="Ex: CAM-001" invalid={!!errors.sku} />
          </Field>
          <Field label="Categoria">
            <Input value={form.category} onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))} placeholder="Ex: Vestuário" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Custo (R$)" error={errors.cost}>
              <Input type="number" step="0.01" min="0" value={form.cost} onChange={(e) => setForm((p) => ({ ...p, cost: e.target.value }))} invalid={!!errors.cost} />
            </Field>
            <Field label="Preço (R$)" error={errors.price}>
              <Input type="number" step="0.01" min="0" value={form.price} onChange={(e) => setForm((p) => ({ ...p, price: e.target.value }))} invalid={!!errors.price} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Quantidade" error={errors.quantity}>
              <Input type="number" min="0" value={form.quantity} onChange={(e) => setForm((p) => ({ ...p, quantity: e.target.value }))} invalid={!!errors.quantity} />
            </Field>
            <Field label="Estoque mínimo" error={errors.minStock}>
              <Input type="number" min="0" value={form.minStock} onChange={(e) => setForm((p) => ({ ...p, minStock: e.target.value }))} invalid={!!errors.minStock} />
            </Field>
          </div>
        </QuickEntryPanel>
      }
    >
      <DataListPanel
        metrics={
          <PageMetrics
            items={[
              { label: 'Produtos', value: String(inventoryProducts.length) },
              { label: 'Valor em estoque', value: formatCurrency(stockValue), tone: 'brand' },
              { label: 'Valor de venda', value: formatCurrency(saleValue), tone: 'positive' },
              { label: 'Abaixo do mínimo', value: String(lowStock.length), tone: lowStock.length > 0 ? 'negative' : 'default' },
            ]}
          />
        }
      >
        {inventoryProducts.length === 0 ? (
          <EmptyState
            icon="folder"
            title="Nenhum produto cadastrado"
            description="Cadastre produtos para acompanhar saldo, custo e ponto de reposição."
          />
        ) : (
          <div className="space-y-3">
            {inventoryProducts.map((product) => {
              const low = product.quantity <= product.minStock;
              const isMoving = movingId === product.id;
              return (
                <div key={product.id} className="p-3 rounded-xl bg-gray-50 dark:bg-gray-700/50">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium text-gray-900 dark:text-white truncate">{product.name}</p>
                      <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                        {product.sku} • {product.category}
                      </p>
                    </div>

                    <div className="text-center flex-shrink-0 px-2">
                      <p className={`font-semibold ${low ? 'text-amber-600 dark:text-amber-400' : 'text-gray-900 dark:text-white'}`}>
                        {product.quantity} un
                      </p>
                      <p className="text-xs text-gray-500">mín. {product.minStock}</p>
                    </div>

                    <div className="text-right flex-shrink-0">
                      <p className="font-semibold text-gray-900 dark:text-white whitespace-nowrap">{formatCurrency(product.price)}</p>
                      <p className="text-xs text-gray-500 whitespace-nowrap">custo {formatCurrency(product.cost)}</p>
                    </div>

                    <div className="flex items-center gap-1 ml-2 flex-shrink-0">
                      <button
                        onClick={() => { setMovingId(isMoving ? null : product.id); setMove({ type: 'in', quantity: '' }); }}
                        title="Movimentar"
                        aria-label="Movimentar estoque"
                        aria-expanded={isMoving}
                        className="p-1.5 rounded-lg text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-colors"
                      >
                        <Icon name={isMoving ? 'chevronUp' : 'switch'} size={16} />
                      </button>
                      <button
                        onClick={() => startEdit(product)}
                        title="Editar"
                        aria-label="Editar produto"
                        className="p-1.5 rounded-lg text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-colors"
                      >
                        <Icon name="edit" size={16} />
                      </button>
                      <button
                        onClick={() => setToDelete(product)}
                        title="Excluir"
                        aria-label="Excluir produto"
                        className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                      >
                        <Icon name="trash" size={16} />
                      </button>
                    </div>
                  </div>

                  {isMoving && (
                    <div className="mt-3 pt-3 border-t border-gray-200/80 dark:border-gray-700/70">
                      <SegmentedControl
                        ariaLabel="Tipo de movimento"
                        size="sm"
                        options={[
                          { value: 'in', label: 'Entrada' },
                          { value: 'out', label: 'Saída' },
                          { value: 'adjust', label: 'Ajuste' },
                        ]}
                        value={move.type}
                        onChange={(value) => setMove((prev) => ({ ...prev, type: value as InventoryMovementType }))}
                      />
                      <div className="mt-3 flex flex-col sm:flex-row sm:items-center gap-2">
                        <input
                          type="number"
                          min="0"
                          value={move.quantity}
                          onChange={(e) => setMove((prev) => ({ ...prev, quantity: e.target.value }))}
                          placeholder={move.type === 'adjust' ? 'Saldo final' : 'Quantidade'}
                          aria-label="Quantidade"
                          className="w-full sm:w-40 px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                        <Button size="sm" onClick={() => handleMove(product)}>
                          <Icon name="check" size={14} /> Registrar {MOVEMENT_LABEL[move.type].toLowerCase()}
                        </Button>
                      </div>
                      {inventoryMovements.filter((m) => m.productId === product.id).length > 0 && (
                        <div className="mt-3 space-y-1">
                          {inventoryMovements
                            .filter((m) => m.productId === product.id)
                            .sort((a, b) => b.date.localeCompare(a.date))
                            .slice(0, 5)
                            .map((m) => (
                              <div key={m.id} className="flex items-center justify-between gap-3 text-xs text-gray-500 dark:text-gray-400">
                                <span className="truncate">
                                  {formatDate(m.date)} • {MOVEMENT_LABEL[m.type]}
                                </span>
                                <span className="flex items-center gap-2">
                                  <span className={`font-medium ${m.type === 'out' ? 'text-red-500' : 'text-green-600 dark:text-green-400'}`}>
                                    {m.type === 'out' ? '-' : m.type === 'in' ? '+' : '='} {m.quantity}
                                  </span>
                                  <button
                                    onClick={() => deleteInventoryMovement(m.id)}
                                    title="Excluir movimento"
                                    aria-label="Excluir movimento"
                                    className="p-1 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                                  >
                                    <Icon name="trash" size={12} />
                                  </button>
                                </span>
                              </div>
                            ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </DataListPanel>

      <ConfirmDialog
        isOpen={!!toDelete}
        title="Excluir produto"
        message={toDelete ? `Excluir "${toDelete.name}"? O histórico de movimentos também será removido.` : ''}
        confirmLabel="Excluir"
        onConfirm={() => {
          if (toDelete) deleteInventoryProduct(toDelete.id);
          if (editing && toDelete && editing.id === toDelete.id) resetForm();
        }}
        onClose={() => setToDelete(null)}
      />

    </OperationalPageLayout>
  );
};


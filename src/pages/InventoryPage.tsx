// 🎨 [INÍCIO: PÁGINA - INVENTORY]
import { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { Button } from '../components/ui/Button.tsx';
import { ConfirmDialog } from '../components/ui/ConfirmDialog.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { Field, Input, MoneyInput, Select } from '../components/ui/Field.tsx';
import { ItemActionsMenu } from '../components/ui/ItemActionsMenu.tsx';
import { SegmentedControl } from '../components/ui/SegmentedControl.tsx';
import { Modal } from '../components/ui/Modal.tsx';
import { OperationalPageLayout } from '../components/layout/OperationalPageLayout.tsx';
import { QuickEntryPanel } from '../components/layout/QuickEntryPanel.tsx';
import { DataListPanel } from '../components/layout/DataListPanel.tsx';
import { PageMetrics } from '../components/layout/PageMetrics.tsx';
import { Icon } from '../lib/icons.tsx';
import { todayISO } from '../lib/format.ts';
import { naturezaDoMovimento, valorDoMovimento } from '../lib/inventoryFlow.ts';
import { CHAVE_ESTOQUE, categoriaDeSistema } from '../lib/systemCategories.ts';
import { contaPadrao } from '../services/settings.ts';
import { useConsultaFatiada } from '../services/queries.ts';
import type { InventoryMovement, InventoryMovementType, InventoryProduct, Transaction } from '../types/index.ts';

/** Situação financeira de uma movimentação: dá para lançar, já foi lançada ou não mexe no caixa. */
// 🎨 [INÍCIO: PÁGINA - INVENTORY - STATUS FINANCEIRO]
type StatusFinanceiro =
  | { estado: 'lancado' }
  | { estado: 'sem_dinheiro' }
  | { estado: 'lancavel'; natureza: 'income' | 'expense'; valor: number };
// 🎨 [FIM: PÁGINA - INVENTORY - STATUS FINANCEIRO]

// 🎨 [INÍCIO: PÁGINA - INVENTORY - PRODUCT FORM]
interface ProductForm {
  name: string;
  sku: string;
  category: string;
  cost: string;
  price: string;
  quantity: string;
  minStock: string;
}

const emptyForm = (): ProductForm => ({ name: '', sku: '', category: '', cost: '0,00', price: '0,00', quantity: '', minStock: '' });

const MOVEMENT_LABEL: Record<InventoryMovementType, string> = { in: 'Entrada', out: 'Saída', adjust: 'Ajuste' };

/**
 * Estoque (§35): produtos + movimentos de entrada/saída/ajuste.
 * O saldo do produto é sempre recalculado pelo movimento.
 */
// 🎨 [FIM: PÁGINA - INVENTORY - PRODUCT FORM]
// 🎨 [INÍCIO: PÁGINA - INVENTORY - INVENTORY PAGE]
export const InventoryPage: React.FC = () => {
  const {
    inventoryProducts, inventoryMovements, addInventoryProduct, updateInventoryProduct,
    deleteInventoryProduct, addInventoryMovement, deleteInventoryMovement, formatCurrency, formatDate,
    accounts, categories, lancarMovimentoDeEstoque, pushToast,
  } = useApp();

  const [form, setForm] = useState<ProductForm>(emptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<InventoryProduct | null>(null);
  const [toDelete, setToDelete] = useState<InventoryProduct | null>(null);
  // 🎨 [INÍCIO: PÁGINA - INVENTORY - JANELA DO CELULAR]
  /*
   * Controla a janela do celular (`mobileEntryLabel`). Sem isto o layout usa o estado INTERNO e a
   * janela continuava aberta depois de salvar — o usuário cadastrava e ficava preso na modal.
   */
  const [entradaAberta, setEntradaAberta] = useState(false);
  // 🎨 [FIM: PÁGINA - INVENTORY - JANELA DO CELULAR]
  const [movingId, setMovingId] = useState<string | null>(null);
  const [move, setMove] = useState<{ type: InventoryMovementType; quantity: string }>({ type: 'in', quantity: '' });
  // Lançamento no financeiro: qual movimentação está com o painel aberto e o que já está lançado.
  const [launchingId, setLaunchingId] = useState<string | null>(null);
  const [launchAccountId, setLaunchAccountId] = useState('');
  const [launchCategoryId, setLaunchCategoryId] = useState('');
  const [showBatch, setShowBatch] = useState(false);

  /**
   * Ids externos já lançados — a chave de idempotência do estoque é `estoque:<id>`.
   *
   * FATIA por ORIGEM (§4 da fase 3): vêm do SERVIDOR só os lançamentos com `source='stock'`
   * (`GET /api/transactions?source=stock`) — a categoria pode ser trocada pelo usuário, então a
   * origem é o único filtro que isola com segurança o que a tela de Estoque gerou.
   */
  // 🎨 [INÍCIO: PÁGINA - INVENTORY - FATIA POR ORIGEM]
  const { dados: lancamentosDeEstoque } = useConsultaFatiada<Transaction[]>('transactions', { source: 'stock' });
  const chavesLancadas = useMemo(
    () => new Set((lancamentosDeEstoque ?? []).map((t) => t.externalId).filter((id): id is string => Boolean(id))),
    [lancamentosDeEstoque],
  );
  // 🎨 [FIM: PÁGINA - INVENTORY - FATIA POR ORIGEM]

  /**
   * Situação financeira da movimentação: já lançada, sem dinheiro (perda/ajuste) ou lançável.
   * Espelha a regra do backend — a natureza vem de PARA ONDE o dinheiro foi, não da tela.
   */
  const statusDoMovimento = (movimentacao: InventoryMovement): StatusFinanceiro => {
    if (chavesLancadas.has(`estoque:${movimentacao.id}`)) return { estado: 'lancado' };
    const produto = inventoryProducts.find((p) => p.id === movimentacao.productId);
    if (!produto) return { estado: 'sem_dinheiro' };
    const natureza = naturezaDoMovimento(movimentacao);
    const valor = valorDoMovimento(produto, movimentacao);
    if (natureza === null || valor <= 0) return { estado: 'sem_dinheiro' };
    return { estado: 'lancavel', natureza, valor };
  };

  /** Movimentações que ainda podem ir para o financeiro (base do lote). */
  const pendentes = inventoryMovements
    .map((movimentacao) => ({ movimentacao, status: statusDoMovimento(movimentacao) }))
    .filter(
      (
        item,
      ): item is {
        movimentacao: InventoryMovement;
        status: { estado: 'lancavel'; natureza: 'income' | 'expense'; valor: number };
      } => item.status.estado === 'lancavel',
    );
  const totalCustos = pendentes
    .filter((item) => item.status.natureza === 'expense')
    .reduce((soma, item) => soma + item.status.valor, 0);
  const totalReceitas = pendentes
    .filter((item) => item.status.natureza === 'income')
    .reduce((soma, item) => soma + item.status.valor, 0);

  const startLaunch = (movimentacao: InventoryMovement) => {
    setLaunchingId(movimentacao.id);
    setLaunchAccountId(contaPadrao(accounts));
    setLaunchCategoryId(categoriaDeSistema(categories, CHAVE_ESTOQUE)?.id ?? '');
  };

  /** Traduz a recusa do lançamento em uma mensagem acionável. */
  const avisar = (resultado: { created: boolean; reason: string }) => {
    if (resultado.created) {
      pushToast('Lançamento criado no financeiro!', 'success');
      return;
    }
    const MENSAGENS: Record<string, string> = {
      ja_lancado: 'Este movimento já está no financeiro.',
      movimento_sem_dinheiro: 'Perda, quebra e ajuste não movem dinheiro: nada a lançar.',
      sem_conta: 'Crie uma conta ou defina a conta padrão antes de lançar.',
      movimento_sem_produto: 'Movimento sem produto: não há valor a lançar.',
    };
    pushToast(MENSAGENS[resultado.reason] ?? 'Não foi possível lançar este movimento.', 'info');
  };

  const confirmLaunch = (movimentacao: InventoryMovement) => {
    avisar(
      lancarMovimentoDeEstoque(movimentacao.id, {
        accountId: launchAccountId || undefined,
        categoryId: launchCategoryId || undefined,
      }),
    );
    setLaunchingId(null);
  };

  const confirmBatch = () => {
    let criados = 0;
    pendentes.forEach(({ movimentacao }) => {
      const resultado = lancarMovimentoDeEstoque(movimentacao.id, {
        accountId: launchAccountId || undefined,
        categoryId: launchCategoryId || undefined,
      });
      if (resultado.created) criados += 1;
    });
    pushToast(
      criados > 0 ? `${criados} lançamento(s) criado(s) no financeiro.` : 'Nada novo para lançar.',
      criados > 0 ? 'success' : 'info',
    );
  };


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
    // 🎨 [INÍCIO: PÁGINA - INVENTORY - FECHAMENTO DA JANELA]
    setEntradaAberta(false);
    // 🎨 [FIM: PÁGINA - INVENTORY - FECHAMENTO DA JANELA]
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
      actions={
        <Button
          size="sm"
          variant="secondary"
          disabled={pendentes.length === 0}
          onClick={() => {
            setLaunchAccountId(contaPadrao(accounts));
            setLaunchCategoryId(categoriaDeSistema(categories, CHAVE_ESTOQUE)?.id ?? '');
            setShowBatch(true);
          }}
        >
          <Icon name="dollar" size={14} /> Lançar pendentes{pendentes.length > 0 ? ` (${pendentes.length})` : ''}
        </Button>
      }
      mobileEntryLabel={editing ? 'Editar produto' : 'Novo produto'}
      mobileEntryOpen={editing ? true : entradaAberta}
      onMobileEntryOpenChange={(aberto) => {
        setEntradaAberta(aberto);
        if (!aberto) resetForm();
      }}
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
              <MoneyInput value={form.cost} onChange={(valor) => setForm((p) => ({ ...p, cost: valor }))} invalid={!!errors.cost} />
            </Field>
            <Field label="Preço (R$)" error={errors.price}>
              <MoneyInput value={form.price} onChange={(valor) => setForm((p) => ({ ...p, price: valor }))} invalid={!!errors.price} />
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
                      <ItemActionsMenu
                        onEdit={() => startEdit(product)}
                        onDelete={() => setToDelete(product)}
                        itemLabel="produto"
                      />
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
                            .map((m) => {
                              const status = statusDoMovimento(m);
                              const isLaunching = launchingId === m.id;
                              return (
                                <div key={m.id}>
                                  <div className="flex items-center justify-between gap-3 text-xs text-gray-500 dark:text-gray-400">
                                    <span className="truncate">
                                      {formatDate(m.date)} • {MOVEMENT_LABEL[m.type]}
                                    </span>
                                    <span className="flex items-center gap-2">
                                      <span className={`font-medium ${m.type === 'out' ? 'text-red-500' : 'text-green-600 dark:text-green-400'}`}>
                                        {m.type === 'out' ? '-' : m.type === 'in' ? '+' : '='} {m.quantity}
                                      </span>
                                      {status.estado === 'lancado' && (
                                        <span className="text-[10px] uppercase tracking-wide text-green-600 dark:text-green-400">No financeiro</span>
                                      )}
                                      {status.estado === 'sem_dinheiro' && (
                                        <span className="text-[10px] text-gray-400">Não mexe no dinheiro</span>
                                      )}
                                      {status.estado === 'lancavel' && (
                                        <button
                                          onClick={() => startLaunch(m)}
                                          title="Lançar no financeiro"
                                          aria-label="Lançar no financeiro"
                                          aria-expanded={isLaunching}
                                          className="px-2 py-1 rounded-lg text-[11px] font-medium text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-900/20 transition-colors"
                                        >
                                          Lançar {formatCurrency(status.valor)}
                                        </button>
                                      )}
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

                                  {isLaunching && (
                                    <div className="mt-2 p-3 rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 space-y-3">
                                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <Field label="Conta">
                                          <Select value={launchAccountId} onChange={(e) => setLaunchAccountId(e.target.value)}>
                                            <option value="">Selecione</option>
                                            {accounts.map((account) => (
                                              <option key={account.id} value={account.id}>{account.name}</option>
                                            ))}
                                          </Select>
                                        </Field>
                                        <Field label="Categoria">
                                          <Select value={launchCategoryId} onChange={(e) => setLaunchCategoryId(e.target.value)}>
                                            <option value="">Estoque (usar/criar)</option>
                                            {categories
                                              .filter((c) => c.type === 'expense' || c.type === 'both')
                                              .map((categoria) => (
                                                <option key={categoria.id} value={categoria.id}>{categoria.name}</option>
                                              ))}
                                          </Select>
                                        </Field>
                                      </div>
                                      <p className="text-xs text-gray-500 dark:text-gray-400">
                                        {status.estado === 'lancavel' && status.natureza === 'expense' ? 'Compra vira custo' : 'Venda vira receita'}
                                        {' de '}{formatCurrency(status.estado === 'lancavel' ? status.valor : 0)} — lançamento pago.
                                      </p>
                                      <div className="flex justify-end gap-2">
                                        <Button size="sm" variant="secondary" onClick={() => setLaunchingId(null)}>Cancelar</Button>
                                        <Button size="sm" onClick={() => confirmLaunch(m)}>
                                          <Icon name="check" size={14} /> Confirmar lançamento
                                        </Button>
                                      </div>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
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

      <Modal
        isOpen={showBatch}
        onClose={() => setShowBatch(false)}
        title="Lançar pendentes no financeiro"
        size="sm"
      >
        <div className="space-y-4">
          <p className="text-sm text-gray-600 dark:text-gray-300">
            {pendentes.length} movimentação(ões) ainda sem lançamento.
            {totalCustos > 0 && <> Custos: <strong>{formatCurrency(totalCustos)}</strong>.</>}
            {totalReceitas > 0 && <> Receitas: <strong>{formatCurrency(totalReceitas)}</strong>.</>}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Conta">
              <Select value={launchAccountId} onChange={(e) => setLaunchAccountId(e.target.value)}>
                <option value="">Selecione</option>
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>{account.name}</option>
                ))}
              </Select>
            </Field>
            <Field label="Categoria">
              <Select value={launchCategoryId} onChange={(e) => setLaunchCategoryId(e.target.value)}>
                <option value="">Estoque (usar/criar)</option>
                {categories
                  .filter((c) => c.type === 'expense' || c.type === 'both')
                  .map((categoria) => (
                    <option key={categoria.id} value={categoria.id}>{categoria.name}</option>
                  ))}
              </Select>
            </Field>
          </div>
          <p className="text-xs text-gray-400 dark:text-gray-500">
            Perda, quebra e ajuste ficam de fora: não movem dinheiro.
          </p>
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => setShowBatch(false)}>Cancelar</Button>
            <Button
              onClick={() => {
                confirmBatch();
                setShowBatch(false);
              }}
            >
              <Icon name="check" size={14} /> Confirmar
            </Button>
          </div>
        </div>
      </Modal>

    </OperationalPageLayout>
  );
};
// 🎨 [FIM: PÁGINA - INVENTORY - INVENTORY PAGE]

// 🎨 [FIM: PÁGINA - INVENTORY]

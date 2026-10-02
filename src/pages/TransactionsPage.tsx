// 🎨 [INÍCIO: PÁGINA - TRANSACTIONS]
import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { useConsultaFatiada } from '../services/queries.ts';
import { garantirRecursos } from '../services/db.ts';
import { Button } from '../components/ui/Button.tsx';
import { Card } from '../components/ui/Card.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { ConfirmDialog } from '../components/ui/ConfirmDialog.tsx';
import { ItemActionsMenu } from '../components/ui/ItemActionsMenu.tsx';
import { TransactionFormModal } from '../components/forms/TransactionFormModal.tsx';
import { Icon, resolveIcon } from '../lib/icons.tsx';
import { alcanceDaRegra, ehRotuloEstrutural, fatorPreferencial, ROTULO_DO_FATOR, textoDaChave, validarChaveDaRegra } from '../lib/categorizer.ts';
import { isImported, mudancaEmLote, sourceLabel } from '../lib/transactionSource.ts';
import { useWorkspaceConfig } from '../hooks/useWorkspaceConfig.ts';
import type { Transaction } from '../types/index.ts';

/**
 * Teto de RENDERIZAÇÃO da tabela (mesmo padrão de `PreviaDoLote`).
 *
 * O resto fica a um clique no "Mostrar mais" e a contagem sempre à vista. Antes a tabela desenhava
 * SEMPRE só os 20 primeiros (`slice(0, 20)`): o cabeçalho dizia "137 transações encontradas" e as
 * outras 117 não existiam em lugar nenhum — corte fixo que mentia sobre o que havia.
 */
const LIMITE_VISIVEL = 20;

export const TransactionsPage: React.FC = () => {
  const { transactions, categories, accounts, formatCurrency, formatDate, deleteTransaction, updateTransaction, addCategoryRule, pushToast } = useApp();
  const [filter, setFilter] = useState({ type: '', category: '', account: '', status: '', search: '', origin: '' });
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [toDelete, setToDelete] = useState<Transaction | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [limite, setLimite] = useState(LIMITE_VISIVEL);
  const [bulkCategory, setBulkCategory] = useState('');
  const [bulkStatus, setBulkStatus] = useState<Transaction['status'] | ''>('');
  const [bulkPermanente, setBulkPermanente] = useState(false);
  /*
   * Padronização de vocabulário (§48): na Empresa **não existe despesa** — a saída é CUSTO.
   * O rótulo sai da configuração do ambiente, a mesma fonte das telas de Custos/Receitas.
   */
  const despesaLabel = useWorkspaceConfig().expenses.title;

  /*
   * FATIA paginada (T3 / `services/queries.ts`): a lista vem do SERVIDOR, JÁ FILTRADA (tipo,
   * categoria, conta — origem OU destino —, situação, busca e origem) e LIMITADA; "Mostrar mais"
   * aumenta o `limit`. O total vem de `GET /api/transactions/count`, com os MESMOS filtros. Assim a
   * tela não baixa o histórico inteiro só para listar.
   */
  // 🎨 [INÍCIO: PÁGINA - TRANSACTIONS - FATIA PAGINADA]
  const filtrosDaConsulta = useMemo(
    () => ({
      type: filter.type || undefined,
      categoryId: filter.category || undefined,
      accountId: filter.account || undefined,
      status: filter.status || undefined,
      search: filter.search.trim() || undefined,
      imported: filter.origin === 'imported' ? true : undefined,
      limit: limite,
    }),
    [filter, limite],
  );
  const { dados } = useConsultaFatiada<Transaction[]>('transactions', filtrosDaConsulta);
  const filteredTransactions = dados ?? [];

  const { dados: contagem } = useConsultaFatiada<{ total: number }>('transactions/count', {
    type: filter.type || undefined,
    categoryId: filter.category || undefined,
    accountId: filter.account || undefined,
    status: filter.status || undefined,
    search: filter.search.trim() || undefined,
    imported: filter.origin === 'imported' ? true : undefined,
  });
  const total = contagem?.total ?? filteredTransactions.length;
  const visiveis = filteredTransactions;
  // 🎨 [FIM: PÁGINA - TRANSACTIONS - FATIA PAGINADA]

  /*
   * Mostrar mais (`LIMITE_VISIVEL` por vez / `limit` no servidor). Trocar qualquer filtro (ou a
   * busca) volta ao primeiro lote — senão a pessoa procuraria um lançamento numa lista "esticada"
   * por um filtro anterior.
   */
  useEffect(() => { setLimite(LIMITE_VISIVEL); }, [filter]);

  /*
   * O "alcance" da regra permanente (abaixo) é um preview sobre o HISTÓRICO inteiro; a coleção
   * completa só é hidratada quando o usuário LIGA essa opção — nunca ao abrir a tela.
   */
  useEffect(() => { if (bulkPermanente) void garantirRecursos(['transactions']); }, [bulkPermanente]);

  const openNew = () => {
    setEditing(null);
    setModalOpen(true);
  };
  const openEdit = (t: Transaction) => {
    setEditing(t);
    setModalOpen(true);
  };

  const toggleSelected = (id: string) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const allSelected = filteredTransactions.length > 0 && selected.length === filteredTransactions.length;

  const toggleAll = () =>
    setSelected(allSelected ? [] : filteredTransactions.map((t) => t.id));

  /**
   * Fator comum às selecionadas (§45): só dá para "tornar permanente" quando TODAS
   * apontam para o mesmo estabelecimento/pessoa/instituição — senão a regra pegaria
   * coisas diferentes.
   */
  const fatorComum = useMemo(() => {
    const selecionadas = filteredTransactions.filter((t) => selected.includes(t.id));
    if (selecionadas.length === 0) return undefined;
    const fatores = selecionadas.map((t) => fatorPreferencial(t.counterparties));
    const primeiro = fatores[0];
    if (!primeiro) return undefined;
    const mesmo = fatores.every((f) => f && f.kind === primeiro.kind && f.name === primeiro.name);
    return mesmo ? primeiro : undefined;
  }, [filteredTransactions, selected]);

  /**
   * A MESMA validação do modal (`validarChaveDaRegra`): antes, a seleção em lote não passava
   * por nenhuma checagem — dava para criar uma regra que o servidor recusaria (ou uma frase
   * longa que nunca casaria).
   */
  const erroDaChaveEmLote = fatorComum ? validarChaveDaRegra(fatorComum.name) : undefined;
  const podeTornarPermanenteEmLote = Boolean(fatorComum) && !erroDaChaveEmLote;
  /** Alcance da palavra comum (mesmo motor do modal) — o usuário vê o efeito antes de aplicar. */
  const alcanceEmLote = useMemo(
    () =>
      bulkPermanente && fatorComum && podeTornarPermanenteEmLote
        ? alcanceDaRegra(fatorComum.name, transactions, 'both')
        : null,
    [bulkPermanente, fatorComum, podeTornarPermanenteEmLote, transactions],
  );

  /** Alvos selecionados, já resolvidos para lançamentos (o estado guarda só os ids). */
  const alvosSelecionados = (): Transaction[] =>
    filteredTransactions.filter((t) => selected.includes(t.id));

  const applyBulkCategory = () => {
    if (!bulkCategory) return;
    // `mudancaEmLote` preserva os FATOS de cada alvo (§50): o lote não é um caminho paralelo
    // de edição — o que é do usuário muda, o resto (valor/data/tipo/conta) segue intocado.
    mudancaEmLote(alvosSelecionados(), { categoryId: bulkCategory }).forEach(updateTransaction);

    if (bulkPermanente && fatorComum && podeTornarPermanenteEmLote) {
      void addCategoryRule({
        kind: fatorComum.kind,
        pattern: textoDaChave(fatorComum.name),
        categoryId: bulkCategory,
        type: 'both',
        counterpartyId: fatorComum.id,
        applyNow: true,
      })
        .then((resultado) =>
          pushToast(
            resultado.applied > 0
              ? `Regra criada: ${resultado.applied} lançamento(s) reclassificado(s)${
                  (resultado.ignored ?? 0) > 0
                    ? ` · ${resultado.ignored} ignorado(s) porque você já editou`
                    : ''
                }.`
              : 'Categorização permanente criada.',
            'success',
          ),
        )
        .catch((falha) => pushToast(falha instanceof Error ? falha.message : String(falha), 'error'));
    }

    setSelected([]);
    setBulkCategory('');
    setBulkPermanente(false);
  };

  /**
   * Situação em LOTE: corrigir "pendente → pago" (ou o inverso) é decisão do usuário (§50) e o
   * lote passa pelo MESMO `mudancaEmLote` — valor, data, tipo e conta de cada alvo seguem
   * intocados, como no modal.
   */
  const applyBulkStatus = () => {
    if (!bulkStatus) return;
    mudancaEmLote(alvosSelecionados(), { status: bulkStatus }).forEach(updateTransaction);
    setSelected([]);
    setBulkStatus('');
  };

  const deleteSelected = () => {
    selected.forEach((id) => deleteTransaction(id));
    setSelected([]);
  };

  const inputClass =
    'px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-indigo-500 outline-none';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Transações</h1>
          <p className="text-gray-500 dark:text-gray-400">{total} transações encontradas</p>
        </div>
        <Button size="sm" className="w-full sm:w-auto" onClick={openNew}>
          <Icon name="add" size={16} /> Nova Transação
        </Button>
      </div>

      {/* Filters */}
      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <input type="text" placeholder="Buscar..." value={filter.search} onChange={(e) => setFilter({ ...filter, search: e.target.value })} className={inputClass} />
          <select value={filter.type} onChange={(e) => setFilter({ ...filter, type: e.target.value })} className={inputClass}>
            <option value="">Todos os tipos</option>
            <option value="income">Receitas</option>
            <option value="expense">{despesaLabel}</option>
            <option value="transfer">Transferências</option>
          </select>
          <select value={filter.category} onChange={(e) => setFilter({ ...filter, category: e.target.value })} className={inputClass}>
            <option value="">Todas categorias</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select value={filter.account} onChange={(e) => setFilter({ ...filter, account: e.target.value })} className={inputClass}>
            <option value="">Todas contas</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <select value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value })} className={inputClass}>
            <option value="">Todos status</option>
            <option value="paid">Pago</option>
            <option value="pending">Pendente</option>
            <option value="overdue">Atrasado</option>
          </select>
          <select value={filter.origin} onChange={(e) => setFilter({ ...filter, origin: e.target.value })} className={inputClass}>
            <option value="">Todas as origens</option>
            <option value="imported">Importadas</option>
          </select>
        </div>
      </Card>

      {selected.length > 0 && (
        <Card className="p-4">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm font-medium text-gray-700 dark:text-gray-200">
              {selected.length} selecionada(s)
            </span>
            <select value={bulkCategory} onChange={(e) => setBulkCategory(e.target.value)} className={inputClass}>
              <option value="">Definir categoria...</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <Button size="sm" onClick={applyBulkCategory} disabled={!bulkCategory}>
              <Icon name="check" size={14} /> Aplicar categoria
            </Button>
            <select
              value={bulkStatus}
              onChange={(e) => setBulkStatus(e.target.value as Transaction['status'] | '')}
              className={inputClass}
              title="Situação do lançamento (pago, pendente, atrasado, cancelado)"
            >
              <option value="">Definir situação...</option>
              <option value="paid">Pago/Recebido</option>
              <option value="pending">Pendente</option>
              <option value="overdue">Atrasado</option>
              <option value="cancelled">Cancelado</option>
            </select>
            <Button size="sm" onClick={applyBulkStatus} disabled={!bulkStatus}>
              <Icon name="check" size={14} /> Aplicar situação
            </Button>
            <label
              className={`flex items-center gap-2 text-xs ${podeTornarPermanenteEmLote ? 'text-gray-600 dark:text-gray-300' : 'text-gray-400 dark:text-gray-500'}`}
              title={
                fatorComum
                  ? erroDaChaveEmLote
                  : 'Selecione lançamentos do mesmo estabelecimento/pessoa'
              }
            >
              <input
                type="checkbox"
                checked={bulkPermanente}
                disabled={!podeTornarPermanenteEmLote}
                onChange={(e) => setBulkPermanente(e.target.checked)}
                className="w-3.5 h-3.5 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-50"
              />
              Tornar permanente
              {fatorComum ? ` (${ROTULO_DO_FATOR[fatorComum.kind]}: ${fatorComum.name})` : ''}
            </label>
            {/*
              Mesmo critério do modal (§45): a escolha da palavra é do usuário. Aqui avisamos
              quando ela é o nome de um MEIO DE PAGAMENTO — a regra tende a alcançar lançamentos
              de contrapartes diferentes — e mostramos o alcance antes de aplicar.
            */}
            {fatorComum && ehRotuloEstrutural(fatorComum.name) && !erroDaChaveEmLote && (
              <span className="text-xs text-amber-700 dark:text-amber-300">
                “{fatorComum.name}” é o nome de um meio de pagamento: vai pegar lançamentos de
                origens diferentes ({alcanceEmLote?.total ?? 0} lançamento(s) já existente(s)).
              </span>
            )}
            <Button size="sm" variant="danger" onClick={deleteSelected}>
              <Icon name="trash" size={14} /> Excluir selecionadas
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSelected([])}>Limpar seleção</Button>
          </div>
        </Card>
      )}

      {/* Transactions Table */}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50 dark:bg-gray-700/50">
              <tr>
                <th className="w-10 px-4 py-3">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={toggleAll}
                    aria-label="Selecionar todas"
                    className="w-4 h-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                  />
                </th>
                <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">Data</th>
                <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">Descrição</th>
                <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase hidden sm:table-cell">Categoria</th>
                <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase hidden md:table-cell">Conta</th>
                <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase hidden lg:table-cell">Status</th>
                <th className="text-right px-4 py-3 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">Valor</th>
                <th className="text-right px-4 py-3 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
              {visiveis.map((t) => {
                const cat = categories.find((c) => c.id === t.categoryId);
                // Transferência de um lado só (§47): sem origem, a conta exibida é o destino.
                const acc = accounts.find((a) => a.id === t.accountId)
                  ?? accounts.find((a) => a.id === t.toAccountId);
                return (
                  <tr key={t.id} className="hover:bg-gray-50 dark:hover:bg-gray-700/30 transition-colors">
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        checked={selected.includes(t.id)}
                        onChange={() => toggleSelected(t.id)}
                        aria-label={`Selecionar ${t.description}`}
                        className="w-4 h-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                      />
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-600 dark:text-gray-300">{formatDate(t.date)}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span className="text-gray-400"><Icon name={resolveIcon(cat?.icon || 'wallet')} size={18} /></span>
                        <div>
                          <p className="text-sm font-medium text-gray-900 dark:text-white">{t.description}</p>
                          <div className="flex flex-wrap items-center gap-1 mt-0.5">
                            {/* Rótulo da ORIGEM (§46): dá a trilha sem depender da tag. */}
                            {isImported(t) && (
                              <span className="px-1.5 py-0.5 text-xs bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-300 rounded">
                                {sourceLabel(t.source)}
                              </span>
                            )}
                            {t.tags.filter((tag) => tag !== 'importado').map((tag) => (
                              <span key={tag} className="px-1.5 py-0.5 text-xs bg-gray-100 dark:bg-gray-700 text-gray-500 rounded">{tag}</span>
                            ))}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 hidden sm:table-cell">{cat?.name || '-'}</td>
                    <td className="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 hidden md:table-cell">{acc?.name || '-'}</td>
                    <td className="px-4 py-3 hidden lg:table-cell">
                      <span className={`px-2 py-1 text-xs rounded-full font-medium ${
                        t.status === 'paid' ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' :
                        t.status === 'pending' ? 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400' :
                        'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'
                      }`}>
                        {t.status === 'paid' ? 'Pago' : t.status === 'pending' ? 'Pendente' : 'Atrasado'}
                      </span>
                    </td>
                    <td className={`px-4 py-3 text-sm font-semibold text-right ${t.type === 'income' ? 'text-green-600' : t.type === 'transfer' ? 'text-blue-600' : 'text-red-500'}`}>
                      {t.type === 'income' ? '+' : t.type === 'transfer' ? <Icon name="switch" size={14} className="inline -mt-0.5" /> : '-'} {formatCurrency(t.amount)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <ItemActionsMenu
                        onEdit={() => openEdit(t)}
                        onDelete={() => setToDelete(t)}
                        itemLabel="lançamento"
                        expandOnHover
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {visiveis.length < total && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-gray-100 dark:border-gray-700">
            <p className="text-xs text-gray-400 dark:text-gray-500">
              Mostrando {visiveis.length} de {total} transações.
            </p>
            <button
              type="button"
              onClick={() => setLimite((valor) => valor + LIMITE_VISIVEL)}
              className="text-xs font-medium text-indigo-600 dark:text-indigo-400 underline underline-offset-2"
            >
              Mostrar mais {Math.min(LIMITE_VISIVEL, total - visiveis.length)}
            </button>
          </div>
        )}
        {visiveis.length === 0 && (
          <EmptyState
            icon="switch"
            title="Nenhuma transação encontrada"
            description="Ajuste os filtros ou registre uma nova transação."
            action={<Button onClick={openNew}><Icon name="add" size={16} /> Adicionar transação</Button>}
          />
        )}
      </Card>

      <TransactionFormModal isOpen={modalOpen} onClose={() => setModalOpen(false)} editing={editing} />

      <ConfirmDialog
        isOpen={!!toDelete}
        title="Excluir transação"
        message={toDelete ? `Excluir "${toDelete.description}"? Esta ação não pode ser desfeita.` : ''}
        confirmLabel="Excluir"
        onConfirm={() => { if (toDelete) deleteTransaction(toDelete.id); }}
        onClose={() => setToDelete(null)}
      />
    </div>
  );
};
// 🎨 [FIM: PÁGINA - TRANSACTIONS]

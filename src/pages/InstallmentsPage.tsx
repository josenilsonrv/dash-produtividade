// 🎨 [INÍCIO: PÁGINA - INSTALLMENTS]
import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { Button } from '../components/ui/Button.tsx';
import { Card, MetricCard } from '../components/ui/Card.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { ConfirmDialog } from '../components/ui/ConfirmDialog.tsx';
import { FormModal } from '../components/ui/FormModal.tsx';
import { Field, Input, MoneyInput } from '../components/ui/Field.tsx';
import { Icon } from '../lib/icons.tsx';
import { downloadText, toCsv } from '../lib/download.ts';
import { formatMonthLabel, getCurrentMonth, monthsFromDates } from '../lib/format.ts';
import { fetchInstallments } from '../services/analytics.ts';
import { estaCancelada } from '../lib/installments.ts';
import type { InstallmentGroup } from '../lib/installments.ts';

/** Parcelamentos: agrupa transações por `installmentGroup` e mostra o progresso. */
export const InstallmentsPage: React.FC = () => {
  const { categories, currentWorkspace, anteciparParcelas, cancelarParcelas, editarParcelas, formatCurrency, formatDate } = useApp();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [editGroup, setEditGroup] = useState<InstallmentGroup | null>(null);
  const [editForm, setEditForm] = useState({ description: '', amount: '0,00' });
  const [confirm, setConfirm] = useState<{ kind: 'advance' | 'cancel'; group: InstallmentGroup } | null>(null);

  /*
   * GRUPOS do SERVIDOR (§4 da fase 3): a tela NÃO baixa a coleção de transações inteira.
   * `GET /api/analytics/installments` devolve os grupos PRONTOS (mesma conta de
   * `buildInstallmentGroups` — paridade em `backend/tests/test_installments_parity.py`). Depois de
   * antecipar/cancelar/editar, `versao` refaz a busca (a ação é de domínio no servidor).
   */
  // 🎨 [INÍCIO: PÁGINA - INSTALLMENTS - GRUPOS DO SERVIDOR]
  const [grupos, setGrupos] = useState<InstallmentGroup[] | null>(null);
  const [versao, setVersao] = useState(0);
  useEffect(() => {
    let ativo = true;
    fetchInstallments(currentWorkspace.id)
      .then((payload) => { if (ativo) setGrupos(payload); })
      .catch(() => {
        // Sem rede/erro: fica o último payload conhecido (ou vazio até a primeira resposta).
      });
    return () => { ativo = false; };
  }, [currentWorkspace.id, versao]);
  const groups = grupos ?? [];
  // 🎨 [FIM: PÁGINA - INSTALLMENTS - GRUPOS DO SERVIDOR]

  const activeGroups = groups.filter((g) => g.remaining > 0);
  const monthlyCommitted = activeGroups.reduce((s, g) => s + g.monthly, 0);
  const totalPaid = groups.reduce((s, g) => s + g.paidAmount, 0);
  const totalRemaining = groups.reduce((s, g) => s + g.remaining, 0);

  const openEdit = (group: InstallmentGroup) => {
    setEditForm({ description: group.title, amount: String(group.monthly) });
    setEditGroup(group);
  };

  const editAmount = Number(editForm.amount.replace(',', '.'));
  const canApplyEdit = !!editForm.description.trim() && editAmount > 0;

  /**
   * Antecipar = QUITAÇÃO REAL no ciclo em que ela acontece (§9/A + Modelo 1): ação de domínio no
   * servidor. No CARTÃO, traz as parcelas para o ciclo e paga a fatura daquele ciclo (o `status`
   * da compra não muda); SEM cartão, realiza a parcela com efeito no caixa.
   */
  const handleAdvance = () => {
    if (!confirm) return;
    const transactionIds = confirm.group.openItems.map((item) => item.id);
    setConfirm(null);
    void anteciparParcelas({ transactionIds }).then(() => setVersao((v) => v + 1)).catch(() => {});
  };

  /**
   * Cancelar futuras = ação de DOMÍNIO no servidor. `status` de lançamento importado é FATO (§50),
   * então o `updateTransaction` recebia 409 e a parcela voltava na sincronização seguinte. No
   * cartão ela sai do ciclo (fatura/limite recalculam) e a conta NÃO muda.
   */
  const handleCancelFuture = () => {
    if (!confirm) return;
    const transactionIds = confirm.group.openItems.map((item) => item.id);
    setConfirm(null);
    void cancelarParcelas({ transactionIds }).then(() => setVersao((v) => v + 1)).catch(() => {});
  };

  /**
   * Editar futuras = ação de DOMÍNIO no servidor (o VALOR também é FATO para importado, §50).
   * A composição "<base> - Parcela N/M" acontece no servidor, num lugar só.
   */
  const handleEditFuture = () => {
    if (!editGroup || !canApplyEdit) return;
    const transactionIds = editGroup.openItems.map((item) => item.id);
    setEditGroup(null);
    void editarParcelas({
      transactionIds,
      descriptionBase: editForm.description.trim(),
      amount: editAmount,
    }).then(() => setVersao((v) => v + 1)).catch(() => {});
  };

  const months = useMemo(
    () => monthsFromDates(groups.flatMap((g) => g.items.map((i) => i.date))),
    [groups],
  );
  const month = months[0] ?? getCurrentMonth();
  /*
   * "Parcela paga no mês" pelo CONTRATO (§9/A): o servidor já resolve a quitação por CICLO de fatura
   * — o que NÃO está em `openItems` e não foi cancelado está quitado.
   */
  const idsAbertos = useMemo(
    () => new Set(groups.flatMap((g) => g.openItems.map((i) => i.id))),
    [groups],
  );
  const paidThisMonth = useMemo(
    () =>
      groups
        .flatMap((g) => g.items)
        .filter((i) => i.date.startsWith(month) && !estaCancelada(i) && !idsAbertos.has(i.id)),
    [groups, month, idsAbertos],
  );

  const handleExport = () => {
    const rows: (string | number)[][] = [['Parcelamento', 'Parcela', 'Total', 'Data', 'Status', 'Valor']];
    groups.forEach((g) =>
      g.items.forEach((i) =>
        rows.push([g.title, i.installmentNumber ?? '-', g.total, i.date, i.status, i.amount]),
      ),
    );
    downloadText('parcelamentos.csv', toCsv(rows), 'text/csv;charset=utf-8');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Parcelamentos</h1>
          <p className="text-gray-500 dark:text-gray-400">
            {activeGroups.length} parcelamento(s) ativo(s) • {paidThisMonth.length} parcela(s) paga(s) em {formatMonthLabel(month)}
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={handleExport} disabled={groups.length === 0}>
          <Icon name="file" size={14} /> Exportar
        </Button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard title="Comprometido/mês" value={formatCurrency(monthlyCommitted)} icon="calendar" color="#3b82f6" />
        <MetricCard title="Total já pago" value={formatCurrency(totalPaid)} icon="check" color="#22c55e" />
        <MetricCard title="Saldo devedor" value={formatCurrency(totalRemaining)} icon="trendingDown" color="#ef4444" />
        <MetricCard title="Grupos ativos" value={String(activeGroups.length)} icon="creditCard" color="#0ea5e9" />
      </div>

      {groups.length === 0 ? (
        <Card className="p-6">
          <EmptyState
            icon="creditCard"
            title="Nenhum parcelamento encontrado"
            description="Compras parceladas aparecem aqui automaticamente a partir das transações."
          />
        </Card>
      ) : (
        <div className="space-y-4">
          {groups.map((g) => {
            const progress = g.total > 0 ? (g.paid / g.total) * 100 : 0;
            const isOpen = expanded === g.id;
            return (
              <Card key={g.id} className="p-5">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-900 dark:text-white truncate">{g.title}</p>
                    <p className="text-sm text-gray-500">
                      {g.paid}/{g.total} parcelas • {formatCurrency(g.monthly)}/mês
                    </p>
                  </div>
                  <div className="flex items-center gap-4">
                    <div className="text-right">
                      <p className="text-xs text-gray-500">Saldo devedor</p>
                      <p className="text-sm font-semibold text-gray-900 dark:text-white">{formatCurrency(g.remaining)}</p>
                    </div>
                    {g.openItems.length > 0 && (
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => setConfirm({ kind: 'advance', group: g })}
                          title="Antecipar parcelas"
                          aria-label="Antecipar parcelas"
                          className="p-2 rounded-lg text-gray-400 hover:text-green-600 hover:bg-green-50 dark:hover:bg-green-900/20 transition-colors"
                        >
                          <Icon name="check" size={16} />
                        </button>
                        <button
                          onClick={() => openEdit(g)}
                          title="Editar parcelas futuras"
                          aria-label="Editar parcelas futuras"
                          className="p-2 rounded-lg text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-colors"
                        >
                          <Icon name="edit" size={16} />
                        </button>
                        <button
                          onClick={() => setConfirm({ kind: 'cancel', group: g })}
                          title="Cancelar parcelas futuras"
                          aria-label="Cancelar parcelas futuras"
                          className="p-2 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                        >
                          <Icon name="close" size={16} />
                        </button>
                      </div>
                    )}
                    <button
                      onClick={() => setExpanded(isOpen ? null : g.id)}
                      title={isOpen ? 'Recolher parcelas' : 'Ver parcelas'}
                      aria-label={isOpen ? 'Recolher parcelas' : 'Ver parcelas'}
                      className="p-2 rounded-lg text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-colors"
                    >
                      <Icon name={isOpen ? 'chevronUp' : 'chevronDown'} size={18} />
                    </button>
                  </div>
                </div>

                <div className="mt-3">
                  <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2.5">
                    <div className="h-2.5 rounded-full bg-indigo-600 transition-all duration-500" style={{ width: `${Math.min(progress, 100)}%` }} />
                  </div>
                  <p className="text-right text-xs text-gray-500 mt-1">{progress.toFixed(0)}% pago</p>
                </div>

                {isOpen && (
                  <div className="mt-4 pt-4 border-t border-gray-100 dark:border-gray-700 space-y-2">
                    {g.items.map((i) => (
                      <div key={i.id} className="flex items-center justify-between gap-3 text-sm">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-semibold ${
                            i.status === 'paid'
                              ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
                              : 'bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-300'
                          }`}>
                            {i.installmentNumber ?? '-'}
                          </span>
                          <span className="text-gray-600 dark:text-gray-300 truncate">
                            {categories.find((c) => c.id === i.categoryId)?.name ?? 'Parcela'} • {formatDate(i.date)}
                          </span>
                        </div>
                        <span className={`font-medium whitespace-nowrap ${i.status === 'paid' ? 'text-green-600' : 'text-gray-500'}`}>
                          {formatCurrency(i.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        isOpen={!!confirm}
        title={confirm?.kind === 'advance' ? 'Antecipar parcelas' : 'Cancelar parcelas futuras'}
        message={
          confirm
            ? confirm.kind === 'advance'
              ? `Quitar agora ${confirm.group.openItems.length} parcela(s) de "${confirm.group.title}" (${formatCurrency(confirm.group.remaining)})? No cartão, elas entram no ciclo atual e a fatura do ciclo é paga uma vez; sem cartão, elas são realizadas no caixa.`
              : `Cancelar ${confirm.group.openItems.length} parcela(s) em aberto de "${confirm.group.title}"? As já pagas continuam no histórico.`
            : ''
        }
        confirmLabel={confirm?.kind === 'advance' ? 'Antecipar' : 'Cancelar parcelas'}
        onConfirm={confirm?.kind === 'advance' ? handleAdvance : handleCancelFuture}
        onClose={() => setConfirm(null)}
      />

      <FormModal
        isOpen={!!editGroup}
        onClose={() => setEditGroup(null)}
        title="Editar parcelas futuras"
        onSubmit={handleEditFuture}
        canSubmit={canApplyEdit}
        submitLabel="Aplicar às futuras"
        size="sm"
      >
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Aplica a {editGroup?.openItems.length ?? 0} parcela(s) em aberto. As já pagas não são alteradas.
        </p>
        <Field label="Descrição">
          <Input
            value={editForm.description}
            onChange={(e) => setEditForm((prev) => ({ ...prev, description: e.target.value }))}
          />
        </Field>
        <Field label="Valor de cada parcela (R$)">
          <MoneyInput
            value={editForm.amount}
            onChange={(valor) => setEditForm((prev) => ({ ...prev, amount: valor }))}
          />
        </Field>
      </FormModal>
    </div>
  );
};
// 🎨 [FIM: PÁGINA - INSTALLMENTS]

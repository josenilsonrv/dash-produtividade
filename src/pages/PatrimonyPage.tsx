// 🎨 [INÍCIO: PÁGINA - PATRIMONY]
import { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { ConfirmDialog } from '../components/ui/ConfirmDialog.tsx';
import { Field, Input, MoneyInput, Select } from '../components/ui/Field.tsx';
import { SegmentedControl } from '../components/ui/SegmentedControl.tsx';
import { OperationalPageLayout } from '../components/layout/OperationalPageLayout.tsx';
import { QuickEntryPanel } from '../components/layout/QuickEntryPanel.tsx';
import { DataListPanel } from '../components/layout/DataListPanel.tsx';
import { PageMetrics } from '../components/layout/PageMetrics.tsx';
import { Icon } from '../lib/icons.tsx';
import { PatrimonyMovementModal } from '../components/forms/PatrimonyMovementModal.tsx';
import { buildPatrimony, PATRIMONY_CATEGORY_LABEL } from '../lib/patrimony.ts';
import { openCardAmount } from '../lib/creditCardStatements.ts';
import type { PatrimonyCategory, PatrimonyItem } from '../types/index.ts';

const ASSET_CATEGORIES: PatrimonyCategory[] = ['property', 'vehicle', 'otherAsset'];
const LIABILITY_CATEGORIES: PatrimonyCategory[] = ['loan', 'financing', 'debt'];

/**
 * Patrimônio (§22): Ativos − Passivos = Patrimônio Líquido.
 * Bancos e investimentos são DERIVADOS das contas/carteira (não são digitados de novo).
 */
export const PatrimonyPage: React.FC = () => {
  const {
    accounts, investments, cards, transactions, patrimonyItems, cardStatementPayments,
    addPatrimonyItem, deletePatrimonyItem, formatCurrency,
  } = useApp();

  const [kind, setKind] = useState<'asset' | 'liability'>('asset');
  const [name, setName] = useState('');
  const [category, setCategory] = useState<PatrimonyCategory>('property');
  const [amount, setAmount] = useState('0,00');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [toDelete, setToDelete] = useState<PatrimonyItem | null>(null);
  /** MOVIMENTAÇÃO (§22): aporte/resgate do ITEM escolhido (ativos). */
  const [movendo, setMovendo] = useState<PatrimonyItem | null>(null);

  // Fatura aberta dos cartões entra como PASSIVO (mesma fonte do módulo de cartões).
  const cardDebt = useMemo(
    () => cards.reduce((sum, card) => sum + openCardAmount(card, transactions, cardStatementPayments), 0),
    [cards, transactions, cardStatementPayments],
  );

  const snapshot = useMemo(
    () => buildPatrimony(accounts, investments, patrimonyItems, cardDebt),
    [accounts, investments, patrimonyItems, cardDebt],
  );

  const categories = kind === 'asset' ? ASSET_CATEGORIES : LIABILITY_CATEGORIES;

  const assetItems = patrimonyItems.filter((i) => i.kind === 'asset');
  const liabilityItems = patrimonyItems.filter((i) => i.kind === 'liability');
  const manualItems = kind === 'asset' ? assetItems : liabilityItems;

  const handleKind = (next: 'asset' | 'liability') => {
    setKind(next);
    setCategory(next === 'asset' ? ASSET_CATEGORIES[0] : LIABILITY_CATEGORIES[0]);
  };

  const handleSubmit = () => {
    const next: Record<string, string> = {};
    if (!name.trim()) next.name = 'Informe o nome.';
    const value = Number(amount.replace(',', '.'));
    if (!value || value <= 0) next.amount = 'Informe um valor maior que zero.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    addPatrimonyItem({ kind, name: name.trim(), category, amount: value });
    setName('');
    setAmount('');
    setErrors({});
  };

  return (
    <OperationalPageLayout
      title="Patrimônio"
      description="Ativos − Passivos = Patrimônio Líquido do workspace ativo"
      mobileEntryLabel="Novo item"
      aside={
        <QuickEntryPanel title="Novo Item" onSubmit={handleSubmit} submitLabel="Adicionar">
          <SegmentedControl
            ariaLabel="Tipo"
            fullWidth
            size="sm"
            options={[
              { value: 'asset', label: 'Ativo' },
              { value: 'liability', label: 'Passivo' },
            ]}
            value={kind}
            onChange={(value) => handleKind(value as 'asset' | 'liability')}
          />

          <Field label="Nome" error={errors.name}>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={kind === 'asset' ? 'Ex: Apartamento' : 'Ex: Financiamento do carro'}
              invalid={!!errors.name}
            />
          </Field>

          <Field label="Categoria">
            <Select value={category} onChange={(e) => setCategory(e.target.value as PatrimonyCategory)}>
              {categories.map((c) => (
                <option key={c} value={c}>{PATRIMONY_CATEGORY_LABEL[c]}</option>
              ))}
            </Select>
          </Field>

          <Field label="Valor (R$)" error={errors.amount}>
            <MoneyInput
              value={amount}
              onChange={setAmount}
              invalid={!!errors.amount}
            />
          </Field>

          <p className="text-xs text-gray-400 dark:text-gray-500">
            Bancos e investimentos entram automaticamente pelo saldo das contas e pela carteira.
          </p>
        </QuickEntryPanel>
      }
    >
      <DataListPanel
        metrics={
          <PageMetrics
            items={[
              { label: 'Ativos', value: formatCurrency(snapshot.assets), tone: 'positive' },
              {
                label: 'Passivos',
                value: formatCurrency(snapshot.liabilities),
                tone: snapshot.liabilities > 0 ? 'negative' : 'default',
              },
              {
                label: 'Patrimônio líquido',
                value: formatCurrency(snapshot.net),
                tone: snapshot.net >= 0 ? 'brand' : 'negative',
              },
            ]}
          />
        }
        filters={
          <p className="text-sm text-gray-500 dark:text-gray-400">
            {assetItems.length + liabilityItems.length} item(ns) manual(is) • {manualItems.length} de {kind === 'asset' ? 'ativos' : 'passivos'}
          </p>
        }
      >
        <div className="space-y-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-400 mb-2">Ativos</p>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="text-gray-600 dark:text-gray-300">
                  Bancos e contas <span className="text-xs text-gray-400">(derivado)</span>
                </span>
                <span className="font-medium text-gray-900 dark:text-white whitespace-nowrap">
                  {formatCurrency(snapshot.bankTotal)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="text-gray-600 dark:text-gray-300">
                  Investimentos <span className="text-xs text-gray-400">(derivado)</span>
                </span>
                <span className="font-medium text-gray-900 dark:text-white whitespace-nowrap">
                  {formatCurrency(snapshot.investmentTotal)}
                </span>
              </div>
              {assetItems.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-3 text-sm">
                  <span className="text-gray-600 dark:text-gray-300 truncate">
                    {item.name}{' '}
                    <span className="text-xs text-gray-400">({PATRIMONY_CATEGORY_LABEL[item.category]})</span>
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="font-medium text-gray-900 dark:text-white whitespace-nowrap">
                      {formatCurrency(item.amount)}
                    </span>
                    {/* MOVIMENTAÇÃO (§22): aporte (dinheiro vira patrimônio) ou resgate (o
                        patrimônio volta a ser dinheiro). Só para ATIVOS — passivo se paga por
                        despesa, não por movimentação. */}
                    <button
                      onClick={() => setMovendo(item)}
                      title="Movimentar (aporte ou resgate)"
                      aria-label="Movimentar item de patrimônio"
                      className="p-1 rounded-lg text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-colors"
                    >
                      <Icon name="switch" size={14} />
                    </button>
                    <button
                      onClick={() => setToDelete(item)}
                      title="Excluir"
                      aria-label="Excluir item"
                      className="p-1 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                    >
                      <Icon name="trash" size={14} />
                    </button>
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-gray-200/80 dark:border-gray-700/70">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-400 mb-2">Passivos</p>
            {snapshot.cardDebt === 0 && liabilityItems.length === 0 ? (
              <EmptyState
                icon="badgeCheck"
                title="Nenhum passivo registrado"
                description="Empréstimos, financiamentos e dívidas entram aqui."
              />
            ) : (
              <div className="space-y-1.5">
                {snapshot.cardDebt > 0 && (
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="text-gray-600 dark:text-gray-300">
                      Fatura de cartões <span className="text-xs text-gray-400">(em aberto)</span>
                    </span>
                    <span className="font-medium text-red-500 whitespace-nowrap">{formatCurrency(snapshot.cardDebt)}</span>
                  </div>
                )}
                {liabilityItems.map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-3 text-sm">
                    <span className="text-gray-600 dark:text-gray-300 truncate">
                      {item.name}{' '}
                      <span className="text-xs text-gray-400">({PATRIMONY_CATEGORY_LABEL[item.category]})</span>
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="font-medium text-red-500 whitespace-nowrap">{formatCurrency(item.amount)}</span>
                      <button
                        onClick={() => setToDelete(item)}
                        title="Excluir"
                        aria-label="Excluir item"
                        className="p-1 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                      >
                        <Icon name="trash" size={14} />
                      </button>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </DataListPanel>

      <PatrimonyMovementModal
        isOpen={!!movendo}
        onClose={() => setMovendo(null)}
        alvo="patrimonyItem"
        alvoId={movendo?.id ?? ''}
        nome={movendo?.name ?? ''}
        valorAtual={movendo?.amount ?? 0}
        tipos={['aporte', 'resgate']}
      />

      <ConfirmDialog
        isOpen={!!toDelete}
        title="Excluir item"
        message={toDelete ? `Excluir "${toDelete.name}" do patrimônio?` : ''}
        confirmLabel="Excluir"
        onConfirm={() => { if (toDelete) deletePatrimonyItem(toDelete.id); }}
        onClose={() => setToDelete(null)}
      />
    </OperationalPageLayout>
  );
};

// 🎨 [FIM: PÁGINA - PATRIMONY]

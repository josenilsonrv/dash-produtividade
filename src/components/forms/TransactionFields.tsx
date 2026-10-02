// 🎨 [INÍCIO: COMPONENTE - TRANSACTIONFIELDS]
import { useMemo } from 'react';
import { Field, Input, MoneyInput, Select, Textarea } from '../ui/Field.tsx';
import { Icon } from '../../lib/icons.tsx';
import type { IconName } from '../../lib/icons.tsx';
import { useApp } from '../../context/AppContext.tsx';
import { useWorkspaceConfig } from '../../hooks/useWorkspaceConfig.ts';
import type { TransactionFormState } from '../../lib/transactionForm.ts';
import { STATUS_LABEL } from '../../lib/financeRules.ts';
import { dividirEmParcelas, LIMITE_DE_PARCELAS } from '../../lib/installments.ts';
import { valorDaMoeda } from '../../lib/money.ts';
import type { Transaction } from '../../types/index.ts';

const TYPE_TABS: { value: Transaction['type']; label: string; icon: IconName }[] = [
  { value: 'expense', label: 'Despesa', icon: 'trendingDown' },
  { value: 'income', label: 'Receita', icon: 'trendingUp' },
  { value: 'transfer', label: 'Transferência', icon: 'switch' },
];

// 🎨 [INÍCIO: COMPONENTE - TRANSACTIONFIELDS - TRANSACTION FIELDS PROPS]
export interface TransactionFieldsProps {
  form: TransactionFormState;
  errors: Record<string, string>;
  onChange: <K extends keyof TransactionFormState>(key: K, value: TransactionFormState[K]) => void;
  /** Mostra o seletor Despesa/Receita/Transferência (oculto quando a página já define o tipo). */
  showTypeTabs?: boolean;
  showCard?: boolean;
  /** Mostra o centro de custo (Empresa). */
  showCostCenter?: boolean;
  /** Mostra os checkboxes Fixa/Recorrente (oculto quando a página usa um seletor próprio). */
  showFixedFlags?: boolean;
  /** `grid`: duas colunas no desktop (modal). `stack`: uma coluna (painel estreito). */
  layout?: 'grid' | 'stack';
  /** Rótulo do campo de data (ex.: "Vencimento" para despesas fixas). */
  dateLabel?: string;
  /**
   * Trava os FATOS do extrato (§50): valor, data e cartão. Usado ao editar um lançamento
   * IMPORTADO — o que aconteceu não se reescreve. O **tipo**, a **conta de origem** e o **destino**
   * NÃO entram: são a organização do usuário. A **situação** (`status`) também não: corrigir
   * "pendente → pago" é
   * decisão de quem organiza.
   */
  lockFacts?: boolean;
}

/**
 * Campos do lançamento financeiro, compartilhados pelo `TransactionFormModal`
 * e pelo cadastro rápido das páginas operacionais.
 */
// 🎨 [FIM: COMPONENTE - TRANSACTIONFIELDS - TRANSACTION FIELDS PROPS]
// 🎨 [INÍCIO: COMPONENTE - TRANSACTIONFIELDS - TRANSACTION FIELDS]
export const TransactionFields: React.FC<TransactionFieldsProps> = ({
  form,
  errors,
  onChange,
  showTypeTabs = true,
  showCard = true,
  showCostCenter = false,
  showFixedFlags = true,
  layout = 'grid',
  dateLabel = 'Data',
  lockFacts = false,
}) => {
  const { categories, accounts, cards, costCenters, formatCurrency } = useApp();
  /*
   * Na EMPRESA não existe "despesa": o lançamento de saída é CUSTO (§48). O rótulo vem da
   * configuração do ambiente — a mesma fonte das telas de Custos/Receitas.
   */
  const config = useWorkspaceConfig();
  const despesaLabel = config.expenses.itemSingular === 'custo' ? 'Custo' : 'Despesa';

  const availableCategories = useMemo(
    () => categories.filter((c) => c.type === form.type || c.type === 'both'),
    [categories, form.type],
  );
  const selectedCategory = categories.find((c) => c.id === form.categoryId);

  /*
   * PRÉVIA do parcelamento: a CONTA é do SERVIDOR (`POST /api/transactions/installments/create`).
   * Abaixo do campo mostramos o **valor de cada parcela** de acordo com a quantidade digitada —
   * com o MESMO divisor (`dividirEmParcelas`, espelho do domínio). **À vista (1x) não mostra nada**:
   * o valor é o próprio total, que já está no campo. O valor sai do parser dono do dinheiro
   * (`valorDaMoeda`), então funciona com QUALQUER formato (`1.234,56`, `1234.56`, `10,00`).
   */
  const parcelas = Number(form.installments || '1');
  const parcelasValidas = Number.isInteger(parcelas) && parcelas >= 1 ? parcelas : 1;
  const valorTotal = useMemo(() => valorDaMoeda(form.amount), [form.amount]);
  const previa = useMemo(
    () => dividirEmParcelas(valorTotal, parcelasValidas, form.date),
    [valorTotal, parcelasValidas, form.date],
  );
  /** Valor de CADA parcela (à vista, o próprio total) e o da última (absorve o arredondamento). */
  const valorDaParcela = parcelasValidas > 1 ? (previa[0]?.valor ?? 0) : valorTotal;
  const ultimaParcela = parcelasValidas > 1 ? (previa[previa.length - 1]?.valor ?? 0) : valorTotal;

  const wrapper = layout === 'grid' ? 'grid grid-cols-1 sm:grid-cols-2 gap-4' : 'space-y-4';

  return (
    <>
      {showTypeTabs && (
        <div className="flex flex-wrap gap-2">
          {TYPE_TABS.map((tab) => (
            <button
              key={tab.value}
              type="button"
              onClick={() => onChange('type', tab.value)}
              className={`px-4 py-2 rounded-xl text-sm font-medium inline-flex items-center gap-1.5 transition-colors ${
                form.type === tab.value
                  ? 'bg-indigo-600 text-white'
                  : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600'
              }`}
            >
              <Icon name={tab.icon} size={14} />
              {tab.value === 'expense' ? despesaLabel : tab.label}
            </button>
          ))}
        </div>
      )}

      {/* §50: o que veio do extrato é FATO — a tela trava e explica, em vez de aceitar e recusar depois. */}
      {lockFacts && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
          <span>
            <strong>Dados importados.</strong> Valor, data e cartão vêm do extrato e não mudam. O{' '}
            <strong>tipo</strong>, a <strong>conta de origem</strong>, o <strong>destino</strong>, o{' '}
            <strong>título</strong>, a <strong>categoria</strong> e as anotações são a sua
            organização — e o vínculo com a importação fica registrado.
          </span>
        </div>
      )}

      <div className={wrapper}>
        <Field label="Descrição" error={errors.description}>
          <Input
            value={form.description}
            onChange={(e) => onChange('description', e.target.value)}
            placeholder="Ex: Supermercado"
            invalid={!!errors.description}
          />
        </Field>
        <Field label="Valor (R$)" error={errors.amount}>
          <MoneyInput
            disabled={lockFacts}
            value={form.amount}
            onChange={(valor) => onChange('amount', valor)}
            invalid={!!errors.amount}
          />
        </Field>
        <Field label={dateLabel} error={errors.date}>
          <Input
            type="date"
            disabled={lockFacts}
            value={form.date}
            onChange={(e) => onChange('date', e.target.value)}
            invalid={!!errors.date}
          />
        </Field>
        {form.type !== 'transfer' && (
          <Field label="Categoria" error={errors.categoryId}>
            <Select
              value={form.categoryId}
              onChange={(e) => {
                onChange('categoryId', e.target.value);
                onChange('subcategoryId', '');
              }}
              invalid={!!errors.categoryId}
            >
              <option value="">Selecione...</option>
              {availableCategories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </Select>
          </Field>
        )}

        {form.type !== 'transfer' && selectedCategory && selectedCategory.subcategories.length > 0 && (
          <Field label="Subcategoria">
            <Select value={form.subcategoryId} onChange={(e) => onChange('subcategoryId', e.target.value)}>
              <option value="">Nenhuma</option>
              {selectedCategory.subcategories.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </Select>
          </Field>
        )}

        {showCostCenter && form.type !== 'transfer' && (
          <Field label="Centro de custo">
            <Select value={form.costCenterId} onChange={(e) => onChange('costCenterId', e.target.value)}>
              <option value="">Nenhum</option>
              {costCenters.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </Select>
          </Field>
        )}

        <Field
          label={form.type === 'transfer' ? 'Conta de origem' : 'Conta'}
          error={errors.accountId}
          hint={
            lockFacts
              ? 'A conta de origem é a sua organização: pode ser ajustada — os dados originais do import ficam abaixo.'
              : form.status === 'paid' && !form.cardId
                ? 'Pago/Recebido sai de CONTA CORRENTE: é ela que entra no Saldo (§59).'
                : undefined
          }
        >
          <Select
            value={form.accountId}
            onChange={(e) => onChange('accountId', e.target.value)}
            invalid={!!errors.accountId}
          >
            <option value="">Selecione...</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>{a.name} - {a.institution}</option>
            ))}
          </Select>
        </Field>

        {/* 🎨 [INÍCIO: COMPONENTE - TRANSACTIONFIELDS - CONTA DE DESTINO] */}
        {form.type === 'transfer' && (
          <Field
            label="Conta de destino"
            error={errors.toAccountId}
            hint="O outro lado da transferência — pode ser a MESMA conta: é assim que se registra um crédito vindo de fora (resgate do cofrinho), que ENTRA na conta e conta como RECEITA. Mesmo em lançamento importado o destino é a sua organização; o vínculo com a importação continua registrado."
          >
            <Select
              value={form.toAccountId}
              onChange={(e) => onChange('toAccountId', e.target.value)}
              invalid={!!errors.toAccountId}
            >
              <option value="">Selecione...</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>{a.name} - {a.institution}</option>
              ))}
            </Select>
          </Field>
        )}
        {/* 🎨 [FIM: COMPONENTE - TRANSACTIONFIELDS - CONTA DE DESTINO] */}

        {showCard && form.type === 'expense' && (
          <Field
            label="Cartão (opcional)"
            hint={form.cardId ? 'Compra no cartão fica pendente até o pagamento da fatura.' : undefined}
          >
            <Select
              disabled={lockFacts}
              value={form.cardId}
              onChange={(e) => {
                onChange('cardId', e.target.value);
                // Compra no cartão só debita a conta quando a fatura é paga.
                if (e.target.value && form.status === 'paid') onChange('status', 'pending');
                // O campo "Parcelas" só existe COM cartão: limpar o cartão volta para à vista.
                if (!e.target.value) onChange('installments', '1');
              }}
            >
              <option value="">Sem cartão</option>
              {cards.map((c) => (
                <option key={c.id} value={c.id}>****{c.last4} - {c.name}</option>
              ))}
            </Select>
          </Field>
        )}

        {/*
          PARCELAS (§C/§M3): só para DESPESA **com cartão** selecionado — é a compra parcelada do
          cartão. O campo apenas ESCOLHE a quantidade: a divisão, as datas e o grupo determinístico
          são do SERVIDOR (o MESMO caminho da fatura importada). A prévia usa o espelho puro
          (`dividirEmParcelas`) para o usuário ver o valor de cada parcela ANTES de gravar.
        */}
        {/* 🎨 [INÍCIO: COMPONENTE - TRANSACTIONFIELDS - PARCELAS] */}
        {showCard && form.type === 'expense' && form.cardId && (
          <Field label="Parcelas" error={errors.installments}>
            <Input
              type="number"
              min="1"
              max={LIMITE_DE_PARCELAS}
              value={form.installments}
              onChange={(e) => onChange('installments', e.target.value)}
              invalid={!!errors.installments}
            />
            {parcelasValidas > 1 && valorTotal > 0 && (
              <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                {parcelasValidas}x de {formatCurrency(valorDaParcela)}
                {ultimaParcela !== valorDaParcela
                  ? ` — última de ${formatCurrency(ultimaParcela)}`
                  : ''}
              </p>
            )}
          </Field>
        )}
        {/* 🎨 [FIM: COMPONENTE - TRANSACTIONFIELDS - PARCELAS] */}

        <Field label="Status">
          <Select value={form.status} onChange={(e) => onChange('status', e.target.value as Transaction['status'])}>
            <option value="paid">{STATUS_LABEL.paid}</option>
            <option value="pending">{STATUS_LABEL.pending}</option>
            <option value="overdue">{STATUS_LABEL.overdue}</option>
            <option value="cancelled">{STATUS_LABEL.cancelled}</option>
          </Select>
        </Field>

        <Field label="Tags" hint="Separe por vírgula">
          <Input value={form.tags} onChange={(e) => onChange('tags', e.target.value)} placeholder="fixo, trabalho" />
        </Field>
      </div>

      <Field label="Observações">
        <Textarea
          rows={2}
          value={form.notes}
          onChange={(e) => onChange('notes', e.target.value)}
          placeholder="Opcional"
        />
      </Field>

      {showFixedFlags && (
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
            <input
              type="checkbox"
              checked={form.isFixed}
              onChange={(e) => onChange('isFixed', e.target.checked)}
              className="w-4 h-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
            />
            Fixa
          </label>
          <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
            <input
              type="checkbox"
              checked={form.isRecurring}
              onChange={(e) => onChange('isRecurring', e.target.checked)}
              className="w-4 h-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
            />
            Recorrente
          </label>
        </div>
      )}
    </>
  );
};
// 🎨 [FIM: COMPONENTE - TRANSACTIONFIELDS - TRANSACTION FIELDS]
// 🎨 [FIM: COMPONENTE - TRANSACTIONFIELDS]

// 🎨 [INÍCIO: PÁGINA - PROFITDISTRIBUTION]
import { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { ConfirmDialog } from '../components/ui/ConfirmDialog.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { Field, Input, MoneyInput, Select } from '../components/ui/Field.tsx';
import { OperationalPageLayout } from '../components/layout/OperationalPageLayout.tsx';
import { QuickEntryPanel } from '../components/layout/QuickEntryPanel.tsx';
import { DataListPanel } from '../components/layout/DataListPanel.tsx';
import { PageMetrics } from '../components/layout/PageMetrics.tsx';
import { Icon } from '../lib/icons.tsx';
import { formatMonthLabel, getCurrentMonth, todayISO } from '../lib/format.ts';
import { generateId } from '../lib/id.ts';
import { fetchDre } from '../services/analytics.ts';
import { useConsultaFatiada } from '../services/queries.ts';
import { contaPadrao } from '../services/settings.ts';
import type { DreResult } from '../lib/dre.ts';
import type { ProfitDistribution, Transaction } from '../types/index.ts';

// 🎨 [INÍCIO: PÁGINA - PROFITDISTRIBUTION - DISTRIBUTION FORM]
interface DistributionForm {
  partner: string;
  amount: string;
  date: string;
  competence: string;
  /** Conta de onde saiu o valor (§49) — perguntada na hora, decisão 1B. */
  accountId: string;
  /** Categoria e subcategoria: o "submotivo" da retirada (custo, pró-labore...). */
  categoryId: string;
  subcategoryId: string;
}

const emptyForm = (accounts: { id: string }[]): DistributionForm => ({
  partner: '',
  amount: '0,00',
  date: todayISO(),
  competence: getCurrentMonth(),
  accountId: contaPadrao(accounts),
  categoryId: '',
  subcategoryId: '',
});

/**
 * Distribuição de Lucros (§36/§49).
 *
 * A retirada entra como **despesa** (decisão do usuário): com UMA ponta só (a conta de
 * destino do sócio não está no app) o sistema **não** pode tratar como transferência — o
 * valor saiu da conta, afeta o saldo e precisa aparecer nos totais. Duas pontas conhecidas
 * continuam sendo `transfer` (como na área pessoal).
 *
 * A **categoria + subcategoria** guardam o submotivo (custo, pró-labore, retirada...).
 */
// 🎨 [FIM: PÁGINA - PROFITDISTRIBUTION - DISTRIBUTION FORM]
// 🎨 [INÍCIO: PÁGINA - PROFITDISTRIBUTION - PROFIT DISTRIBUTION PAGE]
export const ProfitDistributionPage: React.FC = () => {
  const {
    profitDistributions, categories, accounts, currentWorkspace,
    addProfitDistribution, addTransaction, deleteProfitDistribution, formatCurrency, formatDate,
  } = useApp();

  const [form, setForm] = useState<DistributionForm>(() => emptyForm(accounts));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [toDelete, setToDelete] = useState<ProfitDistribution | null>(null);
  // 🎨 [INÍCIO: PÁGINA - PROFITDISTRIBUTION - JANELA DO CELULAR]
  /*
   * Controla a janela do celular (`mobileEntryLabel`). Sem isto o layout usa o estado INTERNO e a
   * janela continuava aberta depois de salvar — o usuário cadastrava e ficava preso na modal.
   */
  const [entradaAberta, setEntradaAberta] = useState(false);
  // 🎨 [FIM: PÁGINA - PROFITDISTRIBUTION - JANELA DO CELULAR]

  const currentMonth = getCurrentMonth();
  const year = currentMonth.slice(0, 4);

  const monthTotal = profitDistributions
    .filter((d) => d.competence === currentMonth)
    .reduce((s, d) => s + d.amount, 0);
  const yearTotal = profitDistributions
    .filter((d) => d.competence.startsWith(year))
    .reduce((s, d) => s + d.amount, 0);

  // O lucro apurado vem da MESMA fonte da DRE (§F2): `GET /api/analytics/dre` do mês corrente.
  const [dre, setDre] = useState<DreResult | null>(null);
  useEffect(() => {
    let ativo = true;
    fetchDre(currentWorkspace.id, currentMonth)
      .then((payload) => { if (ativo) setDre(payload); })
      .catch(() => {
        // Sem rede/erro: fica o último payload conhecido (ou 0 até a primeira resposta).
      });
    return () => { ativo = false; };
  }, [currentWorkspace.id, currentMonth]);
  const netResult = dre?.netResult ?? 0;

  /*
   * FATIA do DIA da retirada (§T3 / `services/queries.ts`): o único uso de `transactions` aqui era a
   * idempotência (`externalId` `profit:<id>`). O lançamento nasce na data escolhida, então a fatia
   * do dia basta — sem hidratar a coleção inteira de transações.
   */
  // 🎨 [INÍCIO: PÁGINA - PROFITDISTRIBUTION - FATIA DO DIA]
  const { dados: doDiaServidor } = useConsultaFatiada<Transaction[]>('transactions', {
    from: form.date,
    to: form.date,
  });
  // 🎨 [FIM: PÁGINA - PROFITDISTRIBUTION - FATIA DO DIA]
  const partners = new Set(profitDistributions.map((d) => d.partner.toLowerCase()));

  /** Categorias de saída (custo/despesa ou ambas) — a subcategoria é o "submotivo". */
  const categoriasDeSaida = categories.filter((c) => c.type === 'expense' || c.type === 'both');
  const subcategorias = categoriasDeSaida.find((c) => c.id === form.categoryId)?.subcategories ?? [];

  const handleSubmit = () => {
    const next: Record<string, string> = {};
    if (!form.partner.trim()) next.partner = 'Informe o sócio.';
    const amount = Number(form.amount.replace(',', '.'));
    if (!amount || amount <= 0) next.amount = 'Informe um valor maior que zero.';
    if (!form.date) next.date = 'Informe a data.';
    if (!form.competence) next.competence = 'Informe a competência.';
    if (!form.accountId) next.accountId = 'Informe a conta de onde saiu o valor.';
    if (!form.categoryId) next.categoryId = 'Escolha a categoria (o submotivo da retirada).';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    const distribuicao = addProfitDistribution({
      partner: form.partner.trim(),
      amount,
      date: form.date,
      competence: form.competence,
    });

    /*
     * Lançamento da RETIRADA (§49): como só conhecemos UMA ponta (a conta de destino do
     * sócio não está no app), o valor sai da conta e entra nos totais como despesa — não
     * como transferência. O `externalId` é a chave de idempotência: registrar duas vezes o
     * mesmo recebível não duplica o lançamento.
     */
    const externalId = `profit:${distribuicao.id}`;
    if (!(doDiaServidor ?? []).some((t) => t.externalId === externalId)) {
      const lancamento: Transaction = {
        id: generateId(),
        type: 'expense',
        description: `Distribuição de lucros — ${form.partner.trim()}`,
        amount,
        date: form.date,
        categoryId: form.categoryId,
        // §M9/D1: a categoria vem da ação de SISTEMA (Distribuição de lucros) — não reclassifica.
        categorySource: 'system',
        subcategoryId: form.subcategoryId || undefined,
        accountId: form.accountId,
        status: 'paid',
        tags: ['distribuição de lucros'],
        isFixed: false,
        externalId,
        source: 'profit',
      };
      addTransaction(lancamento);
    }

    setForm((prev) => ({ ...prev, partner: '', amount: '0,00' }));
    setErrors({});
    // 🎨 [INÍCIO: PÁGINA - PROFITDISTRIBUTION - FECHAMENTO DA JANELA]
    setEntradaAberta(false);
    // 🎨 [FIM: PÁGINA - PROFITDISTRIBUTION - FECHAMENTO DA JANELA]
  };

  return (
    <OperationalPageLayout
      title="Distribuição de Lucros"
      description="Rateio do resultado entre os sócios — fora da DRE operacional"
      mobileEntryLabel="Nova distribuição"
      mobileEntryOpen={entradaAberta}
      onMobileEntryOpenChange={(aberto) => setEntradaAberta(aberto)}
      aside={
        <QuickEntryPanel title="Nova Distribuição" onSubmit={handleSubmit} submitLabel="Registrar">
          <Field label="Sócio" error={errors.partner}>
            <Input value={form.partner} onChange={(e) => setForm((p) => ({ ...p, partner: e.target.value }))} placeholder="Ex: Ana Lima" invalid={!!errors.partner} />
          </Field>
          <Field label="Valor (R$)" error={errors.amount}>
            <MoneyInput value={form.amount} onChange={(valor) => setForm((p) => ({ ...p, amount: valor }))} invalid={!!errors.amount} />
          </Field>
          <Field label="Data" error={errors.date}>
            <Input type="date" value={form.date} onChange={(e) => setForm((p) => ({ ...p, date: e.target.value }))} invalid={!!errors.date} />
          </Field>
          <Field label="Competência" error={errors.competence}>
            <Input type="month" value={form.competence} onChange={(e) => setForm((p) => ({ ...p, competence: e.target.value }))} invalid={!!errors.competence} />
          </Field>
          <Field label="Conta (origem da retirada)" error={errors.accountId}>
            <Select value={form.accountId} onChange={(e) => setForm((p) => ({ ...p, accountId: e.target.value }))} invalid={!!errors.accountId}>
              <option value="">Selecione...</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>{a.name} - {a.institution}</option>
              ))}
            </Select>
          </Field>
          <Field label="Categoria (submotivo)" error={errors.categoryId}>
            <Select
              value={form.categoryId}
              onChange={(e) => setForm((p) => ({ ...p, categoryId: e.target.value, subcategoryId: '' }))}
              invalid={!!errors.categoryId}
            >
              <option value="">Selecione...</option>
              {categoriasDeSaida.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </Select>
          </Field>
          {subcategorias.length > 0 && (
            <Field label="Subcategoria">
              <Select value={form.subcategoryId} onChange={(e) => setForm((p) => ({ ...p, subcategoryId: e.target.value }))}>
                <option value="">Sem subcategoria</option>
                {subcategorias.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </Select>
            </Field>
          )}
        </QuickEntryPanel>
      }
    >
      <DataListPanel
        metrics={
          <PageMetrics
            items={[
              { label: 'Distribuído no mês', value: formatCurrency(monthTotal), tone: 'brand' },
              { label: `Ano ${year}`, value: formatCurrency(yearTotal) },
              { label: 'Sócios', value: String(partners.size) },
              {
                label: 'Lucro apurado (mês)',
                value: formatCurrency(netResult),
                tone: netResult >= 0 ? 'positive' : 'negative',
              },
            ]}
          />
        }
      >
        {profitDistributions.length === 0 ? (
          <EmptyState
            icon="chartPie"
            title="Nenhuma distribuição registrada"
            description="Registre o rateio do lucro entre os sócios. Isso não altera o resultado operacional da DRE."
          />
        ) : (
          <div className="space-y-3">
            {[...profitDistributions]
              .sort((a, b) => b.date.localeCompare(a.date))
              .map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-3 p-3 rounded-xl bg-gray-50 dark:bg-gray-700/50">
                  <div className="min-w-0">
                    <p className="font-medium text-gray-900 dark:text-white truncate">{item.partner}</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      {formatDate(item.date)} • competência {formatMonthLabel(item.competence)}
                    </p>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <p className="font-semibold text-gray-900 dark:text-white whitespace-nowrap">{formatCurrency(item.amount)}</p>
                    <p className="text-xs text-gray-500">fora da DRE operacional</p>
                  </div>
                  <button
                    onClick={() => setToDelete(item)}
                    title="Excluir"
                    aria-label="Excluir distribuição"
                    className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors flex-shrink-0"
                  >
                    <Icon name="trash" size={16} />
                  </button>
                </div>
              ))}
          </div>
        )}
      </DataListPanel>

      <ConfirmDialog
        isOpen={!!toDelete}
        title="Excluir distribuição"
        message={toDelete ? `Excluir a distribuição de "${toDelete.partner}"?` : ''}
        confirmLabel="Excluir"
        onConfirm={() => { if (toDelete) deleteProfitDistribution(toDelete.id); }}
        onClose={() => setToDelete(null)}
      />
    </OperationalPageLayout>
  );
};
// 🎨 [FIM: PÁGINA - PROFITDISTRIBUTION - PROFIT DISTRIBUTION PAGE]

// 🎨 [FIM: PÁGINA - PROFITDISTRIBUTION]

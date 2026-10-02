// 🎨 [INÍCIO: COMPONENTE - REPORTEXPANDEDPANEL]
import { useEffect, useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { useApp } from '../../context/AppContext.tsx';
import { Card } from '../ui/Card.tsx';
import { Button } from '../ui/Button.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { MiniStat } from '../ui/MiniStat.tsx';
import { SegmentedControl } from '../ui/SegmentedControl.tsx';
import { Field, Input, Select } from '../ui/Field.tsx';
import { FinancialTimeSeriesChart } from '../charts/FinancialTimeSeriesChart.tsx';
import { FinancialDonutChart } from '../charts/FinancialDonutChart.tsx';
import { useFinancialChartModel } from '../../hooks/useFinancialChartModel.ts';
import { useDashboardSummary } from '../../hooks/useDashboardSummary.ts';
import { useConsultaFatiada, buscarFatia } from '../../services/queries.ts';
import { fetchInstallments } from '../../services/analytics.ts';
import { buildPatrimony } from '../../lib/patrimony.ts';
import { saldoEmContasCorrentes } from '../../lib/saldo.ts';
import type { InstallmentGroup } from '../../lib/installments.ts';
import { currentStatementForCard, openCardAmount } from '../../lib/creditCardStatements.ts';
import type { CardStatement } from '../../lib/creditCardStatements.ts';
import { CLASSIFICACAO_LABEL } from '../../lib/financeRules.ts';
import { expectedTotals } from '../../lib/financialSeries.ts';
import { downloadText, openPrintableHtml, toCsv } from '../../lib/download.ts';
import { formatCurrency, formatDate, formatPercent, getCurrentMonth, lastMonths, todayISO } from '../../lib/format.ts';
import {
  averageTicket,
  categoryBreakdown,
  categoryBreakdownWithColor,
  costCenterBreakdown,
  expenseStructure,
  monthOverMonthVariation,
  reportSection,
  statusBreakdown,
  usageShare,
} from '../../lib/reportSections.ts';
import type { ReportKind, ReportSection } from '../../lib/reportSections.ts';
import { totalByType } from '../../lib/totals.ts';
import { Icon } from '../../lib/icons.tsx';
import type { Transaction, CreditCard } from '../../types/index.ts';

/**
 * Painel expansível de um relatório. Aberto INLINE abaixo da linha do card (mesmo
 * conceito de Cartões/Metas), revelado com um sweep da esquerda para a direita.
 *
 * Cada painel mostra a SUA dimensão de análise (dono único): status das entradas,
 * estrutura das saídas, composição por categoria, liquidez, exposição de crédito,
 * riqueza líquida, dívida futura e recorte sob demanda. Nada se repete entre painéis
 * nem com o gráfico do topo da página / Dashboard.
 */

// 🎨 [INÍCIO: COMPONENTE - REPORTEXPANDEDPANEL - PANEL PROPS]
interface PanelProps {
  section: ReportSection;
  onCollapse: () => void;
}

/**
 * Cabecalho do painel: SO o controle de recolher.
 *
 * O titulo/descricao ja estao no card clicado, logo ACIMA (o painel e a continuacao dele).
 * Repetir aqui dava a sensacao de "card duplicado" — foi o que o usuario relatou.
 */
const PanelHeader: React.FC<PanelProps> = ({ onCollapse }) => (
  <div className="flex justify-end -mt-1 mb-2">
    <button
      type="button"
      onClick={onCollapse}
      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium text-gray-500 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-colors"
    >
      Recolher <Icon name="chevronUp" size={15} />
    </button>
  </div>
);

/** Nota de variação mês a mês — análise que o Dashboard não oferece. */
const VariationNote: React.FC<{ value: number; label?: string }> = ({ value, label = 'Variação' }) => (
  <p
    className={`text-xs font-medium inline-flex items-center gap-1 ${
      value > 0 ? 'text-green-600 dark:text-green-400' : value < 0 ? 'text-red-500' : 'text-gray-400'
    }`}
  >
    <Icon name={value >= 0 ? 'trendingUp' : 'trendingDown'} size={13} />
    {label}: {formatPercent(Math.abs(value))} vs. mês anterior
  </p>
);

/** Uma linha de composição/ranking (valor + participação opcional). */
// 🎨 [FIM: COMPONENTE - REPORTEXPANDEDPANEL - PANEL PROPS]
// 🎨 [INÍCIO: COMPONENTE - REPORTEXPANDEDPANEL - LIST ROW]
type ListRow = { id: string; name: string; value: number; count?: number; share?: number };

const BreakdownList: React.FC<{ items: ListRow[]; emptyMessage: string }> = ({ items, emptyMessage }) =>
  items.length === 0 ? (
    <p className="text-sm text-gray-500 dark:text-gray-400">{emptyMessage}</p>
  ) : (
    <ul className="divide-y divide-gray-100 dark:divide-gray-700/50">
      {items.map((item) => (
        <li key={item.id} className="flex items-center justify-between gap-3 py-2">
          <div className="min-w-0">
            <p className="text-sm text-gray-700 dark:text-gray-200 truncate">{item.name}</p>
            {typeof item.count === 'number' && (
              <p className="text-xs text-gray-400">{item.count} lançamento(s)</p>
            )}
          </div>
          <div className="text-right flex-shrink-0">
            <p className="text-sm font-medium tabular-nums text-gray-900 dark:text-white">
              {formatCurrency(item.value)}
            </p>
            {typeof item.share === 'number' && (
              <p className="text-xs text-gray-400 tabular-nums">{formatPercent(item.share)}</p>
            )}
          </div>
        </li>
      ))}
    </ul>
  );

/** Transações dos últimos 12 meses — mesma janela do gráfico do topo da página. */
// 🎨 [FIM: COMPONENTE - REPORTEXPANDEDPANEL - LIST ROW]
// 🎨 [INÍCIO: COMPONENTE - REPORTEXPANDEDPANEL - USE LAST12 MONTHS]
function useLast12Months(): Transaction[] {
  // FATIA por PERÍODO (§4 da fase 3): os últimos 12 meses vêm do SERVIDOR — o painel não baixa a coleção.
  const { dados } = useConsultaFatiada<Transaction[]>('transactions', {
    from: `${lastMonths(12)[0]}-01`,
  });
  return dados ?? [];
}


/** Receitas: status do recebimento e concentração das entradas (últimos 12 meses). */
const IncomePanel: React.FC<PanelProps> = ({ section, onCollapse }) => {
  const { categories } = useApp();
  const scoped = useLast12Months();
  const status = useMemo(() => statusBreakdown(scoped, 'income'), [scoped]);
  // Números do SISTEMA: total do tipo pelo contrato + previsto de CAIXA (sem cartão, §3).
  const total = useMemo(() => totalByType(scoped, 'income'), [scoped]);
  const expected = useMemo(() => expectedTotals(scoped).income, [scoped]);
  const variation = useMemo(() => monthOverMonthVariation(scoped, 'income'), [scoped]);
  const top = useMemo(() => categoryBreakdown(scoped, 'income', categories).slice(0, 5), [scoped, categories]);
  const ticket = useMemo(() => averageTicket(scoped, 'income'), [scoped]);
  const receivedShare = status.expected > 0 ? (status.paid / status.expected) * 100 : 0;
  const empty = status.expected === 0 && status.cancelled === 0;

  return (
    <Card className="p-5 lg:p-6">
      <PanelHeader section={section} onCollapse={onCollapse} />
      <p className="text-xs text-gray-400 mb-4">
        Últimos 12 meses · Total de receitas: {formatCurrency(total)} · Ainda a receber (em dinheiro): {formatCurrency(expected)}
      </p>
      {empty ? (
        <EmptyState icon="trendingUp" title="Nenhuma receita no período." description="Os números aparecem conforme as entradas forem registradas." />
      ) : (
        <>
          <h4 className="text-sm font-semibold text-gray-900 dark:text-white mb-2">Situação</h4>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <MiniStat label="Recebido" value={formatCurrency(status.paid)} tone="positive" />
            <MiniStat label="A receber" value={formatCurrency(status.pending)} />
            <MiniStat label="Atrasado" value={formatCurrency(status.overdue)} tone={status.overdue > 0 ? 'negative' : 'default'} />
            <MiniStat label="% recebido da situação" value={formatPercent(receivedShare)} />
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <VariationNote value={variation} />
            <p className="text-xs text-gray-400">Ticket médio: {formatCurrency(ticket)}</p>
          </div>
          <h4 className="text-sm font-semibold text-gray-900 dark:text-white mt-5 mb-1">Maiores fontes de receita</h4>
          <BreakdownList items={top} emptyMessage="Sem dados no período." />
        </>
      )}
    </Card>
  );
};

/** Despesas/Custos: status do pagamento e estrutura das saídas (fixo × variável / centro de custo). */
const ExpensePanel: React.FC<PanelProps> = ({ section, onCollapse }) => {
  const { categories, costCenters, currentWorkspace } = useApp();
  const business = currentWorkspace.type === 'business';
  const scoped = useLast12Months();
  const status = useMemo(() => statusBreakdown(scoped, 'expense'), [scoped]);
  // Números do SISTEMA: total do tipo pelo contrato + previsto de CAIXA (sem cartão, §3).
  const total = useMemo(() => totalByType(scoped, 'expense'), [scoped]);
  const expected = useMemo(() => expectedTotals(scoped).expense, [scoped]);
  const variation = useMemo(() => monthOverMonthVariation(scoped, 'expense'), [scoped]);
  const top = useMemo(() => categoryBreakdown(scoped, 'expense', categories).slice(0, 5), [scoped, categories]);
  const byCostCenter = useMemo(
    () => (business ? costCenterBreakdown(scoped, 'expense', costCenters) : []),
    [business, scoped, costCenters],
  );
  // Fixas × Variáveis com a MESMA base (§5): numerador (`fixedExpensesTotal`) e denominador
  // (`totalByType`) saem do contrato — antes o denominador era `status.expected`, com outra base,
  // e a barra não fechava com nenhum total exibido.
  const structure = useMemo(() => expenseStructure(scoped), [scoped]);
  const ticket = useMemo(() => averageTicket(scoped, 'expense'), [scoped]);
  const empty = status.expected === 0 && status.cancelled === 0;

  return (
    <Card className="p-5 lg:p-6">
      <PanelHeader section={section} onCollapse={onCollapse} />
      <p className="text-xs text-gray-400 mb-4">
        Últimos 12 meses · Total de {business ? 'custos' : 'despesas'}: {formatCurrency(total)} · Ainda a pagar (em dinheiro): {formatCurrency(expected)}
      </p>
      {empty ? (
        <EmptyState icon="trendingDown" title={`Nenhum(a) ${business ? 'custo' : 'despesa'} no período.`} description="Os números aparecem conforme as saídas forem registradas." />
      ) : (
        <>
          <h4 className="text-sm font-semibold text-gray-900 dark:text-white mb-2">Situação</h4>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <MiniStat label="Pago" value={formatCurrency(status.paid)} tone="negative" />
            <MiniStat label="Em aberto" value={formatCurrency(status.pending)} />
            <MiniStat label="Atrasado" value={formatCurrency(status.overdue)} tone={status.overdue > 0 ? 'negative' : 'default'} />
            <MiniStat label="Fixas × Variáveis" value={`${formatPercent(structure.fixedShare, 0)} / ${formatPercent(100 - structure.fixedShare, 0)}`} />
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <VariationNote value={variation} />
            <p className="text-xs text-gray-400">Ticket médio: {formatCurrency(ticket)}</p>
          </div>
          <h4 className="text-sm font-semibold text-gray-900 dark:text-white mt-5 mb-1">Maiores {business ? 'custos' : 'gastos'}</h4>
          <BreakdownList items={top} emptyMessage="Sem dados no período." />
          {business && (
            <>
              <h4 className="text-sm font-semibold text-gray-900 dark:text-white mt-5 mb-1">Por centro de custo</h4>
              <BreakdownList items={byCostCenter} emptyMessage="Sem centro de custo no período." />
            </>
          )}
        </>
      )}
    </Card>
  );
};
// 🎨 [FIM: COMPONENTE - REPORTEXPANDEDPANEL - USE LAST12 MONTHS]

// 🎨 [INÍCIO: COMPONENTE - REPORTEXPANDEDPANEL - CATEGORY TAB]
type CategoryTab = 'expense' | 'income';

/** Categorias: composição por categoria — dono único do donut na seção de Relatórios. */
const CategoriesPanel: React.FC<PanelProps> = ({ section, onCollapse }) => {
  const { categories, currentWorkspace } = useApp();
  const business = currentWorkspace.type === 'business';
  const [type, setType] = useState<CategoryTab>('expense');
  const scoped = useLast12Months();
  // Composição + COR da categoria (§5A): a rosca e a lista consomem o MESMO dado — trocar a cor da
  // categoria (aqui no modal ou em Configurações) prevalece nas duas de uma vez.
  const items = useMemo(() => categoryBreakdownWithColor(scoped, type, categories), [scoped, type, categories]);

  const tabs = [
    { value: 'expense' as CategoryTab, label: business ? 'Custos' : 'Despesas' },
    { value: 'income' as CategoryTab, label: 'Receitas' },
  ];

  return (
    <div className="space-y-4">
      <Card className="p-5 lg:p-6">
        <PanelHeader section={section} onCollapse={onCollapse} />
        <p className="text-xs text-gray-400 mb-4">Últimos 12 meses</p>
        <SegmentedControl ariaLabel="Tipo do lançamento" options={tabs} value={type} onChange={setType} size="sm" fullWidth />
      </Card>
      <FinancialDonutChart title="Composição por categoria" data={items} />
      <Card className="p-5 lg:p-6">
        <h4 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">Todas as categorias</h4>
        <div className="max-h-[60vh] overflow-y-auto pr-1">
          <BreakdownList items={items} emptyMessage="Sem dados no período." />
        </div>
      </Card>
    </div>
  );
};

// 🎨 [INÍCIO: COMPONENTE - REPORTEXPANDEDPANEL - CASHFLOW PANEL]
/** Fluxo de Caixa: liquidez e projeção — dono único do gráfico na seção de Relatórios. */
const CashFlowPanel: React.FC<PanelProps> = ({ section, onCollapse }) => {
  const { accounts, currentWorkspace } = useApp();
  const days = 30;
  /*
   * SALDO de abertura = só as CONTAS CORRENTES (§Saldo), pela fonte única `src/lib/saldo.ts`.
   * Antes somava TODAS as contas aqui — incluindo a conta de Investimento — e o painel mostrava um
   * "Saldo de abertura" (ex.: Mercado Pago 1.444,02 + Economias 6.143,72 = 7.587,74) que NÃO batia
   * com o gráfico logo abaixo: a projeção (`financialSeries` → `walkCashSeries`) ancora no Saldo
   * (1.444,02), a mesma base do `CashFlowPage` e do card do Dashboard. Uma definição, um número.
   */
  const currentBalance = saldoEmContasCorrentes(accounts);
  const projection = useFinancialChartModel(currentWorkspace.type, 'projection', { days });
  const projectedDays = projection.points.filter((p) => p.realizado === null || p.realizado === undefined);
  const plannedIncome = projectedDays.reduce((sum, p) => sum + Number(p.inflow ?? 0), 0);
  const plannedExpense = projectedDays.reduce((sum, p) => sum + Number(p.outflow ?? 0), 0);
  const projectedClosing =
    projectedDays.length > 0 ? Number(projectedDays[projectedDays.length - 1].closing ?? 0) : currentBalance;

  return (
    <div className="space-y-4">
      <Card className="p-5 lg:p-6">
        <PanelHeader section={section} onCollapse={onCollapse} />
        <p className="text-xs text-gray-400 mb-4">Próximos {days} dias</p>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <MiniStat label="Saldo de abertura" value={formatCurrency(currentBalance)} />
          <MiniStat label="Entradas previstas" value={formatCurrency(plannedIncome)} tone="positive" />
          <MiniStat label="Saídas previstas" value={formatCurrency(plannedExpense)} tone="negative" />
          <MiniStat label="Fechamento projetado" value={formatCurrency(projectedClosing)} />
        </div>
      </Card>
      <FinancialTimeSeriesChart
        context={currentWorkspace.type}
        days={days}
        initialView="balance"
        title="Saldo projetado de caixa"
      />
    </div>
  );
};
// 🎨 [FIM: COMPONENTE - REPORTEXPANDEDPANEL - CASHFLOW PANEL]



/** Cartões: exposição de crédito por cartão (limite, uso, fatura atual). */
const CardsPanel: React.FC<PanelProps> = ({ section, onCollapse }) => {
  const { cards, cardStatementPayments } = useApp();
  // FATIA por `cardId` (§4 da fase 3): cada cartão lê as PRÓPRIAS transações — sem a coleção inteira.
  const [details, setDetails] = useState<{ card: CreditCard; used: number; statement: CardStatement }[]>([]);
  useEffect(() => {
    let ativo = true;
    Promise.all(
      cards.map((card) =>
        buscarFatia<Transaction[]>('transactions', { cardId: card.id })
          .then((ts) => ({
            card,
            used: openCardAmount(card, ts, cardStatementPayments),
            statement: currentStatementForCard(card, ts, cardStatementPayments),
          }))
          .catch(() => ({
            card,
            used: 0,
            statement: currentStatementForCard(card, [], cardStatementPayments),
          })),
      ),
    ).then((resultado) => { if (ativo) setDetails(resultado); });
    return () => { ativo = false; };
  }, [cards, cardStatementPayments]);

  if (cards.length === 0) {
    return (
      <Card className="p-5 lg:p-6">
        <PanelHeader section={section} onCollapse={onCollapse} />
        <EmptyState icon="creditCard" title="Nenhum cartão cadastrado" description="Cadastre um cartão para acompanhar limites e faturas." />
      </Card>
    );
  }

  const committed = details.reduce((sum, item) => sum + item.statement.openAmount, 0);

  return (
    <Card className="p-5 lg:p-6">
      <PanelHeader section={section} onCollapse={onCollapse} />
      <p className="text-xs text-gray-400 mb-4">
        {cards.length} cartão(ões) · {formatCurrency(committed)} em faturas em aberto
      </p>
      <div className="max-h-[60vh] overflow-y-auto pr-1 space-y-3">
        {details.map(({ card, used, statement }) => {
          const share = usageShare(used, card.limit);
          return (
            <div key={card.id} className="rounded-inner border border-gray-200/80 dark:border-gray-700/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium text-gray-900 dark:text-white inline-flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: card.color }} />
                  {card.name}
                  <span className="text-xs font-mono text-gray-400">****{card.last4}</span>
                </p>
                <span className="text-xs text-gray-500">
                  {statement.label} · {CLASSIFICACAO_LABEL[statement.status]}
                </span>
              </div>
              <div className="mt-3 h-2 rounded-full bg-gray-100 dark:bg-gray-700 overflow-hidden">
                <div className="h-full rounded-full" style={{ width: `${share}%`, backgroundColor: card.color }} />
              </div>
              <p className="text-xs text-gray-400 mt-1">{formatPercent(share)} do limite usado</p>
              <div className="mt-3 grid grid-cols-2 lg:grid-cols-4 gap-3">
                <MiniStat label="Limite" value={formatCurrency(card.limit)} />
                <MiniStat label="Usado" value={formatCurrency(used)} />
                <MiniStat label="Disponível" value={formatCurrency(Math.max(card.limit - used, 0))} />
                <MiniStat label="Fatura atual" value={formatCurrency(statement.total)} />
              </div>
              <p className="text-xs text-gray-400 mt-2">Vencimento: {formatDate(statement.dueDate)}</p>
            </div>
          );
        })}
      </div>
    </Card>
  );
};

/** Patrimônio: riqueza líquida, composição e alavancagem (fonte única `buildPatrimony`). */
const PatrimonyPanel: React.FC<PanelProps> = ({ section, onCollapse }) => {
  const { accounts, investments, patrimonyItems } = useApp();
  // PASSIVO das faturas vem do SERVIDOR (`cardOpen` do resumo, §11.3) — sem a coleção (§4 da fase 3).
  const resumo = useDashboardSummary(getCurrentMonth());
  const cardDebt = resumo?.cardOpen ?? 0;
  const snapshot = useMemo(
    () => buildPatrimony(accounts, investments, patrimonyItems, cardDebt),
    [accounts, investments, patrimonyItems, cardDebt],
  );
// 🎨 [INÍCIO: COMPONENTE - REPORTEXPANDEDPANEL - PATRIMONYPANEL COMPOSICAO]
  const composition = [
    { id: 'investmentAccounts', name: 'Contas de investimento', value: snapshot.investmentAccounts },
    { id: 'manual', name: 'Bens e outros ativos', value: snapshot.manualAssets },
  ].filter((item) => item.value > 0);
// 🎨 [FIM: COMPONENTE - REPORTEXPANDEDPANEL - PATRIMONYPANEL COMPOSICAO]
  const assetsTotal = composition.reduce((sum, item) => sum + item.value, 0);
  const withShare = composition.map((item) => ({
    ...item,
    share: assetsTotal > 0 ? (item.value / assetsTotal) * 100 : 0,
  }));
  const leverage = snapshot.assets > 0 ? (snapshot.liabilities / snapshot.assets) * 100 : 0;

  return (
    <Card className="p-5 lg:p-6">
      <PanelHeader section={section} onCollapse={onCollapse} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MiniStat label="Ativos" value={formatCurrency(snapshot.assets)} tone="positive" />
        <MiniStat label="Passivos" value={formatCurrency(snapshot.liabilities)} tone="negative" />
        <MiniStat
          label="Patrimônio líquido"
          value={formatCurrency(snapshot.net)}
          tone={snapshot.net >= 0 ? 'positive' : 'negative'}
        />
        <MiniStat label="Alavancagem (passivos/ativos)" value={formatPercent(leverage)} />
      </div>
      <h4 className="text-sm font-semibold text-gray-900 dark:text-white mt-5 mb-1">Composição dos ativos</h4>
      <BreakdownList items={withShare} emptyMessage="Nenhum ativo registrado." />
      <p className="text-xs text-gray-400 mt-3">
        Passivos incluem {formatCurrency(snapshot.cardDebt)} de faturas de cartão em aberto.
      </p>
    </Card>
  );
};


/** Parcelamentos: dívida futura — saldo devedor, comprometimento mensal e concentração. */
const InstallmentsPanel: React.FC<PanelProps> = ({ section, onCollapse }) => {
  const { currentWorkspace } = useApp();
  // GRUPOS do SERVIDOR (§4 da fase 3): `GET /api/analytics/installments` — sem a coleção.
  const [grupos, setGrupos] = useState<InstallmentGroup[] | null>(null);
  useEffect(() => {
    let ativo = true;
    fetchInstallments(currentWorkspace.id)
      .then((g) => { if (ativo) setGrupos(g); })
      .catch(() => {});
    return () => { ativo = false; };
  }, [currentWorkspace.id]);
  const groups = grupos ?? [];
  const active = groups.filter((group) => group.remaining > 0);
  const remaining = groups.reduce((sum, g) => sum + g.remaining, 0);
  const monthly = active.reduce((sum, g) => sum + g.monthly, 0);
  const average = active.length > 0 ? monthly / active.length : 0;

  return (
    <Card className="p-5 lg:p-6">
      <PanelHeader section={section} onCollapse={onCollapse} />
      <p className="text-xs text-gray-400 mb-4">Parcelas em aberto</p>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MiniStat label="Saldo devedor" value={formatCurrency(remaining)} tone={remaining > 0 ? 'negative' : 'default'} />
        <MiniStat label="Comprometimento mensal" value={formatCurrency(monthly)} />
        <MiniStat label="Parcelamentos ativos" value={String(active.length)} />
        <MiniStat label="Parcela média" value={formatCurrency(average)} />
      </div>
      {groups.length === 0 ? (
        <div className="mt-4">
          <EmptyState icon="list" title="Nenhum parcelamento" description="As compras parceladas aparecem aqui." />
        </div>
      ) : (
        <div className="mt-4 max-h-[60vh] overflow-y-auto pr-1 divide-y divide-gray-100 dark:divide-gray-700/50">
          {groups.map((group) => {
            const settled = group.total - group.openItems.length;
            const progress = group.total > 0 ? (settled / group.total) * 100 : 0;
            return (
              <div key={group.id} className="py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{group.title}</p>
                  <p className="text-xs text-gray-500">{group.paid}/{group.total} parcelas</p>
                </div>
                <div className="mt-2 h-2 rounded-full bg-gray-100 dark:bg-gray-700 overflow-hidden">
                  <div className="h-full rounded-full bg-indigo-500" style={{ width: `${progress}%` }} />
                </div>
                <div className="mt-2 flex flex-wrap justify-between gap-2 text-xs text-gray-500">
                  <span>Parcela: {formatCurrency(group.monthly)}</span>
                  <span>
                    Saldo devedor:{' '}
                    <strong className="text-gray-900 dark:text-white">{formatCurrency(group.remaining)}</strong>
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
};
// 🎨 [FIM: COMPONENTE - REPORTEXPANDEDPANEL - CATEGORY TAB]


// 🎨 [INÍCIO: COMPONENTE - REPORTEXPANDEDPANEL - CUSTOM TYPE]
type CustomType = 'all' | 'income' | 'expense';

/** Personalizado: recorte sob demanda com exportação própria (distinta do topo da página). */
const CustomPanel: React.FC<PanelProps> = ({ section, onCollapse }) => {
  const { currentWorkspace } = useApp();
  const [start, setStart] = useState(() => `${lastMonths(12)[0]}-01`);
  const [end, setEnd] = useState(() => todayISO());
  const [type, setType] = useState<CustomType>('all');
  const expenseLabel = currentWorkspace.type === 'business' ? 'Custos' : 'Despesas';

  // FATIA por PERÍODO (§4 da fase 3): o recorte vem do SERVIDOR (`from`/`to`); o TIPO filtra aqui
  // (transferência fica de fora do recorte, como antes).
  const { dados } = useConsultaFatiada<Transaction[]>('transactions', { from: start, to: end });
  const filtered = useMemo(
    () =>
      (dados ?? [])
        .filter((t) => {
          if (t.type === 'transfer') return false;
          if (type !== 'all' && t.type !== type) return false;
          return true;
        })
        .sort((a, b) => b.date.localeCompare(a.date)),
    [dados, type],
  );

  // Recorte pelo CONTRATO (§3) — a mesma regra dos cards do topo e do Dashboard.
  const income = totalByType(filtered, 'income');
  const expense = totalByType(filtered, 'expense');
  const saldo = income - expense;
  const typeLabel = (value: string): string => (value === 'income' ? 'Receita' : value === 'expense' ? 'Despesa' : value);

  const handleExportCsv = () => {
    const rows: (string | number)[][] = [['Data', 'Descrição', 'Tipo', 'Valor']];
    filtered.forEach((t) => rows.push([t.date, t.description, typeLabel(t.type), t.amount]));
    downloadText(`relatorio-recorte-${todayISO()}.csv`, toCsv(rows), 'text/csv;charset=utf-8');
  };

  const handleExportPdf = () => {
    const rowsHtml = filtered
      .map((t) => `<tr><td>${t.date}</td><td>${t.description}</td><td>${typeLabel(t.type)}</td><td class="num">${formatCurrency(t.amount)}</td></tr>`)
      .join('');
    openPrintableHtml(
      'Relatório personalizado',
      `<h1>Relatório personalizado</h1><p class="sub">${formatDate(start)} a ${formatDate(end)} · ${filtered.length} lançamento(s)</p>
       <table><thead><tr><th>Data</th><th>Descrição</th><th>Tipo</th><th>Valor</th></tr></thead><tbody>${rowsHtml}</tbody></table>`,
    );
  };

  return (
    <Card className="p-5 lg:p-6">
      <PanelHeader section={section} onCollapse={onCollapse} />
      <p className="text-xs text-gray-400 mb-4">
        Exportação do recorte selecionado — os botões do topo exportam o período completo.
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Field label="De" htmlFor="report-custom-start">
          <Input id="report-custom-start" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
        </Field>
        <Field label="Até" htmlFor="report-custom-end">
          <Input id="report-custom-end" type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
        </Field>
        <Field label="Tipo" htmlFor="report-custom-type">
          <Select id="report-custom-type" value={type} onChange={(e) => setType(e.target.value as CustomType)}>
            <option value="all">Todas</option>
            <option value="income">Receitas</option>
            <option value="expense">{expenseLabel}</option>
          </Select>
        </Field>
      </div>

      <div className="mt-4 grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MiniStat label="Lançamentos" value={String(filtered.length)} />
        <MiniStat label="Receitas" value={formatCurrency(income)} tone="positive" />
        <MiniStat label={expenseLabel} value={formatCurrency(expense)} tone="negative" />
        <MiniStat label="Saldo do recorte" value={formatCurrency(saldo)} tone={saldo >= 0 ? 'positive' : 'negative'} />
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" onClick={handleExportPdf}>
          <Icon name="file" size={14} /> PDF do recorte
        </Button>
        <Button variant="secondary" size="sm" onClick={handleExportCsv}>
          <Icon name="spreadsheet" size={14} /> CSV do recorte
        </Button>
      </div>

      {filtered.length === 0 ? (
        <div className="mt-4">
          <EmptyState icon="search" title="Nenhum lançamento no recorte" description="Ajuste o período ou o tipo." />
        </div>
      ) : (
        <div className="mt-4 max-h-[60vh] overflow-auto pr-1">
          <table className="w-full">
            <thead className="sticky top-0 bg-gray-50 dark:bg-gray-700/50">
              <tr>
                <th className="text-left px-3 py-2 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">Data</th>
                <th className="text-left px-3 py-2 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">Descrição</th>
                <th className="text-left px-3 py-2 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase hidden sm:table-cell">Tipo</th>
                <th className="text-right px-3 py-2 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">Valor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-700/50">
              {filtered.map((t) => (
                <tr key={t.id}>
                  <td className="px-3 py-2 text-sm text-gray-600 dark:text-gray-300 whitespace-nowrap">{formatDate(t.date)}</td>
                  <td className="px-3 py-2 text-sm text-gray-900 dark:text-white break-words">{t.description}</td>
                  <td className="px-3 py-2 text-sm text-gray-600 dark:text-gray-300 hidden sm:table-cell">{typeLabel(t.type)}</td>
                  <td className={`px-3 py-2 text-sm text-right tabular-nums whitespace-nowrap ${t.type === 'income' ? 'text-green-600' : 'text-red-500'}`}>
                    {formatCurrency(t.amount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
};
// 🎨 [FIM: COMPONENTE - REPORTEXPANDEDPANEL - CUSTOM TYPE]



// 🎨 [INÍCIO: COMPONENTE - REPORTEXPANDEDPANEL - REPORT EXPANDED PANEL PROPS]
export interface ReportExpandedPanelProps {
  kind: ReportKind;
  onCollapse: () => void;
}

/** Um painel por vez. Revelado com sweep da esquerda para a direita (respeita reduced motion). */
// 🎨 [FIM: COMPONENTE - REPORTEXPANDEDPANEL - REPORT EXPANDED PANEL PROPS]
// 🎨 [INÍCIO: COMPONENTE - REPORTEXPANDEDPANEL - REPORT EXPANDED PANEL]
export const ReportExpandedPanel: React.FC<ReportExpandedPanelProps> = ({ kind, onCollapse }) => {
  const { currentWorkspace } = useApp();
  const reduceMotion = useReducedMotion();
  const section = reportSection(currentWorkspace.type, kind);
  const props: PanelProps = { section, onCollapse };

  const animation = reduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : {
        initial: { clipPath: 'inset(0 100% 0 0)', opacity: 0 },
        animate: { clipPath: 'inset(0 0% 0 0)', opacity: 1 },
        exit: { clipPath: 'inset(0 100% 0 0)', opacity: 0 },
      };

  return (
    <motion.div id={`report-panel-${kind}`} {...animation} transition={{ duration: 0.45, ease: 'easeOut' }}>
      {kind === 'income' && <IncomePanel {...props} />}
      {kind === 'expense' && <ExpensePanel {...props} />}
      {kind === 'categories' && <CategoriesPanel {...props} />}
      {kind === 'cashflow' && <CashFlowPanel {...props} />}
      {kind === 'cards' && <CardsPanel {...props} />}
      {kind === 'patrimony' && <PatrimonyPanel {...props} />}
      {kind === 'installments' && <InstallmentsPanel {...props} />}
      {kind === 'custom' && <CustomPanel {...props} />}
    </motion.div>
  );
};
// 🎨 [FIM: COMPONENTE - REPORTEXPANDEDPANEL - REPORT EXPANDED PANEL]

// 🎨 [FIM: COMPONENTE - REPORTEXPANDEDPANEL]

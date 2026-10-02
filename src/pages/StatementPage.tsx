// 🎨 [INÍCIO: PÁGINA - STATEMENT]
import { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { useConsultaFatiada } from '../services/queries.ts';
import { Button } from '../components/ui/Button.tsx';
import { Card, MetricCard } from '../components/ui/Card.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { Icon } from '../lib/icons.tsx';
import { downloadText, toCsv } from '../lib/download.ts';
import { formatMonthLabel, getCurrentMonth } from '../lib/format.ts';
import { saldoEmContasCorrentes } from '../lib/saldo.ts';
import { monthTotals } from '../lib/totals.ts';
import { pertenceAConta } from '../lib/transactionAccount.ts';
import type { Transaction } from '../types/index.ts';

/** Extrato: visão cronológica com saldo acumulado, filtros por mês/conta/tipo. */
export const StatementPage: React.FC = () => {
  const { accounts, categories, formatCurrency, formatDate } = useApp();
  const [selectedMonth, setSelectedMonth] = useState('');
  const [accountId, setAccountId] = useState('');
  const [type, setType] = useState('');
  const [search, setSearch] = useState('');

  /*
   * FATIA por PERÍODO (T3 / `services/queries.ts`): o Extrato NÃO precisa da coleção de transações
   * INTEIRA. Ele lê o MÊS selecionado do servidor (`GET /api/transactions?from&to`) e a lista de
   * meses de um endpoint leve (`GET /api/transactions/months`, só `YYYY-MM`). Assim, abrir o Extrato
   * não baixa o histórico todo — o que importa quando a base cresce.
   */
  // 🎨 [INÍCIO: PÁGINA - STATEMENT - FATIA POR PERIODO]
  const { dados: mesesServidor } = useConsultaFatiada<string[]>('transactions/months');
  const months = mesesServidor ?? [];
  const month = months.includes(selectedMonth) ? selectedMonth : months[0] ?? getCurrentMonth();

  const { dados: doMesServidor } = useConsultaFatiada<Transaction[]>('transactions', {
    from: `${month}-01`,
    to: `${month}-31`,
  });
  const doMes = doMesServidor ?? [];
  // 🎨 [FIM: PÁGINA - STATEMENT - FATIA POR PERIODO]

  const filtered = useMemo(() => {
    return doMes
      .filter((t) => pertenceAConta(t, accountId))
      .filter((t) => (type ? t.type === type : true))
      .filter((t) => t.description.toLowerCase().includes(search.trim().toLowerCase()));
  }, [doMes, accountId, type, search]);

  /** Valor assinado do lançamento para compor o saldo acumulado. */
  const signedAmount = (t: Transaction): number => {
    if (t.type === 'income') return t.amount;
    if (t.type === 'expense') return -t.amount;
    // Transferência (§47): positiva quando a conta consultada é o DESTINO. Sem filtro de
    // conta, positiva quando só existe o destino (o dinheiro entrou; o outro banco é externo).
    if (accountId) return t.toAccountId === accountId ? t.amount : -t.amount;
    return t.toAccountId && !t.accountId ? t.amount : -t.amount;
  };

  const rows = useMemo(() => {
    const asc = [...filtered].sort((a, b) => a.date.localeCompare(b.date));
    let running = 0;
    return asc.map((t) => {
      running += signedAmount(t);
      return { t, running };
    });
  }, [filtered, accountId]);

  const displayRows = useMemo(() => [...rows].reverse(), [rows]);

  /**
   * EXCEÇÃO DOCUMENTADA (§M4): o extrato NÃO é "cálculo de despesa". Ele mostra TODAS as
   * transações da conta no mês — inclusive pendentes e transferências — porque a finalidade é
   * reproduzir o extrato bancário, não apurar resultado. "Entradas", "Saídas" e "Resultado" são
   * do MÊS filtrado; os totais de receita/despesa do app vêm do contrato (§3).
   */
  // 🎨 [INÍCIO: PÁGINA - STATEMENT - TOTAIS DO MES E SALDO]
  const inflow = filtered.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
  const outflow = filtered.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
  const result = inflow - outflow;
  // SALDO = só as contas correntes, acumulado (dono do cálculo: `src/lib/saldo.ts`) — o MESMO
  // número do Dashboard e de Contas. A página é do mês, mas o Saldo é acumulado.
  const consolidated = saldoEmContasCorrentes(accounts);
  /*
   * O extrato reproduz o BANCO (§M4): "Resultado do extrato" é o movimento de CAIXA do mês
   * filtrado (entradas − saídas), NÃO o resultado do contrato (§3). Quando os dois divergirem — há
   * crédito sem contrapartida no recorte (§47) —, a tela mostra o número do contrato, que é o
   * MESMO do Dashboard, para ninguém comparar duas definições diferentes sem saber.
   */
  const totaisDoContrato = monthTotals(filtered);
  const resultadoDoContrato = totaisDoContrato.receitas - totaisDoContrato.despesas;
  const divergenciaDoResultado = Math.round((resultadoDoContrato - result) * 100) / 100 !== 0;
  // 🎨 [FIM: PÁGINA - STATEMENT - TOTAIS DO MES E SALDO]

  const handleExport = () => {
    const data: (string | number)[][] = [['Data', 'Descrição', 'Categoria', 'Conta', 'Tipo', 'Valor', 'Saldo acumulado']];
    [...rows].forEach(({ t, running }) =>
      data.push([
        t.date,
        t.description,
        categories.find((c) => c.id === t.categoryId)?.name ?? '-',
        accounts.find((a) => a.id === t.accountId)?.name ?? '-',
        t.type,
        signedAmount(t),
        running,
      ]),
    );
    downloadText(`extrato-${month}.csv`, toCsv(data), 'text/csv;charset=utf-8');
  };

  const inputClass =
    'px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-indigo-500 outline-none';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Extrato</h1>
          <p className="text-gray-500 dark:text-gray-400">{displayRows.length} lançamentos em {formatMonthLabel(month)}</p>
        </div>
        <Button variant="secondary" size="sm" onClick={handleExport} disabled={displayRows.length === 0}>
          <Icon name="file" size={14} /> Exportar
        </Button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard title="Entradas" value={formatCurrency(inflow)} icon="trendingUp" color="#22c55e" />
        <MetricCard title="Saídas" value={formatCurrency(outflow)} icon="trendingDown" color="#ef4444" />
        <MetricCard title="Resultado do extrato" value={formatCurrency(result)} icon="chartLine" color={result >= 0 ? '#22c55e' : '#ef4444'} />
        <MetricCard title="Saldo em conta corrente" value={formatCurrency(consolidated)} icon="wallet" color="#3b82f6" />
      </div>

      {divergenciaDoResultado && (
        <p className="text-xs text-amber-700 dark:text-amber-300">
          O extrato é o <strong>movimento de caixa</strong> do mês (entradas − saídas). Pelo contrato
          (§3 — o mesmo critério do Dashboard) o resultado é{' '}
          <strong>{formatCurrency(resultadoDoContrato)}</strong>: a diferença de{' '}
          {formatCurrency(resultadoDoContrato - result)} vem de transferência para a mesma conta
          (crédito sem contrapartida, §47), que muda a conta sem sair do tipo “transferência”.
        </p>
      )}

      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
          <select value={month} onChange={(e) => setSelectedMonth(e.target.value)} className={inputClass}>
            {months.length === 0 && <option value={month}>{formatMonthLabel(month)}</option>}
            {months.map((m) => (
              <option key={m} value={m}>{formatMonthLabel(m)}</option>
            ))}
          </select>
          <select value={accountId} onChange={(e) => setAccountId(e.target.value)} className={inputClass}>
            <option value="">Todas as contas</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>
          <select value={type} onChange={(e) => setType(e.target.value)} className={inputClass}>
            <option value="">Todos os tipos</option>
            <option value="income">Entradas</option>
            <option value="expense">Saídas</option>
            <option value="transfer">Transferências</option>
          </select>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar descrição..."
            className={inputClass}
          />
        </div>

        {displayRows.length === 0 ? (
          <EmptyState icon="file" title="Nenhum lançamento no período" description="Ajuste os filtros ou selecione outro mês." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-gray-200 dark:border-gray-700">
                  <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Data</th>
                  <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Descrição</th>
                  <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase hidden sm:table-cell">Categoria</th>
                  <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase hidden md:table-cell">Conta</th>
                  <th className="text-right px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Valor</th>
                  <th className="text-right px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Saldo</th>
                </tr>
              </thead>
              <tbody>
                {displayRows.map(({ t, running }) => (
                  <tr key={t.id} className="border-b border-gray-100 dark:border-gray-700/50 hover:bg-gray-50 dark:hover:bg-gray-700/30">
                    <td className="px-4 py-3 text-sm text-gray-500 whitespace-nowrap">{formatDate(t.date)}</td>
                    <td className="px-4 py-3 text-sm text-gray-900 dark:text-white">{t.description}</td>
                    <td className="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 hidden sm:table-cell">
                      {categories.find((c) => c.id === t.categoryId)?.name ?? '-'}
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 hidden md:table-cell">
                      {accounts.find((a) => a.id === t.accountId)?.name ?? '-'}
                    </td>
                    <td className={`px-4 py-3 text-sm font-semibold text-right whitespace-nowrap ${signedAmount(t) >= 0 ? 'text-green-600' : 'text-red-500'}`}>
                      {signedAmount(t) >= 0 ? '+ ' : '- '}{formatCurrency(Math.abs(signedAmount(t)))}
                    </td>
                    <td className="px-4 py-3 text-sm text-right whitespace-nowrap text-gray-700 dark:text-gray-200 font-mono">
                      {formatCurrency(running)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
};
// 🎨 [FIM: PÁGINA - STATEMENT]

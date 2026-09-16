import { Fragment, useMemo, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { useApp } from '../context/AppContext.tsx';
import { Button } from '../components/ui/Button.tsx';
import { Card } from '../components/ui/Card.tsx';
import { Icon, resolveIcon } from '../lib/icons.tsx';
import { FinancialTimeSeriesChart } from '../components/charts/FinancialTimeSeriesChart.tsx';
import { ReportExpandedPanel } from '../components/reports/ReportExpandedPanel.tsx';
import { reportSections } from '../lib/reportSections.ts';
import type { ReportKind } from '../lib/reportSections.ts';
import { downloadText, openPrintableHtml, toCsv } from '../lib/download.ts';
import { formatDate, todayISO } from '../lib/format.ts';
import { totalByType } from '../lib/totals.ts';

/**
 * Relatórios: visão anual + 8 cards que abrem painéis de análise INLINE.
 *
 * Cada painel tem dono único de análise (ver `ReportExpandedPanel`) e o recorte
 * "Personalizado" exporta só o período/tipo escolhido — os botões do topo exportam tudo.
 */
export const ReportsPage: React.FC = () => {
  const { transactions, currentWorkspace, formatCurrency } = useApp();
  // Um relatório expandido por vez (mesma mecânica da tela de Cartões).
  const [expandedKind, setExpandedKind] = useState<ReportKind | null>(null);

  const sections = useMemo(() => reportSections(currentWorkspace.type), [currentWorkspace.type]);

  /**
   * Linhas de 4 cards: o painel abre full-width logo abaixo da LINHA do card clicado,
   * empurrando o restante do conteúdo para baixo (sem rolagem horizontal).
   */
  const reportRows = useMemo(() => {
    const chunks: (typeof sections)[] = [];
    for (let i = 0; i < sections.length; i += 4) chunks.push(sections.slice(i, i + 4));
    return chunks;
  }, [sections]);

  const toggleReport = (kind: ReportKind) => setExpandedKind((prev) => (prev === kind ? null : kind));

  const monthlyData = useMemo(() => {
    const months = [];
    for (let i = 11; i >= 0; i--) {
      const d = new Date();
      d.setMonth(d.getMonth() - i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' });
      const monthTx = transactions.filter(t => t.date.startsWith(key));
      // Receitas/despesas do mês pelo CONTRATO (§3) — mesma regra do Dashboard e da DRE.
      const inc = totalByType(monthTx, 'income');
      const exp = totalByType(monthTx, 'expense');
      months.push({ month: label, receitas: inc, despesas: exp });
    }
    return months;
  }, [transactions]);

  const handleExportCsv = () => {
    const rows: (string | number)[][] = [['Data', 'Descrição', 'Tipo', 'Valor']];
    transactions.forEach((t) => rows.push([t.date, t.description, t.type, t.amount]));
    downloadText(`relatorio-transacoes-${todayISO()}.csv`, toCsv(rows), 'text/csv;charset=utf-8');
  };

  const handleExportPdf = () => {
    const rowsHtml = monthlyData
      .map((m) => `<tr><td>${m.month}</td><td class="num">${formatCurrency(m.receitas)}</td><td class="num">${formatCurrency(m.despesas)}</td><td class="num">${formatCurrency(m.receitas - m.despesas)}</td></tr>`)
      .join('');
    openPrintableHtml(
      'Relatório Financeiro',
      `<h1>Relatório Financeiro</h1><p class="sub">Emitido em ${formatDate(todayISO())}</p>
       <table><thead><tr><th>Mês</th><th>Receitas</th><th>${currentWorkspace.type === 'business' ? 'Custos' : 'Despesas'}</th><th>Saldo</th></tr></thead><tbody>${rowsHtml}</tbody></table>`,
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Relatórios</h1>
          <p className="text-gray-500 dark:text-gray-400">Análise financeira detalhada</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={handleExportPdf}><Icon name="file" size={14} /> PDF</Button>
          <Button variant="secondary" size="sm" onClick={handleExportCsv}><Icon name="spreadsheet" size={14} /> CSV</Button>
        </div>
      </div>

      {/* Gráfico universal — mesma fonte das demais telas */}
      <FinancialTimeSeriesChart
        context={currentWorkspace.type}
        months={12}
        title={currentWorkspace.type === 'business' ? 'Visão Anual — Receitas × Custos' : 'Visão Anual — Receitas × Despesas'}
      />

      {/* Tipos de relatório: cards clicáveis; o painel abre abaixo da LINHA do card */}
      <div className="space-y-4">
        {reportRows.map((row, rowIndex) => {
          const expanded = expandedKind ? row.find((item) => item.kind === expandedKind) ?? null : null;
          return (
            <Fragment key={rowIndex}>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {row.map((report) => {
                  const isOpen = expandedKind === report.kind;
                  return (
                    <Card
                      key={report.kind}
                      className={`p-5 transition-shadow ${isOpen ? 'ring-2 ring-indigo-500/60' : 'hover:shadow-lg'}`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleReport(report.kind)}
                        aria-expanded={isOpen}
                        aria-controls={`report-panel-${report.kind}`}
                        className="w-full text-left rounded-inner focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-2xl"><Icon name={resolveIcon(report.icon)} size={24} /></span>
                          <Icon name={isOpen ? 'chevronUp' : 'chevronDown'} size={16} />
                        </div>
                        <p className="font-medium text-gray-900 dark:text-white mt-2">{report.title}</p>
                        <p className="text-sm text-gray-500">{report.desc}</p>
                      </button>
                    </Card>
                  );
                })}
              </div>
              <AnimatePresence>
                {expanded && (
                  <ReportExpandedPanel
                    key={expanded.kind}
                    kind={expanded.kind}
                    onCollapse={() => setExpandedKind(null)}
                  />
                )}
              </AnimatePresence>
            </Fragment>
          );
        })}
      </div>
    </div>
  );
};


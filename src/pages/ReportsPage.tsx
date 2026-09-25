// 🎨 [INÍCIO: PÁGINA - REPORTS]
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

      {/*
       * Cards clicáveis: o painel abre logo ABAIXO do card clicado, dentro da MESMA grade.
       *
       * Antes o painel era renderizado depois da LINHA inteira: no celular (1 coluna) ele
       * aparecia 4 cards abaixo do card clicado, longe de quem clicou. Um item de grade
       * `col-span-full` fica imediatamente abaixo no celular e abaixo da linha no desktop.
       */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <AnimatePresence>
          {sections.map((report) => {
            const isOpen = expandedKind === report.kind;
            return (
              <Fragment key={report.kind}>
                <Card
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
                {isOpen && (
                  /*
                   * `-mt-4` cancela o gap da grade e `[&>div>div]` cola o TOPO do painel no card
                   * (o painel renderiza um wrapper de animacao e, dentro, o Card). Assim os dois
                   * leem como UM bloco, em vez de dois cards empilhados.
                   */
                  <div
                    id={`report-panel-${report.kind}`}
                    className="col-span-full -mt-4 [&>div>div]:rounded-t-none [&>div>div]:border-t-0"
                  >
                    <ReportExpandedPanel kind={report.kind} onCollapse={() => setExpandedKind(null)} />
                  </div>
                )}
              </Fragment>
            );
          })}
        </AnimatePresence>
      </div>
    </div>
  );
};

// 🎨 [FIM: PÁGINA - REPORTS]

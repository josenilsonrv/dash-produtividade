// 🎨 [INÍCIO: PÁGINA - DRE]
import { useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { Button } from '../components/ui/Button.tsx';
import { Card } from '../components/ui/Card.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { Icon } from '../lib/icons.tsx';
import type { DreResult } from '../lib/dre.ts';
import { fetchDre } from '../services/analytics.ts';
import { useConsultaFatiada } from '../services/queries.ts';
import { downloadText, toCsv } from '../lib/download.ts';
import { formatMonthLabel, getCurrentMonth, lastMonths } from '../lib/format.ts';

/** DRE vazia (sem payload ainda): a tela mostra o estado vazio, nunca um número inventado. */
const DRE_VAZIA: DreResult = {
  month: '',
  lines: [],
  netResult: 0,
  hasData: false,
  totals: {
    grossRevenue: 0, deductions: 0, netRevenue: 0, costs: 0, grossProfit: 0,
    operatingExpenses: 0, operatingResult: 0, financialIncome: 0, netResult: 0,
  },
  costCenters: [],
};

/**
 * DRE: Demonstração do Resultado do Exercício.
 *
 * O número é do SERVIDOR (§F2): `GET /api/analytics/dre` devolve a DRE pronta e esta tela só
 * desenha. A tela NÃO lê mais a coleção de `transactions` (§4 da fase 3): o mês mais recente vem de
 * `transactions/months` e o último payload recebido é guardado por mês (trocar de mês sem rede
 * mostra o número oficial já conhecido, não um recálculo — D8: o front não decide dinheiro).
 */
export const DREPage: React.FC = () => {
  const { currentWorkspace, formatCurrency } = useApp();
  const { dados: mesesServidor } = useConsultaFatiada<string[]>('transactions/months');
  const latestMonth = (mesesServidor ?? [])[0] ?? getCurrentMonth();
  const [selectedMonth, setSelectedMonth] = useState('');
  const month = selectedMonth || latestMonth;

  // 🎨 [INÍCIO: PÁGINA - DRE - PAYLOAD DO SERVIDOR]
  /** Último payload OFICIAL de cada mês (cache em memória; a C3 troca por um cache por tela). */
  const cache = useRef(new Map<string, DreResult>());
  const [remoto, setRemoto] = useState<DreResult | null>(null);

  useEffect(() => {
    let ativo = true;
    const chave = `${currentWorkspace.id}|${month}`;
    // Trocar de mês não pode exibir o número do mês anterior: entra o payload daquele mês (se já
    // foi lido) ou o fallback local, nunca o de outro período.
    setRemoto(cache.current.get(chave) ?? null);
    fetchDre(currentWorkspace.id, month)
      .then((payload) => {
        if (!ativo) return;
        cache.current.set(chave, payload);
        setRemoto(payload);
      })
      .catch(() => {
        // Sem rede/erro: a tela segue com o último payload conhecido (ou o fallback local).
      });
    return () => {
      ativo = false;
    };
  }, [currentWorkspace.id, month]);
  // 🎨 [FIM: PÁGINA - DRE - PAYLOAD DO SERVIDOR]

  // Sem payload ainda (primeira carga / mês sem cache): estado VAZIO — a tela não recalcula (§F2).
  const dre = remoto ?? DRE_VAZIA;
  const dreLines = dre.lines;

  const handleExport = () => {
    const rows: (string | number)[][] = [['Linha', 'Valor']];
    dreLines.forEach((line) => rows.push([line.label, line.value]));
    downloadText(`dre-${month}.csv`, toCsv(rows), 'text/csv;charset=utf-8');
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">DRE</h1>
          <p className="text-gray-500 dark:text-gray-400">Demonstração do Resultado do Exercício</p>
        </div>
        <div className="flex gap-2">
          <select value={month} onChange={(e) => setSelectedMonth(e.target.value)} className="px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm">
            {lastMonths(12).reverse().map((m) => <option key={m} value={m}>{formatMonthLabel(m)}</option>)}
          </select>
          <Button variant="secondary" size="sm" onClick={handleExport}><Icon name="file" size={14} /> Exportar</Button>
        </div>
      </div>

      <Card className="p-6">
        {!dre.hasData ? (
          <EmptyState
            icon="file"
            title="Nenhum lançamento neste período."
            description="A DRE é gerada automaticamente a partir dos lançamentos — escolha outro mês ou registre movimentações."
          />
        ) : (
          <div className="space-y-0">
            {dreLines.map((item, i) => (
            <div key={i} className={`flex justify-between py-3 ${item.indent ? 'pl-8' : ''} ${item.highlight ? 'border-t border-gray-200 dark:border-gray-700' : ''} ${item.final ? 'border-t-2 border-gray-300 dark:border-gray-600 pt-4 mt-2' : ''}`}>
              <span className={`text-sm ${item.bold ? 'font-semibold text-gray-900 dark:text-white' : 'text-gray-600 dark:text-gray-300'} ${item.final ? 'text-base' : ''}`}>
                {item.label}
              </span>
              <span className={`text-sm font-mono ${item.bold ? 'font-bold' : 'font-medium'} ${
                item.value >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'
              } ${item.final ? 'text-lg' : ''}`}>
                {formatCurrency(item.value)}
              </span>
            </div>
          ))}
          </div>
        )}
      </Card>

      {/*
        Rateio GERENCIAL por centro de custo (§49): responde "onde o custo foi consumido".
        NÃO altera nenhuma linha do resultado acima — quem não tem centro de custo fica fora.
      */}
      {dre.costCenters.length > 0 && (
        <Card className="p-6">
          <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-3">
            Custos por centro de custo <span className="font-normal text-gray-400">(gerencial — não altera o resultado)</span>
          </h3>
          <div className="space-y-2">
            {dre.costCenters.map((linha) => (
              <div key={linha.costCenterId} className="flex items-center justify-between gap-3 text-sm">
                <span className="text-gray-600 dark:text-gray-300 truncate">{linha.name}</span>
                <span className="font-medium text-gray-900 dark:text-white whitespace-nowrap">
                  {formatCurrency(linha.expenses)}
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
};
// 🎨 [FIM: PÁGINA - DRE]

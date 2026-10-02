// 🎨 [INÍCIO: PÁGINA - INVESTMENTS]
import { useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { Card, MetricCard } from '../components/ui/Card.tsx';
import { ItemActionsMenu } from '../components/ui/ItemActionsMenu.tsx';
import { ConfirmDialog } from '../components/ui/ConfirmDialog.tsx';
import { FinancialDonutChart } from '../components/charts/FinancialDonutChart.tsx';
import { InvestmentFormModal } from '../components/forms/InvestmentFormModal.tsx';
import { PatrimonyMovementModal } from '../components/forms/PatrimonyMovementModal.tsx';
import { OperationalPageLayout } from '../components/layout/OperationalPageLayout.tsx';
import { Icon } from '../lib/icons.tsx';
import { formatPercent, percentual } from '../lib/format.ts';
import type { Investment } from '../types/index.ts';

/** Carteira de investimentos: totais, alocação por tipo e lista com edição/exclusão. */
export const InvestmentsPage: React.FC = () => {
  const { investments, formatCurrency, deleteInvestment } = useApp();
  const [editing, setEditing] = useState<Investment | null>(null);
  const [toDelete, setToDelete] = useState<Investment | null>(null);
  // 🎨 [INÍCIO: PÁGINA - INVESTMENTS - JANELA DO CELULAR]
  /*
   * A página é DONA da janela do celular (`mobileEntryLabel`) e a FECHA ao salvar/cancelar. Sem
   * isto o layout usaria o estado INTERNO e a janela continuaria aberta depois do cadastro.
   */
  const [entradaAberta, setEntradaAberta] = useState(false);
  // 🎨 [FIM: PÁGINA - INVESTMENTS - JANELA DO CELULAR]

  // 🎨 [INÍCIO: PÁGINA - INVESTMENTS - PAINEL DO CADASTRO]
  /*
   * O formulário do investimento (criar E editar) vive no PAINEL ao lado (`InvestmentFormModal` em
   * modo `panel`): não há mais modal do cadastro da própria seção. `versaoDoCadastro` REMONTA o
   * painel a cada save/cancelar — é o que devolve o formulário ao estado limpo.
   */
  const [versaoDoCadastro, setVersaoDoCadastro] = useState(0);

  /** Fecha a janela do celular, encerra a edição e devolve o painel ao formulário limpo. */
  const fecharCadastro = () => {
    setEditing(null);
    // 🎨 [INÍCIO: PÁGINA - INVESTMENTS - FECHAMENTO DA JANELA]
    setEntradaAberta(false);
    // 🎨 [FIM: PÁGINA - INVESTMENTS - FECHAMENTO DA JANELA]
    setVersaoDoCadastro((v) => v + 1);
  };
  // 🎨 [FIM: PÁGINA - INVESTMENTS - PAINEL DO CADASTRO]
  /** MOVIMENTAÇÃO (§22): aporte/resgate/rendimento da subcategoria escolhida. */
  const [movendo, setMovendo] = useState<Investment | null>(null);

  const totalInvested = investments.reduce((s, i) => s + i.amount, 0);
  const totalCurrent = investments.reduce((s, i) => s + i.currentValue, 0);
  const totalReturn = totalCurrent - totalInvested;
  // `percentual` devolve 0 quando nao ha base: sem isto, a carteira VAZIA mostrava "NaN%".
  const totalReturnPercent = percentual(totalReturn, totalInvested);

  const allocationData = investments.map(i => ({
    name: i.type,
    value: i.currentValue,
  }));


  return (
    /*
     * Mesmo PADRÃO das demais seções (`OperationalPageLayout`): título, descrição e o cadastro AO
     * LADO (`aside`) — que no celular vira uma janela aberta pelo botão sob o título.
     */
    <OperationalPageLayout
      title="Investimentos"
      description="Patrimônio investido"
      mobileEntryLabel={editing ? 'Editar investimento' : 'Novo investimento'}
      mobileEntryOpen={editing ? true : entradaAberta}
      onMobileEntryOpenChange={(aberto) => {
        setEntradaAberta(aberto);
        if (!aberto) { setEditing(null); setVersaoDoCadastro((v) => v + 1); }
      }}
      aside={
        /*
         * Cadastro da seção AO LADO (padrão de Despesas): o MESMO formulário cria e edita — o modal
         * deixou de existir. `key` remonta o painel a cada save/cancelar para limpar os campos.
         */
        <InvestmentFormModal
          key={versaoDoCadastro}
          variant="panel"
          isOpen
          onClose={fecharCadastro}
          editing={editing}
        />
      }
    >
      <div className="space-y-6">

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard title="Total Investido" value={formatCurrency(totalInvested)} icon="wallet" color="#3b82f6" />
        <MetricCard title="Valor Atual" value={formatCurrency(totalCurrent)} icon="chartColumn" color="#22c55e" />
        <MetricCard title="Rentabilidade" value={formatCurrency(totalReturn)} icon="trendingUp" color="#0ea5e9" trend={{ value: totalReturnPercent, positive: totalReturn > 0 }} />
        <MetricCard title="% Retorno" value={formatPercent(totalReturnPercent, 2)} icon="target" color="#f59e0b" />
      </div>

      {/* Gráfico em largura total: nada ao lado (conceito de amplitude) */}
      <FinancialDonutChart title="Alocação" data={allocationData} height={320} />

      {/* Investments List */}
      <Card className="p-6">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">Meus Investimentos</h3>
          <div className="space-y-3">
            {investments.map(inv => {
              const returnPercent = percentual(inv.currentValue - inv.amount, inv.amount);
              return (
                <div key={inv.id} className="flex items-center justify-between gap-2 p-3 rounded-xl bg-gray-50 dark:bg-gray-700/50">
                  <div className="min-w-0">
                    <p className="font-medium text-gray-900 dark:text-white break-words">{inv.name}</p>
                    <p className="text-xs text-gray-500 truncate">{inv.type} • {inv.institution}</p>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <p className="font-semibold text-gray-900 dark:text-white whitespace-nowrap">{formatCurrency(inv.currentValue)}</p>
                    <p className={`text-xs font-medium whitespace-nowrap ${returnPercent >= 0 ? 'text-green-600' : 'text-red-500'}`}>
                      {returnPercent >= 0 ? '+' : ''}{formatPercent(returnPercent, 2)}%
                    </p>
                  </div>
                  {/* MOVIMENTAÇÃO (§22): aporte/resgate/rendimento na modal da própria
                      subcategoria — gera o lançamento vinculado que aparece em Transações. */}
                  <button
                    onClick={() => setMovendo(inv)}
                    title="Movimentar (aporte, resgate, rendimento)"
                    aria-label="Movimentar investimento"
                    className="p-1.5 rounded-lg text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-colors flex-shrink-0"
                  >
                    <Icon name="switch" size={16} />
                  </button>
                  <ItemActionsMenu
                      onEdit={() => setEditing(inv)}
                    onDelete={() => setToDelete(inv)}
                    itemLabel="investimento"
                    className="ml-2"
                  />
                </div>
              );
            })}
          </div>
        </Card>

      </div>

      {/* A movimentação (§22) continua em JANELA: tem histórico e atende várias subcategorias. */}
      <PatrimonyMovementModal
        isOpen={!!movendo}
        onClose={() => setMovendo(null)}
        alvo="investment"
        alvoId={movendo?.id ?? ''}
        nome={movendo?.name ?? ''}
        valorAtual={movendo?.currentValue ?? 0}
        tipos={['aporte', 'resgate', 'rendimento']}
      />

      <ConfirmDialog
        isOpen={!!toDelete}
        title="Excluir investimento"
        message={toDelete ? `Excluir o investimento "${toDelete.name}"? Esta ação não pode ser desfeita.` : ''}
        confirmLabel="Excluir"
        onConfirm={() => { if (toDelete) deleteInvestment(toDelete.id); }}
        onClose={() => setToDelete(null)}
      />
    </OperationalPageLayout>
  );
};
// 🎨 [FIM: PÁGINA - INVESTMENTS]

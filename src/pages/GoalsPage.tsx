// 🎨 [INÍCIO: PÁGINA - GOALS]
import { Fragment, useEffect, useMemo, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { useApp } from '../context/AppContext.tsx';
import { ConfirmDialog } from '../components/ui/ConfirmDialog.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { OperationalPageLayout } from '../components/layout/OperationalPageLayout.tsx';
import { DataListPanel } from '../components/layout/DataListPanel.tsx';
import { PageMetrics } from '../components/layout/PageMetrics.tsx';
import { GoalSummary } from '../components/goals/GoalSummary.tsx';
import { GoalExpandedPanel } from '../components/goals/GoalExpandedPanel.tsx';
import { GoalFormModal } from '../components/forms/GoalFormModal.tsx';
import { previsaoDaMeta } from '../lib/metas.ts';
import { avaliarLembretesDasMetas } from '../services/goals.ts';
import type { Goal } from '../types/index.ts';



/**
 * Metas e Cofrinhos — MESMO conceito da seção de Cartões:
 * grid compacto, um card expandido por vez, detalhes INLINE (sem rota/modal).
 */
export const GoalsPage: React.FC = () => {
  const { goals, goalMovements, formatCurrency, deleteGoal } = useApp();

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Goal | null>(null);
  const [toDelete, setToDelete] = useState<Goal | null>(null);
  // 🎨 [INÍCIO: PÁGINA - GOALS - JANELA DO CELULAR]
  /*
   * Controla a janela do celular (`mobileEntryLabel`). Sem isto o layout usa o estado INTERNO e a
   * janela continuava aberta depois de salvar — o usuário cadastrava e ficava preso na modal.
   */
  const [entradaAberta, setEntradaAberta] = useState(false);
  // 🎨 [FIM: PÁGINA - GOALS - JANELA DO CELULAR]

  // 🎨 [INÍCIO: PÁGINA - GOALS - PAINEL DO CADASTRO]
  /*
   * O formulário da meta (criar E editar) vive no PAINEL ao lado (`GoalFormModal` em modo `panel`):
   * não há mais modal do cadastro da própria seção. `versaoDoCadastro` REMONTA o painel a cada
   * save/cancelar — é o que devolve o formulário ao estado limpo, já que os campos pertencem ao
   * componente, não à página.
   */
  const [versaoDoCadastro, setVersaoDoCadastro] = useState(0);

  /** Fecha a janela do celular, encerra a edição e devolve o painel ao formulário limpo. */
  const fecharCadastro = () => {
    setEditing(null);
    // 🎨 [INÍCIO: PÁGINA - GOALS - FECHAMENTO DA JANELA]
    setEntradaAberta(false);
    // 🎨 [FIM: PÁGINA - GOALS - FECHAMENTO DA JANELA]
    setVersaoDoCadastro((v) => v + 1);
  };
  // 🎨 [FIM: PÁGINA - GOALS - PAINEL DO CADASTRO]

  const totalTarget = goals.reduce((s, g) => s + g.targetAmount, 0);
  const totalSaved = goals.reduce((s, g) => s + g.currentAmount, 0);
  const overallProgress = totalTarget > 0 ? (totalSaved / totalTarget) * 100 : 0;

  const movementCount = (goalId: string) => goalMovements.filter((m) => m.goalId === goalId).length;

  // 🎨 [INÍCIO: PÁGINA - GOALS - PREVISAO DAS METAS]
  /*
   * A previsão é calculada UMA vez por render e entregue ao card e ao painel: os dois mostram
   * exatamente a mesma situação/cor (dias restantes, ritmo dos depósitos e previsão de conclusão).
   */
  const previsoes = useMemo(
    () =>
      new Map(
        goals.map((goal) => [
          goal.id,
          previsaoDaMeta(
            goal,
            goalMovements.filter((m) => m.goalId === goal.id),
          ),
        ]),
      ),
    [goals, goalMovements],
  );
  const antecipadas = [...previsoes.values()].filter(
    (p) => p.situacao === 'concluida_antecipada',
  ).length;
  const emAlerta = [...previsoes.values()].filter(
    (p) => p.situacao === 'atencao' || p.situacao === 'atrasada',
  ).length;

  /*
   * LEMBRETES: abrir a tela reavalia as metas (o servidor deduplica por meta/situação/dia). É o
   * que garante aviso mesmo sem cron; a chamada não bloqueia a tela.
   */
  useEffect(() => {
    void avaliarLembretesDasMetas().catch(() => undefined);
  }, []);
  // 🎨 [FIM: PÁGINA - GOALS - PREVISAO DAS METAS]



  return (
    <OperationalPageLayout
      title="Metas e Cofrinhos"
      description={`${goals.length} metas • reservas que não são despesas`}
      mobileEntryLabel={editing ? 'Editar meta' : 'Nova meta'}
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
        <GoalFormModal
          key={versaoDoCadastro}
          variant="panel"
          isOpen
          onClose={fecharCadastro}
          editing={editing}
        />
      }
    >
      <DataListPanel
        metrics={
          <PageMetrics
            items={[
              { label: 'Metas ativas', value: String(goals.length) },
              { label: 'Alvo total', value: formatCurrency(totalTarget), tone: 'brand' },
              { label: 'Acumulado', value: formatCurrency(totalSaved), tone: 'positive' },
              { label: 'Progresso', value: `${overallProgress.toFixed(1)}%` },
              { label: 'Antes do prazo', value: String(antecipadas), tone: 'brand' },
              {
                label: 'Atenção/atraso',
                value: String(emAlerta),
                tone: emAlerta > 0 ? 'negative' : 'positive',
              },
            ]}
          />
        }
      >
        {goals.length === 0 ? (
          <EmptyState
            icon="target"
            title="Nenhuma meta cadastrada"
            description="Use o formulário ao lado para criar sua primeira meta ou cofrinho."
          />
        ) : (
          /*
           * O painel da meta abre logo ABAIXO do card dela, na MESMA grade (`col-span-full`).
           * Antes ele vinha depois da LINHA: no celular (1 coluna) aparecia 3 cards abaixo do
           * card clicado, longe de quem clicou.
           */
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            <AnimatePresence>
              {goals.map((goal) => (
                <Fragment key={goal.id}>
                  <GoalSummary
                    goal={goal}
                    previsao={previsoes.get(goal.id)!}
                    expanded={expandedId === goal.id}
                    movementCount={movementCount(goal.id)}
                    onToggle={() => setExpandedId((prev) => (prev === goal.id ? null : goal.id))}
                    onEdit={() => setEditing(goal)}
                    onDelete={() => setToDelete(goal)}
                  />
                  {expandedId === goal.id && (
                    /* `-mt-4` cancela o gap e `[&>div>div]` cola o topo do painel no card acima. */
                    <div className="md:col-span-2 xl:col-span-3 -mt-4 [&>div>div]:rounded-t-none [&>div>div]:border-t-0">
                      <GoalExpandedPanel
                        goal={goal}
                        previsao={previsoes.get(goal.id)!}
                        onCollapse={() => setExpandedId(null)}
                      />
                    </div>
                  )}
                </Fragment>
              ))}
            </AnimatePresence>
          </div>
        )}
      </DataListPanel>

      <ConfirmDialog
        isOpen={!!toDelete}
        title="Excluir meta"
        message={toDelete ? `Excluir a meta "${toDelete.name}"? As movimentações registradas também saem do histórico.` : ''}
        confirmLabel="Excluir"
        onConfirm={() => { if (toDelete) deleteGoal(toDelete.id); }}
        onClose={() => setToDelete(null)}
      />
    </OperationalPageLayout>
  );
};

// 🎨 [FIM: PÁGINA - GOALS]

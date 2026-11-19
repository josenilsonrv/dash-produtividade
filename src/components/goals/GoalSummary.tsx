// 🎨 [INÍCIO: COMPONENTE - GOALSUMMARY]
import { Card } from '../ui/Card.tsx';
import { ItemActionsMenu } from '../ui/ItemActionsMenu.tsx';
import { Icon, resolveIcon } from '../../lib/icons.tsx';
import { formatCurrency, formatDate } from '../../lib/format.ts';
import { corDaSituacao, motivoDaPrevisao, rotuloDaSituacao } from '../../lib/metas.ts';
import type { Goal, PrevisaoDaMeta } from '../../types/index.ts';

// 🎨 [INÍCIO: COMPONENTE - GOALSUMMARY - GOAL SUMMARY PROPS]
export interface GoalSummaryProps {
  goal: Goal;
  /** Previsão calculada pela PÁGINA (`previsaoDaMeta`) — dias, ritmo e situação. */
  previsao: PrevisaoDaMeta;
  expanded: boolean;
  movementCount: number;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

/**
 * Card resumido da meta/cofrinho — mesmo conceito da seção de Cartões.
 * O botão "Detalhes" abre o painel inline, sem trocar de página nem abrir modal.
 */
// 🎨 [FIM: COMPONENTE - GOALSUMMARY - GOAL SUMMARY PROPS]
// 🎨 [INÍCIO: COMPONENTE - GOALSUMMARY - GOAL SUMMARY]
export const GoalSummary: React.FC<GoalSummaryProps> = ({
  goal,
  previsao,
  expanded,
  movementCount,
  onToggle,
  onEdit,
  onDelete,
}) => {
  const cor = corDaSituacao(previsao.situacao);
  const progress = previsao.progresso;
  const done = previsao.situacao === 'concluida' || previsao.situacao === 'concluida_antecipada';
  const dias = previsao.diasRestantes;

  // 🎨 [INÍCIO: COMPONENTE - GOALSUMMARY - DIAS E SITUACAO]
  /*
   * Concluída fala em ANTECEDÊNCIA (o pedido: "quantos dias de antecedência foi concluída");
   * em andamento fala em quanto FALTA; prazo vencido fala há quantos dias.
   */
  const prazoTexto = done
    ? previsao.diasDeAntecedencia !== null && previsao.diasDeAntecedencia > 0
      ? `Concluída ${previsao.diasDeAntecedencia} dia${previsao.diasDeAntecedencia === 1 ? '' : 's'} antes do prazo`
      : previsao.diasDeAntecedencia === 0
        ? 'Concluída no prazo'
        : previsao.diasDeAntecedencia !== null && previsao.diasDeAntecedencia < 0
          ? `Concluída ${Math.abs(previsao.diasDeAntecedencia)} dia${previsao.diasDeAntecedencia === -1 ? '' : 's'} após o prazo`
          : 'Concluída'
    : dias > 0
      ? `Faltam ${dias} dia${dias === 1 ? '' : 's'}`
      : dias === 0
        ? 'Vence hoje'
        : `Vencida há ${Math.abs(dias)} dia${Math.abs(dias) === 1 ? '' : 's'}`;
  // 🎨 [FIM: COMPONENTE - GOALSUMMARY - DIAS E SITUACAO]

  return (
    <Card className="p-5 flex flex-col">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="w-11 h-11 rounded-inner flex items-center justify-center flex-shrink-0"
            style={{ backgroundColor: `${goal.color}22`, color: goal.color }}
          >
            <Icon name={resolveIcon(goal.icon)} size={20} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <p className="font-semibold text-gray-900 dark:text-white truncate">{goal.name}</p>
              <span className={`text-[11px] px-2 py-0.5 rounded-full font-medium ${cor.chip}`}>
                {rotuloDaSituacao(previsao.situacao)}
              </span>
            </div>
            <p className="text-xs text-gray-500 dark:text-gray-400">Prazo: {formatDate(goal.deadline)}</p>
            <p className={`text-xs font-medium ${cor.texto}`}>{prazoTexto}</p>
          </div>
        </div>

        <div className="flex-shrink-0">
          <ItemActionsMenu onEdit={onEdit} onDelete={onDelete} itemLabel="meta" size={15} />
        </div>
      </div>

      <div className="mt-4">
        <div className="flex justify-between text-sm mb-1">
          <span className="text-gray-500 dark:text-gray-400">{formatCurrency(goal.currentAmount)}</span>
          <span className="font-medium text-gray-900 dark:text-white">{formatCurrency(goal.targetAmount)}</span>
        </div>
        {/* 🎨 [INÍCIO: COMPONENTE - GOALSUMMARY - BARRA POR SITUACAO] */}
        {/*
          A BARRA é o semáforo: verde = dentro do prazo, âmbar = atenção, vermelho = atraso e
          ROXO = concluída COM ANTECEDÊNCIA (roxo não existe na paleta de identidade da meta).
          A cor vem de `corDaSituacao` — nunca de `goal.color`, que fica no ícone ao lado.
        */}
        <div
          className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2.5"
          role="progressbar"
          aria-valuenow={Math.min(Math.round(progress), 100)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`Progresso da meta ${goal.name}: ${rotuloDaSituacao(previsao.situacao)}`}
          title={motivoDaPrevisao(previsao)}
        >
          <div
            className="h-2.5 rounded-full transition-all duration-500"
            style={{ width: `${Math.min(progress, 100)}%`, backgroundColor: cor.barra }}
          />
        </div>
        {/* 🎨 [FIM: COMPONENTE - GOALSUMMARY - BARRA POR SITUACAO] */}
        <div className="flex justify-between text-xs text-gray-500 dark:text-gray-400 mt-1">
          <span>{progress.toFixed(0)}% {done ? 'concluído 🎉' : 'concluído'}</span>
          <span className={done ? cor.texto : undefined}>
            {done ? 'Objetivo atingido' : `Faltam ${formatCurrency(previsao.falta)}`}
          </span>
        </div>
      </div>

      <div className="mt-auto pt-4 flex items-center justify-between gap-2">
        <p className="text-xs text-gray-500 dark:text-gray-400">
          {movementCount === 0 ? 'Sem movimentações' : `${movementCount} movimentaç${movementCount > 1 ? 'ões' : 'ão'}`}
          {previsao.depositos > 0 ? ` • ${previsao.depositos} depósito${previsao.depositos > 1 ? 's' : ''}` : ''}
        </p>
        <button
          onClick={onToggle}
          aria-expanded={expanded}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium text-indigo-600 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-colors"
        >
          {expanded ? 'Recolher' : 'Detalhes'}
          <Icon name={expanded ? 'chevronUp' : 'chevronDown'} size={15} />
        </button>
      </div>
    </Card>
  );
};
// 🎨 [FIM: COMPONENTE - GOALSUMMARY - GOAL SUMMARY]
// 🎨 [FIM: COMPONENTE - GOALSUMMARY]

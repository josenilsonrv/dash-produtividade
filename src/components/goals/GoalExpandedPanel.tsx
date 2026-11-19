// 🎨 [INÍCIO: COMPONENTE - GOALEXPANDEDPANEL]
import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { useApp } from '../../context/AppContext.tsx';
import { Card } from '../ui/Card.tsx';
import { Button } from '../ui/Button.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { MoneyInput } from '../ui/Field.tsx';
import { SegmentedControl } from '../ui/SegmentedControl.tsx';
import { MiniStat } from '../ui/MiniStat.tsx';
import { Icon } from '../../lib/icons.tsx';
import { formatCurrency, formatDate } from '../../lib/format.ts';
import { valorDaMoeda } from '../../lib/money.ts';
import { corDaSituacao, motivoDaPrevisao, rotuloDaSituacao } from '../../lib/metas.ts';
import type { Goal, GoalMovementType, PrevisaoDaMeta } from '../../types/index.ts';

// 🎨 [INÍCIO: COMPONENTE - GOALEXPANDEDPANEL - GOAL TAB]
type GoalTab = 'summary' | 'movements' | 'evolution';
// 🎨 [FIM: COMPONENTE - GOALEXPANDEDPANEL - GOAL TAB]

// 🎨 [INÍCIO: COMPONENTE - GOALEXPANDEDPANEL - GOAL EXPANDED PANEL PROPS]
export interface GoalExpandedPanelProps {
  goal: Goal;
  /** Previsão calculada pela PÁGINA — a MESMA que pinta o card logo acima. */
  previsao: PrevisaoDaMeta;
  onCollapse: () => void;
}

/**
 * Painel de gestão da meta/cofrinho, aberto INLINE — mesmo conceito dos Cartões:
 * ver → expandir → entender tudo → recolher (§18/§23).
 */
// 🎨 [FIM: COMPONENTE - GOALEXPANDEDPANEL - GOAL EXPANDED PANEL PROPS]
// 🎨 [INÍCIO: COMPONENTE - GOALEXPANDEDPANEL - GOAL EXPANDED PANEL]
export const GoalExpandedPanel: React.FC<GoalExpandedPanelProps> = ({ goal, previsao, onCollapse }) => {
  const { accounts, goalMovements, addGoalMovement, deleteGoalMovement } = useApp();
  const [tab, setTab] = useState<GoalTab>('summary');
  const [type, setType] = useState<GoalMovementType>('deposit');
  const [amount, setAmount] = useState('0,00');
  // 🎨 [INÍCIO: COMPONENTE - GOALEXPANDEDPANEL - CONSIDERAR CONTAS]
  /*
   * "Depositar sem levar em consideração as contas" é uma ESCOLHA EXPLÍCITA, não um canto do
   * select: no modo `sem_conta` o campo de conta nem aparece e o payload vai sem `accountId` —
   * a meta sobe e nenhum saldo é debitado. O padrão segue a conta VINCULADA à meta; se ela não
   * tem conta, o padrão é `sem_conta` (antes caía em `accounts[0]`, debitando uma conta que o
   * usuário não escolheu).
   */
  const [modoConta, setModoConta] = useState<'conta' | 'sem_conta'>(
    goal.accountId ? 'conta' : 'sem_conta',
  );
  const [accountId, setAccountId] = useState(goal.accountId ?? '');
  // 🎨 [FIM: COMPONENTE - GOALEXPANDEDPANEL - CONSIDERAR CONTAS]

  const movements = useMemo(
    () => goalMovements.filter((m) => m.goalId === goal.id).sort((a, b) => b.date.localeCompare(a.date)),
    [goalMovements, goal.id],
  );

  /** Evolução: acumulado após cada movimentação. */
  const evolution = useMemo(() => {
    let running = 0;
    return [...movements]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((m) => {
        running += m.type === 'deposit' ? m.amount : -m.amount;
        return { ...m, accumulated: running };
      });
  }, [movements]);

  const cor = corDaSituacao(previsao.situacao);
  const remaining = previsao.falta;
  const diasRestantesTexto =
    previsao.diasRestantes >= 0
      ? `${previsao.diasRestantes} dia${previsao.diasRestantes === 1 ? '' : 's'}`
      : `vencido há ${Math.abs(previsao.diasRestantes)} dia${Math.abs(previsao.diasRestantes) === 1 ? '' : 's'}`;

  const moveAmount = valorDaMoeda(amount);
  const canMove = moveAmount > 0 && (type === 'deposit' || moveAmount <= goal.currentAmount);

  const handleMove = () => {
    if (!canMove) return;
    addGoalMovement({
      goalId: goal.id,
      type,
      amount: moveAmount,
      // Sem esta condição o depósito "sem conta" mandaria a conta escolhida antes de trocar de
      // modo — e o saldo seria debitado sem o usuário pedir.
      ...(modoConta === 'conta' && accountId ? { accountId } : {}),
    });
    setAmount('0,00');
  };

  const tabs = [
    { value: 'summary' as GoalTab, label: 'Resumo' },
    { value: 'movements' as GoalTab, label: 'Movimentações' },
    { value: 'evolution' as GoalTab, label: 'Evolução' },
  ];

  const inputClass =
    'w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm outline-none focus:ring-2 focus:ring-indigo-500';

  return (
    <motion.div
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.4, ease: 'easeOut' }}
    >
      <Card className="p-5">
        {/*
          Só o controle de RECOLHER. O nome, o prazo e o progresso já estão no card logo acima (o
          painel é a continuação dele) — repetir o cabeçalho dava a sensação de card duplicado.
        */}
        <div className="flex items-center justify-end -mt-1">
          <button
            onClick={onCollapse}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium text-gray-500 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-colors"
          >
            Recolher <Icon name="chevronUp" size={15} />
          </button>
        </div>

        <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-3">
          <MiniStat label="Acumulado" value={formatCurrency(goal.currentAmount)} />
          <MiniStat label="Objetivo" value={formatCurrency(goal.targetAmount)} />
          <MiniStat label="Falta" value={formatCurrency(remaining)} tone={remaining > 0 ? 'negative' : 'positive'} />
          <MiniStat label="Dias restantes" value={diasRestantesTexto} />
          <MiniStat
            label="Previsão de conclusão"
            value={previsao.previsaoConclusao ? formatDate(previsao.previsaoConclusao) : 'Sem previsão'}
          />
          <MiniStat
            label={previsao.diasRestantes >= 0 ? 'Guardar/mês' : 'Prazo vencido'}
            value={formatCurrency(previsao.necessarioPorMes)}
          />
        </div>

        {/* 🎨 [INÍCIO: COMPONENTE - GOALEXPANDEDPANEL - SITUACAO DA META] */}
        {/*
          Explica a COR da barra do card: a situação vem dos DEPÓSITOS (valor e histórico) contra o
          prazo. Conclusão antecipada aparece em roxo; atraso em vermelho; atenção em âmbar.
        */}
        <div className="mt-3 rounded-inner border border-gray-200/80 dark:border-gray-700/70 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`text-[11px] px-2 py-0.5 rounded-full font-medium ${cor.chip}`}>
              {rotuloDaSituacao(previsao.situacao)}
            </span>
            <p className={`text-xs ${cor.texto}`}>{motivoDaPrevisao(previsao)}</p>
          </div>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
            Ritmo: {formatCurrency(previsao.ritmoMensal)}/mês
            {previsao.depositos > 0
              ? ` • ${previsao.depositos} depósito${previsao.depositos > 1 ? 's' : ''}`
              : ' • sem depósitos'}
            {previsao.ultimoDeposito ? ` • último em ${formatDate(previsao.ultimoDeposito)}` : ''}
            {previsao.necessarioPorMes > 0
              ? ` • necessário: ${formatCurrency(previsao.necessarioPorMes)}/mês`
              : ''}
          </p>
        </div>
        {/* 🎨 [FIM: COMPONENTE - GOALEXPANDEDPANEL - SITUACAO DA META] */}

        <div className="mt-4 rounded-inner border border-gray-200/80 dark:border-gray-700/70 p-4">
          <SegmentedControl
            ariaLabel="Tipo de movimentação"
            fullWidth
            size="sm"
            options={[
              { value: 'deposit', label: 'Depositar' },
              { value: 'withdrawal', label: 'Retirar' },
            ]}
            value={type}
            onChange={(value) => setType(value as GoalMovementType)}
          />

          <div className="mt-3">
            <SegmentedControl
              ariaLabel="Considerar contas no depósito"
              fullWidth
              size="sm"
              options={[
                { value: 'conta', label: 'Debitar de uma conta' },
                { value: 'sem_conta', label: 'Não considerar contas' },
              ]}
              value={modoConta}
              onChange={(value) => setModoConta(value as 'conta' | 'sem_conta')}
            />
          </div>

          <div className="mt-3 flex flex-col sm:flex-row sm:items-center gap-2">
            <MoneyInput
              value={amount}
              onChange={setAmount}
              placeholder="Valor (R$)"
              aria-label="Valor da movimentação"
              className="sm:w-40"
            />
            {modoConta === 'conta' && (
              <select
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                aria-label="Conta"
                className={`${inputClass} sm:flex-1`}
              >
                <option value="">Sem conta — só atualizar a meta</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.name} - {a.institution}</option>
                ))}
              </select>
            )}
            <Button onClick={handleMove} disabled={!canMove}>
              <Icon name={type === 'deposit' ? 'add' : 'download'} size={15} />
              {type === 'deposit' ? 'Depositar' : 'Retirar'}
            </Button>
          </div>

          <p className="text-xs text-gray-400 dark:text-gray-500 mt-2">
            Movimentação de cofrinho <strong>não é despesa nem receita</strong> — apenas move o valor entre a conta e a reserva.
          </p>
          {modoConta === 'sem_conta' && (
            <p className="text-xs text-violet-600 dark:text-violet-300 mt-1">
              Sem conta: a meta sobe e <strong>nenhum saldo é debitado</strong>.
            </p>
          )}
        </div>

        <div className="mt-4 overflow-x-auto">
          <SegmentedControl
            ariaLabel="Seções da meta"
            options={tabs}
            value={tab}
            onChange={setTab}
            size="sm"
            className="min-w-max"
          />
        </div>

        <div className="mt-4 pt-4 border-t border-gray-200/80 dark:border-gray-700/70">
          {tab === 'summary' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <MiniStat label="Movimentações" value={String(movements.length)} />
              <MiniStat
                label="Depositado"
                value={formatCurrency(movements.filter((m) => m.type === 'deposit').reduce((s, m) => s + m.amount, 0))}
                tone="positive"
              />
              <MiniStat
                label="Retirado"
                value={formatCurrency(movements.filter((m) => m.type === 'withdrawal').reduce((s, m) => s + m.amount, 0))}
                tone="negative"
              />
            </div>
          )}

          {tab === 'movements' &&
            (movements.length === 0 ? (
              <EmptyState
                icon="piggyBank"
                title="Nenhuma movimentação"
                description="Registre um depósito ou uma retirada no painel acima."
              />
            ) : (
              <div className="space-y-1.5">
                {movements.map((m) => (
                  <div key={m.id} className="flex items-center justify-between gap-3 text-sm">
                    <span className="flex items-center gap-2 min-w-0 text-gray-600 dark:text-gray-300">
                      <Icon
                        name={m.type === 'deposit' ? 'trendingUp' : 'trendingDown'}
                        size={14}
                        className={m.type === 'deposit' ? 'text-green-600' : 'text-amber-500'}
                      />
                      <span className="truncate">
                        {formatDate(m.date)}
                        {m.accountId ? ` • ${accounts.find((a) => a.id === m.accountId)?.name ?? 'conta'}` : ''}
                      </span>
                    </span>
                    <span className="flex items-center gap-2">
                      <span className={`font-medium whitespace-nowrap ${m.type === 'deposit' ? 'text-green-600' : 'text-amber-500'}`}>
                        {m.type === 'deposit' ? '+' : '-'} {formatCurrency(m.amount)}
                      </span>
                      <button
                        onClick={() => deleteGoalMovement(m.id)}
                        title="Excluir movimentação"
                        aria-label="Excluir movimentação"
                        className="p-1 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                      >
                        <Icon name="trash" size={14} />
                      </button>
                    </span>
                  </div>
                ))}
              </div>
            ))}

          {tab === 'evolution' &&
            (evolution.length === 0 ? (
              <EmptyState
                icon="chartLine"
                title="Sem evolução registrada"
                description="A evolução aparece conforme as movimentações forem feitas."
              />
            ) : (
              <div className="space-y-2">
                {evolution.map((m, index) => {
                  const share = goal.targetAmount > 0 ? (m.accumulated / goal.targetAmount) * 100 : 0;
                  // O acumulado MAIS RECENTE usa a cor da situação atual (semáforo); as barras
                  // anteriores mantêm a cor da meta, porque representam o passado — não o status.
                  const ultima = index === evolution.length - 1;
                  return (
                    <div key={m.id}>
                      <div className="flex items-center justify-between gap-3 text-xs text-gray-500 dark:text-gray-400">
                        <span>{formatDate(m.date)}</span>
                        <span className="font-medium text-gray-900 dark:text-white">{formatCurrency(m.accumulated)}</span>
                      </div>
                      <div className="mt-1 w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2">
                        <div
                          className="h-2 rounded-full transition-all duration-500"
                          style={{
                            width: `${Math.max(Math.min(share, 100), 0)}%`,
                            backgroundColor: ultima ? cor.barra : goal.color,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
        </div>
      </Card>
    </motion.div>
  );
};
// 🎨 [FIM: COMPONENTE - GOALEXPANDEDPANEL - GOAL EXPANDED PANEL]

// 🎨 [FIM: COMPONENTE - GOALEXPANDEDPANEL]

// 🎨 [INÍCIO: PÁGINA - AIASSISTANT]
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { Button } from '../components/ui/Button.tsx';
import { Card } from '../components/ui/Card.tsx';
import { getCurrentMonth } from '../lib/format.ts';
import { cardPurchasesTotal, totalByType } from '../lib/totals.ts';
import { categoryBreakdown } from '../lib/reportSections.ts';
import { contasCorrentes, saldoEmContasCorrentes } from '../lib/saldo.ts';
import { useConsultaFatiada } from '../services/queries.ts';
import type { Transaction } from '../types/index.ts';

/**
 * Assistente Financeiro ("FIN") — respostas heurísticas derivadas dos dados reais.
 * Desativado para o usuário pela flag `AI_ASSISTANT_ENABLED` (ver `src/lib/featureFlags.ts`), mas segue
 * no código e é renderizado no smoke como rede de segurança contra tela branca.
 */
export const AIAssistantPage: React.FC = () => {
  const { accounts, categories, formatCurrency, goals, investments } = useApp();
  /*
   * FATIA do MÊS CORRENTE (§T3 / §4 da fase 3): o assistente só precisa dos lançamentos deste mês,
   * lidos do SERVIDOR (`GET /api/transactions?from&to`) — nunca a coleção inteira.
   */
  // 🎨 [INÍCIO: PÁGINA - AIASSISTANT - FATIA DO MES]
  const currentMonth = getCurrentMonth();
  const { dados: monthTxServidor } = useConsultaFatiada<Transaction[]>('transactions', {
    from: `${currentMonth}-01`,
    to: `${currentMonth}-31`,
  });
  const monthTx = monthTxServidor ?? [];
  // 🎨 [FIM: PÁGINA - AIASSISTANT - FATIA DO MES]
  const [messages, setMessages] = useState<{ role: 'user' | 'assistant'; content: string }[]>([
    { role: 'assistant', content: 'Olá! Sou o FIN, seu assistente financeiro. Posso ajudar com análises, resumos e insights sobre suas finanças. O que gostaria de saber?' }
  ]);
  const [input, setInput] = useState('');
  const chatRef = useRef<HTMLDivElement>(null);

  // 🎨 [INÍCIO: PÁGINA - AIASSISTANT - PROCESS QUESTION]
  const processQuestion = useCallback((question: string): string => {
    const q = question.toLowerCase();

    if (q.includes('gastei') || q.includes('gastos') || q.includes('despesas')) {
      const total = totalByType(monthTx, 'expense');
      return `Este mês você gastou um total de ${formatCurrency(total)} em despesas. Isso representa suas saídas até o momento.`;
    }
    if (q.includes('recebi') || q.includes('receita') || q.includes('renda')) {
      const total = totalByType(monthTx, 'income');
      return `Suas receitas deste mês totalizam ${formatCurrency(total)}.`;
    }
    if (q.includes('saldo') || q.includes('quanto tenho')) {
      // SALDO = só as contas correntes, acumulado (dono do cálculo: `src/lib/saldo.ts`).
      const correntes = contasCorrentes(accounts);
      const total = saldoEmContasCorrentes(accounts);
      return `Seu saldo atual em conta corrente é de ${formatCurrency(total)}, em ${correntes.length} conta(s) corrente(s).`;
    }
    if (q.includes('cartão') || q.includes('fatura')) {
      const cardSpent = cardPurchasesTotal(monthTx);
      return `Seus gastos com cartão de crédito este mês totalizam ${formatCurrency(cardSpent)}.`;
    }
    if (q.includes('categoria') || q.includes('mais gastei')) {
      // Composição pelo CONTRATO (§3), na fonte única de Relatórios.
      const sorted = categoryBreakdown(monthTx, 'expense', categories).slice(0, 5);
      if (sorted.length > 0) {
        return `Suas maiores categorias de gasto este mês são:\n${sorted.map((item, i) => `${i + 1}. ${item.name}: ${formatCurrency(item.value)}`).join('\n')}`;
      }
      return 'Não há dados de despesas por categoria neste mês.';
    }
    if (q.includes('meta') || q.includes('objetivo')) {
      return `Você possui ${goals.length} metas ativas. A mais urgente é "${goals[0]?.name}" com ${((goals[0]?.currentAmount || 0) / (goals[0]?.targetAmount || 1) * 100).toFixed(0)}% concluída.`;
    }
    if (q.includes('investimento')) {
      const total = investments.reduce((s, i) => s + i.currentValue, 0);
      const invested = investments.reduce((s, i) => s + i.amount, 0);
      const ret = total - invested;
      return `Seu patrimônio em investimentos é de ${formatCurrency(total)}, com rentabilidade de ${formatCurrency(ret)} (${((ret / invested) * 100).toFixed(2)}%).`;
    }
    if (q.includes('resumo') || q.includes('summary')) {
      const income = totalByType(monthTx, 'income');
      const expenses = totalByType(monthTx, 'expense');
      const balance = saldoEmContasCorrentes(accounts);
      return `Resumo Financeiro:\n\nSaldo em conta corrente: ${formatCurrency(balance)}\nReceitas do mês: ${formatCurrency(income)}\nDespesas do mês: ${formatCurrency(expenses)}\nResultado: ${formatCurrency(income - expenses)}\n\n${income > expenses ? 'Você está no positivo! Continue assim.' : 'Atenção: suas despesas estão maiores que suas receitas.'}`;
    }
    if (q.includes('previsão') || q.includes('projetado') || q.includes('futuro')) {
      const balance = saldoEmContasCorrentes(accounts);
      const avgExpenses = totalByType(monthTx, 'expense');
      const projected = balance - avgExpenses;
      return `Com base nas suas despesas deste mês (${formatCurrency(avgExpenses)}), seu saldo projetado para o final do mês seria aproximadamente ${formatCurrency(projected)}.`;
    }

    return 'Posso ajudar com informações sobre seus gastos, receitas, saldo, investimentos, metas, cartões e muito mais. Tente perguntar algo como "Quanto gastei este mês?" ou "Faça um resumo financeiro."';
  }, [monthTx, accounts, categories, goals, investments]);
  // 🎨 [FIM: PÁGINA - AIASSISTANT - PROCESS QUESTION]

  const handleSend = () => {
    if (!input.trim()) return;
    const userMessage = input.trim();
    setMessages(prev => [...prev, { role: 'user', content: userMessage }]);
    setInput('');

    setTimeout(() => {
      const response = processQuestion(userMessage);
      setMessages(prev => [...prev, { role: 'assistant', content: response }]);
    }, 500);
  };

  useEffect(() => {
    if (chatRef.current) {
      chatRef.current.scrollTop = chatRef.current.scrollHeight;
    }
  }, [messages]);

  return (
    <div className="flex flex-col h-[calc(100vh-8rem)]">
      <div className="mb-4">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Assistente Financeiro (FIN)</h1>
        <p className="text-gray-500 dark:text-gray-400">Pergunte sobre suas finanças em linguagem natural</p>
      </div>

      <Card className="flex-1 flex flex-col overflow-hidden">
        {/* Chat Messages */}
        <div ref={chatRef} className="flex-1 overflow-y-auto p-6 space-y-4">
          {messages.map((msg, i) => (
            <div key={i} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[80%] px-4 py-3 rounded-2xl ${
                msg.role === 'user'
                  ? 'bg-indigo-600 text-white rounded-br-md'
                  : 'bg-gray-100 dark:bg-gray-700 text-gray-900 dark:text-white rounded-bl-md'
              }`}>
                <p className="text-sm whitespace-pre-line">{msg.content}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Quick Actions */}
        <div className="px-6 py-2 border-t border-gray-100 dark:border-gray-700">
          <div className="flex flex-wrap gap-2">
            {['Resumo financeiro', 'Quanto gastei?', 'Meu saldo', 'Investimentos'].map(q => (
              <button
                key={q}
                onClick={() => { setInput(q); }}
                className="px-3 py-1.5 text-xs bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 rounded-full hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors"
              >
                {q}
              </button>
            ))}
          </div>
        </div>

        {/* Input */}
        <div className="p-4 border-t border-gray-200 dark:border-gray-700">
          <div className="flex gap-3">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSend()}
              placeholder="Pergunte algo sobre suas finanças..."
              className="flex-1 px-4 py-3 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
            />
            <Button onClick={handleSend}>Enviar</Button>
          </div>
        </div>
      </Card>
    </div>
  );
};
// 🎨 [FIM: PÁGINA - AIASSISTANT]

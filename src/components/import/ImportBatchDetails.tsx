// 🎨 [INÍCIO: COMPONENTE - IMPORTBATCHDETAILS]
import { useMemo } from 'react';
import { formatCurrency, formatDate, formatTime } from '../../lib/format.ts';
import { categorySourceLabel } from '../../lib/transactionSource.ts';
import { nomeDeOrigem, resumoDoLote, transacoesDoLote } from '../../lib/importBatch.ts';
import { useConsultaFatiada } from '../../services/queries.ts';
import { Icon } from '../../lib/icons.tsx';
import type { Category, ImportJob, Transaction } from '../../types/index.ts';

/**
 * Detalhe EXPANSÍVEL de um lote do Histórico de Importações (H1).
 *
 * Vale para TODAS as origens (arquivo, Open Finance, Mercado Pago): os lançamentos são derivados
 * do próprio `importJobId` (§46), sem endpoint nem schema novo. Aqui só se APRESENTA o dado — o
 * cálculo é do lançamento (plano `calculos-fonte-unica`).
 *
 * ESTRUTURA (§D10): quando o lote foi importado com um MODELO de extração do usuário, o detalhe
 * mostra a MESMA estrutura configurada — `Data | Descrição | Valor` —, porque as demais
 * informações do PDF (saldo, ID, agência) foram IGNORADAS na coleta. Nas outras origens, e nos
 * lotes importados automaticamente, a tabela completa continua igual.
 */
// 🎨 [INÍCIO: COMPONENTE - IMPORTBATCHDETAILS - IMPORT BATCH DETAILS PROPS]
export interface ImportBatchDetailsProps {
  job: ImportJob;
  categories: Category[];
  /** `contrato` = `Data | Descrição | Valor`; `completa` (padrão) = a tabela do Histórico. */
  estrutura?: 'contrato' | 'completa';
}
// 🎨 [FIM: COMPONENTE - IMPORTBATCHDETAILS - IMPORT BATCH DETAILS PROPS]

// 🎨 [INÍCIO: COMPONENTE - IMPORTBATCHDETAILS - IMPORT BATCH DETAILS]
export const ImportBatchDetails: React.FC<ImportBatchDetailsProps> = ({
  job,
  categories,
  estrutura = 'completa',
}) => {
  // FATIA por lote (§4 da fase 3): só os lançamentos DESTE `importJobId` vêm do servidor — a tela
  // de Importação não baixa a coleção inteira de `transactions` só para abrir um lote.
  const { dados } = useConsultaFatiada<Transaction[]>('transactions', { importJobId: job.id });
  const transactions = useMemo(() => dados ?? [], [dados]);
  // Sob demanda: só o lote aberto é calculado (H1/§11 — Histórico com muitos lotes).
  const linhas = useMemo(() => transacoesDoLote(transactions, job), [transactions, job]);
  const resumo = useMemo(() => resumoDoLote(linhas), [linhas]);
  const nomesDeCategoria = useMemo(
    () => new Map(categories.map((categoria) => [categoria.id, categoria.name])),
    [categories],
  );
  const possiveis = job.possibleItems ?? [];

  return (
    <div className="space-y-4 p-4 bg-gray-50 dark:bg-gray-800/50">
      <p className="text-sm font-medium text-gray-700 dark:text-gray-200">
        Lançamentos do lote ({resumo.total} · {resumo.renomeados} renomeados)
      </p>

      {linhas.length > 0 ? (
        <div className="overflow-auto rounded-xl border border-gray-200 dark:border-gray-700">
          <table className={estrutura === 'contrato' ? 'w-full min-w-[420px]' : 'w-full min-w-[780px]'}>
            <thead className="bg-gray-100 dark:bg-gray-700/50">
              <tr>
                <th className="text-left px-3 py-2 text-xs font-medium text-gray-500 uppercase">Data</th>
                {estrutura === 'completa' && (
                  <>
                    <th className="text-left px-3 py-2 text-xs font-medium text-gray-500 uppercase">Hora</th>
                    <th className="text-left px-3 py-2 text-xs font-medium text-gray-500 uppercase">Nome de origem</th>
                    <th className="text-left px-3 py-2 text-xs font-medium text-gray-500 uppercase">Nome atual</th>
                    <th className="text-left px-3 py-2 text-xs font-medium text-gray-500 uppercase">Categoria (origem)</th>
                  </>
                )}
                <th className="text-right px-3 py-2 text-xs font-medium text-gray-500 uppercase">Valor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
              {linhas.map(({ transaction, renomeada }) => (
                <tr key={transaction.id}>
                  <td className="px-3 py-2 text-sm text-gray-600 dark:text-gray-300 whitespace-nowrap">
                    {formatDate(transaction.date)}
                  </td>
                  {estrutura === 'completa' ? (
                    <>
                      {/* HORA da transação (vem do provedor). Sem hora gravada, `—` — nunca inventada. */}
                      <td className="px-3 py-2 text-sm text-gray-600 dark:text-gray-300 whitespace-nowrap">
                        {formatTime(transaction.occurredAt) || '—'}
                      </td>
                      <td className="px-3 py-2 text-sm">
                        {/* H2/H3: o nome de origem em tom suave quando o usuário o renomeou. */}
                        <span
                          className={
                            renomeada ? 'text-gray-400 dark:text-gray-500' : 'text-gray-900 dark:text-white'
                          }
                        >
                          {nomeDeOrigem(transaction)}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-sm">
                        <span className="text-gray-900 dark:text-white font-medium">{transaction.description}</span>
                        {renomeada && (
                          <span className="ml-2 px-1.5 py-0.5 rounded-md text-[10px] uppercase tracking-wide bg-indigo-50 text-indigo-600 dark:bg-indigo-900/30 dark:text-indigo-300">
                            renomeado
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-sm text-gray-700 dark:text-gray-200">
                        {nomesDeCategoria.get(transaction.categoryId) ?? '—'}
                        {transaction.categorySource && (
                          <span className="ml-2 text-xs text-gray-400 dark:text-gray-500">
                            {categorySourceLabel(transaction.categorySource)}
                          </span>
                        )}
                      </td>
                    </>
                  ) : (
                    // Estrutura do CONTRATO (§D10): a descrição efetiva do lançamento (§53).
                    <td className="px-3 py-2 text-sm text-gray-900 dark:text-white">
                      {nomeDeOrigem(transaction)}
                    </td>
                  )}
                  <td
                    className={`px-3 py-2 text-sm text-right font-medium whitespace-nowrap ${
                      transaction.type === 'income' ? 'text-green-600' : 'text-red-500'
                    }`}
                  >
                    {transaction.type === 'income' ? '+' : '-'} {formatCurrency(transaction.amount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : job.imported > 0 ? (
        // D7: `job.imported` pode ser maior que a lista (removido ou absorvido por pareamento).
        <div className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300 text-sm">
          <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
          <span>Os lançamentos deste lote não existem mais (desfeito ou absorvido por pareamento).</span>
        </div>
      ) : (
        <p className="text-sm text-gray-500 dark:text-gray-400">Nenhum lançamento neste lote.</p>
      )}

      {possiveis.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">
            Possíveis correspondências (não importadas)
          </p>
          <ul className="text-sm text-gray-700 dark:text-gray-200 space-y-1">
            {possiveis.map((item, index) => (
              <li key={index} className="flex items-center gap-2">
                <Icon name="unlink" size={14} className="text-gray-400 shrink-0" />
                <span className="text-gray-500 dark:text-gray-400 whitespace-nowrap">{formatDate(item.date)}</span>
                <span>{item.description}</span>
                <span className="text-gray-500 dark:text-gray-400">{formatCurrency(item.amount)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};
// 🎨 [FIM: COMPONENTE - IMPORTBATCHDETAILS - IMPORT BATCH DETAILS]
// 🎨 [FIM: COMPONENTE - IMPORTBATCHDETAILS]

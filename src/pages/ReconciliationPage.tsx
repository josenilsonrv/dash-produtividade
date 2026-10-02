// 🎨 [INÍCIO: PÁGINA - RECONCILIATION]
import { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { useConsultaFatiada } from '../services/queries.ts';
import { Button } from '../components/ui/Button.tsx';
import { Card } from '../components/ui/Card.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { PageMetrics } from '../components/layout/PageMetrics.tsx';
import { Icon } from '../lib/icons.tsx';
import { DUPLICATE_LEVEL_LABEL } from '../lib/importDedup.ts';
import { ImportFileModal } from '../components/import/ImportFileModal.tsx';
import type { ImportFormat } from '../components/import/ImportFileModal.tsx';
import type { ImportJob, Transaction } from '../types/index.ts';

/**
 * Conciliação (§44): compara os lançamentos IMPORTADOS com a base.
 *
 * Estados: conciliada, não conciliada e possível correspondência.
 * Possíveis correspondências nunca entram sozinhas — o usuário decide aqui.
 */

/** Teto de linhas por FATIA (§T3): a tela não baixa a coleção inteira. */
const LIMITE = 200;

/** Linha separada para conciliação (§44) — o item guarda o PAR que a dedup encontrou (§2.2). */
type ItemPossivel = NonNullable<ImportJob['possibleItems']>[number];

/**
 * Uma "possível correspondência": a linha separada + o lançamento que JÁ EXISTE.
 *
 * O par chega do servidor (`matchedTransactionId`) — antes a tela recomparava o item contra a
 * COLEÇÃO INTEIRA (`findDuplicateEntreContas`). Aqui só buscamos o original por id (fatia de 1).
 */
// 🎨 [INÍCIO: PÁGINA - RECONCILIATION - POSSIVEL CORRESPONDENCIA]
const PossivelCorrespondencia: React.FC<{ job: ImportJob; item: ItemPossivel; index: number }> = ({ job, item, index }) => {
  const { accounts, confirmPossibleItem, dismissPossibleItem, formatCurrency, formatDate } = useApp();
  const { dados: original } = useConsultaFatiada<Transaction>(
    `transactions/${item.matchedTransactionId}`,
    {},
    Boolean(item.matchedTransactionId),
  );

  return (
    <div className="flex flex-col gap-3 px-3 py-3 rounded-inner border border-amber-200 dark:border-amber-900/40 bg-amber-50 dark:bg-amber-900/10">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
        <div className="min-w-0">
          <p className="text-[10px] uppercase tracking-wide text-gray-400">{job.format}</p>
          <p className="text-sm text-gray-900 dark:text-white truncate">{item.description}</p>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {formatDate(item.date)} • {formatCurrency(item.amount)} •{' '}
            {accounts.find((a) => a.id === item.accountId)?.name ?? '—'}
          </p>
        </div>
        <div className="min-w-0">
          <p className="text-[10px] uppercase tracking-wide text-gray-400">Já existe</p>
          {original ? (
            <>
              <p className="text-sm text-gray-900 dark:text-white truncate">{original.description}</p>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {formatDate(original.date)} • {formatCurrency(original.amount)} •{' '}
                {accounts.find((a) => a.id === original.accountId)?.name ?? '—'}
              </p>
            </>
          ) : (
            <p className="text-xs text-gray-500 dark:text-gray-400">correspondência não localizada</p>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button size="sm" variant="secondary" onClick={() => { void dismissPossibleItem(job.id, index); }}>
          <Icon name="close" size={14} /> Confirmar duplicata
        </Button>
        <Button size="sm" onClick={() => { void confirmPossibleItem(job.id, index); }}>
          <Icon name="check" size={14} /> Não é duplicata
        </Button>
      </div>
    </div>
  );
};
// 🎨 [FIM: PÁGINA - RECONCILIATION - POSSIVEL CORRESPONDENCIA]

export const ReconciliationPage: React.FC = () => {
  const {
    accounts, importJobs, setTransactionReconciliation, formatCurrency, formatDate,
  } = useApp();

  const [showReconciled, setShowReconciled] = useState(false);
  const [importFormat, setImportFormat] = useState<ImportFormat | null>(null);

  /*
   * FATIA (T3/§2.3): a lista vem do SERVIDOR, já restrita aos IMPORTADOS e a um dos lados da
   * conciliação (`reconciled`). Antes a tela lia `transactions` inteira e separava em memória — o
   * que obrigava a baixar o histórico todo só para conciliar algumas linhas. Os contadores também
   * saem do servidor (`/count`), então nem o número depende de trazer a coleção.
   */
  // 🎨 [INÍCIO: PÁGINA - RECONCILIATION - FATIA POR CONCILIACAO]
  const { dados: listadasServidor } = useConsultaFatiada<Transaction[]>('transactions', {
    imported: true,
    reconciled: showReconciled,
    limit: LIMITE,
  });
  const listed = listadasServidor ?? [];

  const { dados: contagemPendentes } = useConsultaFatiada<{ total: number }>('transactions/count', {
    imported: true,
    reconciled: false,
  });
  const { dados: contagemConciliadas } = useConsultaFatiada<{ total: number }>('transactions/count', {
    imported: true,
    reconciled: true,
  });
  const unreconciledCount = contagemPendentes?.total ?? 0;
  const reconciledCount = contagemConciliadas?.total ?? 0;
  const importedCount = unreconciledCount + reconciledCount;
  // 🎨 [FIM: PÁGINA - RECONCILIATION - FATIA POR CONCILIACAO]

  const pendingJobs = useMemo(
    () => importJobs.filter((job) => (job.possibleItems ?? []).length > 0),
    [importJobs],
  );
  const possibleCount = pendingJobs.reduce((sum, job) => sum + (job.possibleItems ?? []).length, 0);

  const head = (
    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Conciliação</h1>
        <p className="text-gray-500 dark:text-gray-400">
          Confronte os lançamentos importados com os já existentes
        </p>
      </div>

      {/* Importação direta: a instrução da tela precisa ser acionável daqui. */}
      <div className="flex items-center gap-2">
        <span className="text-xs text-gray-500 dark:text-gray-400 hidden sm:inline">Importar extrato:</span>
        {(['OFX', 'CSV', 'Excel'] as ImportFormat[]).map((format) => (
          <Button key={format} size="sm" variant="secondary" onClick={() => setImportFormat(format)}>
            <Icon name="upload" size={14} /> {format}
          </Button>
        ))}
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      {head}

      <Card>
        <PageMetrics
          items={[
            {
              label: 'Não conciliadas',
              value: String(unreconciledCount),
              tone: unreconciledCount > 0 ? 'negative' : 'positive',
            },
            { label: 'Conciliadas', value: String(reconciledCount), tone: 'positive' },
            {
              label: 'Possíveis correspondências',
              value: String(possibleCount),
              tone: possibleCount > 0 ? 'brand' : 'default',
            },
          ]}
        />
      </Card>

      {pendingJobs.length > 0 && (
        <Card className="p-5">
          <h3 className="font-semibold text-gray-900 dark:text-white mb-1">Possíveis correspondências</h3>
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
            Encontradas por <strong>{DUPLICATE_LEVEL_LABEL.similar}</strong> na importação — inclusive entre
            <strong> contas diferentes</strong> (Mercado Pago × banco × arquivo). Elas <strong>não</strong> entraram
            na base: confirme a duplicata ou diga que é um lançamento diferente.
          </p>

          <div className="space-y-4">
            {pendingJobs.map((job) => (
              <div key={job.id} className="space-y-2">
                <p className="text-xs uppercase tracking-wide text-gray-400">{job.file}</p>
                {(job.possibleItems ?? []).map((item, index) => (
                  <PossivelCorrespondencia key={`${job.id}-${index}`} job={job} item={item} index={index} />
                ))}
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h3 className="font-semibold text-gray-900 dark:text-white">
            {showReconciled ? 'Lançamentos conciliados' : 'Lançamentos importados não conciliados'}
          </h3>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="secondary" onClick={() => setShowReconciled((prev) => !prev)}>
              <Icon name={showReconciled ? 'eye' : 'badgeCheck'} size={14} />
              {showReconciled ? 'Ver pendentes' : 'Ver conciliados'}
            </Button>
            {!showReconciled && unreconciledCount > 0 && (
              <Button size="sm" onClick={() => listed.forEach((t) => setTransactionReconciliation(t.id, true))}>
                <Icon name="badgeCheck" size={14} /> Conciliar todas
              </Button>
            )}
          </div>
        </div>

        {listed.length === 0 ? (
          <EmptyState
            icon={importedCount === 0 ? 'upload' : 'badgeCheck'}
            title={
              importedCount === 0
                ? 'Nenhum lançamento importado'
                : showReconciled
                  ? 'Nada conciliado ainda'
                  : 'Tudo conciliado'
            }
            description={
              importedCount === 0
                ? 'Use os botões OFX / CSV / Excel no topo para importar um extrato e comece a conciliar.'
                : 'Use os botões acima para alternar a visualização.'
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-gray-200 dark:border-gray-700">
                  <th className="text-left px-3 py-2 text-xs font-semibold text-gray-500 uppercase">Data</th>
                  <th className="text-left px-3 py-2 text-xs font-semibold text-gray-500 uppercase">Descrição</th>
                  <th className="text-left px-3 py-2 text-xs font-semibold text-gray-500 uppercase hidden sm:table-cell">Conta</th>
                  <th className="text-right px-3 py-2 text-xs font-semibold text-gray-500 uppercase">Valor</th>
                  <th className="text-right px-3 py-2 text-xs font-semibold text-gray-500 uppercase">Ação</th>
                </tr>
              </thead>
              <tbody>
                {listed.map((t) => (
                  <tr key={t.id} className="border-b border-gray-100 dark:border-gray-700/50">
                    <td className="px-3 py-2 text-sm text-gray-500 whitespace-nowrap">{formatDate(t.date)}</td>
                    <td className="px-3 py-2 text-sm text-gray-900 dark:text-white">{t.description}</td>
                    <td className="px-3 py-2 text-sm text-gray-600 dark:text-gray-300 hidden sm:table-cell">
                      {accounts.find((a) => a.id === t.accountId)?.name ?? '-'}
                    </td>
                    <td className="px-3 py-2 text-sm font-medium text-gray-900 dark:text-white text-right whitespace-nowrap">
                      {formatCurrency(t.amount)}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        onClick={() => setTransactionReconciliation(t.id, !t.reconciled)}
                        title={t.reconciled ? 'Desmarcar conciliação' : 'Marcar como conciliado'}
                        aria-label={t.reconciled ? 'Desmarcar conciliação' : 'Marcar como conciliado'}
                        className="p-1.5 rounded-lg text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-colors"
                      >
                        <Icon name={t.reconciled ? 'close' : 'check'} size={15} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {importFormat && (
        <ImportFileModal isOpen onClose={() => setImportFormat(null)} format={importFormat} />
      )}
    </div>
  );
};

// 🎨 [FIM: PÁGINA - RECONCILIATION]

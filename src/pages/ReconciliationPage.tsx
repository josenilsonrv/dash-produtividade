// 🎨 [INÍCIO: PÁGINA - RECONCILIATION]
import { useEffect, useMemo, useState } from 'react';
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
import { ehRotuloEstrutural, fatorPreferencial, ROTULO_DO_FATOR, textoDaChave, validarChaveDaRegra } from '../lib/categorizer.ts';
import type { AlcanceDaRegra } from '../lib/categorizer.ts';
import { mudancaEmLote } from '../lib/transactionSource.ts';
import { fetchRulePreview } from '../services/categoryRules.ts';
import { resolverTransferencia } from '../services/conciliation.ts';
import type { ResolucaoDeTransferencia, TransferenciaSemContraparte } from '../services/conciliation.ts';
import { refreshAfterSync } from '../services/db.ts';
import type { ImportJob, Transaction } from '../types/index.ts';

/**
 * Conciliação (§44): compara os lançamentos IMPORTADOS com a base.
 *
 * Estados: conciliada, não conciliada e possível correspondência.
 * Possíveis correspondências nunca entram sozinhas — o usuário decide aqui.
 */

/** Teto de linhas por FATIA (§T3): a tela não baixa a coleção inteira. */
const LIMITE = 200;

/** Estilo do `<select>` da categorização (mesmo padrão dos seletores das telas). */
const CLASSE_SELECT =
  'px-2 py-1.5 rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent';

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
    categories, updateTransaction, addCategoryRule, currentWorkspace, pushToast,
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

  /*
   * NÃO CATEGORIZADAS (§64): a fatia que o usuário abre para CATEGORIZAR — e, se quiser, ensinar
   * uma REGRA PERMANENTE (§45). A régua é do SERVIDOR (`?semCategoria=true`, idêntica ao `/count`),
   * então a lista e o número falam do MESMO conjunto. Categorizar usa o FLUXO ÚNICO (`mudancaEmLote`
   * + `updateTransaction`, que preserva os FATOS §50 e grava `categorySource="manual"`): a linha sai
   * da fatia na hora (`invalidarFatia('transactions')`).
   */
  // 🎨 [INÍCIO: PÁGINA - RECONCILIATION - NAO CATEGORIZADAS]
  const [selecionadas, setSelecionadas] = useState<string[]>([]);
  const [bulkCategory, setBulkCategory] = useState('');
  const [bulkPermanente, setBulkPermanente] = useState(false);
  /** Linhas com o "permanente" marcado ANTES de escolher a categoria. */
  const [permanentes, setPermanentes] = useState<Record<string, boolean>>({});

  const { dados: naoCategorizadasServidor } = useConsultaFatiada<Transaction[]>('transactions', {
    imported: true,
    semCategoria: true,
    limit: LIMITE,
  });
  const naoCategorizadas = naoCategorizadasServidor ?? [];
  const { dados: contagemNaoCategorizadas } = useConsultaFatiada<{ total: number }>(
    'transactions/count',
    { imported: true, semCategoria: true },
  );
  const naoCategorizadasCount = contagemNaoCategorizadas?.total ?? 0;

  /** Categorias válidas para o TIPO do lançamento (mesma régua do formulário). */
  const categoriasDoTipo = (t: Transaction) =>
    categories.filter((c) => c.type === t.type || c.type === 'both');

  const selecionadasTx = (): Transaction[] =>
    naoCategorizadas.filter((t) => selecionadas.includes(t.id));

  /** Categorias válidas para os TIPOS das linhas selecionadas (∪ `both`). */
  const categoriasParaLote = useMemo(() => {
    const tipos = new Set(selecionadasTx().map((t) => t.type));
    return categories.filter((c) => c.type === 'both' || tipos.has(c.type));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categories, naoCategorizadas, selecionadas]);

  /**
   * Fator comum às selecionadas (§45): só dá para "tornar permanente" quando TODAS apontam para o
   * mesmo estabelecimento/pessoa — senão a regra pegaria coisas diferentes.
   */
  const fatorComum = useMemo(() => {
    const alvos = naoCategorizadas.filter((t) => selecionadas.includes(t.id));
    if (alvos.length === 0) return undefined;
    const fatores = alvos.map((t) => fatorPreferencial(t.counterparties));
    const primeiro = fatores[0];
    if (!primeiro) return undefined;
    const mesmo = fatores.every((f) => f && f.kind === primeiro.kind && f.name === primeiro.name);
    return mesmo ? primeiro : undefined;
  }, [naoCategorizadas, selecionadas]);

  const erroDaChave = fatorComum ? validarChaveDaRegra(fatorComum.name) : undefined;
  const podeTornarPermanenteEmLote = Boolean(fatorComum) && !erroDaChave;

  /** Alcance da palavra comum — do SERVIDOR (§45): quantos lançamentos a regra pegaria. */
  const [alcanceEmLote, setAlcanceEmLote] = useState<AlcanceDaRegra | null>(null);
  useEffect(() => {
    if (!(bulkPermanente && fatorComum && podeTornarPermanenteEmLote)) {
      setAlcanceEmLote(null);
      return;
    }
    let ativo = true;
    fetchRulePreview(currentWorkspace.id, fatorComum.name, 'both')
      .then((alcance) => { if (ativo) setAlcanceEmLote(alcance); })
      .catch(() => {});
    return () => { ativo = false; };
  }, [bulkPermanente, fatorComum, podeTornarPermanenteEmLote, currentWorkspace.id]);

  /** Aplica a categoria pelo FLUXO ÚNICO (§50): o que é do usuário muda, os fatos ficam. */
  const categorizar = (alvos: Transaction[], categoryId: string) => {
    mudancaEmLote(alvos, { categoryId, categorySource: 'manual' }).forEach(updateTransaction);
  };

  /** Cria a REGRA PERMANENTE (§45) para o fator e reclassifica o histórico que casar. */
  const criarRegraPermanente = (
    fator: NonNullable<ReturnType<typeof fatorPreferencial>>,
    categoryId: string,
  ) => {
    void addCategoryRule({
      kind: fator.kind,
      pattern: textoDaChave(fator.name),
      categoryId,
      type: 'both',
      counterpartyId: fator.id,
      applyNow: true,
    })
      .then((r) =>
        pushToast(
          r.applied > 0
            ? `Regra criada: ${r.applied} lançamento(s) reclassificado(s)${
                (r.ignored ?? 0) > 0 ? ` · ${r.ignored} ignorado(s) porque você já editou` : ''
              }.`
            : 'Categorização permanente criada.',
          'success',
        ),
      )
      .catch((falha) => pushToast(falha instanceof Error ? falha.message : String(falha), 'error'));
  };

  /** Uma linha: categoriza e, se o "permanente" estava marcado, ensina a regra. */
  const categorizarLinha = (t: Transaction, categoryId: string) => {
    if (!categoryId) return;
    categorizar([t], categoryId);
    if (permanentes[t.id]) {
      const fator = fatorPreferencial(t.counterparties);
      if (fator && !validarChaveDaRegra(fator.name)) criarRegraPermanente(fator, categoryId);
    }
    setPermanentes((anterior) => {
      const proximo = { ...anterior };
      delete proximo[t.id];
      return proximo;
    });
  };

  const applyBulkCategory = () => {
    if (!bulkCategory) return;
    categorizar(selecionadasTx(), bulkCategory);
    if (bulkPermanente && fatorComum && podeTornarPermanenteEmLote) {
      criarRegraPermanente(fatorComum, bulkCategory);
    }
    setSelecionadas([]);
    setBulkCategory('');
    setBulkPermanente(false);
  };

  const toggleSelecionada = (id: string) =>
    setSelecionadas((anterior) =>
      anterior.includes(id) ? anterior.filter((x) => x !== id) : [...anterior, id],
    );
  // 🎨 [FIM: PÁGINA - RECONCILIATION - NAO CATEGORIZADAS]


  // 🎨 [INÍCIO: PÁGINA - RECONCILIATION - TRANSFERENCIAS A CONCILIAR]
  /*
   * TRANSFERÊNCIAS SEM CONTRAPARTE (§44): lançamentos importados cujo destino o app não conhece (o
   * Pote do Mercado Pago, ou uma conta apagada). O backend DETECTA; aqui o usuário RESOLVE — define
   * a conta que falta ou diz que não era transferência. A escrita é do servidor (fluxo único + §59).
   */
  const { dados: transferenciasServidor, recarregar: recarregarTransferencias } =
    useConsultaFatiada<TransferenciaSemContraparte[]>('conciliation/transfers');
  const transferenciasAConciliar = transferenciasServidor ?? [];
  const [contaPorCaso, setContaPorCaso] = useState<Record<string, string>>({});
  const [resolvendoId, setResolvendoId] = useState('');

  const resolverCaso = (caso: TransferenciaSemContraparte, resolucao: ResolucaoDeTransferencia) => {
    setResolvendoId(caso.transactionId);
    void resolverTransferencia(caso.transactionId, resolucao)
      .then(async () => {
        await refreshAfterSync();
        recarregarTransferencias();
        pushToast('Transferência conciliada.', 'success');
      })
      .catch((falha) => pushToast(falha instanceof Error ? falha.message : String(falha), 'error'))
      .finally(() => setResolvendoId(''));
  };
  // 🎨 [FIM: PÁGINA - RECONCILIATION - TRANSFERENCIAS A CONCILIAR]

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
            {
              label: 'Não categorizadas',
              value: String(naoCategorizadasCount),
              tone: naoCategorizadasCount > 0 ? 'brand' : 'default',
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


      {/* 🎨 [INÍCIO: PÁGINA - RECONCILIATION - CARTAO TRANSFERENCIAS A CONCILIAR] */}
      {transferenciasAConciliar.length > 0 && (
        <Card className='p-5'>
          <div className='mb-4'>
            <h3 className='font-semibold text-gray-900 dark:text-white'>Transferências a conciliar</h3>
            <p className='text-sm text-gray-500 dark:text-gray-400'>
              {transferenciasAConciliar.length} transferência(s) importada(s) sem contraparte: o app
              não sabe para onde o dinheiro foi (ou veio). Defina a conta que falta — ou diga que não
              era transferência.
            </p>
          </div>
          <div className='space-y-3'>
            {transferenciasAConciliar.map((caso) => (
              <div
                key={caso.transactionId}
                className='flex flex-col gap-3 px-3 py-3 rounded-inner border border-amber-200 dark:border-amber-900/40 bg-amber-50 dark:bg-amber-900/10'
              >
                <div className='flex flex-wrap items-center justify-between gap-2'>
                  <p className='text-sm text-gray-900 dark:text-white'>
                    {formatDate(caso.date)} • {caso.description}
                  </p>
                  <p className='text-sm font-semibold text-gray-900 dark:text-white'>{formatCurrency(caso.amount)}</p>
                </div>
                <p className='text-xs text-gray-500 dark:text-gray-400'>
                  {caso.motivo === 'ORIGEM_INEXISTENTE'
                    ? 'A conta de origem não existe mais — escolha a conta correta.'
                    : 'Falta a conta de destino — escolha para onde o dinheiro foi.'}
                </p>
                <div className='flex flex-wrap items-center gap-2'>
                  <select
                    value={contaPorCaso[caso.transactionId] ?? ''}
                    onChange={(e) => setContaPorCaso((p) => ({ ...p, [caso.transactionId]: e.target.value }))}
                    className={CLASSE_SELECT}
                  >
                    <option value=''>Escolher conta...</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>{a.name}</option>
                    ))}
                  </select>
                  <Button
                    size='sm'
                    disabled={!contaPorCaso[caso.transactionId] || resolvendoId === caso.transactionId}
                    onClick={() =>
                      caso.motivo === 'ORIGEM_INEXISTENTE'
                        ? resolverCaso(caso, { origemId: contaPorCaso[caso.transactionId] })
                        : resolverCaso(caso, { destinoId: contaPorCaso[caso.transactionId] })
                    }
                  >
                    <Icon name='check' size={14} /> Conciliar
                  </Button>
                  <Button
                    size='sm'
                    variant='secondary'
                    disabled={resolvendoId === caso.transactionId}
                    onClick={() => resolverCaso(caso, { converterPara: 'expense' })}
                  >
                    É saída real
                  </Button>
                  <Button
                    size='sm'
                    variant='secondary'
                    disabled={resolvendoId === caso.transactionId}
                    onClick={() => resolverCaso(caso, { converterPara: 'income' })}
                  >
                    É entrada real
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
      {/* 🎨 [FIM: PÁGINA - RECONCILIATION - CARTAO TRANSFERENCIAS A CONCILIAR] */}
      {/* 🎨 [INÍCIO: PÁGINA - RECONCILIATION - CARTAO NAO CATEGORIZADAS] */}
      {naoCategorizadasCount > 0 && (
        <Card className="p-5">
          <div className="mb-4">
            <h3 className="font-semibold text-gray-900 dark:text-white">Não categorizadas (a verificar)</h3>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              {naoCategorizadasCount} lançamento(s) importado(s) sem categoria. Dê uma categoria — e, se
              quiser, ensine uma <strong>regra permanente</strong> para o mesmo estabelecimento/pessoa.
            </p>
          </div>

          {selecionadas.length > 0 && (
            <div className="flex flex-wrap items-center gap-3 p-3 mb-4 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50">
              <span className="text-sm font-medium text-gray-700 dark:text-gray-200">
                {selecionadas.length} selecionada(s)
              </span>
              <select value={bulkCategory} onChange={(e) => setBulkCategory(e.target.value)} className={CLASSE_SELECT}>
                <option value="">Definir categoria...</option>
                {categoriasParaLote.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <Button size="sm" onClick={applyBulkCategory} disabled={!bulkCategory}>
                <Icon name="check" size={14} /> Aplicar categoria
              </Button>
              <label
                className={`flex items-center gap-2 text-xs ${podeTornarPermanenteEmLote ? 'text-gray-600 dark:text-gray-300' : 'text-gray-400 dark:text-gray-500'}`}
                title={fatorComum ? erroDaChave : 'Selecione lançamentos do mesmo estabelecimento/pessoa'}
              >
                <input
                  type="checkbox"
                  checked={bulkPermanente}
                  disabled={!podeTornarPermanenteEmLote}
                  onChange={(e) => setBulkPermanente(e.target.checked)}
                  className="w-3.5 h-3.5 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-50"
                />
                Tornar permanente
                {fatorComum ? ` (${ROTULO_DO_FATOR[fatorComum.kind]}: ${fatorComum.name})` : ''}
              </label>
              {fatorComum && ehRotuloEstrutural(fatorComum.name) && !erroDaChave && (
                <span className="text-xs text-amber-700 dark:text-amber-300">
                  “{fatorComum.name}” é o nome de um meio de pagamento: vai pegar lançamentos de
                  origens diferentes ({alcanceEmLote?.total ?? 0} já existente(s)).
                </span>
              )}
              <Button size="sm" variant="ghost" onClick={() => setSelecionadas([])}>Limpar seleção</Button>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-gray-200 dark:border-gray-700">
                  <th className="w-8 px-3 py-2">
                    <input
                      type="checkbox"
                      aria-label="Selecionar todas"
                      checked={naoCategorizadas.length > 0 && selecionadas.length === naoCategorizadas.length}
                      onChange={(e) => setSelecionadas(e.target.checked ? naoCategorizadas.map((t) => t.id) : [])}
                      className="w-4 h-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                    />
                  </th>
                  <th className="text-left px-3 py-2 text-xs font-semibold text-gray-500 uppercase">Data</th>
                  <th className="text-left px-3 py-2 text-xs font-semibold text-gray-500 uppercase">Descrição</th>
                  <th className="text-left px-3 py-2 text-xs font-semibold text-gray-500 uppercase hidden sm:table-cell">Conta</th>
                  <th className="text-right px-3 py-2 text-xs font-semibold text-gray-500 uppercase">Valor</th>
                  <th className="text-right px-3 py-2 text-xs font-semibold text-gray-500 uppercase">Categoria</th>
                </tr>
              </thead>
              <tbody>
                {naoCategorizadas.map((t) => {
                  const fator = fatorPreferencial(t.counterparties);
                  const permanentePossivel = Boolean(fator) && !validarChaveDaRegra(fator?.name ?? '');
                  return (
                    <tr key={t.id} className="border-b border-gray-100 dark:border-gray-700/50">
                      <td className="px-3 py-2">
                        <input
                          type="checkbox"
                          checked={selecionadas.includes(t.id)}
                          onChange={() => toggleSelecionada(t.id)}
                          aria-label={`Selecionar ${t.description}`}
                          className="w-4 h-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                        />
                      </td>
                      <td className="px-3 py-2 text-sm text-gray-500 whitespace-nowrap">{formatDate(t.date)}</td>
                      <td className="px-3 py-2 text-sm text-gray-900 dark:text-white">{t.description}</td>
                      <td className="px-3 py-2 text-sm text-gray-600 dark:text-gray-300 hidden sm:table-cell">
                        {accounts.find((a) => a.id === t.accountId)?.name ?? '-'}
                      </td>
                      <td className="px-3 py-2 text-sm font-medium text-gray-900 dark:text-white text-right whitespace-nowrap">
                        {formatCurrency(t.amount)}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center justify-end gap-2">
                          <label
                            className={`flex items-center gap-1 text-xs whitespace-nowrap ${permanentePossivel ? 'text-gray-500 dark:text-gray-400' : 'text-gray-300 dark:text-gray-600'}`}
                            title={fator ? `Criar regra permanente (${ROTULO_DO_FATOR[fator.kind]}: ${fator.name})` : 'Sem contraparte para regra'}
                          >
                            <input
                              type="checkbox"
                              checked={Boolean(permanentes[t.id])}
                              disabled={!permanentePossivel}
                              onChange={(e) => setPermanentes((anterior) => ({ ...anterior, [t.id]: e.target.checked }))}
                              className="w-3.5 h-3.5 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-50"
                            />
                            permanente
                          </label>
                          <select
                            value=""
                            onChange={(e) => categorizarLinha(t, e.target.value)}
                            className={CLASSE_SELECT}
                            aria-label={`Categoria de ${t.description}`}
                          >
                            <option value="">Categoria...</option>
                            {categoriasDoTipo(t).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                          </select>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      {/* 🎨 [FIM: PÁGINA - RECONCILIATION - CARTAO NAO CATEGORIZADAS] */}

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

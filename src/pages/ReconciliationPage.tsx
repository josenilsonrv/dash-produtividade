// 🎨 [INÍCIO: PÁGINA - RECONCILIATION]
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useApp } from '../context/AppContext.tsx';
import { Button } from '../components/ui/Button.tsx';
import { Card } from '../components/ui/Card.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { PageMetrics } from '../components/layout/PageMetrics.tsx';
import { Icon } from '../lib/icons.tsx';
import { DUPLICATE_LEVEL_LABEL } from '../lib/importDedup.ts';
import { ImportFileModal } from '../components/import/ImportFileModal.tsx';
import type { ImportFormat } from '../components/import/ImportFileModal.tsx';
import {
  ehRotuloEstrutural,
  fatorPreferencial,
  ROTULO_DO_FATOR,
  textoDaChave,
  validarChaveDaRegra,
} from '../lib/categorizer.ts';
import type { AlcanceDaRegra } from '../lib/categorizer.ts';
import { fetchRulePreview } from '../services/categoryRules.ts';
import { refreshAfterSync } from '../services/db.ts';
import {
  classificarConciliacao,
  conciliarEmLoteRequest,
  definirCategoriaDaConciliacao,
  definirContaDaReceita,
  descartarDaConciliacao,
  fetchFilaDaConciliacao,
  resolverTransferencia,
} from '../services/conciliation.ts';
import { comAtividade } from '../services/collection.ts';
import type {
  FilaDaConciliacao,
  ItemDaConciliacao,
  TipoDaTriagem,
} from '../services/conciliation.ts';
import {
  contaSugerida,
  DESCRICAO_DA_ETAPA,
  TITULO_DA_ETAPA,
} from '../lib/conciliacao.ts';
import type { ImportJob, Transaction } from '../types/index.ts';

/**
 * Conciliação em CASCATA (§44).
 *
 * Um lançamento IMPORTADO/sincronizado percorre: TRIAGEM → RECEITA (falta a conta) →
 * TRANSFERÊNCIA (faltam as pontas) → CATEGORIA (falta a categoria) → CONCLUÍDO.
 *
 * A fila vem do SERVIDOR (`GET /api/conciliation/queue`, agrupada por etapa) e cada ação passa pelo
 * FLUXO ÚNICO de escrita (§50) com a trava §59. Ao concluir, o item "desliza" para o bloco
 * Concluídos (animação `AnimatePresence`/`motion`).
 */

/** Teto de linhas por etapa (o servidor também limita). */
const LIMITE = 200;

/** Estilo do `<select>` da cascata (mesmo padrão dos seletores das telas). */
const CLASSE_SELECT =
  'px-2 py-1.5 rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent';

/** Linha separada para conciliação (§44) — o item guarda o PAR que a dedup encontrou (§2.2). */
type ItemPossivel = NonNullable<ImportJob['possibleItems']>[number];

/* ─────────────────────────────────────────────────────────────────────────────
 * DUPLICATAS NA TRIAGEM (§44): a fila mostra o par ("já existe: … ×") e o usuário decide.
 * ──────────────────────────────────────────────────────────────────────────── */
// 🎨 [INÍCIO: PÁGINA - RECONCILIATION - POSSIVEL CORRESPONDENCIA]
const PossivelCorrespondencia: React.FC<{ job: ImportJob; item: ItemPossivel; index: number }> = ({
  job,
  item,
  index,
}) => {
  const { accounts, confirmPossibleItem, dismissPossibleItem, formatCurrency, formatDate } = useApp();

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
          <p className="text-sm text-gray-900 dark:text-white truncate">
            {item.matchedLevel ? DUPLICATE_LEVEL_LABEL[item.matchedLevel] : 'correspondência'} •{' '}
            {item.matchedTransactionId ? `#${item.matchedTransactionId.slice(0, 8)}` : '—'}
          </p>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            valor {formatCurrency(item.amount)} em {formatDate(item.date)}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button size="sm" variant="secondary" onClick={() => { void dismissPossibleItem(job.id, index); }}>
          <Icon name="close" size={14} /> É duplicata (descarta)
        </Button>
        <Button size="sm" onClick={() => { void confirmPossibleItem(job.id, index); }}>
          <Icon name="check" size={14} /> Não é (segue na cascata)
        </Button>
      </div>
    </div>
  );
};
// 🎨 [FIM: PÁGINA - RECONCILIATION - POSSIVEL CORRESPONDENCIA]

export const ReconciliationPage: React.FC = () => {
  const {
    accounts,
    categories,
    importJobs,
    addCategoryRule,
    currentWorkspace,
    pushToast,
    formatCurrency,
    formatDate,
  } = useApp();

  const [importFormat, setImportFormat] = useState<ImportFormat | null>(null);
  const [fila, setFila] = useState<FilaDaConciliacao | null>(null);
  /** Id do item em operação (trava os botões daquela linha). */
  const [ocupado, setOcupado] = useState('');

  /** Seleções TEMPORÁRIAS da cascata, por item. */
  const [contaPorItem, setContaPorItem] = useState<Record<string, string>>({});
  const [origemPorItem, setOrigemPorItem] = useState<Record<string, string>>({});
  const [destinoPorItem, setDestinoPorItem] = useState<Record<string, string>>({});
  const [permanentes, setPermanentes] = useState<Record<string, boolean>>({});

  /** Seleção em LOTE (triagem e categorias). */
  const [selTriagem, setSelTriagem] = useState<string[]>([]);
  const [selCategoria, setSelCategoria] = useState<string[]>([]);
  const [loteCategoria, setLoteCategoria] = useState('');
  const [lotePermanente, setLotePermanente] = useState(false);
  const [selReceita, setSelReceita] = useState<string[]>([]);
  const [loteConta, setLoteConta] = useState('');
  const [selTransferencia, setSelTransferencia] = useState<string[]>([]);
  const [loteOrigem, setLoteOrigem] = useState('');
  const [loteDestino, setLoteDestino] = useState('');
  const [alcanceLote, setAlcanceLote] = useState<AlcanceDaRegra | null>(null);

  // 🎨 [INÍCIO: PÁGINA - RECONCILIATION - CARGA DA FILA]
  const carregar = useCallback(() => {
    if (!currentWorkspace.id) return;
    void fetchFilaDaConciliacao(currentWorkspace.id, LIMITE)
      .then(setFila)
      .catch((falha) => pushToast(falha instanceof Error ? falha.message : String(falha), 'error'));
  }, [currentWorkspace.id, pushToast]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const vazio: ItemDaConciliacao[] = [];
  const triagem = fila?.grupos.triagem ?? vazio;
  const receita = fila?.grupos.receita ?? vazio;
  const transferencia = fila?.grupos.transferencia ?? vazio;
  const categoria = fila?.grupos.categoria ?? vazio;
  const concluidos = fila?.grupos.concluido ?? vazio;
  const counts = fila?.counts;
  // 🎨 [FIM: PÁGINA - RECONCILIATION - CARGA DA FILA]

  const pendingJobs = useMemo(
    () => importJobs.filter((job) => (job.possibleItems ?? []).length > 0),
    [importJobs],
  );
  const possibleCount = pendingJobs.reduce((soma, job) => soma + (job.possibleItems ?? []).length, 0);

  const nomeDaConta = (id?: string) => accounts.find((a) => a.id === id)?.name ?? '—';

  // 🎨 [INÍCIO: PÁGINA - RECONCILIATION - ACOES DA CASCATA]
  /**
   * Executa UMA ação da cascata: escreve pelo serviço, recarrega as coleções e a fila.
   *
   * A escrita é do SERVIDOR (fluxo único §50 + trava §59); aqui só recarregamos e avisamos.
   */
  const executar = useCallback(
    (id: string, acao: () => Promise<unknown>, sucesso: string) => {
      setOcupado(id);
      void acao()
        .then(async () => {
          await refreshAfterSync();
          carregar();
          pushToast(sucesso, 'success');
        })
        .catch((falha) => pushToast(falha instanceof Error ? falha.message : String(falha), 'error'))
        .finally(() => setOcupado(''));
    },
    [carregar, pushToast],
  );

  /** TRIAGEM: marca o tipo (e conclui direto quando é "SEM categoria"). */
  const triar = (item: ItemDaConciliacao, tipo: TipoDaTriagem, semCategoria = false) =>
    executar(
      item.id,
      () => classificarConciliacao(item.id, tipo, semCategoria),
      semCategoria ? 'Lançamento classificado sem categoria.' : 'Tipo definido.',
    );

  /** Etapa RECEITA: confirma a conta (sugerida pré-selecionada). */
  const confirmarConta = (item: ItemDaConciliacao) =>
    executar(
      item.id,
      () => definirContaDaReceita(item.id, contaPorItem[item.id] ?? contaSugerida(item, accounts)),
      'Conta definida.',
    );

  /** Etapa TRANSFERÊNCIA: define as PONTAS (origem/destino). */
  const conciliarPontas = (item: ItemDaConciliacao) =>
    executar(
      item.id,
      () =>
        resolverTransferencia(item.id, {
          origemId: origemPorItem[item.id] ?? item.accountId,
          destinoId: destinoPorItem[item.id] ?? item.toAccountId,
        }),
      'Transferência conciliada.',
    );

  /** Etapa TRANSFERÊNCIA: não era transferência — converte em saída/entrada real. */
  const converterCaso = (item: ItemDaConciliacao, tipo: 'income' | 'expense') =>
    executar(
      item.id,
      () => resolverTransferencia(item.id, { converterPara: tipo }),
      tipo === 'income' ? 'Convertido em entrada real.' : 'Convertido em saída real.',
    );

  /** Etapa CATEGORIA: define a categoria (e ensina a regra permanente, se marcado §45). */
  const categorizarItem = (item: ItemDaConciliacao, categoryId: string) => {
    if (!categoryId) return;
    const permanente = permanentes[item.id];
    const fator = fatorPreferencial(item.counterparties);
    executar(
      item.id,
      async () => {
        await definirCategoriaDaConciliacao(item.id, categoryId);
        if (permanente && fator && !validarChaveDaRegra(fator.name)) {
          await addCategoryRule({
            kind: fator.kind,
            pattern: textoDaChave(fator.name),
            categoryId,
            type: 'both',
            counterpartyId: fator.id,
            applyNow: true,
          });
        }
      },
      'Categoria definida.',
    );
  };

  /** TRIAGEM: descarta o lançamento (não deveria existir). */
  const descartarItem = (item: ItemDaConciliacao) =>
    executar(item.id, () => descartarDaConciliacao(item.id), 'Lançamento descartado.');
  // 🎨 [FIM: PÁGINA - RECONCILIATION - ACOES DA CASCATA]

  // 🎨 [INÍCIO: PÁGINA - RECONCILIATION - ACOES EM LOTE]
  /** Executa uma ação sobre VÁRIOS itens de uma vez (lote). */
  const executarLote = useCallback(
    (acao: () => Promise<unknown>, sucesso: string) => {
      setOcupado('lote');
      void acao()
        .then(async () => {
          await refreshAfterSync();
          carregar();
          pushToast(sucesso, 'success');
        })
        .catch((falha) => pushToast(falha instanceof Error ? falha.message : String(falha), 'error'))
        .finally(() => setOcupado(''));
    },
    [carregar, pushToast],
  );

  const alternar = (lista: string[], setLista: (v: string[]) => void, id: string) =>
    setLista(lista.includes(id) ? lista.filter((x) => x !== id) : [...lista, id]);

  const triagemSelecionadas = triagem.filter((t) => selTriagem.includes(t.id));
  const categoriaSelecionadas = categoria.filter((t) => selCategoria.includes(t.id));

  /** TRIAGEM em lote: marca o MESMO tipo para todos os selecionados. */
  const aplicarTriagemLote = (tipo: TipoDaTriagem, semCategoria = false) => {
    const ids = triagemSelecionadas.map((t) => t.id);
    if (ids.length === 0) return;
    executarLote(
      () =>
        comAtividade('conciliacao-em-lote', `Classificando ${ids.length} lançamento(s)`, () =>
          conciliarEmLoteRequest({
            action: 'classify',
            transactionIds: ids,
            params: { type: tipo, semCategoria },
          }),
        ),
      `${ids.length} lançamento(s) classificado(s).`,
    );
    setSelTriagem([]);
  };

  /** Categorias válidas para o TIPO do lançamento (mesma régua do formulário). */
  const categoriasDoTipo = (t: Transaction) =>
    categories.filter((c) => c.type === t.type || c.type === 'both');

  /** Categorias válidas para os TIPOS das linhas selecionadas (∪ `both`). */
  const categoriasParaLote = useMemo(() => {
    const tipos = new Set(categoriaSelecionadas.map((t) => t.type));
    return categories.filter((c) => c.type === 'both' || tipos.has(c.type));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categories, categoria, selCategoria]);

  /**
   * Fator comum às selecionadas (§45): só dá para "tornar permanente" quando TODAS apontam para o
   * mesmo estabelecimento/pessoa — senão a regra pegaria coisas diferentes.
   */
  const fatorComum = useMemo(() => {
    if (categoriaSelecionadas.length === 0) return undefined;
    const fatores = categoriaSelecionadas.map((t) => fatorPreferencial(t.counterparties));
    const primeiro = fatores[0];
    if (!primeiro) return undefined;
    return fatores.every((f) => f && f.kind === primeiro.kind && f.name === primeiro.name)
      ? primeiro
      : undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categoria, selCategoria]);

  const erroDaChave = fatorComum ? validarChaveDaRegra(fatorComum.name) : undefined;
  const podePermanenteEmLote = Boolean(fatorComum) && !erroDaChave;

  /** Alcance da palavra comum — do SERVIDOR (§45): quantos lançamentos a regra pegaria. */
  useEffect(() => {
    if (!(lotePermanente && fatorComum && podePermanenteEmLote)) {
      setAlcanceLote(null);
      return;
    }
    let ativo = true;
    fetchRulePreview(currentWorkspace.id, fatorComum.name, 'both')
      .then((alcance) => {
        if (ativo) setAlcanceLote(alcance);
      })
      .catch(() => {});
    return () => {
      ativo = false;
    };
  }, [lotePermanente, fatorComum, podePermanenteEmLote, currentWorkspace.id]);

  /** CATEGORIA em lote: aplica a categoria (e a regra permanente, se marcada). */
  const aplicarCategoriaLote = () => {
    if (!loteCategoria) return;
    const ids = categoriaSelecionadas.map((t) => t.id);
    if (ids.length === 0) return;
    const permanente = lotePermanente && fatorComum && podePermanenteEmLote ? fatorComum : undefined;
    executarLote(
      async () => {
        await comAtividade('conciliacao-em-lote', `Categorizando ${ids.length} lançamento(s)`, () =>
          conciliarEmLoteRequest({
            action: 'category',
            transactionIds: ids,
            params: { categoryId: loteCategoria },
          }),
        );
        if (permanente) {
          await addCategoryRule({
            kind: permanente.kind,
            pattern: textoDaChave(permanente.name),
            categoryId: loteCategoria,
            type: 'both',
            counterpartyId: permanente.id,
            applyNow: true,
          });
        }
      },
      `${ids.length} lançamento(s) categorizado(s).`,
    );
    setSelCategoria([]);
    setLoteCategoria('');
    setLotePermanente(false);
  };

  const receitaSelecionadas = receita.filter((t) => selReceita.includes(t.id));
  const transferenciaSelecionadas = transferencia.filter((t) => selTransferencia.includes(t.id));

  /** RECEITA em lote: confirma a MESMA conta para os selecionados. */
  const aplicarContaLote = () => {
    const ids = receitaSelecionadas.map((t) => t.id);
    if (ids.length === 0 || !loteConta) return;
    executarLote(
      () =>
        comAtividade('conciliacao-em-lote', `Definindo a conta de ${ids.length} lançamento(s)`, () =>
          conciliarEmLoteRequest({
            action: 'account',
            transactionIds: ids,
            params: { accountId: loteConta },
          }),
        ),
      `${ids.length} conta(s) definida(s).`,
    );
    setSelReceita([]);
    setLoteConta('');
  };

  /** TRANSFERÊNCIA em lote: define as MESMAS pontas para os selecionados. */
  const aplicarTransferenciaLote = () => {
    const ids = transferenciaSelecionadas.map((t) => t.id);
    if (ids.length === 0) return;
    executarLote(
      () =>
        comAtividade('conciliacao-em-lote', `Conciliando ${ids.length} transferência(s)`, () =>
          conciliarEmLoteRequest({
            action: 'resolveTransfer',
            transactionIds: ids,
            params: { origemId: loteOrigem || undefined, destinoId: loteDestino || undefined },
          }),
        ),
      `${ids.length} transferência(s) conciliada(s).`,
    );
    setSelTransferencia([]);
    setLoteOrigem('');
    setLoteDestino('');
  };
  // 🎨 [FIM: PÁGINA - RECONCILIATION - ACOES EM LOTE]

  const head = (
    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Conciliação</h1>
        <p className="text-gray-500 dark:text-gray-400">
          Triagem e organização dos lançamentos importados e sincronizados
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
              label: 'A triar',
              value: String(counts?.triagem ?? 0),
              tone: (counts?.triagem ?? 0) > 0 ? 'brand' : 'default',
            },
            {
              label: 'Receita',
              value: String(counts?.receita ?? 0),
              tone: (counts?.receita ?? 0) > 0 ? 'negative' : 'default',
            },
            {
              label: 'Transferência',
              value: String(counts?.transferencia ?? 0),
              tone: (counts?.transferencia ?? 0) > 0 ? 'negative' : 'default',
            },
            {
              label: 'Categoria',
              value: String(counts?.categoria ?? 0),
              tone: (counts?.categoria ?? 0) > 0 ? 'negative' : 'default',
            },
            { label: 'Concluídos', value: String(counts?.concluido ?? 0), tone: 'positive' },
          ]}
        />
      </Card>

      {/* 🎨 [INÍCIO: PÁGINA - RECONCILIATION - BLOCO TRIAGEM] */}
      <Card className="p-5">
        <div className="mb-4">
          <h3 className="font-semibold text-gray-900 dark:text-white">{TITULO_DA_ETAPA.triagem}</h3>
          <p className="text-sm text-gray-500 dark:text-gray-400">{DESCRICAO_DA_ETAPA.triagem}</p>
        </div>

        {triagemSelecionadas.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 p-3 mb-4 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50">
            <span className="text-sm font-medium text-gray-700 dark:text-gray-200">
              {triagemSelecionadas.length} selecionada(s)
            </span>
            <Button size="sm" disabled={ocupado === 'lote'} onClick={() => aplicarTriagemLote('income')}>
              <Icon name="check" size={14} /> É receita
            </Button>
            <Button size="sm" disabled={ocupado === 'lote'} onClick={() => aplicarTriagemLote('transfer')}>
              <Icon name="check" size={14} /> É transferência
            </Button>
            <Button size="sm" disabled={ocupado === 'lote'} onClick={() => aplicarTriagemLote('expense')}>
              <Icon name="check" size={14} /> É despesa
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={ocupado === 'lote'}
              onClick={() => aplicarTriagemLote('expense', true)}
            >
              Sem categoria
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSelTriagem([])}>
              Limpar seleção
            </Button>
          </div>
        )}

        {/* DUPLICATAS (§44): o par entra na MESMA triagem. */}
        {pendingJobs.map((job) => (
          <div key={job.id} className="mb-3 space-y-2">
            <p className="text-xs uppercase tracking-wide text-gray-400">
              {job.file} • encontradas por {DUPLICATE_LEVEL_LABEL.similar}
            </p>
            {(job.possibleItems ?? []).map((item, index) => (
              <PossivelCorrespondencia key={`${job.id}-${index}`} job={job} item={item} index={index} />
            ))}
          </div>
        ))}

        {triagem.length === 0 ? (
          <EmptyState
            icon={possibleCount > 0 ? 'badgeCheck' : 'upload'}
            title={possibleCount > 0 ? 'Nada novo a triar' : 'Tudo triado'}
            description="Importe um extrato (OFX / CSV / Excel) ou sincronize um provedor para começar."
          />
        ) : (
          <ul className="space-y-2">
            <AnimatePresence initial={false}>
              {triagem.map((t) => (
                <motion.li
                  key={t.id}
                  layout
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                  className="flex flex-col gap-2 px-3 py-2 rounded-inner border border-gray-200 dark:border-gray-700"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={selTriagem.includes(t.id)}
                        onChange={() => alternar(selTriagem, setSelTriagem, t.id)}
                        aria-label={`Selecionar ${t.description}`}
                        className="w-4 h-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <span className="text-sm text-gray-900 dark:text-white truncate">
                        {formatDate(t.date)} • {t.description}
                      </span>
                    </label>
                    <span className="text-sm font-semibold text-gray-900 dark:text-white">
                      {formatCurrency(t.amount)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button size="sm" disabled={ocupado === t.id} onClick={() => triar(t, 'income')}>
                      É receita
                    </Button>
                    <Button size="sm" disabled={ocupado === t.id} onClick={() => triar(t, 'transfer')}>
                      É transferência
                    </Button>
                    <Button size="sm" disabled={ocupado === t.id} onClick={() => triar(t, 'expense')}>
                      É despesa
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={ocupado === t.id}
                      onClick={() => triar(t, t.type === 'income' ? 'income' : 'expense', true)}
                    >
                      Sem categoria
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={ocupado === t.id}
                      onClick={() => descartarItem(t)}
                    >
                      <Icon name="trash" size={14} /> Descartar
                    </Button>
                    <span className="text-xs text-gray-400 ml-auto">{nomeDaConta(t.accountId)}</span>
                  </div>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}
      </Card>
      {/* 🎨 [FIM: PÁGINA - RECONCILIATION - BLOCO TRIAGEM] */}

      {/* 🎨 [INÍCIO: PÁGINA - RECONCILIATION - BLOCO RECEITA] */}
      <Card className="p-5">
        <div className="mb-4">
          <h3 className="font-semibold text-gray-900 dark:text-white">{TITULO_DA_ETAPA.receita}</h3>
          <p className="text-sm text-gray-500 dark:text-gray-400">{DESCRICAO_DA_ETAPA.receita}</p>
        </div>

        {receitaSelecionadas.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 p-3 mb-4 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50">
            <span className="text-sm font-medium text-gray-700 dark:text-gray-200">
              {receitaSelecionadas.length} selecionada(s)
            </span>
            <select value={loteConta} onChange={(e) => setLoteConta(e.target.value)} className={CLASSE_SELECT}>
              <option value="">Definir conta...</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
            <Button size="sm" disabled={!loteConta || ocupado === 'lote'} onClick={aplicarContaLote}>
              <Icon name="check" size={14} /> Aplicar conta
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSelReceita([])}>Limpar seleção</Button>
          </div>
        )}

        {receita.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-gray-400">Nenhuma receita aguardando conta.</p>
        ) : (
          <ul className="space-y-2">
            <AnimatePresence initial={false}>
              {receita.map((t) => (
                <motion.li
                  key={t.id}
                  layout
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                  className="flex flex-col gap-2 px-3 py-2 rounded-inner border border-gray-200 dark:border-gray-700"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={selReceita.includes(t.id)}
                        onChange={() => alternar(selReceita, setSelReceita, t.id)}
                        aria-label={`Selecionar ${t.description}`}
                        className="w-4 h-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <span className="text-sm text-gray-900 dark:text-white truncate">
                        {formatDate(t.date)} • {t.description}
                      </span>
                    </label>
                    <span className="text-sm font-semibold text-gray-900 dark:text-white">
                      {formatCurrency(t.amount)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={contaPorItem[t.id] ?? contaSugerida(t, accounts)}
                      onChange={(e) => setContaPorItem((p) => ({ ...p, [t.id]: e.target.value }))}
                      className={CLASSE_SELECT}
                      aria-label={`Conta de ${t.description}`}
                    >
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>{a.name}</option>
                      ))}
                    </select>
                    <Button size="sm" disabled={ocupado === t.id} onClick={() => confirmarConta(t)}>
                      <Icon name="check" size={14} /> Confirmar conta
                    </Button>
                  </div>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}
      </Card>
      {/* 🎨 [FIM: PÁGINA - RECONCILIATION - BLOCO RECEITA] */}

      {/* 🎨 [INÍCIO: PÁGINA - RECONCILIATION - BLOCO TRANSFERENCIA] */}
      <Card className="p-5">
        <div className="mb-4">
          <h3 className="font-semibold text-gray-900 dark:text-white">{TITULO_DA_ETAPA.transferencia}</h3>
          <p className="text-sm text-gray-500 dark:text-gray-400">{DESCRICAO_DA_ETAPA.transferencia}</p>
        </div>

        {transferenciaSelecionadas.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 p-3 mb-4 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50">
            <span className="text-sm font-medium text-gray-700 dark:text-gray-200">
              {transferenciaSelecionadas.length} selecionada(s)
            </span>
            <select value={loteOrigem} onChange={(e) => setLoteOrigem(e.target.value)} className={CLASSE_SELECT}>
              <option value="">Origem (sai)...</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
            <select value={loteDestino} onChange={(e) => setLoteDestino(e.target.value)} className={CLASSE_SELECT}>
              <option value="">Destino (entra)...</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
            <Button size="sm" disabled={ocupado === 'lote'} onClick={aplicarTransferenciaLote}>
              <Icon name="check" size={14} /> Aplicar pontas
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSelTransferencia([])}>Limpar seleção</Button>
          </div>
        )}

        {transferencia.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-gray-400">Nenhuma transferência aguardando as pontas.</p>
        ) : (
          <ul className="space-y-3">
            <AnimatePresence initial={false}>
              {transferencia.map((t) => (
                <motion.li
                  key={t.id}
                  layout
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                  className="flex flex-col gap-2 px-3 py-2 rounded-inner border border-amber-200 dark:border-amber-900/40 bg-amber-50 dark:bg-amber-900/10"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={selTransferencia.includes(t.id)}
                        onChange={() => alternar(selTransferencia, setSelTransferencia, t.id)}
                        aria-label={`Selecionar ${t.description}`}
                        className="w-4 h-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <span className="text-sm text-gray-900 dark:text-white truncate">
                        {formatDate(t.date)} • {t.description}
                      </span>
                    </label>
                    <span className="text-sm font-semibold text-gray-900 dark:text-white">
                      {formatCurrency(t.amount)}
                    </span>
                  </div>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {t.motivo === 'ORIGEM_INEXISTENTE'
                      ? 'A conta de origem não existe mais — escolha a conta correta.'
                      : 'Falta a conta de destino — escolha para onde o dinheiro foi.'}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={origemPorItem[t.id] ?? t.accountId ?? ''}
                      onChange={(e) => setOrigemPorItem((p) => ({ ...p, [t.id]: e.target.value }))}
                      className={CLASSE_SELECT}
                      aria-label={`Origem de ${t.description}`}
                    >
                      <option value="">Origem...</option>
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>{a.name}</option>
                      ))}
                    </select>
                    <span className="text-xs text-gray-400">→</span>
                    <select
                      value={destinoPorItem[t.id] ?? t.toAccountId ?? ''}
                      onChange={(e) => setDestinoPorItem((p) => ({ ...p, [t.id]: e.target.value }))}
                      className={CLASSE_SELECT}
                      aria-label={`Destino de ${t.description}`}
                    >
                      <option value="">Destino...</option>
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>{a.name}</option>
                      ))}
                    </select>
                    <Button size="sm" disabled={ocupado === t.id} onClick={() => conciliarPontas(t)}>
                      <Icon name="check" size={14} /> Conciliar
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={ocupado === t.id}
                      onClick={() => converterCaso(t, 'expense')}
                    >
                      É saída real
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={ocupado === t.id}
                      onClick={() => converterCaso(t, 'income')}
                    >
                      É entrada real
                    </Button>
                  </div>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}
      </Card>
      {/* 🎨 [FIM: PÁGINA - RECONCILIATION - BLOCO TRANSFERENCIA] */}

      {/* 🎨 [INÍCIO: PÁGINA - RECONCILIATION - BLOCO CATEGORIA] */}
      <Card className="p-5">
        <div className="mb-4">
          <h3 className="font-semibold text-gray-900 dark:text-white">{TITULO_DA_ETAPA.categoria}</h3>
          <p className="text-sm text-gray-500 dark:text-gray-400">{DESCRICAO_DA_ETAPA.categoria}</p>
        </div>

        {categoriaSelecionadas.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 p-3 mb-4 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50">
            <span className="text-sm font-medium text-gray-700 dark:text-gray-200">
              {categoriaSelecionadas.length} selecionada(s)
            </span>
            <select value={loteCategoria} onChange={(e) => setLoteCategoria(e.target.value)} className={CLASSE_SELECT}>
              <option value="">Definir categoria...</option>
              {categoriasParaLote.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <Button size="sm" onClick={aplicarCategoriaLote} disabled={!loteCategoria || ocupado === 'lote'}>
              <Icon name="check" size={14} /> Aplicar categoria
            </Button>
            <label
              className={`flex items-center gap-2 text-xs ${podePermanenteEmLote ? 'text-gray-600 dark:text-gray-300' : 'text-gray-400 dark:text-gray-500'}`}
              title={fatorComum ? erroDaChave : 'Selecione lançamentos do mesmo estabelecimento/pessoa'}
            >
              <input
                type="checkbox"
                checked={lotePermanente}
                disabled={!podePermanenteEmLote}
                onChange={(e) => setLotePermanente(e.target.checked)}
                className="w-3.5 h-3.5 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-50"
              />
              Tornar permanente
              {fatorComum ? ` (${ROTULO_DO_FATOR[fatorComum.kind]}: ${fatorComum.name})` : ''}
            </label>
            {fatorComum && ehRotuloEstrutural(fatorComum.name) && !erroDaChave && (
              <span className="text-xs text-amber-700 dark:text-amber-300">
                “{fatorComum.name}” é o nome de um meio de pagamento: vai pegar lançamentos de origens
                diferentes ({alcanceLote?.total ?? 0} já existente(s)).
              </span>
            )}
            <Button size="sm" variant="ghost" onClick={() => setSelCategoria([])}>Limpar seleção</Button>
          </div>
        )}

        {categoria.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-gray-400">Nenhum lançamento aguardando categoria.</p>
        ) : (
          <ul className="space-y-2">
            <AnimatePresence initial={false}>
              {categoria.map((t) => {
                const fator = fatorPreferencial(t.counterparties);
                const permanentePossivel = Boolean(fator) && !validarChaveDaRegra(fator?.name ?? '');
                return (
                  <motion.li
                    key={t.id}
                    layout
                    initial={{ opacity: 0, y: -8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96 }}
                    className="flex flex-wrap items-center gap-3 px-3 py-2 rounded-inner border border-gray-200 dark:border-gray-700"
                  >
                    <input
                      type="checkbox"
                      checked={selCategoria.includes(t.id)}
                      onChange={() => alternar(selCategoria, setSelCategoria, t.id)}
                      aria-label={`Selecionar ${t.description}`}
                      className="w-4 h-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <span className="text-sm text-gray-500 whitespace-nowrap">{formatDate(t.date)}</span>
                    <span className="text-sm text-gray-900 dark:text-white min-w-0 flex-1 truncate">
                      {t.description}
                    </span>
                    <span className="text-xs text-gray-400 hidden sm:inline">{nomeDaConta(t.accountId)}</span>
                    <span className="text-sm font-medium text-gray-900 dark:text-white whitespace-nowrap">
                      {formatCurrency(t.amount)}
                    </span>
                    <label
                      className={`flex items-center gap-1 text-xs whitespace-nowrap ${permanentePossivel ? 'text-gray-500 dark:text-gray-400' : 'text-gray-300 dark:text-gray-600'}`}
                      title={fator ? `Criar regra permanente (${ROTULO_DO_FATOR[fator.kind]}: ${fator.name})` : 'Sem contraparte para regra'}
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(permanentes[t.id])}
                        disabled={!permanentePossivel}
                        onChange={(e) => setPermanentes((p) => ({ ...p, [t.id]: e.target.checked }))}
                        className="w-3.5 h-3.5 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-50"
                      />
                      permanente
                    </label>
                    <select
                      value=""
                      onChange={(e) => categorizarItem(t, e.target.value)}
                      className={CLASSE_SELECT}
                      aria-label={`Categoria de ${t.description}`}
                      disabled={ocupado === t.id}
                    >
                      <option value="">Categoria...</option>
                      {categoriasDoTipo(t).map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </ul>
        )}
      </Card>
      {/* 🎨 [FIM: PÁGINA - RECONCILIATION - BLOCO CATEGORIA] */}

      {/* 🎨 [INÍCIO: PÁGINA - RECONCILIATION - BLOCO CONCLUIDOS] */}
      {concluidos.length > 0 && (
        <Card className="p-5">
          <div className="mb-4">
            <h3 className="font-semibold text-gray-900 dark:text-white">
              {TITULO_DA_ETAPA.concluido} ({counts?.concluido ?? concluidos.length})
            </h3>
            <p className="text-sm text-gray-500 dark:text-gray-400">{DESCRICAO_DA_ETAPA.concluido}</p>
          </div>
          <motion.ul layout className="flex flex-col gap-1">
            <AnimatePresence initial={false}>
              {concluidos.map((t) => (
                <motion.li
                  key={t.id}
                  layout
                  initial={{ opacity: 0, y: -12, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                  transition={{ type: 'spring', stiffness: 320, damping: 30 }}
                  className="flex flex-wrap items-center gap-3 px-3 py-1.5 rounded-inner bg-emerald-50 dark:bg-emerald-900/10 border border-emerald-100 dark:border-emerald-900/30"
                >
                  <Icon name="badgeCheck" size={14} className="text-emerald-600 dark:text-emerald-400" />
                  <span className="text-xs text-gray-500 whitespace-nowrap">{formatDate(t.date)}</span>
                  <span className="text-sm text-gray-900 dark:text-white min-w-0 flex-1 truncate">
                    {t.description}
                  </span>
                  <span className="text-xs text-gray-400 hidden sm:inline">{nomeDaConta(t.accountId)}</span>
                  <span className="text-sm font-medium text-gray-900 dark:text-white whitespace-nowrap">
                    {formatCurrency(t.amount)}
                  </span>
                </motion.li>
              ))}
            </AnimatePresence>
          </motion.ul>
        </Card>
      )}
      {/* 🎨 [FIM: PÁGINA - RECONCILIATION - BLOCO CONCLUIDOS] */}

      {importFormat && (
        <ImportFileModal isOpen onClose={() => setImportFormat(null)} format={importFormat} />
      )}
    </div>
  );
};

// 🎨 [FIM: PÁGINA - RECONCILIATION]




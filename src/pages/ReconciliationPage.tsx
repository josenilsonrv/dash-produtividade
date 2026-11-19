// 🎨 [INÍCIO: PÁGINA - RECONCILIATION]
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useApp } from '../context/AppContext.tsx';
import { Button } from '../components/ui/Button.tsx';
import { Card } from '../components/ui/Card.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { Skeleton } from '../components/ui/Skeleton.tsx';
import { PageMetrics } from '../components/layout/PageMetrics.tsx';
import { DataListPanel } from '../components/layout/DataListPanel.tsx';
import { FILTER_INPUT_CLASS, ListFilterBar } from '../components/layout/ListFilterBar.tsx';
import { ConciliationFormModal } from '../components/forms/ConciliationFormModal.tsx';
import type { PermanenciaDaConciliacao } from '../components/forms/ConciliationFormModal.tsx';
import { Icon } from '../lib/icons.tsx';
import type { SegmentedOption } from '../components/ui/SegmentedControl.tsx';
import { DUPLICATE_LEVEL_LABEL } from '../lib/importDedup.ts';
import { ImportFileModal } from '../components/import/ImportFileModal.tsx';
import type { ImportFormat } from '../components/import/ImportFileModal.tsx';
import {
  fatorPreferencial,
  fatoresDaSelecao,
  textoDaChave,
  validarChaveDaRegra,
} from '../lib/categorizer.ts';
import { comAtividade } from '../services/collection.ts';
import { db } from '../services/db.ts';
import { definirWorkspaceDaConsulta, invalidarFatia } from '../services/queries.ts';
import { assinarMudanca } from '../services/realtime.ts';
import {
  aplicarAosSemelhantesRequest,
  carregarFila,
  conciliarEmLoteRequest,
  descartarDaConciliacao,
  DIAS_CONCLUIDOS_PADRAO,
  FILTROS_VAZIOS,
  filtrosAtivos,
  lerFilaEmCache,
  resolverConciliacao,
  temFiltros,
} from '../services/conciliation.ts';
import type {
  EtapaDaConciliacao,
  FilaDaConciliacao,
  FiltrosDaConciliacao,
  ItemDaConciliacao,
  ResolucaoDaConciliacao,
} from '../services/conciliation.ts';
import {
  aplicarDestinoNaFila,
  classeDoValor,
  ehMovimentacaoPropria,
  estadoDaFila,
  ordenarItens,
  ORDEM_DA_CASCATA,
  rotuloDaEtapaDoItem,
  rotuloDoTipo,
  semanticaDoTipo,
  textoDoValor,
  tipoDoServidor,
} from '../lib/conciliacao.ts';
import type {
  DestinoDoItem,
  OrdemDaConciliacao,
  ResolucaoDoItem,
  TipoDaResolucao,
} from '../lib/conciliacao.ts';
import type { Counterparty, ImportJob } from '../types/index.ts';

/**
 * Conciliação — UMA seção, UMA decisão (§44).
 *
 * A tela mostra os lançamentos IMPORTADOS/sincronizados ainda não conciliados numa lista única (a
 * antiga “cascata” deixou de ter etapas separadas). Cada linha abre a MESMA modal, que resolve tudo
 * de uma vez: o que é (receita/despesa/transferência/resgate/aplicação), as pontas ou a conta, a
 * categoria e a PERMANÊNCIA (§45) — e, com ela marcada, as próximas importações de mesmo nome já
 * entram com essas definições.
 *
 * A fila vem do SERVIDOR (`GET /api/conciliation/queue`, ainda agrupada por etapa para
 * compatibilidade) e cada escrita passa pelo FLUXO ÚNICO (§50) com a trava §59.
 */

/** Teto de linhas por leitura (o servidor também limita). */
const LIMITE = 200;

/** Recuperação automática do cartão de erro (a API pode estar acordando/reiniciando). */
const TENTATIVAS_AUTOMATICAS = 3;
const ESPERA_ENTRE_TENTATIVAS_MS = 5000;

/** Situação escolhida nas abas — “Pendentes” junta tudo o que ainda não concluiu. */
type SituacaoDaFila = 'todas' | 'pendentes' | 'concluido';

/** Linha separada para conciliação (§44) — o item guarda o PAR que a dedup encontrou (§2.2). */
type ItemPossivel = NonNullable<ImportJob['possibleItems']>[number];

/**
 * DUPLICATAS NA TRIAGEM (§44): o par (“já existe: …”) aparece na MESMA lista e o usuário decide —
 * é duplicata (descarta) ou não é (segue para a conciliação).
 */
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
            {formatDate(item.date)} • {textoDoValor(item, formatCurrency)} •{' '}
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
            valor {textoDoValor(item, formatCurrency)} em {formatDate(item.date)}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            void dismissPossibleItem(job.id, index);
          }}
        >
          <Icon name="close" size={14} /> É duplicata (descarta)
        </Button>
        <Button
          size="sm"
          onClick={() => {
            void confirmPossibleItem(job.id, index);
          }}
        >
          <Icon name="check" size={14} /> Não é (segue na conciliação)
        </Button>
      </div>
    </div>
  );
};
// 🎨 [FIM: PÁGINA - RECONCILIATION - POSSIVEL CORRESPONDENCIA]

/** Tipo + conta do lançamento (o que a linha É, não o que falta). */
// 🎨 [INÍCIO: PÁGINA - RECONCILIATION - ETIQUETAS DO ITEM]
const EtiquetasDoItem: React.FC<{ item: ItemDaConciliacao; conta?: string }> = ({ item, conta }) => (
  <div className="flex flex-wrap items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
    <span
      className={`px-1.5 py-0.5 rounded-md bg-gray-100 dark:bg-gray-700/60 font-medium ${classeDoValor(item)}`}
    >
      {rotuloDoTipo(item)}
    </span>
    {conta && <span className="truncate max-w-[14rem]">{conta}</span>}
  </div>
);
// 🎨 [FIM: PÁGINA - RECONCILIATION - ETIQUETAS DO ITEM]

/** Uma linha da Triagem: o resumo + o ÚNICO caminho de decisão (“Resolver”). */
// 🎨 [INÍCIO: PÁGINA - RECONCILIATION - LINHA]
interface LinhaDaConciliacaoProps {
  item: ItemDaConciliacao;
  conta?: string;
  selecionado: boolean;
  ocupado: boolean;
  formatCurrency: (valor: number) => string;
  formatDate: (data: string) => string;
  onSelecionar: () => void;
  onResolver: () => void;
  onDescartar: () => void;
}

const LinhaDaConciliacao: React.FC<LinhaDaConciliacaoProps> = ({
  item,
  conta,
  selecionado,
  ocupado,
  formatCurrency,
  formatDate,
  onSelecionar,
  onResolver,
  onDescartar,
}) => (
  <motion.li
    layout
    initial={{ opacity: 0, y: -8 }}
    animate={{ opacity: 1, y: 0 }}
    exit={{ opacity: 0, scale: 0.96 }}
    className={`flex flex-col gap-2 px-3 py-2.5 rounded-inner border transition-colors ${
      selecionado
        ? 'border-indigo-300 dark:border-indigo-700 bg-indigo-50/70 dark:bg-indigo-900/20'
        : 'border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600'
    }`}
  >
    <div className="flex flex-wrap items-center justify-between gap-2">
      <label className="flex items-center gap-2 min-w-0 cursor-pointer">
        {item.etapa === 'concluido' ? (
          // CONCLUÍDO é histórico: não entra no lote (a ação da linha é “Revisar”).
          <span className="w-4 h-4 shrink-0" aria-hidden="true" />
        ) : (
          <input
            type="checkbox"
            checked={selecionado}
            onChange={onSelecionar}
            aria-label={`Selecionar ${item.description}`}
            title="Selecionar para conciliar em lote"
            className="w-4 h-4 rounded border-gray-400 text-indigo-600 focus:ring-2 focus:ring-indigo-500"
          />
        )}
        <span className="min-w-0">
          <span
            className="block text-sm font-medium text-gray-900 dark:text-white truncate"
            title={item.description}
          >
            {item.description}
          </span>
          <span className="block text-xs text-gray-500 dark:text-gray-400">
            {formatDate(item.date)}
          </span>
        </span>
      </label>
      <div className="flex items-center gap-3">
        <span className={`text-sm font-semibold tabular-nums ${classeDoValor(item)}`}>
          {textoDoValor(item, formatCurrency)}
        </span>
        <Button size="sm" disabled={ocupado} onClick={onResolver}>
          <Icon name="check" size={14} /> {item.etapa === 'concluido' ? 'Revisar' : 'Resolver'}
        </Button>
      </div>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2 pl-6">
      <div className="flex flex-wrap items-center gap-2">
        <EtiquetasDoItem item={item} conta={conta} />
        <span className="text-[11px] px-1.5 py-0.5 rounded-md bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300">
          {rotuloDaEtapaDoItem(item)}
        </span>
      </div>
      <button
        type="button"
        onClick={onDescartar}
        className="text-[11px] text-gray-400 hover:text-red-600 dark:hover:text-red-400 transition-colors"
        title="Descartar o lançamento (não deveria existir)"
      >
        Descartar
      </button>
    </div>
  </motion.li>
);
// 🎨 [FIM: PÁGINA - RECONCILIATION - LINHA]

// 🎨 [INÍCIO: PÁGINA - RECONCILIATION - CONCILIACAO]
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
  /** A busca está em voo? (o esqueleto só aparece quando NÃO há fila na mão). */
  const [carregando, setCarregando] = useState(false);
  /** Última falha de leitura — a tela mostra o cartão de erro em vez de um vazio falso. */
  const [erro, setErro] = useState<string | null>(null);
  const [tentativas, setTentativas] = useState(0);
  /** Id do item em operação (trava os botões daquela linha) ou `'lote'`. */
  const [ocupado, setOcupado] = useState('');

  /** Seleção em LOTE e a modal (item único ou a seleção). */
  const [selecionados, setSelecionados] = useState<string[]>([]);
  const [resolvendo, setResolvendo] = useState<ItemDaConciliacao | null>(null);
  const [loteAberto, setLoteAberto] = useState(false);

  /** FILTROS da fila: os campos da tela + os APLICADOS (depois do debounce). */
  const [filtros, setFiltros] = useState<FiltrosDaConciliacao>(FILTROS_VAZIOS);
  const [filtrosAplicados, setFiltrosAplicados] = useState<FiltrosDaConciliacao>(FILTROS_VAZIOS);
  const [situacao, setSituacao] = useState<SituacaoDaFila>('pendentes');
  const [ordem, setOrdem] = useState<OrdemDaConciliacao>('recentes');
  /** O `carregar` é estável: lê os filtros APLICADOS por ref (sem recriar a cada tecla). */
  const filtrosRef = useRef(filtrosAplicados);
  filtrosRef.current = filtrosAplicados;

  // 🎨 [INÍCIO: PÁGINA - RECONCILIATION - CARGA DA FILA]
  const carregar = useCallback(
    (opcoes: { silencioso?: boolean } = {}) => {
      if (!currentWorkspace.id) return;
      /*
       * A camada de FATIAS monta a URL com o workspace DELA, e o `AppProvider` só publica esse id
       * num efeito — efeitos de FILHOS rodam antes, então a tela GARANTE aqui.
       */
      definirWorkspaceDaConsulta(currentWorkspace.id);
      setCarregando(true);
      // Numa tentativa automática o cartão de erro CONTINUA na tela (não pisca esqueleto).
      if (!opcoes.silencioso) setErro(null);
      const filtrosAtuais = filtrosRef.current;
      const dias = filtrosAtuais.de || filtrosAtuais.ate ? 0 : DIAS_CONCLUIDOS_PADRAO;
      void comAtividade('conciliacao-fila', 'Carregando a conciliação', () =>
        carregarFila(LIMITE, dias, filtrosAtuais),
      )
        .then((dados) => {
          setFila(dados);
          setTentativas(0);
        })
        .catch((falha) => {
          /*
           * A tela NÃO pode fingir que está tudo conciliado: guarda o motivo e mostra o cartão de
           * erro com “Tentar de novo” (o toast fica só para a falha pedida pelo usuário).
           */
          const mensagem = falha instanceof Error ? falha.message : String(falha);
          setErro(mensagem);
          if (!opcoes.silencioso) pushToast(mensagem, 'error');
        })
        .finally(() => setCarregando(false));
    },
    [currentWorkspace.id, pushToast],
  );

  useEffect(() => {
    if (!currentWorkspace.id) return;
    /*
     * FILA INSTANTÂNEA ao voltar (etapa E): pinta o que esta sessão já conhece e revalida por trás.
     * `null` significa “ainda não sei” — quem decide se a tela está vazia é `estadoDaFila`.
     */
    definirWorkspaceDaConsulta(currentWorkspace.id);
    const emCache = temFiltros(filtrosAplicados) ? null : lerFilaEmCache(LIMITE);
    if (emCache) setFila(emCache);
    carregar();
  }, [carregar, currentWorkspace.id, filtrosAplicados]);

  /** Debounce: digitar no termo/período não dispara uma request por tecla. */
  useEffect(() => {
    const timer = setTimeout(() => {
      setFiltrosAplicados((atual) =>
        JSON.stringify(atual) === JSON.stringify(filtros) ? atual : filtros,
      );
    }, 350);
    return () => clearTimeout(timer);
  }, [filtros]);

  /** Filtro/situação mudou: seleções antigas podem não estar mais visíveis. */
  useEffect(() => {
    setSelecionados([]);
    setLoteAberto(false);
  }, [filtrosAplicados, situacao]);

  /**
   * TEMPO REAL: o servidor publica `transactions`/`accounts` em toda escrita. O aviso é AGRUPADO
   * (uma rajada de sincronização vira UMA recarga).
   */
  // 🎨 [INÍCIO: PÁGINA - RECONCILIATION - TEMPO REAL]
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const agendar = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => carregar(), 400);
    };
    const sairTransacoes = assinarMudanca('transactions', agendar);
    const sairContas = assinarMudanca('accounts', agendar);
    return () => {
      if (timer) clearTimeout(timer);
      sairTransacoes();
      sairContas();
    };
  }, [carregar]);
  // 🎨 [FIM: PÁGINA - RECONCILIATION - TEMPO REAL]

  /**
   * O que a tela pode AFIRMAR: “vazio” só se prova com DADO — sem resposta (ou com erro) a fila
   * aparece como CARREGANDO/ERRO, nunca como “Tudo triado” (§44).
   */
  const estado = estadoDaFila({ dados: fila, erro });

  useEffect(() => {
    /*
     * O cartão de erro NÃO fica “grudado”: a API pode estar acordando (o Render hiberna) ou
     * reiniciando. Tenta sozinha, em silêncio, até TENTATIVAS_AUTOMATICAS vezes.
     */
    if (estado !== 'erro' || tentativas >= TENTATIVAS_AUTOMATICAS) return;
    const timer = setTimeout(() => {
      setTentativas((quantas) => quantas + 1);
      carregar({ silencioso: true });
    }, ESPERA_ENTRE_TENTATIVAS_MS);
    return () => clearTimeout(timer);
  }, [estado, tentativas, carregar]);
  // 🎨 [FIM: PÁGINA - RECONCILIATION - CARGA DA FILA]

  /** LISTA ÚNICA: as etapas do servidor viram uma só fila de pendentes (§44). */
  const pendentes = useMemo(() => {
    const grupos = fila?.grupos;
    return ordenarItens(
      [
        ...(grupos?.triagem ?? []),
        ...(grupos?.receita ?? []),
        ...(grupos?.transferencia ?? []),
        ...(grupos?.categoria ?? []),
      ],
      ordem,
    );
  }, [fila, ordem]);
  const concluidos = useMemo(
    () => ordenarItens(fila?.grupos.concluido ?? [], ordem),
    [fila, ordem],
  );
  const counts = fila?.counts;
  const countsTotais = fila?.countsTotais;
  /** Soma das etapas de PENDENTES (triagem + receita + transferência + categoria). */
  const somarEtapas = (
    contagem?: Record<EtapaDaConciliacao, number>,
    incluirConcluidos = false,
  ) =>
    contagem
      ? ORDEM_DA_CASCATA.reduce(
          (soma, etapa) =>
            soma + (etapa === 'concluido' && !incluirConcluidos ? 0 : contagem[etapa] ?? 0),
          0,
        )
      : 0;
  const totalPendentes = somarEtapas(counts);
  const totalGeral = somarEtapas(countsTotais);
  const filtrosLigados = temFiltros(filtrosAplicados);
  const filtrosNaTela = filtrosAtivos(filtrosAplicados);
  const nomeDaConta = (id?: string) => accounts.find((a) => a.id === id)?.name ?? '—';
  const contaConhecida = (item: ItemDaConciliacao): string | undefined => {
    const id = item.accountId || item.toAccountId;
    if (!id) return undefined;
    return accounts.some((a) => a.id === id) ? nomeDaConta(id) : 'conta removida';
  };
  const itensSelecionados = pendentes.filter((item) => selecionados.includes(item.id));
  const todoMundoSelecionado =
    pendentes.length > 0 && itensSelecionados.length === pendentes.length;
  const pendingJobs = useMemo(
    () => importJobs.filter((job) => (job.possibleItems ?? []).length > 0),
    [importJobs],
  );
  const possibleCount = pendingJobs.reduce((soma, job) => soma + (job.possibleItems ?? []).length, 0);

  /** Os itens que a MODAL está editando: um (linha) ou a seleção (lote). */
  const itensDaModal = loteAberto ? itensSelecionados : resolvendo ? [resolvendo] : [];
  const chaveDaModal = loteAberto
    ? `lote:${itensSelecionados.map((item) => item.id).join(',')}`
    : `item:${resolvendo?.id ?? ''}`;

  const totalDaSituacao =
    situacao === 'concluido' ? counts?.concluido ?? 0 : situacao === 'pendentes' ? totalPendentes : totalPendentes + (counts?.concluido ?? 0);
  const totalGeralDaSituacao =
    situacao === 'concluido'
      ? countsTotais?.concluido ?? 0
      : situacao === 'pendentes'
        ? totalGeral
        : totalGeral + (countsTotais?.concluido ?? 0);

  // 🎨 [INÍCIO: PÁGINA - RECONCILIATION - ACOES]
  /**
   * CONFIRMAÇÃO BARATA de uma escrita: a FILA (fonte desta tela), a invalidação das FATIAS de
   * `transactions` (listas/agregados releem só a janela deles) e as CONTAS (o saldo mudou) em
   * segundo plano — o clique não espera por nada disso.
   */
  const confirmarEscrita = useCallback(() => {
    carregar();
    invalidarFatia('transactions');
    void db.accounts.sync();
  }, [carregar]);

  /**
   * Executa UMA ação: o item sai da lista NO CLIQUE (otimista) e o servidor confirma por trás. Se
   * der erro, a fila volta ao estado anterior (só se ninguém mexeu nela no meio).
   */
  const executar = useCallback(
    (
      id: string,
      acao: () => Promise<unknown>,
      sucesso: string,
      destino: DestinoDoItem = 'concluido',
    ) => {
      const anterior = fila;
      const otimista = anterior ? aplicarDestinoNaFila(anterior, id, destino) : null;
      if (otimista && otimista !== anterior) setFila(otimista);

      setOcupado(id);
      void comAtividade('conciliacao-item', 'Conciliando o lançamento', () => acao())
        .then(() => {
          confirmarEscrita();
          pushToast(sucesso, 'success');
        })
        .catch((falha) => {
          // A verdade é a do servidor: desfaz o otimista se a fila ainda for a que pintamos.
          if (anterior) setFila((atual) => (atual === otimista ? anterior : atual));
          pushToast(falha instanceof Error ? falha.message : String(falha), 'error');
        })
        .finally(() => setOcupado(''));
    },
    [confirmarEscrita, fila, pushToast],
  );

  /** Mesma coisa para VÁRIOS itens — uma operação no servidor (`/conciliation/bulk`). */
  const executarLote = useCallback(
    (
      acao: () => Promise<unknown>,
      sucesso: string,
      ids: string[] = [],
      destino: DestinoDoItem = 'concluido',
    ) => {
      const anterior = fila;
      const otimista =
        anterior && ids.length > 0
          ? ids.reduce((atual, id) => aplicarDestinoNaFila(atual, id, destino), anterior)
          : null;
      if (otimista && otimista !== anterior) setFila(otimista);

      setOcupado('lote');
      void acao()
        .then(() => {
          confirmarEscrita();
          pushToast(sucesso, 'success');
        })
        .catch((falha) => {
          if (anterior) setFila((atual) => (atual === otimista ? anterior : atual));
          pushToast(falha instanceof Error ? falha.message : String(falha), 'error');
        })
        .finally(() => setOcupado(''));
    },
    [confirmarEscrita, fila, pushToast],
  );

  /** Fator da regra permanente (§45): a contraparte; senão a DESCRIÇÃO (`unknown`). */
  const fatorDaRegra = (item: ItemDaConciliacao): Counterparty | undefined => {
    const fator = fatorPreferencial(item.counterparties);
    if (fator) return fator;
    const descricao = String(item.originalDescription || item.description || '').trim();
    return descricao
      ? { kind: 'unknown', name: descricao, source: '', confidence: 'low' }
      : undefined;
  };

  /** Corpo enviado ao `/classify`: tipo + pontas/conta + categoria (o servidor valida tudo). */
  const resolucaoDoServidor = (resolucao: ResolucaoDoItem): ResolucaoDaConciliacao => ({
    tipo: tipoDoServidor(resolucao.tipo as TipoDaResolucao),
    transferKind: semanticaDoTipo(resolucao.tipo),
    accountId: resolucao.accountId || undefined,
    toAccountId: resolucao.toAccountId || undefined,
    categoryId: resolucao.categoryId || undefined,
    semCategoria: Boolean(resolucao.semCategoria),
  });

  /**
   * PERMANÊNCIA (§45): ensina UMA regra por estabelecimento/descrição. Movimentação guarda as
   * pontas + a semântica (Resgate/Aplicação); receita/despesa guarda o tipo + a categoria. Com
   * `aplicarAgora`, o servidor reaplica ao histórico de mesmo nome e reacerta o saldo.
   */
  const ensinarPermanente = async (
    itens: ItemDaConciliacao[],
    resolucao: ResolucaoDoItem,
    permanencia: PermanenciaDaConciliacao,
  ): Promise<number> => {
    if (!permanencia.ativa || itens.length === 0 || !resolucao.tipo) return 0;
    const fatores = fatoresDaSelecao(itens, fatorDaRegra).filter(
      ({ fator }) => !validarChaveDaRegra(fator.name),
    );
    const movimentacao = ehMovimentacaoPropria(resolucao.tipo);
    let criadas = 0;
    for (const { fator } of fatores) {
      try {
        await addCategoryRule({
          kind: fator.kind,
          pattern: textoDaChave(fator.name),
          categoryId: movimentacao ? '' : resolucao.categoryId,
          type: tipoDoServidor(resolucao.tipo as TipoDaResolucao),
          ...(movimentacao
            ? {
                accountId: resolucao.accountId || undefined,
                toAccountId: resolucao.toAccountId || undefined,
                transferKind: semanticaDoTipo(resolucao.tipo),
              }
            : {}),
          counterpartyId: fator.id,
          applyNow: permanencia.aplicarAgora,
        });
        criadas += 1;
      } catch (falha) {
        pushToast(
          `Conciliado, mas a regra permanente de "${fator.name}" falhou: ${
            falha instanceof Error ? falha.message : String(falha)
          }`,
          'warning',
        );
      }
    }
    return criadas;
  };

  /**
   * NOMENCLATURAS da seleção — o mesmo par (`kind` + palavra) que a regra permanente usa. É a
   * chave com que o servidor encontra os "outros lançamentos de mesmo nome" (§44/§45).
   */
  const nomenclaturasDaSelecao = (itens: ItemDaConciliacao[]) =>
    fatoresDaSelecao(itens, fatorDaRegra)
      .filter(({ fator }) => !validarChaveDaRegra(fator.name))
      .map(({ fator }) => ({
        kind: fator.kind,
        pattern: textoDaChave(fator.name),
        ...(fator.id ? { counterpartyId: fator.id } : {}),
      }));

  /**
   * REPLICAÇÃO (§44/§45): aplica a MESMA decisão nos lançamentos JÁ existentes de mesmo nome,
   * sem criar regra permanente. Cobre o que a regra normal não cobre: a CONTA de receita/despesa
   * e o "sem categoria". O que o usuário já editou é respeitado pelo servidor (§50).
   */
  const aplicarAosSemelhantes = async (
    itens: ItemDaConciliacao[],
    resolucao: ResolucaoDoItem,
    permanencia: PermanenciaDaConciliacao,
  ): Promise<void> => {
    if (!permanencia.aplicarSemelhantes || itens.length === 0 || !resolucao.tipo) return;
    const keys = nomenclaturasDaSelecao(itens);
    if (keys.length === 0) return;
    const movimentacao = ehMovimentacaoPropria(resolucao.tipo);
    const semantica = semanticaDoTipo(resolucao.tipo);
    const params: Record<string, unknown> = {
      type: tipoDoServidor(resolucao.tipo as TipoDaResolucao),
      semCategoria: Boolean(resolucao.semCategoria),
      ...(semantica ? { transferKind: semantica } : {}),
      ...(movimentacao
        ? {
            ...(resolucao.accountId ? { origemId: resolucao.accountId } : {}),
            ...(resolucao.toAccountId ? { destinoId: resolucao.toAccountId } : {}),
          }
        : {
            ...(resolucao.accountId ? { accountId: resolucao.accountId } : {}),
            ...(resolucao.categoryId ? { categoryId: resolucao.categoryId } : {}),
          }),
    };
    try {
      const resultado = await comAtividade(
        'conciliacao-semelhantes',
        'Aplicando aos lançamentos de mesmo nome',
        () =>
          aplicarAosSemelhantesRequest({
            referenceIds: itens.map((item) => item.id),
            keys,
            params,
          }),
      );
      const detalhes = [
        resultado.updated > 0
          ? `${resultado.updated} lançamento(s) atualizado(s)`
          : 'nenhum outro lançamento atualizado',
        resultado.ignored > 0
          ? `${resultado.ignored} respeitado(s) porque você já editou`
          : '',
      ].filter(Boolean);
      pushToast(
        `Mesmo nome: ${detalhes.join(' · ')}.`,
        resultado.updated > 0 ? 'success' : 'info',
      );
    } catch (falha) {
      pushToast(
        `Conciliado, mas a replicação aos lançamentos de mesmo nome falhou: ${
          falha instanceof Error ? falha.message : String(falha)
        }`,
        'warning',
      );
    }
  };

  /** A MODAL confirmou: escrita única + permanência (uma regra por fator). */
  const aplicarResolucao = (resolucao: ResolucaoDoItem, permanencia: PermanenciaDaConciliacao) => {
    if (!resolucao.tipo) return;
    const movimentacao = ehMovimentacaoPropria(resolucao.tipo);
    const semantica = semanticaDoTipo(resolucao.tipo);

    if (loteAberto) {
      const ids = itensSelecionados.map((item) => item.id);
      if (ids.length === 0) return;
      const params: Record<string, unknown> = {
        type: tipoDoServidor(resolucao.tipo as TipoDaResolucao),
        semCategoria: Boolean(resolucao.semCategoria),
        ...(semantica ? { transferKind: semantica } : {}),
        ...(movimentacao
          ? {
              ...(resolucao.accountId ? { origemId: resolucao.accountId } : {}),
              ...(resolucao.toAccountId ? { destinoId: resolucao.toAccountId } : {}),
            }
          : {
              ...(resolucao.accountId ? { accountId: resolucao.accountId } : {}),
              ...(resolucao.categoryId ? { categoryId: resolucao.categoryId } : {}),
            }),
      };
      executarLote(
        async () => {
          await comAtividade('conciliacao-em-lote', `Conciliando ${ids.length} lançamento(s)`, () =>
            conciliarEmLoteRequest({ action: 'classify', transactionIds: ids, params }),
          );
          await aplicarAosSemelhantes(itensSelecionados, resolucao, permanencia);
          await ensinarPermanente(itensSelecionados, resolucao, permanencia);
        },
        `${ids.length} lançamento(s) conciliado(s).`,
        ids,
      );
      setSelecionados([]);
      setLoteAberto(false);
      return;
    }

    const item = resolvendo;
    if (!item) return;
    executar(
      item.id,
      async () => {
        await resolverConciliacao(item.id, resolucaoDoServidor(resolucao));
        await aplicarAosSemelhantes([item], resolucao, permanencia);
        await ensinarPermanente([item], resolucao, permanencia);
      },
      'Lançamento conciliado.',
    );
    setResolvendo(null);
  };

  /** Descarta o lançamento (não deveria existir no extrato). */
  const descartarItem = (item: ItemDaConciliacao) =>
    executar(item.id, () => descartarDaConciliacao(item.id), 'Lançamento descartado.', 'remover');

  const alternarSelecao = (id: string) =>
    setSelecionados((atual) =>
      atual.includes(id) ? atual.filter((item) => item !== id) : [...atual, id],
    );

  const limparFiltros = () => {
    setFiltros(FILTROS_VAZIOS);
    setFiltrosAplicados(FILTROS_VAZIOS);
    setSituacao('pendentes');
    setOrdem('recentes');
  };
  // 🎨 [FIM: PÁGINA - RECONCILIATION - ACOES]

  /** O que a lista mostra conforme a aba (Pendentes é o padrão). */
  const itensVisiveis = useMemo(
    () =>
      situacao === 'pendentes'
        ? pendentes
        : situacao === 'concluido'
          ? concluidos
          : ordenarItens([...pendentes, ...concluidos], ordem),
    [situacao, pendentes, concluidos, ordem],
  );
  const opcoesDaSituacao: SegmentedOption<SituacaoDaFila>[] = [
    { value: 'pendentes', label: 'Pendentes', count: totalPendentes },
    { value: 'concluido', label: 'Concluídos', count: counts?.concluido ?? 0 },
    { value: 'todas', label: 'Todas' },
  ];

  // 🎨 [INÍCIO: PÁGINA - RECONCILIATION - FILTROS]
  const head = (
    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Conciliação</h1>
        <p className="text-gray-500 dark:text-gray-400">
          Resolva cada lançamento importado/sincronizado numa única decisão
        </p>
      </div>
      {/* Importação direta: a instrução da tela precisa ser acionável daqui. */}
      <div className="flex flex-wrap items-center gap-2">
        {carregando && estado === 'pronto' && (
          <span
            className="text-xs text-gray-500 dark:text-gray-400 flex items-center gap-1"
            role="status"
          >
            <Icon name="refresh" size={12} className="animate-spin" /> Atualizando…
          </span>
        )}
        <span className="text-xs text-gray-500 dark:text-gray-400 hidden sm:inline">
          Importar extrato:
        </span>
        {(['OFX', 'CSV', 'Excel', 'PDF'] as ImportFormat[]).map((format) => (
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

      <DataListPanel
        metrics={
          <PageMetrics
            items={[
              {
                label: 'Pendentes',
                value: String(totalPendentes),
                tone: totalPendentes > 0 ? 'brand' : 'default',
                hint: 'para conciliar',
              },
              {
                label: 'Concluídos',
                value: String(counts?.concluido ?? 0),
                tone: 'positive',
                hint: 'já resolvidos',
              },
              {
                label: 'Duplicatas',
                value: String(possibleCount),
                tone: possibleCount > 0 ? 'negative' : 'default',
                hint: 'a decidir',
              },
              {
                label: 'Selecionados',
                value: String(itensSelecionados.length),
                hint: 'para conciliar em lote',
              },
            ]}
          />
        }
        filters={
          <ListFilterBar
            summary={
              <>
                {itensVisiveis.length} lançamento(s) na lista
                {filtrosLigados && totalGeralDaSituacao > totalDaSituacao
                  ? ` • ${totalDaSituacao} de ${totalGeralDaSituacao}`
                  : ''}
                {filtrosNaTela > 0 ? ` • ${filtrosNaTela} filtro(s) ativo(s)` : ''}
              </>
            }
            tabs={{
              options: opcoesDaSituacao,
              value: situacao,
              onChange: setSituacao,
              ariaLabel: 'Filtrar por situação',
            }}
            search={{
              value: filtros.busca ?? '',
              onChange: (busca) => setFiltros({ ...filtros, busca }),
              placeholder: 'Buscar por termo (nome/descrição)…',
            }}
            extra={
              <>
                <label className="flex w-full items-center gap-2 sm:w-auto">
                  <span className="whitespace-nowrap text-xs font-medium text-gray-500 dark:text-gray-400">
                    De
                  </span>
                  <input
                    type="date"
                    value={filtros.de ?? ''}
                    onChange={(e) => setFiltros({ ...filtros, de: e.target.value })}
                    aria-label="Data inicial (a partir de)"
                    title="Data inicial (a partir de)"
                    max={filtros.ate || undefined}
                    className={`${FILTER_INPUT_CLASS} w-full sm:w-auto`}
                  />
                </label>
                <label className="flex w-full items-center gap-2 sm:w-auto">
                  <span className="whitespace-nowrap text-xs font-medium text-gray-500 dark:text-gray-400">
                    Até
                  </span>
                  <input
                    type="date"
                    value={filtros.ate ?? ''}
                    onChange={(e) => setFiltros({ ...filtros, ate: e.target.value })}
                    aria-label="Data final (até)"
                    title="Data final (até)"
                    min={filtros.de || undefined}
                    className={`${FILTER_INPUT_CLASS} w-full sm:w-auto`}
                  />
                </label>
                <select
                  value={filtros.conta ?? ''}
                  onChange={(e) => setFiltros({ ...filtros, conta: e.target.value })}
                  aria-label="Filtrar por conta"
                  className={`${FILTER_INPUT_CLASS} w-full sm:w-auto`}
                >
                  <option value="">Todas as contas</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
                <select
                  value={filtros.tipo ?? ''}
                  onChange={(e) =>
                    setFiltros({
                      ...filtros,
                      tipo: e.target.value as FiltrosDaConciliacao['tipo'],
                    })
                  }
                  aria-label="Filtrar por tipo"
                  className={`${FILTER_INPUT_CLASS} w-full sm:w-auto`}
                >
                  <option value="">Todos os tipos</option>
                  <option value="income">Receitas</option>
                  <option value="expense">Despesas</option>
                  <option value="transfer">Transferências</option>
                </select>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={filtros.valorMin ?? ''}
                  onChange={(e) =>
                    setFiltros({
                      ...filtros,
                      valorMin: e.target.value === '' ? '' : Number(e.target.value),
                    })
                  }
                  placeholder="Valor mín."
                  aria-label="Valor mínimo"
                  className={`${FILTER_INPUT_CLASS} w-full sm:w-32`}
                />
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={filtros.valorMax ?? ''}
                  onChange={(e) =>
                    setFiltros({
                      ...filtros,
                      valorMax: e.target.value === '' ? '' : Number(e.target.value),
                    })
                  }
                  placeholder="Valor máx."
                  aria-label="Valor máximo"
                  className={`${FILTER_INPUT_CLASS} w-full sm:w-32`}
                />
                <select
                  value={ordem}
                  onChange={(e) => setOrdem(e.target.value as OrdemDaConciliacao)}
                  aria-label="Ordenar a lista"
                  className={`${FILTER_INPUT_CLASS} w-full sm:w-auto`}
                >
                  <option value="recentes">Mais recentes</option>
                  <option value="antigas">Mais antigas</option>
                  <option value="maior">Maior valor</option>
                  <option value="menor">Menor valor</option>
                </select>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={limparFiltros}
                  className="w-full sm:w-auto"
                >
                  <Icon name="close" size={14} /> Limpar filtros
                </Button>
              </>
            }
          />
        }
      />
      {/* 🎨 [FIM: PÁGINA - RECONCILIATION - FILTROS] */}

      {/* 🎨 [INÍCIO: PÁGINA - RECONCILIATION - CARREGANDO] */}
      {estado === 'carregando' && (
        <Card className="p-6">
          <div className="flex items-center gap-3" role="status" aria-live="polite">
            <Icon name="refresh" size={18} className="text-indigo-500 animate-spin" />
            <div>
              <p className="font-medium text-gray-900 dark:text-white">Carregando a conciliação…</p>
              <p className="text-sm text-gray-500 dark:text-gray-400">
                Montando a fila do ambiente atual.
              </p>
            </div>
          </div>
          <div className="mt-5 space-y-3">
            <Skeleton className="w-2/3" />
            <Skeleton className="w-1/2" />
            <Skeleton className="w-3/4" />
            <Skeleton className="w-1/3" />
          </div>
        </Card>
      )}
      {/* 🎨 [FIM: PÁGINA - RECONCILIATION - CARREGANDO] */}

      {/* 🎨 [INÍCIO: PÁGINA - RECONCILIATION - ERRO] */}
      {estado === 'erro' && (
        <Card className="p-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-3">
              <Icon name="circleAlert" size={18} className="text-amber-500 mt-0.5" />
              <div>
                <p className="font-medium text-gray-900 dark:text-white">
                  Não foi possível carregar a conciliação
                </p>
                <p className="text-sm text-gray-500 dark:text-gray-400">{erro}</p>
                {carregando ? (
                  <p className="text-xs text-indigo-600 dark:text-indigo-400 mt-1" role="status">
                    Tentando de novo…
                  </p>
                ) : tentativas >= TENTATIVAS_AUTOMATICAS ? (
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                    Já tentamos sozinhos algumas vezes. Use “Tentar de novo”.
                  </p>
                ) : null}
              </div>
            </div>
            <Button size="sm" onClick={() => carregar()} disabled={carregando}>
              <Icon name="refresh" size={14} /> Tentar de novo
            </Button>
          </div>
        </Card>
      )}
      {/* 🎨 [FIM: PÁGINA - RECONCILIATION - ERRO] */}

      {estado === 'pronto' && (
        <>
          {/* 🎨 [INÍCIO: PÁGINA - RECONCILIATION - BLOCO TRIAGEM] */}
          <Card className="p-5">
            <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="font-semibold text-gray-900 dark:text-white">
                  Triagem ({totalDaSituacao}
                  {filtrosLigados && totalGeralDaSituacao > totalDaSituacao
                    ? ` de ${totalGeralDaSituacao}`
                    : ''}
                  )
                </h3>
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  Escolha o que cada lançamento é e defina as pontas (ou a conta) e a categoria numa
                  única decisão.
                </p>
              </div>
              {situacao !== 'concluido' && pendentes.length > 0 && (
                <label className="flex items-center gap-2 text-xs font-medium text-gray-700 dark:text-gray-200 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={todoMundoSelecionado}
                    ref={(elemento) => {
                      if (elemento) {
                        elemento.indeterminate =
                          itensSelecionados.length > 0 && !todoMundoSelecionado;
                      }
                    }}
                    onChange={() =>
                      setSelecionados(todoMundoSelecionado ? [] : pendentes.map((item) => item.id))
                    }
                    className="w-4 h-4 rounded border-gray-400 text-indigo-600 focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                    aria-label="Selecionar todos os pendentes"
                  />
                  {todoMundoSelecionado
                    ? `Desmarcar os ${pendentes.length}`
                    : `Selecionar todos (${pendentes.length})`}
                </label>
              )}
            </div>

            {itensSelecionados.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 p-3 mb-4 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-900/20">
                <span className="text-sm font-medium text-gray-700 dark:text-gray-200">
                  Ações para {itensSelecionados.length} selecionado(s):
                </span>
                <Button size="sm" disabled={ocupado === 'lote'} onClick={() => setLoteAberto(true)}>
                  <Icon name="check" size={14} /> Conciliar selecionados
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setSelecionados([])}>
                  Limpar seleção
                </Button>
              </div>
            )}

            {pendingJobs.length > 0 && (
              <div className="mb-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium text-gray-900 dark:text-white">
                    Duplicatas a decidir ({possibleCount})
                  </p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    O par detectado na importação aparece aqui — decida uma vez.
                  </p>
                </div>
                {pendingJobs.map((job) => (
                  <div key={job.id} className="space-y-2">
                    <p className="text-[11px] uppercase tracking-wide text-gray-400">
                      {job.file} • {job.format}
                    </p>
                    {(job.possibleItems ?? []).map((item, index) => (
                      <PossivelCorrespondencia
                        key={`${job.id}-${index}`}
                        job={job}
                        item={item}
                        index={index}
                      />
                    ))}
                  </div>
                ))}
              </div>
            )}

            {itensVisiveis.length === 0 ? (
              <EmptyState
                icon="badgeCheck"
                title={
                  situacao === 'concluido'
                    ? 'Nenhum lançamento concluído'
                    : filtrosLigados
                      ? 'Nenhum lançamento com os filtros'
                      : 'Nada para conciliar'
                }
                description={
                  situacao === 'concluido'
                    ? 'Os lançamentos resolvidos aparecem aqui (janela de dias configurada no servidor).'
                    : filtrosLigados
                      ? 'Ajuste ou limpe os filtros para ver os demais lançamentos da fila.'
                      : 'Todos os lançamentos importados e sincronizados já foram resolvidos.'
                }
              />
            ) : (
              <ul className="space-y-2">
                <AnimatePresence initial={false}>
                  {itensVisiveis.map((item) => (
                    <LinhaDaConciliacao
                      key={item.id}
                      item={item}
                      conta={contaConhecida(item)}
                      selecionado={selecionados.includes(item.id)}
                      ocupado={ocupado === item.id}
                      formatCurrency={formatCurrency}
                      formatDate={formatDate}
                      onSelecionar={() => alternarSelecao(item.id)}
                      onResolver={() => {
                        setLoteAberto(false);
                        setResolvendo(item);
                      }}
                      onDescartar={() => descartarItem(item)}
                    />
                  ))}
                </AnimatePresence>
              </ul>
            )}

            {situacao === 'concluido' && fila?.diasConcluidos ? (
              <p className="mt-3 text-xs text-gray-400 dark:text-gray-500">
                Mostrando os últimos {fila.diasConcluidos} dias de lançamentos concluídos.
              </p>
            ) : null}
          </Card>
          {/* 🎨 [FIM: PÁGINA - RECONCILIATION - BLOCO TRIAGEM] */}
        </>
      )}

      {/* 🎨 [INÍCIO: PÁGINA - RECONCILIATION - MODAL] */}
      <ConciliationFormModal
        key={chaveDaModal}
        isOpen={itensDaModal.length > 0}
        onClose={() => {
          setResolvendo(null);
          setLoteAberto(false);
        }}
        itens={itensDaModal}
        accounts={accounts}
        categories={categories}
        workspaceId={currentWorkspace.id}
        ocupado={Boolean(ocupado)}
        formatCurrency={formatCurrency}
        formatDate={formatDate}
        onConfirm={aplicarResolucao}
        onDiscard={
          !loteAberto && resolvendo
            ? () => {
                descartarItem(resolvendo);
                setResolvendo(null);
              }
            : undefined
        }
      />
      {/* 🎨 [FIM: PÁGINA - RECONCILIATION - MODAL] */}

      {/* 🎨 [INÍCIO: PÁGINA - RECONCILIATION - IMPORTACAO] */}
      {importFormat && (
        <ImportFileModal
          isOpen
          onClose={() => setImportFormat(null)}
          format={importFormat}
          destinoPadrao="account"
        />
      )}
      {/* 🎨 [FIM: PÁGINA - RECONCILIATION - IMPORTACAO] */}
    </div>
  );
};
// 🎨 [FIM: PÁGINA - RECONCILIATION - CONCILIACAO]
// 🎨 [FIM: PÁGINA - RECONCILIATION]
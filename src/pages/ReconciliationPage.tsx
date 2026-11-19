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
import type { SegmentedOption } from '../components/ui/SegmentedControl.tsx';
import { Icon } from '../lib/icons.tsx';
import { DUPLICATE_LEVEL_LABEL } from '../lib/importDedup.ts';
import { ImportFileModal } from '../components/import/ImportFileModal.tsx';
import type { ImportFormat } from '../components/import/ImportFileModal.tsx';
import {
  ehRotuloEstrutural,
  fatorPreferencial,
  fatoresDaSelecao,
  ROTULO_DO_FATOR,
  textoDaChave,
  validarChaveDaRegra,
} from '../lib/categorizer.ts';
import type { AlcanceDaRegra } from '../lib/categorizer.ts';
import { fetchRulePreview } from '../services/categoryRules.ts';
import { db } from '../services/db.ts';
import { definirWorkspaceDaConsulta, invalidarFatia } from '../services/queries.ts';
import { assinarMudanca } from '../services/realtime.ts';
import {
  carregarFila,
  classificarConciliacao,
  conciliarEmLoteRequest,
  definirCategoriaDaConciliacao,
  definirContaDaReceita,
  descartarDaConciliacao,
  DIAS_CONCLUIDOS_PADRAO,
  FILTROS_VAZIOS,
  filtrosAtivos,
  lerFilaEmCache,
  resolverTransferencia,
  temFiltros,
} from '../services/conciliation.ts';
import { comAtividade } from '../services/collection.ts';
import type {
  EtapaDaConciliacao,
  FilaDaConciliacao,
  FiltrosDaConciliacao,
  ItemDaConciliacao,
  PontasDaTransferencia,
  TipoDaTriagem,
  TransferKind,
} from '../services/conciliation.ts';
import {
  aplicarDestinoNaFila,
  classeDoValor,
  contaSugerida,
  DESCRICAO_DA_ETAPA,
  direcaoDaTransferencia,
  estadoDaFila,
  ordenarItens,
  ORDEM_DA_CASCATA,
  pontasCompletas,
  rotuloDoTipo,
  ROTULO_CURTO_DA_ETAPA,
  textoDoValor,
  TITULO_DA_ETAPA,
} from '../lib/conciliacao.ts';
import type { DestinoDoItem, OrdemDaConciliacao } from '../lib/conciliacao.ts';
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

/**
 * Recuperação automática do cartão de erro (etapa A do carregamento).
 *
 * A API pode estar acordando (o Render hiberna no plano gratuito) ou reiniciando (`--reload` em
 * desenvolvimento). Antes, o cartão de erro ficava "grudado" até o usuário clicar em "Tentar de
 * novo" — e a tela parecia travada mesmo depois de o servidor voltar. Agora a tela tenta sozinha,
 * em silêncio, algumas vezes.
 */
const TENTATIVAS_AUTOMATICAS = 3;
const ESPERA_ENTRE_TENTATIVAS_MS = 5000;

/** Estilo do `<select>` da cascata (mesmo padrão dos seletores das telas). */
const CLASSE_SELECT =
  'px-2 py-1.5 rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent';

/** Linha separada para conciliação (§44) — o item guarda o PAR que a dedup encontrou (§2.2). */
type ItemPossivel = NonNullable<ImportJob['possibleItems']>[number];
type FatorDaRegra = NonNullable<ItemDaConciliacao['counterparties']>[number];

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

/* ─────────────────────────────────────────────────────────────────────────────
 * SELEÇÃO DO BLOCO — a caixinha de cada linha não se anunciava como ação e a barra
 * de LOTE só aparecia DEPOIS de marcar (ovo e galinha: ninguém descobria o lote).
 * Aqui cada bloco ganha a caixa MESTRA, com contagem e estado parcial, e uma dica do
 * que acontece ao marcar. A barra de ações continua aparecendo só quando há seleção.
 * ──────────────────────────────────────────────────────────────────────────── */
// 🎨 [INÍCIO: PÁGINA - RECONCILIATION - SELECAO DO BLOCO]
interface SelecaoDoBlocoProps {
  /** Itens VISÍVEIS no bloco (a lista que a tela mostra). */
  ids: string[];
  /** Ids marcados neste bloco. */
  selecionadas: string[];
  /** Troca a seleção inteira do bloco (marcar todos / limpar). */
  selecionar: (ids: string[]) => void;
  /** O que o lote faz aqui, no infinitivo (ex.: "classificar", "definir a conta"). */
  acao: string;
}

const SelecaoDoBloco: React.FC<SelecaoDoBlocoProps> = ({ ids, selecionadas, selecionar, acao }) => {
  const marcadas = ids.filter((id) => selecionadas.includes(id)).length;
  const todas = ids.length > 0 && marcadas === ids.length;
  const algumas = marcadas > 0 && !todas;
  return (
    <div className="flex flex-col gap-1 sm:items-end">
      <label
        className="flex items-center gap-2 text-xs font-medium text-gray-700 dark:text-gray-200 cursor-pointer select-none"
        title={`Marque para ${acao} várias linhas de uma vez`}
      >
        <input
          type="checkbox"
          checked={todas}
          // Estado PARCIAL (algumas marcadas) — `indeterminate` só existe no DOM.
          ref={(elemento) => {
            if (elemento) elemento.indeterminate = algumas;
          }}
          onChange={() => selecionar(todas ? [] : ids)}
          aria-label={`Selecionar todos os ${ids.length} de ${acao}`}
          className="w-4 h-4 rounded border-gray-400 text-indigo-600 focus:ring-2 focus:ring-indigo-500 cursor-pointer"
        />
        {todas ? `Desmarcar os ${ids.length}` : `Selecionar todos (${ids.length})`}
      </label>
      <span className="text-[11px] text-gray-500 dark:text-gray-400">
        {marcadas > 0
          ? `${marcadas} marcada(s) — as ações para ${acao} aparecem abaixo.`
          : `Marque as linhas para ${acao} várias de uma vez.`}
      </span>
    </div>
  );
};
// 🎨 [FIM: PÁGINA - RECONCILIATION - SELECAO DO BLOCO]

// 🎨 [INÍCIO: PÁGINA - RECONCILIATION - ETIQUETAS DO ITEM]
const EtiquetasDoItem: React.FC<{ item: ItemDaConciliacao; conta?: string }> = ({ item, conta }) => {
  const direcao = direcaoDaTransferencia(item);
  const semantica = item.tags?.includes('resgate')
    ? 'Resgate'
    : item.tags?.includes('aplicacao')
      ? 'Aplicação'
      : null;
  const base = semantica ?? 'Transferência';
  const rotulo =
    item.type === 'transfer' && conta
      ? direcao === 'neutra'
        ? base
        : `${base} (${direcao === 'saida' ? 'saída de' : 'entrada em'} ${conta})`
      : rotuloDoTipo(item);
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
      <span
        className={`px-1.5 py-0.5 rounded-md bg-gray-100 dark:bg-gray-700/60 font-medium ${classeDoValor(item)}`}
        title={
          item.type === 'transfer'
            ? 'O sinal é da conta conhecida; a outra ponta ainda falta definir.'
            : undefined
        }
      >
        {rotulo}
      </span>
      {conta && item.type !== 'transfer' && <span className="truncate">{conta}</span>}
    </div>
  );
};
// 🎨 [FIM: PÁGINA - RECONCILIATION - ETIQUETAS DO ITEM]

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
  /** Quantas tentativas AUTOMÁTICAS já foram feitas depois do erro (zera no sucesso). */
  const [tentativas, setTentativas] = useState(0);
  /** Id do item em operação (trava os botões daquela linha). */
  const [ocupado, setOcupado] = useState('');

  /** Seleções TEMPORÁRIAS da cascata, por item. */
  const [contaPorItem, setContaPorItem] = useState<Record<string, string>>({});
  const [origemPorItem, setOrigemPorItem] = useState<Record<string, string>>({});
  const [destinoPorItem, setDestinoPorItem] = useState<Record<string, string>>({});
  const [permanentes, setPermanentes] = useState<Record<string, boolean>>({});
  const [permanentesTriagem, setPermanentesTriagem] = useState<Record<string, boolean>>({});
  /** Pontas abertas por item na TRIAGEM (o "Conciliar (1 passo)"). */
  const [pontasAbertas, setPontasAbertas] = useState<Record<string, boolean>>({});

  /** Seleção em LOTE (triagem e categorias). */
  const [selTriagem, setSelTriagem] = useState<string[]>([]);
  const [selCategoria, setSelCategoria] = useState<string[]>([]);
  const [loteCategoria, setLoteCategoria] = useState('');
  const [lotePermanente, setLotePermanente] = useState(false);
  const [lotePermanenteTriagem, setLotePermanenteTriagem] = useState(false);
  const [selReceita, setSelReceita] = useState<string[]>([]);
  const [loteConta, setLoteConta] = useState('');
  const [selTransferencia, setSelTransferencia] = useState<string[]>([]);
  const [loteOrigem, setLoteOrigem] = useState('');
  const [loteDestino, setLoteDestino] = useState('');
  /** Pontas do lote da TRIAGEM (classifica + conclui na MESMA escrita). */
  const [loteOrigemTriagem, setLoteOrigemTriagem] = useState('');
  const [loteDestinoTriagem, setLoteDestinoTriagem] = useState('');
  const [alcanceLote, setAlcanceLote] = useState<AlcanceDaRegra | null>(null);

  /** FILTROS da fila: os campos da tela + os APLICADOS (depois do debounce). */
  const [filtros, setFiltros] = useState<FiltrosDaConciliacao>(FILTROS_VAZIOS);
  const [filtrosAplicados, setFiltrosAplicados] = useState<FiltrosDaConciliacao>(FILTROS_VAZIOS);
  const [etapaFiltro, setEtapaFiltro] = useState<'todas' | EtapaDaConciliacao>('todas');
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
       * num efeito — efeitos de FILHOS rodam antes, então a tela GARANTE aqui. Sem esta linha, o
       * primeiro GET podia sair sem `workspaceId` e o servidor respondia 422 ("field required"),
       * que a tela mostrava como "não foi possível carregar".
       */
      definirWorkspaceDaConsulta(currentWorkspace.id);
      setCarregando(true);
      // Numa tentativa automática o cartão de erro CONTINUA na tela (não pisca esqueleto).
      if (!opcoes.silencioso) setErro(null);
      // A faixa global diz O QUE está rodando ("Carregando a conciliação"), não um "Sincronizando…".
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
           * erro com "Tentar de novo" (o toast fica só para a falha pedida pelo usuário — as
           * tentativas automáticas não podem virar enxurrada de aviso).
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
     * `null` significa "ainda não sei" — quem decide se a tela está vazia é `estadoDaFila` (só
     * com DADO na mão), nunca o cache ausente.
     */
    definirWorkspaceDaConsulta(currentWorkspace.id);
    // O cache instantâneo só vale para a fila SEM filtro (com filtro, a chave é outra).
    const emCache = temFiltros(filtrosAplicados) ? null : lerFilaEmCache(LIMITE);
    if (emCache) setFila(emCache);
    carregar();
  }, [carregar, currentWorkspace.id, filtrosAplicados]);

  // 🎨 [INÍCIO: PÁGINA - RECONCILIATION - FILTROS APLICADOS]
  /** Debounce: digitar no termo/período não dispara uma request por tecla. */
  useEffect(() => {
    const timer = setTimeout(() => {
      setFiltrosAplicados((atual) =>
        JSON.stringify(atual) === JSON.stringify(filtros) ? atual : filtros,
      );
    }, 350);
    return () => clearTimeout(timer);
  }, [filtros]);

  /** Filtro mudou: seleções antigas podem não estar mais visíveis. */
  useEffect(() => {
    setSelTriagem([]);
    setSelReceita([]);
    setSelTransferencia([]);
    setSelCategoria([]);
    setPermanentesTriagem({});
    setPontasAbertas({});
    setLotePermanenteTriagem(false);
    setLoteOrigemTriagem('');
    setLoteDestinoTriagem('');
  }, [filtrosAplicados, etapaFiltro]);
  // 🎨 [FIM: PÁGINA - RECONCILIATION - FILTROS APLICADOS]

  // 🎨 [INÍCIO: PÁGINA - RECONCILIATION - TEMPO REAL]
  useEffect(() => {
    /*
     * Etapa G — a fila se atualiza SOZINHA. O servidor publica `transactions`/`accounts`/
     * `importJobs` em toda escrita (mapa `services/realtime.py::RECURSOS_POR_PREFIXO`, que agora
     * tem a entrada `conciliation`). O aviso é AGRUPADO aqui: uma rajada de sincronização (MP,
     * Open Finance, importação) vira UMA recarga, não uma por evento.
     */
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

  const vazio: ItemDaConciliacao[] = [];
  const triagem = useMemo(() => ordenarItens(fila?.grupos.triagem ?? vazio, ordem), [fila, ordem]);
  const receita = useMemo(() => ordenarItens(fila?.grupos.receita ?? vazio, ordem), [fila, ordem]);
  const transferencia = useMemo(
    () => ordenarItens(fila?.grupos.transferencia ?? vazio, ordem),
    [fila, ordem],
  );
  const categoria = useMemo(
    () => ordenarItens(fila?.grupos.categoria ?? vazio, ordem),
    [fila, ordem],
  );
  const concluidos = useMemo(
    () => ordenarItens(fila?.grupos.concluido ?? vazio, ordem),
    [fila, ordem],
  );
  const counts = fila?.counts;
  const countsTotais = fila?.countsTotais;
  const filtrosLigados = temFiltros(filtrosAplicados);
  const filtrosNaTela = filtrosAtivos(filtrosAplicados) + (etapaFiltro === 'todas' ? 0 : 1);
  /** Abas do filtro de etapa — os rótulos CURTOS cabem na barra padrão das outras seções. */
  const opcoesDaEtapa: SegmentedOption<'todas' | EtapaDaConciliacao>[] = [
    { value: 'todas', label: 'Todas' },
    ...ORDEM_DA_CASCATA.map((etapa) => ({ value: etapa, label: ROTULO_CURTO_DA_ETAPA[etapa] })),
  ];
  /** Soma por etapa — o "X de Y" do resumo da barra. */
  const somaDosCounts = (contagem?: Record<EtapaDaConciliacao, number>) =>
    contagem ? ORDEM_DA_CASCATA.reduce((soma, etapa) => soma + (contagem[etapa] ?? 0), 0) : 0;
  const totalNaFila = somaDosCounts(counts);
  const totalGeral = somaDosCounts(countsTotais);
  const classeDoBloco = (etapa: EtapaDaConciliacao) =>
    etapaFiltro === 'todas' || etapaFiltro === etapa ? '' : 'hidden';
  /**
   * O card da Triagem agora abriga DUAS seções (a triagem e as pontas): ele aparece quando o filtro
   * aponta para qualquer uma delas; quem esconde a lista errada é o `classeDoBloco` de cada seção.
   */
  const cardDaTriagemVisivel =
    etapaFiltro === 'todas' || etapaFiltro === 'triagem' || etapaFiltro === 'transferencia';
  const contaConhecida = (item: ItemDaConciliacao) => {
    const id = item.accountId || item.toAccountId || '';
    if (!id) return undefined;
    return accounts.some((a) => a.id === id) ? nomeDaConta(id) : 'conta removida';
  };
  const tituloComContagem = (etapa: EtapaDaConciliacao) => {
    const total = counts?.[etapa] ?? 0;
    const geral = countsTotais?.[etapa];
    return filtrosLigados && geral != null
      ? `${TITULO_DA_ETAPA[etapa]} (${total} de ${geral})`
      : `${TITULO_DA_ETAPA[etapa]} (${total})`;
  };
  /**
   * O que a tela pode AFIRMAR: "vazio" só se prova com DADO — sem resposta (ou com erro) a fila
   * aparece como CARREGANDO/ERRO, nunca como "Tudo triado" (§44).
   */
  const estado = estadoDaFila({ dados: fila, erro });

  // 🎨 [INÍCIO: PÁGINA - RECONCILIATION - TENTAR DE NOVO]
  useEffect(() => {
    /*
     * O cartão de erro NÃO fica "grudado": a API pode estar acordando (o Render hiberna) ou
     * reiniciando (`--reload` em desenvolvimento). Tenta sozinha, em silêncio, até
     * TENTATIVAS_AUTOMATICAS vezes — depois disso, o botão "Tentar de novo" é a saída (sem laço
     * infinito de requisições).
     */
    if (estado !== 'erro' || tentativas >= TENTATIVAS_AUTOMATICAS) return;
    const timer = setTimeout(() => {
      setTentativas((quantas) => quantas + 1);
      carregar({ silencioso: true });
    }, ESPERA_ENTRE_TENTATIVAS_MS);
    return () => clearTimeout(timer);
  }, [estado, tentativas, carregar]);
  // 🎨 [FIM: PÁGINA - RECONCILIATION - TENTAR DE NOVO]
  // 🎨 [FIM: PÁGINA - RECONCILIATION - CARGA DA FILA]

  const pendingJobs = useMemo(
    () => importJobs.filter((job) => (job.possibleItems ?? []).length > 0),
    [importJobs],
  );
  const possibleCount = pendingJobs.reduce((soma, job) => soma + (job.possibleItems ?? []).length, 0);

  const nomeDaConta = (id?: string) => accounts.find((a) => a.id === id)?.name ?? '—';

  // 🎨 [INÍCIO: PÁGINA - RECONCILIATION - ACOES DA CASCATA]
  /**
   * CONFIRMAÇÃO BARATA de uma escrita (etapa C do carregamento).
   *
   * Antes: `refreshAfterSync()` a cada item — 4 coleções (contas, cartões, importações, conexões)
   * + a fila inteira, por clique; 10 decisões viravam ~40 requisições.
   *
   * Agora: a FILA (fonte desta tela), a invalidação das FATIAS de `transactions` (as listas e os
   * agregados releem só a janela deles, sem baixar coleção) e as CONTAS (o saldo mudou) em segundo
   * plano — o clique não espera por nada disso.
   */
  const confirmarEscrita = useCallback(() => {
    carregar();
    invalidarFatia('transactions');
    void db.accounts.sync();
  }, [carregar]);

  /**
   * Executa UMA ação da cascata.
   *
   * Duas coisas mudaram para a tela parar de "esperar sem explicar":
   * - **OTIMISTA**: o item muda de bloco e os contadores caem NO CLIQUE (o servidor confirma por
   *   trás). Se der erro, a fila volta ao estado anterior — mas só se ninguém mexeu nela no meio;
   * - **confirmação barata**: no sucesso a fila é relida uma vez e as contas são atualizadas em
   *   segundo plano.
   *
   * A escrita continua sendo do SERVIDOR (fluxo único §50 + trava §59); aqui só refletimos.
   */
  const executar = useCallback(
    (id: string, acao: () => Promise<unknown>, sucesso: string, destino?: DestinoDoItem) => {
      const anterior = fila;
      const otimista = anterior && destino ? aplicarDestinoNaFila(anterior, id, destino) : null;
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

  /**
   * Fator da regra permanente (§45): a contraparte quando existe; senão a DESCRIÇÃO.
   *
   * A descrição entra como `unknown` ("por descrição") — é o que permite ensinar itens que a
   * importação não trouxe com estabelecimento/pessoa. A chave continua validada antes de gravar.
   */
  const fatorDaRegra = (item: ItemDaConciliacao): FatorDaRegra | undefined => {
    const fator = fatorPreferencial(item.counterparties);
    if (fator) return fator;
    const descricao = String(item.originalDescription || item.description || '').trim();
    return descricao ? { kind: 'unknown', name: descricao } : undefined;
  };

  /**
   * ENSINA a transferência (§45): cria a regra para as próximas importações.
   *
   * `categoryId` vazio: o servidor usa a categoria NEUTRA de transferência. A conta conhecida do
   * lançamento vai como origem (saiu) ou destino (entrou); a outra ponta continua sendo resolvida
   * na etapa Transferência. Vale para Transferência, Resgate e Aplicação.
   */
  const ensinarTransferencia = async (
    item: ItemDaConciliacao,
    permanente: boolean,
    pontas?: { origemId?: string; destinoId?: string },
  ) => {
    if (!permanente) return;
    const fator = fatorDaRegra(item);
    if (!fator || validarChaveDaRegra(fator.name)) return;
    const conta = String(item.accountId || '').trim() || undefined;
    const origem = pontas?.origemId || (item.type === 'income' ? undefined : conta);
    const destino =
      pontas?.destinoId || (item.type === 'income' ? conta : item.toAccountId || undefined);
    try {
      await addCategoryRule({
        kind: fator.kind,
        pattern: textoDaChave(fator.name),
        categoryId: '',
        type: 'transfer',
        accountId: origem,
        toAccountId: destino,
        counterpartyId: fator.id,
        applyNow: true,
      });
    } catch (falha) {
      pushToast(
        `Classificado, mas a regra permanente falhou: ${falha instanceof Error ? falha.message : String(falha)}`,
        'warning',
      );
    }
  };

  /** TRIAGEM: marca o tipo (e conclui direto quando é "SEM categoria"). */
  const triar = (
    item: ItemDaConciliacao,
    tipo: TipoDaTriagem,
    semCategoria = false,
    permanente = false,
    pontas?: PontasDaTransferencia,
  ) =>
    executar(
      item.id,
      async () => {
        await classificarConciliacao(item.id, tipo, semCategoria, undefined, pontas);
        if (tipo === 'transfer') await ensinarTransferencia(item, permanente, pontas);
      },
      semCategoria ? 'Lançamento classificado sem categoria.' : 'Tipo definido.',
      semCategoria
        ? 'concluido'
        : tipo === 'transfer'
          ? pontasCompletas(item, pontas)
            ? 'concluido'
            : 'transferencia'
          : tipo === 'income'
            ? 'receita'
            : 'categoria',
    );

  /**
   * TRIAGEM com SEMÂNTICA de investimento/pote: Resgate ou Aplicação.
   *
   * O `type` continua `transfer` (neutro em receita/despesa); a etiqueta `resgate`/`aplicacao`
   * fica no lançamento para a tela explicar de que lado está o dinheiro. A DIREÇÃO continua vindo
   * do sinal do extrato (entrada -> destino conhecido; saída -> origem conhecida).
   */
  const triarSemantica = (
    item: ItemDaConciliacao,
    kind: TransferKind,
    permanente = false,
    pontas?: PontasDaTransferencia,
  ) =>
    executar(
      item.id,
      async () => {
        await classificarConciliacao(item.id, 'transfer', false, kind, pontas);
        await ensinarTransferencia(item, permanente, pontas);
      },
      kind === 'resgate' ? 'Resgate marcado.' : 'Aplicação marcada.',
      pontasCompletas(item, pontas) ? 'concluido' : 'transferencia',
    );

  /**
   * As PONTAS que a linha mostra na tela (o que o usuário escolheu ou, na falta, a conta conhecida
   * do extrato). É a MESMA régua do `pontasCompletas` — o "Conciliar (1 passo)" só habilita quando
   * as duas existem.
   */
  const pontasDoItem = (item: ItemDaConciliacao): PontasDaTransferencia => {
    const origem = origemPorItem[item.id] ?? (item.type === 'income' ? '' : item.accountId ?? '');
    const destino =
      destinoPorItem[item.id] ??
      (item.type === 'income' ? item.accountId ?? '' : item.toAccountId ?? '');
    return { origemId: origem || undefined, destinoId: destino || undefined };
  };

  /** §44 (Fase 2): classifica como transferência e completa as pontas na MESMA escrita. */
  const conciliarNaTriagem = (item: ItemDaConciliacao) => {
    setPontasAbertas((p) => ({ ...p, [item.id]: false }));
    triar(item, 'transfer', false, Boolean(permanentesTriagem[item.id]), pontasDoItem(item));
  };

  /** Etapa RECEITA: confirma a conta (sugerida pré-selecionada). */
  const confirmarConta = (item: ItemDaConciliacao) =>
    executar(
      item.id,
      () => definirContaDaReceita(item.id, contaPorItem[item.id] ?? contaSugerida(item, accounts)),
      'Conta definida.',
      'categoria',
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
      'concluido',
    );

  /** Etapa TRANSFERÊNCIA: não era transferência — converte em saída/entrada real. */
  const converterCaso = (item: ItemDaConciliacao, tipo: 'income' | 'expense') =>
    executar(
      item.id,
      () => resolverTransferencia(item.id, { converterPara: tipo }),
      tipo === 'income' ? 'Convertido em entrada real.' : 'Convertido em saída real.',
      tipo === 'income' ? 'receita' : 'categoria',
    );

  /** Etapa CATEGORIA: define a categoria (e ensina a regra permanente, se marcado §45). */
  const categorizarItem = (item: ItemDaConciliacao, categoryId: string) => {
    if (!categoryId) return;
    const permanente = permanentes[item.id];
    const fator = fatorDaRegra(item);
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
      'concluido',
    );
  };

  /** TRIAGEM: descarta o lançamento (não deveria existir). */
  const descartarItem = (item: ItemDaConciliacao) =>
    executar(item.id, () => descartarDaConciliacao(item.id), 'Lançamento descartado.', 'remover');
  // 🎨 [FIM: PÁGINA - RECONCILIATION - ACOES DA CASCATA]

  // 🎨 [INÍCIO: PÁGINA - RECONCILIATION - ACOES EM LOTE]
  /** Executa uma ação sobre VÁRIOS itens de uma vez (lote) — com o MESMO otimismo, item a item. */
  const executarLote = useCallback(
    (acao: () => Promise<unknown>, sucesso: string, ids: string[] = [], destino?: DestinoDoItem) => {
      const anterior = fila;
      const otimista =
        anterior && destino && ids.length > 0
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
          // Falhou no servidor: desfaz o que pintamos (se a fila ainda for a nossa).
          if (anterior) setFila((atual) => (atual === otimista ? anterior : atual));
          pushToast(falha instanceof Error ? falha.message : String(falha), 'error');
        })
        .finally(() => setOcupado(''));
    },
    [confirmarEscrita, fila, pushToast],
  );

  const alternar = (
    _lista: string[],
    setLista: React.Dispatch<React.SetStateAction<string[]>>,
    id: string,
  ) =>
    // Atualização FUNCIONAL: cliques rápidos em várias caixas não se sobrescrevem.
    setLista((atual) =>
      atual.includes(id) ? atual.filter((x) => x !== id) : [...atual, id],
    );

  const triagemSelecionadas = triagem.filter((t) => selTriagem.includes(t.id));
  const categoriaSelecionadas = categoria.filter((t) => selCategoria.includes(t.id));

  /**
   * FATORES DISTINTOS das selecionadas da TRIAGEM (§45) — o lote "Tornar permanente" cria UMA
   * regra por estabelecimento/pessoa/descrição.
   *
   * Antes ele só ligava quando TODAS apontavam para o mesmo fator: com "Selecionar todos" o
   * checkbox ficava desabilitado e a seleção inteira não ensinava nada. Agora a seleção mista
   * funciona e cada regra usa as pontas do grupo daquele fator.
   */
  const fatoresTriagem = useMemo(
    () => fatoresDaSelecao(triagemSelecionadas, fatorDaRegra),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [triagem, selTriagem],
  );
  /** Só entram fatores com chave válida (o teto de 120 caracteres do servidor). */
  const fatoresValidosTriagem = useMemo(
    () => fatoresTriagem.filter(({ fator }) => !validarChaveDaRegra(fator.name)),
    [fatoresTriagem],
  );
  const erroDaChaveTriagem = fatoresTriagem
    .map(({ fator }) => validarChaveDaRegra(fator.name))
    .find((erro) => Boolean(erro));
  const podePermanenteTriagem = fatoresValidosTriagem.length > 0;

  /**
   * Rótulo do "Tornar permanente" (§45): um fator mostra o nome; vários mostram a CONTAGEM, porque
   * cada um vira a SUA regra (o lote com "Selecionar todos" deixou de ser um beco sem saída).
   */
  const rotuloDosFatores = (fatores: FatorDaRegra[]): string =>
    fatores.length === 1
      ? ` (${ROTULO_DO_FATOR[fatores[0].kind]}: ${fatores[0].name})`
      : fatores.length > 1
        ? ` (${fatores.length} estabelecimentos/descrições)`
        : '';

  /** TRIAGEM em lote: marca o MESMO tipo para todos os selecionados. */
  const aplicarTriagemLote = (
    tipo: TipoDaTriagem,
    semCategoria = false,
    kind?: TransferKind,
  ) => {
    const ids = triagemSelecionadas.map((t) => t.id);
    if (ids.length === 0) return;
    /*
     * §45 — "Tornar permanente" com seleção MISTA: uma regra por FATOR (estabelecimento/pessoa/
     * descrição). Antes o lote exigia um único fator comum e o checkbox ficava desabilitado em
     * "Selecionar todos"; agora cada regra sai do grupo daquele fator. Um grupo com PONTAS
     * diferentes NÃO vira regra (o aviso abaixo diz quantos ficaram de fora): ensinar a conta
     * errada é pior do que não ensinar.
     */
    const pontasDoLote: PontasDaTransferencia | undefined =
      tipo === 'transfer' && loteOrigemTriagem && loteDestinoTriagem
        ? { origemId: loteOrigemTriagem, destinoId: loteDestinoTriagem }
        : undefined;
    const concluiNoLote = Boolean(pontasDoLote);
    const tentativas = lotePermanenteTriagem && tipo === 'transfer' ? fatoresValidosTriagem.length : 0;
    const gruposPermanentes = fatoresValidosTriagem.filter(({ itens }) => {
      if (!lotePermanenteTriagem || tipo !== 'transfer') return false;
      // Com as pontas do LOTE, todas as regras usam as MESMAS pontas (não há conflito a checar).
      if (pontasDoLote) return true;
      const lados = new Set(
        itens.map((t) => `${t.type}|${t.accountId ?? ''}|${t.toAccountId ?? ''}`),
      );
      return lados.size === 1;
    });
    const ignorados = tentativas - gruposPermanentes.length;
    executarLote(
      async () => {
        await comAtividade('conciliacao-em-lote', `Classificando ${ids.length} lançamento(s)`, () =>
          conciliarEmLoteRequest({
            action: 'classify',
            transactionIds: ids,
            params: {
              type: tipo,
              semCategoria,
              ...(kind ? { transferKind: kind } : {}),
              ...(tipo === 'transfer' && loteOrigemTriagem
                ? { origemId: loteOrigemTriagem }
                : {}),
              ...(tipo === 'transfer' && loteDestinoTriagem
                ? { destinoId: loteDestinoTriagem }
                : {}),
            },
          }),
        );
        for (const { itens } of gruposPermanentes) {
          await ensinarTransferencia(itens[0], true, pontasDoLote);
        }
      },
      `${ids.length} lançamento(s) classificado(s).` +
        (gruposPermanentes.length > 0
          ? ` ${gruposPermanentes.length} regra(s) permanente(s).`
          : ''),
      ids,
      concluiNoLote || semCategoria
        ? 'concluido'
        : tipo === 'transfer'
          ? 'transferencia'
          : tipo === 'income'
            ? 'receita'
            : 'categoria',
    );
    if (ignorados > 0) {
      pushToast(
        `${ignorados} regra(s) não ensinada(s): os lançamentos do mesmo estabelecimento têm pontas diferentes.`,
        'warning',
      );
    }
    setSelTriagem([]);
    setLotePermanenteTriagem(false);
    setLoteOrigemTriagem('');
    setLoteDestinoTriagem('');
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
   * FATORES DISTINTOS das selecionadas para CATEGORIA (§45) — mesma régua do lote da Triagem:
   * UMA regra por estabelecimento/pessoa/descrição. A categoria escolhida vale para todas.
   */
  const fatoresCategoria = useMemo(
    () => fatoresDaSelecao(categoriaSelecionadas, fatorDaRegra),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [categoria, selCategoria],
  );
  const fatoresValidosCategoria = useMemo(
    () => fatoresCategoria.filter(({ fator }) => !validarChaveDaRegra(fator.name)),
    [fatoresCategoria],
  );
  const erroDaChave = fatoresCategoria
    .map(({ fator }) => validarChaveDaRegra(fator.name))
    .find((erro) => Boolean(erro));
  const podePermanenteEmLote = fatoresValidosCategoria.length > 0;
  /** Os fatores que virariam regra (lista pronta para o rótulo e para o lote). */
  const fatoresVisiveisCategoria = fatoresValidosCategoria.map(({ fator }) => fator);
  const fatorUnico = fatoresVisiveisCategoria.length === 1 ? fatoresVisiveisCategoria[0] : undefined;

  /** Alcance da palavra comum — do SERVIDOR (§45): quantos lançamentos a regra pegaria. */
  useEffect(() => {
    if (!(lotePermanente && fatorUnico && podePermanenteEmLote)) {
      setAlcanceLote(null);
      return;
    }
    let ativo = true;
    fetchRulePreview(currentWorkspace.id, fatorUnico.name, 'both')
      .then((alcance) => {
        if (ativo) setAlcanceLote(alcance);
      })
      .catch(() => {});
    return () => {
      ativo = false;
    };
  }, [lotePermanente, fatorUnico, podePermanenteEmLote, currentWorkspace.id]);

  /** CATEGORIA em lote: aplica a categoria (e as regras permanentes, se marcado). */
  const aplicarCategoriaLote = () => {
    if (!loteCategoria) return;
    const ids = categoriaSelecionadas.map((t) => t.id);
    if (ids.length === 0) return;
    const permanentes = lotePermanente && podePermanenteEmLote ? fatoresVisiveisCategoria : [];
    executarLote(
      async () => {
        await comAtividade('conciliacao-em-lote', `Categorizando ${ids.length} lançamento(s)`, () =>
          conciliarEmLoteRequest({
            action: 'category',
            transactionIds: ids,
            params: { categoryId: loteCategoria },
          }),
        );
        for (const fator of permanentes) {
          try {
            await addCategoryRule({
              kind: fator.kind,
              pattern: textoDaChave(fator.name),
              categoryId: loteCategoria,
              type: 'both',
              counterpartyId: fator.id,
              applyNow: true,
            });
          } catch (falha) {
            pushToast(
              `Categorizado, mas a regra permanente de "${fator.name}" falhou: ${falha instanceof Error ? falha.message : String(falha)}`,
              'warning',
            );
          }
        }
      },
      `${ids.length} lançamento(s) categorizado(s).` +
        (permanentes.length > 0 ? ` ${permanentes.length} regra(s) permanente(s).` : ''),
      ids,
      'concluido',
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
      ids,
      'categoria',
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
      ids,
      'concluido',
    );
    setSelTransferencia([]);
    setLoteOrigem('');
    setLoteDestino('');
  };

  // 🎨 [INÍCIO: PÁGINA - RECONCILIATION - SEMANTICA NA TRANSFERENCIA]
  /**
   * Etapa TRANSFERÊNCIA (§44): marca Resgate/Aplicação para os selecionados.
   *
   * A semântica continua `type=transfer` (neutra em receita/despesa) e vai em `tags` pelo
   * `/classify` — a MESMA régua da Triagem. Com as DUAS pontas do lote o item CONCLUI na mesma
   * escrita; com uma (ou nenhuma), ele segue na etapa para a outra ponta ser escolhida.
   */
  const aplicarTransferenciaSemanticaLote = (kind: TransferKind) => {
    const ids = transferenciaSelecionadas.map((t) => t.id);
    if (ids.length === 0) return;
    const conclui = Boolean(loteOrigem && loteDestino);
    executarLote(
      () =>
        comAtividade('conciliacao-em-lote', `Marcando ${ids.length} transferência(s)`, () =>
          conciliarEmLoteRequest({
            action: 'classify',
            transactionIds: ids,
            params: {
              type: 'transfer',
              transferKind: kind,
              ...(loteOrigem ? { origemId: loteOrigem } : {}),
              ...(loteDestino ? { destinoId: loteDestino } : {}),
            },
          }),
        ),
      kind === 'resgate'
        ? `${ids.length} transferência(s) marcada(s) como resgate.`
        : `${ids.length} transferência(s) marcada(s) como aplicação.`,
      ids,
      conclui ? 'concluido' : 'transferencia',
    );
    setSelTransferencia([]);
    setLoteOrigem('');
    setLoteDestino('');
  };
  // 🎨 [FIM: PÁGINA - RECONCILIATION - SEMANTICA NA TRANSFERENCIA]
  // 🎨 [FIM: PÁGINA - RECONCILIATION - ACOES EM LOTE]

  const limparFiltros = () => {
    setFiltros(FILTROS_VAZIOS);
    setEtapaFiltro('todas');
    setOrdem('recentes');
  };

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
        {carregando && estado === 'pronto' && (
          <span className="text-xs text-gray-500 dark:text-gray-400 flex items-center gap-1" role="status">
            <Icon name="refresh" size={12} className="animate-spin" /> Atualizando…
          </span>
        )}
        <span className="text-xs text-gray-500 dark:text-gray-400 hidden sm:inline">Importar extrato:</span>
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

      {/* 🎨 [INÍCIO: PÁGINA - RECONCILIATION - FILTROS] */}
      <DataListPanel
        metrics={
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
        }
        filters={
          <ListFilterBar
            summary={
              <>
                {totalNaFila} lançamento(s) na fila
                {filtrosLigados && totalGeral > totalNaFila
                  ? ` • ${totalNaFila} de ${totalGeral}`
                  : ''}
                {filtrosNaTela > 0 ? ` • ${filtrosNaTela} filtro(s) ativo(s)` : ''}
              </>
            }
            tabs={{
              options: opcoesDaEtapa,
              value: etapaFiltro,
              onChange: setEtapaFiltro,
              ariaLabel: 'Filtrar por etapa',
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
                    <option key={a.id} value={a.id}>{a.name}</option>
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
      <Card className={`p-5 ${cardDaTriagemVisivel ? '' : 'hidden'}`}>
        <div className={classeDoBloco('triagem')}>
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-semibold text-gray-900 dark:text-white">{tituloComContagem('triagem')}</h3>
            <p className="text-sm text-gray-500 dark:text-gray-400">{DESCRICAO_DA_ETAPA.triagem}</p>
          </div>
          <SelecaoDoBloco
            ids={triagem.map((t) => t.id)}
            selecionadas={selTriagem}
            selecionar={setSelTriagem}
            acao="classificar"
          />
        </div>

        {triagemSelecionadas.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 p-3 mb-4 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50">
            <span className="text-sm font-medium text-gray-700 dark:text-gray-200">
              Ações para {triagemSelecionadas.length} selecionado(s):
            </span>
            <Button size="sm" disabled={ocupado === 'lote'} onClick={() => aplicarTriagemLote('income')}>
              <Icon name="check" size={14} /> É receita
            </Button>
            <Button size="sm" disabled={ocupado === 'lote'} onClick={() => aplicarTriagemLote('transfer')}>
              <Icon name="check" size={14} /> É transferência
            </Button>
            <Button size="sm" variant="secondary" disabled={ocupado === 'lote'} onClick={() => aplicarTriagemLote('transfer', false, 'resgate')}>
              <Icon name="trendingUp" size={14} /> Resgate (lote)
            </Button>
            <Button size="sm" variant="secondary" disabled={ocupado === 'lote'} onClick={() => aplicarTriagemLote('transfer', false, 'aplicacao')}>
              <Icon name="trendingDown" size={14} /> Aplicação (lote)
            </Button>
            <select
              value={loteOrigemTriagem}
              onChange={(e) => setLoteOrigemTriagem(e.target.value)}
              className={CLASSE_SELECT}
              aria-label="Origem do lote"
            >
              <option value="">Origem (sai)...</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
            <select
              value={loteDestinoTriagem}
              onChange={(e) => setLoteDestinoTriagem(e.target.value)}
              className={CLASSE_SELECT}
              aria-label="Destino do lote"
            >
              <option value="">Destino (entra)...</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
            <label
              className={`flex items-center gap-1.5 text-xs whitespace-nowrap px-2 py-1 rounded-lg border ${
                podePermanenteTriagem
                  ? 'border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300'
                  : 'border-gray-100 dark:border-gray-700 text-gray-300 dark:text-gray-600'
              }`}
              title={
                fatoresValidosTriagem.length === 0
                  ? erroDaChaveTriagem ?? 'Sem contraparte/descrição para regra'
                  : erroDaChaveTriagem
                    ? `${fatoresValidosTriagem.length} regra(s) — ${erroDaChaveTriagem}`
                    : `Criar ${fatoresValidosTriagem.length} regra(s) permanente(s) — uma por estabelecimento/pessoa/descrição`
              }
            >
              <input
                type="checkbox"
                checked={lotePermanenteTriagem}
                disabled={!podePermanenteTriagem}
                onChange={(e) => setLotePermanenteTriagem(e.target.checked)}
                className="w-3.5 h-3.5 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-50"
              />
              Tornar permanente
              {rotuloDosFatores(fatoresValidosTriagem.map(({ fator }) => fator))}
            </label>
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
          transferencia.length > 0 && etapaFiltro !== 'triagem' ? (
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Nada novo a triar — as transferências abaixo aguardam as pontas.
            </p>
          ) : filtrosLigados ? (
            <EmptyState
              icon="filter"
              title="Nenhum lançamento com os filtros"
              description="Ajuste ou limpe os filtros para ver a fila."
            />
          ) : (
            <EmptyState
              icon={possibleCount > 0 ? 'badgeCheck' : 'upload'}
              title={possibleCount > 0 ? 'Nada novo a triar' : 'Tudo triado'}
              description="Importe um extrato (OFX / CSV / PDF / Excel) ou sincronize um provedor para começar."
            />
          )
        ) : (
          <ul className="space-y-2">
            <AnimatePresence initial={false}>
              {triagem.map((t) => {
                const fatorT = fatorDaRegra(t);
                const erroT = fatorT ? validarChaveDaRegra(fatorT.name) : undefined;
                const podeT = Boolean(fatorT) && !erroT;
                return (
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
                      title="Selecionar para resolver em lote"
                      className="w-4 h-4 rounded border-gray-400 text-indigo-600 focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                    />
                      <span className="text-sm text-gray-900 dark:text-white truncate">
                        {formatDate(t.date)} • {t.description}
                      </span>
                    </label>
                    <span className={`text-sm font-semibold whitespace-nowrap ${classeDoValor(t)}`}>
                      {textoDoValor(t, formatCurrency)}
                    </span>
                  </div>
                  <EtiquetasDoItem item={t} conta={contaConhecida(t)} />
                  <div className="flex flex-wrap items-center gap-2">
                    <Button size="sm" disabled={ocupado === t.id} onClick={() => triar(t, 'income')}>
                      É receita
                    </Button>
                    <Button
                      size="sm"
                      disabled={ocupado === t.id}
                      onClick={() => setPontasAbertas((p) => ({ ...p, [t.id]: !p[t.id] }))}
                    >
                      É transferência
                    </Button>
                    <Button size="sm" variant="secondary" disabled={ocupado === t.id} onClick={() => triarSemantica(t, 'resgate', Boolean(permanentesTriagem[t.id]))}>
                      <Icon name="trendingUp" size={14} /> Resgate (este)
                    </Button>
                    <Button size="sm" variant="secondary" disabled={ocupado === t.id} onClick={() => triarSemantica(t, 'aplicacao', Boolean(permanentesTriagem[t.id]))}>
                      <Icon name="trendingDown" size={14} /> Aplicação (este)
                    </Button>
                    <label
                      className={`flex items-center gap-1.5 text-xs whitespace-nowrap px-2 py-1 rounded-lg border ${
                        podeT
                          ? 'border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300'
                          : 'border-gray-100 dark:border-gray-700 text-gray-300 dark:text-gray-600'
                      }`}
                      title={
                        fatorT
                          ? erroT ?? `Criar regra permanente de transferência (${ROTULO_DO_FATOR[fatorT.kind]}: ${fatorT.name})`
                          : 'Sem contraparte/descrição para regra'
                      }
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(permanentesTriagem[t.id])}
                        disabled={!podeT}
                        onChange={(e) =>
                          setPermanentesTriagem((p) => ({ ...p, [t.id]: e.target.checked }))
                        }
                        className="w-3.5 h-3.5 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-50"
                      />
                      Tornar permanente
                    </label>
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
                  {pontasAbertas[t.id] && (
                    <div className="flex flex-wrap items-center gap-2 pl-6">
                      <select
                        value={origemPorItem[t.id] ?? (t.type === 'income' ? '' : t.accountId ?? '')}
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
                        value={
                          destinoPorItem[t.id] ??
                          (t.type === 'income' ? t.accountId ?? '' : t.toAccountId ?? '')
                        }
                        onChange={(e) => setDestinoPorItem((p) => ({ ...p, [t.id]: e.target.value }))}
                        className={CLASSE_SELECT}
                        aria-label={`Destino de ${t.description}`}
                      >
                        <option value="">Destino...</option>
                        {accounts.map((a) => (
                          <option key={a.id} value={a.id}>{a.name}</option>
                        ))}
                      </select>
                      <Button
                        size="sm"
                        disabled={ocupado === t.id || !pontasCompletas(t, pontasDoItem(t))}
                        onClick={() => conciliarNaTriagem(t)}
                      >
                        <Icon name="check" size={14} /> Conciliar (1 passo)
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={ocupado === t.id}
                        onClick={() => {
                          setPontasAbertas((p) => ({ ...p, [t.id]: false }));
                          triar(t, 'transfer', false, Boolean(permanentesTriagem[t.id]));
                        }}
                      >
                        Só marcar transferência
                      </Button>
                    </div>
                  )}
                </motion.li>
                );
              })}
            </AnimatePresence>
          </ul>
        )}
        </div>

        <div
          className={`${etapaFiltro === 'transferencia' ? '' : 'mt-5 border-t border-gray-200 dark:border-gray-700 pt-5'} ${classeDoBloco('transferencia')}`}
        >
          {/* 🎨 [INÍCIO: PÁGINA - RECONCILIATION - BLOCO TRANSFERENCIA] */}
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-semibold text-gray-900 dark:text-white">{tituloComContagem('transferencia')}</h3>
            <p className="text-sm text-gray-500 dark:text-gray-400">{DESCRICAO_DA_ETAPA.transferencia}</p>
          </div>
          <SelecaoDoBloco
            ids={transferencia.map((t) => t.id)}
            selecionadas={selTransferencia}
            selecionar={setSelTransferencia}
            acao="definir as pontas"
          />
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
            <Button
              size="sm"
              variant="secondary"
              disabled={ocupado === 'lote'}
              onClick={() => aplicarTransferenciaSemanticaLote('resgate')}
            >
              <Icon name="trendingUp" size={14} /> Resgate (lote)
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={ocupado === 'lote'}
              onClick={() => aplicarTransferenciaSemanticaLote('aplicacao')}
            >
              <Icon name="trendingDown" size={14} /> Aplicação (lote)
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSelTransferencia([])}>Limpar seleção</Button>
          </div>
        )}

        {transferencia.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-gray-400">
            {filtrosLigados
              ? 'Nenhuma transferência com os filtros aplicados.'
              : 'Nenhuma transferência aguardando as pontas.'}
          </p>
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
                        title="Selecionar para resolver em lote"
                        className="w-4 h-4 rounded border-gray-400 text-indigo-600 focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                      />
                      <span className="text-sm text-gray-900 dark:text-white truncate">
                        {formatDate(t.date)} • {t.description}
                      </span>
                    </label>
                    <span className={`text-sm font-semibold whitespace-nowrap ${classeDoValor(t)}`}>
                      {textoDoValor(t, formatCurrency)}
                    </span>
                  </div>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {t.motivo === 'ORIGEM_INEXISTENTE'
                      ? 'A conta de origem não existe mais — escolha a conta correta.'
                      : t.motivo === 'SEM_ORIGEM'
                        ? 'Falta a conta de origem — escolha de onde o dinheiro saiu.'
                        : 'Falta a conta de destino — escolha para onde o dinheiro foi.'}
                  </p>
                  {(t.tags ?? []).some((tag) => tag === 'resgate' || tag === 'aplicacao') && (
                    <p className="text-xs font-medium text-indigo-600 dark:text-indigo-300">
                      {(t.tags ?? []).includes('resgate')
                        ? 'Resgate: escolha a conta do outro lado (conta corrente ↔ investimento/pote).'
                        : 'Aplicação: escolha a conta do outro lado (conta corrente ↔ investimento/pote).'}
                    </p>
                  )}
                  <EtiquetasDoItem item={t} conta={contaConhecida(t)} />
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
                      onClick={() => triarSemantica(t, 'resgate', false, pontasDoItem(t))}
                    >
                      <Icon name="trendingUp" size={14} /> Resgate (este)
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={ocupado === t.id}
                      onClick={() => triarSemantica(t, 'aplicacao', false, pontasDoItem(t))}
                    >
                      <Icon name="trendingDown" size={14} /> Aplicação (este)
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
          {/* 🎨 [FIM: PÁGINA - RECONCILIATION - BLOCO TRANSFERENCIA] */}
        </div>
      </Card>
      {/* 🎨 [FIM: PÁGINA - RECONCILIATION - BLOCO TRIAGEM] */}

      {/* 🎨 [INÍCIO: PÁGINA - RECONCILIATION - BLOCO RECEITA] */}
      <Card className={`p-5 ${classeDoBloco('receita')}`}>
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-semibold text-gray-900 dark:text-white">{tituloComContagem('receita')}</h3>
            <p className="text-sm text-gray-500 dark:text-gray-400">{DESCRICAO_DA_ETAPA.receita}</p>
          </div>
          <SelecaoDoBloco
            ids={receita.map((t) => t.id)}
            selecionadas={selReceita}
            selecionar={setSelReceita}
            acao="definir a conta"
          />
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
          <p className="text-sm text-gray-500 dark:text-gray-400">
            {filtrosLigados
              ? 'Nenhuma receita com os filtros aplicados.'
              : 'Nenhuma receita aguardando conta.'}
          </p>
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
                        title="Selecionar para resolver em lote"
                        className="w-4 h-4 rounded border-gray-400 text-indigo-600 focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                      />
                      <span className="text-sm text-gray-900 dark:text-white truncate">
                        {formatDate(t.date)} • {t.description}
                      </span>
                    </label>
                    <span className={`text-sm font-semibold whitespace-nowrap ${classeDoValor(t)}`}>
                      {textoDoValor(t, formatCurrency)}
                    </span>
                  </div>
                  <EtiquetasDoItem item={t} conta={contaConhecida(t)} />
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



      {/* 🎨 [INÍCIO: PÁGINA - RECONCILIATION - BLOCO CATEGORIA] */}
      <Card className={`p-5 ${classeDoBloco('categoria')}`}>
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-semibold text-gray-900 dark:text-white">{tituloComContagem('categoria')}</h3>
            <p className="text-sm text-gray-500 dark:text-gray-400">{DESCRICAO_DA_ETAPA.categoria}</p>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
              Marque “Tornar permanente” ANTES de escolher a categoria para ensinar a regra às próximas importações.
            </p>
          </div>
          <SelecaoDoBloco
            ids={categoria.map((t) => t.id)}
            selecionadas={selCategoria}
            selecionar={setSelCategoria}
            acao="categorizar"
          />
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
              title={
                fatoresVisiveisCategoria.length === 0
                  ? erroDaChave ?? 'Sem contraparte/descrição para regra'
                  : erroDaChave
                    ? `${fatoresVisiveisCategoria.length} regra(s) — ${erroDaChave}`
                    : `Criar ${fatoresVisiveisCategoria.length} regra(s) permanente(s) — uma por estabelecimento/pessoa/descrição`
              }
            >
              <input
                type="checkbox"
                checked={lotePermanente}
                disabled={!podePermanenteEmLote}
                onChange={(e) => setLotePermanente(e.target.checked)}
                className="w-3.5 h-3.5 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-50"
              />
              Tornar permanente
              {rotuloDosFatores(fatoresVisiveisCategoria)}
            </label>
            {fatoresVisiveisCategoria.some((fator) => ehRotuloEstrutural(fator.name)) && (
              <span className="text-xs text-amber-700 dark:text-amber-300">
                {fatorUnico
                  ? `“${fatorUnico.name}” é o nome de um meio de pagamento: vai pegar lançamentos de origens diferentes (${alcanceLote?.total ?? 0} já existente(s)).`
                  : 'Alguns nomes são de meio de pagamento: a regra deles vai pegar lançamentos de origens diferentes.'}
              </span>
            )}
            <Button size="sm" variant="ghost" onClick={() => setSelCategoria([])}>Limpar seleção</Button>
          </div>
        )}

        {categoria.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-gray-400">
            {filtrosLigados
              ? 'Nenhum lançamento com os filtros aplicados.'
              : 'Nenhum lançamento aguardando categoria.'}
          </p>
        ) : (
          <ul className="space-y-2">
            <AnimatePresence initial={false}>
              {categoria.map((t) => {
                const fator = fatorDaRegra(t);
                const erroDoFator = fator ? validarChaveDaRegra(fator.name) : undefined;
                const permanentePossivel = Boolean(fator) && !erroDoFator;
                return (
                  <motion.li
                    key={t.id}
                    layout
                    initial={{ opacity: 0, y: -8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96 }}
                    className="flex flex-wrap items-center gap-3 px-3 py-2 rounded-inner border border-gray-200 dark:border-gray-700"
                  >
                    <label
                      className="flex items-center gap-2 cursor-pointer select-none"
                      title="Selecionar para resolver em lote"
                    >
                      <input
                        type="checkbox"
                        checked={selCategoria.includes(t.id)}
                        onChange={() => alternar(selCategoria, setSelCategoria, t.id)}
                        aria-label={`Selecionar ${t.description}`}
                        className="w-4 h-4 rounded border-gray-400 text-indigo-600 focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                      />
                      <span className="text-sm text-gray-500 whitespace-nowrap">{formatDate(t.date)}</span>
                    </label>
                    <span className="text-sm text-gray-900 dark:text-white min-w-0 flex-1 truncate">
                      {t.description}
                    </span>
                    <span className="text-xs text-gray-400 hidden sm:inline">{nomeDaConta(t.accountId)}</span>
                    <span className={`text-sm font-medium whitespace-nowrap ${classeDoValor(t)}`}>
                      {textoDoValor(t, formatCurrency)}
                    </span>
                    <label
                      className={`flex items-center gap-1.5 text-xs whitespace-nowrap px-2 py-1 rounded-lg border ${
                        permanentePossivel
                          ? 'border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300'
                          : 'border-gray-100 dark:border-gray-700 text-gray-300 dark:text-gray-600'
                      }`}
                      title={
                        fator
                          ? erroDoFator ?? `Criar regra permanente (${ROTULO_DO_FATOR[fator.kind]}: ${fator.name})`
                          : 'Sem contraparte/descrição para regra'
                      }
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(permanentes[t.id])}
                        disabled={!permanentePossivel}
                        onChange={(e) => setPermanentes((p) => ({ ...p, [t.id]: e.target.checked }))}
                        className="w-3.5 h-3.5 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-50"
                      />
                      Tornar permanente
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
        <Card className={`p-5 ${classeDoBloco('concluido')}`}>
          <div className="mb-4">
            <h3 className="font-semibold text-gray-900 dark:text-white">
              {tituloComContagem('concluido')}
            </h3>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              {DESCRICAO_DA_ETAPA.concluido}
              {fila?.diasConcluidos
                ? ` Mostrando os últimos ${fila.diasConcluidos} dias.`
                : ''}
            </p>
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
                  <span className={`text-sm font-medium whitespace-nowrap ${classeDoValor(t)}`}>
                    {textoDoValor(t, formatCurrency)}
                  </span>
                </motion.li>
              ))}
            </AnimatePresence>
          </motion.ul>
        </Card>
      )}

      {filtrosLigados && concluidos.length === 0 && (countsTotais?.concluido ?? 0) > 0 && (
        <Card className={`p-5 ${classeDoBloco('concluido')}`}>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Nenhum concluído com os filtros aplicados.
          </p>
        </Card>
      )}
      {/* 🎨 [FIM: PÁGINA - RECONCILIATION - BLOCO CONCLUIDOS] */}
        </>
      )}

      {importFormat && (
        <ImportFileModal
          isOpen
          onClose={() => {
            setImportFormat(null);
            void carregar();
          }}
          format={importFormat}
          destinoPadrao="account"
        />
      )}
    </div>
  );
};

// 🎨 [FIM: PÁGINA - RECONCILIATION]




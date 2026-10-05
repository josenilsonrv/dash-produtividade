// 🎨 [INÍCIO: PÁGINA - TRANSACTIONS]
import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { useConsultaFatiada } from '../services/queries.ts';
import { useEmVista } from '../hooks/useEmVista.ts';
import { Button } from '../components/ui/Button.tsx';
import { Card } from '../components/ui/Card.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { ConfirmDialog } from '../components/ui/ConfirmDialog.tsx';
import { Spinner } from '../components/ui/Spinner.tsx';
import { ItemActionsMenu } from '../components/ui/ItemActionsMenu.tsx';
import { StatusBadge } from '../components/ui/StatusBadge.tsx';
import { PageMetrics } from '../components/layout/PageMetrics.tsx';
import { TransactionFormModal } from '../components/forms/TransactionFormModal.tsx';
import { Icon, resolveIcon } from '../lib/icons.tsx';
import { ehRotuloEstrutural, fatorPreferencial, ROTULO_DO_FATOR, textoDaChave, validarChaveDaRegra } from '../lib/categorizer.ts';
import { estadoDaPaginacao } from '../lib/listaPaginada.ts';
import { formatMonthLabel } from '../lib/format.ts';
import { fetchRulePreview } from '../services/categoryRules.ts';
import type { AlcanceDaRegra } from '../lib/categorizer.ts';
import { estaSemCategoria, isImported, mudancaEmLote, sourceLabel } from '../lib/transactionSource.ts';
import { classificacaoNoCiclo } from '../lib/installments.ts';
import { STATUS_LABEL } from '../lib/financeRules.ts';
import { useWorkspaceConfig } from '../hooks/useWorkspaceConfig.ts';
import type { Transaction } from '../types/index.ts';

/**
 * Tamanho do LOTE da tabela: quantos lançamentos vêm por vez do servidor (`?limit=`).
 *
 * O resto entra pela ROLAGEM (a sentinela no fim da lista, §6) e a contagem fica sempre à vista.
 * Antes a tabela desenhava SEMPRE só os 20 primeiros (`slice(0, 20)`): o cabeçalho dizia "137
 * transações encontradas" e as outras 117 não existiam em lugar nenhum — corte fixo que mentia
 * sobre o que havia.
 */
const LIMITE_VISIVEL = 20;

/**
 * Valor SENTINELA do filtro de categoria para "Não categorizadas" (§64): lançamentos de fora sem
 * categoria (ou que entraram no chute final "primeira do tipo") — a fatia que o usuário abre para
 * VERIFICAR e ensinar uma REGRA PERMANENTE (§45). Não é um id de categoria real.
 */
const SEM_CATEGORIA = '__sem_categoria__';

/**
 * Resumo do conjunto FILTRADO (§66): os VALORES por tipo e por categoria, agregados no SERVIDOR
 * (`GET /api/transactions/summary`) — a tela é paginada, então não dá para somar a fatia visível.
 */
interface ResumoTela {
  byType: Record<string, number>;
  byCategory: Record<string, number>;
  total: number;
}

export const TransactionsPage: React.FC = () => {
  const { categories, accounts, cards, cardStatementPayments, currentWorkspace, formatCurrency, formatDate, deleteTransaction, deleteTransactions, updateTransaction, addCategoryRule, pushToast } = useApp();
  const [filter, setFilter] = useState({ type: '', category: '', account: '', status: '', search: '', origin: '', month: '' });
  const [editing, setEditing] = useState<Transaction | null>(null);
  // 🎨 [INÍCIO: PÁGINA - TRANSACTIONS - ESTADO DA JANELA]
  /*
   * O cadastro da seção vive na JANELA (`TransactionFormModal`) — o MESMO formulário cria e edita,
   * como no "+" global do menu inferior (`MainLayout`). `modalOpen` abre/fecha e `editing` decide
   * entre criar e editar. (Antes o formulário ficava AO LADO, no painel da tela.)
   */
  const [modalOpen, setModalOpen] = useState(false);
  // 🎨 [FIM: PÁGINA - TRANSACTIONS - ESTADO DA JANELA]
  const [toDelete, setToDelete] = useState<Transaction | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  /*
   * EXCLUSÃO EM LOTE: a seleção passa por uma CONFIRMAÇÃO e a operação roda no SERVIDOR numa única
   * requisição (`deleteTransactions`). `excluindo` trava o botão e mostra "Excluindo…" enquanto o
   * lote é processado — antes era um `forEach` sem nenhum acompanhamento.
   */
  const [confirmarExclusao, setConfirmarExclusao] = useState(false);
  const [excluindo, setExcluindo] = useState(false);
  const [limite, setLimite] = useState(LIMITE_VISIVEL);
  const [bulkCategory, setBulkCategory] = useState('');
  const [bulkStatus, setBulkStatus] = useState<Transaction['status'] | ''>('');
  const [bulkPermanente, setBulkPermanente] = useState(false);
  /*
   * Padronização de vocabulário (§48): na Empresa **não existe despesa** — a saída é CUSTO.
   * O rótulo sai da configuração do ambiente, a mesma fonte das telas de Custos/Receitas.
   */
  const despesaLabel = useWorkspaceConfig().expenses.title;

  /*
   * Contexto do CARTÃO (§C-status): a COMPRA herda a situação da FATURA do ciclo dela — a linha de
   * cartão mostra "Pendente"/"Paga" conforme o ciclo foi pago, sem reescrever o `status` que veio do
   * provedor (§50/§D1=A). Depende só de `cards` + `cardStatementPayments`.
   */
  const contextoCartao = useMemo(
    () => ({ cards, payments: cardStatementPayments }),
    [cards, cardStatementPayments],
  );

  // 🎨 [INÍCIO: PÁGINA - TRANSACTIONS - FILTRO DE MES]
  /*
   * Filtro de MÊS/ANO: as opções vêm de `GET /api/transactions/months` (endpoint leve, só `YYYY-MM`)
   * e o mês escolhido vira o intervalo `from`/`to` resolvido NO SERVIDOR — o MESMO par entra na lista
   * e na contagem, para as duas falarem do mesmo conjunto. "Todos os meses" (valor vazio) é o
   * padrão: nada muda até a pessoa escolher um mês.
   *
   * O filtro é comparado como TEXTO (`date` é `String(10)` no formato `YYYY-MM-DD`), então `-31`
   * fecha qualquer mês — inclusive fevereiro — e nenhum lançamento fica de fora por causa da data.
   */
  const { dados: mesesServidor } = useConsultaFatiada<string[]>('transactions/months');
  const months = mesesServidor ?? [];
  const intervaloDoMes = useMemo(
    () => (filter.month ? { from: `${filter.month}-01`, to: `${filter.month}-31` } : {}),
    [filter.month],
  );
  // 🎨 [FIM: PÁGINA - TRANSACTIONS - FILTRO DE MES]

  /*
   * FATIA paginada (T3 / `services/queries.ts`): a lista vem do SERVIDOR, JÁ FILTRADA (tipo,
   * categoria, conta — origem OU destino —, situação, busca, origem e MÊS) e LIMITADA; a ROLAGEM cresce
   * o `limit`. O total vem de `GET /api/transactions/count`, com os MESMOS filtros — e, quando ele
   * falha, a paginação segue pelo LOTE INCOMPLETO (`lib/listaPaginada.ts`), em vez de fingir que
   * acabou. Assim a tela não baixa o histórico inteiro só para listar.
   */
  // 🎨 [INÍCIO: PÁGINA - TRANSACTIONS - FATIA PAGINADA]
  // Filtros BASE da tela (§66): a lista, a contagem e os VALORES por categoria/tipo usam os MESMOS
  // (a lista acrescenta só o `limit`). Uma régua só — os três falam do mesmo conjunto.
  const filtrosBase = useMemo(
    () => ({
      type: filter.type || undefined,
      categoryId: filter.category && filter.category !== SEM_CATEGORIA ? filter.category : undefined,
      semCategoria: filter.category === SEM_CATEGORIA ? true : undefined,
      accountId: filter.account || undefined,
      status: filter.status || undefined,
      search: filter.search.trim() || undefined,
      imported: filter.origin === 'imported' ? true : undefined,
      ...intervaloDoMes,
    }),
    [filter, intervaloDoMes],
  );
  const filtrosDaConsulta = useMemo(() => ({ ...filtrosBase, limit: limite }), [filtrosBase, limite]);
  const { dados, carregando: carregandoLista } = useConsultaFatiada<Transaction[]>('transactions', filtrosDaConsulta);
  const filteredTransactions = dados ?? [];

  const { dados: contagem, carregando: contandoTotal, erro: erroDaContagem } = useConsultaFatiada<{ total: number }>('transactions/count', filtrosBase);

  // §66: as MESMAS fatias filtradas, agora AGREGADAS — os valores por tipo e por categoria que a
  // tela mostra SEMPRE (mesmo zerados), atualizados por cada filtro. Espelho de Despesas/Receitas.
  const { dados: resumoTela } = useConsultaFatiada<ResumoTela>('transactions/summary', filtrosBase);
  const totaisPorTipo = useMemo(() => {
    const byType = resumoTela?.byType ?? {};
    return {
      income: byType.income ?? 0,
      expense: byType.expense ?? 0,
      transfer: byType.transfer ?? 0,
    };
  }, [resumoTela]);
  const categoriasComValor = useMemo(() => {
    const byCat = resumoTela?.byCategory ?? {};
    // TODAS as categorias aparecem (valor 0 quando não há lançamento) — o quadro é estável.
    const itens = categories.map((c) => ({
      id: c.id,
      name: c.name,
      color: c.color,
      value: byCat[c.id] ?? 0,
    }));
    if (byCat[''] !== undefined) {
      // §64: o balde "sem categoria" (o que o app deixou para o usuário ensinar uma regra).
      itens.push({ id: '', name: 'Não categorizada', color: '#9ca3af', value: byCat[''] });
    }
    return itens.sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
  }, [categories, resumoTela]);
  /*
   * `total` NÃO pode cair para "o que já está na tela" quando a contagem falha: era assim que a
   * lista travava nos 20 do primeiro lote, sem "Mostrar mais" e sem rolagem (caso real: um backend
   * desatualizado respondendo 404 em `/transactions/count`). A decisão vive em `lib/listaPaginada.ts`.
   */
  const visiveis = filteredTransactions;
  const {
    podeCarregarMais,
    texto: textoDaPaginacao,
    aviso: avisoDaContagem,
    resumo: resumoDaLista,
  } = estadoDaPaginacao({
    total: contagem?.total ?? null,
    quantidade: visiveis.length,
    limite,
    contando: contandoTotal,
    erro: erroDaContagem,
  });
  // 🎨 [FIM: PÁGINA - TRANSACTIONS - FATIA PAGINADA]

  /*
   * O lote cresce de `LIMITE_VISIVEL` em `LIMITE_VISIVEL` (`limit` no servidor). Trocar qualquer
   * filtro (ou a busca) volta ao primeiro lote — senão a pessoa procuraria um lançamento numa lista
   * "esticada" por um filtro anterior.
   */
  useEffect(() => { setLimite(LIMITE_VISIVEL); }, [filter]);

  /*
   * SCROLL INFINITO (§6 — rolagem como GATILHO): a "sentinela" no fim da lista carrega o próximo
   * lote quando entra na viewport (`useEmVista` com `once:false`) — é o ÚNICO caminho de "ver mais"
   * (a lista não tem botão). A rolagem só decide QUANDO pedir mais — nunca "resolve" agregado.
   */
  // 🎨 [INÍCIO: PÁGINA - TRANSACTIONS - SCROLL INFINITO]
  const { ref: sentinelaRef, emVista } = useEmVista<HTMLDivElement>({ once: false, rootMargin: '200px' });
  useEffect(() => {
    if (!emVista || carregandoLista) return;
    // Quem decide é a PAGINAÇÃO (`podeCarregarMais`), não o total: sem contagem, o fim da lista só
    // se prova com um lote incompleto — e até lá a rolagem continua pedindo.
    if (!podeCarregarMais) return;
    setLimite((valor) => valor + LIMITE_VISIVEL);
  }, [emVista, carregandoLista, podeCarregarMais, filteredTransactions.length]);
  // 🎨 [FIM: PÁGINA - TRANSACTIONS - SCROLL INFINITO]

  /** Abre o cadastro em JANELA (criar ou editar). */
  const openNew = () => {
    setEditing(null);
    setModalOpen(true);
  };
  const openEdit = (t: Transaction) => {
    setEditing(t);
    setModalOpen(true);
  };

  const toggleSelected = (id: string) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const allSelected = filteredTransactions.length > 0 && selected.length === filteredTransactions.length;

  const toggleAll = () =>
    setSelected(allSelected ? [] : filteredTransactions.map((t) => t.id));

  /**
   * Fator comum às selecionadas (§45): só dá para "tornar permanente" quando TODAS
   * apontam para o mesmo estabelecimento/pessoa/instituição — senão a regra pegaria
   * coisas diferentes.
   */
  const fatorComum = useMemo(() => {
    const selecionadas = filteredTransactions.filter((t) => selected.includes(t.id));
    if (selecionadas.length === 0) return undefined;
    const fatores = selecionadas.map((t) => fatorPreferencial(t.counterparties));
    const primeiro = fatores[0];
    if (!primeiro) return undefined;
    const mesmo = fatores.every((f) => f && f.kind === primeiro.kind && f.name === primeiro.name);
    return mesmo ? primeiro : undefined;
  }, [filteredTransactions, selected]);

  /**
   * A MESMA validação do modal (`validarChaveDaRegra`): antes, a seleção em lote não passava
   * por nenhuma checagem — dava para criar uma regra que o servidor recusaria (ou uma frase
   * longa que nunca casaria).
   */
  const erroDaChaveEmLote = fatorComum ? validarChaveDaRegra(fatorComum.name) : undefined;
  const podeTornarPermanenteEmLote = Boolean(fatorComum) && !erroDaChaveEmLote;
  /**
   * Alcance da palavra comum — do SERVIDOR (§45): a tela NÃO varre a coleção inteira de
   * `transactions` para contar o que a regra pegaria (`GET /api/categoryRules/preview`).
   */
  // 🎨 [INÍCIO: PÁGINA - TRANSACTIONS - ALCANCE EM LOTE DO SERVIDOR]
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
  // 🎨 [FIM: PÁGINA - TRANSACTIONS - ALCANCE EM LOTE DO SERVIDOR]

  /** Alvos selecionados, já resolvidos para lançamentos (o estado guarda só os ids). */
  const alvosSelecionados = (): Transaction[] =>
    filteredTransactions.filter((t) => selected.includes(t.id));

  const applyBulkCategory = () => {
    if (!bulkCategory) return;
    // `mudancaEmLote` preserva os FATOS de cada alvo (§50): o lote não é um caminho paralelo
    // de edição — o que é do usuário muda, o resto (valor/data/tipo/conta) segue intocado.
    mudancaEmLote(alvosSelecionados(), { categoryId: bulkCategory }).forEach(updateTransaction);

    if (bulkPermanente && fatorComum && podeTornarPermanenteEmLote) {
      void addCategoryRule({
        kind: fatorComum.kind,
        pattern: textoDaChave(fatorComum.name),
        categoryId: bulkCategory,
        type: 'both',
        counterpartyId: fatorComum.id,
        applyNow: true,
      })
        .then((resultado) =>
          pushToast(
            resultado.applied > 0
              ? `Regra criada: ${resultado.applied} lançamento(s) reclassificado(s)${
                  (resultado.ignored ?? 0) > 0
                    ? ` · ${resultado.ignored} ignorado(s) porque você já editou`
                    : ''
                }.`
              : 'Categorização permanente criada.',
            'success',
          ),
        )
        .catch((falha) => pushToast(falha instanceof Error ? falha.message : String(falha), 'error'));
    }

    setSelected([]);
    setBulkCategory('');
    setBulkPermanente(false);
  };

  /**
   * Situação em LOTE: corrigir "pendente → pago" (ou o inverso) é decisão do usuário (§50) e o
   * lote passa pelo MESMO `mudancaEmLote` — valor, data, tipo e conta de cada alvo seguem
   * intocados, como no modal.
   */
  const applyBulkStatus = () => {
    if (!bulkStatus) return;
    mudancaEmLote(alvosSelecionados(), { status: bulkStatus }).forEach(updateTransaction);
    setSelected([]);
    setBulkStatus('');
  };

  /**
   * Exclusão em LOTE no SERVIDOR: UMA requisição remove todas as selecionadas, reverte o efeito de
   * cada linha e re-baseia os saldos UMA vez. Antes era `selected.forEach(deleteTransaction)` — N
   * requisições, N re-bases e N toasts, sem nenhum acompanhamento (a demora relatada).
   */
  const deleteSelected = async () => {
    setConfirmarExclusao(false);
    if (selected.length === 0) return;
    setExcluindo(true);
    try {
      await deleteTransactions([...selected]);
      setSelected([]);
    } finally {
      setExcluindo(false);
    }
  };

  const inputClass =
    'px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-indigo-500 outline-none';

  return (
    <div className="space-y-6">
      {/* 🎨 [INÍCIO: PÁGINA - TRANSACTIONS - CABECALHO] */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Transações</h1>
          <p className="text-gray-500 dark:text-gray-400">
            {resumoDaLista}{filter.month ? ` · ${formatMonthLabel(filter.month)}` : ''}
          </p>
        </div>
        {/*
         * Cadastro no cabeçalho, na mesma string de classe do botão das outras seções: abre a
         * JANELA. A tela deixou de ter o formulário AO LADO (voltou a ser modal).
         */}
        <Button size="sm" className="w-full sm:w-auto" onClick={openNew}>
          <Icon name="add" size={16} /> Nova Transação
        </Button>
      </div>
      {/* 🎨 [FIM: PÁGINA - TRANSACTIONS - CABECALHO] */}

      {/* Filters */}
      <Card className="p-4">
        {/*
          A grade acomoda os 7 controles: 4 por linha no laptop e todos numa linha no monitor
          grande (`xl:grid-cols-7`) — nenhum select espremido.
        */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-3">
          <select
            value={filter.month}
            onChange={(e) => setFilter({ ...filter, month: e.target.value })}
            className={inputClass}
            aria-label="Filtrar por mês"
          >
            <option value="">Todos os meses</option>
            {months.map((m) => (
              <option key={m} value={m}>{formatMonthLabel(m)}</option>
            ))}
          </select>
          <input type="text" placeholder="Buscar..." value={filter.search} onChange={(e) => setFilter({ ...filter, search: e.target.value })} className={`${inputClass} order-first sm:order-none`} aria-label="Buscar em todas as colunas" />
          <select value={filter.type} onChange={(e) => setFilter({ ...filter, type: e.target.value })} className={inputClass}>
            <option value="">Todos os tipos</option>
            <option value="income">Receitas</option>
            <option value="expense">{despesaLabel}</option>
            <option value="transfer">Transferências</option>
          </select>
          <select value={filter.category} onChange={(e) => setFilter({ ...filter, category: e.target.value })} className={inputClass}>
            <option value="">Todas categorias</option>
            {/* §64: fatia para VERIFICAR e ensinar uma REGRA — vem antes da lista de categorias. */}
            <option value={SEM_CATEGORIA}>Não categorizadas (a verificar)</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select value={filter.account} onChange={(e) => setFilter({ ...filter, account: e.target.value })} className={inputClass}>
            <option value="">Todas contas</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <select value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value })} className={inputClass}>
            <option value="">Todos status</option>
            <option value="paid">{STATUS_LABEL.paid}</option>
            <option value="pending">{STATUS_LABEL.pending}</option>
            <option value="overdue">{STATUS_LABEL.overdue}</option>
          </select>
          <select value={filter.origin} onChange={(e) => setFilter({ ...filter, origin: e.target.value })} className={inputClass}>
            <option value="">Todas as origens</option>
            <option value="imported">Importadas</option>
          </select>
        </div>
      </Card>

      {/* 🎨 [INÍCIO: PÁGINA - TRANSACTIONS - VALORES POR TIPO E CATEGORIA] */}
      {/* §66: SEMPRE mostra os valores de TODOS os tipos e categorias do conjunto FILTRADO (mesma
          régua da lista e da contagem) — espelho de Despesas/Receitas. Muda com cada filtro. */}
      <Card className="p-4">
        <PageMetrics
          items={[
            { label: 'Receitas', value: formatCurrency(totaisPorTipo.income), tone: 'positive' },
            { label: despesaLabel, value: formatCurrency(totaisPorTipo.expense), tone: 'negative' },
            { label: 'Transferências', value: formatCurrency(totaisPorTipo.transfer) },
            {
              label: 'Resultado',
              value: formatCurrency(totaisPorTipo.income - totaisPorTipo.expense),
              tone: totaisPorTipo.income - totaisPorTipo.expense >= 0 ? 'positive' : 'negative',
            },
          ]}
        />
        <div className="mt-4">
          <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-200 mb-2">Por categoria</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-2">
            {categoriasComValor.map((item) => (
              <div key={item.id || 'sem-categoria'} className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                    style={{ backgroundColor: item.color ?? '#9ca3af' }}
                  />
                  <span className="text-sm text-gray-700 dark:text-gray-200 truncate">{item.name}</span>
                </div>
                <span className="text-sm font-semibold text-gray-900 dark:text-white whitespace-nowrap tabular-nums">
                  {formatCurrency(item.value)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </Card>
      {/* 🎨 [FIM: PÁGINA - TRANSACTIONS - VALORES POR TIPO E CATEGORIA] */}

      {selected.length > 0 && (
        <Card className="p-4">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm font-medium text-gray-700 dark:text-gray-200">
              {selected.length} selecionada(s)
            </span>
            <select value={bulkCategory} onChange={(e) => setBulkCategory(e.target.value)} className={inputClass}>
              <option value="">Definir categoria...</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <Button size="sm" onClick={applyBulkCategory} disabled={!bulkCategory}>
              <Icon name="check" size={14} /> Aplicar categoria
            </Button>
            <select
              value={bulkStatus}
              onChange={(e) => setBulkStatus(e.target.value as Transaction['status'] | '')}
              className={inputClass}
              title="Situação do lançamento (pago, pendente, atrasado, cancelado)"
            >
              <option value="">Definir situação...</option>
              <option value="paid">{STATUS_LABEL.paid}</option>
              <option value="pending">{STATUS_LABEL.pending}</option>
              <option value="overdue">{STATUS_LABEL.overdue}</option>
              <option value="cancelled">{STATUS_LABEL.cancelled}</option>
            </select>
            <Button size="sm" onClick={applyBulkStatus} disabled={!bulkStatus}>
              <Icon name="check" size={14} /> Aplicar situação
            </Button>
            <label
              className={`flex items-center gap-2 text-xs ${podeTornarPermanenteEmLote ? 'text-gray-600 dark:text-gray-300' : 'text-gray-400 dark:text-gray-500'}`}
              title={
                fatorComum
                  ? erroDaChaveEmLote
                  : 'Selecione lançamentos do mesmo estabelecimento/pessoa'
              }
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
            {/*
              Mesmo critério do modal (§45): a escolha da palavra é do usuário. Aqui avisamos
              quando ela é o nome de um MEIO DE PAGAMENTO — a regra tende a alcançar lançamentos
              de contrapartes diferentes — e mostramos o alcance antes de aplicar.
            */}
            {fatorComum && ehRotuloEstrutural(fatorComum.name) && !erroDaChaveEmLote && (
              <span className="text-xs text-amber-700 dark:text-amber-300">
                “{fatorComum.name}” é o nome de um meio de pagamento: vai pegar lançamentos de
                origens diferentes ({alcanceEmLote?.total ?? 0} lançamento(s) já existente(s)).
              </span>
            )}
            <Button
              size="sm"
              variant="danger"
              onClick={() => setConfirmarExclusao(true)}
              disabled={selected.length === 0 || excluindo}
            >
              {excluindo ? <Spinner size={14} /> : <Icon name="trash" size={14} />}
              {excluindo ? 'Excluindo…' : 'Excluir selecionadas'}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSelected([])}>Limpar seleção</Button>
          </div>
        </Card>
      )}

      {/* Transactions Table */}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50 dark:bg-gray-700/50">
              <tr>
                <th className="w-10 px-4 py-3">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={toggleAll}
                    aria-label="Selecionar todas"
                    className="w-4 h-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                  />
                </th>
                <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">Data</th>
                <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">Descrição</th>
                <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase hidden sm:table-cell">Categoria</th>
                <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase hidden md:table-cell">Conta</th>
                <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase hidden lg:table-cell">Status</th>
                <th className="text-right px-4 py-3 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">Valor</th>
                <th className="text-right px-4 py-3 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
              {visiveis.map((t) => {
                const cat = categories.find((c) => c.id === t.categoryId);
                // Transferência de um lado só (§47): sem origem, a conta exibida é o destino.
                const acc = accounts.find((a) => a.id === t.accountId)
                  ?? accounts.find((a) => a.id === t.toAccountId);
                return (
                  <tr key={t.id} className="hover:bg-gray-50 dark:hover:bg-gray-700/30 transition-colors">
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        checked={selected.includes(t.id)}
                        onChange={() => toggleSelected(t.id)}
                        aria-label={`Selecionar ${t.description}`}
                        className="w-4 h-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                      />
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-600 dark:text-gray-300">{formatDate(t.date)}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span className="text-gray-400"><Icon name={resolveIcon(cat?.icon || 'wallet')} size={18} /></span>
                        <div>
                          <p className="text-sm font-medium text-gray-900 dark:text-white">{t.description}</p>
                          <div className="flex flex-wrap items-center gap-1 mt-0.5">
                            {/* Rótulo da ORIGEM (§46): dá a trilha sem depender da tag. */}
                            {isImported(t) && (
                              <span className="px-1.5 py-0.5 text-xs bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-300 rounded">
                                {sourceLabel(t.source)}
                              </span>
                            )}
                            {t.tags.filter((tag) => tag !== 'importado').map((tag) => (
                              <span key={tag} className="px-1.5 py-0.5 text-xs bg-gray-100 dark:bg-gray-700 text-gray-500 rounded">{tag}</span>
                            ))}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 hidden sm:table-cell">{estaSemCategoria(t) ? 'Não categorizada' : cat?.name ?? '-'}</td>
                    <td className="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 hidden md:table-cell">{acc?.name || '-'}</td>
                    <td className="px-4 py-3 hidden lg:table-cell">
                      <StatusBadge status={classificacaoNoCiclo(t, contextoCartao)} />
                    </td>
                    <td className={`px-4 py-3 text-sm font-semibold text-right ${t.type === 'income' ? 'text-green-600' : t.type === 'transfer' ? 'text-blue-600' : 'text-red-500'}`}>
                      {t.type === 'income' ? '+' : t.type === 'transfer' ? <Icon name="switch" size={14} className="inline -mt-0.5" /> : '-'} {formatCurrency(t.amount)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <ItemActionsMenu
                        onEdit={() => openEdit(t)}
                        onDelete={() => setToDelete(t)}
                        itemLabel="lançamento"
                        expandOnHover
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {/* 🎨 [INÍCIO: PÁGINA - TRANSACTIONS - LEGENDA DA PAGINACAO] */}
        {/*
          SEM botão: o próximo lote entra pela ROLAGEM (a sentinela logo abaixo). A legenda fica
          porque uma lista que cresce sozinha precisa dizer quantos são — e avisar quando o total
          não pôde ser contado, em vez de esconder isso.
        */}
        {(podeCarregarMais || avisoDaContagem) && (
          <div className="space-y-1 px-4 py-3 border-t border-gray-100 dark:border-gray-700">
            {podeCarregarMais && (
              <p className="text-xs text-gray-400 dark:text-gray-500">{textoDaPaginacao}</p>
            )}
            {avisoDaContagem && (
              <p className="text-xs text-amber-700 dark:text-amber-300">{avisoDaContagem}</p>
            )}
          </div>
        )}
        {/* 🎨 [FIM: PÁGINA - TRANSACTIONS - LEGENDA DA PAGINACAO] */}
        {/* Sentinela do scroll infinito: ao entrar na viewport, pede o próximo lote (§6). */}
        <div ref={sentinelaRef} aria-hidden className="h-px w-full" />
        {visiveis.length === 0 && (
          <EmptyState
            icon="switch"
            title="Nenhuma transação encontrada"
            description="Ajuste os filtros ou registre uma nova transação."
            action={<Button onClick={openNew}><Icon name="add" size={16} /> Adicionar transação</Button>}
          />
        )}
      </Card>

      {/* 🎨 [INÍCIO: PÁGINA - TRANSACTIONS - JANELA DO CADASTRO] */}
      {/* O MESMO formulário cria e edita (`editing`); a tela apenas abre/fecha a janela. */}
      <TransactionFormModal isOpen={modalOpen} onClose={() => setModalOpen(false)} editing={editing} />
      {/* 🎨 [FIM: PÁGINA - TRANSACTIONS - JANELA DO CADASTRO] */}

      <ConfirmDialog
        isOpen={!!toDelete}
        title="Excluir transação"
        message={toDelete ? `Excluir "${toDelete.description}"? Esta ação não pode ser desfeita.` : ''}
        confirmLabel="Excluir"
        onConfirm={() => { if (toDelete) deleteTransaction(toDelete.id); }}
        onClose={() => setToDelete(null)}
      />

      {/* Confirmação do LOTE: o servidor remove tudo numa operação e re-baseia os saldos UMA vez. */}
      <ConfirmDialog
        isOpen={confirmarExclusao}
        title="Excluir lançamentos"
        message={`Excluir ${selected.length} lançamento(s) selecionado(s)? Esta ação não pode ser desfeita.`}
        confirmLabel="Excluir"
        onConfirm={() => { void deleteSelected(); }}
        onClose={() => setConfirmarExclusao(false)}
      />
    </div>
  );
};
// 🎨 [FIM: PÁGINA - TRANSACTIONS]

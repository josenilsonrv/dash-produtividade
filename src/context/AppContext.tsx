// 🔄 [INÍCIO: CONTEXTO - APPCONTEXT]
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { aoCarregarRecurso, aoHidratar, db, hydrateDb } from '../services/db.ts';
import { api } from '../services/api.ts';
import { load, save } from '../services/storage.ts';
import { comAtividade, tentarAteAcordar } from '../services/collection.ts';
import type { Collection, Identifiable } from '../services/collection.ts';
import { generateId } from '../lib/id.ts';
import { escolherWorkspace } from '../lib/workspace.ts';
import { formatCurrency, formatDate, todayISO } from '../lib/format.ts';
import { deleteStatementPayment, payStatement } from '../services/statements.ts';
import { bulkDeleteTransactionsRequest } from '../services/transactions.ts';
import {
  anteciparParcelas as anteciparParcelasApi,
  cancelarParcelas as cancelarParcelasApi,
  criarParcelamento as criarParcelamentoApi,
  editarParcelas as editarParcelasApi,
} from '../services/installments.ts';
import type { CriarParcelamentoInput } from '../services/installments.ts';
import {
  aguardarImportacao,
  confirmPossibleItemRequest,
  dismissPossibleItemRequest,
  importTransactionsRequest,
  uploadImportRequest,
  undoImportJob,
} from '../services/imports.ts';
import {
  detalheDaFalhaDeImportacao,
  mensagemDaFalhaDeImportacao,
} from '../lib/importMessages.ts';
import type { ImportBatchItem, ImportJobStatusResposta } from '../types/index.ts';
import { createCategoryRule, removeCategoryRule, updateCategoryRule } from '../services/categoryRules.ts';
import {
  PRECISA_CATEGORIA,
  PRECISA_CONTA,
  decidirLancamentoDeEstoque,
} from '../lib/inventoryLaunch.ts';
import {
  CHAVE_ESTOQUE,
  CHAVE_FOLHA,
  CHAVE_SALDO_INICIAL,
  DEFINICAO_ESTOQUE,
  DEFINICAO_FOLHA,
  DEFINICAO_SALDO_INICIAL,
  categoriaDeSistema,
  novaCategoriaDeSistema,
} from '../lib/systemCategories.ts';
import { chaveDaFolha, detalheDoCusto, lancamentoDaFolha } from '../lib/payrollFlow.ts';
import { categoriaSaldoInicial, lancamentoDeSaldoInicial } from '../lib/openingBalance.ts';
import { contaPadrao } from '../services/settings.ts';
import { reprocessarRequest } from '../services/maintenance.ts';
import { criarMovimentacaoDeMeta, excluirMovimentacaoDeMeta } from '../services/goalMovements.ts';
import {
  excluirMovimentacaoDePatrimonio,
  registrarMovimentacaoDePatrimonio,
} from '../services/patrimonyMovements.ts';
import { assinarMudanca, conectarTempoReal } from '../services/realtime.ts';
import { definirWorkspaceDaConsulta, invalidarFatia } from '../services/queries.ts';
import { ToastProvider, useToast } from './ToastContext.tsx';
import type {
  Account, AppContextType, Budget, Category, Client, CostCenter, CreditCard, Employee, Goal, GoalMovementInput, ImportJob,
  InventoryMovement, InventoryProduct, Investment, LancamentoDeEstoqueResult, GerarFolhaInput, GerarFolhaResult, ReprocessarInput, ReprocessarResult,
  Notification, PatrimonyItem, ProLabore, ProfitDistribution, Receivable, RecurrenceRule, SaldoInicialInput,
  MovimentacaoDePatrimonioInput, MovimentacaoDePatrimonioSalva, TaxProfile, ThemeMode, Transaction, Workspace,
} from '../types/index.ts';

const THEME_KEY = 'fincontrol-theme';

/**
 * Id do último workspace escolhido.
 *
 * Chave do espelho local (`src/services/storage.ts`). O que vale de verdade é a lista do
 * servidor; isto aqui só preserva a escolha entre recarregamentos.
 */
const WORKSPACE_KEY = 'currentWorkspaceId';

/** Hook interno: mantém em React state uma coleção persistida no backend. */
// 🔄 [INÍCIO: APPCONTEXT - USE COLLECTION]
function useCollection<T extends Identifiable>(
  collection: Collection<T>,
  opcoes: { fatiado?: boolean } = {},
) {
  const { fatiado = false } = opcoes;
  const [items, setItems] = useState<T[]>(() => collection.all());

  /**
   * Reflete o cache local na hora e, em seguida, recarrega do servidor.
   * O `sync()` espera as escritas em voo, o que evita ler um estado desatualizado
   * logo depois de criar/editar um registro.
   *
   * FATIADO (§5 — hoje só `transactions`): a coleção NÃO é recarregada inteira. `refresh()` só
   * INVALIDA as fatias/agregações do recurso (`invalidarFatia`, que alcança também as SÉRIES do
   * gráfico e o resumo do Dashboard); as telas releem a JANELA delas. É o que tira o
   * `transactions.sync()` (coleção inteira) do caminho da escrita, da sincronização e do tempo real.
   */
  const refresh = useCallback(async () => {
    if (fatiado) {
      invalidarFatia(collection.resource);
      return;
    }
    setItems(collection.all());
    await collection.sync();
    setItems(collection.all());
  }, [collection, fatiado]);

  const create = useCallback((item: T) => { const created = collection.create(item); void refresh(); return created; }, [collection, refresh]);
  const update = useCallback((id: string, changes: Partial<T>) => { collection.update(id, changes); void refresh(); }, [collection, refresh]);
  const remove = useCallback((id: string) => { collection.remove(id); void refresh(); }, [collection, refresh]);

  /**
   * TEMPO REAL: esta coleção se inscreve pelo próprio nome de recurso e recarrega quando o
   * backend avisa que ele mudou — escrita em outra aba, webhook do Mercado Pago, sincronização
   * do Open Finance. A inscrição é por coleção, então o aviso não recarrega o app inteiro.
   */
  useEffect(
    () => assinarMudanca(collection.resource, () => { void refresh(); }),
    [collection.resource, refresh],
  );

  /*
   * BOOT NÃO-BLOQUEANTE: o hook monta com o cache local; quando a hidratação do boot termina, ele
   * RE-LÊ o cache (que já reflete o servidor). Sem isto, a tela ficaria com o estado antigo até um
   * novo sync — era o motivo de o `AppProvider` segurar a árvore inteira até hidratar.
   */
  useEffect(() => aoHidratar(() => setItems(collection.all())), [collection]);

  /*
   * T3 (recurso sob demanda): quando o recurso DESTA coleção termina de carregar (`garantirRecursos`
   * ao abrir a tela, ou a carga ociosa do boot), a tela re-lê o cache — SEM disparar um novo sync
   * (diferente do canal de tempo real, que recarrega). Sem isto, uma coleção lida sob demanda só
   * apareceria no próximo render por outro motivo.
   */
  useEffect(
    () => aoCarregarRecurso(collection.resource, () => setItems(collection.all())),
    [collection],
  );

  /*
   * IDENTIDADE ESTÁVEL (Fase 1 de performance): o objeto retornado é MEMORIZADO.
   * Sem isto, ele ganhava identidade nova em TODA renderização do `AppProviderInner` e as
   * dependências do `useMemo` do `value` (que citam estas coleções) mudavam sempre — o `value`
   * recomputava a cada render e a ÁRVORE INTEIRA re-renderizava (até ao exibir um toast, trocar
   * o tema ou qualquer estado local), mesmo sem dado novo.
   */
  return useMemo(() => ({ items, create, update, remove, refresh }), [items, create, update, remove, refresh]);
}

const AppContext = createContext<AppContextType>({} as AppContextType);

export const useApp = (): AppContextType => useContext(AppContext);
// 🔄 [FIM: APPCONTEXT - USE COLLECTION]

// 🔄 [INÍCIO: APPCONTEXT - ITENS DO WORKSPACE]
/**
 * Filtra uma coleção pelo workspace corrente e MEMORIZA o resultado (Fase 1 de performance).
 *
 * Sem isto, cada `.filter(workspaceId)` rodava de novo a cada recomputação do `value` — inclusive
 * sobre `transactions` (a coleção de maior volume) quando OUTRA coleção qualquer mudava. Com o
 * memo por coleção, só a coleção que mudou recalcula a fatia dela.
 */
function useItensDoWorkspace<T extends { workspaceId?: string }>(items: T[], workspaceId: string): T[] {
  return useMemo(() => items.filter((item) => item.workspaceId === workspaceId), [items, workspaceId]);
}
// 🔄 [FIM: APPCONTEXT - ITENS DO WORKSPACE]

/**
 * Bootstrap do app: hidrata os dados do backend ANTES de montar a árvore.
 *
 * Como `collection.all()` é síncrono, hidratar primeiro garante que os hooks
 * `useCollection` já inicializem com os dados do servidor. Se o backend estiver
 * indisponível, o app abre com o último estado salvo no localStorage.
 *
 * O `ToastProvider` envolve a árvore para que avisar o usuário (toast) NÃO re-renderize os
 * consumidores de dados — o estado do toast saiu daqui (Fase 1 de performance).
 */
// 🔄 [INÍCIO: APPCONTEXT - APP PROVIDER]
export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  /*
   * BOOT NÃO-BLOQUEANTE: a UI monta JÁ e as coleções chegam em segundo plano. Cada `useCollection`
   * inicia com o cache local (localStorage) e é avisado por `aoHidratar` quando o servidor responde
   * — assim o F5 responde na hora, em vez de esperar as 28 sincronizações antes de pintar a tela.
   *
   * Em SSR não há efeito: o smoke (`import.meta.env.SSR`) renderiza direto com o cache, como sempre.
   */
  useEffect(() => {
    void hydrateDb();
  }, []);

  return (
    <ToastProvider>
      <AppProviderInner>{children}</AppProviderInner>
    </ToastProvider>
  );
};

const AppProviderInner: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'violet') return saved;
    return 'light';
  });
  // O workspace sai da lista do servidor — nunca de um id fixo no código. Sem nenhum
  // workspace (ainda), fica vazio: melhor uma tela sem dados do que gravar num id alheio.
  const [currentWorkspace, setCurrentWorkspaceState] = useState<Workspace>(
    () => escolherWorkspace(db.workspaces.all(), load<string>(WORKSPACE_KEY, ''))
      ?? { id: '', name: '', type: 'personal' },
  );
  // O toast agora vive em `ToastContext` (Fase 1 de performance): aqui só consumimos o `pushToast`.
  const { pushToast } = useToast();

  /**
   * Troca o workspace atual e guarda a escolha no localStorage.
   *
   * Persistir é o que evita, no próximo carregamento, voltar a um workspace que não existe
   * mais (ou que nunca foi nosso): toda escrita leva `workspaceId` e o backend recusa com
   * 403 quando ele não pertence ao usuário.
   */
  const setCurrentWorkspace = useCallback((workspace: Workspace) => {
    setCurrentWorkspaceState(workspace);
    if (workspace.id) save(WORKSPACE_KEY, workspace.id);
  }, []);

  /*
   * FATIA POR WORKSPACE: a camada de consulta fatiada (`services/queries.ts`) usa o workspace
   * corrente como parte da CHAVE de cada fatia. Trocar de workspace zera o cache — o que estava em
   * memória era do workspace anterior e não pode vazar para a tela nova.
   */
  useEffect(() => {
    definirWorkspaceDaConsulta(currentWorkspace.id);
  }, [currentWorkspace.id]);

  const workspaces = useCollection(db.workspaces);
  const accounts = useCollection(db.accounts);
  const cards = useCollection(db.cards);
  const cardStatementPayments = useCollection(db.cardStatementPayments);
  const recurrenceRules = useCollection(db.recurrenceRules);
  const patrimonyItems = useCollection(db.patrimonyItems);
  const employees = useCollection(db.employees);
  const proLaboreList = useCollection(db.proLaboreList);
  const inventoryProducts = useCollection(db.inventoryProducts);
  const inventoryMovements = useCollection(db.inventoryMovements);
  const profitDistributions = useCollection(db.profitDistributions);
  const taxProfiles = useCollection(db.taxProfiles);
  const categories = useCollection(db.categories);
  const categoryKeywords = useCollection(db.categoryKeywords);
  const categoryRules = useCollection(db.categoryRules);
  const costCenters = useCollection(db.costCenters);
  const transactions = useCollection(db.transactions, { fatiado: true });
  const budgets = useCollection(db.budgets);
  const goals = useCollection(db.goals);
  const goalMovements = useCollection(db.goalMovements);
  const investments = useCollection(db.investments);
  const notifications = useCollection(db.notifications);
  const clients = useCollection(db.clients);
  const receivables = useCollection(db.receivables);
  const importJobs = useCollection(db.importJobs);

  /*
   * FATIAS POR WORKSPACE — MEMORIZADAS (Fase 1 de performance).
   *
   * Cada coleção filtrada pelo workspace corrente vira um `useMemo` PRÓPRIO: só recalcula quando a
   * coleção dela ou o workspace mudam. Antes, todos esses `.filter` rodavam de novo a cada
   * recomputação do `value` (inclusive sobre `transactions`, a maior coleção) — o custo se somava em
   * cada escrita, toast ou troca de tema.
   */
  const transacoesDoWorkspace = useItensDoWorkspace(transactions.items, currentWorkspace.id);
  const contasDoWorkspace = useItensDoWorkspace(accounts.items, currentWorkspace.id);
  const cartoesDoWorkspace = useItensDoWorkspace(cards.items, currentWorkspace.id);
  const pagamentosDeFaturaDoWorkspace = useItensDoWorkspace(cardStatementPayments.items, currentWorkspace.id);
  const regrasDeRecorrenciaDoWorkspace = useItensDoWorkspace(recurrenceRules.items, currentWorkspace.id);
  const itensDePatrimonioDoWorkspace = useItensDoWorkspace(patrimonyItems.items, currentWorkspace.id);
  const colaboradoresDoWorkspace = useItensDoWorkspace(employees.items, currentWorkspace.id);
  const proLaboreDoWorkspace = useItensDoWorkspace(proLaboreList.items, currentWorkspace.id);
  const produtosDeEstoqueDoWorkspace = useItensDoWorkspace(inventoryProducts.items, currentWorkspace.id);
  const movimentosDeEstoqueDoWorkspace = useItensDoWorkspace(inventoryMovements.items, currentWorkspace.id);
  const distribuicoesDeLucroDoWorkspace = useItensDoWorkspace(profitDistributions.items, currentWorkspace.id);
  const centrosDeCustoDoWorkspace = useItensDoWorkspace(costCenters.items, currentWorkspace.id);
  const orcamentosDoWorkspace = useItensDoWorkspace(budgets.items, currentWorkspace.id);
  const metasDoWorkspace = useItensDoWorkspace(goals.items, currentWorkspace.id);
  const movimentosDeMetaDoWorkspace = useItensDoWorkspace(goalMovements.items, currentWorkspace.id);
  const investimentosDoWorkspace = useItensDoWorkspace(investments.items, currentWorkspace.id);
  const clientesDoWorkspace = useItensDoWorkspace(clients.items, currentWorkspace.id);
  const recebiveisDoWorkspace = useItensDoWorkspace(receivables.items, currentWorkspace.id);
  const lotesDeImportacaoDoWorkspace = useItensDoWorkspace(importJobs.items, currentWorkspace.id);
  const perfilTributarioDoWorkspace = useMemo(
    () => taxProfiles.items.find((profile) => profile.workspaceId === currentWorkspace.id) ?? null,
    [taxProfiles.items, currentWorkspace.id],
  );

  const resolvedTheme: 'light' | 'dark' = theme === 'light' ? 'light' : 'dark';

  /**
   * Recarrega nas TELAS o que uma sincronização externa alterou (Open Finance, Mercado Pago).
   *
   * `refreshAfterSync` (services/db.ts) atualiza o **cache** das coleções; as páginas leem o
   * **estado** dos hooks `useCollection`. Sem este passo, a sincronização gravava 41
   * lançamentos no banco, o modal dizia "41 novos lançamentos" — e a lista na tela continuava
   * vazia até recarregar a página. O `importJobs` entra aqui porque o lote também aparece no
   * Histórico de Importações.
   */
  const refreshAfterSync = useCallback(async () => {
    await Promise.all([
      accounts.refresh(),
      cards.refresh(),
      importJobs.refresh(),
    ]);
    // §5 (virada): `transactions` NÃO recarrega a coleção — só invalida as fatias/agregações, que
    // alcançam as SÉRIES do gráfico e o resumo do Dashboard; as telas releem a JANELA delas.
    invalidarFatia('transactions');
  }, [accounts.refresh, cards.refresh, importJobs.refresh]);

  /**
   * Canal de TEMPO REAL (WebSocket): o backend avisa QUAIS recursos mudaram e cada coleção
   * inscrita recarrega pela API (veja `useCollection`). Nenhum dado financeiro vem pelo
   * WebSocket; ele é só um gatilho, então a leitura continua autorizada por rota.
   */
  useEffect(() => conectarTempoReal(), []);

  /*
   * Adota um workspace REAL vindo do servidor.
   *
   * O estado não pode ficar preso a um id fixo (`w1`): se ele não existir (banco sem seed)
   * ou não for do usuário, todas as escritas tentam gravar num workspace alheio e a API
   * responde 403 — era o "Workspace nao pertence ao usuario." ao conectar no Open Finance.
   * A lista do servidor manda; a preferência salva só decide dentro dela.
   */
  useEffect(() => {
    const escolhido = escolherWorkspace(workspaces.items, load<string>(WORKSPACE_KEY, ''));
    if (!escolhido || escolhido.id === currentWorkspace.id) return;
    setCurrentWorkspaceState(escolhido);
    save(WORKSPACE_KEY, escolhido.id);
  }, [workspaces.items, currentWorkspace.id]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', resolvedTheme === 'dark');
    document.documentElement.classList.toggle('theme-violet', theme === 'violet');
    localStorage.setItem(THEME_KEY, theme);
  }, [theme, resolvedTheme]);

  const setTheme = useCallback((next: ThemeMode) => setThemeState(next), []);

  // 🔄 [INÍCIO: APPCONTEXT - ESCRITA DE LANCAMENTO]
  /*
   * O SALDO não é calculado aqui (§F1 — fonte única).
   *
   * Antes esta camada aplicava o efeito do lançamento no saldo da conta (`adjustAccount` +
   * `applyEffect`) e a coleção ENFILEIRAVA um `PUT /api/accounts/{id}` com `balance`: DOIS
   * escritores do mesmo número e um cliente desatualizado sobrescrevia o saldo do servidor.
   * Agora quem calcula e persiste é `domain/balances.py` — ao escrever, recarregamos as contas
   * (`accounts.refresh()`) e a tela exibe o número que o SERVIDOR devolveu, sem conta paralela.
   */

  const addTransaction = useCallback((t: Transaction, message = 'Transação adicionada com sucesso!') => {
    /*
     * §53: o NOME ORIGINAL nasce aqui, no ponto ÚNICO de escrita local — paridade com o backend
     * (`POST /api/transactions`). Em lançamento importado é a legenda do provedor/arquivo; no
     * digitado à mão, o próprio título. Depois disso não muda mais.
     */
    const comNomeOriginal: Transaction = {
      ...t,
      originalDescription: t.originalDescription ?? t.description ?? '',
      // §M9/D3: categoria presente é DECISÃO. `manual`/`system` vêm declarados pelo produtor; sem
      // rótulo, o fallback é `manual` — espelho da trava do backend (`lancamentos.criar`).
      categorySource: t.categoryId && !t.categorySource ? 'manual' : t.categorySource,
    };
    transactions.create({ ...comNomeOriginal, workspaceId: currentWorkspace.id });
    // O efeito no saldo é do SERVIDOR: recarregamos as contas e exibimos o que ele devolveu.
    accounts.refresh();
    pushToast(message, 'success');
  }, [transactions, accounts, pushToast, currentWorkspace]);

  const updateTransaction = useCallback((t: Transaction) => {
    const previous = db.transactions.find(t.id);
    /*
     * §50/§53: o NOME ORIGINAL nunca é apagado, mesmo que a tela mande outro valor — e mexer no
     * título, na categoria ou nas anotações marca o lançamento como assumido pelo usuário
     * (`userEdited`), para nenhum reprocesso desfazer a escolha dele (paridade com o backend).
     */
    const nomeOriginal = previous?.originalDescription ?? previous?.description ?? t.description ?? '';
    const assumiu = previous != null && (
      previous.description !== t.description
      || previous.categoryId !== t.categoryId
      || previous.subcategoryId !== t.subcategoryId
      || previous.notes !== t.notes
    );
    const salvar: Transaction = {
      ...t,
      originalDescription: nomeOriginal,
      userEdited: previous?.userEdited || assumiu,
    };
    transactions.update(salvar.id, salvar);
    accounts.refresh();
    pushToast('Transação atualizada!', 'success');
  }, [transactions, accounts, pushToast]);

  const deleteTransaction = useCallback((id: string) => {
    transactions.remove(id);
    accounts.refresh();
    pushToast('Transação excluída.', 'info');
  }, [transactions, accounts, pushToast]);
  // 🔄 [FIM: APPCONTEXT - ESCRITA DE LANCAMENTO]

  // 🔄 [INÍCIO: APPCONTEXT - EXCLUSAO EM LOTE]
  /**
   * Exclui VÁRIOS lançamentos numa única operação NO SERVIDOR e só então atualiza a tela.
   *
   * `POST /api/transactions/bulk-delete` reverte o efeito de cada linha, remove o lastro órfão e
   * RE-BASEIA os saldos do workspace UMA vez — tudo num commit. Antes a tela chamava
   * `deleteTransaction` por alvo (N requisições, N re-bases, N toasts) e não dava acompanhamento
   * nenhum. Numa falha, nada foi alterado: devolve a lista real e avisa.
   */
  const deleteTransactions = useCallback(
    async (ids: string[]): Promise<number> => {
      if (ids.length === 0) return 0;

      try {
        const { removed, lastrosRemovidos, saldosReconciliados } = await comAtividade(
          'exclusao-em-lote',
          ids.length > 1 ? `Excluindo ${ids.length} lançamentos` : 'Excluindo o lançamento',
          () =>
            bulkDeleteTransactionsRequest({
              workspaceId: currentWorkspace.id,
              transactionIds: ids,
            }),
        );
        await Promise.all([transactions.refresh(), accounts.refresh()]);
        pushToast(
          removed > 0 ? `${removed} lançamento(s) excluído(s).` : 'Nada foi excluído.',
          'info',
        );
        // LASTRO (§61): o ajuste que ficou órfão saiu junto — avisa para não parecer que "sumiu".
        if ((lastrosRemovidos ?? 0) > 0) {
          pushToast('O ajuste de lastro que ficou órfão também foi removido.', 'info');
        }
        // RE-BASE (§F1): só avisa quando alguma conta `app` mudou de fato.
        if ((saldosReconciliados ?? 0) > 0) {
          pushToast(
            `O saldo de ${saldosReconciliados} conta(s) foi reajustado pela soma dos lançamentos.`,
            'info',
          );
        }
        return removed;
      } catch (error) {
        console.error('[FinControl] falha ao excluir lançamentos em lote:', error);
        // Nada foi alterado no servidor: devolve a lista real, em vez de "sumir" da tela.
        await transactions.refresh();
        pushToast('Não foi possível excluir os lançamentos. Nada foi alterado.', 'error');
        return 0;
      }
    },
    [transactions, accounts, currentWorkspace, pushToast],
  );
  // 🔄 [FIM: APPCONTEXT - EXCLUSAO EM LOTE]

  /**
   * Quita a fatura de um ciclo pelo SERVIDOR (§D3).
   *
   * `POST /api/statements/pay` é o ÚNICO caminho: debita a conta uma vez pelo valor em aberto,
   * grava o `CardStatementPayment` do ciclo e não mexe no `status` das compras (que é a situação
   * da compra no provedor, §D1). Antes o cliente reimplementava o pagamento via coleções e ele
   * NUNCA persistia: marcar `status='paid'` numa compra importada dá 409 e criar o pagamento via
   * coleção dá 404 (recurso DOMAIN_MANAGED). Depois do servidor, recarregamos as três coleções.
   */
  const payCardStatement = useCallback(async (input: {
    cardId: string;
    referenceMonth: string;
    amount: number;
    accountId?: string;
  }) => {
    try {
      await payStatement({
        cardId: input.cardId,
        referenceMonth: input.referenceMonth,
        amount: input.amount,
        accountId: input.accountId,
        workspaceId: currentWorkspace.id,
      });
    } catch (erro) {
      /*
       * §D4 / §10: o 409 ("A fatura deste ciclo ja foi paga.") NÃO pode ser engolido — nenhum
       * valor foi debitado de novo e o usuário precisa ver a mensagem do servidor.
       */
      pushToast(erro instanceof Error ? erro.message : 'Não foi possível pagar a fatura.', 'error');
      return;
    }

    await Promise.all([
      transactions.refresh(),
      accounts.refresh(),
      cardStatementPayments.refresh(),
    ]);
    pushToast('Fatura paga!', 'success');
  }, [transactions, accounts, cardStatementPayments, currentWorkspace, pushToast]);

  /**
   * DESFAZ o pagamento da fatura: o servidor apaga o LANCAMENTO VINCULADO (§D2), o que estorna a
   * conta pelo fluxo único, e remove o registro do ciclo — a fatura volta a ficar em aberto.
   */
  const undoCardStatementPayment = useCallback(async (paymentId: string) => {
    try {
      await deleteStatementPayment(paymentId);
    } catch (erro) {
      pushToast(
        erro instanceof Error ? erro.message : 'Não foi possível desfazer o pagamento.',
        'error',
      );
      return;
    }

    await Promise.all([
      transactions.refresh(),
      accounts.refresh(),
      cardStatementPayments.refresh(),
    ]);
    pushToast('Pagamento desfeito: a fatura voltou a ficar em aberto.', 'info');
  }, [transactions, accounts, cardStatementPayments, pushToast]);

  /**
   * CRIA um parcelamento À MÃO (§C/§M3): o SERVIDOR divide o valor e grava uma parcela por mês — o
   * MESMO tratamento da fatura importada (grupo determinístico, datas mês a mês, status por data).
   *
   * O cliente manda o lançamento base + `installments` (a QUANTIDADE) e NÃO faz conta nenhuma: a
   * divisão é do servidor (`domain/installments.dividir_em_parcelas`). Depois recarregamos
   * transações e contas (o efeito no saldo é do servidor, §F1).
   */
  const criarParcelamento = useCallback(async (input: CriarParcelamentoInput) => {
    try {
      const resultado = await criarParcelamentoApi({ ...input, workspaceId: currentWorkspace.id });
      await Promise.all([transactions.refresh(), accounts.refresh()]);
      pushToast(`Parcelamento criado: ${resultado.created} parcela(s).`, 'success');
      return resultado;
    } catch (erro) {
      pushToast(
        erro instanceof Error ? erro.message : 'Não foi possível criar o parcelamento.',
        'error',
      );
      return null;
    }
  }, [transactions, accounts, currentWorkspace, pushToast]);

  /**
   * ANTECIPA parcelas (§9/A + Modelo 1): ação de DOMÍNIO no servidor. Traz as parcelas para o
   * ciclo da quitação e quita (cartão) / realiza (sem cartão).
   *
   * O cliente NÃO pode fazer isso com `updateTransaction`: `date`/`status` de lançamento importado
   * são FATOS (§50) e o `PUT /api/transactions` responderia 409 — marcando nada como pago.
   */
  const anteciparParcelas = useCallback(async (input: {
    transactionIds: string[];
    targetMonth?: string;
    accountId?: string;
  }) => {
    try {
      const resultado = await anteciparParcelasApi({ ...input, workspaceId: currentWorkspace.id });
      await Promise.all([
        transactions.refresh(),
        accounts.refresh(),
        cardStatementPayments.refresh(),
      ]);
      pushToast(
        resultado.payments.length > 0
          ? `Parcelas antecipadas e fatura quitada (${resultado.moved} parcela(s)).`
          : `Parcelas antecipadas (${resultado.moved} parcela(s)).`,
        'success',
      );
      return resultado;
    } catch (erro) {
      pushToast(
        erro instanceof Error ? erro.message : 'Não foi possível antecipar as parcelas.',
        'error',
      );
      throw erro;
    }
  }, [transactions, accounts, cardStatementPayments, currentWorkspace, pushToast]);

  /**
   * CANCELA parcelas em aberto (§50): ação de DOMÍNIO.
   *
   * `updateTransaction` NÃO serve aqui: `status` de lançamento importado é FATO, o servidor
   * responde 409 e a tela mostraria "sucesso" até a próxima sincronização. No cartão a parcela sai
   * do ciclo (fatura/limite/passivo recalculam) e a conta não muda.
   */
  const cancelarParcelas = useCallback(async (input: { transactionIds: string[] }) => {
    try {
      const resultado = await cancelarParcelasApi({ ...input, workspaceId: currentWorkspace.id });
      await Promise.all([
        transactions.refresh(),
        accounts.refresh(),
        cardStatementPayments.refresh(),
      ]);
      pushToast(
        resultado.ignored.length > 0
          ? `${resultado.cancelled} parcela(s) cancelada(s); ${resultado.ignored.length} já quitada(s) ou cancelada(s) ficaram como estavam.`
          : `${resultado.cancelled} parcela(s) cancelada(s).`,
        'success',
      );
      return resultado;
    } catch (erro) {
      pushToast(
        erro instanceof Error ? erro.message : 'Não foi possível cancelar as parcelas.',
        'error',
      );
      throw erro;
    }
  }, [transactions, accounts, cardStatementPayments, currentWorkspace, pushToast]);

  /**
   * EDITA parcelas em aberto (descrição e/ou valor) por ação de DOMÍNIO: `amount` também é FATO
   * para lançamento importado (§50), então o `PUT` genérico recusaria.
   */
  const editarParcelas = useCallback(async (input: {
    transactionIds: string[];
    descriptionBase?: string;
    amount?: number;
  }) => {
    try {
      const resultado = await editarParcelasApi({ ...input, workspaceId: currentWorkspace.id });
      await Promise.all([
        transactions.refresh(),
        accounts.refresh(),
        cardStatementPayments.refresh(),
      ]);
      pushToast(`${resultado.edited} parcela(s) atualizada(s).`, 'success');
      return resultado;
    } catch (erro) {
      pushToast(
        erro instanceof Error ? erro.message : 'Não foi possível editar as parcelas.',
        'error',
      );
      throw erro;
    }
  }, [transactions, accounts, cardStatementPayments, currentWorkspace, pushToast]);

  /**
   * Movimentação de meta/cofrinho (§18): NÃO cria receita nem despesa.
   *
   * A gravação é do SERVIDOR (`POST /api/goals/movements`): ele atualiza o acumulado da meta e o
   * saldo da conta na MESMA transação. Antes o app escrevia pelo CRUD genérico de `goalMovements`,
   * que o backend bloqueia de propósito (regra de domínio) — e o depósito respondia com erro.
   * Depois de gravar, as três coleções são recarregadas: a verdade é a do servidor.
   */
  const addGoalMovement = useCallback((input: GoalMovementInput) => {
    if (input.amount <= 0) return;
    void (async () => {
      try {
        await criarMovimentacaoDeMeta(input);
        // A movimentacao TAMBEM gera o lancamento vinculado (§22) — o extrato precisa recarregar.
        await Promise.all([
          goals.refresh(),
          goalMovements.refresh(),
          accounts.refresh(),
          transactions.refresh(),
        ]);
        pushToast(
          input.type === 'deposit' ? 'Depósito registrado na meta!' : 'Retirada registrada na meta!',
          'success',
        );
      } catch (erro) {
        pushToast(
          erro instanceof Error ? erro.message : 'Não foi possível registrar a movimentação.',
          'error',
        );
      }
    })();
  }, [goals, goalMovements, accounts, pushToast]);

  /** Desfaz uma movimentação (correção): o servidor reverte a meta e a conta juntas. */
  const deleteGoalMovement = useCallback((id: string) => {
    void (async () => {
      try {
        await excluirMovimentacaoDeMeta(id);
        await Promise.all([
          goals.refresh(),
          goalMovements.refresh(),
          accounts.refresh(),
          transactions.refresh(),
        ]);
        pushToast('Movimentação excluída.', 'info');
      } catch (erro) {
        pushToast(
          erro instanceof Error ? erro.message : 'Não foi possível excluir a movimentação.',
          'error',
        );
      }
    })();
  }, [goals, goalMovements, accounts, pushToast]);

  /**
   * MOVIMENTAÇÃO DE PATRIMÔNIO (§22): aporte/resgate/rendimento de uma subcategoria.
   *
   * A gravação é do SERVIDOR (`POST /api/patrimony/movements`): ele mexe na subcategoria E cria o
   * lançamento vinculado na MESMA transação. Depois, as quatro coleções são recarregadas — a
   * verdade é a do servidor.
   */
  const registrarMovimentacaoPatrimonio = useCallback(
    (input: MovimentacaoDePatrimonioInput) =>
      new Promise<MovimentacaoDePatrimonioSalva>((resolve, reject) => {
        void (async () => {
          try {
            const salva = await registrarMovimentacaoDePatrimonio(input);
            await Promise.all([
              investments.refresh(),
              patrimonyItems.refresh(),
              goals.refresh(),
              accounts.refresh(),
              transactions.refresh(),
            ]);
            pushToast('Movimentação registrada!', 'success');
            resolve(salva);
          } catch (erro) {
            pushToast(
              erro instanceof Error ? erro.message : 'Não foi possível registrar a movimentação.',
              'error',
            );
            reject(erro instanceof Error ? erro : new Error(String(erro)));
          }
        })();
      }),
    [investments, patrimonyItems, goals, accounts, transactions, pushToast],
  );

  /** DESFAZ a movimentação pelo lançamento vinculado: o servidor recompõe a subcategoria. */
  const excluirMovimentacaoPatrimonio = useCallback(
    (transactionId: string) =>
      new Promise<void>((resolve, reject) => {
        void (async () => {
          try {
            await excluirMovimentacaoDePatrimonio(transactionId);
            await Promise.all([
              investments.refresh(),
              patrimonyItems.refresh(),
              goals.refresh(),
              accounts.refresh(),
              transactions.refresh(),
            ]);
            pushToast('Movimentação desfeita.', 'info');
            resolve();
          } catch (erro) {
            pushToast(
              erro instanceof Error ? erro.message : 'Não foi possível desfazer a movimentação.',
              'error',
            );
            reject(erro instanceof Error ? erro : new Error(String(erro)));
          }
        })();
      }),
    [investments, patrimonyItems, goals, accounts, transactions, pushToast],
  );

  /** Registra movimento de estoque e recalcula o saldo do produto (§35). */
  const addInventoryMovement = useCallback((input: Omit<InventoryMovement, 'id'>) => {
    const product = db.inventoryProducts.find(input.productId);
    if (!product || input.quantity < 0) return;

    const movement: InventoryMovement = { ...input, id: generateId(), workspaceId: currentWorkspace.id };
    db.inventoryMovements.create(movement);

    // Entrada soma, saída subtrai e o ajuste define o saldo final.
    const nextQuantity =
      input.type === 'in'
        ? product.quantity + input.quantity
        : input.type === 'out'
          ? product.quantity - input.quantity
          : input.quantity;

    db.inventoryProducts.update(product.id, { quantity: Math.max(nextQuantity, 0) });
    inventoryMovements.refresh();
    inventoryProducts.refresh();
    pushToast('Movimento de estoque registrado!', 'success');
  }, [inventoryMovements, inventoryProducts, currentWorkspace, pushToast]);

  /** Desfaz o movimento e reverte o saldo (ajustes não são revertidos com precisão). */
  const deleteInventoryMovement = useCallback((id: string) => {
    const movement = db.inventoryMovements.find(id);
    if (!movement) return;

    const product = db.inventoryProducts.find(movement.productId);
    if (product) {
      const reverted =
        movement.type === 'in'
          ? product.quantity - movement.quantity
          : movement.type === 'out'
            ? product.quantity + movement.quantity
            : product.quantity;
      db.inventoryProducts.update(product.id, { quantity: Math.max(reverted, 0) });
    }

    db.inventoryMovements.remove(id);
    inventoryMovements.refresh();
    inventoryProducts.refresh();
    pushToast('Movimento excluído.', 'info');
  }, [inventoryMovements, inventoryProducts, pushToast]);

  /**
   * Lança no financeiro a movimentação de estoque (§54/R2) — porte local do endpoint
   * `POST /api/transactions/from-inventory/{id}`.
   *
   * A regra vem de para onde o dinheiro foi: compra (saiu) vira custo; venda (entrou) vira
   * receita; perda/quebra/ajuste mexem só na QUANTIDADE e não geram lançamento. É idempotente
   * pela chave `estoque:<id>`; a conta padrão entra sozinha (o usuário pode trocar) e a
   * categoria de sistema "Estoque" é criada na primeira vez que faltar.
   */
  const lancarMovimentoDeEstoque = useCallback((
    movimentoId: string,
    opcoes: { accountId?: string; categoryId?: string } = {},
  ): LancamentoDeEstoqueResult => {
    const movimentacao = db.inventoryMovements.find(movimentoId);
    if (!movimentacao) return { created: false, reason: 'movimento_nao_encontrado' };

    const produto = db.inventoryProducts.find(movimentacao.productId);
    const chaves = new Set(
      db.transactions
        .all()
        .map((t) => t.externalId)
        .filter((id): id is string => Boolean(id)),
    );

    let contaId = opcoes.accountId ?? '';
    let categoriaId = opcoes.categoryId ?? '';
    const decidir = (): LancamentoDeEstoqueResult =>
      decidirLancamentoDeEstoque(
        produto,
        movimentacao,
        { workspaceId: currentWorkspace.id, accountId: contaId, categoryId: categoriaId },
        chaves,
      );

    let decisao = decidir();

    // Sem conta informada, cai na padrão do perfil (§48) — e só então segue.
    if (!decisao.created && decisao.reason === PRECISA_CONTA) {
      contaId = contaPadrao(accounts.items);
      if (!contaId) return { created: false, reason: 'sem_conta' };
      decisao = decidir();
    }

    // Sem categoria informada, usa a de sistema "Estoque" (criada na primeira vez que faltar).
    if (!decisao.created && decisao.reason === PRECISA_CATEGORIA) {
      const sistema = categoriaDeSistema(categories.items, CHAVE_ESTOQUE);
      categoriaId = sistema
        ? sistema.id
        : categories.create({ ...novaCategoriaDeSistema(DEFINICAO_ESTOQUE), id: generateId() }).id;
      decisao = decidir();
    }

    if (!decisao.created) return decisao;

    // O ponto ÚNICO de escrita local (§53/§50): aplica o efeito no saldo e carimba o nome original.
    addTransaction(decisao.transaction!);
    return decisao;
  }, [accounts.items, categories, currentWorkspace.id, addTransaction]);

  /**
   * Gera a folha da competência (§55/R3) — porte local de `POST /api/payroll/{c}/gerar`.
   *
   * Um lançamento por colaborador ATIVO do workspace atual, com o encargo do vínculo (CLT usa o
   * `payrollBurden` do perfil; MEI/autônomo/PJ = 0). Idempotente por
   * `folha:<competência>:<colaborador>`. Com `preview`, devolve o que aconteceria SEM gravar
   * (nem a categoria de sistema é criada).
   */
  const gerarFolhaDaCompetencia = useCallback((input: GerarFolhaInput): GerarFolhaResult => {
    const preview = Boolean(input.preview);
    const perfil = taxProfiles.items.find((p) => p.workspaceId === currentWorkspace.id) ?? null;
    const chaves = new Set(
      db.transactions
        .all()
        .map((t) => t.externalId)
        .filter((id): id is string => Boolean(id)),
    );

    const lancaveis = employees.items.filter((colaborador) => {
      if (colaborador.workspaceId !== currentWorkspace.id) return false;
      if (colaborador.active === false) return false;
      if (chaves.has(chaveDaFolha(input.competencia, colaborador.id))) return false;
      return detalheDoCusto(colaborador, perfil).total > 0;
    });

    const vazio: GerarFolhaResult = { quantidade: 0, total: 0, itens: [], preview };
    if (lancaveis.length === 0) return vazio;

    const conta = input.accountId || contaPadrao(accounts.items);
    if (!conta) return { ...vazio, semConta: true };

    // Categoria de sistema "Folha de pagamento": usa a existente ou cria na primeira vez.
    // Na prévia NÃO criamos — usamos a chave como referência de exibição.
    const sistema = categoriaDeSistema(categories.items, CHAVE_FOLHA);
    let categoriaId = input.categoryId || sistema?.id || '';
    if (!categoriaId && !preview) {
      categoriaId = categories.create({ ...novaCategoriaDeSistema(DEFINICAO_FOLHA), id: generateId() }).id;
    }
    if (!categoriaId && preview) categoriaId = CHAVE_FOLHA;

    const itens: Transaction[] = [];
    for (const colaborador of lancaveis) {
      const lancamento = lancamentoDaFolha(colaborador, perfil, {
        competencia: input.competencia,
        vencimento: input.vencimento,
        workspaceId: currentWorkspace.id,
        accountId: conta,
        categoryId: categoriaId,
      });
      if (lancamento) itens.push(lancamento);
    }

    const total = Math.round(itens.reduce((soma, item) => soma + item.amount, 0) * 100) / 100;
    if (preview) return { quantidade: itens.length, total, itens, preview: true };

    // O ponto ÚNICO de escrita local: aplica o efeito no saldo e carimba o nome original.
    itens.forEach((item) => addTransaction(item));
    return { quantidade: itens.length, total, itens, preview: false };
  }, [employees.items, taxProfiles.items, currentWorkspace.id, accounts.items, categories, addTransaction]);

  /**
   * Reprocessa os lançamentos (§R5): pareia transferências e reaplica as regras de categoria ao
   * histórico. Passa pelo SERVIDOR (operação atômica sobre o histórico inteiro) — com `preview`,
   * nada é gravado e a resposta diz o que aconteceria.
   */
  const reprocessarLancamentos = useCallback(async (
    input: ReprocessarInput = {},
  ): Promise<ReprocessarResult> => {
    const workspaceId = input.workspaceId ?? currentWorkspace.id;
    const resultado = await reprocessarRequest(workspaceId, Boolean(input.preview));
    if (!input.preview) {
      await Promise.all([transactions.refresh(), accounts.refresh()]);
    }
    return resultado;
  }, [currentWorkspace.id, transactions, accounts]);

  /**
   * Gera as ocorrências vencidas das regras ativas (§15) NO SERVIDOR.
   *
   * Antes isso rodava no navegador; agora o backend faz o mesmo cálculo idempotente
   * (`POST /api/recurrences/run`) e devolve quantas ocorrências foram criadas.
   */
  const runRecurrences = useCallback(async (until?: string): Promise<number> => {
    try {
      const result = await api.post<{ generated: number }>('/recurrences/run', {
        until: until ?? todayISO(),
        workspaceId: currentWorkspace.id,
      });
      await Promise.all([transactions.refresh(), recurrenceRules.refresh()]);
      if (result.generated > 0) {
        pushToast(`${result.generated} lançamento(s) recorrente(s) gerado(s).`, 'success');
      }
      return result.generated;
    } catch (error) {
      console.error('[FinControl] falha ao gerar recorrencias:', error);
      pushToast('Não foi possível gerar as recorrências.', 'error');
      return 0;
    }
  }, [transactions, recurrenceRules, currentWorkspace, pushToast]);

  // Gera as recorrências ao abrir o app e ao trocar de workspace (idempotente).
  const recurrencesRunFor = useRef<string | null>(null);
  useEffect(() => {
    // Sem workspace ainda não há onde gravar (e a API recusaria o `workspaceId` vazio).
    if (!currentWorkspace.id) return;
    if (recurrencesRunFor.current === currentWorkspace.id) return;
    recurrencesRunFor.current = currentWorkspace.id;
    runRecurrences();
  }, [currentWorkspace.id, runRecurrences]);

  /**
   * Importa transações em lote NO SERVIDOR, pelo mesmo FLUXO de MP/Open Finance (§1).
   *
   * O cliente só faz a COLETA (parse + mapeamento + override de categoria na prévia). A
   * deduplicação, a categoria final, o saldo, o `ImportJob` e o pareamento são decididos em
   * `POST /api/imports` (`ingerir_lote`) — antes isso era replicado aqui e podia divergir.
   */
  const importTransactions = useCallback(async (
    list: ImportBatchItem[],
    meta: { file: string; format: ImportJob['format'] },
    cardId?: string,
  ): Promise<ImportJob> => {
    try {
      // RETENTATIVA de envio (cold start / rede oscilando): o backend no plano gratuito
      // hiberna e a primeira requisicao pode rejeitar com "Failed to fetch". Repetir e' o
      // comportamento correto (ver `src/lib/retry.ts`); um erro definitivo (401/403/422)
      // sobe na hora. Antes o ENVIO do lote nao passava por aqui e a tela mostrava o
      // "Failed to fetch" cru.
      const job = await comAtividade('importacao', `Importando "${meta.file}"`, () =>
        tentarAteAcordar(() =>
          importTransactionsRequest({
            workspaceId: currentWorkspace.id,
            cardId,
            meta,
            items: list,
          }),
        ),
      );
      await Promise.all([transactions.refresh(), accounts.refresh(), importJobs.refresh()]);

      pushToast(
        `Importação: ${job.imported} nova(s), ${job.duplicates} duplicada(s)` +
          ((job.possible ?? 0) > 0 ? ` e ${job.possible} para conciliar.` : '.'),
        job.imported > 0 ? 'success' : 'info',
      );
      return job;
    } catch (error) {
      // A mensagem do SERVIDOR prevalece (§T1): antes o toast era sempre o mesmo texto genérico
      // e o MOTIVO (422 de destino, 403, 500, tempo esgotado) ficava só no console — o usuário
      // não sabia o que corrigir. `detalheDaFalhaDeImportacao` acrescenta o status HTTP.
      const detalhe = detalheDaFalhaDeImportacao(error);
      console.error(`[FinControl] falha ao importar o lote: ${detalhe}`, error);
      pushToast(mensagemDaFalhaDeImportacao(error), 'error');
      throw error;
    }
  }, [transactions, accounts, importJobs, pushToast, currentWorkspace]);

  /**
   * Importa um lote GRANDE pela FILA (F2, decisão 10A): envia o arquivo + os itens já coletados,
   * acompanha o estado e devolve o recibo quando termina.
   *
   * Diferente do caminho síncrono, a requisição NÃO espera a deduplicação/pareamento — ela só
   * enfileira. É o que permite importar lotes que passariam do teto de tempo do `postLote`.
   * `aoProgredir` é chamado a cada leitura do estado, para a tela mostrar em que ponto está.
   */
  const importarLoteAssincrono = useCallback(async (
    payload: {
      file: File;
      items: ImportBatchItem[];
      meta: { file: string; format: ImportJob['format'] };
      cardId?: string;
    },
    aoProgredir?: (estado: ImportJobStatusResposta) => void,
  ): Promise<ImportJob> => {
    try {
      // O ENVIO do arquivo (fila) tambem passa pela retentativa: e' o momento em que o
      // "Failed to fetch" aparece quando o servidor esta acordando. O `File` e' relido a
      // cada tentativa, entao repetir o multipart e' seguro.
      const { jobId } = await tentarAteAcordar(() =>
        uploadImportRequest({
          workspaceId: currentWorkspace.id,
          cardId: payload.cardId,
          format: payload.meta.format,
          fileName: payload.meta.file,
          file: payload.file,
          items: payload.items,
        }),
      );

      const final = await aguardarImportacao(jobId, aoProgredir);
      // O worker já gravou: recarrega as coleções para o Histórico/lançamentos refletirem o lote.
      await Promise.all([transactions.refresh(), accounts.refresh(), importJobs.refresh()]);

      if (final.status === 'failed') {
        // O MOTIVO vem do servidor (`error` do recibo) — sem ele a tela só diria "falhou".
        throw new Error(final.error || 'A importação do lote falhou no servidor.');
      }

      pushToast(
        `Importação: ${final.imported} nova(s), ${final.duplicates} duplicada(s)` +
          (final.possible > 0 ? ` e ${final.possible} para conciliar.` : '.'),
        final.imported > 0 ? 'success' : 'info',
      );

      // Recibo no formato que a tela de conclusão já usa; o `ImportJob` real chega na próxima
      // leitura do Histórico — aqui basta refletir o resultado que o worker reportou.
      return {
        id: jobId,
        workspaceId: currentWorkspace.id,
        file: payload.meta.file,
        format: payload.meta.format,
        date: new Date().toISOString().slice(0, 10),
        found: final.found,
        imported: final.imported,
        duplicates: final.duplicates,
        ignored: final.ignored,
        errors: final.errors,
        possible: final.possible,
        status: final.status,
      };
    } catch (error) {
      const detalhe = detalheDaFalhaDeImportacao(error);
      console.error(`[FinControl] falha ao importar o lote pela fila: ${detalhe}`, error);
      pushToast(mensagemDaFalhaDeImportacao(error), 'error');
      throw error;
    }
  }, [transactions, accounts, importJobs, pushToast, currentWorkspace]);

  /**
   * "NÃO é duplicata" (§R4): importa a linha separada e REGISTRA a decisão no servidor.
   *
   * Vai pelo backend porque a decisão precisa ser durável — sem isso a varredura seguinte voltaria
   * a perguntar a mesma coisa. O servidor é o ponto único de escrita (cria o lançamento, aplica o
   * efeito no saldo e grava o `not_duplicate`).
   */
  const confirmPossibleItem = useCallback(async (jobId: string, index: number): Promise<void> => {
    try {
      await confirmPossibleItemRequest(jobId, index);
      await Promise.all([transactions.refresh(), accounts.refresh(), importJobs.refresh()]);
      // §2.3: a linha importada entra na FATIA de importados da Conciliação.
      invalidarFatia('transactions');
      pushToast('Linha importada e marcada como "não é duplicata".', 'success');
    } catch (error) {
      console.error(`[FinControl] falha ao confirmar a linha: ${detalheDaFalhaDeImportacao(error)}`, error);
      pushToast(
        mensagemDaFalhaDeImportacao(error, 'Não foi possível importar a linha. Nada foi alterado.'),
        'error',
      );
    }
  }, [transactions, accounts, importJobs, pushToast]);

  /**
   * "É duplicata" (§R4): descarta a linha e registra o `externalId` como ignorado no servidor.
   *
   * A linha separada NUNCA foi importada, então não há efeito no saldo — o que fica é a garantia
   * de que aquele movimento externo não volta (a sincronização do provedor passa a ignorá-lo).
   */
  const dismissPossibleItem = useCallback(async (jobId: string, index: number): Promise<void> => {
    try {
      await dismissPossibleItemRequest(jobId, index);
      await importJobs.refresh();
      pushToast('Duplicata confirmada: esta linha não volta mais.', 'info');
    } catch (error) {
      console.error(`[FinControl] falha ao descartar a linha: ${detalheDaFalhaDeImportacao(error)}`, error);
      pushToast(
        mensagemDaFalhaDeImportacao(error, 'Não foi possível descartar a linha. Nada foi alterado.'),
        'error',
      );
    }
  }, [importJobs, pushToast]);

  /** Marca/desmarca a conciliação de um lançamento (§44). */
  const setTransactionReconciliation = useCallback((id: string, reconciled: boolean) => {
    db.transactions.update(id, { reconciled });
    transactions.refresh();
    // §2.3/§1.3: a tela lê FATIA (`transactions?imported&reconciled`). Invalidar aqui faz a fatia
    // refazer sozinha — antes ela dependia do `sync()` da coleção inteira para se atualizar.
    invalidarFatia('transactions');
  }, [transactions]);

  const addWorkspace = useCallback((input: Omit<Workspace, 'id'>): Workspace => {
    const created = workspaces.create({ ...input, id: generateId() });
    pushToast('Empresa criada com sucesso!', 'success');
    return created;
  }, [workspaces, pushToast]);

  const updateWorkspace = useCallback((workspace: Workspace) => {
    workspaces.update(workspace.id, workspace);
    pushToast('Empresa atualizada!', 'success');
  }, [workspaces, pushToast]);

  /**
   * Remove o workspace e TODOS os dados pertencentes a ele.
   *
   * A cascata roda no servidor (`DELETE /api/workspaces/{id}`); aqui só recarregamos
   * as coleções depois que a operação termina.
   */
  const deleteWorkspace = useCallback(async (id: string) => {
    const remaining = db.workspaces.all().filter((w) => w.id !== id);
    if (remaining.length === 0) {
      pushToast('É necessário manter ao menos um workspace.', 'warning');
      return;
    }

    try {
      await api.delete(`/workspaces/${encodeURIComponent(id)}`);
      await Promise.all([
        workspaces.refresh(), accounts.refresh(), cards.refresh(), transactions.refresh(),
        budgets.refresh(), goals.refresh(), investments.refresh(), clients.refresh(),
        receivables.refresh(), costCenters.refresh(), cardStatementPayments.refresh(),
        recurrenceRules.refresh(), patrimonyItems.refresh(), goalMovements.refresh(),
        employees.refresh(), proLaboreList.refresh(), inventoryProducts.refresh(),
        inventoryMovements.refresh(), profitDistributions.refresh(), taxProfiles.refresh(),
      ]);
      if (currentWorkspace.id === id) setCurrentWorkspace(remaining[0]);
      pushToast('Empresa e seus dados foram removidos.', 'info');
    } catch (error) {
      console.error('[FinControl] falha ao remover workspace:', error);
      pushToast('Não foi possível remover a empresa.', 'error');
    }
  }, [
    workspaces, accounts, cards, transactions, budgets, goals, investments,
    clients, receivables, costCenters, cardStatementPayments, recurrenceRules, patrimonyItems,
    goalMovements, employees, proLaboreList, inventoryProducts, inventoryMovements, profitDistributions, taxProfiles,
    currentWorkspace, pushToast,
  ]);

  /**
   * Desfaz uma importação NO SERVIDOR e só então atualiza a tela.
   *
   * O endpoint (`POST /api/imports/{id}/undo`) remove o lote e RE-BASEIA os saldos numa única
   * transação: o efeito de cada lançamento do lote é revertido e, no fim, o saldo das contas
   * `app` do workspace volta a ser a SOMA dos lançamentos que sobraram (§F1) — conta cujo valor o
   * app calcula termina em ZERO quando não sobra lançamento nenhum.
   *
   * Antes isto era feito no navegador: apagava cada lançamento e o lote com escritas soltas.
   * Se qualquer uma falhasse (rede oscilando, backend hibernando), a tela mostrava tudo
   * removido e a leitura seguinte do servidor trazia as importações de volta — o bug
   * relatado. Agora, ou o servidor desfaz de fato, ou nada muda e o usuário é avisado.
   */
  const undoImport = useCallback(async (jobId: string): Promise<void> => {
    const job = db.importJobs.find(jobId);
    if (!job) return;

    try {
      const { removed, lastrosRemovidos, saldosReconciliados } = await comAtividade(
        'desfazer-importacao',
        `Desfazendo "${job.file}"`,
        () => undoImportJob(jobId),
      );
      await Promise.all([transactions.refresh(), accounts.refresh(), importJobs.refresh()]);
      pushToast(
        removed > 0
          ? `Importação desfeita: ${removed} lançamento(s) removido(s).`
          : 'Importação desfeita.',
        'info',
      );
      // LASTRO (§61): o ajuste automático veio COM o lote — desfazer leva ele junto, para não
      // sobrar "dinheiro do nada" no cofrinho (ele só sai quando fica órfão).
      if ((lastrosRemovidos ?? 0) > 0) {
        pushToast('O ajuste de lastro que veio com este lote também foi desfeito.', 'info');
      }
      // RE-BASE (§F1): o saldo de uma conta `app` é a SOMA dos lançamentos — o Desfazer re-baseia as
      // contas do workspace, para não sobrar resíduo de um lote antigo (conta com valor e ZERO
      // transações). Só avisa quando alguma conta mudou de fato.
      if ((saldosReconciliados ?? 0) > 0) {
        pushToast(
          `O saldo de ${saldosReconciliados} conta(s) foi reajustado pela soma dos lançamentos.`,
          'info',
        );
      }
    } catch (error) {
      console.error('[FinControl] falha ao desfazer a importação:', error);
      // Nada foi alterado no servidor: devolve a lista real e avisa, em vez de "sumir" da tela.
      await importJobs.refresh();
      pushToast('Não foi possível desfazer a importação. Nada foi alterado.', 'error');
    }
  }, [transactions, accounts, importJobs, pushToast]);

  const value = useMemo<AppContextType>(() => ({
    theme,
    setTheme,
    resolvedTheme,

    currentWorkspace,
    setCurrentWorkspace,
    workspaces: workspaces.items,
    addWorkspace,
    updateWorkspace,
    deleteWorkspace,

    transactions: transacoesDoWorkspace,
    accounts: contasDoWorkspace,
    cards: cartoesDoWorkspace,
    categories: categories.items,
    categoryKeywords: categoryKeywords.items,
    costCenters: centrosDeCustoDoWorkspace,
    budgets: orcamentosDoWorkspace,
    goals: metasDoWorkspace,
    investments: investimentosDoWorkspace,
    notifications: notifications.items,
    clients: clientesDoWorkspace,
    receivables: recebiveisDoWorkspace,
    cardStatementPayments: pagamentosDeFaturaDoWorkspace,
    recurrenceRules: regrasDeRecorrenciaDoWorkspace,
    patrimonyItems: itensDePatrimonioDoWorkspace,

    addTransaction,
    updateTransaction,
    deleteTransaction,
    deleteTransactions,

    addAccount: (input: Omit<Account, 'id' | 'balance'>) => {
      // A conta nasce com saldo ZERO (§Saldo): o "saldo inicial" saiu do cadastro e virou um
      // lançamento de RECEITA — o campo é derivado, não digitado.
      const conta = accounts.create({ balance: 0, ...input, id: generateId(), workspaceId: currentWorkspace.id });
      // O saldo inicial agora é LANÇAMENTO de receita (o campo saiu da conta): garante a
      // categoria de sistema para o usuário lançar em Receitas/Transações.
      if (!categoriaDeSistema(categories.items, CHAVE_SALDO_INICIAL)) {
        categories.create({ ...novaCategoriaDeSistema(DEFINICAO_SALDO_INICIAL), id: generateId() });
      }
      return conta;
    },
    updateAccount: (account: Partial<Account> & Pick<Account, 'id'>) => { accounts.update(account.id, account); pushToast('Conta atualizada!', 'success'); },
    deleteAccount: (id: string) => { accounts.remove(id); pushToast('Conta excluída.', 'info'); },

    /*
     * SALDO INICIAL (§Saldo): garante a categoria de SISTEMA e cria a RECEITA pelo caminho único
     * de escrita (`addTransaction`) — mesmo efeito no saldo, mesmo histórico, mesma auditoria.
     *
     * A ORDEM importa no modo remoto: a categoria é criada ANTES do lançamento, então a fila de
     * escritas envia o `POST /api/categories` primeiro e o `POST /api/transactions` sempre encontra
     * a categoria.
     */
    registrarSaldoInicial: (input: SaldoInicialInput) => {
      const existente = categoriaSaldoInicial(categories.items);
      const categoria = existente ?? categories.create({
        ...novaCategoriaDeSistema(DEFINICAO_SALDO_INICIAL),
        id: generateId(),
      });
      addTransaction(
        lancamentoDeSaldoInicial({
          ...input,
          date: input.date || todayISO(),
          id: generateId(),
          categoryId: categoria.id,
        }),
        'Saldo inicial registrado!',
      );
    },

    addCard: (input: Omit<CreditCard, 'id'>) => cards.create({ ...input, id: generateId(), workspaceId: currentWorkspace.id }),
    updateCard: (card: CreditCard) => { cards.update(card.id, card); pushToast('Cartão atualizado!', 'success'); },
    deleteCard: (id: string) => { cards.remove(id); pushToast('Cartão excluído.', 'info'); },

    addCategory: (input: Omit<Category, 'id'>) => categories.create({ ...input, id: generateId() }),
    updateCategory: (category: Category) => { categories.update(category.id, category); pushToast('Categoria atualizada!', 'success'); },
    deleteCategory: (id: string) => {
      categories.remove(id);
      // A cascata roda no SERVIDOR (§45): a exclusao remove as regras e os orcamentos da
      // categoria, entao essas telas precisam recarregar.
      void categoryRules.refresh();
      void budgets.refresh();
      void recurrenceRules.refresh();
      pushToast('Categoria excluída.', 'info');
    },

    /**
     * Regras de categorização persistente (§45). A criação vai ao SERVIDOR porque pode
     * reclassificar lançamentos existentes (`applyNow`) e a resposta diz quantos foram.
     */
    categoryRules: categoryRules.items,
    // 🔄 [INÍCIO: APPCONTEXT - CATEGORY RULE]
    addCategoryRule: async (input) => {
      const resultado = await createCategoryRule(input);
      // §F1: a regra pode CONVERTER lançamentos em transferência e, com `applyNow`, reacertar o
      // EFEITO NO SALDO das contas (origem/destino) no SERVIDOR. Recarregar as CONTAS aqui é
      // obrigatório: sem isso a tela segue exibindo o saldo ANTIGO e o usuário conclui que "a regra
      // não pegou" — quando o dinheiro já mudou de conta no banco. Mesma regra dos demais caminhos
      // de escrita (importação, edição/exclusão de lançamento): quem escreve, recarrega e mostra o
      // número que o servidor devolveu.
      await Promise.all([categoryRules.refresh(), transactions.refresh(), accounts.refresh()]);
      return resultado;
    },
    // 🔄 [FIM: APPCONTEXT - CATEGORY RULE]
    updateCategoryRule: (rule) => { updateCategoryRule(rule); },
    deleteCategoryRule: (id) => { removeCategoryRule(id); },

    addCostCenter: (input: Omit<CostCenter, 'id'>) => costCenters.create({ ...input, id: generateId(), workspaceId: currentWorkspace.id }),
    updateCostCenter: (costCenter: CostCenter) => { costCenters.update(costCenter.id, costCenter); pushToast('Centro de custo atualizado!', 'success'); },
    deleteCostCenter: (id: string) => { costCenters.remove(id); pushToast('Centro de custo excluído.', 'info'); },

    addRecurrenceRule: (input: Omit<RecurrenceRule, 'id'>) => {
      const rule = recurrenceRules.create({ ...input, id: generateId(), workspaceId: currentWorkspace.id });
      pushToast('Recorrência criada!', 'success');
      return rule;
    },
    updateRecurrenceRule: (rule: RecurrenceRule) => { recurrenceRules.update(rule.id, rule); pushToast('Recorrência atualizada!', 'success'); },
    deleteRecurrenceRule: (id: string) => { recurrenceRules.remove(id); pushToast('Recorrência excluída.', 'info'); },
    runRecurrences,

    addPatrimonyItem: (input: Omit<PatrimonyItem, 'id'>) => patrimonyItems.create({ ...input, id: generateId(), workspaceId: currentWorkspace.id }),
    updatePatrimonyItem: (item: PatrimonyItem) => { patrimonyItems.update(item.id, item); pushToast('Item atualizado!', 'success'); },
    deletePatrimonyItem: (id: string) => { patrimonyItems.remove(id); pushToast('Item excluído.', 'info'); },

    employees: colaboradoresDoWorkspace,
    addEmployee: (input: Omit<Employee, 'id'>) => employees.create({ ...input, id: generateId(), workspaceId: currentWorkspace.id }),
    updateEmployee: (employee: Employee) => { employees.update(employee.id, employee); pushToast('Colaborador atualizado!', 'success'); },
    deleteEmployee: (id: string) => { employees.remove(id); pushToast('Colaborador excluído.', 'info'); },
    gerarFolhaDaCompetencia,
    reprocessarLancamentos,

    proLaboreList: proLaboreDoWorkspace,
    addProLabore: (input: Omit<ProLabore, 'id'>) => {
      const created = proLaboreList.create({ ...input, id: generateId(), workspaceId: currentWorkspace.id });
      pushToast('Pró-labore cadastrado!', 'success');
      return created;
    },
    updateProLabore: (item: ProLabore) => { proLaboreList.update(item.id, item); pushToast('Pró-labore atualizado!', 'success'); },
    deleteProLabore: (id: string) => { proLaboreList.remove(id); pushToast('Pró-labore excluído.', 'info'); },

    inventoryProducts: produtosDeEstoqueDoWorkspace,
    addInventoryProduct: (input: Omit<InventoryProduct, 'id'>) => inventoryProducts.create({ ...input, id: generateId(), workspaceId: currentWorkspace.id }),
    updateInventoryProduct: (product: InventoryProduct) => { inventoryProducts.update(product.id, product); pushToast('Produto atualizado!', 'success'); },
    deleteInventoryProduct: (id: string) => { inventoryProducts.remove(id); pushToast('Produto excluído.', 'info'); },
    inventoryMovements: movimentosDeEstoqueDoWorkspace,
    addInventoryMovement,
    deleteInventoryMovement,
    lancarMovimentoDeEstoque,

    profitDistributions: distribuicoesDeLucroDoWorkspace,
    addProfitDistribution: (input: Omit<ProfitDistribution, 'id'>) => profitDistributions.create({ ...input, id: generateId(), workspaceId: currentWorkspace.id }),
    deleteProfitDistribution: (id: string) => { profitDistributions.remove(id); pushToast('Distribuição excluída.', 'info'); },

    taxProfile: perfilTributarioDoWorkspace,
    saveTaxProfile: (input: Omit<TaxProfile, 'id'>) => {
      const existing = taxProfiles.items.find((profile) => profile.workspaceId === currentWorkspace.id);
      if (existing) taxProfiles.update(existing.id, input);
      else taxProfiles.create({ ...input, id: generateId(), workspaceId: currentWorkspace.id });
      pushToast('Perfil tributário salvo!', 'success');
    },

    addBudget: (input: Omit<Budget, 'id'>) => budgets.create({ ...input, id: generateId(), workspaceId: currentWorkspace.id }),
    updateBudget: (budget: Budget) => { budgets.update(budget.id, budget); pushToast('Orçamento atualizado!', 'success'); },
    deleteBudget: (id: string) => { budgets.remove(id); pushToast('Orçamento excluído.', 'info'); },

    addGoal: (input: Omit<Goal, 'id'>) => goals.create({ ...input, id: generateId(), workspaceId: currentWorkspace.id }),
    updateGoal: (goal: Goal) => { goals.update(goal.id, goal); pushToast('Meta atualizada!', 'success'); },
    deleteGoal: (id: string) => { goals.remove(id); pushToast('Meta excluída.', 'info'); },
    depositToGoal: (goalId: string, amount: number, accountId?: string) =>
      addGoalMovement({ goalId, type: 'deposit', amount, accountId }),
    goalMovements: movimentosDeMetaDoWorkspace,
    addGoalMovement,
    deleteGoalMovement,

    registrarMovimentacaoDePatrimonio: registrarMovimentacaoPatrimonio,
    excluirMovimentacaoDePatrimonio: excluirMovimentacaoPatrimonio,

    addInvestment: (input: Omit<Investment, 'id'>) => investments.create({ ...input, id: generateId(), workspaceId: currentWorkspace.id }),
    updateInvestment: (investment: Investment) => { investments.update(investment.id, investment); pushToast('Investimento atualizado!', 'success'); },
    deleteInvestment: (id: string) => { investments.remove(id); pushToast('Investimento excluído.', 'info'); },

    addClient: (input: Omit<Client, 'id'>) => clients.create({ ...input, id: generateId(), workspaceId: currentWorkspace.id }),
    updateClient: (client: Client) => { clients.update(client.id, client); pushToast('Cliente atualizado!', 'success'); },
    deleteClient: (id: string) => { clients.remove(id); pushToast('Cliente excluído.', 'info'); },

    addReceivable: (input: Omit<Receivable, 'id'>) => receivables.create({ ...input, id: generateId(), workspaceId: currentWorkspace.id }),
    updateReceivable: (receivable: Receivable) => { receivables.update(receivable.id, receivable); pushToast('Recebível atualizado!', 'success'); },
    deleteReceivable: (id: string) => { receivables.remove(id); pushToast('Recebível excluído.', 'info'); },

    payCardStatement,
    undoCardStatementPayment,
    criarParcelamento,
    anteciparParcelas,
    cancelarParcelas,
    editarParcelas,

    markNotificationRead: (id: string) => notifications.update(id, { read: true } as Partial<Notification>),
    markAllNotificationsRead: () => {
      db.notifications.all().forEach((n) => db.notifications.update(n.id, { read: true }));
      notifications.refresh();
    },

    importJobs: lotesDeImportacaoDoWorkspace,
    undoImport,
    importTransactions,
    importarLoteAssincrono,
    confirmPossibleItem,
    dismissPossibleItem,
    setTransactionReconciliation,
    refreshAfterSync,

    pushToast,
    formatCurrency,
    formatDate,

  }), [
    theme, setTheme, resolvedTheme, currentWorkspace, setCurrentWorkspace, workspaces.items, addWorkspace, updateWorkspace, deleteWorkspace,
    // Fatias por workspace MEMORIZADAS (Fase 1): mudam só quando a coleção ou o workspace mudam.
    transacoesDoWorkspace, contasDoWorkspace, cartoesDoWorkspace, pagamentosDeFaturaDoWorkspace, centrosDeCustoDoWorkspace,
    orcamentosDoWorkspace, metasDoWorkspace, investimentosDoWorkspace, clientesDoWorkspace, recebiveisDoWorkspace,
    regrasDeRecorrenciaDoWorkspace, itensDePatrimonioDoWorkspace, movimentosDeMetaDoWorkspace, colaboradoresDoWorkspace,
    proLaboreDoWorkspace, produtosDeEstoqueDoWorkspace, movimentosDeEstoqueDoWorkspace, distribuicoesDeLucroDoWorkspace,
    lotesDeImportacaoDoWorkspace, perfilTributarioDoWorkspace,
    categories.items, categoryKeywords.items, notifications.items,
    addTransaction, updateTransaction, deleteTransaction, pushToast,
    importJobs, undoImport, importTransactions, importarLoteAssincrono,
    confirmPossibleItem, dismissPossibleItem, setTransactionReconciliation, refreshAfterSync,
    deleteTransactions,
    accounts, cards, cardStatementPayments, payCardStatement, categories, costCenters, budgets, goals, investments, clients, receivables, notifications,
    recurrenceRules, runRecurrences, patrimonyItems, goalMovements, addGoalMovement, deleteGoalMovement,
    employees, proLaboreList, inventoryProducts, inventoryMovements, addInventoryMovement, deleteInventoryMovement, lancarMovimentoDeEstoque, gerarFolhaDaCompetencia, reprocessarLancamentos, profitDistributions,
  ]);

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};
// 🔄 [FIM: APPCONTEXT - APP PROVIDER]

// 🔄 [FIM: CONTEXTO - APPCONTEXT]

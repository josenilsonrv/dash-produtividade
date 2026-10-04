// 🎨 [INÍCIO: COMPONENTE - MAINLAYOUT]
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useApp } from '../../context/AppContext.tsx';
import { useAuth } from '../../context/AuthContext.tsx';
import { SyncBanner } from './SyncBanner.tsx';
import { Avatar } from '../ui/Avatar.tsx';
import { BrandMark } from '../ui/BrandMark.tsx';
import { WorkspaceManagerModal } from '../workspaces/WorkspaceManagerModal.tsx';
import { TransactionFormModal } from '../forms/TransactionFormModal.tsx';
import { Icon, resolveIcon } from '../../lib/icons.tsx';
import { Spinner } from '../ui/Spinner.tsx';
import { AI_ASSISTANT_ENABLED } from '../../lib/featureFlags.ts';
import { RECURSOS_DA_PAGINA } from '../../lib/paginaRecursos.ts';
import { garantirRecursos } from '../../services/db.ts';
import { useConsultaFatiada } from '../../services/queries.ts';
import { THEME_OPTIONS } from '../../lib/themeOptions.ts';
import { assinarNavegacao } from '../../lib/navigation.ts';
import type { Transaction } from '../../types/index.ts';
/*
 * ROTAS PREGUICOSAS (T3 — "carregamento de páginas"): cada tela vira um CHUNK próprio, baixado só
 * quando ela é aberta. Antes, as 33 telas entravam no bundle do boot (~1,5 MB): o usuário baixava o
 * app inteiro para ver o Dashboard. O `lazy` + `Suspense` (abaixo) deixa o boot leve e o resto sob
 * demanda — sem mudar o roteamento (continua um `switch` por `currentPage`).
 */
// 🎨 [INÍCIO: COMPONENTE - MAINLAYOUT - ROTAS LAZY]
const Dashboard = lazy(() => import('../../pages/DashboardPage.tsx').then((m) => ({ default: m.Dashboard })));
const SettingsPage = lazy(() => import('../../pages/SettingsPage.tsx').then((m) => ({ default: m.SettingsPage })));
const TransactionsPage = lazy(() => import('../../pages/TransactionsPage.tsx').then((m) => ({ default: m.TransactionsPage })));
const ImportPage = lazy(() => import('../../pages/ImportPage.tsx').then((m) => ({ default: m.ImportPage })));
const RevenuesPage = lazy(() => import('../../pages/RevenuesPage.tsx').then((m) => ({ default: m.RevenuesPage })));
const ExpensesPage = lazy(() => import('../../pages/ExpensesPage.tsx').then((m) => ({ default: m.ExpensesPage })));
const FixedExpensesPage = lazy(() => import('../../pages/ExpensesPage.tsx').then((m) => ({ default: m.FixedExpensesPage })));
const VariableExpensesPage = lazy(() => import('../../pages/ExpensesPage.tsx').then((m) => ({ default: m.VariableExpensesPage })));
const CreditCardsPage = lazy(() => import('../../pages/CreditCardsPage.tsx').then((m) => ({ default: m.CreditCardsPage })));
const CostCentersPage = lazy(() => import('../../pages/CostCentersPage.tsx').then((m) => ({ default: m.CostCentersPage })));
const RecurringPage = lazy(() => import('../../pages/RecurringPage.tsx').then((m) => ({ default: m.RecurringPage })));
const PatrimonyPage = lazy(() => import('../../pages/PatrimonyPage.tsx').then((m) => ({ default: m.PatrimonyPage })));
const ReconciliationPage = lazy(() => import('../../pages/ReconciliationPage.tsx').then((m) => ({ default: m.ReconciliationPage })));
const GoalsPage = lazy(() => import('../../pages/GoalsPage.tsx').then((m) => ({ default: m.GoalsPage })));
const EmployeesPage = lazy(() => import('../../pages/EmployeesPage.tsx').then((m) => ({ default: m.EmployeesPage })));
const ProLaborePage = lazy(() => import('../../pages/ProLaborePage.tsx').then((m) => ({ default: m.ProLaborePage })));
const InventoryPage = lazy(() => import('../../pages/InventoryPage.tsx').then((m) => ({ default: m.InventoryPage })));
const ProfitDistributionPage = lazy(() => import('../../pages/ProfitDistributionPage.tsx').then((m) => ({ default: m.ProfitDistributionPage })));
const InstallmentsPage = lazy(() => import('../../pages/InstallmentsPage.tsx').then((m) => ({ default: m.InstallmentsPage })));
const StatementPage = lazy(() => import('../../pages/StatementPage.tsx').then((m) => ({ default: m.StatementPage })));
const ReceivablesPage = lazy(() => import('../../pages/ReceivablesPage.tsx').then((m) => ({ default: m.ReceivablesPage })));
const TaxPlanningPage = lazy(() => import('../../pages/TaxPlanningPage.tsx').then((m) => ({ default: m.TaxPlanningPage })));
const NotificationsPage = lazy(() => import('../../pages/NotificationsPage.tsx').then((m) => ({ default: m.NotificationsPage })));
const CashFlowPage = lazy(() => import('../../pages/CashFlowPage.tsx').then((m) => ({ default: m.CashFlowPage })));
const DREPage = lazy(() => import('../../pages/DREPage.tsx').then((m) => ({ default: m.DREPage })));
const InvestmentsPage = lazy(() => import('../../pages/InvestmentsPage.tsx').then((m) => ({ default: m.InvestmentsPage })));
const ReportsPage = lazy(() => import('../../pages/ReportsPage.tsx').then((m) => ({ default: m.ReportsPage })));
const BudgetPage = lazy(() => import('../../pages/BudgetPage.tsx').then((m) => ({ default: m.BudgetPage })));
const AccountsPage = lazy(() => import('../../pages/AccountsPage.tsx').then((m) => ({ default: m.AccountsPage })));
const ClientsPage = lazy(() => import('../../pages/ClientsPage.tsx').then((m) => ({ default: m.ClientsPage })));
const AIAssistantPage = lazy(() => import('../../pages/AIAssistantPage.tsx').then((m) => ({ default: m.AIAssistantPage })));
// 🎨 [FIM: COMPONENTE - MAINLAYOUT - ROTAS LAZY]

/**
 * Shell do aplicativo: sidebar recolhível, topbar com busca global (transações, contas e
 * categorias), seletor de workspace, seletor de tema e nav inferior no mobile.
 *
 * É LAYOUT, e não tela — por isso mora em `components/layout/`. O `renderPage()` faz o
 * papel de router: a página é um `useState('dashboard')` e um `switch`, sem URL por tela.
 * O menu muda conforme `currentWorkspace.type` (pessoal x empresarial).
 */

export const MainLayout: React.FC = () => {
  const { currentWorkspace, setCurrentWorkspace, workspaces, accounts, categories, theme, setTheme, resolvedTheme } = useApp();
  const { user: authUser, configured: authConfigured, signOut: signOutUser } = useAuth();
  /** Iniciais do avatar: do nome que veio do Google ou, na falta dele, do e-mail. */
  const initials = useMemo(() => {
    const base = (authUser?.name || authUser?.email || 'FC').trim();
    const parts = base.split(/[\s@._-]+/).filter(Boolean);
    return ((parts[0]?.[0] ?? 'F') + (parts[1]?.[0] ?? '')).toUpperCase();
  }, [authUser]);
  const [currentPage, setCurrentPage] = useState('dashboard');

  /*
   * T3 (recursos sob demanda): ao ABRIR uma tela, garante que as coleções que ela usa foram lidas do
   * servidor (`services/db.ts::garantirRecursos`). O boot hidrata só o NÚCLEO; aqui o resto entra
   * conforme a navegação — reabrir a mesma tela não refaz a requisição.
   */
  // 🎨 [INÍCIO: COMPONENTE - MAINLAYOUT - RECURSOS SOB DEMANDA]
  useEffect(() => {
    void garantirRecursos(RECURSOS_DA_PAGINA[currentPage] ?? []);
  }, [currentPage]);
  // 🎨 [FIM: COMPONENTE - MAINLAYOUT - RECURSOS SOB DEMANDA]
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  /*
   * Botao "+" do menu inferior: abre a JANELA de nova transacao de qualquer tela (nao a secao).
   */
  const [novaTransacao, setNovaTransacao] = useState(false);
  const [wsModal, setWsModal] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  /*
   * BUSCA de lançamentos por FATIA (§4): o servidor já filtra por `?search=` — a busca global não
   * precisa da coleção inteira de `transactions` em memória. Só busca com 2+ caracteres.
   */
  // 🎨 [INÍCIO: COMPONENTE - MAINLAYOUT - BUSCA DE LANCAMENTOS]
  const { dados: buscaTx } = useConsultaFatiada<Transaction[]>(
    'transactions',
    { search: searchQuery.trim(), limit: 5 },
    searchQuery.trim().length >= 2,
  );
  // 🎨 [FIM: COMPONENTE - MAINLAYOUT - BUSCA DE LANCAMENTOS]
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const themeMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!themeMenuOpen) return;
    const handler = (event: MouseEvent) => {
      if (themeMenuRef.current && !themeMenuRef.current.contains(event.target as Node)) setThemeMenuOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [themeMenuOpen]);

  /*
   * Navegacao pedida por uma TELA (ex.: "Ver todas" no Dashboard): a tela publica o id de destino e
   * o shell - dono do `currentPage` - muda a pagina. Sem isto, aquele botao so existia, sem fazer
   * nada (a auditoria de botoes reprovava o botao inerte).
   */
  useEffect(() => assinarNavegacao((pagina) => setCurrentPage(pagina)), []);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q.length < 2) return { transactions: [], accounts: [], categories: [] };
    return {
      transactions: (buscaTx ?? []).slice(0, 5),
      accounts: accounts.filter((a) => a.name.toLowerCase().includes(q) || a.institution.toLowerCase().includes(q)).slice(0, 3),
      categories: categories.filter((c) => c.name.toLowerCase().includes(q)).slice(0, 3),
    };
  }, [searchQuery, buscaTx, accounts, categories]);

  /*
   * MENU PESSOAL: a lista de telas do ambiente Pessoal. O menu EMPRESARIAL usa
   * `businessMenuGroups`. A Conciliação (§44) vive aqui porque a importação por arquivo também
   * acontece no ambiente Pessoal — sem este item, os `possibleItems` do lote ficavam sem tela.
   */
  // 🎨 [INÍCIO: COMPONENTE - MAINLAYOUT - MENU PESSOAL]
  const menuItems = [
    { id: 'dashboard', label: 'Dashboard', icon: 'chartColumn' },
    { id: 'transactions', label: 'Transações', icon: 'switch' },
    { id: 'expenses', label: 'Despesas', icon: 'trendingDown' },
    { id: 'revenues', label: 'Recebimentos', icon: 'trendingUp' },
    { id: 'recurring', label: 'Recorrências', icon: 'repeat' },
    { id: 'accounts', label: 'Contas', icon: 'landmark' },
    { id: 'cards', label: 'Cartões', icon: 'creditCard' },
    { id: 'budget', label: 'Orçamento', icon: 'list' },
    { id: 'goals', label: 'Metas', icon: 'target' },
    { id: 'investments', label: 'Investimentos', icon: 'trendingUp' },
    { id: 'reconciliation', label: 'Conciliação', icon: 'badgeCheck' },
    { id: 'patrimony', label: 'Patrimônio', icon: 'landmark' },
    { id: 'import', label: 'Importações', icon: 'download' },
    { id: 'reports', label: 'Relatórios', icon: 'file' },
    ...(AI_ASSISTANT_ENABLED ? [{ id: 'assistant', label: 'Assistente', icon: 'bot' as const }] : []),
    { id: 'notifications', label: 'Notificações', icon: 'bell' },
  ];
  // 🎨 [FIM: COMPONENTE - MAINLAYOUT - MENU PESSOAL]

  const businessMenuGroups = [
    {
      label: 'Visão Geral',
      items: [
        { id: 'dashboard', label: 'Dashboard', icon: 'dashboard' },
        { id: 'cashflow', label: 'Fluxo de Caixa', icon: 'chartLine' },
        { id: 'dre', label: 'DRE', icon: 'chartColumn' },
      ],
    },
    {
      label: 'Comercial',
      items: [
        { id: 'revenues', label: 'Receitas', icon: 'trendingUp' },
        { id: 'clients', label: 'Clientes', icon: 'users' },
        { id: 'receivables', label: 'Contas a Receber', icon: 'dollar' },
      ],
    },
    {
      label: 'Custos',
      items: [
        { id: 'costs', label: 'Custos', icon: 'trendingDown' },
        { id: 'costCenters', label: 'Centros de custo', icon: 'building' },
        { id: 'recurring', label: 'Recorrências', icon: 'repeat' },
        { id: 'installments', label: 'Parcelamentos', icon: 'creditCard' },
        { id: 'cards', label: 'Cartões', icon: 'wallet' },
        { id: 'budget', label: 'Orçamento', icon: 'list' },
      ],
    },
    {
      label: 'Operação',
      items: [
        { id: 'collaborators', label: 'Colaboradores', icon: 'user' },
        { id: 'proLabore', label: 'Pró-labore', icon: 'coins' },
        { id: 'inventory', label: 'Estoque', icon: 'folder' },
      ],
    },
    {
      label: 'Financeiro',
      items: [
        { id: 'accounts', label: 'Contas', icon: 'landmark' },
        { id: 'investments', label: 'Investimentos', icon: 'piggyBank' },
        { id: 'reconciliation', label: 'Conciliação', icon: 'badgeCheck' },
        { id: 'statement', label: 'Extrato', icon: 'file' },
      ],
    },
    {
      label: 'Análise',
      items: [
        { id: 'taxPlanning', label: 'Planejamento Tributário', icon: 'percent' },
        { id: 'profitDistribution', label: 'Distribuição de Lucros', icon: 'chartPie' },
        { id: 'reports', label: 'Relatórios', icon: 'spreadsheet' },
      ],
    },
  ];

  const isBusiness = currentWorkspace.type === 'business';

  // Ao alternar entre workspace pessoal e empresarial, volta ao Dashboard para
  // não exibir uma página que não existe no menu do novo contexto.
  useEffect(() => {
    setCurrentPage('dashboard');
  }, [currentWorkspace.type]);

  const renderMenuButton = (item: { id: string; label: string; icon: string }, onClick: () => void) => {
    const active = currentPage === item.id;
    return (
      <button
        key={item.id}
        onClick={onClick}
        /*
         * `transition-colors` (e nao `transition-all`): durante a animacao de largura da barra, o
         * item e `w-full`; animar a largura DELE junto (200ms) enquanto a barra anima (500ms)
         * fazia os itens "escorregarem" e davam a sensacao de balancada.
         */
        className={`relative w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors duration-200 ${
          active
            ? 'bg-gradient-to-r from-indigo-50 to-transparent dark:from-indigo-900/50 dark:to-transparent text-indigo-700 dark:text-indigo-300 glow-brand'
            : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'
        }`}
      >
        {active && <span className="absolute left-0 top-1/2 -translate-y-1/2 h-6 w-1 rounded-r-full bg-indigo-500" />}
        <span className="text-lg flex-shrink-0">{<Icon name={resolveIcon(item.icon)} size={18} />}</span>
        <span className={`whitespace-nowrap transition-opacity duration-200 ${sidebarOpen ? 'opacity-100' : 'opacity-0'}`}>{item.label}</span> 
      </button>
    );
  };

  const renderPage = () => {
    switch (currentPage) {
      case 'dashboard': return <Dashboard />;
      case 'transactions': return <TransactionsPage />;
      case 'expenses': return <ExpensesPage />;
      case 'costs': return <ExpensesPage />;
      case 'costCenters': return <CostCentersPage />;
      case 'recurring': return <RecurringPage />;
      case 'patrimony': return <PatrimonyPage />;
      case 'reconciliation': return <ReconciliationPage />;
      case 'accounts': return <AccountsPage />;
      case 'cards': return <CreditCardsPage />;
      case 'budget': return <BudgetPage />;
      case 'goals': return <GoalsPage />;
      case 'investments': return <InvestmentsPage />;
      case 'import': return <ImportPage />;
      case 'reports': return <ReportsPage />;
      case 'assistant': return AI_ASSISTANT_ENABLED ? <AIAssistantPage /> : <Dashboard />;
      case 'notifications': return <NotificationsPage />;
      case 'settings': return <SettingsPage />;
      case 'clients': return <ClientsPage />;
      case 'cashflow': return <CashFlowPage />;
      case 'dre': return <DREPage />;
      case 'revenues': return <RevenuesPage />;
      case 'fixedExpenses': return <FixedExpensesPage />;
      case 'variableExpenses': return <VariableExpensesPage />;
      case 'installments': return <InstallmentsPage />;
      case 'statement': return <StatementPage />;
      case 'receivables': return <ReceivablesPage />;
      case 'collaborators': return <EmployeesPage />;
      case 'proLabore': return <ProLaborePage />;
      case 'inventory': return <InventoryPage />;
      case 'profitDistribution': return <ProfitDistributionPage />;
      case 'taxPlanning': return <TaxPlanningPage />;
      default: return <Dashboard />;
    }
  };

  return (
    <div className="flex h-screen bg-app overflow-hidden">
      {/* Sidebar - Desktop */}
      <aside className={`relative hidden lg:flex flex-col shrink-0 ${sidebarOpen ? 'w-56' : 'w-20'} surface-glass border-r border-gray-200/70 dark:border-gray-700/60 transition-[width] duration-500 ease-in-out overflow-hidden`}>
        {/* Botão de colapso (flutuante na borda superior direita) */}
        <button
          onClick={() => setSidebarOpen(!sidebarOpen)}
          title={sidebarOpen ? 'Recolher menu' : 'Expandir menu'}
          aria-label={sidebarOpen ? 'Recolher menu' : 'Expandir menu'}
          className="absolute -right-3 top-16 z-20 hidden lg:flex h-6 w-6 items-center justify-center rounded-full border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-500 hover:text-indigo-600 shadow-sm transition-colors"
        >
          <Icon name={sidebarOpen ? 'chevronLeft' : 'chevronRight'} size={14} />
        </button>

        {/* Logo */}
        <div className="p-4 border-b border-gray-200 dark:border-gray-700">
          <div className="flex items-center gap-3">
            <BrandMark className="w-10 h-10" />
            <span className={`text-lg font-bold text-gray-900 dark:text-white whitespace-nowrap transition-opacity duration-200 ${sidebarOpen ? 'opacity-100' : 'opacity-0'}`}>FINCONTROL</span> 
          </div>
        </div>

        {/* Workspace Selector */}
        {/*
          O BLOCO fica sempre montado (com o botao de gerenciar visivel): ao recolher, so o `select`
          sai de cena. Antes o bloco inteiro aparecia/desaparecia e empurrava o menu de uma vez, o
          que somava ao "pulo" ao abrir/fechar a barra.
        */}
        <div className={`p-3 border-b border-gray-200 dark:border-gray-700 flex items-center gap-2 ${sidebarOpen ? '' : 'justify-center'}`}>
          {sidebarOpen && (
            <select
              value={currentWorkspace.id}
              onChange={(e) => {
                const ws = workspaces.find(w => w.id === e.target.value);
                if (ws) setCurrentWorkspace(ws);
              }}
              className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-white text-sm font-medium"
            >
              {workspaces.map(ws => (
                <option key={ws.id} value={ws.id}>{ws.name}</option>
              ))}
            </select>
          )}
          <button
            onClick={() => setWsModal(true)}
            title="Gerenciar empresas"
            aria-label="Gerenciar empresas"
            className="p-2 rounded-xl border border-gray-200 dark:border-gray-600 text-gray-500 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-colors flex-shrink-0"
          >
            <Icon name="settings" size={16} />
          </button>
        </div>

        {/* Menu */}
        <nav className="flex-1 p-3 space-y-1 overflow-y-auto overflow-x-hidden">
          {isBusiness ? (
            businessMenuGroups.map((group) => (
              <div key={group.label} className="pt-2 first:pt-0">
                <div className="pb-1">
                  <p className={`px-3 text-xs font-semibold text-gray-400 uppercase whitespace-nowrap transition-opacity duration-200 ${sidebarOpen ? 'opacity-100' : 'opacity-0'}`}>{group.label}</p> 
                </div>
                {group.items.map((item) => renderMenuButton(item, () => setCurrentPage(item.id)))}
              </div>
            ))
          ) : (
            menuItems.map((item) => renderMenuButton(item, () => setCurrentPage(item.id)))
          )}
        </nav>

        {/* Bottom */}
        <div className="p-3 border-t border-gray-200 dark:border-gray-700 space-y-1">
          <button
            onClick={() => setCurrentPage('settings')}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
              currentPage === 'settings' ? 'bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300' : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'
            }`}
          >
            <Icon name="settings" size={18} />
            <span className={`whitespace-nowrap transition-opacity duration-200 ${sidebarOpen ? 'opacity-100' : 'opacity-0'}`}>Configurações</span> 
          </button>
        </div>
      </aside>

      {/* Mobile Menu Overlay */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <>
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="lg:hidden fixed inset-0 bg-black/50 z-40" onClick={() => setMobileMenuOpen(false)} />
            <motion.aside initial={{ x: -280 }} animate={{ x: 0 }} exit={{ x: -280 }} className="lg:hidden fixed left-0 top-0 bottom-0 w-72 surface-glass z-50 overflow-y-auto">
              <div className="p-4 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <BrandMark className="w-8 h-8" />
                  <span className="font-bold text-gray-900 dark:text-white">FINCONTROL</span>
                </div>
                <button onClick={() => setMobileMenuOpen(false)} aria-label="Fechar menu" className="p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg"><Icon name="close" size={18} /></button>
              </div>
              <nav className="p-3 space-y-1">
                {isBusiness ? (
                  businessMenuGroups.map((group) => (
                    <div key={group.label} className="pt-2 first:pt-0">
                      <p className="px-3 py-1 text-xs font-semibold text-gray-400 uppercase">{group.label}</p>
                      {group.items.map((item) => (
                        <button
                          key={item.id}
                          onClick={() => { setCurrentPage(item.id); setMobileMenuOpen(false); }}
                          className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                            currentPage === item.id ? 'bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300' : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'
                          }`}
                        >
                          <span className="text-lg">{<Icon name={resolveIcon(item.icon)} size={18} />}</span>
                          <span>{item.label}</span>
                        </button>
                      ))}
                    </div>
                  ))
                ) : (
                  menuItems.map((item) => (
                    <button
                      key={item.id}
                      onClick={() => { setCurrentPage(item.id); setMobileMenuOpen(false); }}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                        currentPage === item.id ? 'bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300' : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'
                      }`}
                    >
                      <span className="text-lg">{<Icon name={resolveIcon(item.icon)} size={18} />}</span>
                      <span>{item.label}</span>
                    </button>
                  ))
                )}
              </nav>
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Top Bar */}
        <header className="h-14 lg:h-16 surface-glass border-b border-gray-200/70 dark:border-gray-700/60 flex items-center justify-between gap-2 px-3 lg:px-6 flex-shrink-0">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <button
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir menu"
              className="lg:hidden p-2 -ml-1 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg shrink-0"
            >
              <svg className="w-5 h-5 text-gray-600 dark:text-gray-300" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" /></svg>
            </button>
            {/*
              Busca compacta no celular: antes a largura fixa (`w-48`) somada aos icones
              estourava a barra e o texto vazava para fora da tela. Aqui ela ocupa o espaco
              que sobrar (`flex-1 min-w-0`) e volta ao tamanho normal a partir de `sm`.
            */}
            <div className="relative flex-1 min-w-0 sm:flex-none">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onFocus={() => setShowSearch(true)}
                onBlur={() => setTimeout(() => setShowSearch(false), 200)}
                placeholder="Buscar..."
                aria-label="Buscar transações, contas e categorias"
                className="w-full sm:w-72 lg:w-96 px-3 sm:px-4 py-2 pl-9 sm:pl-10 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none"
              />
              <svg className="absolute left-3 top-2.5 w-4 h-4 text-gray-400 pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>

              {showSearch && searchQuery.trim().length >= 2 && (
                <div className="fixed left-3 right-3 top-16 z-40 sm:absolute sm:left-0 sm:right-0 sm:top-12 max-h-80 overflow-y-auto p-2 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl shadow-lg">
                  {searchResults.transactions.length === 0 && searchResults.accounts.length === 0 && searchResults.categories.length === 0 ? (
                    <p className="text-sm text-gray-500 p-3">Nenhum resultado encontrado.</p>
                  ) : (
                    <>
                      {searchResults.transactions.map((t) => (
                        <button key={t.id} onClick={() => { setCurrentPage('transactions'); setShowSearch(false); setSearchQuery(''); }} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 text-left">
                          <Icon name="switch" size={14} className="text-gray-400" />
                          <span className="text-sm text-gray-700 dark:text-gray-200 truncate">{t.description}</span>
                        </button>
                      ))}
                      {searchResults.accounts.map((a) => (
                        <button key={a.id} onClick={() => { setCurrentPage('accounts'); setShowSearch(false); setSearchQuery(''); }} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 text-left">
                          <Icon name="landmark" size={14} className="text-gray-400" />
                          <span className="text-sm text-gray-700 dark:text-gray-200 truncate">{a.name}</span>
                        </button>
                      ))}
                      {searchResults.categories.map((c) => (
                        <button key={c.id} onClick={() => { setCurrentPage('transactions'); setShowSearch(false); setSearchQuery(''); }} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 text-left">
                          <Icon name="list" size={14} className="text-gray-400" />
                          <span className="text-sm text-gray-700 dark:text-gray-200 truncate">{c.name}</span>
                        </button>
                      ))}
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
          {/* Ações: nada aqui encolhe (`shrink-0`) — quem cede espaço é a busca. */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <div className="relative" ref={themeMenuRef}>
              <button
                onClick={() => setThemeMenuOpen((open) => !open)}
                title="Tema"
                aria-label="Alterar tema"
                className={`p-2 rounded-xl transition-colors ${themeMenuOpen ? 'bg-gray-100 dark:bg-gray-700' : 'hover:bg-gray-100 dark:hover:bg-gray-700'}`}
              >
                <Icon name={theme === 'violet' ? 'sparkles' : resolvedTheme === 'dark' ? 'moon' : 'sun'} size={18} />
              </button>
              <AnimatePresence>
                {themeMenuOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: -6, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -6, scale: 0.97 }}
                    transition={{ duration: 0.15 }}
                    className="absolute right-0 top-12 z-40 w-44 p-1.5 rounded-2xl border border-gray-200/70 dark:border-gray-700/70 surface-glass shadow-pop"
                  >
                    {THEME_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        onClick={() => { setTheme(opt.value); setThemeMenuOpen(false); }}
                        className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium transition-colors ${
                          theme === opt.value
                            ? 'bg-gradient-to-r from-indigo-500 to-indigo-700 text-white glow-brand'
                            : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
                        }`}
                      >
                        <Icon name={opt.icon} size={16} />
                        <span className="flex-1 text-left">{opt.label}</span>
                        {theme === opt.value && <Icon name="check" size={14} />}
                      </button>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
            <button onClick={() => setCurrentPage('notifications')} aria-label="Notificações" className="relative p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-xl transition-colors">
              <Icon name="bell" size={18} />
              <span className="absolute top-1 right-1 w-2 h-2 bg-red-500 rounded-full"></span>
            </button>
            {/*
              Foto do perfil: o container tem tamanho FIXO e arredondado com `overflow-hidden`,
              e a imagem recebe `aspect-square object-cover`. Sem isso a foto esticava/estourava
              o circulo (o "não aparece direito" no celular).
            */}
            <div className="flex items-center gap-1 sm:gap-2">
              <span className="h-9 w-9 shrink-0 overflow-hidden rounded-full">
                <Avatar
                  src={authUser?.avatarUrl}
                  name={authUser?.name}
                  title={authUser?.email ?? undefined}
                  fallback={initials}
                  className="w-9 h-9 rounded-full bg-indigo-100 dark:bg-indigo-900/30 flex items-center justify-center text-sm font-bold text-indigo-600"
                />
              </span>
              {authConfigured && (
                <button
                  onClick={() => { void signOutUser(); }}
                  title="Sair"
                  aria-label="Sair da conta"
                  className="p-2 rounded-xl hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
                >
                  <Icon name="logout" size={18} />
                </button>
              )}
            </div>
          </div>
        </header>

        {/* Estado da sincronização com o backend (erro de rede / salvando) */}
        <SyncBanner />

        {/* Page Content */}
        <main className="flex-1 overflow-y-auto">
          <motion.div
            key={currentPage}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
            className="mx-auto w-full max-w-[1600px] p-4 sm:p-8 lg:p-10 pb-nav"
          >
            <Suspense
              fallback={
                <div className="flex h-64 items-center justify-center">
                  <Spinner size={24} />
                </div>
              }
            >
              {renderPage()}
            </Suspense>
          </motion.div>
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 bg-white dark:bg-gray-800 border-t border-gray-200 dark:border-gray-700 px-2 pt-2 pb-safe z-30">
        <div className="flex items-center justify-around">
          {[
            ...(isBusiness
              ? [
                  { id: 'dashboard', icon: 'home', label: 'Início' },
                  { id: 'revenues', icon: 'trendingUp', label: 'Receitas' },
                  { id: 'add', icon: 'add', label: 'Novo' },
                  { id: 'receivables', icon: 'dollar', label: 'Receber' },
                  { id: 'settings', icon: 'settings', label: 'Mais' },
                ]
              : [
                  { id: 'dashboard', icon: 'home', label: 'Início' },
                  { id: 'transactions', icon: 'switch', label: 'Transações' },
                  { id: 'add', icon: 'add', label: 'Novo' },
                  { id: 'goals', icon: 'target', label: 'Metas' },
                  { id: 'settings', icon: 'settings', label: 'Mais' },
                ]),
          ].map(item => (
            <button
              key={item.id}
              onClick={() => item.id === 'add' ? setNovaTransacao(true) : setCurrentPage(item.id)}
              aria-label={item.label}
              /*
                `flex-1 min-w-0` + rotulo truncado: com `px-3` e 5 itens os rotulos
                ("Transações") estouravam a barra em telas de 360px.
              */
              className={`flex flex-col items-center gap-0.5 px-1 sm:px-3 py-1 rounded-xl min-w-0 ${
                item.id === 'add'
                  ? 'flex-none w-12 h-12 -mt-6 bg-indigo-600 text-white rounded-2xl shadow-lg justify-center'
                  : currentPage === item.id ? 'flex-1 text-indigo-600' : 'flex-1 text-gray-400'
              }`}
            >
              <span className="text-lg">{<Icon name={resolveIcon(item.icon)} size={18} />}</span>
              {item.id !== 'add' && <span className="text-[11px] sm:text-xs truncate max-w-full">{item.label}</span>}
            </button>
          ))}
        </div>
      </nav>

      {/*
       * O "+" do menu inferior abre ESTA janela (nao a secao): ao salvar, `onSaved` leva para a
       * secao de Transacoes; ao cancelar, nada muda.
       */}
      <TransactionFormModal
        isOpen={novaTransacao}
        onClose={() => setNovaTransacao(false)}
        onSaved={() => setCurrentPage('transactions')}
      />

      <WorkspaceManagerModal isOpen={wsModal} onClose={() => setWsModal(false)} />
    </div>
  );
};
// 🎨 [FIM: COMPONENTE - MAINLAYOUT]

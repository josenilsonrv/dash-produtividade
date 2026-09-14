import { renderToString } from 'react-dom/server';
import App from '../src/App.tsx';
import { AppProvider } from '../src/context/AppContext.tsx';
import {
  AccountsPage,
  AIAssistantPage,
  BudgetPage,
  CashFlowPage,
  ClientsPage,
  Dashboard,
  DREPage,
  InvestmentsPage,
  MainLayout,
  NotificationsPage,
  ReportsPage,
  SettingsPage,
} from '../src/App.tsx';

import { ExpensesPage, FixedExpensesPage, VariableExpensesPage } from '../src/pages/ExpensesPage.tsx';
import { RevenuesPage } from '../src/pages/RevenuesPage.tsx';
import { CreditCardsPage } from '../src/pages/CreditCardsPage.tsx';
import { CostCentersPage } from '../src/pages/CostCentersPage.tsx';
import { RecurringPage } from '../src/pages/RecurringPage.tsx';
import { PatrimonyPage } from '../src/pages/PatrimonyPage.tsx';
import { ReconciliationPage } from '../src/pages/ReconciliationPage.tsx';
import { GoalsPage } from '../src/pages/GoalsPage.tsx';
import { EmployeesPage } from '../src/pages/EmployeesPage.tsx';
import { ProLaborePage } from '../src/pages/ProLaborePage.tsx';
import { InventoryPage } from '../src/pages/InventoryPage.tsx';
import { ProfitDistributionPage } from '../src/pages/ProfitDistributionPage.tsx';
import { TransactionsPage } from '../src/pages/TransactionsPage.tsx';
import { StatementPage } from '../src/pages/StatementPage.tsx';
import { InstallmentsPage } from '../src/pages/InstallmentsPage.tsx';
import { ReceivablesPage } from '../src/pages/ReceivablesPage.tsx';
import { TaxPlanningPage } from '../src/pages/TaxPlanningPage.tsx';
import { ImportPage } from '../src/pages/ImportPage.tsx';

/**
 * Smoke test de RENDER: monta cada tela em Node (SSR) para garantir que
 * nenhuma explode na inicialização — o tipo de falha que deixa a tela em branco.
 *
 * Uso: `npm run smoke`
 */

// Stubs mínimos: o app usa localStorage/document e aqui não há navegador.
const store = new Map<string, string>();
(globalThis as unknown as { localStorage: unknown }).localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => { store.set(key, value); },
  removeItem: (key: string) => { store.delete(key); },
  clear: () => store.clear(),
  key: (index: number) => Array.from(store.keys())[index] ?? null,
  get length() { return store.size; },
};
(globalThis as unknown as { document: unknown }).document = {
  documentElement: { classList: { toggle: () => {}, add: () => {}, remove: () => {} } },
};

const pages: Record<string, React.ComponentType> = {
  MainLayout,
  // Telas definidas em `src/App.tsx`
  Dashboard,
  AccountsPage,
  BudgetPage,
  InvestmentsPage,
  ReportsPage,
  NotificationsPage,
  SettingsPage,
  ClientsPage,
  CashFlowPage,
  DREPage,
  // Mantida no código porém desativada para o usuário (AI_ASSISTANT_ENABLED = false):
  // renderizar aqui é rede de segurança contra tela branca, não exposição ao usuário.
  AIAssistantPage,
  // Telas de `src/pages/`
  ExpensesPage,
  FixedExpensesPage,
  VariableExpensesPage,
  RevenuesPage,
  CreditCardsPage,
  CostCentersPage,
  RecurringPage,
  PatrimonyPage,
  ReconciliationPage,
  GoalsPage,
  EmployeesPage,
  ProLaborePage,
  InventoryPage,
  ProfitDistributionPage,
  TransactionsPage,
  StatementPage,
  InstallmentsPage,
  ReceivablesPage,
  TaxPlanningPage,
  ImportPage,
};

let failures = 0;

/** HTML de cada tela renderizada — usado também pelas guardas abaixo. */
const rendered = new Map<string, string>();

Object.entries(pages).forEach(([name, Page]) => {
  try {
    const html = renderToString(
      <AppProvider>
        <Page />
      </AppProvider>,
    );
    rendered.set(name, html);
    console.log(`OK    ${name} (${html.length})`);
  } catch (error) {
    failures += 1;
    console.error(`FAIL  ${name} ->`, error instanceof Error ? error.message : error);
  }
});

/*
 * GUARDAS DE DECISÃO DE PRODUTO
 *
 * Existem funcionalidades mantidas no código porém DESATIVADAS para o usuário (ver
 * "Funcionalidades desativadas por decisão" em docs/frontend.md). Estas verificações
 * quebram o smoke se alguém ligar uma flag sem a integração correspondente — assim a
 * decisão não depende de alguém lembrar de conferir.
 */
const appHtml = renderToString(<App />);
const guards: { nome: string; html: string; proibido: string }[] = [
  {
    nome: 'Assistente IA ausente do menu',
    html: rendered.get('MainLayout') ?? '',
    proibido: 'Assistente',
  },
  {
    nome: 'Tela de login de demonstração oculta',
    html: appHtml,
    proibido: 'Demo: Clique em',
  },
  {
    nome: 'Seção "Segurança" (senha/2FA/sessões) oculta',
    html: rendered.get('SettingsPage') ?? '',
    proibido: 'Sessões ativas',
  },
  {
    nome: 'Seletor de idioma inerte removido',
    html: rendered.get('SettingsPage') ?? '',
    proibido: 'Português (Brasil)',
  },
];

guards.forEach(({ nome, html, proibido }) => {
  if (html.includes(proibido)) {
    failures += 1;
    console.error(`FAIL  ${nome} -> encontrou "${proibido}" na tela`);
  } else {
    console.log(`OK    ${nome}`);
  }
});

console.log(failures === 0 ? '\nALL PAGES OK' : `\n${failures} TELA(S) COM ERRO`);
process.exitCode = failures === 0 ? 0 : 1;

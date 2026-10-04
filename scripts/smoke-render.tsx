// 🧪 [INÍCIO: SCRIPT - SMOKE RENDER]
import { renderToString } from 'react-dom/server';
import App from '../src/App.tsx';
import { AppProvider } from '../src/context/AppContext.tsx';
import { AuthProvider } from '../src/context/AuthContext.tsx';
import { MainLayout } from '../src/components/layout/MainLayout.tsx';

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
import { NotificationsPage } from '../src/pages/NotificationsPage.tsx';
import { CashFlowPage } from '../src/pages/CashFlowPage.tsx';
import { DREPage } from '../src/pages/DREPage.tsx';
import { InvestmentsPage } from '../src/pages/InvestmentsPage.tsx';
import { ReportsPage } from '../src/pages/ReportsPage.tsx';
import { BudgetPage } from '../src/pages/BudgetPage.tsx';
import { AccountsPage } from '../src/pages/AccountsPage.tsx';
import { ClientsPage } from '../src/pages/ClientsPage.tsx';
import { AIAssistantPage } from '../src/pages/AIAssistantPage.tsx';
import { LoginPage } from '../src/pages/LoginPage.tsx';
import { Dashboard } from '../src/pages/DashboardPage.tsx';
import { SettingsPage } from '../src/pages/SettingsPage.tsx';
import { supabaseConfigured } from '../src/services/supabase.ts';
import { StatusDoLote } from '../src/components/import/StatusDoLote.tsx';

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
  // Tela de login: sem Supabase configurado (o caso aqui) ela deve AVISAR que o login
  // não está configurado, em vez de renderizar um formulário que não autentica nada.
  LoginPage,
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
      // A ordem espelha a do app real: o portão de sessão fica ACIMA do AppProvider.
      <AuthProvider>
        <AppProvider>
          <Page />
        </AppProvider>
      </AuthProvider>,
    );
    rendered.set(name, html);
    console.log(`OK    ${name} (${html.length})`);
  } catch (error) {
    failures += 1;
    console.error(`FAIL  ${name} ->`, error instanceof Error ? error.message : error);
  }
});

/*
 * GUARDA DE AMBIENTE
 *
 * O smoke mede HTML e guarda decisões de produto, então ele exige ambiente PRÓPRIO (sem
 * Supabase): é o que o `.env.smoke` declara e o que o `vite.config.ts` força no modo smoke.
 * Sem esta checagem, uma variável do host que escapasse apareceria como "bytes diferentes" —
 * foi o que aconteceu no build do Cloudflare Pages: a tela de login saiu como FORMULÁRIO
 * (4912 bytes em vez de 1005) e a guarda "avisa em vez de fingir" reprovou o deploy do site.
 */
if (supabaseConfigured) {
  failures += 1;
  console.error(
    'FAIL  Ambiente do smoke: Supabase configurado — uma VITE_* do host venceu o `.env.smoke`. ' +
      'Assim o smoke deixa de ser comparável entre máquinas.',
  );
} else {
  console.log('OK    Ambiente do smoke sem Supabase (login desligado, como o `.env.smoke` declara)');
}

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
    nome: 'Sem resquício do login de demonstração',
    html: appHtml,
    proibido: 'Demo: Clique em',
  },
  {
    nome: 'Sem Supabase configurado o app entra direto (desenvolvimento e testes)',
    html: appHtml,
    proibido: 'Login não configurado',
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

/*
 * GUARDAS DE PRESENÇA
 *
 * O contrário das anteriores: exigem que um texto EXISTA. Sem Supabase configurado (que
 * é o caso no smoke), a tela de login precisa AVISAR que o login não está configurado —
 * em vez de exibir um formulário que não autentica nada.
 */
const exigidas: { nome: string; html: string; esperado: string }[] = [
  {
    nome: 'Login sem configuração avisa em vez de fingir',
    html: rendered.get('LoginPage') ?? '',
    esperado: 'Login não configurado',
  },
];

exigidas.forEach(({ nome, html, esperado }) => {
  if (html.includes(esperado)) {
    console.log(`OK    ${nome}`);
  } else {
    failures += 1;
    console.error(`FAIL  ${nome} -> não encontrou "${esperado}" na tela`);
  }
});

/*
 * GUARDA DO ESTADO "PROCESSANDO" (F2)
 *
 * O caminho assíncrono (lote na fila) só aparece com um `jobId` vindo do servidor — impossível
 * no smoke, que roda sem backend. Por isso o estado vive num componente APRESENTACIONAL
 * (`StatusDoLote`) e aqui ele é renderizado com um `jobId` MOCKADO. Sem esta guarda, uma mudança
 * no rótulo ou na condição de exibição passaria sem nenhum teste.
 */
const statusDoLoteHtml = renderToString(
  <StatusDoLote
    enviando
    vaiParaAFila
    processando={{
      jobId: 'job-teste',
      status: 'processing',
      stage: 'writing',
      total: 10,
      processed: 7,
      found: 10,
      imported: 6,
      duplicates: 1,
      ignored: 0,
      possible: 0,
      errors: 0,
    }}
  />,
);

if (
  statusDoLoteHtml.includes('Gravando os lançamentos') &&
  statusDoLoteHtml.includes('7 de 10') &&
  statusDoLoteHtml.includes('(70%)')
) {
  console.log('OK    Estado "Processando" renderiza etapa e progresso com jobId mockado');
} else {
  failures += 1;
  console.error('FAIL  Estado "Processando" não renderizou a etapa e o progresso esperados');
}

console.log(failures === 0 ? '\nALL PAGES OK' : `\n${failures} TELA(S) COM ERRO`);
process.exitCode = failures === 0 ? 0 : 1;
// 🧪 [FIM: SCRIPT - SMOKE RENDER]

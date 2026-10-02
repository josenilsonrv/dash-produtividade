// ⚙️ [INÍCIO: LIB - PAGINARECURSOS]
/**
 * Quais COLEÇÕES cada tela precisa (T3 — "carregamento de páginas").
 *
 * O boot hidrata só o NÚCLEO (`services/db.ts::RECURSOS_ESSENCIAIS`); o resto é lido quando a tela
 * é aberta — o `MainLayout` chama `garantirRecursos` com a lista daqui. Sem isto, o app baixaria as
 * 28 coleções (transações inteiras, lotes, estoque...) só para mostrar o Dashboard.
 *
 * A chave é o `currentPage` (o mesmo do `switch` do `MainLayout`). Este arquivo é a fonte da
 * verdade e `paginaRecursos.test.ts` trava a lista contra o `switch` do `MainLayout` — esquecer uma
 * tela reprova o teste em vez de deixar a tela vazia em silêncio.
 */
export const RECURSOS_DA_PAGINA: Record<string, string[]> = {
  dashboard: ['transactions', 'accounts', 'cards', 'categories', 'goals', 'investments', 'receivables', 'patrimonyItems', 'cardStatementPayments'],
  transactions: ['categories', 'accounts'],
  expenses: ['transactions', 'categories', 'accounts', 'costCenters'],
  costs: ['transactions', 'categories', 'accounts', 'costCenters'],
  fixedExpenses: ['transactions', 'categories', 'accounts', 'costCenters'],
  variableExpenses: ['transactions', 'categories', 'accounts', 'costCenters'],
  costCenters: ['transactions', 'categories', 'costCenters'],
  recurring: ['transactions', 'categories', 'accounts', 'recurrenceRules'],
  patrimony: ['accounts', 'investments', 'cards', 'transactions', 'patrimonyItems', 'cardStatementPayments'],
  reconciliation: ['transactions', 'accounts', 'importJobs'],
  accounts: ['accounts', 'transactions'],
  cards: ['cards', 'transactions', 'cardStatementPayments'],
  budget: ['budgets', 'categories', 'transactions'],
  goals: ['goals', 'goalMovements'],
  investments: ['investments'],
  import: ['importJobs', 'transactions', 'categories'],
  reports: ['transactions'],
  assistant: ['transactions', 'accounts', 'categories', 'goals', 'investments'],
  notifications: ['notifications'],
  settings: ['categories', 'categoryRules', 'categoryKeywords', 'costCenters'],
  clients: ['clients', 'receivables'],
  cashflow: ['accounts'],
  dre: ['transactions', 'categories', 'costCenters'],
  revenues: ['transactions', 'categories', 'accounts'],
  installments: ['transactions', 'categories', 'cards', 'cardStatementPayments'],
  statement: ['accounts', 'categories'],
  receivables: ['clients', 'receivables', 'accounts', 'categories', 'transactions'],
  collaborators: ['employees', 'costCenters', 'accounts', 'categories'],
  proLabore: ['proLaboreList', 'accounts', 'costCenters', 'categories', 'transactions'],
  inventory: ['inventoryProducts', 'inventoryMovements', 'transactions', 'accounts', 'categories'],
  profitDistribution: ['profitDistributions', 'transactions', 'categories', 'accounts'],
  taxPlanning: ['taxProfiles', 'transactions', 'categories', 'proLaboreList', 'employees'],
};
// ⚙️ [FIM: LIB - PAGINARECURSOS]

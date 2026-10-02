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
  dashboard: ['accounts', 'cards', 'categories', 'goals', 'investments', 'receivables', 'patrimonyItems', 'cardStatementPayments'],
  transactions: ['categories', 'accounts'],
  expenses: ['categories', 'accounts', 'costCenters'],
  costs: ['categories', 'accounts', 'costCenters'],
  fixedExpenses: ['categories', 'accounts', 'costCenters'],
  variableExpenses: ['categories', 'accounts', 'costCenters'],
  costCenters: ['categories', 'costCenters'],
  recurring: ['categories', 'accounts', 'recurrenceRules'],
  patrimony: ['accounts', 'investments', 'patrimonyItems'],
  reconciliation: ['accounts', 'importJobs'],
  accounts: ['accounts'],
  cards: ['cards', 'cardStatementPayments'],
  budget: ['budgets', 'categories'],
  goals: ['goals', 'goalMovements'],
  investments: ['investments'],
  import: ['importJobs', 'categories'],
  reports: ['categories', 'costCenters', 'cards', 'accounts', 'investments', 'patrimonyItems', 'cardStatementPayments'],
  assistant: ['accounts', 'categories', 'goals', 'investments'],
  notifications: ['notifications'],
  settings: ['categories', 'categoryRules', 'categoryKeywords', 'costCenters'],
  clients: ['clients', 'receivables'],
  cashflow: ['accounts'],
  dre: ['categories', 'costCenters'],
  revenues: ['categories', 'accounts'],
  installments: ['categories'],
  statement: ['accounts', 'categories'],
  receivables: ['clients', 'receivables', 'accounts', 'categories'],
  collaborators: ['employees', 'costCenters', 'accounts', 'categories'],
  proLabore: ['proLaboreList', 'accounts', 'costCenters', 'categories'],
  inventory: ['inventoryProducts', 'inventoryMovements', 'accounts', 'categories'],
  profitDistribution: ['profitDistributions', 'categories', 'accounts'],
  taxPlanning: ['taxProfiles', 'categories', 'proLaboreList', 'employees'],
};
// ⚙️ [FIM: LIB - PAGINARECURSOS]

// ⚙️ [INÍCIO: LIB - FINANCECONFIG]
import type { Workspace } from '../types/index.ts';

/**
 * Rótulos e recursos específicos de cada ambiente (Pessoal x Empresa).
 *
 * As telas são as MESMAS — apenas a configuração muda. Isso evita duplicar
 * componentes só para trocar "Despesas" por "Custos" (§61 do Prompt Mestre).
 */
// ⚙️ [INÍCIO: LIB - FINANCECONFIG - EXPENSES SCREEN CONFIG]
export interface ExpensesScreenConfig {
  title: string;
  description: string;
  itemSingular: string;
  quickEntryTitle: string;
  allTab: string;
  fixedTab: string;
  variableTab: string;
  typeLabel: string;
  fixedLabel: string;
  variableLabel: string;
  /** Na Empresa o lançamento também pede o centro de custo (§28/§29). */
  useCostCenter: boolean;
  metrics: { total: string; fixed: string; variable: string };
}
// ⚙️ [FIM: LIB - FINANCECONFIG - EXPENSES SCREEN CONFIG]

// ⚙️ [INÍCIO: LIB - FINANCECONFIG - REVENUES SCREEN CONFIG]
export interface RevenuesScreenConfig {
  title: string;
  description: string;
  itemSingular: string;
  quickEntryTitle: string;
  metrics: { received: string; open: string; overdue: string };
}
// ⚙️ [FIM: LIB - FINANCECONFIG - REVENUES SCREEN CONFIG]

// ⚙️ [INÍCIO: LIB - FINANCECONFIG - WORKSPACE CONFIG]
export interface WorkspaceConfig {
  type: Workspace['type'];
  /** "Saldo" no Pessoal, "Caixa" na Empresa. */
  balanceLabel: string;
  revenues: RevenuesScreenConfig;
  expenses: ExpensesScreenConfig;
}

const PERSONAL: WorkspaceConfig = {
  type: 'personal',
  balanceLabel: 'Saldo',
  revenues: {
    title: 'Recebimentos',
    description: 'Entradas de caixa do workspace ativo',
    itemSingular: 'recebimento',
    quickEntryTitle: 'Novo Recebimento',
    metrics: { received: 'Recebido', open: 'A receber', overdue: 'Vencido' },
  },
  expenses: {
    title: 'Despesas',
    description: 'Despesas fixas e variáveis do workspace ativo',
    itemSingular: 'despesa',
    quickEntryTitle: 'Nova Despesa',
    allTab: 'Todas',
    fixedTab: 'Fixas',
    variableTab: 'Variáveis',
    typeLabel: 'Tipo',
    fixedLabel: 'Fixa',
    variableLabel: 'Variável',
    useCostCenter: false,
    metrics: { total: 'Total', fixed: 'Fixas', variable: 'Variáveis' },
  },
};

const BUSINESS: WorkspaceConfig = {
  type: 'business',
  balanceLabel: 'Caixa',
  revenues: {
    title: 'Receitas',
    description: 'Faturamento e recebíveis do workspace ativo',
    itemSingular: 'receita',
    quickEntryTitle: 'Nova Receita',
    metrics: { received: 'Recebido', open: 'A receber', overdue: 'Vencido' },
  },
  expenses: {
    title: 'Custos',
    description: 'Custos fixos e variáveis do workspace ativo',
    itemSingular: 'custo',
    quickEntryTitle: 'Novo Custo',
    allTab: 'Todos',
    fixedTab: 'Fixos',
    variableTab: 'Variáveis',
    typeLabel: 'Tipo',
    fixedLabel: 'Fixo',
    variableLabel: 'Variável',
    useCostCenter: true,
    metrics: { total: 'Total', fixed: 'Fixos', variable: 'Variáveis' },
  },
};

/** Configuração do ambiente a partir do tipo de workspace. */
export const getWorkspaceConfig = (type: Workspace['type']): WorkspaceConfig =>
  type === 'business' ? BUSINESS : PERSONAL;
// ⚙️ [FIM: LIB - FINANCECONFIG - WORKSPACE CONFIG]
// ⚙️ [FIM: LIB - FINANCECONFIG]

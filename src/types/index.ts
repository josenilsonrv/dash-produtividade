// ⚙️ [INÍCIO: TIPOS - INDEX]
import type { IconName } from '../lib/icons.tsx';
import type { DuplicateLevel } from '../lib/importDedup.ts';
// ============ DOMAIN TYPES ============

// ⚙️ [INÍCIO: TIPOS - INDEX - SUBCATEGORY]
export interface Subcategory {
  id: string;
  name: string;
}
// ⚙️ [FIM: TIPOS - INDEX - SUBCATEGORY]

// ⚙️ [INÍCIO: TIPOS - INDEX - TRANSACTION]
export interface Transaction {
  id: string;
  workspaceId?: string;
  type: 'income' | 'expense' | 'transfer';
  description: string;
  amount: number;
  date: string;
  categoryId: string;
  subcategoryId?: string;
  /** Centro de custo (Empresa). Classificação gerencial, como `isFixed`. */
  costCenterId?: string;
  accountId: string;
  /**
   * CONTA DE ORIGEM ORIGINAL (§50): a conta que a linha tinha ao ENTRAR (import/manual). A conta
   * ATUAL (`accountId`) passou a ser **organização do usuário** — ajustá-la marca `userEdited` e
   * move o efeito no saldo; este é o valor de ORIGEM, mostrado em "Dados originais (import)".
   * Nunca se reescreve.
   */
  originalAccountId?: string;
  toAccountId?: string;
  cardId?: string;
  status: 'paid' | 'pending' | 'overdue' | 'cancelled';
  tags: string[];
  notes?: string;
  isFixed: boolean;
  isRecurring?: boolean;
  installmentGroup?: string;
  installmentNumber?: number;
  installmentTotal?: number;
  /** Regra que originou este lançamento (quando gerado por recorrência). */
  recurrenceId?: string;
  /** Data da ocorrência gerada (`YYYY-MM-DD`) — junto com `recurrenceId` garante a idempotência. */
  occurrenceDate?: string;
  /**
   * INSTANTE da transação, **com hora** (ISO do provedor) — é o que o Histórico de Importações
   * mostra na coluna "Hora". O `date` continua sendo o dia (`YYYY-MM-DD`) usado por toda a regra
   * de negócio. Vazio nos lançamentos que não têm hora (arquivo/manual) ou gravados antes disso.
   */
  occurredAt?: string;
  /** Lote de importação que trouxe este lançamento. */
  importJobId?: string;
  /** Identificador externo (banco/Open Finance) — prioridade máxima na deduplicação. */
  externalId?: string;
  /** FITID do OFX — segunda prioridade na deduplicação. */
  fitid?: string;
  /**
   * MOVIMENTAÇÃO DE PATRIMÔNIO (§Saldo / §22): o lançamento VINCULADO a uma subcategoria —
   * meta (`goalId`), investimento (`investmentId`) ou item de patrimônio (`patrimonyItemId`).
   *
   * Aporte/resgate nascem `transfer` (neutros no resultado: o dinheiro só mudou de lugar) e o
   * rendimento nasce `income` com a categoria escolhida. É o vínculo que permite mostrar o
   * histórico da subcategoria e separar a "Movimentação de patrimônio do mês" das receitas e
   * despesas no Dashboard.
   */
  goalId?: string;
  investmentId?: string;
  patrimonyItemId?: string;
  /**
   * PAGAMENTO DE FATURA (§D2): o lançamento VINCULADO que sai da conta ao pagar a fatura.
   *
   * Nasce `transfer` — NEUTRO em receitas/despesas, porque as compras do ciclo JÁ eram as despesas.
   * Não confundir com `cardId`, que significa "compra NO cartão" (e não move a conta).
   */
  cardStatementPaymentId?: string;
  /**
   * NOME ORIGINAL (§53): a legenda que veio do provedor/arquivo — ou o próprio título, quando o
   * lançamento foi digitado. Gravado uma vez e **nunca** alterado: renomear o título não apaga de
   * onde o texto veio. É o que a janela de edição mostra e o que o "Restaurar" devolve.
   */
  originalDescription?: string;
  /**
   * O usuário assumiu o título/categoria/anotações deste lançamento (§50). Daqui em diante
   * nenhum reprocesso (pareamento, dedup, reaplicação de regras) sobrescreve a escolha dele.
   */
  userEdited?: boolean;
  /** Conciliação (§44): `false` = importado e ainda não conferido. */
  reconciled?: boolean;
  /**
   * Fatores de contraparte detectados pela sincronização (§45): estabelecimento, pessoa
   * do Pix ou instituição (usada quando o nome é o do próprio titular). É por eles que a
   * categorização persistente funciona, sem depender da legenda.
   */
  counterparties?: Counterparty[];
  /**
   * De onde veio a categoria: `manual` é escolha do usuário, `system` é decisão de uma ação de
   * sistema (folha/estoque/lucros/recebíveis) — nenhuma das duas é sobrescrita. `detected` é a
   * decisão que o app tomou ao RECONHECER uma transferência entre contas próprias (§47).
   */
  categorySource?:
    | 'provider'
    | 'keyword'
    | 'rule'
    | 'learned'
    | 'fallback'
    | 'detected'
    | 'manual'
    | 'system'
    | '';
  /**
   * ORIGEM do lançamento (§46) — a base da rastreabilidade de ponta a ponta:
   * digitado à mão, importado de arquivo ou sincronizado de um provedor.
   */
  source?: TransactionSource;
}

/** Origem de um lançamento (§46). */
// ⚙️ [FIM: TIPOS - INDEX - TRANSACTION]
// ⚙️ [INÍCIO: TIPOS - INDEX - TRANSACTION SOURCE]
export type TransactionSource =
  | 'manual'
  | 'ofx'
  | 'csv'
  | 'xlsx'
  | 'pdf'
  | 'mercadopago'
  | 'openfinance'
  | 'recurrence'
  /** Gerado pelo recebimento de uma Conta a Receber (§49). */
  | 'receivable'
  /** Gerado pelo registro de uma Distribuição de Lucros (§49). */
  | 'profit'
  // Calculados pelo PRÓPRIO app a partir de um cadastro (não vieram de fora): estoque (§54) e
  // folha (§55). Ficam fora da trava de dado importado (§50).
  | 'stock'
  | 'payroll';

/** Fator de contraparte de um lançamento (contrato canônico MP ↔ Open Finance). */
// ⚙️ [FIM: TIPOS - INDEX - TRANSACTION SOURCE]
// ⚙️ [INÍCIO: TIPOS - INDEX - COUNTERPARTY]
export interface Counterparty {
  kind: 'merchant' | 'person' | 'institution' | 'unknown';
  name: string;
  /** Identidade estável quando existe (CNPJ, documento, id do provedor). */
  id?: string;
  source?: string;
  confidence?: 'high' | 'low';
}

/**
 * Regra de categorização PERSISTENTE (§45): "todo lançamento deste estabelecimento /
 * pessoa / instituição é desta categoria". Aponta para `categoryId`, nunca para o nome da
 * categoria — renomear não quebra e excluir a categoria remove a regra em cascata.
 */
// ⚙️ [FIM: TIPOS - INDEX - COUNTERPARTY]
// ⚙️ [INÍCIO: TIPOS - INDEX - CATEGORY RULE]
export interface CategoryRule {
  id: string;
  userId?: string;
  kind: Counterparty['kind'] | '';
  pattern: string;
  matchKey: string;
  aliases: string[];
  counterpartyId?: string;
  categoryId: string;
  /**
   * `income`/`expense`/`both` (regra de categoria) ou **`transfer`** (§47): quando a transferência
   * entre contas próprias é ensinada, a regra também guarda `toAccountId` e as próximas
   * importações que casarem entram como `transfer` apontando para essa conta.
   */
  type: 'income' | 'expense' | 'both' | 'transfer';
  /**
   * Conta de ORIGEM quando `type === 'transfer'` (§47); nulo nas regras de categoria normais.
   * Ensina de ONDE sai o dinheiro: as próximas importações que casarem entram como `transfer` com
   * essa origem e, com `applyNow`, o histórico de mesma nomenclatura é convertido junto.
   */
  accountId?: string;
  /** Conta de DESTINO quando `type === 'transfer'`; nulo nas regras de categoria normais. */
  toAccountId?: string;
  /**
   * SEMÂNTICA de investimento/pote ensinada (§45): `resgate` ou `aplicacao`. As próximas
   * importações que casarem entram com a etiqueta em `tags` — e, quando as duas pontas forem a
   * MESMA conta, nascem NEUTRAS (nem receita, nem saldo). Nulo na transferência comum.
   */
  transferKind?: 'resgate' | 'aplicacao' | null;
  source: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Entrada para criar uma regra de categorização persistente (§45). */
// ⚙️ [FIM: TIPOS - INDEX - CATEGORY RULE]
// ⚙️ [INÍCIO: TIPOS - INDEX - CATEGORY RULE INPUT]
export interface CategoryRuleInput {
  kind: Counterparty['kind'] | '';
  pattern: string;
  categoryId: string;
  type?: CategoryRule['type'];
  /** Conta de ORIGEM quando a regra é uma transferência (`type: 'transfer'`, §47). */
  accountId?: string;
  /** Conta de DESTINO quando a regra é uma transferência (`type: 'transfer'`, §47). */
  toAccountId?: string;
  /** Semântica ensinada (`resgate`/`aplicacao`) — só vale com `type: 'transfer'` (§45). */
  transferKind?: 'resgate' | 'aplicacao';
  source?: string;
  counterpartyId?: string;
  /** Aplica também aos lançamentos JÁ existentes que casam com a regra. */
  applyNow?: boolean;
}
// ⚙️ [FIM: TIPOS - INDEX - CATEGORY RULE INPUT]


// ⚙️ [INÍCIO: TIPOS - INDEX - ACCOUNT]
export interface Account {
  id: string;
  workspaceId?: string;
  name: string;
  institution: string;
  type: 'checking' | 'savings' | 'digital' | 'cash' | 'investment';
  balance: number;
  color: string;
  icon: IconName;
  currency: string;
  /**
   * QUEM MANDA NO SALDO (§48): `app` (o app soma os lançamentos) ou `institution` (o banco
   * informa o saldo, no Open Finance). Contas do banco não são ajustadas por edição/movimento.
   */
  balanceSource?: 'app' | 'institution';
  /**
   * DIAGNÓSTICO DE DIVERGÊNCIA (§51) — só em conta `institution`.
   *
   * `balanceAnchor`/`balanceAnchorDate`: a última foto que o banco mandou. A cada nova foto o
   * backend reconstrói o esperado (âncora + lançamentos pagos depois dela) e guarda:
   * `balanceDivergence` (`banco - esperado`) e `balanceCheckedAt` (quando conferiu).
   *
   * `null`/ausente = **ainda não conferido**, que é diferente de "está certo".
   */
  balanceAnchor?: number | null;
  balanceAnchorDate?: string | null;
  balanceCheckedAt?: string | null;
  balanceDivergence?: number | null;
}
// ⚙️ [FIM: TIPOS - INDEX - ACCOUNT]

// ⚙️ [INÍCIO: TIPOS - INDEX - CREDIT CARD]
export interface CreditCard {
  id: string;
  workspaceId?: string;
  name: string;
  bank: string;
  brand: string;
  limit: number;
  closingDay: number;
  dueDay: number;
  last4: string;
  color: string;
  accountId: string;
  /**
   * Id na instituição de origem (Open Finance). Presente = cartão SINCRONIZADO: importar o PDF
   * da fatura pode duplicar compras já baixadas — a tela avisa (§P4).
   */
  externalId?: string;
}
// ⚙️ [FIM: TIPOS - INDEX - CREDIT CARD]

// ⚙️ [INÍCIO: TIPOS - INDEX - CATEGORY]
export interface Category {
  id: string;
  name: string;
  icon: IconName;
  color: string;
  /**
   * Tipo da categoria: saída (`expense`), entrada (`income`), **transferência entre contas**
   * (`transfer`) ou ambas (`both`). A transferência NÃO é receita nem despesa — dinheiro que só
   * mudou de lugar —, por isso tem tipo próprio: só ela aparece no seletor de categoria dos
   * lançamentos com tipo `transfer` (ver `TransactionFields`).
   */
  type: 'income' | 'expense' | 'transfer' | 'both';
  /**
   * Chave ESTÁVEL das categorias padrão (§48) — o de/para de palavras-chave resolve por ela,
   * então renomear a categoria não quebra o heurístico embutido. Vazia nas criadas pelo usuário.
   */
  categoryKey?: string;
  subcategories: Subcategory[];
}

/**
 * DICIONÁRIO de palavras-chave (§P12): o de/para palavra -> categoria como **dado**, semeado no
 * servidor e lido pelos DOIS lados (cache hidratado no boot, como `categories`).
 *
 * - `term` já vem normalizado (minúsculo, sem acento, sem pontuação);
 * - `categoryKey` é a chave ESTÁVEL da categoria (nunca o nome);
 * - `priority` é a ordem (menor primeiro: "mercado livre" antes de "mercado");
 * - `type` limita a palavra a receita/despesa (`both` vale para os dois);
 * - `active=false` desliga a palavra sem apagá-la.
 */
// ⚙️ [FIM: TIPOS - INDEX - CATEGORY]
// ⚙️ [INÍCIO: TIPOS - INDEX - CATEGORY KEYWORD]
export interface CategoryKeyword {
  id: string;
  term: string;
  categoryKey: string;
  priority: number;
  type: 'income' | 'expense' | 'both';
  active: boolean;
}

/** Centro de custo (Empresa): agrupador gerencial independente da categoria (§29). */
// ⚙️ [FIM: TIPOS - INDEX - CATEGORY KEYWORD]
// ⚙️ [INÍCIO: TIPOS - INDEX - COST CENTER]
export interface CostCenter {
  id: string;
  workspaceId?: string;
  name: string;
  color?: string;
  icon?: IconName;
}
// ⚙️ [FIM: TIPOS - INDEX - COST CENTER]

// ⚙️ [INÍCIO: TIPOS - INDEX - BUDGET]
export interface Budget {
  id: string;
  workspaceId?: string;
  categoryId: string;
  amount: number;
  period: 'monthly';
}
// ⚙️ [FIM: TIPOS - INDEX - BUDGET]

// ⚙️ [INÍCIO: TIPOS - INDEX - GOAL]
export interface Goal {
  id: string;
  workspaceId?: string;
  name: string;
  targetAmount: number;
  currentAmount: number;
  deadline: string;
  accountId?: string;
  priority: 'low' | 'medium' | 'high';
  icon: IconName;
  color: string;
}
// ⚙️ [FIM: TIPOS - INDEX - GOAL]

// ⚙️ [INÍCIO: TIPOS - INDEX - GOAL MOVEMENT TYPE]
export type GoalMovementType = 'deposit' | 'withdrawal';

/**
 * Movimentação de meta/cofrinho (§18).
 * NÃO é receita nem despesa: apenas move dinheiro entre a conta e a reserva.
 */
// ⚙️ [FIM: TIPOS - INDEX - GOAL MOVEMENT TYPE]
// ⚙️ [INÍCIO: TIPOS - INDEX - GOAL MOVEMENT]
export interface GoalMovement {
  id: string;
  workspaceId?: string;
  goalId: string;
  type: GoalMovementType;
  amount: number;
  date: string;
  accountId?: string;
  /**
   * LANCAMENTO VINCULADO (§22): id do lançamento criado em Transações na MESMA operação do
   * servidor (depósito/retirada mexe na meta E no saldo da conta juntas). É o caminho de volta
   * para desfazer a movimentação pelo próprio lançamento. Ausente em movimentações antigas.
   */
  transactionId?: string;
}
// ⚙️ [FIM: TIPOS - INDEX - GOAL MOVEMENT]

// ⚙️ [INÍCIO: TIPOS - INDEX - GOAL MOVEMENT INPUT]
export interface GoalMovementInput {
  goalId: string;
  type: GoalMovementType;
  amount: number;
  date?: string;
  accountId?: string;
}
// ⚙️ [FIM: TIPOS - INDEX - GOAL MOVEMENT INPUT]

// ⚙️ [INÍCIO: TIPOS - INDEX - PREVISAO DA META]
/**
 * SITUAÇÃO da meta, decidida pelos DEPÓSITOS e pelo PRAZO (`src/lib/metas.ts` / espelho em
 * `backend/app/domain/goals.py`). A mesma situação pinta a barra e o chip (ver `corDaSituacao`):
 *
 * - `concluida_antecipada` — alvo atingido ANTES do prazo (roxo; `diasDeAntecedencia > 0`);
 * - `concluida` — alvo atingido no prazo, depois dele ou em data desconhecida (verde);
 * - `no_ritmo` — a previsão de conclusão cai dentro do prazo (verde);
 * - `atencao` — a previsão passa o prazo por até 30 dias, ou o histórico é curto (âmbar);
 * - `atrasada` — previsão distante do prazo, nenhum depósito ou prazo vencido (vermelho).
 */
export type SituacaoDaMeta =
  | 'concluida_antecipada'
  | 'concluida'
  | 'no_ritmo'
  | 'atencao'
  | 'atrasada';

/** Resultado de `previsaoDaMeta`: tudo o que a tela mostra sobre o ritmo da meta. */
export interface PrevisaoDaMeta {
  situacao: SituacaoDaMeta;
  /** Percentual acumulado (pode passar de 100 no estouro do alvo). */
  progresso: number;
  /** Quanto falta para o alvo (nunca negativo). */
  falta: number;
  /** Dias até o prazo; negativo = prazo vencido. */
  diasRestantes: number;
  /** Depósitos LÍQUIDOS por mês no histórico (depósitos menos retiradas). */
  ritmoMensal: number;
  /** Quanto seria preciso guardar por mês até o prazo. */
  necessarioPorMes: number;
  /** `ritmoMensal / necessarioPorMes` — quanto do esforço necessário o ritmo cobre. */
  cobertura: number;
  /** Data prevista de conclusão (`YYYY-MM-DD`) ou `null` quando não há ritmo. */
  previsaoConclusao: string | null;
  /** Data em que o acumulado atingiu o alvo, quando dá para saber. */
  concluidaEm: string | null;
  /** Dias de ANTECEDÊNCIA (positivo = antes do prazo); `null` quando desconhecida. */
  diasDeAntecedencia: number | null;
  /** Dias de atraso previsto (0 quando dentro do prazo). */
  diasDeAtraso: number;
  /** Quantidade de depósitos no histórico. */
  depositos: number;
  /** Data do depósito mais recente. */
  ultimoDeposito: string | null;
}
// ⚙️ [FIM: TIPOS - INDEX - PREVISAO DA META]

// ⚙️ [INÍCIO: TIPOS - INDEX - MOVIMENTACAO DE PATRIMONIO]
/** Subcategorias de patrimônio que aceitam movimentação (§Saldo / §22). */
export type AlvoDePatrimonio = 'goal' | 'investment' | 'patrimonyItem';

/**
 * Tipos de movimentação: **aporte/resgate** são `transfer` (NEUTROS no resultado — o dinheiro só
 * mudou de lugar) e **rendimento** é `income` (ganho real, entra em Receitas).
 */
export type TipoDeMovimentacaoDePatrimonio = 'aporte' | 'resgate' | 'rendimento';

/** O que o usuário informa para movimentar uma subcategoria de patrimônio. */
export interface MovimentacaoDePatrimonioInput {
  alvo: AlvoDePatrimonio;
  alvoId: string;
  tipo: TipoDeMovimentacaoDePatrimonio;
  valor: number;
  date?: string;
  /** Conta que movimenta o dinheiro (aporte/resgate). No rendimento, ele não passa por ela. */
  accountId?: string;
  /** Só no RENDIMENTO (é receita: precisa de categoria). */
  categoryId?: string;
}

/** O servidor devolve o lançamento criado e a subcategoria já atualizada. */
export interface MovimentacaoDePatrimonioSalva {
  transaction: Transaction;
  alvo: Goal | Investment | PatrimonyItem;
  alvoTipo: AlvoDePatrimonio;
}
// ⚙️ [FIM: TIPOS - INDEX - MOVIMENTACAO DE PATRIMONIO]

// ⚙️ [INÍCIO: TIPOS - INDEX - INVESTMENT]
export interface Investment {
  id: string;
  workspaceId?: string;
  name: string;
  type: string;
  institution: string;
  amount: number;
  currentValue: number;
  date: string;
}
// ⚙️ [FIM: TIPOS - INDEX - INVESTMENT]

// ⚙️ [INÍCIO: TIPOS - INDEX - NOTIFICATION]
export interface Notification {
  id: string;
  title: string;
  message: string;
  type: 'alert' | 'info' | 'success' | 'warning';
  read: boolean;
  date: string;
  /**
   * Chave de deduplicação do LEMBRETE DE META (`goal:<id>:<situacao>:<dia>`; sem o dia na
   * conclusão). O servidor a usa para não repetir o aviso do dia — a tela não precisa dela.
   */
  dedupeKey?: string;
}
// ⚙️ [FIM: TIPOS - INDEX - NOTIFICATION]

// ⚙️ [INÍCIO: TIPOS - INDEX - WORKSPACE]
export interface Workspace {
  id: string;
  name: string;
  type: 'personal' | 'business';
}
// ⚙️ [FIM: TIPOS - INDEX - WORKSPACE]

// ⚙️ [INÍCIO: TIPOS - INDEX - CLIENT]
export interface Client {
  id: string;
  workspaceId?: string;
  name: string;
  email: string;
  phone: string;
  type: 'pf' | 'pj';
  document?: string;
}
// ⚙️ [FIM: TIPOS - INDEX - CLIENT]

// ⚙️ [INÍCIO: TIPOS - INDEX - RECEIVABLE]
export interface Receivable {
  id: string;
  workspaceId?: string;
  clientId: string;
  description: string;
  amount: number;
  dueDate: string;
  status: 'open' | 'received' | 'overdue' | 'cancelled';
}

/**
 * Registro do PAGAMENTO de uma fatura de cartão.
 * As compras continuam sendo as únicas despesas do cartão — ao pagar, elas passam
 * para `paid` e o limite é liberado. Este registro guarda apenas o ato do pagamento.
 */
// ⚙️ [FIM: TIPOS - INDEX - RECEIVABLE]
// ⚙️ [INÍCIO: TIPOS - INDEX - CARD STATEMENT PAYMENT]
export interface CardStatementPayment {
  id: string;
  workspaceId?: string;
  cardId: string;
  /** Mês de referência da fatura (`YYYY-MM`). */
  referenceMonth: string;
  paidAt: string;
  amount: number;
  accountId?: string;
}

// ============ RECORRÊNCIA (§15) ============
// ⚙️ [FIM: TIPOS - INDEX - CARD STATEMENT PAYMENT]

// ⚙️ [INÍCIO: TIPOS - INDEX - RECURRENCE FREQUENCY]
export type RecurrenceFrequency =
  | 'weekly'
  | 'biweekly'
  | 'monthly'
  | 'quarterly'
  | 'semiannual'
  | 'annual'
  | 'custom';

/** Dados do lançamento que a regra repete. */
// ⚙️ [FIM: TIPOS - INDEX - RECURRENCE FREQUENCY]
// ⚙️ [INÍCIO: TIPOS - INDEX - RECURRENCE TEMPLATE]
export interface RecurrenceTemplate {
  type: 'income' | 'expense';
  description: string;
  amount: number;
  categoryId: string;
  subcategoryId?: string;
  costCenterId?: string;
  accountId: string;
  cardId?: string;
  isFixed: boolean;
  tags: string[];
  notes?: string;
}
// ⚙️ [FIM: TIPOS - INDEX - RECURRENCE TEMPLATE]

// ⚙️ [INÍCIO: TIPOS - INDEX - RECURRENCE RULE]
export interface RecurrenceRule {
  id: string;
  workspaceId?: string;
  template: RecurrenceTemplate;
  frequency: RecurrenceFrequency;
  /** Intervalo em dias (usado no personalizado). */
  intervalDays?: number;
  startDate: string;
  endDate?: string;
  /** Dia de vencimento (1-31) nas frequências mensais. */
  dueDay?: number;
  active: boolean;
  /** Última ocorrência já gerada — controle de progresso. */
  lastGeneratedDate?: string;
}

// ============ PATRIMÔNIO (§22) ============
// ⚙️ [FIM: TIPOS - INDEX - RECURRENCE RULE]

// ⚙️ [INÍCIO: TIPOS - INDEX - PATRIMONY KIND]
export type PatrimonyKind = 'asset' | 'liability';
// ⚙️ [FIM: TIPOS - INDEX - PATRIMONY KIND]

// ⚙️ [INÍCIO: TIPOS - INDEX - PATRIMONY CATEGORY]
export type PatrimonyCategory =
  | 'bank'
  | 'investment'
  | 'property'
  | 'vehicle'
  | 'otherAsset'
  | 'loan'
  | 'financing'
  | 'debt';

/** Item manual de patrimônio. Bancos e investimentos são derivados das contas/carteira. */
// ⚙️ [FIM: TIPOS - INDEX - PATRIMONY CATEGORY]
// ⚙️ [INÍCIO: TIPOS - INDEX - PATRIMONY ITEM]
export interface PatrimonyItem {
  id: string;
  workspaceId?: string;
  kind: PatrimonyKind;
  name: string;
  category: PatrimonyCategory;
  amount: number;
  notes?: string;
}

// ============ COLABORADORES (§33) ============

/**
 * Vínculo do colaborador (§33).
 *
 * `clt` é o único que paga encargo patronal; `pj`, `mei`, `autonomo` e `intern` (estágio) não
 * geram encargo — o valor pago é o do serviço/bolsa. "Outro" continua usando o encargo do perfil.
 */
// ⚙️ [FIM: TIPOS - INDEX - PATRIMONY ITEM]
// ⚙️ [INÍCIO: TIPOS - INDEX - EMPLOYEE TYPE]
export type EmployeeType = 'clt' | 'pj' | 'mei' | 'autonomo' | 'intern' | 'other';

/** Controle financeiro gerencial da equipe (não é folha contábil completa). */
// ⚙️ [FIM: TIPOS - INDEX - EMPLOYEE TYPE]
// ⚙️ [INÍCIO: TIPOS - INDEX - EMPLOYEE]
export interface Employee {
  id: string;
  workspaceId?: string;
  name: string;
  role: string;
  salary: number;
  type: EmployeeType;
  costCenterId?: string;
  startDate: string;
  active: boolean;
}

// ============ PRÓ-LABORE (§34) ============
// ⚙️ [FIM: TIPOS - INDEX - EMPLOYEE]

// ⚙️ [INÍCIO: TIPOS - INDEX - PRO LABORE]
export interface ProLabore {
  id: string;
  workspaceId?: string;
  partner: string;
  amount: number;
  frequency: RecurrenceFrequency;
  dueDay?: number;
  accountId?: string;
  costCenterId?: string;
  /** Quando verdadeiro, o valor entra como custo recorrente (via recorrência). */
  includeInCosts: boolean;
  active: boolean;
}

// ============ ESTOQUE (§35) ============
// ⚙️ [FIM: TIPOS - INDEX - PRO LABORE]

// ⚙️ [INÍCIO: TIPOS - INDEX - INVENTORY PRODUCT]
export interface InventoryProduct {
  id: string;
  workspaceId?: string;
  name: string;
  sku: string;
  category: string;
  /** Custo unitário. */
  cost: number;
  /** Preço de venda unitário. */
  price: number;
  quantity: number;
  minStock: number;
}
// ⚙️ [FIM: TIPOS - INDEX - INVENTORY PRODUCT]

// ⚙️ [INÍCIO: TIPOS - INDEX - INVENTORY MOVEMENT TYPE]
export type InventoryMovementType = 'in' | 'out' | 'adjust';
// ⚙️ [FIM: TIPOS - INDEX - INVENTORY MOVEMENT TYPE]

// ⚙️ [INÍCIO: TIPOS - INDEX - INVENTORY MOVEMENT]
export interface InventoryMovement {
  id: string;
  workspaceId?: string;
  productId: string;
  type: InventoryMovementType;
  /** Quantidade movimentada (no ajuste, é o valor final do saldo). */
  quantity: number;
  date: string;
  unitCost?: number;
  notes?: string;
}

/**
 * Resultado de lançar uma movimentação de estoque no financeiro (§54/R2).
 *
 * Mesma forma da resposta do backend: `created=false` com um `reason` explica a recusa
 * (`ja_lancado`, `movimento_sem_dinheiro`, `sem_conta`, ...) em vez de criar lançamento fantasma.
 */
// ⚙️ [FIM: TIPOS - INDEX - INVENTORY MOVEMENT]
// ⚙️ [INÍCIO: TIPOS - INDEX - LANCAMENTO DE ESTOQUE RESULT]
export interface LancamentoDeEstoqueResult {
  created: boolean;
  reason: string;
  transaction?: Transaction;
}

/** Entrada da geração de folha no modo local (§55/R3). */
// ⚙️ [FIM: TIPOS - INDEX - LANCAMENTO DE ESTOQUE RESULT]
// ⚙️ [INÍCIO: TIPOS - INDEX - GERAR FOLHA INPUT]
export interface GerarFolhaInput {
  /** Competência `YYYY-MM`. */
  competencia: string;
  /** Data de vencimento (`YYYY-MM-DD`). */
  vencimento: string;
  accountId?: string;
  categoryId?: string;
  /** `true` devolve a prévia sem gravar nada. */
  preview?: boolean;
}
// ⚙️ [FIM: TIPOS - INDEX - GERAR FOLHA INPUT]

// ⚙️ [INÍCIO: TIPOS - INDEX - GERAR FOLHA RESULT]
export interface GerarFolhaResult {
  quantidade: number;
  total: number;
  itens: Transaction[];
  preview: boolean;
  /** `true` quando falta a conta: o chamador avisa em vez de gravar errado. */
  semConta?: boolean;
}

/** Entrada do reprocessamento de lançamentos (§R5). */
// ⚙️ [FIM: TIPOS - INDEX - GERAR FOLHA RESULT]
// ⚙️ [INÍCIO: TIPOS - INDEX - REPROCESSAR INPUT]
export interface ReprocessarInput {
  /** Workspace a reprocessar; sem ele, o workspace ativo. */
  workspaceId?: string;
  /** `true` devolve a prévia sem gravar nada. */
  preview?: boolean;
}

/**
 * Resultado do reprocessamento (§R5): quantos pares de transferência foram fundidos e quantos
 * lançamentos foram reclassificados pelas regras.
 */
// ⚙️ [FIM: TIPOS - INDEX - REPROCESSAR INPUT]
// ⚙️ [INÍCIO: TIPOS - INDEX - REPROCESSAR RESULT]
export interface ReprocessarResult {
  pareados: number;
  recategorizados: number;
  detalhes: { transactionId: string; ruleId: string; categoryId: string }[];
  preview: boolean;
}

// ============ DISTRIBUIÇÃO DE LUCROS (§36) ============

/**
 * Rateio do lucro entre sócios. NÃO é despesa operacional da DRE —
 * fica registrado separadamente do resultado.
 */
// ⚙️ [FIM: TIPOS - INDEX - REPROCESSAR RESULT]
// ⚙️ [INÍCIO: TIPOS - INDEX - PROFIT DISTRIBUTION]
export interface ProfitDistribution {
  id: string;
  workspaceId?: string;
  partner: string;
  amount: number;
  date: string;
  /** Mês de competência (`YYYY-MM`). */
  competence: string;
}

// ============ PLANEJAMENTO TRIBUTÁRIO ============
// ⚙️ [FIM: TIPOS - INDEX - PROFIT DISTRIBUTION]

// ⚙️ [INÍCIO: TIPOS - INDEX - TAX REGIME]
export type TaxRegime = 'mei' | 'simples' | 'presumido' | 'real';

/**
 * Perfil tributário do workspace (1 registro por workspace).
 *
 * Todos os percentuais são PARÂMETROS informados pelo usuário — o módulo não
 * embute tabelas legais (que mudam por lei) nem afirma valor oficial: o que ele
 * faz é aplicar os parâmetros sobre os dados REAIS da DRE e da folha.
 */
// ⚙️ [FIM: TIPOS - INDEX - TAX REGIME]
// ⚙️ [INÍCIO: TIPOS - INDEX - TAX PROFILE]
export interface TaxProfile {
  id: string;
  workspaceId?: string;
  regime: TaxRegime;
  /** Alíquota efetiva (%) sobre o faturamento — base do DAS no Simples. */
  effectiveRate: number;
  /** Lucro Presumido: percentual de presunção (%) aplicado à receita bruta. */
  presumedRate: number;
  /** IRPJ (%) sobre a base do regime. */
  irpjRate: number;
  /** CSLL (%) sobre a base do regime. */
  csllRate: number;
  /** Tributos sobre a receita (ISS/ICMS/PIS/COFINS), em %. */
  revenueTaxRate: number;
  /** Encargos sobre a folha (INSS patronal/terceiros), em %. */
  payrollBurden: number;
  /** Valor fixo mensal do DAS no MEI. */
  meiMonthlyAmount: number;
  /** Anotações (ex.: obrigações municipais, contato do contador). */
  notes?: string;
  updatedAt: string;
}

// ============ OPEN FINANCE ============
// ⚙️ [FIM: TIPOS - INDEX - TAX PROFILE]

// ⚙️ [INÍCIO: TIPOS - INDEX - INSTITUTION]
export interface Institution {
  id: string;
  name: string;
  logoKey: IconName;
  color: string;
  provider: 'pluggy' | 'belvo' | 'sandbox';
}
// ⚙️ [FIM: TIPOS - INDEX - INSTITUTION]

// ⚙️ [INÍCIO: TIPOS - INDEX - OPEN FINANCE SCOPE]
export type OpenFinanceScope = 'accounts' | 'transactions' | 'cards';
// ⚙️ [FIM: TIPOS - INDEX - OPEN FINANCE SCOPE]

// ⚙️ [INÍCIO: TIPOS - INDEX - OPEN FINANCE CONNECTION]
export interface OpenFinanceConnection {
  id: string;
  institutionId: string;
  institutionName: string;
  status: 'connecting' | 'connected' | 'error' | 'revoked' | 'expired';
  scopes: OpenFinanceScope[];
  consentId?: string;
  consentExpiresAt: string;
  lastSyncAt?: string;
  accountIds: string[];
  /** Id do item no provedor (Pluggy): é por ele que a sincronização busca os dados. */
  itemId?: string;
  /** De onde vieram os dados. `sandbox` é o conector de teste da Pluggy. */
  provider?: 'pluggy' | 'belvo' | 'sandbox';
}

// ============ CONFIGURAÇÕES DO USUÁRIO ============

/**
 * Perfil do usuário. Persistido no recurso `userProfile` da API como um registro único
 * de id fixo (`profile`) — por isso a interface inclui `id`.
 *
 * `twoFactor` só será real quando o Supabase Auth entrar (Fase F); hoje a seção de
 * segurança das Configurações fica oculta.
 */
// ⚙️ [FIM: TIPOS - INDEX - OPEN FINANCE CONNECTION]
// ⚙️ [INÍCIO: TIPOS - INDEX - USER PROFILE]
export interface UserProfile {
  id: string;
  name: string;
  surname: string;
  email: string;
  twoFactor: boolean;
  /** Conta padrão da importação/cadastro rápido (§48); vazia = a primeira da lista. */
  defaultAccountId?: string;
}

// ============ IMPORT HISTORY ============

/** Estado de um lote de importação ASSÍNCRONO (F1/F2). */
// ⚙️ [FIM: TIPOS - INDEX - USER PROFILE]
// ⚙️ [INÍCIO: TIPOS - INDEX - IMPORT JOB STATUS]
export type ImportJobStatus = 'pending' | 'processing' | 'completed' | 'failed' | 'partial';

/**
 * Etapa VISÍVEL do lote (speed/T2): em que ponto do processamento ele está.
 * `queued` = na fila (recibo ainda não existe); `writing` = gravando/deduplicando as páginas;
 * `matching` = pareando as duas pontas; `done` = terminou (com sucesso ou falha).
 */
export type ImportJobStage = 'queued' | 'writing' | 'matching' | 'done';

/** Resposta de `GET /api/imports/{jobId}/status` (F1/F2). */
// ⚙️ [FIM: TIPOS - INDEX - IMPORT JOB STATUS]
// ⚙️ [INÍCIO: TIPOS - INDEX - IMPORT JOB STATUS RESPOSTA]
export interface ImportJobStatusResposta {
  jobId: string;
  status: ImportJobStatus;
  /** Etapa atual do processamento (speed/T2). */
  stage: ImportJobStage;
  /** Total de linhas do lote — denominador do progresso. */
  total: number;
  /** Linhas já processadas (importadas + duplicadas + ignoradas + possíveis + erros). */
  processed: number;
  found: number;
  imported: number;
  duplicates: number;
  ignored: number;
  possible: number;
  errors: number;
  /** Motivo da falha, quando `status` é `failed`. */
  error?: string | null;
}
// ⚙️ [FIM: TIPOS - INDEX - IMPORT JOB STATUS RESPOSTA]

// ⚙️ [INÍCIO: TIPOS - INDEX - IMPORT JOB]
export interface ImportJob {
  id: string;
  workspaceId?: string;
  file: string;
  format: 'OFX' | 'CSV' | 'Excel' | 'PDF' | 'Open Finance' | 'Mercado Pago';
  date: string;
  found: number;
  imported: number;
  duplicates: number;
  /** Movimentos que o usuário DESFEZ e a sincronização pulou — não são duplicatas (§2.4). */
  ignored: number;
  errors: number;
  transactionIds?: string[];
  /** Possíveis correspondências (similaridade) — aguardam decisão na conciliação. */
  possible?: number;
  /** Detalhe por nível de duplicidade (§43). */
  levels?: Record<DuplicateLevel, number>;
  /** Linhas separadas para conciliação (§44): não entram sozinhas na base. */
  possibleItems?: (Omit<Transaction, 'id'> & {
    /**
     * O PAR que a dedup cruzada encontrou (§2.2): o `id` do lançamento que "já existe".
     * Guardado no lote para a tela NÃO recomparar contra a base inteira.
     */
    matchedTransactionId?: string | null;
    /** Nível da correspondência (§43) que gerou o par. */
    matchedLevel?: DuplicateLevel | null;
  })[];
  /**
   * Estado do lote ASSÍNCRONO (F2). Ausente = lote síncrono (já concluído quando a resposta sai)
   * ou histórico anterior a esta entrega.
   */
  status?: ImportJobStatus;
  /** Etapa do lote (speed/T2). Ausente em recibos anteriores a esta entrega. */
  stage?: ImportJobStage;
  /** Motivo da falha do lote assíncrono (só metadados — nunca dado financeiro). */
  error?: string | null;
  /** Caminho do arquivo original no Storage (permite reprocessar o lote). */
  storagePath?: string | null;
}

/**
 * Item de um lote de importação por ARQUIVO, já lido/mapeado pelo modal (COLETA).
 *
 * O servidor recebe os campos JÁ identificados e roda o TRATAMENTO inteiro (dedup, categoria
 * final, saldo, `ImportJob`, pareamento). O cliente NÃO decide duplicidade nem categoria final —
 * só pode enviar um override (`categorySource: 'manual'`).
 */
// ⚙️ [FIM: TIPOS - INDEX - IMPORT JOB]
// ⚙️ [INÍCIO: TIPOS - INDEX - IMPORT BATCH ITEM]
export interface ImportBatchItem {
  type: 'income' | 'expense';
  description: string;
  amount: number;
  date: string;
  /** Conta de destino. Ausente quando o lote vai para um CARTAO (§I1). */
  accountId?: string;
  /** Cartao de destino (fatura). Ausente quando o lote vai para uma conta (§I1). */
  cardId?: string;
  status?: 'paid' | 'pending';
  tags?: string[];
  /** Identidade do OFX — entra na deduplicação do servidor. */
  fitid?: string;
  /** Parcelas (§1.3): preenchidas no modo fatura a partir de `PARCELA n/m`. */
  installmentGroup?: string;
  installmentNumber?: number;
  installmentTotal?: number;
  /** Categoria escolhida à mão na prévia (nunca sobrescrita pelo servidor). */
  categoryId?: string;
  categorySource?: 'manual';
}

// ============ CONTEXT ============
// ⚙️ [FIM: TIPOS - INDEX - IMPORT BATCH ITEM]

// ⚙️ [INÍCIO: TIPOS - INDEX - TOAST TYPE]
export type ToastType = 'success' | 'error' | 'warning' | 'info';

/** Modos de tema disponíveis no seletor do app. */
// ⚙️ [FIM: TIPOS - INDEX - TOAST TYPE]
// ⚙️ [INÍCIO: TIPOS - INDEX - THEME MODE]
export type ThemeMode = 'light' | 'dark' | 'violet';
// ⚙️ [FIM: TIPOS - INDEX - THEME MODE]
// ⚙️ [INÍCIO: TIPOS - INDEX - SALDO INICIAL INPUT]
/**
 * O que o usuário informa para registrar o SALDO INICIAL de uma conta (§Saldo).
 *
 * O saldo inicial não é campo da conta: é uma RECEITA datada, criada pelo caminho único de
 * escrita (`lib/openingBalance.ts` decide a forma canônica do lançamento).
 */
export interface SaldoInicialInput {
  accountId: string;
  amount: number;
  date: string;
}
// ⚙️ [FIM: TIPOS - INDEX - SALDO INICIAL INPUT]

// ⚙️ [INÍCIO: TIPOS - INDEX - APP CONTEXT TYPE]
export interface AppContextType {
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  /** Base efetivamente aplicada: `light` só no tema Claro; `dark` em Escuro/Violeta. */
  resolvedTheme: 'light' | 'dark';

  currentWorkspace: Workspace;
  setCurrentWorkspace: (w: Workspace) => void;
  workspaces: Workspace[];
  addWorkspace: (input: Omit<Workspace, 'id'>) => Workspace;
  updateWorkspace: (workspace: Workspace) => void;
  deleteWorkspace: (id: string) => void;

  transactions: Transaction[];
  accounts: Account[];
  cards: CreditCard[];
  categories: Category[];
  /** Dicionário de palavras-chave (§P12) — DADO, hidratado do servidor no boot. */
  categoryKeywords: CategoryKeyword[];
  costCenters: CostCenter[];
  budgets: Budget[];
  goals: Goal[];
  investments: Investment[];
  notifications: Notification[];
  clients: Client[];
  receivables: Receivable[];

  /**
   * Adiciona um lançamento pelo caminho ÚNICO de escrita local (nome original + efeito no saldo).
   * `message` permite à ação que ORIGINOU o lançamento dizer o que aconteceu (ex.: saldo inicial).
   */
  addTransaction: (t: Transaction, message?: string) => void;
  updateTransaction: (t: Transaction) => void;
  deleteTransaction: (id: string) => void;
  /**
   * Exclui VÁRIOS lançamentos numa única operação do SERVIDOR (lote) e recarrega as coleções.
   * Devolve quantos foram removidos. Numa falha, nada é removido da tela.
   *
   * Antes a tela disparava `deleteTransaction` por alvo (N requisições, N re-bases do saldo, N
   * toasts). Aqui o servidor reverte cada linha e re-baseia os saldos UMA vez (§F1).
   */
  deleteTransactions: (ids: string[]) => Promise<number>;

  /**
   * A conta nasce com **saldo 0** (§Saldo): o "saldo inicial" saiu do cadastro e passou a ser um
   * lançamento de RECEITA. O saldo é DERIVADO dos lançamentos — nunca digitado.
   */
  addAccount: (input: Omit<Account, 'id' | 'balance'>) => Account;
  /** Edição de conta: o `id` identifica e o resto é PARCIAL — o merge preserva o que não veio. */
  updateAccount: (account: Partial<Account> & Pick<Account, 'id'>) => void;
  deleteAccount: (id: string) => void;

  /**
   * REGISTRA UMA MOVIMENTAÇÃO DE PATRIMÔNIO (§22): o servidor mexe na subcategoria (meta,
   * investimento ou item) E cria o lançamento vinculado na MESMA transação. Depois, as coleções
   * são recarregadas — a verdade é a do servidor.
   */
  registrarMovimentacaoDePatrimonio: (
    input: MovimentacaoDePatrimonioInput,
  ) => Promise<MovimentacaoDePatrimonioSalva>;

  /** DESFAZ a movimentação: o servidor recompõe a subcategoria e apaga o lançamento vinculado. */
  excluirMovimentacaoDePatrimonio: (transactionId: string) => Promise<void>;

  /**
   * REGISTRA O SALDO INICIAL de uma conta como RECEITA (§Saldo): garante a categoria de sistema
   * ("Saldo inicial") e cria o lançamento pelo caminho único de escrita.
   *
   * Deixou de ser um campo do cadastro: assim o valor tem histórico, data e categoria — e o saldo
   * da conta passa a ser a soma dos lançamentos, sem número digitado para divergir depois.
   */
  registrarSaldoInicial: (input: SaldoInicialInput) => void;

  addCard: (input: Omit<CreditCard, 'id'>) => void;
  updateCard: (card: CreditCard) => void;
  deleteCard: (id: string) => void;

  addCategory: (input: Omit<Category, 'id'>) => void;
  updateCategory: (category: Category) => void;
  deleteCategory: (id: string) => void;

  /** Regras de categorização persistente por estabelecimento/pessoa/instituição (§45). */
  categoryRules: CategoryRule[];
  /**
   * Cria a regra; com `applyNow`, reclassifica os lançamentos existentes que casam. A resposta
   * diz quantos foram reclassificados e quantos foram **respeitados** por já terem sido editados
   * pelo usuário (`ignored`, §50) — o efeito fica auditável na hora. `warning` chega quando o par
   * ensinado é origem = destino (§47): isso é crédito sem contrapartida (receita), não neutralidade.
   */
  addCategoryRule: (
    input: CategoryRuleInput,
  ) => Promise<{
    rule: CategoryRule;
    created: boolean;
    applied: number;
    ignored?: number;
    warning?: string | null;
  }>;
  updateCategoryRule: (rule: CategoryRule) => void;
  deleteCategoryRule: (id: string) => void;

  addCostCenter: (input: Omit<CostCenter, 'id'>) => void;
  updateCostCenter: (costCenter: CostCenter) => void;
  deleteCostCenter: (id: string) => void;

  addBudget: (input: Omit<Budget, 'id'>) => void;
  updateBudget: (budget: Budget) => void;
  deleteBudget: (id: string) => void;

  addGoal: (input: Omit<Goal, 'id'>) => void;
  updateGoal: (goal: Goal) => void;
  deleteGoal: (id: string) => void;
  depositToGoal: (goalId: string, amount: number, accountId?: string) => void;

  goalMovements: GoalMovement[];
  /** Registra depósito/retirada do cofrinho (não gera despesa nem receita). */
  addGoalMovement: (input: GoalMovementInput) => void;
  deleteGoalMovement: (id: string) => void;

  addInvestment: (input: Omit<Investment, 'id'>) => void;
  updateInvestment: (investment: Investment) => void;
  deleteInvestment: (id: string) => void;

  addClient: (input: Omit<Client, 'id'>) => void;
  updateClient: (client: Client) => void;
  deleteClient: (id: string) => void;

  addReceivable: (input: Omit<Receivable, 'id'>) => void;
  updateReceivable: (receivable: Receivable) => void;
  deleteReceivable: (id: string) => void;

  cardStatementPayments: CardStatementPayment[];
  /** Quita a fatura do ciclo no servidor (§D3): debita a conta uma vez pelo valor em aberto. */
  payCardStatement: (input: {
    cardId: string;
    referenceMonth: string;
    amount: number;
    accountId?: string;
  }) => Promise<void>;
  /**
   * DESFAZ o pagamento da fatura (§D2): o servidor apaga o lançamento vinculado (estornando a
   * conta pelo fluxo único) e o registro do ciclo, que volta a ficar em aberto.
   */
  undoCardStatementPayment: (paymentId: string) => Promise<void>;
  /**
   * CRIA um parcelamento À MÃO (§C/§M3): o SERVIDOR divide o valor e grava uma parcela por mês — o
   * MESMO tratamento da fatura importada (grupo determinístico, datas mês a mês, status por data).
   * `installments` é a QUANTIDADE; `amount` é o valor TOTAL da compra. Devolve o resultado, ou
   * `null` quando falhou (o erro já foi mostrado por toast).
   */
  criarParcelamento: (input: {
    installments: number;
    amount: number;
    description: string;
    date: string;
    type?: Transaction['type'];
    categoryId?: string;
    subcategoryId?: string;
    costCenterId?: string;
    accountId?: string;
    cardId?: string;
    tags?: string[];
    notes?: string;
    isFixed?: boolean;
    isRecurring?: boolean;
  }) => Promise<{ created: number } | null>;
  /**
   * ANTECIPA parcelas (§9/A + Modelo 1): ação de domínio no servidor. Traz as parcelas para o
   * ciclo da quitação e quita (cartão) / realiza (sem cartão).
   */
  anteciparParcelas: (input: {
    transactionIds: string[];
    targetMonth?: string;
    accountId?: string;
  }) => Promise<{ moved: number; payments: { referenceMonth: string; amount: number }[] }>;
  /**
   * CANCELA parcelas em aberto por ação de domínio (§50): `status` de lançamento importado é FATO
   * e o `PUT` genérico daria 409. No cartão a parcela sai do ciclo; a conta não muda.
   */
  cancelarParcelas: (input: {
    transactionIds: string[];
  }) => Promise<{ cancelled: number; ignored: string[] }>;
  /**
   * EDITA parcelas em aberto (descrição e/ou valor) por ação de domínio (§50). A composição
   * `"<base> - Parcela N/M"` fica no servidor.
   */
  editarParcelas: (input: {
    transactionIds: string[];
    descriptionBase?: string;
    amount?: number;
  }) => Promise<{ edited: number; ignored: string[] }>;

  recurrenceRules: RecurrenceRule[];
  addRecurrenceRule: (input: Omit<RecurrenceRule, 'id'>) => RecurrenceRule;
  updateRecurrenceRule: (rule: RecurrenceRule) => void;
  deleteRecurrenceRule: (id: string) => void;
  /** Gera as ocorrências vencidas de todas as regras ativas (idempotente). */
  runRecurrences: (until?: string) => Promise<number>;

  patrimonyItems: PatrimonyItem[];
  addPatrimonyItem: (input: Omit<PatrimonyItem, 'id'>) => void;
  updatePatrimonyItem: (item: PatrimonyItem) => void;
  deletePatrimonyItem: (id: string) => void;

  employees: Employee[];
  addEmployee: (input: Omit<Employee, 'id'>) => void;
  updateEmployee: (employee: Employee) => void;
  deleteEmployee: (id: string) => void;

  proLaboreList: ProLabore[];
  addProLabore: (input: Omit<ProLabore, 'id'>) => ProLabore;
  updateProLabore: (item: ProLabore) => void;
  deleteProLabore: (id: string) => void;

  inventoryProducts: InventoryProduct[];
  addInventoryProduct: (input: Omit<InventoryProduct, 'id'>) => void;
  updateInventoryProduct: (product: InventoryProduct) => void;
  deleteInventoryProduct: (id: string) => void;
  inventoryMovements: InventoryMovement[];
  /** Registra entrada/saída/ajuste e recalcula a quantidade do produto. */
  addInventoryMovement: (input: Omit<InventoryMovement, 'id'>) => void;
  deleteInventoryMovement: (id: string) => void;
  /**
   * Lança no financeiro a movimentação de estoque (§54/R2). Idempotente pela chave
   * `estoque:<id>`; sem conta informada usa a padrão, e sem categoria usa a de sistema "Estoque"
   * (criada na primeira vez). Devolve a recusa no `reason` quando não há o que lançar.
   */
  lancarMovimentoDeEstoque: (
    movimentoId: string,
    opcoes?: { accountId?: string; categoryId?: string },
  ) => LancamentoDeEstoqueResult;

  /**
   * Gera a folha da competência (§55/R3) para os colaboradores ATIVOS do workspace atual.
   * Idempotente por `folha:<competência>:<colaborador>`; com `preview` devolve o que aconteceria
   * sem gravar.
   */
  gerarFolhaDaCompetencia: (input: GerarFolhaInput) => GerarFolhaResult;

  /**
   * Reprocessa os lançamentos do workspace (§R5): pareia transferências e reaplica as regras de
   * categoria ao histórico. Com `preview`, devolve o que aconteceria sem gravar.
   */
  reprocessarLancamentos: (input?: ReprocessarInput) => Promise<ReprocessarResult>;

  profitDistributions: ProfitDistribution[];
  addProfitDistribution: (input: Omit<ProfitDistribution, 'id'>) => ProfitDistribution;
  deleteProfitDistribution: (id: string) => void;

  /** Perfil tributário do workspace ativo (`null` enquanto não configurado). */
  taxProfile: TaxProfile | null;
  /** Cria ou atualiza o perfil tributário do workspace ativo (upsert). */
  saveTaxProfile: (input: Omit<TaxProfile, 'id'>) => void;

  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;

  importJobs: ImportJob[];
  /**
   * Desfaz o lote de importação NO SERVIDOR (atômico: remove os lançamentos e reverte os
   * saldos) e recarrega as coleções. Numa falha, nada é removido da tela.
   */
  undoImport: (jobId: string) => Promise<void>;
  /** Importa transações em lote NO SERVIDOR (tratamento único para toda origem). */
  importTransactions: (
    items: ImportBatchItem[],
    meta: { file: string; format: ImportJob['format'] },
    /** Cartão de destino (§I1): quando informado, o lote vai para a fatura, não para a conta. */
    cardId?: string,
  ) => Promise<ImportJob>;
  /**
   * Importa um lote GRANDE pela FILA (F2): envia o arquivo + os itens JÁ coletados, acompanha o
   * estado até o fim e devolve o recibo. `aoProgredir` recebe cada leitura do estado.
   */
  importarLoteAssincrono: (
    payload: {
      file: File;
      items: ImportBatchItem[];
      meta: { file: string; format: ImportJob['format'] };
      cardId?: string;
    },
    aoProgredir?: (estado: ImportJobStatusResposta) => void,
  ) => Promise<ImportJob>;
  /**
   * "NÃO é duplicata" (§R4): importa a linha separada e registra a decisão no SERVIDOR, para a
   * detecção não voltar a perguntar a mesma coisa.
   */
  confirmPossibleItem: (jobId: string, index: number) => Promise<void>;
  /**
   * "É duplicata" (§R4): descarta a linha e registra o `externalId` como ignorado no SERVIDOR.
   * A linha nunca foi importada — não há efeito no saldo.
   */
  dismissPossibleItem: (jobId: string, index: number) => Promise<void>;
  /** Marca/desmarca um lançamento como conciliado (§44). */
  setTransactionReconciliation: (id: string, reconciled: boolean) => void;

  /**
   * Recarrega nas TELAS as coleções que uma sincronização externa altera (Open Finance,
   * Mercado Pago): contas, cartões, lançamentos e o Histórico de Importações.
   *
   * `collection.sync()` atualiza o cache das coleções, não o estado do React: sem esta
   * recarga, os lançamentos chegam ao banco (e o resumo diz "41 novos"), mas a lista na
   * tela continua vazia até recarregar a página.
   */
  refreshAfterSync: () => Promise<void>;

  pushToast: (message: string, type?: ToastType) => void;

  formatCurrency: (value: number) => string;
  formatDate: (date: string) => string;
}
// ⚙️ [FIM: TIPOS - INDEX - APP CONTEXT TYPE]

// ⚙️ [FIM: TIPOS - INDEX]

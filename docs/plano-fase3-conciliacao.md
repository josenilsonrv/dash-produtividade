# Plano — Fase 3 (sincronização incremental) e Conciliação (fatia)

## §0 — Contexto

Duas pendências ficaram abertas na rodada de performance:

- **Fase 3 (sincronização incremental):** hoje só há **agrupamento** dos avisos do canal
  (`src/services/realtime.ts::notificarAgrupado`) e recarga **por fatia** nas telas que já usam
  `services/queries.ts` (Extrato e Lançamentos). O resto continua recarregando a **coleção inteira**:
  `src/services/db.ts::refreshAfterSync` sincroniza 5 coleções completas e o `useCollection` do
  `AppContext` faz `collection.sync()` (tudo) ao receber um aviso.
- **Conciliação:** `src/pages/ReconciliationPage.tsx` lê a **coleção inteira** de transações porque
  `findDuplicateEntreContas` compara cada item "possível" com a **base** — e o par (o lançamento que
  casou) **não** é guardado em `ImportJob.possibleItems`.

Objetivo: em ambos, **parar de baixar/recarregar a coleção inteira**.

---

## §1 — Fase 3: sincronização incremental

### §1.1 Inventário — quem ainda lê a coleção inteira

**Lista de lançamentos** (candidatas diretas à fatia): `RevenuesPage`, `ExpensesPage` (fixas/variáveis),
`ReceivablesPage`, `InstallmentsPage`, `ProfitDistributionPage`, `InventoryPage`, `CreditCardsPage`,
`PatrimonyPage`, `ImportPage` (detalhe do lote), `ReconciliationPage` (§2).

**Agregado sobre o histórico** (precisam de AGREGAÇÃO do servidor): `DashboardPage`, `DREPage`,
`ReportsPage`, `CashFlowPage`, `BudgetPage`, `CostCentersPage`, `AIAssistantPage`, `ProLaborePage`,
`TaxPlanningPage`, `EmployeesPage`, `AccountsPage` (movimentações do mês).

### §1.2 Padrão de migração

- **Tela de LISTA:** fatia por período — `useConsultaFatiada('transactions', { from, to, ...filtros })`
  + o total por `useConsultaFatiada('transactions/count', {...})`, no molde de `StatementPage` e
  `TransactionsPage`. Remover `transactions` de `RECURSOS_DA_PAGINA.<tela>`.
- **Tela de AGREGADO:** consumir a AGREGAÇÃO do servidor, nunca a coleção. Já existem
  `routers/analytics.py` (`/monthly`, `/by-category`, `/previsto`, `/dre`) e o hook
  `src/hooks/useDashboardSummary.ts`. Falta somar, por exemplo, `/analytics/summary` (Dashboard),
  `/analytics/cashflow` e `/analytics/installments` — cada tela de agregado vira um endpoint.

### §1.3 Trocar o GATILHO de recarga

Hoje o aviso de tempo real e o pós-sincronização chamam `collection.sync()` (inteiro). Passa a:

- `queries.ts::invalidarFatia(resource)` + invalidação das AGREGAÇÕES — a tela refaz só a fatia que
  mostra, não a coleção.
- `db.ts::refreshAfterSync`: trocar as 5 `collection.sync()` por **invalidação** das fatias/agregações
  afetadas (mensagens do tempo real já dizem QUAIS recursos mudaram).
- `useCollection` (contexto): manter para os recursos pequenos (núcleo); para `transactions`, deixar de
  assinar o canal (as telas usam fatia) — assim um `data.changed` de transações NÃO dispara um sync
  inteiro.

### §1.4 Guardas e aceite

- **Paridade de AGREGAÇÃO:** cada tela de agregado ganha um teste servidor × cliente (o molde já existe:
  `backend/tests/test_dre_parity.py`). A agregação TEM de respeitar `userEdited`, categorização e §47.
- **Testes de tela** (`src/tests/`), `queries.test.ts`, `smoke`, `build`.
- **Métrica de aceite:** abrir uma tela de volume **não** hidrata `transactions` inteira — provar pela
  lista de `garantirRecursos` da página (que não contém `transactions`).

---

## §2 — Conciliação: fatia

### §2.1 O problema

`ReconciliationPage` lista `transactions.filter(t => t.importJobId)` (importadas) e, para cada item em
`ImportJob.possibleItems`, roda `findDuplicateEntreContas(item, transactions)` para achar o par que
"já existe" — o que exige a **base inteira**. E `possibleItems` guarda só o item (sem o par).

### §2.2 Backend

1. **Filtro `reconciled: bool | None`** em `GET /api/transactions` e `/count` (mesmo molde do `imported`
   já feito): permite pedir só "importadas" e só "não conciliadas".
2. **Guardar o PAR** no item de conciliação: em `backend/app/domain/ingest.py`, ao montar
   `possible_items`, incluir `matchedTransactionId` (o `transactionId` que a dedup cruzada achou) e
   `matchedLevel`. Assim a tela **não** recomputa contra a base.
3. `GET /api/transactions/{id}` já existe — a tela busca o "já existe" pelo id guardado.

### §2.3 Frontend

- Lista: `useConsultaFatiada('transactions', { imported: true, reconciled: <toggle> })` + `count`
  (contadores "Não conciliadas"/"Conciliadas").
- "Possíveis correspondências": usar `importJobs` (já é pequeno) + o `matchedTransactionId` guardado;
  buscar o original por id (fatia de 1) — sem `findDuplicateEntreContas` sobre a base.
- Remover `transactions` de `RECURSOS_DA_PAGINA.reconciliation`.

### §2.4 Guardas

- Backend: teste de que `possibleItems[].matchedTransactionId` está presente e aponta para o lançamento
  certo (`backend/tests/test_imports` / paridade da dedup cruzada).
- Tela: `ReconciliationPage` renderiza os possíveis sem a coleção inteira (SSR/smoke + teste).

---

## §3 — Ordem, riscos e aceite

**Ordem sugerida:** §2 (Conciliação — menor e destrava um caso real) → §1.2 (telas de LISTA) →
§1.2 (telas de AGREGADO, com os endpoints `/analytics/*`) → §1.3 (trocar o gatilho de recarga).

**Riscos:** agregações no servidor precisam de paridade exata (é fácil divergir de `userEdited`/§47);
migrar telas toca arquivos que outras sessões podem estar editando (conferir `git status` antes);
`refreshAfterSync` é usado por Mercado Pago/Open Finance — testar os fluxos de sincronização.

**Aceite:** (a) abrir qualquer tela de volume NÃO baixa `transactions` inteira; (b) sincronização de
provedor/tempo real recarrega só a fatia/agregação afetada; (c) paridades e auditorias verdes; (d)
`smoke` + `build` verdes.

---

## §4 — Fora deste plano

- O teste **pré-existente** `backend/tests/test_api_transactions.py::test_editar_para_transferencia_credita_a_conta_corrente`
  (§59 × receita em conta não-corrente) segue vermelho por causa de trabalho paralelo — não faz parte
  deste plano.

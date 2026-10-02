# Plano — Fase 3: Listas fatiadas, Agregados no servidor e virada do gatilho

> Documento de execução baseado nas recomendações de arquitetura: **lista é problema de volume
> (fatia resolve); agregado é problema de cálculo (servidor resolve); rolagem é só o GATILHO.**
> Complementa `docs/plano-fase3-conciliacao.md` (cuja §2 já foi entregue).

## §0 — Contexto e estado atual

### Já entregue (não refazer)
- **§2 do plano anterior (Conciliação):** `ReconciliationPage` lê por fatia
  (`transactions?imported&reconciled`), `importJobs` guarda o PAR (`matchedTransactionId` +
  `matchedLevel`), filtro `reconciled` em `GET /transactions` e `/count`. `RECURSOS_DA_PAGINA.reconciliation`
  já não tem `transactions`. Travas em `backend/tests/test_dedup_cruzada.py`.
- **Fundamentos do §1.3:** `src/services/queries.ts::invalidarFatia` alcança também os recursos
  derivados (`transactions/count`, `transactions/{id}`, agregações sob `<recurso>/...`);
  `db.ts::refreshAfterSync` e `AppContext.refreshAfterSync` invalidam a fatia de `transactions`
  (aditivo — o `sync()` da coleção continua até a Etapa 3).

### Já existentes no servidor (reaproveitar)
- `GET /api/dashboard/summary` (`backend/app/routers/admin.py`, consumido por
  `src/hooks/useDashboardSummary.ts` + `src/services/analytics.ts::fetchDashboardSummary`).
- `backend/app/routers/analytics.py`: `/analytics/monthly`, `/analytics/by-category`,
  `/analytics/previsto`, `/analytics/dre` (paridade em `backend/tests/test_analytics.py` e
  `test_dre_parity.py`).
- `GET /api/transactions/months` (lista de meses, hoje sem filtro de tipo).

### O problema que resta
As telas de volume ainda leem a **coleção inteira** de `transactions` via `useApp()` e filtram no
cliente; e `useCollection`/`refreshAfterSync` recarregam a coleção inteira no tempo real /
sincronização de provedor.

---

## §1 — Princípios (contrato deste plano)

1. **Tela de LISTA:** fatia por período/`limit` — `useConsultaFatiada('transactions', {...})` +
   `useConsultaFatiada('transactions/count', {...})`; remover `transactions` de
   `RECURSOS_DA_PAGINA.<tela>`.
2. **Tela de AGREGADO:** consumir **agregação do servidor** (payload pequeno). Nunca somar a
   coleção inteira no cliente. Cada número novo tem dono no `domain/` e **teste de paridade**.
3. **Rolagem:** é **gatilho** (viewport), não solução de agregado. Usar só para (a) scroll
   infinito nas listas longas e (b) adiar cards abaixo da dobra (`habilitado` do `useConsultaFatiada`).
4. **Virada do §1.3:** remover `transactions.sync()` e a assinatura de tempo real da coleção **só
   quando** nenhuma tela ler `transactions` via `useApp()`.

---

## §2 — Etapa 0: medir antes de mexer

- Rodar `scripts/benchmark-fatiamento.py` (via venv) e registrar, por tela, o volume de
  `transactions` e o tempo de carga.
- Priorizar pela medição: só migrar tela cujo ganho apareça.
- Aceite da etapa: nenhuma mudança de código; só o número de partida.

---

## §3 — Etapa 1: telas de LISTA (fatiar)

### §3.1 Padrão de migração (por tela)
1. Trocar `const { transactions } = useApp()` pela fatia do período:
   `useConsultaFatiada<Transaction[]>('transactions', { from: '<mês>-01', to: '<mês>-31', ...filtros })`.
2. Total/contadores por `useConsultaFatiada<{ total: number }>('transactions/count', {...})`.
3. Seletor de mês por `useConsultaFatiada<string[]>('transactions/months', { type })` (§3.2).
4. Manter o resto do mês igual — `monthTotals`, `totalByType`, `categoryBreakdownWithColor`,
   `statusBreakdown` já operam sobre o mês.
5. Remover `transactions` de `RECURSOS_DA_PAGINA.<tela>` (`src/lib/paginaRecursos.ts`).
6. Invalidar a fatia nas escritas que afetam a tela (`invalidarFatia('transactions')`).

### §3.2 Apoio de backend (único): `type` em `/transactions/months`
- `backend/app/routers/transactions.py::list_months`: novo `type: str | None = None`; quando
  presente, `WHERE Transaction.type == type`. Sem `type`, comportamento atual (todos os meses).
- Teste em `backend/tests/test_api_transactions.py` — mês com só despesa não aparece em
  `months?type=income`.

### §3.3 Telas e checklist
| Tela | Dependência de histórico | Estratégia |
|---|---|---|
| `RevenuesPage` | mês (lista/totais/categorias) + meses com receita | fatia do mês + `months?type=income` |
| `ExpensesPage` (Todas/Fixas/Variáveis) | mês + **média sobre todo o histórico** | fatia do mês; **média** em `/analytics/summary` (§4) |
| `ReceivablesPage` | inspecionar | fatia + `/count` |
| `InstallmentsPage` | inspecionar | fatia (por `cardId`/período) |
| `ProfitDistributionPage` | inspecionar | fatia |
| `InventoryPage` | inspecionar | fatia + `inventoryMovements` |
| `CreditCardsPage` | faturas/cartões (pequenos) + compras | fatia por `cardId` |
| `PatrimonyPage` | contas/itens (pequenos) + movimentação | fatia + agregação (§4) |
| `ImportPage` (detalhe do lote) | derivado de `importJobs` | já pequeno; só revisar |

> Cada tela: mapear TODOS os usos de `transactions` e registrar no PR o que virou fatia e o que virou
> agregação. Nada de `transactions.filter(...)` sobre o histórico.

### §3.4 Aceite da Etapa 1
- `RECURSOS_DA_PAGINA.<tela>` sem `transactions` para cada tela migrada.
- Auditoria/trava provando que a tela **não** hidrata `transactions` inteira (lista de
  `garantirRecursos` da página sem `transactions` — molde de `src/lib/paginaRecursos.test.ts`).
- Testes de tela, `queries.test.ts`, smoke e build verdes.

---

## §4 — Etapa 2: telas de AGREGADO (servidor)

### §4.1 Endpoints: mapear antes de criar
| Endpoint | Status | Consumidor |
|---|---|---|
| `/dashboard/summary` | existe | Dashboard (KPIs) + **média** de `ExpensesPage` (somar em `admin.dashboard_summary`) |
| `/analytics/monthly` | existe | séries (Dashboard, Reports) |
| `/analytics/by-category` | existe | categorias |
| `/analytics/previsto` | existe | previsto (Dashboard) |
| `/analytics/dre` | existe | `DREPage` |
| `/analytics/cashflow` | **criar** | `CashFlowPage` |
| `/analytics/installments` | **criar** | `InstallmentsPage` |
| série multi-mês p/ gráfico | **criar** (ou estender `/monthly`) | Dashboard (evolução), Reports, TaxPlanning |

### §4.2 Contrato de cada endpoint novo
- Assinatura no molde de `analytics.py`: `_lancamentos(db, user_id, workspaceId)` + helper de mês.
- Regra **nunca** reimplementada: passar por `domain/finance_rules.py` / `domain/dre.py` (fonte
  única). Respeitar `userEdited`, categorização (§M9) e transferência neutra (§47).
- **Teste de paridade** servidor × cliente obrigatório (molde `test_dre_parity.py`), com vetores
  que incluam: transferência entre contas, crédito sem contrapartida (§47), cartão (§D2),
  `pending` e lançamento `userEdited`.

### §4.3 Telas de agregado e estratégia
| Tela | Hoje | Alvo |
|---|---|---|
| `Dashboard` | summary + `transactions` p/ gráfico/recentes | KPIs = summary; série = `/monthly`; recentes = fatia `limit=5` |
| `DREPage` | já usa `/analytics/dre` | remover o último uso de `transactions` |
| `ReportsPage` | `buildDre` multimes no cliente | `/analytics/dre` por mês (ou multi-mês) |
| `CashFlowPage` | `transactions` | `/analytics/cashflow` |
| `BudgetPage` | `transactions` do mês | fatia do mês (é lista; a regra de orçamento fica) |
| `CostCentersPage` | `transactions.filter(expense)` (histórico) | agregação por centro de custo no servidor |
| `AIAssistantPage` | mês | fatia do mês |
| `ProLaborePage` | inspecionar | fatia/agregação |
| `TaxPlanningPage` | `buildDre` por mês | `/analytics/dre` por mês |
| `EmployeesPage` | inspecionar | inspecionar |
| `AccountsPage` | movimentação do mês | movimentação por conta (agregação) + fatia |

### §4.4 Aceite da Etapa 2
- Paridades verdes para cada endpoint novo/estendido.
- Nenhuma tela de agregado mantendo `transactions` em `RECURSOS_DA_PAGINA`.
- `smoke` + `build` verdes.

---

## §5 — Etapa 3: virada do §1.3

Pré-requisito: **nenhuma** tela lê `transactions` via `useApp()` (Etapas 1 e 2 concluídas).

1. `src/services/db.ts::refreshAfterSync`: remover `collections.transactions.sync()` (manter
   `invalidarFatia('transactions')`).
2. `src/context/AppContext.tsx::refreshAfterSync`: remover `transactions.refresh()`.
3. `useCollection`: para `transactions`, deixar de assinar o canal
   (`assinarMudanca(collection.resource, ...)`) — assim `data.changed` de transações não dispara
   sync inteiro. Manter a inscrição para os recursos pequenos (núcleo).
4. Conferir que `transactions` não figura em `RECURSOS_ESSENCIAIS` nem em `RECURSOS_DA_PAGINA`.

Aceite: sincronização de provedor/tempo real recarrega **só** a fatia/agregação afetada; nenhuma
tela regride (testes de tela + smoke).

---

## §6 — Rolagem como GATILHO

- **Scroll infinito** nas listas longas: `IntersectionObserver` + crescer `limit`/`offset` da fatia
  (`Lançamentos`/`Extrato` já têm "Mostrar mais"; trocar por observer). Sentinela no fim da lista.
- **Cards abaixo da dobra:** um hook `useEmVista()` que liga o `habilitado` do `useConsultaFatiada`
  quando a seção entra na viewport — evita disparar agregação de card não visto.
- **Nunca** usar rolagem para "resolver" agregado (decisão registrada em §1).

---

## §7 — Guardas e validação (a cada bloco)

```bash
npm run test:frontend     # vitest
npm run test:backend      # pytest (backend/.venv)
npm run build             # tsc && vite build
npm run smoke             # render SSR
node scripts/antes-do-push.mjs
```

- Atualizar `arquitetura.md` (linhas/âncora/assinatura + índices) a cada bloco — regra de ouro da
  Bússola.
- Marcadores `[INÍCIO]/[FIM]` em pares, com nome idêntico; conferir `CIO:` == `[FIM:`.
- Migration: **nenhuma** coluna nova é necessária (usa `type`, datas, `importJobId`, `reconciled`).

---

## §8 — Ordem, riscos e aceite geral

**Ordem:** §2 (medir) → §3 (listas) → §4 (agregados, com paridade) → §5 (virar o gatilho) → §6
(rolagem onde couber).

**Riscos:**
- Agregação fácil de divergir de `userEdited`/§47/§M9 → **paridade obrigatória** antes de ligar.
- Migrar tela toca arquivos que **outra sessão** pode estar editando → conferir `git status` antes
  (o `BudgetPage.tsx` já foi alterado em paralelo).
- Média/histórico em `ExpensesPage` e telas multimes: resolver no servidor, não fatiar e somar.

**Aceite final:** (a) abrir qualquer tela de volume **não** baixa `transactions` inteira (provado
pela lista de `garantirRecursos` da página); (b) sincronização de provedor/tempo real recarrega só
a fatia/agregação afetada; (c) paridades e auditorias verdes; (d) `smoke` + `build` verdes; (e)
`arquitetura.md` atualizado.

---

## §9 — Fora deste plano

- Teste pré-existente `backend/tests/test_api_transactions.py::test_editar_para_transferencia_credita_a_conta_corrente`
  (trabalho paralelo; ver §4 do plano anterior) — segue vermelho, não é deste escopo.
- `BudgetPage.tsx` / `docs/frontend.md`: alterados por sessão paralela; não são deste plano.

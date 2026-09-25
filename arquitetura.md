# Bússola de Arquitetura — FinControl (`meu-projeto`)

**Propósito:** Mapa de indexação do FinControl (SPA React/TypeScript + API FastAPI + Supabase). Agrupa os blocos por **FLUXO LÓGICO** (não pela ordem física). Cada linha traz `[Linhas XX-YY ~]`, o **1º comentário de ancoragem real** e a **assinatura**. Para as áreas grandes, uma **tabela** `arquivo | linhas | marcador` permite localizar o arquivo num piscar de olhos.

> **Como ler:** `- **[Linhas XX-YY ~]** \`âncora real\` -> \`assinatura\``.
> **Manutenção:** ao alterar código, atualize as linhas `~` e as assinaturas afetadas.
> **⚠️ Regras obrigatórias:** antes de editar, leia **`.clinerules/marcacao-e-arquitetura.md`** (padrão de marcação + Regra de Ouro de atualizar esta bússola).
> **Marcação:** **fase 1** = todos os arquivos de código têm um par **file-level** (`[INÍCIO: ÁREA - NOME]` … `[FIM: ...]`). **Fase 2** = ao editar um bloco, adicionar pares de bloco **dentro** do par file-level.
> **Gerados (não editar/marcar):** `dist/`, `.smoke/`, `node_modules/`, `backend/.venv/`, `**/__pycache__/`, `backend/migrations/versions/**`, `*.log`, `.env*`.

## Como navegar
1. **Por marcador:** `Ctrl+Shift+F` por `[INÍCIO: <ÁREA> -` (ex.: `[INÍCIO: DOMÍNIO -`, `[INÍCIO: ROTA -`, `[INÍCIO: SERVIÇO -`).
2. **Por tabela:** localize o arquivo nas tabelas deste documento e veja o número de linhas.
3. **Por fluxo:** use as seções `## Implementação` abaixo (o caminho que o dado percorre).

**Fluxo geral do dado (do extrator ao banco):**
`src/pages/*` → `src/services/*` → `/api` (Vite proxy) → `backend/app/routers/*` → `backend/app/domain/*` → `backend/app/models.py` → Supabase(Postgres) → `backend/app/services/realtime.py` → `src/services/realtime.ts` → `src/context/AppContext.tsx`.

---

# Nome do Arquivo: backend/app/main.py
**Propósito:** Aplicação FastAPI do FinControl: criação do app, ciclo de vida (lifespan), middlewares (rate limit, cabeçalhos de segurança, aviso de tempo real, log de requisição), handler global de erro e registro das rotas.

## Implementação: 🚀 Boot, ciclo de vida e infraestrutura
- **[Linhas 1-72 ~]** `# 🚀 [INÍCIO: BACKEND - MAIN]` -> cabeçalho do módulo (imports, app, tags)
- **[Linhas 73-95 ~]** `def _avisar_schema_atrasado() -> None:` -> aviso de migração pendente
- **[Linhas 96-148 ~]** `@asynccontextmanager` -> `async def lifespan(_app: FastAPI) -> AsyncIterator[None]` (init do banco, registros, workers)
- **[Linhas 149-179 ~]** `@app.middleware("http")` -> `async def limitar_requisicoes(request: Request, call_next)`
- **[Linhas 180-200 ~]** `@app.middleware("http")` -> `async def cabecalhos_de_seguranca(request: Request, call_next)`
- **[Linhas 201-242 ~]** `@app.middleware("http")` -> `async def avisar_tempo_real(request: Request, call_next)`
- **[Linhas 243-281 ~]** `@app.middleware("http")` -> `async def registrar_requisicao(request: Request, call_next)`
- **[Linhas 282-338 ~]** `@app.exception_handler(Exception)` -> `async def erro_inesperado(request, exc) -> JSONResponse`
- **[Linhas 339-346 ~]** `@app.get("/", tags=["infra"])` -> health/raiz da API

---

# Nome do Arquivo: backend/app/config.py
**Propósito:** Configuração central tipada (`Settings` via Pydantic BaseSettings): URL do banco normalizada, chaves do Supabase, features ligadas por env e validação de runtime que derruba o boot quando falta algo essencial.

## Implementação: ⚙️ Normalização de URL, resumo e Settings
- **[Linhas 1-23 ~]** `# 🚀 [INÍCIO: BACKEND - CONFIG]` -> cabeçalho do módulo
- **[Linhas 24-37 ~]** `def _strip_libpq_only_params(url: str) -> str:` -> remove params incompatíveis com psycopg3
- **[Linhas 38-52 ~]** `def _normalize_db_url(url: str) -> str:` -> normaliza a URL do Postgres (pooler/Supabase)
- **[Linhas 53-70 ~]** `def env_summary() -> dict[str, int]:` -> resumo (sem segredo) para logs/diagnóstico
- **[Linhas 71-418 ~]** `class Settings(BaseSettings):` -> todas as chaves de ambiente do app
- **[Linhas 419-457 ~]** `def validate_runtime_settings() -> None:` -> validação obrigatória no boot

---

# Nome do Arquivo: backend/app/{db,registry,schemas,models}.py
**Propósito:** Camada de persistência e contrato: engine/sessão SQLAlchemy, registro de recursos, geração de schemas Pydantic a partir do ORM e os modelos que espelham o Postgres (Supabase).

## Implementação: 💾 Engine, sessão, registro e schemas
- **[db.py · Linhas 27-37 ~]** `# 💾 [INÍCIO: BANCO DE DADOS - DB]` -> `class Base(DeclarativeBase)`
- **[db.py · Linhas 38-54 ~]** `def _build_engine() -> Engine | None:` -> engine a partir de `Settings`
- **[db.py · Linhas 55-73 ~]** `def init_db() -> None:` -> cria no boot o que falta
- **[db.py · Linhas 74-96 ~]** `def revisoes_do_banco() -> tuple[str | None, str | None]:` -> revisão aplicada × esperada (Alembic)
- **[db.py · Linhas 97-109 ~]** `def get_db() -> Iterator[Session]:` -> dependência de sessão por requisição
- **[registry.py · Linhas 1-66 ~]** `# 🚀 [INÍCIO: BACKEND - REGISTRY]` -> inventário de recursos/tabelas expostos
- **[registry.py · Linhas 67-69 ~]** `def resource_for(name: str) -> type[DeclarativeBase] | None:` -> resolve recurso por nome
- **[schemas.py · Linhas 18-35 ~]** `# 🚀 [INÍCIO: BACKEND - SCHEMAS]` -> `def _python_type(column: Any) -> Any:`
- **[schemas.py · Linhas 36-70 ~]** `def schema_for(model) -> type[BaseModel]:` -> schema Pydantic derivado do ORM
- **[models.py · Linhas 1-673 ~]** `# 💾 [INÍCIO: BANCO DE DADOS - MODELS]` -> tabelas (contas, lançamentos, faturas, DRE, folha, patrimônio, importações, auditoria, workspace)
- **[migrations/env.py · Linhas 1-111 ~]** `# 💾 [INÍCIO: MIGRAÇÃO - ENV]` -> Alembic (⚠️ `versions/` é gerado — não marcar)

## Implementação: 🚨 Segurança, 🔍 Logs e entrada da SPA
- **[security.py · Linhas 34-45 ~]** `# 🚀 [INÍCIO: BACKEND - SECURITY]` -> `_jwks_client()`
- **[security.py · Linhas 46-76 ~]** `def decode_token(token: str) -> dict:` -> valida o JWT do Supabase
- **[security.py · Linhas 78-139 ~]** `class CurrentUser` -> `_nome_do_usuario` · `_identidade` · `user_from_token`
- **[security.py · Linhas 140-216 ~]** `def get_current_user(...)` -> `get_current_user_id` · `user_id_or_anonymous` · `require_operator_key` · `owned_workspace_ids`
- **[logs.py · Linhas 41-132 ~]** `# 🚀 [INÍCIO: BACKEND - LOGS]` -> `sem_segredo` · `FiltroDeSegredos` · `FormatadorSemSegredos` · `instalar_filtro_de_segredos`
- **[logs.py · Linhas 133-228 ~]** `def pseudonimizar(user_id)` -> `FormatadorJson` · `FiltroDoApp` · `instalar_logs_estruturados`
- **[src/main.tsx · Linhas 1-28 ~]** `// 🚀 [INÍCIO: APP - MAIN]` -> `createRoot(...).render(<App />)` + providers
- **[src/App.tsx · Linhas 1-47 ~]** `// 🚀 [INÍCIO: APP - APP]` -> `export default App` (roteamento entre páginas)
- **[src/index.css · Linhas 1-N ~]** `/* 🎨 [INÍCIO: ESTILO - INDEX] */` -> camadas Tailwind + tokens visuais
- **[src/types/index.ts · Linhas 1-967 ~]** `// ⚙️ [INÍCIO: TIPOS - INDEX]` -> contratos de tipo do domínio (fonte de verdade no front)

## Implementação: ⚙️ Regras de negócio — `backend/app/domain/` (26 arquivos, ~7,3 mil linhas)
> Regras puras do domínio financeiro, sem HTTP. Cada arquivo tem o par `# ⚙️ [INÍCIO: DOMÍNIO - <NOME>]`.

| Arquivo | Linhas | Marcador (âncora) |
| --- | --- | --- |
| `balances.py` | 109 | `DOMÍNIO - BALANCES` |
| `categorization.py` | 382 | `DOMÍNIO - CATEGORIZATION` |
| `dates.py` | 70 | `DOMÍNIO - DATES` |
| `dedup.py` | 299 | `DOMÍNIO - DEDUP` |
| `defaults.py` | 25 | `DOMÍNIO - DEFAULTS` |
| `divergence.py` | 93 | `DOMÍNIO - DIVERGENCE` |
| `finance_rules.py` | 97 | `DOMÍNIO - FINANCE RULES` |
| `ignored.py` | 144 | `DOMÍNIO - IGNORED` |
| `ingest.py` | 439 | `DOMÍNIO - INGEST` |
| `installments.py` | 242 | `DOMÍNIO - INSTALLMENTS` |
| `inventory.py` | 106 | `DOMÍNIO - INVENTORY` |
| `lancamentos.py` | 144 | `DOMÍNIO - LANCAMENTOS` |
| `matching.py` | 151 | `DOMÍNIO - MATCHING` |
| `mercadopago.py` | 521 | `DOMÍNIO - MERCADOPAGO` |
| `naming.py` | 305 | `DOMÍNIO - NAMING` |
| `openfinance.py` | 408 | `DOMÍNIO - OPENFINANCE` |
| `payroll.py` | 108 | `DOMÍNIO - PAYROLL` |
| `pdf.py` | 559 | `DOMÍNIO - PDF` |
| `pdf_config.py` | 225 | `DOMÍNIO - PDF CONFIG` |
| `pdf_estrutura.py` | 1863 | `DOMÍNIO - PDF ESTRUTURA` |
| `provenance.py` | 192 | `DOMÍNIO - PROVENANCE` |
| `recurrence.py` | 147 | `DOMÍNIO - RECURRENCE` |
| `seed.py` | 449 | `DOMÍNIO - SEED` |
| `statements.py` | 162 | `DOMÍNIO - STATEMENTS` |
| `system_categories.py` | 97 | `DOMÍNIO - SYSTEM CATEGORIES` |

## Implementação: 🔄 Rotas HTTP — `backend/app/routers/` (19 arquivos, ~5,7 mil linhas)
> Camada fina: valida entrada, resolve o usuário (`security.py`) e delega ao domínio. Par `# 🔄 [INÍCIO: ROTA - <NOME>]`.

| Arquivo | Linhas | Marcador (âncora) |
| --- | --- | --- |
| `admin.py` | 1020 | `ROTA - ADMIN` |
| `analytics.py` | 205 | `ROTA - ANALYTICS` |
| `audit.py` | 62 | `ROTA - AUDIT` |
| `categories.py` | 152 | `ROTA - CATEGORIES` |
| `category_rules.py` | 228 | `ROTA - CATEGORY RULES` |
| `generic.py` | 232 | `ROTA - GENERIC` |
| `goals.py` | 96 | `ROTA - GOALS` |
| `imports.py` | 671 | `ROTA - IMPORTS` |
| `inventory.py` | 245 | `ROTA - INVENTORY` |
| `maintenance.py` | 138 | `ROTA - MAINTENANCE` |
| `mercadopago.py` | 985 | `ROTA - MERCADOPAGO` |
| `openfinance.py` | 662 | `ROTA - OPENFINANCE` |
| `payroll.py` | 177 | `ROTA - PAYROLL` |
| `realtime.py` | 55 | `ROTA - REALTIME` |
| `recurrences.py` | 121 | `ROTA - RECURRENCES` |
| `statements.py` | 139 | `ROTA - STATEMENTS` |
| `transactions.py` | 407 | `ROTA - TRANSACTIONS` |
| `workspaces.py` | 101 | `ROTA - WORKSPACES` |

## Implementação: 🔄 Serviços de apoio — `backend/app/services/` (9 arquivos, ~1,7 mil linhas)
> Efeitos colaterais e integrações: auditoria, fila de importação, provedores (Pluggy/Mercado Pago), rate limit, tempo real e storage.

| Arquivo | Linhas | Marcador (âncora) |
| --- | --- | --- |
| `audit.py` | 262 | `SERVIÇO - AUDIT` |
| `import_worker.py` | 235 | `SERVIÇO - IMPORT WORKER` |
| `mercadopago.py` | 340 | `SERVIÇO - MERCADOPAGO` |
| `observability.py` | 125 | `SERVIÇO - OBSERVABILITY` |
| `pluggy.py` | 223 | `SERVIÇO - PLUGGY` |
| `rate_limit.py` | 149 | `SERVIÇO - RATE LIMIT` |
| `realtime.py` | 245 | `SERVIÇO - REALTIME` |
| `storage.py` | 167 | `SERVIÇO - STORAGE` |

## Implementação: 🎨 Telas — `src/pages/` (30 arquivos, ~8 mil linhas)
> Uma página por domínio funcional; o shell/roteamento fica em `src/components/layout/MainLayout.tsx`. Par `// 🎨 [INÍCIO: PÁGINA - <NOME>]`.

| Arquivo | Linhas | Marcador (âncora) |
| --- | --- | --- |
| `AccountsPage.tsx` | 244 | `PÁGINA - ACCOUNTS` |
| `AIAssistantPage.tsx` | 151 | `PÁGINA - AIASSISTANT` |
| `BudgetPage.tsx` | 254 | `PÁGINA - BUDGET` |
| `CashFlowPage.tsx` | 55 | `PÁGINA - CASHFLOW` |
| `ClientsPage.tsx` | 232 | `PÁGINA - CLIENTS` |
| `CostCentersPage.tsx` | 288 | `PÁGINA - COSTCENTERS` |
| `CreditCardsPage.tsx` | 134 | `PÁGINA - CREDITCARDS` |
| `DashboardPage.tsx` | 550 | `PÁGINA - DASHBOARD` |
| `DREPage.tsx` | 99 | `PÁGINA - DRE` |
| `EmployeesPage.tsx` | 357 | `PÁGINA - EMPLOYEES` |
| `ExpensesPage.tsx` | 331 | `PÁGINA - EXPENSES` |
| `GoalsPage.tsx` | 184 | `PÁGINA - GOALS` |
| `ImportPage.tsx` | 313 | `PÁGINA - IMPORT` |
| `InstallmentsPage.tsx` | 273 | `PÁGINA - INSTALLMENTS` |
| `InventoryPage.tsx` | 526 | `PÁGINA - INVENTORY` |
| `InvestmentsPage.tsx` | 107 | `PÁGINA - INVESTMENTS` |
| `LoginPage.tsx` | 190 | `PÁGINA - LOGIN` |
| `NotificationsPage.tsx` | 56 | `PÁGINA - NOTIFICATIONS` |
| `PatrimonyPage.tsx` | 246 | `PÁGINA - PATRIMONY` |
| `ProfitDistributionPage.tsx` | 245 | `PÁGINA - PROFITDISTRIBUTION` |
| `ProLaborePage.tsx` | 289 | `PÁGINA - PROLABORE` |
| `ReceivablesPage.tsx` | 301 | `PÁGINA - RECEIVABLES` |
| `ReconciliationPage.tsx` | 232 | `PÁGINA - RECONCILIATION` |
| `RecurringPage.tsx` | 321 | `PÁGINA - RECURRING` |
| `ReportsPage.tsx` | 139 | `PÁGINA - REPORTS` |
| `RevenuesPage.tsx` | 264 | `PÁGINA - REVENUES` |
| `SettingsPage.tsx` | 547 | `PÁGINA - SETTINGS` |
| `StatementPage.tsx` | 172 | `PÁGINA - STATEMENT` |
| `TaxPlanningPage.tsx` | 503 | `PÁGINA - TAXPLANNING` |
| `TransactionsPage.tsx` | 405 | `PÁGINA - TRANSACTIONS` |

## Implementação: 🔄 Serviços do front — `src/services/` (25 arquivos, ~3 mil linhas)
> Cliente `/api`, acesso a dados e integrações. Par `// 🔄 [INÍCIO: SERVIÇO - <NOME>]` (testes: `🧪 TESTE - <NOME>`).

| Arquivo | Linhas | Marcador (âncora) |
| --- | --- | --- |
| `api.ts` | 150 | `SERVIÇO - API` |
| `categoryRules.ts` | 48 | `SERVIÇO - CATEGORYRULES` |
| `collection.ts` | 477 | `SERVIÇO - COLLECTION` |
| `db.ts` | 240 | `SERVIÇO - DB` |
| `goalMovements.ts` | 36 | `SERVIÇO - GOALMOVEMENTS` |
| `importPdf.ts` | 164 | `SERVIÇO - IMPORTPDF` |
| `imports.ts` | 135 | `SERVIÇO - IMPORTS` |
| `installments.ts` | 85 | `SERVIÇO - INSTALLMENTS` |
| `maintenance.ts` | 15 | `SERVIÇO - MAINTENANCE` |
| `mercadoPago.ts` | 168 | `SERVIÇO - MERCADOPAGO` |
| `openFinance.ts` | 100 | `SERVIÇO - OPENFINANCE` |
| `pdfExtractModels.ts` | 117 | `SERVIÇO - PDFEXTRACTMODELS` |
| `realtime.ts` | 178 | `SERVIÇO - REALTIME` |
| `settings.ts` | 72 | `SERVIÇO - SETTINGS` |
| `statements.ts` | 36 | `SERVIÇO - STATEMENTS` |
| `storage.ts` | 36 | `SERVIÇO - STORAGE` |
| `supabase.ts` | 32 | `SERVIÇO - SUPABASE` |
| `collection.test.ts` | 132 | `TESTE - COLLECTION` |
| `goalMovements.test.ts` | 62 | `TESTE - GOALMOVEMENTS` |
| `importPdf.test.ts` | 212 | `TESTE - IMPORTPDF` |
| `imports.test.ts` | 228 | `TESTE - IMPORTS` |
| `mercadoPago.test.ts` | 80 | `TESTE - MERCADOPAGO` |
| `pdfExtractModels.test.ts` | 119 | `TESTE - PDFEXTRACTMODELS` |
| `realtime.test.ts` | 74 | `TESTE - REALTIME` |
| `statements.test.ts` | 74 | `TESTE - STATEMENTS` |

## Implementação: 🔄 Estado global e hooks — `src/context/` e `src/hooks/`
> Bootstrap e estado compartilhado; o `AppContext` hidrata do backend e distribui para as páginas.

| Arquivo | Linhas | Marcador (âncora) |
| --- | --- | --- |
| `context/AppContext.tsx` | 1147 | `CONTEXTO - APPCONTEXT` |
| `context/AuthContext.tsx` | 194 | `CONTEXTO - AUTHCONTEXT` |
| `hooks/useFinancialChartModel.ts` | 32 | `HOOK - USEFINANCIALCHARTMODEL` |
| `hooks/useWorkspaceConfig.ts` | 15 | `HOOK - USEWORKSPACECONFIG` |

## Implementação: ⚙️ Regras puras do front — `src/lib/` (86 arquivos, ~9,4 mil linhas)
> Cálculos e regras **puras** usados pelas telas (dedup, recorrência, faturas, DRE, impostos, formatação). Cada arquivo tem o par `// ⚙️ [INÍCIO: LIB - <NOME>]` na linha 1 — localize pelo nome do arquivo (`Ctrl+Shift+F` por `[INÍCIO: LIB -`).
> **É aqui que os testes de `src/**/*.test.ts` batem:** ao mudar uma regra em `lib/`, rode `npm run test:frontend`.

## Implementação: 🎨 Componentes — `src/components/` (56 arquivos, ~8,9 mil linhas)
> UI reutilizável: layout (`components/layout/MainLayout.tsx` = shell/roteamento), formulários, gráficos (Recharts), modais e primitivos. Par `// 🎨 [INÍCIO: COMPONENTE - <NOME>]`.

## Implementação: 🧪 Testes
| Grupo | Arquivos | Linhas | Marcador (âncora) |
| --- | --- | --- | --- |
| `backend/tests/` (pytest) | 49 | ~13,3 mil | `# 🧪 [INÍCIO: TESTE - <NOME>]` |
| `src/tests/` (auditorias) | 7 | ~735 | `// 🧪 [INÍCIO: TESTE - <NOME>]` |
| `src/**/*.test.ts(x)` (vitest) | 8 | ~1,0 mil | `// 🧪 [INÍCIO: TESTE - <NOME>]` |

> Destaques do backend: `test_inspecao_sistema.py` (saúde/avisos/tempo real/webhooks), `*_parity.py` (paridade de cálculo), `test_security.py`, `test_rate_limit.py`, `test_rls_integration.py` (exige Supabase).

## Implementação: 🛠️ Scripts e build
| Arquivo | Linhas | Marcador (âncora) |
| --- | --- | --- |
| `scripts/antes-do-push.mjs` | 112 | `SCRIPT - ANTES DO PUSH` |
| `scripts/python-do-venv.mjs` | 38 | `SCRIPT - PYTHON DO VENV` |
| `scripts/smoke-render.tsx` | — | `SCRIPT - SMOKE RENDER` |
| `scripts/generate-icons.py` | — | `SCRIPT - GENERATE ICONS` |
| `scripts/verificar-backend.sh` | — | `SCRIPT - VERIFICAR BACKEND` |
| `vite.config.ts` · `postcss.config.js` · `index.html` | 3184 b · 97 b · 1644 b | `BUILD` / `HTML` |

---

# Anexo — Convenção de marcação (resumo executável)

1. **Formato:** `<comentário> <emoji> [INÍCIO: ÁREA - NOME]` … `<comentário> <emoji> [FIM: ÁREA - NOME]` — nomes **idênticos**.
2. **Comentário por linguagem:** `//` TS/TSX/JS · `#` Python/Shell · `/* */` CSS · `<!-- -->` HTML. Shebang: par **depois** da linha 1.
3. **Emoji × área:** 🚀 APP/BACKEND/BUILD/HTML · 💾 BANCO DE DADOS/MIGRAÇÃO · 🔄 SERVIÇO/ROTA/CONTEXTO/HOOK · ⚙️ DOMÍNIO/LIB/TIPOS · 🎨 PÁGINA/COMPONENTE/ESTILO · 🧪 TESTE/SCRIPT · 🚨 CRÍTICO · 📊 MÉTRICAS.
4. **Fase 1 (feita):** par file-level em **todos** os 333 arquivos de código (0 desbalanceados).
5. **Fase 2 (incremental):** ao editar um bloco, criar o par **de bloco** dentro do file-level, com o mesmo vocabulário — e atualizar esta bússola.
6. **Não marcar (gerados):** `dist/`, `.smoke/`, `node_modules/`, `backend/.venv/`, `**/__pycache__/`, `.pytest_cache/`, `backend/migrations/versions/**`, `package-lock.json`, `.env*`, `*.log`.
7. **Validação depois de editar:** `npm run test:frontend` · `npm run test:backend` · `npm run build` · `node scripts/antes-do-push.mjs`.
8. **Regra de Ouro:** toda alteração de código **atualiza** o trecho correspondente deste documento (linhas `~`, âncora e assinatura).

---

Antes de começar qualquer ação me faça perguntas para se sertificar de que de fato entendeu, uma de cada vez e com 3 opções de escolha. Depois que estivermos alinhado me peça para mudo o modo para Act.





---

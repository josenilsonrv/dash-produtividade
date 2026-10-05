# Bússola de Arquitetura — FinControl (`meu-projeto`)

**Propósito:** Mapa de indexação do FinControl (SPA React/TypeScript + API FastAPI + Supabase). Agrupa os blocos por **FLUXO LÓGICO** (não pela ordem física). Cada linha traz `[Linhas XX-YY ~]`, o **1º comentário de ancoragem real** e a **assinatura**. Para as áreas grandes, uma **tabela** `arquivo | linhas | marcador` permite localizar o arquivo num piscar de olhos.

> **Como ler:** `- **[Linhas XX-YY ~]** \`âncora real\` -> \`assinatura\``.
> **Manutenção:** ao alterar código, atualize as linhas `~` e as assinaturas afetadas.
> **⚠️ Regras obrigatórias:** antes de editar, leia **`.clinerules/regras-de-edicao.md`** (padrão de marcação + Regra de Ouro de atualizar esta bússola).
> **Marcação:** **fase 1 + fase 2 concluídas** — par **file-level** em todos os arquivos + pares **de bloco** (`[INÍCIO: ÁREA - NOME - SÍMBOLO]`) em cada função/classe/const/`describe`. Ao criar um bloco novo, marque-o e atualize esta bússola.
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
- **[Linhas 1-75 ~]** `# 🚀 [INÍCIO: BACKEND - MAIN]` -> cabeçalho do módulo (imports, app, tags)
- **[Linhas 76-101 ~]** `# 🚀 [INÍCIO: BACKEND - MAIN - AVISAR SCHEMA ATRASADO]` -> `def _avisar_schema_atrasado() -> None:`
- **[Linhas 102-156 ~]** `# 🚀 [INÍCIO: BACKEND - MAIN - LIFESPAN]` -> `async def lifespan(_app: FastAPI) -> AsyncIterator[None]:`
- **[Linhas 157-189 ~]** `# 🚀 [INÍCIO: BACKEND - MAIN - LIMITAR REQUISICOES]` -> `async def limitar_requisicoes(request, call_next)`
- **[Linhas 190-212 ~]** `# 🚀 [INÍCIO: BACKEND - MAIN - CABECALHOS DE SEGURANCA]` -> `async def cabecalhos_de_seguranca(request, call_next)`
- **[Linhas 213-256 ~]** `# 🚀 [INÍCIO: BACKEND - MAIN - AVISAR TEMPO REAL]` -> `async def avisar_tempo_real(request, call_next)`
- **[Linhas 257-297 ~]** `# 🚀 [INÍCIO: BACKEND - MAIN - REGISTRAR REQUISICAO]` -> `async def registrar_requisicao(request, call_next)`
- **[Linhas 298-360 ~]** `# 🚀 [INÍCIO: BACKEND - MAIN - ERRO INESPERADO]` -> `async def erro_inesperado(request, exc)`
- **[Linhas 361-369 ~]** `# 🚀 [INÍCIO: BACKEND - MAIN - ROOT]` -> `def root() -> dict[str, str]:`

---

# Nome do Arquivo: backend/app/config.py
**Propósito:** Configuração central tipada (`Settings` via Pydantic BaseSettings): URL do banco normalizada, chaves do Supabase, features ligadas por env e validação de runtime que derruba o boot quando falta algo essencial.

## Implementação: ⚙️ Normalização de URL, resumo e Settings
- **[Linhas 1-23 ~]** `# 🚀 [INÍCIO: BACKEND - CONFIG]` -> cabeçalho do módulo
- **[Linhas 24-39 ~]** `# 🚀 [INÍCIO: BACKEND - CONFIG - STRIP LIBPQ ONLY PARAMS]` -> `def _strip_libpq_only_params(url: str) -> str:`
- **[Linhas 40-56 ~]** `# 🚀 [INÍCIO: BACKEND - CONFIG - NORMALIZE DB URL]` -> `def _normalize_db_url(url: str) -> str:`
- **[Linhas 57-76 ~]** `# 🚀 [INÍCIO: BACKEND - CONFIG - ENV SUMMARY]` -> `def env_summary() -> dict[str, int]:`
- **[Linhas 77-426 ~]** `# 🚀 [INÍCIO: BACKEND - CONFIG - SETTINGS]` -> `class Settings(BaseSettings):`
- **[Linhas 427-467 ~]** `# 🚀 [INÍCIO: BACKEND - CONFIG - VALIDATE RUNTIME SETTINGS]` -> `def validate_runtime_settings() -> None:`

---

# Nome do Arquivo: backend/app/{db,registry,schemas,models}.py
**Propósito:** Camada de persistência e contrato: engine/sessão SQLAlchemy, registro de recursos, geração de schemas Pydantic a partir do ORM e os modelos que espelham o Postgres (Supabase).

## Implementação: 💾 Engine, sessão, registro e schemas
- **[db.py · Linhas 1-26 ~]** `# 💾 [INÍCIO: BANCO DE DADOS - DB]` -> imports e montagem do engine
- **[db.py · Linhas 27-39 ~]** `# 🚀 [INÍCIO: BACKEND - DB - BASE]` -> `class Base(DeclarativeBase):`
- **[db.py · Linhas 40-58 ~]** `# 🚀 [INÍCIO: BACKEND - DB - BUILD ENGINE]` -> `def _build_engine() -> Engine | None:`
- **[db.py · Linhas 59-79 ~]** `# 🚀 [INÍCIO: BACKEND - DB - INIT DB]` -> `def init_db() -> None:`
- **[db.py · Linhas 80-104 ~]** `# 🚀 [INÍCIO: BACKEND - DB - REVISOES DO BANCO]` -> `def revisoes_do_banco() -> tuple[str | None, str | None]:`
- **[db.py · Linhas 105-119 ~]** `# 🚀 [INÍCIO: BACKEND - DB - GET DB]` -> `def get_db() -> Iterator[Session]:`
- **[registry.py · Linhas 1-69 ~]** `# 🚀 [INÍCIO: BACKEND - REGISTRY]` -> inventário de recursos + `def resource_for(name: str)`
- **[schemas.py · Linhas 18-37 ~]** `# 🚀 [INÍCIO: BACKEND - SCHEMAS - PYTHON TYPE]` -> `def _python_type(column: Any) -> Any:`
- **[schemas.py · Linhas 38-74 ~]** `# 🚀 [INÍCIO: BACKEND - SCHEMAS - SCHEMA FOR]` -> `def schema_for(model) -> type[BaseModel]:`
- **[models.py · Linhas 1-807 ~]** `# 💾 [INÍCIO: BANCO DE DADOS - MODELS]` -> tabelas (contas, lançamentos, faturas, DRE, folha, patrimônio, importações, auditoria, workspace)
- **[migrations/env.py · Linhas 1-N ~]** `# 💾 [INÍCIO: MIGRAÇÃO - ENV]` -> Alembic (⚠️ `versions/` é gerado — não marcar)

## Implementação: 🚨 Segurança e 🔍 Logs
- **[security.py · Linhas 34-47 ~]** `# 🚀 [INÍCIO: BACKEND - SECURITY - JWKS CLIENT]` -> `def _jwks_client() -> PyJWKClient:`
- **[security.py · Linhas 48-81 ~]** `# 🚀 [INÍCIO: BACKEND - SECURITY - DECODE TOKEN]` -> `def decode_token(token: str) -> dict:`
- **[security.py · Linhas 82-151 ~]** `... - CURRENT USER / NOME DO USUARIO / IDENTIDADE / USER FROM TOKEN` -> `class CurrentUser` + 3 helpers
- **[security.py · Linhas 152-238 ~]** `... - GET CURRENT USER (ID) / ANONYMOUS / REQUIRE OPERATOR KEY / OWNED WORKSPACE IDS` -> dependências FastAPI e autorização por workspace
- **[logs.py · Linhas 41-107 ~]** `... - SEM SEGREDO / LIMPAR / FILTRO DE SEGREDOS / FORMATADOR SEM SEGREDOS / LOGGERS EXISTENTES` -> redação de segredo no log
- **[logs.py · Linhas 108-196 ~]** `... - INSTALAR FILTRO DE SEGREDOS / PSEUDONIMIZAR / FORMATADOR JSON` -> instalação e formato estruturado
- **[logs.py · Linhas 197-248 ~]** `... - FILTRO DO APP / INSTALAR LOGS ESTRUTURADOS` -> configuração final
- **[src/main.tsx · Linhas 1-N ~]** `// 🚀 [INÍCIO: APP - MAIN]` -> `createRoot(...).render(<App />)` + providers
- **[src/App.tsx · Linhas 1-N ~]** `// 🚀 [INÍCIO: APP - APP]` -> roteamento entre páginas
- **[src/index.css · Linhas 1-N ~]** `/* 🎨 [INÍCIO: ESTILO - INDEX] */` -> camadas Tailwind + tokens visuais
- **[src/types/index.ts · Linhas 1-1253 ~]** `// ⚙️ [INÍCIO: TIPOS - INDEX]` -> contratos de tipo do domínio (fonte de verdade no front)

## Implementação: ⚙️ Regras de negócio — `backend/app/domain/` (35 arquivos, ~8,2 mil linhas)
> Regras puras do domínio financeiro, sem HTTP. Cada arquivo tem o par `# ⚙️ [INÍCIO: DOMÍNIO - <NOME>]`.

| Arquivo | Linhas | Marcador (âncora) |
| --- | --- | --- |
| `__init__.py` | 2 | `` |
| `accounts.py` | 53 | `DOMÍNIO - ACCOUNTS` |
| `balances.py` | 364 | `DOMÍNIO - BALANCES` |
| `categorization.py` | 601 | `DOMÍNIO - CATEGORIZATION` |
| `conciliation.py` | 189 | `DOMÍNIO - CONCILIATION` |
| `dates.py` | 99 | `DOMÍNIO - DATES` |
| `dedup.py` | 439 | `DOMÍNIO - DEDUP` |
| `defaults.py` | 25 | `DOMÍNIO - DEFAULTS` |
| `divergence.py` | 107 | `DOMÍNIO - DIVERGENCE` |
| `dre.py` | 175 | `DOMÍNIO - DRE` |
| `finance_rules.py` | 219 | `DOMÍNIO - FINANCE RULES` |
| `ignored.py` | 154 | `DOMÍNIO - IGNORED` |
| `ingest.py` | 696 | `DOMÍNIO - INGEST` |
| `installments.py` | 500 | `DOMÍNIO - INSTALLMENTS` |
| `inventory.py` | 118 | `DOMÍNIO - INVENTORY` |
| `lacunas.py` | 264 | `DOMÍNIO - LACUNAS` |
| `lancamentos.py` | 174 | `DOMÍNIO - LANCAMENTOS` |
| `lastro.py` | 332 | `DOMÍNIO - LASTRO` |
| `matching.py` | 229 | `DOMÍNIO - MATCHING` |
| `mercadopago.py` | 651 | `DOMÍNIO - MERCADOPAGO` |
| `naming.py` | 331 | `DOMÍNIO - NAMING` |
| `openfinance.py` | 460 | `DOMÍNIO - OPENFINANCE` |
| `patrimony.py` | 94 | `DOMÍNIO - PATRIMONY` |
| `patrimony_movements.py` | 200 | `DOMÍNIO - PATRIMONY MOVEMENTS` |
| `payroll.py` | 116 | `DOMÍNIO - PAYROLL` |
| `pdf.py` | 598 | `DOMÍNIO - PDF` |
| `pdf_config.py` | 243 | `DOMÍNIO - PDF CONFIG` |
| `pdf_estrutura.py` | 1979 | `DOMÍNIO - PDF ESTRUTURA` |
| `pote.py` | 191 | `DOMÍNIO - POTE` |
| `provenance.py` | 188 | `DOMÍNIO - PROVENANCE` |
| `recurrence.py` | 161 | `DOMÍNIO - RECURRENCE` |
| `seed.py` | 469 | `DOMÍNIO - SEED` |
| `series.py` | 182 | `DOMÍNIO - SERIES` |

| `statements.py` | 200 | `DOMÍNIO - STATEMENTS` |
| `system_categories.py` | 167 | `DOMÍNIO - SYSTEM CATEGORIES` |

> **Fase 1 (plano de lacunas) — DETECTOR de pote no TEXTO (`domain/pote.py`):** além de ler as PONTAS no JSON do provedor (`domain/mercadopago.py::movimentacao_de_pote`, §60), o app reconhece a movimentação de POTE na **descrição do extrato** (PDF/OFX/CSV). A tabela ÚNICA `VERBOS_DE_POTE` mapeia verbo → direção: `Dinheiro reservado`/`Reserva por gastos`/`Reserva programada` = **aporte** (saldo → pote, valor NEGATIVO) e `Dinheiro retirado` = **resgate** (pote → saldo, POSITIVO). `aviso_de_movimentacoes_de_pote(texto)` monta o hint "Movimentação de pote detectada (N)" que o `POST /api/imports/pdf` (`routers/imports.py::preview_pdf`) anexa em `avisos` — informativo, NÃO bloqueia. Trava: `backend/tests/test_pote.py` (frases reais dos extratos de ago–out/2026 + integração do hint no preview).

> **Fase 2 (plano de lacunas) — INGESTÃO com as DUAS pontas (`contaPoteId`):** o `POST /api/mercadopago/sync` passou a aceitar `contaPoteId` (a conta do cofrinho). Quando ele vem, `domain/mercadopago.py::virar_transferencia_de_pote` converte a movimentação de pote em **`transfer`**: APORTE = `saldo → pote` (`accountId` = conta do MP, `toAccountId` = pote) e RESGATE = `pote → saldo`. Sem `contaPoteId`, o lançamento segue PONTA ÚNICA (receita/despesa com a categoria "Transferências", como antes). `routers/mercadopago.py::importar_do_provedor` recalcula o saldo da conta do POTE (`saldo_das_movimentacoes`) depois de gravar — o dinheiro move as DUAS contas. A conta do pote tem de ser do MESMO workspace (senão **422**). Trava: `backend/tests/test_import_pote.py`.

> **Fase 3 (plano de lacunas) — escolha da CONTA DO POTE na tela:** o `MercadoPagoModal.tsx` ganhou o seletor "Conta do pote (cofrinho)" — a lista das contas de **investimento** do workspace — cujo valor vai no corpo do `POST /api/mercadopago/sync` como `contaPoteId` (`services/mercadoPago.ts::importarDoMercadoPago(workspaceId, janela, trazerDeVolta, contaPoteId)`). Escolhida, a movimentação de pote do provedor vira **TRANSFERÊNCIA das duas pontas** (Fase 2); sem escolha, o campo nem vai no corpo e o lançamento segue ponta única. Trava: `src/services/mercadoPago.test.ts` (o corpo manda/omite `contaPoteId`) + `npm run build`.

> **Fase 4 (plano de lacunas) — SINÔNIMOS numa tabela ÚNICA:** `domain/pote.py::VERBOS_DE_POTE` é a fonte ÚNICA dos verbos de pote (verbo → direção); quem ensinar um verbo novo mexe SÓ ali. `NOMES_DE_POTE_CONHECIDOS` cataloga os cofrinhos reais (Reserva, Curtição, Compras, Etapa, Ferrari, Despesas, Pagamentos) — é dica, não trava. Trava: `test_pote.py::test_tabela_unica_de_sinonimos`.

> **Fase 5 (plano de lacunas) — PAINEL "SAÚDE DOS SALDOS":** `domain/lacunas.py::lacunas_do_workspace` é SOMENTE-LEITURA e devolve as SEIS lacunas que o app precisa DENUNCIAR: (1) `saldo_negativo`, (2) `conta_inexistente` — lançamento apontando p/ conta excluída (o §44 só pega `transfer`), (3) `pote_sem_transferencia` — movimento de pote do MP fora de `transfer` (§60), (4) `lote_duplicado` — o mesmo `file` importado 2×, (5) `saldo_nao_fecha` — `balance` ≠ soma dos lançamentos, (6) `sem_external_id` — importado sem o id do provedor. Cada item traz `{kind, title, text, count, alvos}`. O `GET /api/dashboard/summary` publica `lacunas` (`routers/admin.py::dashboard_summary`) e o `DashboardPage.tsx` as mostra como INSIGHTS (vêm PRIMEIRO, sem corte) — tipo em `services/analytics.ts::LacunaDeSaldo`. Trava: `backend/tests/test_balances_health.py` + `npm run build`.

> **Fase 6 (plano de lacunas) — `externalId` do extrato ("ID da operação"):** `domain/pote.py::id_da_operacao(linha)` lê o "ID da operação" (9–14 dígitos) da LINHA do extrato do MP — é ele que vira `externalId` e torna a reimportação idempotente (1º nível do dedup, §43). O BACKFILL das linhas já gravadas sem id aparece no painel **`sem_external_id`** (Fase 5) e é aplicado pelos scripts (`--apply`, sempre com preview). Trava: `test_pote.py::test_id_da_operacao_do_extrato`.

> **speed/T2 — INGESTÃO com UMA leitura por lote (`domain/ingest.py::ingerir_lote_fatiado`):** o custo da importação de arquivo deixou de crescer com `páginas × histórico`. Antes, CADA página de `ingerir_candidatos` relia a base inteira (dedup), o workspace inteiro (pareamento) E o histórico de categorização, e reindexava tudo — com o lote em fatias de `FATIA_DE_INGESTAO` (1000) isso multiplicava o custo por página. Agora o DRIVER monta base + índice de dedup (`dedup.indexar_existentes`), as decisões "não é duplicata" (`ignored.chaves_nao_duplicata`) e o `CategoriaContexto` UMA vez por lote e os REPASSA às páginas; o índice é ATUALIZADO a cada página (`dedup.acrescentar_ao_indice`), então a dedup continua enxergando o lote inteiro (linha repetida entre páginas entra UMA vez). O **pareamento** (`matching.parear_workspace`) também saiu do laço: roda UMA vez no fim do lote (`parear=False` por página). `ingerir_candidatos` ganhou os parâmetros OPCIONAIS `base`/`indice`/`nao_duplicatas`/`contexto`/`parear` — sem eles o comportamento é o anterior (relê do banco: caminho dos provedores, tempo real e testes). `classificar_candidatos` aceita `indice` pronto. Paridade travada por `backend/tests/test_ingest_fatiado_parity.py` (página única × fatiado, dedup entre páginas, pareamento entre páginas, retomada) + `test_ingest_fatiado.py`, `test_dedup_parity.py` e `test_matching.py`. **ETAPA e PROGRESSO:** o recibo publica `stage` (`queued`|`writing`|`matching`|`done`, migração `d8e0f2a4b6c8`) e o `GET /imports/{jobId}/status` devolve também `stage`/`total`/`processed`; `StatusDoLote` mostra a **etapa** + barra **`X de Y (Z%)`** (`lib/importStatus.ts::etapaDoStatus`/`progressoDoLote`, testes `test_import_stage.py` e `importStatus.test.ts`).

> **§50 — o que é FATO num lançamento importado** (`domain/provenance.py`): **valor, data, cartão**, a **conta de origem ORIGINAL** (`originalAccountId`, migração `a5c7e9b1d3f5`) e o **VÍNCULO** com a importação (`importJobId`, `externalId`, `originalDescription`, `counterparties`) não se reescrevem. **Tipo, a conta de origem ATUAL (organização — o valor original fica em `originalAccountId`), destino, título, categoria, subcategoria, centro de custo, anotações e situação são do USUÁRIO** — ajustá-los marca `userEdited`, e o pareamento (§52) não desfaz a escolha. Espelho no front: `src/lib/transactionSource.ts` (`FACT_FIELDS` + `keepFacts`, que também preserva o vínculo); o **contrato é testado** em `src/tests/contratoFatos.test.ts`, que lê o `.py` como texto e exige `FACT_FIELDS` (front) ⊆ `FACT_FIELDS` (servidor). A memória do `learned` (`domain/categorization.py`) é por **DESCRIÇÃO** (o estabelecimento/nome), não por tipo: ajustar o tipo de um lançamento antigo não apaga a categoria daquele estabelecimento.

> **§64 — o CHUTE FINAL deixou de categorizar: o que vem de FORA sem REGRA fica SEM CATEGORIA.** Importado/sincronizado que NÃO casa **regra permanente** nem **palavra-chave** (e, no Open Finance, `provider`) **não recebe mais a "primeira do tipo"**: entra com `categoryId=""`/`categorySource=""` — visível no filtro **"Não categorizadas (a verificar)"** da tela de Transações (`GET /api/transactions?semCategoria=true`, MESMA régua no `/count`) para o usuário ensinar uma **REGRA PERMANENTE** (§45). Os 3 pontos onde o chute existia: `domain/categorization.py::categorizar` (arquivo — `elif de_fora:` deixa vazio), `routers/mercadopago.py::_preparar_pagamentos` e `routers/openfinance.py::_preparar_lancamentos` (sem `provider`/palavra-chave → vazio; o Open Finance **também** deixou de rotular o chute como `keyword`). O que **continua** categorizando: `manual`/`system`, `rule`, `provider` do banco e `keyword`; a transferência interna detectada (`detected`, §47/§60) segue. O manual/gerado (origem INTERNA) **não** mudou: no formulário a categoria é obrigatória (`src/lib/categorizer.ts::resolveCategory` mantém o `fallback`). **Histórico:** `domain/categorization.py::rebaixar_fallback_importado` (+ `scripts/rebaixar-fallback.py`, **dry-run** por padrão) devolve para "sem categoria" os importados/sincronizados que entraram como `fallback`, **preservando** `manual`/`system` e o que o usuário editou (`userEdited`); o filtro também aceita `categorySource == "fallback"` como rede de segurança. Categoria **não** entra em saldo/resultado. **Exibição:** a tela mostra **"Não categorizada"** quando a linha está sem categoria OU veio do chute final (`src/lib/transactionSource.ts::estaSemCategoria` — a MESMA régua do filtro, usada em `TransactionsPage`); antes a coluna mostrava o nome da categoria do chute, contradizendo o filtro. Travas: `test_categorizacao_fluxo.py::test_importado_sem_regra_nem_palavra_fica_sem_categoria`, `test_api_transactions.py::test_filtro_sem_categoria_traz_o_vazio_e_o_chute_antigo`, `test_rebaixar_fallback.py` e `src/tests/transacoesJanelaEFiltro.test.ts`.

> **§65 — a BUSCA cobre TODAS as colunas.** O parâmetro `search` (lista **e** `/count`) deixou de casar só a `description`: `routers/transactions.py::_busca` monta o `or_` com descrição + nome ORIGINAL (§53), `notes`, `externalId`, `type`/`status`/`source`, a DATA (`YYYY-MM-DD`), CONTRA-PARTES (JSON — o nome do estabelecimento/pessoa), o NOME da **categoria** e o NOME da **conta** (origem OU destino, via subconsulta em `Category`/`Account`) e, quando o termo é NUMÉRICO, o **valor** exato. Mesma régua na lista e na contagem. No front (`TransactionsPage`), o campo de busca fica **ACIMA** do filtro de mês no **mobile** (`order-first sm:order-none`; no desktop volta à posição original). Travas: `test_api_transactions.py::test_busca_cobre_todas_as_colunas` e `src/tests/transacoesJanelaEFiltro.test.ts`.

> **§66 — VALORES por TIPO e CATEGORIA na tela de Transações (a régua ÚNICA dos filtros).** A lista é **PAGINADA**, então os valores NÃO podem sair da fatia visível: `GET /api/transactions/summary` (novo em `routers/transactions.py`) agrega o conjunto INTEIRO que casa com os filtros e devolve `byType` (`income`/`expense`/`transfer`) e `byCategory` (mapa `categoryId -> total`; `""` = sem categoria, §64). Os TRÊS consumidores — lista, `/count` e `/summary` — aplicam os filtros pelo MESMO `_filtrar` (extraído nesta fase; antes cada rota repetia os `if`, o que podia divergir). No front (`TransactionsPage`), `filtrosBase` alimenta a contagem e o resumo e a lista acrescenta só o `limit`; um `Card` (espelho de **Despesas/Receitas**) mostra SEMPRE os valores de **TODOS os tipos** e de **TODAS as categorias** (0 quando não há lançamento; a cor vem da categoria) e muda com cada filtro. Travas: `test_api_transactions.py::test_summary_traz_valores_por_tipo_e_categoria_e_respeita_filtros` + `src/tests/transacoesJanelaEFiltro.test.ts`.

> **§47 — regra permanente de TRANSFERÊNCIA (tipo + conta de origem + conta de destino)**: ensinar uma transferência entre contas próprias cria uma `CategoryRule` com `type="transfer"`, `toAccountId` (destino, migração `b1c2d3e4f5a6`) e `accountId` (origem, migração `a5c7e9b1d3f5`) — ambos opcionais. As próximas importações que casarem com a palavra entram como `transfer` **apontando para essa conta de destino** — e, quando a regra ensina as **DUAS pontas**, o **par é SIMÉTRICO**: `orientar_par_ensinado` (`domain/categorization.py`) usa a **direção do próprio lançamento** (a leitura do provedor sobre a conta dele: `income` = entrou nela, então ela é o DESTINO; `expense` = saiu dela, então ela é a ORIGEM) para decidir quem é origem e quem é destino — um valor que saiu da carteira entra no cofrinho e o inverso também, sem reensinar a regra. O `aplicar_regra_de_transferencia` decide isso junto da categoria, no MESMO ponto por onde passam arquivo, Mercado Pago e Open Finance. Nos fluxos de PROVEDOR o candidato já chega com `categoryId`/`categorySource` resolvidos, então o `categorizar` não roda: o par tipo+destino é aplicado ali mesmo, logo após o casamento da regra (`routers/mercadopago.py::_preparar_pagamentos` e `routers/openfinance.py::_preparar_lancamentos`) — inclusive no lançamento que o "trazer de volta" recria (era o bug: voltavam como despesa, sem o destino). Ao fim do sync, `domain/balances.py::acertar_contas_das_transferencias` acerta as **DUAS pontas**: o MESMO `apply_effect` da escrita (débito na ORIGEM, crédito no DESTINO — no caso origem = destino vale só o crédito, §47). A conta do **PROVEDOR** apenas recebe o efeito e é sobrescrita pelo recálculo (`saldo_das_movimentacoes`, §F1/§48) logo depois, sem dupla contagem; a do Open Finance fica com a instituição (§48). Antes a função só **creditava o destino**: uma ORIGEM que é conta `app` (o cofrinho) acumulava crédito a cada sincronização. Trava: `test_mercadopago.py::test_regra_de_transferencia_acerta_as_duas_pontas_no_sync`. A regra de transferência casa **qualquer direção** (a direção de uma ponta única importada é leitura nossa, não fato do extrato) e **aplica ao histórico quando o usuário pede** (`applyNow`): os lançamentos anteriores de mesmo nome são convertidos em `transfer` (tipo, **conta de origem E destino** ensinados) e o **efeito no saldo é reacertado** — `_converter_para_transferencia` (`routers/category_rules.py`) reverte o efeito antigo e aplica o da transferência (débito na origem, crédito no destino); uma DESPESA que era transferência mantém a origem debitada e credita o destino, enquanto uma RECEITA deixa de somar na origem e passa a ser saída dela (o mesmo que a regra faz nas importações futuras). O que o **usuário assumiu** não é convertido (`userEdited`, `categorySource` `manual`/`system` — §50/§M9), e contas cujo saldo vem da instituição não são tocadas (§48). Espelho no front: `src/lib/categorizer.ts` (`regraCasada`/`ruleCategoryId`, `alcanceDaRegra` sem filtro de tipo) e o bloco de persistência do `TransactionFormModal` (mostra "Regra permanente" na transferência e envia `type: "transfer"` + `accountId` (origem) + `toAccountId` (destino)). Na tela, as **contas de origem E destino** de um lançamento importado são EDITÁVEIS (organização do usuário, §50) — o valor ORIGEM da conta fica guardado em `originalAccountId` (fato) e a modal mostra os "dados originais" no rodapé. O **destino pode ser a MESMA conta** da origem — e nesse caso **vale a ponta de DESTINO**: o valor **ENTRA** na conta (nada é debitado dela; a outra ponta não é uma conta do app), o lançamento continua `transfer` (neutro em receitas/despesas) e o formulário não bloqueia. É o caso real do **resgate do cofrinho do Mercado Pago** (que não é uma conta no app): o valor precisa aparecer no saldo da conta. A regra é a MESMA nos quatro lugares que calculam o efeito — `balances.apply_effect`, `balances.saldo_das_movimentacoes`, `balances.acertar_contas_das_transferencias` e `finance_rules.efeito_no_caixa` (espelho `src/lib/financeRules.ts::efeitoNoCaixa`, que alimenta o gráfico de Saldo); a divergência entre eles era o que deixava valor preso na conta depois do "Desfazer". Transferência entre contas DIFERENTES segue como sempre (débito na origem, crédito no destino; neutra no caixa total). Travado em `test_balances.py::test_transferencia_para_a_mesma_conta_entra_no_saldo`, `test_api_transactions.py::test_transferencia_para_a_mesma_conta_soma_no_saldo`, `test_api_transactions.py::test_apagar_transferencia_estorna_as_duas_contas`, `test_api_transactions.py::test_mover_a_conta_de_origem_move_o_saldo`, `test_mercadopago.py::test_transferencia_para_a_mesma_conta_soma_no_saldo` e `financeRules.test.ts`. E porque a conta do provedor tem o saldo **DERIVADO** das movimentações, o `POST /api/imports/{id}/undo` **recalcula** o `balance` dessas contas (só as `app` com `externalId` — `saldo_das_movimentacoes`) depois de remover as linhas: assim "desfazer importação" zera o número mesmo quando um resíduo antigo já está gravado (`test_desfazer_recalcula_o_saldo_da_conta_do_provedor`); conta manual segue o caminho linha a linha (`apply_effect`) e conta `institution` não é tocada. `TransactionFormModal`, `TransactionFields`, `src/lib/transactionForm.ts` e as rotas de `categoryRules` são cobertos por testes dedicados (`TransactionFormModal.test.tsx`, `TransactionFields.test.tsx`, `transactionForm.test.ts`, `backend/tests/test_category_rules.py`, `test_api_transactions.py`).
> **§47 (par origem = destino) — NÃO NEUTRALIZA:** ensinar uma transferência com a **MESMA conta nas duas pontas** é um **crédito sem contrapartida**: o valor ENTRA na conta e conta como **RECEITA** (somando no Saldo) — o oposto de neutralizar. O aviso vive em `routers/category_rules.py::_aviso_do_par`, volta como `warning` no POST/PUT da regra (aviso, nunca bloqueio: é o formato legítimo do dinheiro que veio de FORA do app) e aparece ANTES de salvar em `TransactionFormModal` (`mesmaContaDaTransferencia`). **Caso real (set/2026):** 157 lançamentos "Saldo Mercado Pago" (R$ 6.143,72 — cofrinho → carteira) ensinados para a MESMA conta viraram Receitas R$ 8.763,18 / Resultado R$ 7.739,74 no Dashboard, enquanto a tela de Recebimentos (por `type`) mostrava R$ 2.619,46. Correção (dado, sem regra nova): a regra passou a **originar no cofrinho** ("Economias") e **destinar à carteira** (`applyNow` converteu os 157, com o saldo reacertado pelo servidor) + o **ponto de partida** do cofrinho (receita de sistema "Saldo inicial" numa conta CORRENTE + aporte para a conta de investimento, ambos em 31/08 — o §59 exige a conta corrente na receita). O mês fechou em 2.619,46 / 1.023,44 / **1.596,02**, com Saldo R$ 7.737,74 e a equivalência `Saldo = receitas − despesas` preservada (§59). Trava: `src/tests/coerenciaReceitas.test.ts`.
> **§60 — POTES do Mercado Pago (`partition_transfer`): movimentação do PRÓPRIO titular, NUNCA receita.** O MP registra a ida e a volta do dinheiro entre o **SALDO** da conta (`available`) e os **POTES** (os cofrinhos do app do MP — "Reserva", "Curtição"…, `available_for_pots`) como um pagamento `partition_transfer` de `account_money` em que **o pagador e o recebedor são o MESMO titular**: por isso ler por papel não decide nada (caía no default `expense`, e um **resgate** virava saída e um **aporte** virava entrada). Quem decide é a **PONTA**, em `amounts` (`payer.transaction_source.sources[].partitions[].partition` × `collector.transaction_destination.fund_partition`): `domain/mercadopago.py::movimentacao_de_pote` devolve `aporte` (saldo → pote) ou `resgate` (pote → saldo); `direcao_do_pagamento` traduz para o efeito **sobre a conta** (`expense` no aporte, `income` no resgate) e `eh_transferencia_interna` reconhece os dois. Com a direção certa, o **par simétrico** da regra (§47) monta as pontas sozinho: aporte = `Mercado Pago → Pote`, resgate = `Pote → Mercado Pago` — nada entra em Receitas/Despesas, mas o **Saldo** sobe/desce de verdade (é dinheiro mudando de lugar). **Caso real (set–out/2026):** 157 "Saldo Mercado Pago" (R$ 4.155,72) entraram todos como `income` (default por papel), a regra os virou `Economias → Mercado Pago` e a carteira ficou **+R$ 4.155,72** acima das receitas com o cofrinho em `−R$ 4.155,72`; o reparo é `scripts/corrigir-movimentacoes-de-pote.py --apply` (100 aportes com as pontas invertidas; 57 resgates já estavam certos). Travas: `test_mercadopago.py::test_pote_do_mp_decide_aporte_e_resgate` e `::test_regra_de_transferencia_orienta_aporte_e_resgate`.
> **§61 — LASTRO: o dinheiro que JÁ existia ganha um lançamento de AJUSTE.** O saldo de uma conta `app` é a **soma dos lançamentos**. Quando uma movimentação REAL saiu dela sem o app ter visto o dinheiro ENTRAR — a janela importada começa DEPOIS —, o saldo fica **NEGATIVO sem nada que o explique**: o número veio do nada (o espelho do crédito sem contrapartida, §47), o caso das **duas pontas do §60** (o saldo da carteira antes da janela e o **POTE**, que recebeu o dinheiro bem antes). O conserto é um **LANÇAMENTO** com a categoria de sistema **"Ajuste"** (`domain/system_categories.py::garantir_categoria_ajuste`, `categoryKey="ajuste"`): datado, no histórico e auditável — nunca um `balance` digitado. `domain/lastro.py::ajustar_lastro_da_conta` cria **UMA** correção por conta (idempotente: com "Ajuste" **ou** "Saldo inicial" já gravado, o app não mexe) e respeita o **§59**: em conta **corrente** é uma receita de ajuste; em conta que **NÃO entra no Saldo** (o Pote/investimento) é o **PAR** — receita na conta corrente de PASSAGEM (a de maior saldo) + transferência para a conta —, o que mantém `Saldo = receitas − despesas`. **Como roda:** o app chama `POST /api/lastro/ajustar` (`routers/lastro.py`) **automaticamente logo depois do sync do Mercado Pago** (`MercadoPagoModal` → `src/services/lastro.ts`) e o middleware de tempo real avisa `transactions`/`accounts` (mapa `lastro` em `services/realtime.py::RECURSOS_POR_PREFIXO`) — por isso o "Ajuste de saldo" **aparece em Transações na hora, sem F5**. Fora do modal, a MESMA ação roda pela linha de comando: `scripts/ajustar-lastro.py --apply`. O sync do provedor **NÃO** ajusta (de propósito): a janela importada pode não ser a FINAL (o usuário ainda registraria o "Saldo inicial" dele) e o ajuste naquele momento faria os dois **SOMAREM** — a prova está em `test_mercadopago.py::test_cenario_cofrinho_investimento_saldo_reflete_a_realidade` (MP 2.000 virava 3.000). O sync segue **SINALIZANDO** (`saldoSemPontoDePartida`). **O ajuste segue o LOTE:** desfazer a importação leva o ajuste **junto** — `undo_import` (em `routers/imports.py`) chama `domain/lastro.py::remover_lastro_orfaos`, que só remove quando, **sem** o ajuste, nenhuma conta tocada fica negativa (conservador: se a conta ainda depender dele, nada é tocado). Ao trazer os lançamentos de volta, o app o **recria** (a rota roda de novo depois do sync). Na linha de comando: `scripts/ajustar-lastro.py --remover-orfaos --apply`. O **par inteiro** usa a categoria **"Ajuste"** (inclusive a transferência) — é o que o identifica para remover; o título canônico cobre o dado gravado antes disso. Travas: `backend/tests/test_lastro.py` (`test_undo_leva_o_ajuste_de_lastro_junto`, `test_sem_a_causa_do_negativo_o_ajuste_some`, `test_ajuste_necessario_nao_e_removido`) + `src/services/lastro.test.ts`. **O Desfazer também RE-BASEIA os saldos:** depois de remover o lote (e o ajuste órfão), `undo_import` chama `domain/balances.py::reconciliar_saldos` no workspace do lote — o saldo de uma conta `app` É a soma dos lançamentos (§F1), então um resíduo anterior (reparo de histórico, conversão de regra, lote antigo) não sobrevive ao Desfazer. Antes só a conta de PROVEDOR (com `externalId`) era recalculada: a conta MANUAL que o lote tocou (o cofrinho "Economias") ficava com valor e ZERO transações. A resposta ganhou `saldosReconciliados` (o front avisa quando alguma conta foi reajustada). Trava: `backend/tests/test_remocao_agnostica.py::test_undo_re_baseia_o_residuo_da_conta_manual`.







> **§58 — o que vem de SINCRONIZAÇÃO entra PAGO/RECEBIDO**: a linha do extrato é o registro de algo que **aconteceu** — e `finance_rules.conta_como_despesa` exige `paid` (ou compra de cartão). Logo o status do provedor **não** segura a contabilização: `domain/mercadopago.py::status_do_pagamento` devolve `paid` para tudo que não é rejeitado/cancelado/estornado/em disputa (`STATUS_IGNORADOS`) e `domain/openfinance.py::STATUS_DA_TRANSACAO` mapeia `POSTED` **e** `PENDING` para `paid`. Antes, um `authorized` (Mercado Pago, aguardando captura) ou um `PENDING` da Pluggy deixava o lançamento **"Pendente"**: **fora das Despesas e fora do Saldo** (`apply_effect` ignora não-pago), mesmo com o dinheiro já tratado — o usuário via a saída e o app não contabilizava. **Única exceção:** as **parcelas FUTURAS** de uma compra parcelada continuam `pendentes` (`transacoes_do_pagamento`/`_status_alvo_do_pagamento`, por parcela) — ali o dinheiro ainda não saiu, e é o que alimenta os "Parcelamentos Futuros". **Estorno/cancelamento** continua tirando o lançamento do realizado (a sincronização seguinte marca `cancelled` e devolve o saldo — `routers/mercadopago.py::_sincronizar_status`). O que **já estava gravado** como "Pendente" é reconciliado na sincronização seguinte: no Mercado Pago pela própria `_sincronizar_status` (o alvo agora é `paid`) e no Open Finance por `routers/openfinance.py::_reconciliar_status` (novo — o sync pulava o que já existia e o lançamento antigo ficava fora das Despesas/saldo para sempre; só o `status` muda, `userEdited` é respeitado e conta `institution` não é tocada). A fatura do cartão **não** depende do status da compra (§D1=A: a quitação vem do `CardStatementPayment`). Cobertura: `test_mercadopago.py` (`test_status_do_pagamento_ignora_os_que_nao_aconteceram`, `test_sync_reconcilia_o_status_do_pagamento_ja_importado`, `test_sync_conta_o_que_veio_do_extrato_no_saldo`, webhook e operador) e `test_openfinance.py::test_transacao_pending_do_provedor_entra_paga`.

> **§C-status — a CLASSIFICAÇÃO é ÚNICA: `Aberta → Pendente → Atrasada → Paga`** (`domain/finance_rules.py` ⇄ `src/lib/financeRules.ts`, paridade em `test_calculos_parity.py`): a MESMA escala serve à **fatura** (`classificacao_da_fatura`), à **compra de cartão** e a **qualquer lançamento** (`classificacao_do_lancamento`), venha de **sincronização, importação ou digitação manual**. "Fechada" e "Vencida" deixaram de existir como rótulos próprios: ciclo **fechado e não pago é `Pendente`** e passou do vencimento é `Atrasada` — `STATEMENT_STATUS_LABEL` foi absorvido por `CLASSIFICACAO_LABEL` (o rótulo do `status` ESCOLHIDO no formulário/filtro é `STATUS_LABEL`, o mesmo vocabulário). O **pagar antes do vencimento mantém a DATA REAL** (o saldo muda no dia do pagamento e a fatura vira "Paga" na hora; a quitação segue vindo do `CardStatementPayment`, §D1=A). A **compra de cartão herda a situação do CICLO** (`src/lib/installments.ts::classificacaoNoCiclo`): mostra "Pendente"/"Paga" conforme o ciclo dela — **sem reescrever** o `status` do provedor (§50) e sem precisar do histórico inteiro do cartão (funciona na lista PAGINADA de Transações). O motor devolve ainda **`daysOverdue`** (dias corridos de atraso; `0` fora de "Atrasada"), calculado no SERVIDOR (`domain/statements.py::build_statement` com `dates.days_between_iso`) e espelhado no front — o `CreditCardSummary` apenas exibe ("12 dias em atraso", no rodapé do card, com o singular correto). O selo é UM só (`src/components/ui/StatusBadge.tsx`), usado pela fatura (`StatementParts`) e pelos lançamentos (`TransactionsPage`). Cobertura: `test_calculos_parity.py`, `test_statements_parity.py` (`daysOverdue`), `financeRules.test.ts`, `creditCardStatements.test.ts`, `installments.test.ts` e `calculosNaTela.test.tsx`.
> **§M3 (parcelamento À MÃO) — o MESMO tratamento da fatura importada:** o formulário de lançamento ganhou o campo **Parcelas** (`components/forms/TransactionFields.tsx` — só em despesa **com cartão**, 2 a 48; a prévia mostra o valor de cada parcela abaixo do campo e some no à vista) e manda tudo para `POST /api/transactions/installments/create` (`routers/transactions.py`) — o **cliente não faz conta nenhuma**. O domínio (`domain/installments.py::criar`) divide com **`dividir_em_parcelas`** (datas mês a mês; a **ÚLTIMA** parcela absorve o arredondamento), monta a chave **DETERMINÍSTICA** com **`chave_do_grupo`** (`<cartão>|<descrição normalizada>|<total>` — a MESMA que a importação do PDF produz: reimportar a fatura cai no MESMO grupo e a dedup por portador barra a linha repetida, §56) e grava cada parcela pelo **FLUXO ÚNICO** (`lancamentos.criar`). **As funções são COMPARTILHADAS:** `dividir_em_parcelas` também serve o Mercado Pago (`mercadopago.parcelas_do_pagamento` passou a delegar) e `chave_do_grupo`/`numero_e_total_de_parcela`/`sem_marcador_de_parcela`/`normalizar_descricao` também servem o leitor do PDF (`pdf._marcar_parcela`, §1.3). Cada parcela nasce **PAGA até hoje** e **PENDENTE depois** (§58); compra de **CARTÃO** entra **sem conta** (`accountId` vazio, §I1) e **não move o saldo** (§D2); despesa parcelada **SEM cartão** (caminho do DOMÍNIO — a TELA hoje só oferece com cartão) debita só a parcela do mês (as futuras ficam previstas). Parcela PAGA fora do cartão exige **conta corrente** (§59, 422 antes de gravar). A prévia da tela ("12x de R$ 208,34") usa o espelho puro `installments.ts::dividirEmParcelas` (paridade em `test_installments_parity.py`). Editar **nunca** re-parcela (o grupo/fatos não se reescrevem, §50) e a "regra permanente" fica desabilitada no parcelamento. Cobertura: `test_parcelas.py` (grupo, soma exata, cartão sem saldo, §59 e 422), `test_installments_parity.py` e `transactionForm.test.ts`.
> **§59 — PAGO/RECEBIDO só em CONTA CORRENTE (a EQUIVALÊNCIA do Saldo)**: "pago" é o que mexe no Saldo (§Saldo/§F1) e o Saldo é a soma das contas `checking` — logo um lançamento **pago** numa conta que **não entra no Saldo** (poupança, carteira digital, dinheiro, investimento) — ou **sem conta nenhuma** — movimenta dinheiro que o Saldo nunca vê: a despesa aparece no Resultado e o dinheiro parece ter saído do nada. A regra é do domínio (`domain/balances.py::assert_pagamento_em_conta_corrente` → `motivo_de_pagamento_invalido`, com `contas_do_lancamento`/`eh_conta_corrente`) e as rotas de escrita a traduzem em **422**, sempre **ANTES** de mexer no saldo: `POST/PUT /api/transactions` (criar/editar), `POST /api/transactions/anticipate` (a antecipação debita a conta do ciclo) e `POST /api/statements/pay` (a fatura é a ÚNICA saída de caixa de uma compra de cartão, §D2 — sem isso a compra sumiria do Saldo para sempre). Na **edição** a conferência usa o **resultado final** (`row` + o que o payload muda), nunca só o payload: mover a conta de um lançamento pago para a poupança responde 422 **sem** reverter o efeito antigo (o saldo não fica pela metade). **Alcance:** **despesa** (a conta que pagou), **receita** (a conta que recebeu — rendimento/proventos PASSAM por conta corrente, do mesmo modo que a despesa: sem isso o Saldo não fecharia com receitas − despesas), **transferência** (basta **UMA** das pontas ser corrente — aporte/resgate passam; uma transferência entre contas que não entram no Saldo é recusada, porque o dinheiro andaria sem o Saldo sentir) e **lançamento pago sem conta**. Fica **fora** apenas a **compra no cartão** (`cardId` — fato do extrato, não sai de conta). Conta **desconhecida** (id que não existe no banco) não bloqueia: não há tipo a conferir e a linha, sozinha, não move saldo. **Espelho no front:** `src/lib/saldo.ts::motivoPagamentoForaDaContaCorrente`, consumido por `validateTransactionForm(form, accounts)` (`src/lib/transactionForm.ts` — o erro sai no campo da conta que o usuário preencheu), pela lista de contas do pagamento de fatura (`components/cards/StatementPayment.tsx`, só correntes) e pela dica do campo Conta (`components/forms/TransactionFields.tsx`). **Cobertura:** `backend/tests/test_api_transactions.py` (recusa, pendente, sem conta, edição, aporte/resgate e exceções), `test_api_domain.py::test_fatura_nao_e_paga_de_conta_fora_da_corrente`, `src/lib/saldo.test.ts` e `src/lib/transactionForm.test.ts`. **Fronteira:** a regra guarda a **escrita do lançamento pelo HTTP** — os fluxos internos que ORGANIZAM o que já existe (importação/Open Finance, sincronização do Mercado Pago, conversão da regra de transferência §47, folha, estoque, metas e movimentação de patrimônio) seguem pelo domínio e não são recusados.

> **§22 — o PATRIMÔNIO são as CONTAS categorizadas como INVESTIMENTO (+ bens − dívidas)**: `domain/patrimony.py::patrimonio_liquido` (espelho `src/lib/patrimony.ts::buildPatrimony`) soma **apenas** as contas com `type == "investment"` (`TIPO_CONTA_INVESTIMENTO`) + os itens manuais de patrimônio que **não** sejam das categorias derivadas (`bank`/`investment`); os passivos são os itens `liability` + a fatura aberta dos cartões. As demais contas ficam **FORA** — o dinheiro do dia a dia é o Saldo (§Saldo/§F1), que tem dono próprio — e a **carteira** da tela Investimentos também **não** entra no ativo: `bankTotal` (todas as contas), `checkingTotal` (o Saldo) e `investmentTotal` (a carteira) seguem no payload apenas como **INFORMAÇÃO** (campo novo: `investmentAccounts`). A razão é o **RASTRO**: tudo no Patrimônio vive numa **conta**, então os lançamentos o movem — transferir da corrente para a conta de investimento **baixa o Saldo e sobe o Patrimônio**, sem o dinheiro sumir. `src/pages/PatrimonyPage.tsx` e o `PatrimonyPanel` (relatórios) mostram o ativo como "Contas de investimento"; `GET /api/dashboard/summary` devolve `patrimonyNet` do dono. Cobertura: `test_patrimony_parity.py` (vetores do Node), `test_api_domain.py::test_dashboard_summary_traz_patrimonio_faturas_e_movimentacao` e `src/lib/saldo.test.ts`.



> **§D2 — fatura de cartão**: a compra no cartão (`cardId`) **não move a conta** (o caixa sai no pagamento da fatura). Pagar a fatura (`POST /api/statements/pay`) faz duas coisas na **mesma transação**: grava o `CardStatementPayment` do ciclo (o histórico, com a **conta escolhida**) e cria o **lançamento `transfer` vinculado** (`cardStatementPaymentId`) — neutro no resultado (as compras já eram as despesas), mas com **rastro em Transações**. `DELETE /api/statements/payments/{id}` desfaz (estorna a conta e reabre o ciclo). A categoria neutra de todo lançamento gerado pelo app vem de `lancamentos.categoria_de_transferencia`, que **garante** a categoria de sistema "Transferências" (`system_categories.CHAVE_TRANSFERENCIA`).

> **§F1 — o SALDO tem um escritor: o SERVIDOR** (fonte única do número mais importante do app): `domain/balances.py` calcula o efeito dos lançamentos (`apply_effect`) **e** o Saldo do produto (`saldo_das_contas_correntes`: soma só as contas `checking`, acumulado — §Saldo). O **frontend não calcula saldo**: ao escrever, ele recarrega as contas (`accounts.refresh()`) e exibe o número devolvido; `AppContext` não tem mais `applyEffect`/`adjustAccount` (trava em `src/lib/saldo.test.ts`). O CRUD genérico **descarta** os campos do servidor em `accounts` (`DOMAIN_FIELDS` em `routers/generic.py`: `balance`, `balanceAnchor`, `balanceAnchorDate`, `balanceCheckedAt`, `balanceDivergence`) — o formulário de conta continua editando nome/instituição/tipo/cor. `GET /api/dashboard/summary` usa o dono no domínio (antes somava **todas** as contas). Nos testes, o saldo inicial é semeado **dentro do servidor** (`conftest.semear_saldo`), não pelo cliente. **Salvaguarda (§Saldo):** quando o sync do Mercado Pago recalcula o saldo de uma conta `app` e ele fica **negativo sem** o lançamento "Saldo inicial" (`balances.tem_saldo_inicial`), o resumo marca `saldoSemPontoDePartida` e a tela orienta a registrar o ponto de partida — o dinheiro que já existia antes da janela importada precisa de um LANÇAMENTO (nunca um campo da conta). **No Dashboard (C3) a MESMA condição chega em `dashboard/summary.contasSemLastro`** (`domain/lastro.py::contas_sem_lastro`, somente-leitura — não cria lançamento) e o `src/pages/DashboardPage.tsx` a mostra como **INSIGHT** de aviso (§61), com o texto montado por `src/lib/saldo.ts::avisoSaldoSemPontoDePartida`. Trava: `test_api_domain.py::test_dashboard_summary_sinaliza_contas_sem_lastro` + `src/lib/saldo.test.ts`. Cobertura: `test_mercadopago.py::test_sync_sinaliza_saldo_sem_ponto_de_partida` + `test_cenario_cofrinho_investimento_saldo_reflete_a_realidade` + `test_regra_permanente_aplicada_ao_historico_reflete_a_realidade` e `src/services/mercadoPago.test.ts`. **Regra permanente (§45/§47) também recarrega as CONTAS:** `AppContext.addCategoryRule` refresca `categoryRules`, `transactions` **e** `accounts` — a regra pode CONVERTER lançamentos em transferência e reacertar o saldo no SERVIDOR; sem o refresh das contas a tela ficava com o saldo ANTIGO e a regra parecia não ter pegado (o dinheiro já havia mudado de conta no banco). Trava em `src/tests/regraPermanenteSaldo.test.ts`. **Re-base (§Saldo):** excluir uma conta (`routers/accounts.py`) limpa as referências (regra de transferência + `toAccountId`) e **RE-BASEIA** o saldo das contas `app` dos workspaces afetados (`balances.reconciliar_saldos`) — sem isso, um saldo já desalinhado dos lançamentos continuaria mentindo (foi assim que nasceu um resíduo órfão real de R$ −20). `test_accounts_remocao.py::test_excluir_conta_rebaseia_o_saldo_das_contas_app` trava.

> **§F3 — a ORGANIZAÇÃO da conta é do USUÁRIO (o §50 espelhado nas contas):** o provedor (Mercado Pago, Open Finance) **cria** a conta com os campos dele, mas **não reescreve** o que o usuário ajustou no formulário de conta — **nome, instituição, tipo, cor, ícone e moeda**. A regra (e o porquê) vive em `domain/accounts.py` (`CAMPOS_DA_ORGANIZACAO` + `atualizar_do_provedor`), consumida por `routers/mercadopago.py` (bloco 667-681) e `routers/openfinance.py` (bloco 472-483); o `balance` também fica fora daí (quem escreve é o domínio: `balances` no app, `conciliar` no Open Finance, §51). Antes, o `setattr` de **todo** o mapeamento apagava um nome renomeado — a conta voltava a se chamar "Mercado Pago" a cada sincronização. `accountsUpdated` **não** mudou de sentido (segue "1 = a conta já existia/confirmou", e é assim que o front o descreve). Cobertura: `backend/tests/test_accounts.py` (unitário) + o teste de sync em `test_mercadopago.py` e `test_openfinance.py`.

> **§F2 — a DRE tem dono no servidor:** `domain/dre.py::build_dre` é o dono da Demonstração do Resultado (porte fiel de `src/lib/dre.ts`; reusa `conta_como_receita`/`conta_como_despesa` do `finance_rules.py` e classifica por **`categoryKey` + nome**). `GET /api/analytics/dre?workspaceId=&month=` monta as entradas autorizadas (lançamentos, categorias e centros de custo) e devolve a DRE pronta; `src/services/analytics.ts::fetchDre` é o cliente e `DREPage.tsx` só desenha, com o último payload por mês em cache e `src/lib/dre.ts` como fallback offline. Paridade travada em `backend/tests/test_dre_parity.py` (vetores gerados no Node) + `src/lib/dre.test.ts`.

> **§C3 — os cards leem UM payload do servidor:** `GET /api/dashboard/summary` (em `routers/admin.py`) monta, sem regra nova, os números com dono no domínio: `balance` (`balances.saldo_das_contas_correntes`), `patrimonyNet` (`patrimony.patrimonio_liquido`), `cardOpen` (`statements.faturas_abertas`) e `movement` (`patrimony_movements.movimentacao_do_mes`). No front, `src/hooks/useDashboardSummary.ts` busca por `(workspace, mês)` com cache do último payload e invalidação no `refresh()` das coleções; `DashboardPage` exibe o payload e mantém o cálculo local apenas como fallback/para as séries do gráfico. Paridade: `test_patrimony_parity.py` e `test_statements_parity.py` (vetores do Node). **Bug corrigido aqui:** `statement_open_amount` não filtrava o pagamento por CARTÃO (o espelho do front, `openCardAmount`, sempre filtrou) — o ciclo pago de um cartão zerava o ciclo de mesmo nome de outro.
> **§C3 (extensão §4 da fase 3 — `docs/plano-fase3-fatias-e-agregados.md`):** o `GET /api/dashboard/summary` passou a devolver também **`expenseAverage`** — a MÉDIA mensal de despesa **all-time** (`conta_como_despesa` sobre TODAS as transações ÷ nº de meses com algum `type == expense`), que fecha com o "Média" da `ExpensesPage`. A `ExpensesPage` deixou de ler a coleção inteira: lê o seletor por `transactions/months?type=expense` (§3.2), a lista por `GET /api/transactions?type=expense&from&to` e a média do resumo (`useDashboardSummary`). Paridade: `backend/tests/test_api_domain.py::test_dashboard_summary` (o caso 200+300/1 mês = 500). `RECURSOS_DA_PAGINA` perdeu `transactions` em `expenses`/`costs`/`fixedExpenses`/`variableExpenses`; a trava `src/lib/paginaRecursos.test.ts` cobre as 4 telas.
> **§4 (fase 3) — PARCELAMENTOS no servidor:** `GET /api/analytics/installments` devolve os grupos PRONTOS de `domain/installments.py::build_installment_groups` (espelho de `src/lib/installments.ts`, paridade em `backend/tests/test_installments_parity.py` — 11 vetores espelhados do vitest; quitação de cartão pelo CICLO §9/A). `InstallmentsPage` deixou de ler a coleção inteira: consome o payload (`services/analytics.ts::fetchInstallments`) e re-busca (`versao`) depois de antecipar/cancelar/editar. `RECURSOS_DA_PAGINA.installments` foi de `['transactions','categories','cards','cardStatementPayments']` para `['categories']`.
> **§4 (fase 3) — DRE no servidor:** `DREPage` deixou de ler a coleção de `transactions`: o mês mais recente vem de `transactions/months` (§3.2) e o número 100% de `GET /api/analytics/dre` (o último payload por mês fica em cache — trocar de mês sem rede mostra o número oficial, nunca um recálculo). Sem payload, a tela mostra o estado VAZIO (`DRE_VAZIA`). `RECURSOS_DA_PAGINA.dre` foi de `['transactions','categories','costCenters']` para `['categories','costCenters']`. `src/lib/dre.ts` continua como dono-espelho/fallback de TESTE (paridade `test_dre_parity.py`), mas não é mais lido pela tela.
> **§4 (fase 3) — LISTAS de período:** `CostCentersPage` (mês por `transactions/months?type=expense` + `GET /api/transactions?type=expense&from&to`) e `AccountsPage` (meses por `transactions/months` + `GET /api/transactions?from&to` para o movimento de CADA conta) deixaram de ler a coleção inteira. `RECURSOS_DA_PAGINA.costCenters` → `['categories','costCenters']` e `.accounts` → `['accounts']`.
> **§4 (fase 3) — PATRIMÔNIO e ESTOQUE:** `PatrimonyPage` deixou de ler `transactions`/`cards`: o PASSIVO das faturas vem de `GET /api/dashboard/summary` → `cardOpen` (§11.3; dono `domain/statements.py::faturas_abertas`); `RECURSOS_DA_PAGINA.patrimony` → `['accounts','investments','patrimonyItems']`. `InventoryPage` deixou de ler a coleção inteira: a idempotência (`estoque:<id>`) usa a fatia por ORIGEM `GET /api/transactions?source=stock` — o backend ganhou o filtro `source` (aditivo) em `list_transactions`/`count_transactions` (a categoria é trocável pelo usuário, então a origem é o isolamento seguro). Teste: `test_api_transactions.py::test_filtro_source_le_so_a_origem`. `RECURSOS_DA_PAGINA.inventory` perdeu `transactions`.
> **§4 (fase 3) — DRE por mês e contagem de geradas:** `TaxPlanningPage` deixou de ler `transactions`: a DRE dos 12 meses vem do SERVIDOR (`GET /api/analytics/dre`, uma leva via `Promise.all`) para a sugestão de alíquota e a projeção anual; `RECURSOS_DA_PAGINA.taxPlanning` perdeu `transactions`. `ProLaborePage` conta as ocorrências geradas pelo total do servidor (`GET /api/transactions/count?source=recurrence`); `RECURSOS_DA_PAGINA.proLabore` perdeu `transactions`.
> **§4 (fase 3) — RECORRÊNCIAS e ASSISTENTE:** `RecurringPage` conta as ocorrências geradas pelo TOTAL do servidor (`GET /api/transactions/count?source=recurrence`); `RECURSOS_DA_PAGINA.recurring` perdeu `transactions`. `AIAssistantPage` lê só o mês corrente como FATIA (`GET /api/transactions?from&to`); `RECURSOS_DA_PAGINA.assistant` perdeu `transactions`.
> **§4 (fase 3) — DASHBOARD:** a tela mais pesada deixou de ler `transactions`: mês/seletor por `transactions/months`, lista do mês por fatia (`from/to`), e TODOS os agregados do SERVIDOR — `cardOpen`/`patrimonyNet`/`movement` (`/dashboard/summary`), série de 6 meses (`GET /api/analytics/monthly` → `services/analytics.ts::fetchMonthly`), previsto do mês e all-time (`/analytics/previsto` → `fetchPrevisto`), parcelamentos futuros (`/analytics/installments` → soma de `remaining`) e o mês anterior (`useDashboardSummary(previousMonth)` para as tendências). Cada cartão virou um `DashboardCardItem` que lê a própria fatia (`?cardId`); o total de "Faturas Abertas" passa a ser o `cardOpen` do servidor. `RECURSOS_DA_PAGINA.dashboard` perdeu `transactions`.
> **§C3 (extensão — seletor TUDO × MÊS no Dashboard):** o `DashboardPage` ganhou um `SegmentedControl` (Tudo | Mês) que comanda TUDO que é do mês: o estado local `scope` troca (a) a chave do resumo (`useDashboardSummary(scope === ''month'' ? currentMonth : '''')` — sem `month` o backend devolve all-time), (b) a fatia de lançamentos (`from`/`to` só em Mês) e (c) o previsto. Para o cliente NÃO baixar o histórico inteiro, o `GET /api/dashboard/summary` passou a devolver também **`byCategory`** (mapa `categoryId -> total de DESPESA`), **`fixedExpense`** e **`variableExpense`** do MESMO conjunto `transactions` (all-time quando `month` não vem) — a rosca Despesas por categoria e as barras Fixas/Variáveis leem daí (a fatia local é o fallback). As TENDÊNCIAS (setas vs mês anterior) e o seletor de mês só aparecem em Mês. Trava: `backend/tests/test_api_domain.py::test_dashboard_summary` (breakdown/fixas all-time e por mês) + `src/tests/dashboardEscopo.test.ts`.> **§4 (fase 3) — PRÉVIA DE ALCANCE DE REGRA:** o "todos de uma vez" (`TransactionFormModal`) e o lote da `TransactionsPage` deixaram de varrer a coleção inteira de `transactions`: o alcance vem do SERVIDOR (`GET /api/categoryRules/preview` → `domain/categorization.py::alcance_da_regra`, espelho de `src/lib/categorizer.ts::alcanceDaRegra`; paridade em `backend/tests/test_categorization_parity.py`). `.history` do front segue como dono-espelho/fallback de teste. O `TransactionFormModal` mantém a coleção APENAS para o "Restaurar" (§53/`learnCategoryId`) e a hidrata sob demanda só ao EDITAR (`garantirRecursos(['transactions'])`), nunca ao criar.
> **§4 (fase 3) — HISTÓRICO DE SUBCATEGORIA:** `PatrimonyMovementModal` deixou de ler a coleção inteira: o histórico de aporte/resgate lê a fatia por VÍNCULO (`GET /api/transactions?goalId=|investmentId=|patrimonyItemId=`, filtros aditivos em `list_transactions`/`count_transactions`, teste `test_api_transactions.py::test_filtro_vinculo_le_so_a_subcategoria`) e re-busca (`recarregar`) após registrar/excluir. `historicoDaSubcategoria` (front) segue como dono-espelho de teste.
> **§4 (fase 3) — SÉRIES no servidor:** `GET /api/analytics/series/monthly?count=` (buckets de `domain/series.py::month_buckets`) e `GET /api/analytics/series/daily?days=` (`walk_cash_series`, saldo das contas correntes). Teste: `backend/tests/test_series_api.py`. Paridade: `test_series_parity.py`.
> **§4 (fase 3) — FRONT monta o gráfico com dados do servidor:** `financialSeries.ts::buildChartModel` passou a aceitar `buckets`/`dailyPoints`/`openingBalance` (do SERVIDOR) e só cai na coleção como FALLBACK; `services/analytics.ts` ganhou `fetchSeriesMonthly`/`fetchSeriesDaily`. Teste: `financialSeries.test.ts` (buckets do servidor). **Etapa 6 (feita):** `useFinancialChartModel` busca as séries do servidor e NÃO hidrata `transactions`.
> **§4 (fase 3) — saldo de abertura no servidor:** `series/monthly` passou a devolver `openingBalance` (`domain/series.py::saldo_de_abertura`), para a view `balance` não precisar da coleção; `services/analytics.ts::fetchSeriesMonthly` devolve `{ buckets, openingBalance }`.
> **§4 (fase 3) — Relatórios (painéis):** `ReportExpandedPanel` deixou de ler `transactions`: `useLast12Months`/`Income/ExpensePanel` usam a fatia de 12 meses; `CardsPanel` lê fatia por `cardId` (`buscarFatia` por cartão); `PatrimonyPanel` usa `cardOpen` do resumo; `InstallmentsPanel` usa `/analytics/installments`; `CustomPanel` usa fatia `from/to`. Nenhum ponto do painel lê a coleção.
> **§6 (fase 3) — ROLAGEM como GATILHO:** `hooks/useEmVista.ts` (IntersectionObserver, SSR-safe) é o gatilho de rolagem. Aplicado ao **scroll infinito** da `TransactionsPage`: uma sentinela no fim da lista carrega o próximo lote (`once:false`, `rootMargin 200px`) — é o **ÚNICO** caminho de "ver mais" (a lista não tem botão, o lote entra sozinho) e quem decide continuar é `src/lib/listaPaginada.ts::estadoDaPaginacao` (sem contagem do servidor, o fim se prova por um **lote incompleto** — ver a nota de Transações acima). `StatementPage` não pagina (mostra o mês). O "adiar cards abaixo da dobra" usa o mesmo hook como `habilitado` — sem alvo pesado hoje (a hidratação do gráfico foi removida na Etapa 6). Testes: `src/hooks/useEmVista.test.tsx` (inerte no SSR), `src/lib/listaPaginada.test.ts` e `src/tests/transacoesJanelaEFiltro.test.ts`.
> **§5 (fase 3) — VIRADA DO GATILHO (feita):** `transactions` deixou de ser sincronizada como COLEÇÃO no caminho da sincronização/tempo real/escrita. `services/db.ts::refreshAfterSync` removido o `collections.transactions.sync()`; `AppContext::refreshAfterSync` removido o `transactions.refresh()`; `useCollection(db.transactions, { fatiado: true })` faz `refresh()` = `invalidarFatia('transactions')` (sem `sync()` da coleção). `invalidarFatia('transactions')` alcança, por CASCATA, as SÉRIES do gráfico (`analytics/series/*`) e o resumo do Dashboard (`dashboard/summary`) — e `useDashboardSummary` passou a ler por FATIA. `transactions` não está em `RECURSOS_ESSENCIAIS` nem em `RECURSOS_DA_PAGINA`. Único leitor restante da coleção: o "Restaurar" do `TransactionFormModal` (sob demanda ao editar).












> **§4 (fase 3) — PRÉVIA DE DUPLICATAS do lote:** `ImportFileModal` deixou de varrer a coleção inteira: a estimativa de duplicadas vem do SERVIDOR (`POST /api/imports/duplicates-preview` → `domain/dedup.py::classify_candidates`, teste `backend/tests/test_import_preview.py`) e o aviso de volume usa `transactions/count` (`GET`), não `transactions.length`. `services/imports.ts::previewDuplicatesRequest`.
> **§4 (fase 3) — BUDGET e REPORTS:** `BudgetPage` lê só a fatia do MÊS CORRENTE (`?from&to`); `reports` perdeu `transactions`. `ReportsPage` lê a série de 12 meses do SERVIDOR (`fetchMonthly`) e o CSV histórico por `buscarFatia('transactions', {})` SOB DEMANDA (botão explícito); `RECURSOS_DA_PAGINA.reports` passou a listar o que os PAINÉIS usam (`categories`, `costCenters`, `cards`, `accounts`, `investments`, `patrimonyItems`, `cardStatementPayments`). **RESOLVIDO (Etapa 6):** as SÉRIES do `FinancialTimeSeriesChart` vêm do SERVIDOR (`/analytics/series/monthly` + `/series/daily`) e o hook não lê mais `transactions`; `invalidarFatia('transactions')` alcança as séries.








> **§4 (fase 3) — IMPORTAÇÃO (detalhe do lote):** `ImportPage` deixou de ler `transactions`: o detalhe de um lote (`ImportBatchDetails`) lê a fatia `GET /api/transactions?importJobId=<job>` (filtro `importJobId` aditivo em `list_transactions`/`count_transactions`). Teste: `test_api_transactions.py::test_filtro_importjob_le_so_o_lote`. `RECURSOS_DA_PAGINA.import` perdeu `transactions`.
> **§4 (fase 3) — BUSCA GLOBAL:** `MainLayout` (shell) deixou de ler `transactions`: a busca do topo pede ao servidor só o que casa (`useConsultaFatiada('transactions', { search, limit: 5 }, habilitado>=2)`, `?search=` já existente).





















> **Categorias de SISTEMA guardam a CHAVE ESTÁVEL:** `POST/PUT /api/categories` passaram a persistir `categoryKey` (`routers/categories.py`). Ela é a identidade de "Saldo inicial"/"Estoque"/"Folha"/"Transferências" e o que o app usa para NÃO duplicar a categoria a cada uso (`categoriaDeSistema`, `src/lib/systemCategories.ts`). Antes o campo era descartado em silêncio: o "Saldo inicial" nascia anônimo no banco e o app criava uma cópia nova sempre que precisava dele. Trava: `test_api_domain.py::test_categoria_de_sistema_guarda_a_chave_estavel`.


## Implementação: 🔄 Rotas HTTP — `backend/app/routers/` (22 arquivos, ~6,1 mil linhas)
> Camada fina: valida entrada, resolve o usuário (`security.py`) e delega ao domínio. Par `# 🔄 [INÍCIO: ROTA - <NOME>]`.

| Arquivo | Linhas | Marcador (âncora) |
| --- | --- | --- |
| `__init__.py` | 1 | `` |
| `accounts.py` | 90 | `ROTA - ACCOUNTS` |
| `admin.py` | 1159 | `ROTA - ADMIN` |
| `analytics.py` | 346 | `ROTA - ANALYTICS` |
| `audit.py` | 62 | `ROTA - AUDIT` |
| `categories.py` | 169 | `ROTA - CATEGORIES` |
| `category_rules.py` | 443 | `ROTA - CATEGORY RULES` |
| `conciliation.py` | 304 | `ROTA - CONCILIATION` |
| `generic.py` | 286 | `ROTA - GENERIC` |
| `goals.py` | 130 | `ROTA - GOALS` |
| `imports.py` | 790 | `ROTA - IMPORTS` |
| `inventory.py` | 257 | `ROTA - INVENTORY` |
| `lastro.py` | 53 | `ROTA - LASTRO` |
| `maintenance.py` | 144 | `ROTA - MAINTENANCE` |
| `mercadopago.py` | 1148 | `ROTA - MERCADOPAGO` |
| `openfinance.py` | 764 | `ROTA - OPENFINANCE` |
| `patrimony.py` | 142 | `ROTA - PATRIMONY` |
| `payroll.py` | 183 | `ROTA - PAYROLL` |
| `realtime.py` | 55 | `ROTA - REALTIME` |
| `recurrences.py` | 125 | `ROTA - RECURRENCES` |
| `statements.py` | 240 | `ROTA - STATEMENTS` |
| `transactions.py` | 783 | `ROTA - TRANSACTIONS` |
| `workspaces.py` | 109 | `ROTA - WORKSPACES` |

> **§44 — TRANSFERÊNCIAS SEM CONTRAPARTE entram na Conciliação (`conciliation.py`):** uma transferência IMPORTADA pode chegar sem a outra ponta (o Pote do Mercado Pago que o app não tem, ou a conta de destino APAGADA). O domínio `domain/conciliation.py::transferencias_sem_contraparte` DETECTA (`type=transfer` com destino vazio ou conta citada inexistente) e a rota expõe `GET /api/conciliation/transfers` (lista, leitura pura) + `POST /api/conciliation/transfers/{id}/resolve` — COMPLETA a ponta (categoria NEUTRA de transferência) ou CONVERTE em `income`/`expense`, sempre pelo FLUXO ÚNICO (`domain.lancamentos.atualizar`, §50), com a trava §59 e re-base do saldo (`saldo_das_movimentacoes`). O front (`src/services/conciliation.ts` + o card `ReconciliationPage`) leva o caso à tela. Reparo do histórico: `scripts/conciliar-transferencias-mp.py --pote <id> --carteira <id> [--apply]`. **Na CASCATA (§44 acima)** essa detecção vira a etapa **TRANSFERÊNCIA** do `GET /api/conciliation/queue` (bloco `... - BLOCO TRANSFERENCIA]`). Cobertura: `backend/tests/test_transferencias_a_conciliar.py` e `test_conciliacao_cascata.py`.

## Implementação: 🔄 Serviços de apoio — `backend/app/services/` (9 arquivos, ~1,7 mil linhas)
> Efeitos colaterais e integrações: auditoria, fila de importação, provedores (Pluggy/Mercado Pago), rate limit, tempo real e storage.

| Arquivo | Linhas | Marcador (âncora) |
| --- | --- | --- |
| `__init__.py` | 1 | `` |
| `audit.py` | 286 | `SERVIÇO - AUDIT` |
| `import_worker.py` | 255 | `SERVIÇO - IMPORT WORKER` |
| `mercadopago.py` | 356 | `SERVIÇO - MERCADOPAGO` |
| `observability.py` | 137 | `SERVIÇO - OBSERVABILITY` |
| `pluggy.py` | 231 | `SERVIÇO - PLUGGY` |
| `rate_limit.py` | 159 | `SERVIÇO - RATE LIMIT` |
| `realtime.py` | 255 | `SERVIÇO - REALTIME` |
| `storage.py` | 203 | `SERVIÇO - STORAGE` |

## Implementação: 🎨 Telas — `src/pages/` (30 arquivos, ~8 mil linhas)
> Uma página por domínio funcional; o shell/roteamento fica em `src/components/layout/MainLayout.tsx`. Par `// 🎨 [INÍCIO: PÁGINA - <NOME>]`.

| Arquivo | Linhas | Marcador (âncora) |
| --- | --- | --- |
| `AccountsPage.tsx` | 610 | `PÁGINA - ACCOUNTS` |
| `AIAssistantPage.tsx` | 168 | `PÁGINA - AIASSISTANT` |
| `BudgetPage.tsx` | 285 | `PÁGINA - BUDGET` |
| `CashFlowPage.tsx` | 60 | `PÁGINA - CASHFLOW` |
| `ClientsPage.tsx` | 208 | `PÁGINA - CLIENTS` |
| `CostCentersPage.tsx` | 315 | `PÁGINA - COSTCENTERS` |
| `CreditCardsPage.tsx` | 180 | `PÁGINA - CREDITCARDS` |
| `DashboardPage.tsx` | 706 | `PÁGINA - DASHBOARD` |
| `DREPage.tsx` | 142 | `PÁGINA - DRE` |
| `EmployeesPage.tsx` | 374 | `PÁGINA - EMPLOYEES` |
| `ExpensesPage.tsx` | 347 | `PÁGINA - EXPENSES` |
| `GoalsPage.tsx` | 147 | `PÁGINA - GOALS` |
| `ImportPage.tsx` | 318 | `PÁGINA - IMPORT` |
| `InstallmentsPage.tsx` | 294 | `PÁGINA - INSTALLMENTS` |
| `InventoryPage.tsx` | 555 | `PÁGINA - INVENTORY` |
| `InvestmentsPage.tsx` | 164 | `PÁGINA - INVESTMENTS` |
| `LoginPage.tsx` | 190 | `PÁGINA - LOGIN` |
| `NotificationsPage.tsx` | 56 | `PÁGINA - NOTIFICATIONS` |
| `PatrimonyPage.tsx` | 284 | `PÁGINA - PATRIMONY` |
| `ProfitDistributionPage.tsx` | 285 | `PÁGINA - PROFITDISTRIBUTION` |
| `ProLaborePage.tsx` | 315 | `PÁGINA - PROLABORE` |
| `ReceivablesPage.tsx` | 291 | `PÁGINA - RECEIVABLES` |
| `ReconciliationPage.tsx` | 931 | `PÁGINA - RECONCILIATION` |
| `RecurringPage.tsx` | 345 | `PÁGINA - RECURRING` |
| `ReportsPage.tsx` | 156 | `PÁGINA - REPORTS` |
| `RevenuesPage.tsx` | 297 | `PÁGINA - REVENUES` |
| `SettingsPage.tsx` | 547 | `PÁGINA - SETTINGS` |
| `StatementPage.tsx` | 213 | `PÁGINA - STATEMENT` |
| `TaxPlanningPage.tsx` | 536 | `PÁGINA - TAXPLANNING` |
| `TransactionsPage.tsx` | 620 | `PÁGINA - TRANSACTIONS` |

> **Transações — filtro de MÊS/ANO + paginação que NÃO se esconde:** o topo da tela ganhou o **mês/ano** (opções de `GET /api/transactions/months`, endpoint leve; padrão **"Todos os meses"**, que não muda nada até a escolha). O mês vira o intervalo `from=YYYY-MM-01`/`to=YYYY-MM-31` mandado **igualmente** para a LISTA e para o `/count` (mesma régua nas duas, senão a legenda mentiria sobre o conjunto); `date` é `String(10)` `YYYY-MM-DD`, então `-31` fecha qualquer mês — inclusive fevereiro — e nenhum lançamento some pelo filtro. A lista **não tem botão "Mostrar mais"**: o lote (`LIMITE_VISIVEL = 20`) entra pela **ROLAGEM** (sentinela, §6) e "tem mais" é decidido por `src/lib/listaPaginada.ts::estadoDaPaginacao`. **Bug corrigido aqui:** o fallback era `total = o que já está na tela` — com o `/count` indisponível (backend desatualizado respondendo 404) a condição ficava FALSA e a lista travava nos 20 do primeiro lote, com o histórico inalcançável **em silêncio**; agora, sem contagem, o fim só se prova por um **lote incompleto**, a rolagem continua pedindo e a tela avisa ("não foi possível contar o total"). Blocos `// 🎨 [INÍCIO: PÁGINA - TRANSACTIONS - FILTRO DE MES]` / `... - LEGENDA DA PAGINACAO]` / `... - ESTADO DA JANELA]` / `... - CABECALHO]` / `... - JANELA DO CADASTRO]`. Travas: `src/lib/listaPaginada.test.ts`, `src/tests/transacoesJanelaEFiltro.test.ts` e `backend/tests/test_api_transactions.py::test_filtro_de_mes_mostra_todas_do_mes_e_conta_igual`.

> **§UX2 — o cadastro das SEÇÕES vive AO LADO (sem janela):** as seções Entrada (Contas, Clientes, Metas, Recebíveis), Cartões e Investimentos deixaram de abrir uma MODAL para cadastrar/editar: o formulário vive no PAINEL esquerdo (`OperationalPageLayout.aside`) e o MESMO componente cria e edita (`variant="panel"` + `editing`). O "Editar" do item apenas marca `editing` — quem escolhe o container é a prop `variant` do `*FormModal` (ver `ui/FormPanel.tsx`). Saíram, por isso, os botões "Novo …" do cabeçalho dessas telas (o `OperationalPageLayout` mostra o botão que abre a JANELA no celular). `versaoDoCadastro` remonta o painel a cada save/cancelar para limpar os campos e `fecharCadastro` fecha a janela do celular encerrando a edição. Seguem em JANELA (por serem outro fluxo): `ConfirmDialog`, os assistentes de importação (`ImportFileModal`/`MercadoPagoModal`/`OpenFinanceModal`), os gerenciadores (`CategoryManagerModal`/`WorkspaceManagerModal`), `CategoryFormModal`, `PatrimonyMovementModal` e o `TransactionFormModal` do "+" global (`MainLayout`). O Orçamento fica como estava no PC (cadastro inline no topo). **EXCEÇÃO (Transações):** voltou a abrir a JANELA — a tela tem o botão "Nova Transação" no cabeçalho e `<TransactionFormModal isOpen={modalOpen}>` (sem `aside`), porque a lista passa a usar a largura inteira (filtros, lote e rolagem). Travas: `src/tests/layoutMobile.test.ts`, `src/tests/botoesAudit.test.ts` e `src/tests/transacoesJanelaEFiltro.test.ts`.

> **§UX — o cadastro LATERAL fecha ao salvar (a janela do celular):** toda tela com `aside` (`OperationalPageLayout` + `QuickEntryPanel`) é DONA da própria janela do celular: passa `mobileEntryOpen` + `onMobileEntryOpenChange` e a FECHA no caminho de SUCESSO (`setEntradaAberta(false)`), depois da validação — em erro de validação a janela continua aberta com os avisos à vista. Antes o layout usava estado INTERNO e a janela continuava aberta depois de salvar (o usuário cadastrava e ficava preso na modal; o botão parecia "não fazer nada"). Blocos `// 🎨 [INÍCIO: PÁGINA - <NOME> - JANELA DO CELULAR]` / `... FECHAMENTO DA JANELA]`. Trava: `src/tests/layoutMobile.test.ts` (`a janela de cadastro do celular FECHA ao salvar`).

> **§44 — a CONCILIAÇÃO é uma CASCATA (Triagem → Receita → Transferência → Categorias → Concluídos).** A tela `ReconciliationPage.tsx` deixou de ser uma lista de conferência: sobre **importados + sincronizados** (os manuais já nascem prontos no formulário) ela monta uma fila que o usuário percorre, e o que ele resolve sai da etapa e se **empilha em "Concluídos"** (animação `AnimatePresence`/`motion`, já usada em Budget/Goals/CreditCards). As etapas: **(1) TRIAGEM** — o usuário diz se cada item é *receita*, *transferência* ou *despesa* (ou **"sem categoria"**, que já conclui, §64, ou **descarta** o que não deveria existir); **(2) RECEITA** — define a **CONTA** onde o dinheiro entrou (a conta sugerida já vem pré-selecionada, um clique confirma); **(3) TRANSFERÊNCIA** — define a **ORIGEM** (o que sai) e o **DESTINO** (o que entra) — é a antiga resolução das transferências sem contraparte; **(4) CATEGORIA** — dá categoria às **despesas** (e às receitas já com conta), com **"Tornar permanente"** (§45). Tudo é **lote + item a item** (triagem, conta, transferência e categoria). **As duplicatas entraram na TRIAGEM:** o par que a dedup achou (`possibleItems`: `matchedTransactionId`/`matchedLevel`) aparece na MESMA fila ("já existe: … ×") e o usuário decide *é duplicata (descarta)* ou *não é (segue na cascata)*. **Estado:** `transactions` ganhou `conciliationStage` (migração `e9c1d3b5a7f2`; `NULL` = a triar; `receita`/`transferencia`/`categoria`/`concluido`) e `reconciled` virou o **espelho booleano de "concluído"** — por isso o ✓ **manual** sumiu e o backfill marcou o que já estava conciliado. **Backend:** `GET /api/conciliation/queue` devolve os itens **agrupados por etapa + contadores** (`domain/conciliation.py::fila_da_conciliacao`; itens `source notin INTERNAL_SOURCES`, `NULL` = triagem) e as ações são `POST /api/conciliation/{id}/classify|account|category|discard` + o `POST /api/conciliation/transfers/{id}/resolve` de sempre — todas pelo FLUXO ÚNICO (`domain.lancamentos.atualizar`, §50) com a trava §59 e re-base do saldo das contas `app`. O **descartar** registra o `externalId` como ignorado (`ignored`, §R4) para o provedor não recriar. **Front:** `services/conciliation.ts` (queue + ações) e a lib pura `lib/conciliacao.ts` (etapas, rótulos e `contaSugerida`). `RECURSOS_DA_PAGINA.reconciliation` segue `['accounts','importJobs']`. Travas: `backend/tests/test_conciliacao_cascata.py`, `test_transferencias_a_conciliar.py`, `src/tests/conciliacaoNaoCategorizadas.test.ts` e `src/lib/conciliacao.test.ts`.

> **§3 — telas de LISTA leem FATIA (T3/`docs/plano-fase3-fatias-e-agregados.md`):** as telas de volume deixaram de ler a coleção inteira de `transactions` via `useApp()` e passaram a usar `useConsultaFatiada` (`services/queries.ts`): **RevenuesPage** (mês + `transactions/months?type=income`), **ReceivablesPage** (fatia do DIA, só para a idempotência `recv:<id>`), **ProfitDistributionPage** (DRE do servidor `GET /api/analytics/dre` + fatia do dia da retirada) e **CreditCardsPage**/**CreditCardExpandedPanel** (fatia por `cardId`, um tile por cartão). O backend ganhou **um único apoio** em `routers/transactions.py::list_months` (parâmetro `type` opcional — sem ele, comportamento atual). `RECURSOS_DA_PAGINA` perdeu `transactions` nessas telas; a trava é `src/lib/paginaRecursos.test.ts` ("telas migradas para FATIA não hidratam a coleção de transactions inteira"). Teste do apoio: `test_api_transactions.py::test_meses_filtra_por_tipo`. As telas de volume que dependem de agregação (Expenses/média, Installments, Patrimony/Cards agregados, Dashboard) entram na Etapa 2 (endpoints de servidor).

## Implementação: 🔄 Serviços do front — `src/services/` (32 arquivos, ~3,6 mil linhas)
> Cliente `/api`, acesso a dados e integrações. Par `// 🔄 [INÍCIO: SERVIÇO - <NOME>]` (testes: `🧪 TESTE - <NOME>`).

> **§P2 — performance da escrita (Fase 2):** `collection.ts` ganhou dois cortes no caminho quente. **(a) `sync()` COALESCIDO por coleção** (bloco `// 🔄 [INÍCIO: SERVIÇO - COLLECTION - SYNC COALESCIDO]`): antes cada escrita disparava o SEU `sync()` — um `Promise.all([...refresh()])` ou cliques em sequência liam a MESMA coleção do servidor várias vezes em paralelo; agora há no máximo **um sync em voo** por coleção e pedidos durante ele rodam **um trailing** no fim (a última escrita nunca fica sem reconciliação). **(b) ESPELHO no `localStorage` ADIADO e COALESCIDO** (bloco `// 🔄 [INÍCIO: SERVIÇO - COLLECTION - ESPELHO DE CACHE]`): `commit` atualiza a MEMÓRIA na hora, mas a gravação do espelho (o `JSON.stringify` da coleção INTEIRA) saiu do caminho do clique — várias escritas seguidas gravam **uma vez**, no próximo tick (`setTimeout 0`); `clearLocal` cancela um espelho pendente para não ressuscitar dado limpo. A FILA DURÁVEL (`pendingWrites`) **não** passa por aqui — `enqueue`/`persistirFila` continuam gravando na hora (é o que garante que nenhuma escrita ao SERVIDOR se perca num F5). Trava: `src/services/collection.test.ts`.

| Arquivo | Linhas | Marcador (âncora) |
| --- | --- | --- |
| `analytics.test.ts` | 88 | `TESTE - ANALYTICS` |
| `analytics.ts` | 143 | `SERVIÇO - ANALYTICS` |
| `api.ts` | 156 | `SERVIÇO - API` |
| `categoryRules.ts` | 80 | `SERVIÇO - CATEGORYRULES` |
| `collection.test.ts` | 136 | `TESTE - COLLECTION` |
| `collection.ts` | 587 | `SERVIÇO - COLLECTION` |
| `conciliation.ts` | 120 | `SERVIÇO - CONCILIATION` |
| `db.ts` | 368 | `SERVIÇO - DB` |
| `goalMovements.test.ts` | 62 | `TESTE - GOALMOVEMENTS` |
| `goalMovements.ts` | 42 | `SERVIÇO - GOALMOVEMENTS` |
| `importPdf.test.ts` | 216 | `TESTE - IMPORTPDF` |
| `importPdf.ts` | 188 | `SERVIÇO - IMPORTPDF` |
| `imports.test.ts` | 234 | `TESTE - IMPORTS` |
| `imports.ts` | 183 | `SERVIÇO - IMPORTS` |
| `installments.ts` | 151 | `SERVIÇO - INSTALLMENTS` |
| `lastro.test.ts` | 56 | `TESTE - LASTRO` |
| `lastro.ts` | 32 | `SERVIÇO - LASTRO` |
| `maintenance.ts` | 15 | `SERVIÇO - MAINTENANCE` |
| `mercadoPago.test.ts` | 139 | `TESTE - MERCADOPAGO` |
| `mercadoPago.ts` | 218 | `SERVIÇO - MERCADOPAGO` |
| `openFinance.ts` | 125 | `SERVIÇO - OPENFINANCE` |
| `patrimonyMovements.ts` | 26 | `SERVIÇO - PATRIMONYMOVEMENTS` |
| `pdfExtractModels.test.ts` | 123 | `TESTE - PDFEXTRACTMODELS` |
| `pdfExtractModels.ts` | 137 | `SERVIÇO - PDFEXTRACTMODELS` |
| `queries.test.ts` | 92 | `TESTE - QUERIES` |
| `queries.ts` | 217 | `SERVIÇO - QUERIES` |
| `realtime.test.ts` | 78 | `TESTE - REALTIME` |
| `realtime.ts` | 223 | `SERVIÇO - REALTIME` |
| `settings.ts` | 82 | `SERVIÇO - SETTINGS` |
| `statements.test.ts` | 74 | `TESTE - STATEMENTS` |
| `statements.ts` | 58 | `SERVIÇO - STATEMENTS` |
| `storage.ts` | 42 | `SERVIÇO - STORAGE` |
| `supabase.ts` | 32 | `SERVIÇO - SUPABASE` |

## Implementação: 🔄 Estado global e hooks — `src/context/` e `src/hooks/`
> Bootstrap e estado compartilhado; o `AppContext` hidrata do backend e distribui para as páginas. **O saldo não é calculado aqui** (§F1): escrever um lançamento significa gravar + recarregar as contas e exibir o número do servidor.

> **§P1 — performance da reatividade (Fase 1):** o `value` do `AppContext` **não memorizava de verdade** — as dependências do `useMemo` citavam os objetos de coleção devolvidos por `useCollection`, e cada um tinha **identidade nova a cada render**, então o `value` recomputava sempre e a **árvore inteira** re-renderizava (até ao exibir um toast, trocar o tema ou outro estado local) mesmo sem dado novo. Correções: **(a)** `useCollection` devolve o objeto **memorizado** (`useMemo`, bloco `// 🔄 [INÍCIO: APPCONTEXT - USE COLLECTION]`) — a identidade de cada coleção só muda quando os `items` dela mudam; **(b)** cada coleção filtrada pelo workspace vira um `useMemo` próprio via `useItensDoWorkspace` (bloco `// 🔄 [INÍCIO: APPCONTEXT - ITENS DO WORKSPACE]`) — antes os ~19 `.filter(workspaceId)` rodavam de novo a cada recomputação (inclusive sobre `transactions`, a maior coleção); **(c)** o **toast saiu do `AppProviderInner`** para o **`ToastContext.tsx`** (estado + render próprios, `useToast()`): avisar o usuário **não** re-renderiza mais os consumidores de dados — `AppProvider` envolve a árvore com `<ToastProvider>`. Contrato intacto: `useApp().pushToast` continua existindo (é a MESMA função do `ToastContext`). As fases 2–4 (escrita otimista/`sync` coalescido, `all()` sem clone, animação/`backdrop-filter`) seguem pendentes.

| Arquivo | Linhas | Marcador (âncora) |
| --- | --- | --- |
| `AppContext.tsx` | 1401 | `CONTEXTO - APPCONTEXT` |
| `AuthContext.tsx` | 206 | `CONTEXTO - AUTHCONTEXT` |
| `ToastContext.tsx` | 53 | `CONTEXTO - TOASTCONTEXT` |
| `useFinancialChartModel.ts` | 66 | `HOOK - USEFINANCIALCHARTMODEL` |
| `useEmVista.ts` | 51 | `HOOK - USEEEMVISTA` |
| `useDashboardSummary.ts` | 20 | `HOOK - USEDASHBOARDSUMMARY` |
| `useWorkspaceConfig.ts` | 15 | `HOOK - USEWORKSPACECONFIG` |

## Implementação: ⚙️ Regras puras do front — `src/lib/` (99 arquivos, ~10,6 mil linhas)
> Cálculos e regras **puras** usados pelas telas (dedup, recorrência, faturas, DRE, impostos, formatação). Cada arquivo tem o par `// ⚙️ [INÍCIO: LIB - <NOME>]` na linha 1 — localize pelo nome do arquivo (`Ctrl+Shift+F` por `[INÍCIO: LIB -`).
> **É aqui que os testes de `src/**/*.test.ts` batem:** ao mudar uma regra em `lib/`, rode `npm run test:frontend`.

> **`saldo.ts`** — EXIBIÇÃO/fallback do SALDO: soma só as contas de tipo "Conta corrente" (`checking`), acumulado; os demais tipos **não** entram no Saldo nem automaticamente no patrimônio — o Patrimônio (§22) são as contas categorizadas como `investment` (+ bens − dívidas): `patrimony.ts` expõe `checkingTotal` (o Saldo), `bankTotal` (todas as contas, informativo) e `investmentAccounts` (o ativo). Consumido por `DashboardPage`, `AccountsPage`, `StatementPage`, `CashFlowPage`, `ReportExpandedPanel` (painel de Fluxo de Caixa dos Relatórios — antes somava TODAS as contas e divergia do próprio gráfico), `AIAssistantPage` e `financialSeries.ts`; a trava anti-regressão está em `src/lib/saldo.test.ts` (que agora também falha se algum arquivo do front **gravar** `balance` ou **aplicar efeito** no saldo). O dono do número é o servidor (`domain/balances.py::saldo_das_contas_correntes`, §F1) — o plano é as telas lerem o `balance` do payload na fase C3. **§59:** este módulo guarda também `motivoPagamentoForaDaContaCorrente` — o espelho de `balances.motivo_de_pagamento_invalido`: um lançamento **pago** só pode estar numa conta corrente (despesa: a conta que pagou; transferência: **uma** das pontas; receita e compra no cartão ficam fora), consumido por `validateTransactionForm(form, accounts)` (`src/lib/transactionForm.ts`) e pela lista de contas do pagamento de fatura (`components/cards/StatementPayment.tsx`). **§61:** guarda também `avisoSaldoSemPontoDePartida(contas, formatCurrency)` — o TEXTO do insight de saldo NEGATIVO sem ponto de partida (o dinheiro que já existia antes da janela importada); a **detecção** é do SERVIDOR (`domain/lastro.py::contas_sem_lastro` → `dashboard/summary.contasSemLastro`) e a tela não cria lançamento nenhum.

> **`dre.ts`** — FALLBACK offline da DRE (o dono é `backend/app/domain/dre.py`, §F2): `buildDre(month, transactions, categories, costCenters)` monta as linhas/totais/custos por centro, classificando por `categoryKey` + nome (impostos → Deduções; investimento/rendimento → Resultado Financeiro) e reusando `contaComoReceita`/`contaComoDespesa` de `financeRules.ts`. A tela (`DREPage`) exibe o payload de `GET /api/analytics/dre` e só cai aqui quando não há payload do servidor.

> **`openingBalance.ts`** — o SALDO INICIAL como **lançamento de receita** (não é campo da conta): `lancamentoDeSaldoInicial` devolve o lançamento canônico (`income`, `paid`, `categorySource: 'system'`) e `categoriaSaldoInicial` acha a categoria de sistema pela chave `saldo-inicial`. Chamado só pelo `AppContext.registrarSaldoInicial` (ação rápida em `AccountsPage`); a definição da categoria é espelhada em `backend/app/domain/system_categories.py::garantir_categoria_saldo_inicial` (paridade travada em `src/lib/systemCategories.test.ts` + `backend/tests/test_system_categories.py`).

> **`accountMovement.ts`** — MOVIMENTAÇÃO DE UMA CONTA (caixa): `movimentoDaConta(accountId, transactions)` devolve `{ entradas, saidas, transferenciasEntrou, transferenciasSaiu, movimento }` — o que ENTRA e o que SAI de cada conta. Espelho de `domain/balances.py::apply_effect` (`divergence.py::_efeito_no_saldo`): só o **PAGO e SEM cartão** move a conta (§D2); a **transferência DEBITA a origem e CREDITA o destino** e, com a mesma conta nas duas pontas (§47), credita só a ponta de destino. É o que faz a tela de Contas refletir uma transferência nas **DUAS contas envolvidas** (o resumo do mês por conta + o extrato que abre ao clicar). Aqui é **CAIXA** — o RESULTADO continua sendo o contrato §3 (`totalByType`). Trava: `src/lib/accountMovement.test.ts`.

> **`patrimonyMovements.ts`** — MOVIMENTAÇÃO DE PATRIMÔNIO (§22): deriva o tipo do PRÓPRIO lançamento vinculado (`tipoDaMovimentacao`), lista o histórico de uma subcategoria (`historicoDaSubcategoria`) e fecha a linha "Movimentação de patrimônio do mês" do Dashboard (`movimentacaoPatrimonioDoMes`). Aporte/resgate são `transfer` (NEUTROS em receitas/despesas) e o rendimento é `income` (já entra em Receitas). O par do servidor é `backend/app/domain/patrimony_movements.py` (paridade travada em `src/lib/patrimonyMovements.test.ts` + `backend/tests/test_patrimony_movements.py`); a modal é `src/components/forms/PatrimonyMovementModal.tsx` (Investimentos e Patrimônio).

> **`totals.ts`** — TOTAIS do contrato (§3) e o irmão do §47: `monthTotals`, `totalByType`, `fixedExpensesTotal`, `largestExpense`, `cardPurchasesTotal`, `totalByCategory` e **`creditosSemContrapartidaTotal`** (transferência PAGA com a MESMA conta nas duas pontas). É a **ÚNICA** diferença possível entre o total do contrato e a soma dos lançamentos `type === 'income'` que as LISTAS mostram: a tela de Recebimentos exibe essa diferença NOMEADA (card "Recebido" pelo contrato + linha do crédito) e o Extrato avisa quando o "Resultado do extrato" (caixa) divergir do contrato (§M4). Trava: `src/tests/coerenciaReceitas.test.ts`.


> **`listaPaginada.ts`** — ESTADO DA PAGINAÇÃO de uma lista que cresce por ROLAGEM: `estadoDaPaginacao({ total, quantidade, limite, contando, erro })` devolve `{ podeCarregarMais, texto, aviso, resumo }`. Existe por um defeito real: a `TransactionsPage` decidia "tem mais" com `visiveis.length < total` e, quando o `/count` falhava (backend desatualizado respondendo 404), o `total` caía para o que já estava na tela — a lista travava nos **20** do primeiro lote, sem botão e sem rolagem, com o histórico inalcançável **em silêncio**. Sem contagem, o fim da lista só se prova por um **lote INCOMPLETO** (veio menos que o `limite` pedido); até lá a rolagem segue pedindo e a tela avisa que o total não pôde ser contado. Trava: `src/lib/listaPaginada.test.ts`.

> **`conciliacao.ts`** — regras PURAS da Conciliação em CASCATA (§44): `ORDEM_DA_CASCATA`, `TITULO_DA_ETAPA`/`DESCRICAO_DA_ETAPA`, `estaConcluido` e `contaSugerida` (a CONTA que já vem pré-selecionada na etapa Receita: a do próprio lançamento; senão a primeira CONTA CORRENTE, §59). Consumido por `ReconciliationPage`. Trava: `src/lib/conciliacao.test.ts`.

## Implementação: 🎨 Componentes — `src/components/` (61 arquivos, ~9,6 mil linhas)

> **`ui/FormPanel.tsx`** — CADASTRO AO LADO (o par NÃO-modal do `FormModal`): o MESMO formulário (campos + validação + submit + excluir/cancelar + rodapé), sem overlay, dentro de um `Card` — vive na coluna esquerda (`OperationalPageLayout.aside`). O `FormModal` ganhou a prop **`variant`** (`'modal' | 'panel'`): `'modal'` (padrão) mantém a janela (o "+" global do menu inferior, o Orçamento no PC, os gerenciadores) e `'panel'` renderiza o `FormPanel`. Os formulários das seções (`AccountFormModal`, `CardFormModal`, `GoalFormModal`, `InvestmentFormModal`, `ReceivableFormModal`, `ClientFormModal`, `TransactionFormModal`) aceitam `variant`/`footer` — o container é escolhido pela página e a regra continua escrita UMA vez. Pares `// 🎨 [INÍCIO: COMPONENTE - FORMPANEL]` e `// 🎨 [INÍCIO: COMPONENTE - FORMMODAL]`.
> UI reutilizável: layout (`components/layout/MainLayout.tsx` = shell/roteamento), formulários, gráficos (Recharts), modais e primitivos. Par `// 🎨 [INÍCIO: COMPONENTE - <NOME>]`. A barra de filtros das telas operacionais é ÚNICA: `components/layout/ListFilterBar.tsx` (contagem + abas + mês + busca + exportar), consumida por Contas, Despesas e Receitas — o `filters` do `DataListPanel` de cada tela só envia as opções. Para MOVIMENTAR conta, `components/forms/TransferModal.tsx` cria o lançamento `transfer` (origem → destino) pelo caminho único de escrita; e o `components/ui/ItemActionsMenu.tsx` aceita `iconActions` — ações extras em ícone que entram na MESMA fileira de Editar/Excluir, revelada da direita para a esquerda (é como a tela de Contas leva "Transferir" e "Movimentações" para dentro do ⋮) — e `expandOnHover`, que em **Transações** e **Contas** abre o menu só de passar o mouse (e o fecha quando o mouse sai; `focus`/`Esc` cobrem teclado e o tap dispara o `mouseenter` no celular).

> **§P4 — performance visual (Fase 4):** dois custos caros saíram do caminho quente. **(a)** `src/index.css` (bloco `/* 🎨 [INÍCIO: ESTILO - INDEX - EFEITOS DE PERFORMANCE] */`): o `bg-app` perdeu `background-attachment: fixed` (o shell é `h-screen` e quem rola é o `main`, então a âncora fixa só custava repaint) e o `surface-glass` caiu de `blur(16px) saturate(160%)` para `blur(8px) saturate(140%)` — a sidebar **ANIMA a largura** (`transition-[width] duration-500`) e o blur era recalculado a cada frame da animação. **(b)** `FinancialTimeSeriesChart` e `FinancialDonutChart` passaram a ser exportados por `memo(...)` (o modelo já vem estável de `useFinancialChartModel`): o Recharts recalcula o layout do gráfico a cada render e o `memo` corta os re-renders "de tabela".
> **`layout/MainLayout.tsx` — a CONCILIAÇÃO entrou no menu PESSOAL:** o item `{ id: 'reconciliation', label: 'Conciliação', icon: 'badgeCheck' }` foi adicionado à lista `menuItems` (ambiente Pessoal), ao lado de Contas/Investimentos. Antes a `ReconciliationPage` só era listada no menu Empresarial (`businessMenuGroups` → grupo *Financeiro*): um lote importado no Pessoal com `possibleItems` (possíveis correspondências) ficava **sem tela** para decidir. O drawer do celular usa a MESMA `menuItems`, então herda o item. Bloco `// 🎨 [INÍCIO: COMPONENTE - MAINLAYOUT - MENU PESSOAL]`.
> **`import/ImportFileModal.tsx` — aviso do DESTINO do ambiente (Modelo A):** o topo do corpo da janela mostra **"Importando para: ‹workspace› (Empresa|Pessoal)"** em todas as etapas (`file`/`map`/`preview`). A importação continua indo SEMPRE para o workspace ATUAL (`AppContext.importTransactions`/`importarLoteAssincrono` enviam `workspaceId: currentWorkspace.id`); para importar no outro ambiente, troca-se o workspace no seletor do topo — os ambientes seguem **isolados** por `workspaceId`.

## Implementação: 🧪 Testes
| Grupo | Arquivos | Linhas | Marcador (âncora) |
| --- | --- | --- | --- |
| `backend/tests/` (pytest) | 69 | ~14,9 mil | `# 🧪 [INÍCIO: TESTE - <NOME>]` |
| `src/tests/` (auditorias) | 11 | ~1,0 mil | `// 🧪 [INÍCIO: TESTE - <NOME>]` |
| `src/**/*.test.ts(x)` (vitest) | 61 | ~6,1 mil | `// 🧪 [INÍCIO: TESTE - <NOME>]` |

> Destaques do backend: `test_inspecao_sistema.py` (saúde/avisos/tempo real/webhooks), `*_parity.py` (paridade de cálculo — agora também `test_dre_parity.py`, a DRE), `test_security.py`, `test_rate_limit.py`, `test_rls_integration.py` (exige Supabase).

## Implementação: 🛠️ Scripts e build
| Arquivo | Linhas | Marcador (âncora) |
| --- | --- | --- |
| `ajustar-lastro.py` | 159 | `SCRIPT - AJUSTAR LASTRO` |
| `antes-do-push.mjs` | 112 | `SCRIPT - ANTES DO PUSH` |
| `benchmark-fatiamento.py` | 253 | `SCRIPT - BENCHMARK FATIAMENTO` |
| `corrigir-movimentacoes-de-pote.py` | 169 | `SCRIPT - CORRIGIR MOVIMENTACOES DE POTE` |
| `diagnostico-saldo.py` | 119 | `SCRIPT - DIAGNOSTICO SALDO` |
| `generate-icons.py` | 100 | `SCRIPT - GENERATE ICONS` |
| `python-do-venv.mjs` | 38 | `SCRIPT - PYTHON DO VENV` |
| `reconciliar-saldos.py` | 82 | `SCRIPT - RECONCILIAR SALDOS` |
| `smoke-render.tsx` | 256 | `SCRIPT - SMOKE RENDER` |
| `rebaixar-fallback.py` | 96 | `SCRIPT - REBAIXAR FALLBACK` |
| `verificar-backend.sh` | 58 | `SCRIPT - VERIFICAR BACKEND` |

---

# Anexo — Convenção de marcação (resumo executável)

1. **Formato:** `<comentário> <emoji> [INÍCIO: ÁREA - NOME]` … `<comentário> <emoji> [FIM: ÁREA - NOME]` — nomes **idênticos**.
2. **Comentário por linguagem:** `//` TS/TSX/JS · `#` Python/Shell · `/* */` CSS · `<!-- -->` HTML. Shebang: par **depois** da linha 1.
3. **Emoji × área:** 🚀 APP/BACKEND/BUILD/HTML · 💾 BANCO DE DADOS/MIGRAÇÃO · 🔄 SERVIÇO/ROTA/CONTEXTO/HOOK · ⚙️ DOMÍNIO/LIB/TIPOS · 🎨 PÁGINA/COMPONENTE/ESTILO · 🧪 TESTE/SCRIPT · 🚨 CRÍTICO · 📊 MÉTRICAS.
4. **Fase 1 (feita):** par file-level em todos os 340 arquivos de código (0 desbalanceados).
5. **Fase 2 (feita):** **1.995 blocos** marcados em **257 arquivos** (`[INÍCIO: ÁREA - NOME - SÍMBOLO]`) — ao criar um bloco novo, marque-o e atualize esta bússola.
6. **Não marcar (gerados):** `dist/`, `.smoke/`, `node_modules/`, `backend/.venv/`, `**/__pycache__/`, `.pytest_cache/`, `backend/migrations/versions/**`, `package-lock.json`, `.env*`, `*.log`.
7. **Validação depois de editar:** `npm run test:frontend` · `npm run test:backend` · `npm run build` · `node scripts/antes-do-push.mjs`.
8. **Regra de Ouro:** toda alteração de código **atualiza** o trecho correspondente deste documento (linhas `~`, âncora e assinatura).

---

Antes de começar qualquer ação me faça perguntas para se sertificar de que de fato entendeu, uma de cada vez e com 3 opções de escolha. Depois que estivermos alinhado me peça para mudo o modo para Act.





---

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
- **[Linhas 1-72 ~]** `# 🚀 [INÍCIO: BACKEND - MAIN]` -> cabeçalho do módulo (imports, app, tags)
- **[Linhas 73-98 ~]** `# 🚀 [INÍCIO: BACKEND - MAIN - AVISAR SCHEMA ATRASADO]` -> `def _avisar_schema_atrasado() -> None:`
- **[Linhas 99-153 ~]** `# 🚀 [INÍCIO: BACKEND - MAIN - LIFESPAN]` -> `async def lifespan(_app: FastAPI) -> AsyncIterator[None]:`
- **[Linhas 154-186 ~]** `# 🚀 [INÍCIO: BACKEND - MAIN - LIMITAR REQUISICOES]` -> `async def limitar_requisicoes(request, call_next)`
- **[Linhas 187-209 ~]** `# 🚀 [INÍCIO: BACKEND - MAIN - CABECALHOS DE SEGURANCA]` -> `async def cabecalhos_de_seguranca(request, call_next)`
- **[Linhas 210-253 ~]** `# 🚀 [INÍCIO: BACKEND - MAIN - AVISAR TEMPO REAL]` -> `async def avisar_tempo_real(request, call_next)`
- **[Linhas 254-294 ~]** `# 🚀 [INÍCIO: BACKEND - MAIN - REGISTRAR REQUISICAO]` -> `async def registrar_requisicao(request, call_next)`
- **[Linhas 295-353 ~]** `# 🚀 [INÍCIO: BACKEND - MAIN - ERRO INESPERADO]` -> `async def erro_inesperado(request, exc)`
- **[Linhas 354-362 ~]** `# 🚀 [INÍCIO: BACKEND - MAIN - ROOT]` -> `def root() -> dict[str, str]:`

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
- **[models.py · Linhas 1-795 ~]** `# 💾 [INÍCIO: BANCO DE DADOS - MODELS]` -> tabelas (contas, lançamentos, faturas, DRE, folha, patrimônio, importações, auditoria, workspace)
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
- **[src/types/index.ts · Linhas 1-1195 ~]** `// ⚙️ [INÍCIO: TIPOS - INDEX]` -> contratos de tipo do domínio (fonte de verdade no front)

## Implementação: ⚙️ Regras de negócio — `backend/app/domain/` (30 arquivos, ~7,9 mil linhas)
> Regras puras do domínio financeiro, sem HTTP. Cada arquivo tem o par `# ⚙️ [INÍCIO: DOMÍNIO - <NOME>]`.

| Arquivo | Linhas | Marcador (âncora) |
| --- | --- | --- |
| `__init__.py` | 2 | `` |
| `accounts.py` | 53 | `DOMÍNIO - ACCOUNTS` |
| `balances.py` | 266 | `DOMÍNIO - BALANCES` |
| `categorization.py` | 458 | `DOMÍNIO - CATEGORIZATION` |
| `dates.py` | 92 | `DOMÍNIO - DATES` |
| `dedup.py` | 333 | `DOMÍNIO - DEDUP` |
| `defaults.py` | 25 | `DOMÍNIO - DEFAULTS` |
| `divergence.py` | 107 | `DOMÍNIO - DIVERGENCE` |
| `dre.py` | 175 | `DOMÍNIO - DRE` |
| `finance_rules.py` | 124 | `DOMÍNIO - FINANCE RULES` |
| `ignored.py` | 154 | `DOMÍNIO - IGNORED` |
| `ingest.py` | 455 | `DOMÍNIO - INGEST` |
| `installments.py` | 262 | `DOMÍNIO - INSTALLMENTS` |
| `inventory.py` | 118 | `DOMÍNIO - INVENTORY` |
| `lancamentos.py` | 174 | `DOMÍNIO - LANCAMENTOS` |
| `matching.py` | 223 | `DOMÍNIO - MATCHING` |
| `mercadopago.py` | 569 | `DOMÍNIO - MERCADOPAGO` |
| `naming.py` | 331 | `DOMÍNIO - NAMING` |
| `openfinance.py` | 460 | `DOMÍNIO - OPENFINANCE` |
| `patrimony.py` | 94 | `DOMÍNIO - PATRIMONY` |
| `patrimony_movements.py` | 200 | `DOMÍNIO - PATRIMONY MOVEMENTS` |
| `payroll.py` | 116 | `DOMÍNIO - PAYROLL` |
| `pdf.py` | 597 | `DOMÍNIO - PDF` |
| `pdf_config.py` | 243 | `DOMÍNIO - PDF CONFIG` |
| `pdf_estrutura.py` | 1979 | `DOMÍNIO - PDF ESTRUTURA` |
| `provenance.py` | 188 | `DOMÍNIO - PROVENANCE` |
| `recurrence.py` | 161 | `DOMÍNIO - RECURRENCE` |
| `seed.py` | 469 | `DOMÍNIO - SEED` |
| `statements.py` | 171 | `DOMÍNIO - STATEMENTS` |
| `system_categories.py` | 144 | `DOMÍNIO - SYSTEM CATEGORIES` |

> **§50 — o que é FATO num lançamento importado** (`domain/provenance.py`): **valor, data, cartão**, a **conta de origem ORIGINAL** (`originalAccountId`, migração `a5c7e9b1d3f5`) e o **VÍNCULO** com a importação (`importJobId`, `externalId`, `originalDescription`, `counterparties`) não se reescrevem. **Tipo, a conta de origem ATUAL (organização — o valor original fica em `originalAccountId`), destino, título, categoria, subcategoria, centro de custo, anotações e situação são do USUÁRIO** — ajustá-los marca `userEdited`, e o pareamento (§52) não desfaz a escolha. Espelho no front: `src/lib/transactionSource.ts` (`FACT_FIELDS` + `keepFacts`, que também preserva o vínculo); o **contrato é testado** em `src/tests/contratoFatos.test.ts`, que lê o `.py` como texto e exige `FACT_FIELDS` (front) ⊆ `FACT_FIELDS` (servidor). A memória do `learned` (`domain/categorization.py`) é por **DESCRIÇÃO** (o estabelecimento/nome), não por tipo: ajustar o tipo de um lançamento antigo não apaga a categoria daquele estabelecimento.

> **§47 — regra permanente de TRANSFERÊNCIA (tipo + conta de origem + conta de destino)**: ensinar uma transferência entre contas próprias cria uma `CategoryRule` com `type="transfer"`, `toAccountId` (destino, migração `b1c2d3e4f5a6`) e `accountId` (origem, migração `a5c7e9b1d3f5`) — ambos opcionais. As próximas importações que casarem com a palavra entram como `transfer` **apontando para essa conta de destino** — o `aplicar_regra_de_transferencia` (`domain/categorization.py`) decide isso junto da categoria, no MESMO ponto por onde passam arquivo, Mercado Pago e Open Finance. Nos fluxos de PROVEDOR o candidato já chega com `categoryId`/`categorySource` resolvidos, então o `categorizar` não roda: o par tipo+destino é aplicado ali mesmo, logo após o casamento da regra (`routers/mercadopago.py::_preparar_pagamentos` e `routers/openfinance.py::_preparar_lancamentos`) — inclusive no lançamento que o "trazer de volta" recria (era o bug: voltavam como despesa, sem o destino). Ao fim do sync, `domain/balances.py::creditar_destino_das_transferencias` credita a conta de DESTINO (conta do usuário, seguindo a lógica de fluxo); a ORIGEM continua sob a regra dela (a conta MP é recalculada por `saldo_das_movimentacoes` e a do Open Finance vem da instituição — §F1/§48). A regra de transferência casa **qualquer direção** (a direção de uma ponta única importada é leitura nossa, não fato do extrato) e **aplica ao histórico quando o usuário pede** (`applyNow`): os lançamentos anteriores de mesmo nome são convertidos em `transfer` (tipo, **conta de origem E destino** ensinados) e o **efeito no saldo é reacertado** — `_converter_para_transferencia` (`routers/category_rules.py`) reverte o efeito antigo e aplica o da transferência (débito na origem, crédito no destino); uma DESPESA que era transferência mantém a origem debitada e credita o destino, enquanto uma RECEITA deixa de somar na origem e passa a ser saída dela (o mesmo que a regra faz nas importações futuras). O que o **usuário assumiu** não é convertido (`userEdited`, `categorySource` `manual`/`system` — §50/§M9), e contas cujo saldo vem da instituição não são tocadas (§48). Espelho no front: `src/lib/categorizer.ts` (`regraCasada`/`ruleCategoryId`, `alcanceDaRegra` sem filtro de tipo) e o bloco de persistência do `TransactionFormModal` (mostra "Regra permanente" na transferência e envia `type: "transfer"` + `accountId` (origem) + `toAccountId` (destino)). Na tela, as **contas de origem E destino** de um lançamento importado são EDITÁVEIS (organização do usuário, §50) — o valor ORIGEM da conta fica guardado em `originalAccountId` (fato) e a modal mostra os "dados originais" no rodapé. O **destino pode ser a MESMA conta** da origem — e nesse caso **vale a ponta de DESTINO**: o valor **ENTRA** na conta (nada é debitado dela; a outra ponta não é uma conta do app), o lançamento continua `transfer` (neutro em receitas/despesas) e o formulário não bloqueia. É o caso real do **resgate do cofrinho do Mercado Pago** (que não é uma conta no app): o valor precisa aparecer no saldo da conta. A regra é a MESMA nos quatro lugares que calculam o efeito — `balances.apply_effect`, `balances.saldo_das_movimentacoes`, `balances.creditar_destino_das_transferencias` e `finance_rules.efeito_no_caixa` (espelho `src/lib/financeRules.ts::efeitoNoCaixa`, que alimenta o gráfico de Saldo); a divergência entre eles era o que deixava valor preso na conta depois do "Desfazer". Transferência entre contas DIFERENTES segue como sempre (débito na origem, crédito no destino; neutra no caixa total). Travado em `test_balances.py::test_transferencia_para_a_mesma_conta_entra_no_saldo`, `test_api_transactions.py::test_transferencia_para_a_mesma_conta_soma_no_saldo`, `test_mercadopago.py::test_transferencia_para_a_mesma_conta_soma_no_saldo` e `financeRules.test.ts`. E porque a conta do provedor tem o saldo **DERIVADO** das movimentações, o `POST /api/imports/{id}/undo` **recalcula** o `balance` dessas contas (só as `app` com `externalId` — `saldo_das_movimentacoes`) depois de remover as linhas: assim "desfazer importação" zera o número mesmo quando um resíduo antigo já está gravado (`test_desfazer_recalcula_o_saldo_da_conta_do_provedor`); conta manual segue o caminho linha a linha (`apply_effect`) e conta `institution` não é tocada. `TransactionFormModal`, `TransactionFields`, `src/lib/transactionForm.ts` e as rotas de `categoryRules` são cobertos por testes dedicados (`TransactionFormModal.test.tsx`, `TransactionFields.test.tsx`, `transactionForm.test.ts`, `backend/tests/test_category_rules.py`, `test_api_transactions.py`).

> **§58 — o que vem de SINCRONIZAÇÃO entra PAGO/RECEBIDO**: a linha do extrato é o registro de algo que **aconteceu** — e `finance_rules.conta_como_despesa` exige `paid` (ou compra de cartão). Logo o status do provedor **não** segura a contabilização: `domain/mercadopago.py::status_do_pagamento` devolve `paid` para tudo que não é rejeitado/cancelado/estornado/em disputa (`STATUS_IGNORADOS`) e `domain/openfinance.py::STATUS_DA_TRANSACAO` mapeia `POSTED` **e** `PENDING` para `paid`. Antes, um `authorized` (Mercado Pago, aguardando captura) ou um `PENDING` da Pluggy deixava o lançamento **"Pendente"**: **fora das Despesas e fora do Saldo** (`apply_effect` ignora não-pago), mesmo com o dinheiro já tratado — o usuário via a saída e o app não contabilizava. **Única exceção:** as **parcelas FUTURAS** de uma compra parcelada continuam `pendentes` (`transacoes_do_pagamento`/`_status_alvo_do_pagamento`, por parcela) — ali o dinheiro ainda não saiu, e é o que alimenta os "Parcelamentos Futuros". **Estorno/cancelamento** continua tirando o lançamento do realizado (a sincronização seguinte marca `cancelled` e devolve o saldo — `routers/mercadopago.py::_sincronizar_status`). O que **já estava gravado** como "Pendente" é reconciliado na sincronização seguinte: no Mercado Pago pela própria `_sincronizar_status` (o alvo agora é `paid`) e no Open Finance por `routers/openfinance.py::_reconciliar_status` (novo — o sync pulava o que já existia e o lançamento antigo ficava fora das Despesas/saldo para sempre; só o `status` muda, `userEdited` é respeitado e conta `institution` não é tocada). A fatura do cartão **não** depende do status da compra (§D1=A: a quitação vem do `CardStatementPayment`). Cobertura: `test_mercadopago.py` (`test_status_do_pagamento_ignora_os_que_nao_aconteceram`, `test_sync_reconcilia_o_status_do_pagamento_ja_importado`, `test_sync_conta_o_que_veio_do_extrato_no_saldo`, webhook e operador) e `test_openfinance.py::test_transacao_pending_do_provedor_entra_paga`.

> **§22 — o PATRIMÔNIO são as CONTAS categorizadas como INVESTIMENTO (+ bens − dívidas)**: `domain/patrimony.py::patrimonio_liquido` (espelho `src/lib/patrimony.ts::buildPatrimony`) soma **apenas** as contas com `type == "investment"` (`TIPO_CONTA_INVESTIMENTO`) + os itens manuais de patrimônio que **não** sejam das categorias derivadas (`bank`/`investment`); os passivos são os itens `liability` + a fatura aberta dos cartões. As demais contas ficam **FORA** — o dinheiro do dia a dia é o Saldo (§Saldo/§F1), que tem dono próprio — e a **carteira** da tela Investimentos também **não** entra no ativo: `bankTotal` (todas as contas), `checkingTotal` (o Saldo) e `investmentTotal` (a carteira) seguem no payload apenas como **INFORMAÇÃO** (campo novo: `investmentAccounts`). A razão é o **RASTRO**: tudo no Patrimônio vive numa **conta**, então os lançamentos o movem — transferir da corrente para a conta de investimento **baixa o Saldo e sobe o Patrimônio**, sem o dinheiro sumir. `src/pages/PatrimonyPage.tsx` e o `PatrimonyPanel` (relatórios) mostram o ativo como "Contas de investimento"; `GET /api/dashboard/summary` devolve `patrimonyNet` do dono. Cobertura: `test_patrimony_parity.py` (vetores do Node), `test_api_domain.py::test_dashboard_summary_traz_patrimonio_faturas_e_movimentacao` e `src/lib/saldo.test.ts`.



> **§D2 — fatura de cartão**: a compra no cartão (`cardId`) **não move a conta** (o caixa sai no pagamento da fatura). Pagar a fatura (`POST /api/statements/pay`) faz duas coisas na **mesma transação**: grava o `CardStatementPayment` do ciclo (o histórico, com a **conta escolhida**) e cria o **lançamento `transfer` vinculado** (`cardStatementPaymentId`) — neutro no resultado (as compras já eram as despesas), mas com **rastro em Transações**. `DELETE /api/statements/payments/{id}` desfaz (estorna a conta e reabre o ciclo). A categoria neutra de todo lançamento gerado pelo app vem de `lancamentos.categoria_de_transferencia`, que **garante** a categoria de sistema "Transferências" (`system_categories.CHAVE_TRANSFERENCIA`).

> **§F1 — o SALDO tem um escritor: o SERVIDOR** (fonte única do número mais importante do app): `domain/balances.py` calcula o efeito dos lançamentos (`apply_effect`) **e** o Saldo do produto (`saldo_das_contas_correntes`: soma só as contas `checking`, acumulado — §Saldo). O **frontend não calcula saldo**: ao escrever, ele recarrega as contas (`accounts.refresh()`) e exibe o número devolvido; `AppContext` não tem mais `applyEffect`/`adjustAccount` (trava em `src/lib/saldo.test.ts`). O CRUD genérico **descarta** os campos do servidor em `accounts` (`DOMAIN_FIELDS` em `routers/generic.py`: `balance`, `balanceAnchor`, `balanceAnchorDate`, `balanceCheckedAt`, `balanceDivergence`) — o formulário de conta continua editando nome/instituição/tipo/cor. `GET /api/dashboard/summary` usa o dono no domínio (antes somava **todas** as contas). Nos testes, o saldo inicial é semeado **dentro do servidor** (`conftest.semear_saldo`), não pelo cliente. **Salvaguarda (§Saldo):** quando o sync do Mercado Pago recalcula o saldo de uma conta `app` e ele fica **negativo sem** o lançamento "Saldo inicial" (`balances.tem_saldo_inicial`), o resumo marca `saldoSemPontoDePartida` e a tela orienta a registrar o ponto de partida — o dinheiro que já existia antes da janela importada precisa de um LANÇAMENTO (nunca um campo da conta). Cobertura: `test_mercadopago.py::test_sync_sinaliza_saldo_sem_ponto_de_partida` + `test_cenario_cofrinho_investimento_saldo_reflete_a_realidade` + `test_regra_permanente_aplicada_ao_historico_reflete_a_realidade` e `src/services/mercadoPago.test.ts`. **Re-base (§Saldo):** excluir uma conta (`routers/accounts.py`) limpa as referências (regra de transferência + `toAccountId`) e **RE-BASEIA** o saldo das contas `app` dos workspaces afetados (`balances.reconciliar_saldos`) — sem isso, um saldo já desalinhado dos lançamentos continuaria mentindo (foi assim que nasceu um resíduo órfão real de R$ −20). `test_accounts_remocao.py::test_excluir_conta_rebaseia_o_saldo_das_contas_app` trava.

> **§F3 — a ORGANIZAÇÃO da conta é do USUÁRIO (o §50 espelhado nas contas):** o provedor (Mercado Pago, Open Finance) **cria** a conta com os campos dele, mas **não reescreve** o que o usuário ajustou no formulário de conta — **nome, instituição, tipo, cor, ícone e moeda**. A regra (e o porquê) vive em `domain/accounts.py` (`CAMPOS_DA_ORGANIZACAO` + `atualizar_do_provedor`), consumida por `routers/mercadopago.py` (bloco 667-681) e `routers/openfinance.py` (bloco 472-483); o `balance` também fica fora daí (quem escreve é o domínio: `balances` no app, `conciliar` no Open Finance, §51). Antes, o `setattr` de **todo** o mapeamento apagava um nome renomeado — a conta voltava a se chamar "Mercado Pago" a cada sincronização. `accountsUpdated` **não** mudou de sentido (segue "1 = a conta já existia/confirmou", e é assim que o front o descreve). Cobertura: `backend/tests/test_accounts.py` (unitário) + o teste de sync em `test_mercadopago.py` e `test_openfinance.py`.

> **§F2 — a DRE tem dono no servidor:** `domain/dre.py::build_dre` é o dono da Demonstração do Resultado (porte fiel de `src/lib/dre.ts`; reusa `conta_como_receita`/`conta_como_despesa` do `finance_rules.py` e classifica por **`categoryKey` + nome**). `GET /api/analytics/dre?workspaceId=&month=` monta as entradas autorizadas (lançamentos, categorias e centros de custo) e devolve a DRE pronta; `src/services/analytics.ts::fetchDre` é o cliente e `DREPage.tsx` só desenha, com o último payload por mês em cache e `src/lib/dre.ts` como fallback offline. Paridade travada em `backend/tests/test_dre_parity.py` (vetores gerados no Node) + `src/lib/dre.test.ts`.

> **§C3 — os cards leem UM payload do servidor:** `GET /api/dashboard/summary` (em `routers/admin.py`) monta, sem regra nova, os números com dono no domínio: `balance` (`balances.saldo_das_contas_correntes`), `patrimonyNet` (`patrimony.patrimonio_liquido`), `cardOpen` (`statements.faturas_abertas`) e `movement` (`patrimony_movements.movimentacao_do_mes`). No front, `src/hooks/useDashboardSummary.ts` busca por `(workspace, mês)` com cache do último payload e invalidação no `refresh()` das coleções; `DashboardPage` exibe o payload e mantém o cálculo local apenas como fallback/para as séries do gráfico. Paridade: `test_patrimony_parity.py` e `test_statements_parity.py` (vetores do Node). **Bug corrigido aqui:** `statement_open_amount` não filtrava o pagamento por CARTÃO (o espelho do front, `openCardAmount`, sempre filtrou) — o ciclo pago de um cartão zerava o ciclo de mesmo nome de outro.

## Implementação: 🔄 Rotas HTTP — `backend/app/routers/` (21 arquivos, ~6,0 mil linhas)
> Camada fina: valida entrada, resolve o usuário (`security.py`) e delega ao domínio. Par `# 🔄 [INÍCIO: ROTA - <NOME>]`.

| Arquivo | Linhas | Marcador (âncora) |
| --- | --- | --- |
| `__init__.py` | 1 | `` |
| `accounts.py` | 90 | `ROTA - ACCOUNTS` |
| `admin.py` | 961 | `ROTA - ADMIN` |
| `analytics.py` | 229 | `ROTA - ANALYTICS` |
| `audit.py` | 62 | `ROTA - AUDIT` |
| `categories.py` | 160 | `ROTA - CATEGORIES` |
| `category_rules.py` | 383 | `ROTA - CATEGORY RULES` |
| `generic.py` | 286 | `ROTA - GENERIC` |
| `goals.py` | 130 | `ROTA - GOALS` |
| `imports.py` | 727 | `ROTA - IMPORTS` |
| `inventory.py` | 257 | `ROTA - INVENTORY` |
| `maintenance.py` | 144 | `ROTA - MAINTENANCE` |
| `mercadopago.py` | 1112 | `ROTA - MERCADOPAGO` |
| `openfinance.py` | 763 | `ROTA - OPENFINANCE` |
| `patrimony.py` | 142 | `ROTA - PATRIMONY` |
| `payroll.py` | 183 | `ROTA - PAYROLL` |
| `realtime.py` | 55 | `ROTA - REALTIME` |
| `recurrences.py` | 125 | `ROTA - RECURRENCES` |
| `statements.py` | 217 | `ROTA - STATEMENTS` |
| `transactions.py` | 423 | `ROTA - TRANSACTIONS` |
| `workspaces.py` | 109 | `ROTA - WORKSPACES` |

## Implementação: 🔄 Serviços de apoio — `backend/app/services/` (9 arquivos, ~1,7 mil linhas)
> Efeitos colaterais e integrações: auditoria, fila de importação, provedores (Pluggy/Mercado Pago), rate limit, tempo real e storage.

| Arquivo | Linhas | Marcador (âncora) |
| --- | --- | --- |
| `__init__.py` | 1 | `` |
| `audit.py` | 286 | `SERVIÇO - AUDIT` |
| `import_worker.py` | 253 | `SERVIÇO - IMPORT WORKER` |
| `mercadopago.py` | 356 | `SERVIÇO - MERCADOPAGO` |
| `observability.py` | 137 | `SERVIÇO - OBSERVABILITY` |
| `pluggy.py` | 231 | `SERVIÇO - PLUGGY` |
| `rate_limit.py` | 159 | `SERVIÇO - RATE LIMIT` |
| `realtime.py` | 253 | `SERVIÇO - REALTIME` |
| `storage.py` | 203 | `SERVIÇO - STORAGE` |

## Implementação: 🎨 Telas — `src/pages/` (30 arquivos, ~8 mil linhas)
> Uma página por domínio funcional; o shell/roteamento fica em `src/components/layout/MainLayout.tsx`. Par `// 🎨 [INÍCIO: PÁGINA - <NOME>]`.

| Arquivo | Linhas | Marcador (âncora) |
| --- | --- | --- |
| `AccountsPage.tsx` | 343 | `PÁGINA - ACCOUNTS` |
| `AIAssistantPage.tsx` | 156 | `PÁGINA - AIASSISTANT` |
| `BudgetPage.tsx` | 254 | `PÁGINA - BUDGET` |
| `CashFlowPage.tsx` | 60 | `PÁGINA - CASHFLOW` |
| `ClientsPage.tsx` | 232 | `PÁGINA - CLIENTS` |
| `CostCentersPage.tsx` | 294 | `PÁGINA - COSTCENTERS` |
| `CreditCardsPage.tsx` | 138 | `PÁGINA - CREDITCARDS` |
| `DashboardPage.tsx` | 540 | `PÁGINA - DASHBOARD` |
| `DREPage.tsx` | 127 | `PÁGINA - DRE` |
| `EmployeesPage.tsx` | 361 | `PÁGINA - EMPLOYEES` |
| `ExpensesPage.tsx` | 339 | `PÁGINA - EXPENSES` |
| `GoalsPage.tsx` | 184 | `PÁGINA - GOALS` |
| `ImportPage.tsx` | 319 | `PÁGINA - IMPORT` |
| `InstallmentsPage.tsx` | 273 | `PÁGINA - INSTALLMENTS` |
| `InventoryPage.tsx` | 532 | `PÁGINA - INVENTORY` |
| `InvestmentsPage.tsx` | 130 | `PÁGINA - INVESTMENTS` |
| `LoginPage.tsx` | 190 | `PÁGINA - LOGIN` |
| `NotificationsPage.tsx` | 56 | `PÁGINA - NOTIFICATIONS` |
| `PatrimonyPage.tsx` | 270 | `PÁGINA - PATRIMONY` |
| `ProfitDistributionPage.tsx` | 249 | `PÁGINA - PROFITDISTRIBUTION` |
| `ProLaborePage.tsx` | 293 | `PÁGINA - PROLABORE` |
| `ReceivablesPage.tsx` | 305 | `PÁGINA - RECEIVABLES` |
| `ReconciliationPage.tsx` | 232 | `PÁGINA - RECONCILIATION` |
| `RecurringPage.tsx` | 325 | `PÁGINA - RECURRING` |
| `ReportsPage.tsx` | 139 | `PÁGINA - REPORTS` |
| `RevenuesPage.tsx` | 264 | `PÁGINA - REVENUES` |
| `SettingsPage.tsx` | 547 | `PÁGINA - SETTINGS` |
| `StatementPage.tsx` | 178 | `PÁGINA - STATEMENT` |
| `TaxPlanningPage.tsx` | 507 | `PÁGINA - TAXPLANNING` |
| `TransactionsPage.tsx` | 406 | `PÁGINA - TRANSACTIONS` |

## Implementação: 🔄 Serviços do front — `src/services/` (28 arquivos, ~3,1 mil linhas)
> Cliente `/api`, acesso a dados e integrações. Par `// 🔄 [INÍCIO: SERVIÇO - <NOME>]` (testes: `🧪 TESTE - <NOME>`).

| Arquivo | Linhas | Marcador (âncora) |
| --- | --- | --- |
| `analytics.test.ts` | 88 | `TESTE - ANALYTICS` |
| `analytics.ts` | 45 | `SERVIÇO - ANALYTICS` |
| `api.ts` | 156 | `SERVIÇO - API` |
| `categoryRules.ts` | 56 | `SERVIÇO - CATEGORYRULES` |
| `collection.test.ts` | 136 | `TESTE - COLLECTION` |
| `collection.ts` | 519 | `SERVIÇO - COLLECTION` |
| `db.ts` | 298 | `SERVIÇO - DB` |
| `goalMovements.test.ts` | 62 | `TESTE - GOALMOVEMENTS` |
| `goalMovements.ts` | 42 | `SERVIÇO - GOALMOVEMENTS` |
| `importPdf.test.ts` | 216 | `TESTE - IMPORTPDF` |
| `importPdf.ts` | 188 | `SERVIÇO - IMPORTPDF` |
| `imports.test.ts` | 234 | `TESTE - IMPORTS` |
| `imports.ts` | 153 | `SERVIÇO - IMPORTS` |
| `installments.ts` | 103 | `SERVIÇO - INSTALLMENTS` |
| `maintenance.ts` | 15 | `SERVIÇO - MAINTENANCE` |
| `mercadoPago.test.ts` | 139 | `TESTE - MERCADOPAGO` |
| `mercadoPago.ts` | 210 | `SERVIÇO - MERCADOPAGO` |
| `openFinance.ts` | 125 | `SERVIÇO - OPENFINANCE` |
| `patrimonyMovements.ts` | 26 | `SERVIÇO - PATRIMONYMOVEMENTS` |
| `pdfExtractModels.test.ts` | 123 | `TESTE - PDFEXTRACTMODELS` |
| `pdfExtractModels.ts` | 137 | `SERVIÇO - PDFEXTRACTMODELS` |
| `queries.test.ts` | 80 | `TESTE - QUERIES` |
| `queries.ts` | 191 | `SERVIÇO - QUERIES` |
| `realtime.test.ts` | 78 | `TESTE - REALTIME` |
| `realtime.ts` | 194 | `SERVIÇO - REALTIME` |
| `settings.ts` | 82 | `SERVIÇO - SETTINGS` |
| `statements.test.ts` | 74 | `TESTE - STATEMENTS` |
| `statements.ts` | 58 | `SERVIÇO - STATEMENTS` |
| `storage.ts` | 42 | `SERVIÇO - STORAGE` |
| `supabase.ts` | 32 | `SERVIÇO - SUPABASE` |

## Implementação: 🔄 Estado global e hooks — `src/context/` e `src/hooks/`
> Bootstrap e estado compartilhado; o `AppContext` hidrata do backend e distribui para as páginas. **O saldo não é calculado aqui** (§F1): escrever um lançamento significa gravar + recarregar as contas e exibir o número do servidor.

| Arquivo | Linhas | Marcador (âncora) |
| --- | --- | --- |
| `AppContext.tsx` | 1278 | `CONTEXTO - APPCONTEXT` |
| `AuthContext.tsx` | 206 | `CONTEXTO - AUTHCONTEXT` |
| `useFinancialChartModel.ts` | 36 | `HOOK - USEFINANCIALCHARTMODEL` |
| `useDashboardSummary.ts` | 44 | `HOOK - USEDASHBOARDSUMMARY` |
| `useWorkspaceConfig.ts` | 15 | `HOOK - USEWORKSPACECONFIG` |

## Implementação: ⚙️ Regras puras do front — `src/lib/` (93 arquivos, ~10,3 mil linhas)
> Cálculos e regras **puras** usados pelas telas (dedup, recorrência, faturas, DRE, impostos, formatação). Cada arquivo tem o par `// ⚙️ [INÍCIO: LIB - <NOME>]` na linha 1 — localize pelo nome do arquivo (`Ctrl+Shift+F` por `[INÍCIO: LIB -`).
> **É aqui que os testes de `src/**/*.test.ts` batem:** ao mudar uma regra em `lib/`, rode `npm run test:frontend`.

> **`saldo.ts`** — EXIBIÇÃO/fallback do SALDO: soma só as contas de tipo "Conta corrente" (`checking`), acumulado; os demais tipos **não** entram no Saldo nem automaticamente no patrimônio — o Patrimônio (§22) são as contas categorizadas como `investment` (+ bens − dívidas): `patrimony.ts` expõe `checkingTotal` (o Saldo), `bankTotal` (todas as contas, informativo) e `investmentAccounts` (o ativo). Consumido por `DashboardPage`, `AccountsPage`, `StatementPage`, `CashFlowPage`, `AIAssistantPage` e `financialSeries.ts`; a trava anti-regressão está em `src/lib/saldo.test.ts` (que agora também falha se algum arquivo do front **gravar** `balance` ou **aplicar efeito** no saldo). O dono do número é o servidor (`domain/balances.py::saldo_das_contas_correntes`, §F1) — o plano é as telas lerem o `balance` do payload na fase C3.

> **`dre.ts`** — FALLBACK offline da DRE (o dono é `backend/app/domain/dre.py`, §F2): `buildDre(month, transactions, categories, costCenters)` monta as linhas/totais/custos por centro, classificando por `categoryKey` + nome (impostos → Deduções; investimento/rendimento → Resultado Financeiro) e reusando `contaComoReceita`/`contaComoDespesa` de `financeRules.ts`. A tela (`DREPage`) exibe o payload de `GET /api/analytics/dre` e só cai aqui quando não há payload do servidor.

> **`openingBalance.ts`** — o SALDO INICIAL como **lançamento de receita** (não é campo da conta): `lancamentoDeSaldoInicial` devolve o lançamento canônico (`income`, `paid`, `categorySource: 'system'`) e `categoriaSaldoInicial` acha a categoria de sistema pela chave `saldo-inicial`. Chamado só pelo `AppContext.registrarSaldoInicial` (ação rápida em `AccountsPage`); a definição da categoria é espelhada em `backend/app/domain/system_categories.py::garantir_categoria_saldo_inicial` (paridade travada em `src/lib/systemCategories.test.ts` + `backend/tests/test_system_categories.py`).

> **`patrimonyMovements.ts`** — MOVIMENTAÇÃO DE PATRIMÔNIO (§22): deriva o tipo do PRÓPRIO lançamento vinculado (`tipoDaMovimentacao`), lista o histórico de uma subcategoria (`historicoDaSubcategoria`) e fecha a linha "Movimentação de patrimônio do mês" do Dashboard (`movimentacaoPatrimonioDoMes`). Aporte/resgate são `transfer` (NEUTROS em receitas/despesas) e o rendimento é `income` (já entra em Receitas). O par do servidor é `backend/app/domain/patrimony_movements.py` (paridade travada em `src/lib/patrimonyMovements.test.ts` + `backend/tests/test_patrimony_movements.py`); a modal é `src/components/forms/PatrimonyMovementModal.tsx` (Investimentos e Patrimônio).

## Implementação: 🎨 Componentes — `src/components/` (57 arquivos, ~9,2 mil linhas)
> UI reutilizável: layout (`components/layout/MainLayout.tsx` = shell/roteamento), formulários, gráficos (Recharts), modais e primitivos. Par `// 🎨 [INÍCIO: COMPONENTE - <NOME>]`.

## Implementação: 🧪 Testes
| Grupo | Arquivos | Linhas | Marcador (âncora) |
| --- | --- | --- | --- |
| `backend/tests/` (pytest) | 54 | ~13,9 mil | `# 🧪 [INÍCIO: TESTE - <NOME>]` |
| `src/tests/` (auditorias) | 8 | ~770 | `// 🧪 [INÍCIO: TESTE - <NOME>]` |
| `src/**/*.test.ts(x)` (vitest) | 59 | ~6 mil | `// 🧪 [INÍCIO: TESTE - <NOME>]` |

> Destaques do backend: `test_inspecao_sistema.py` (saúde/avisos/tempo real/webhooks), `*_parity.py` (paridade de cálculo — agora também `test_dre_parity.py`, a DRE), `test_security.py`, `test_rate_limit.py`, `test_rls_integration.py` (exige Supabase).

## Implementação: 🛠️ Scripts e build
| Arquivo | Linhas | Marcador (âncora) |
| --- | --- | --- |
| `antes-do-push.mjs` | 112 | `SCRIPT - ANTES DO PUSH` |
| `diagnostico-saldo.py` | 119 | `SCRIPT - DIAGNOSTICO SALDO` |
| `generate-icons.py` | 100 | `SCRIPT - GENERATE ICONS` |
| `python-do-venv.mjs` | 38 | `SCRIPT - PYTHON DO VENV` |
| `reconciliar-saldos.py` | 82 | `SCRIPT - RECONCILIAR SALDOS` |
| `smoke-render.tsx` | 252 | `SCRIPT - SMOKE RENDER` |
| `verificar-backend.sh` | 58 | `SCRIPT - VERIFICAR BACKEND` |

---

# Anexo — Convenção de marcação (resumo executável)

1. **Formato:** `<comentário> <emoji> [INÍCIO: ÁREA - NOME]` … `<comentário> <emoji> [FIM: ÁREA - NOME]` — nomes **idênticos**.
2. **Comentário por linguagem:** `//` TS/TSX/JS · `#` Python/Shell · `/* */` CSS · `<!-- -->` HTML. Shebang: par **depois** da linha 1.
3. **Emoji × área:** 🚀 APP/BACKEND/BUILD/HTML · 💾 BANCO DE DADOS/MIGRAÇÃO · 🔄 SERVIÇO/ROTA/CONTEXTO/HOOK · ⚙️ DOMÍNIO/LIB/TIPOS · 🎨 PÁGINA/COMPONENTE/ESTILO · 🧪 TESTE/SCRIPT · 🚨 CRÍTICO · 📊 MÉTRICAS.
4. **Fase 1 (feita):** par file-level em todos os 335 arquivos de código (0 desbalanceados).
5. **Fase 2 (feita):** **1.961 blocos** marcados em **252 arquivos** (`[INÍCIO: ÁREA - NOME - SÍMBOLO]`) — ao criar um bloco novo, marque-o e atualize esta bússola.
6. **Não marcar (gerados):** `dist/`, `.smoke/`, `node_modules/`, `backend/.venv/`, `**/__pycache__/`, `.pytest_cache/`, `backend/migrations/versions/**`, `package-lock.json`, `.env*`, `*.log`.
7. **Validação depois de editar:** `npm run test:frontend` · `npm run test:backend` · `npm run build` · `node scripts/antes-do-push.mjs`.
8. **Regra de Ouro:** toda alteração de código **atualiza** o trecho correspondente deste documento (linhas `~`, âncora e assinatura).

---

Antes de começar qualquer ação me faça perguntas para se sertificar de que de fato entendeu, uma de cada vez e com 3 opções de escolha. Depois que estivermos alinhado me peça para mudo o modo para Act.





---

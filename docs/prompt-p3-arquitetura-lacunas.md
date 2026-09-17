# Prompt P3 — Lacunas de arquitetura (storage, fila/worker, auditoria, eventos, métricas, rate limit, analytics)

> **Documento de execução de OBRA GRANDE.** Diferente dos outros dois prompts, aqui há **migração de
> schema** e **infra**. Leia `docs/migracoes.md` **antes** de qualquer fase com Alembic.
>
> As âncoras do código foram **verificadas** na data da escrita. Se as linhas não baterem, procure
> pelo **NOME** da função/classe.
>
> **Contexto:** a estrutura de referência (Entrada → Segurança → Backend → Processamento →
> Persistência → Inteligência → Retorno → Novo ciclo) está ~70% materializada. Faltam **três blocos**:
> (I) processamento assíncrono, (II) inteligência no servidor, (III) operação (auditoria/métricas).
> Este prompt ataca os três, **em fases independentes** — você pode parar depois de qualquer uma.

---

## §0 — Como usar

1. Leia **§3 (decisões)** e **§4 (invariantes)**. Há **duas decisões que mudam todo o desenho**
   (9 = tecnologia da fila; 14 = analytics) — confirme-as **antes** de começar.
2. **Cada fase é independente e entregável**: F1≠F2 (F1 é pré-requisito de F2), F3…F7 soltas.
3. Ordem recomendada de valor: **F1 → F2 → F3 → F4 → F6 → F5 → F7** (§10).
4. Toda fase com migração segue o ritual de `docs/migracoes.md`: **backup → `alembic upgrade head` →
   conferência**. **Sem `--no-verify`** e **sem** alterar tabela pelo painel do Supabase.
5. As âncoras citam linhas; se o arquivo tiver mudado, use o nome.

---

## §1 — Objetivo

Fechar as lacunas estruturais identificadas, **sem quebrar** o que já funciona (o fluxo único de
escrita e a paridade de cálculos TS⇄Python são intocáveis):

- **F1/F2** — tirar a importação de dentro da requisição: arquivo → Storage → Job → fila → worker.
- **F3** — auditoria de alterações em dados financeiros.
- **F4** — eventos de domínio (envelope tipado) reaproveitando o publicador que já existe.
- **F5** — métricas/observabilidade.
- **F6** — rate limiting (hoje inexistente, declarado em `backend/README.md` L504).
- **F7** — analytics server-side **aditivo** (sem remover o que o frontend já calcula).

---

## §2 — Diagnóstico (âncoras verificadas)

### I — Processamento síncrono (a maior lacuna)

- `backend/app/routers/imports.py::_ler_pdf` (L168‑207) faz `conteudo = await file.read()` (L180) —
  o arquivo vive **só na memória**; **não há Object Storage** (nenhum `bucket`/`S3`/`boto3`).
- `ImportJob` (`backend/app/models.py` L491‑510) é o **recibo**, não um job executável: tem
  `found/imported/duplicates/ignored/errors/levels/...`, mas **não tem `status`**, nem `storagePath`,
  nem `error`, nem timestamps de execução.
- `POST /api/imports` (L80) e `POST /api/imports/pdf` (L243) fazem **ler → parsear → extrair →
  mapear → deduplicar → gravar** na **mesma requisição**.
- Sem `Queue` e sem `Worker`: `backend/requirements.txt` não tem `celery`/`rq`/`arq`/`redis`.
- Consequência visível: o cliente subiu o teto para `TIMEOUT_LOTE_MS = 300_000`
  (`src/services/api.ts` L42) e o próprio projeto documenta os bloqueios em
  `docs/plano-escala-importacao.md` §3 (lote inteiro num POST; dedup produto; `parear_workspace`
  no workspace inteiro).

### II — Inteligência no cliente

- Motor financeiro: `src/lib/financeRules.ts` ⇄ `backend/app/domain/finance_rules.py` — o Python só
  expõe `totais()`; **as agregações rodam no React** (`financialSeries.ts`, `dre.ts`,
  `reportSections.ts`, `installments.ts`, `creditCardStatements.ts`, `patrimony.ts`).
- No servidor só existe `admin.dashboard_summary` (`backend/app/routers/admin.py` L890) — receita/
  despesa/saldo, **sem quebra por categoria/dia**.
- **Não há cache server-side** (Redis ou similar). O cache existente é **do navegador**
  (`src/services/collection.ts`: memória + espelho `localStorage` + fila de escritas).

### III — Operação

- **Logs**: ✅ `backend/app/logs.py` (redação de credenciais, inclusive no traceback).
- **Auditoria**: ❌ não existe tabela/trilha de auditoria. `domain/provenance.py` guarda **origem**
  (`source`, `userEdited`, `originalDescription`) — não é "quem alterou o quê, quando".
- **Métricas**: ❌ nenhum `prometheus`/`sentry`/`otel`.
- **Eventos**: existe apenas o aviso `data.changed` + `resources` no WebSocket
  (`backend/app/services/realtime.py`, `publicar`), publicado pelo middleware
  `avisar_tempo_real` (`backend/app/main.py` L145‑168) — **não** é um evento de domínio com payload.
- **Rate limit**: ❌ ausente (`backend/README.md` L504).

---

## §3 — Decisões (padrão definido; confirme ou troque antes da fase)

> Numeração **contínua** entre os três documentos: as decisões **1–4** estão em
> `docs/prompt-p1-correcao-motor-calculos.md` e as **5–7** em `docs/prompt-p2-correcao-graficos-categorias.md`.

| # | Ponto | **DECISÃO (padrão)** | Se trocar, o que muda |
|---|---|---|---|
| 8 | Object Storage | **(8A) Supabase Storage** (já é o provedor; bucket privado, acesso só pelo servidor com service role) | (8B) S3/R2 (payload/credencial novos); (8C) não guardar arquivo (perde reprocessar) |
| 9 | Fila + Worker | **(9A) tabela no Postgres + worker no mesmo processo** (loop no `lifespan`), `FOR UPDATE SKIP LOCKED` | (9B) Redis + worker separado no Render; (9C) Celery/RQ — exige infra paga |
| 10 | UX da importação | **(10A) lotes pequenos síncronos; grandes assíncronos** com tela de status | (10B) tudo assíncrono (piora o caso pequeno) |
| 11 | Auditoria | **(11B) só metadados** (quem/quando/o quê/recurso/id) — sem diff completo | (11A) diff antes/depois (mais storage e LGPD) |
| 11b | Retenção da auditoria | **(11b) 180 dias** (job de limpeza opcional) | definir outro prazo / manter para sempre |
| 12 | Eventos de domínio | **(12A) ESTENDER o `data.changed` atual** com `type`/`action` (compatível com o frontend) | (12B) canal novo (o frontend teria de migrar) |
| 13 | Métricas | **(13A) Sentry** (erros + performance) — menor esforço | (13B) Prometheus/OTel; (13C) só logs estruturados |
| 14 | Analytics server-side | **(14B) endpoints de agregação ADITIVOS** (o frontend continua calculando) | (14A) não migrar nada; (14C) migrar de vez (risco alto: hoje há paridade provada) |

> **Decisões que mudam o desenho inteiro:** **9** (é a espinha da F1) e **14** (define se a F7
> acontece). Se você não puder contratar infra paga, **9A é obrigatória** — funciona no plano
> gratuito do Render (1 instância, worker na mesma aplicação).

---

## §4 — Invariantes (não podem quebrar)

1. **Fluxo único de escrita**: toda criação/alteração de lançamento passa por
   `backend/app/domain/lancamentos.py`. O worker **usa o mesmo caminho** — nada de SQL solto.
2. **Saldo**: somente `domain/balances.py::apply_effect`/`adjust_account`. Compra de cartão continua
   **sem** mover conta (§D2).
3. **Classificação**: `financeRules.ts` ⇄ `finance_rules.py` seguem sendo a única definição. A F7
   **reusa** `finance_rules.totais` (ou `e_previsto`), nunca reimplementa regra.
4. **Idempotência**: rodar o worker duas vezes **não** duplica lançamento (o dedup por `externalId`
   já garante isso — mantenha).
5. **Autorização**: o worker roda em contexto **de servidor**; ao criar lançamentos, propague
   `workspaceId` e o dono — **nunca** confie em payload do cliente para isso.
6. **RLS**: **toda tabela nova** precisa de RLS + policy, no padrão de
   `backend/migrations/versions/25ca75bea7cd_rls_por_dono.py`. Sem isso, a tabela fica exposta à
   chave pública (já aconteceu neste projeto — ver `docs/migracoes.md`).
7. **Sem dependência nova no frontend** para a F1/F2 (o frontend só ganha *polling*).
8. **Testes verdes** a cada fase: `npm run test:backend`, `npm run test:frontend`, `npm run verify`.

---

## §5 — Fases

### F1 — Storage + Job executável + fila/worker (lacuna I)

**Objetivo:** o arquivo deixa de viver só na memória; o lote vira uma unidade de trabalho com estado.

**1.1 Configuração** (`backend/app/config.py`, `backend/.env.example`):
- `SUPABASE_STORAGE_BUCKET` (default `imports`), `SUPABASE_SERVICE_ROLE_KEY`
  (server-side, **nunca** no frontend), `IMPORT_WORKER_ENABLED` (default `true`),
  `IMPORT_WORKER_INTERVAL_MS`.
- Em produção, `validate_runtime_settings` passa a **exigir** as duas primeiras quando a feature
  estiver ligada.

**1.2 Modelo** (`backend/app/models.py` + migração Alembic):
- Estender `ImportJob` com: `status` (`pending|processing|completed|failed|partial`),
  `storagePath`, `error`, `startedAt`, `finishedAt`, `attempts`.
- Nova tabela `importQueue` (ou reusar `importJobs` com `status`; **preferir** `importQueue` para não
  misturar recibo com fila): `id`, `jobId`, `workspaceId`, `priority`, `status`, `availableAt`,
  `lockedBy`, `lockedAt`, `createdAt`.
- **RLS + policy** nas tabelas novas (§4.6).

**1.3 Serviço de Storage** (novo `backend/app/services/storage.py`):
- `salvar_arquivo(conteudo: bytes, *, workspace_id, job_id, filename) -> str` → caminho
  `imports/<workspaceId>/<YYYY>/<MM>/<jobId>.<ext>`;
- `baixar_arquivo(path) -> bytes`; `remover_arquivo(path)`.
- Usa a API REST do Storage do Supabase via `httpx` (já é dependência) — **sem SDK novo**.

**1.4 Endpoint** (`backend/app/routers/imports.py`):
- `POST /api/imports/upload` (multipart): valida destino (`accountId`/`cardId`), tamanho e formato;
  grava o arquivo no Storage; cria `ImportJob` (`status="pending"`) + linha na fila; devolve
  `{ jobId, status: "pending" }` **imediatamente**.
- O parse/extração/ingestão sai da requisição e passa para o worker.

**1.5 Worker** (novo `backend/app/services/import_worker.py`):
- Loop iniciado no `lifespan` (`main.py` L76‑96) quando `IMPORT_WORKER_ENABLED`.
- Pega **uma** linha: `SELECT ... FOR UPDATE SKIP LOCKED LIMIT 1`
  (`SKIP LOCKED` só no Postgres; no SQLite dos testes, degrade para `LIMIT 1`).
- Marca `processing`, baixa o arquivo, roda o pipeline existente
  (`parsers` → `ingest.ingerir_lote`) **dentro de uma transação**, marca `completed`/`failed`
  com `error` e `attempts`. Falha → `availableAt` no futuro (backoff).
- **Reusa** `ingerir_lote`/`lancamentos.criar` — nenhuma regra nova (§4.1).

**1.6 Endpoint de status**: `GET /api/imports/{jobId}/status` →
`{ status, found, imported, duplicates, ignored, errors, error }` (mesma autorização de dono/
workspace).

**Aceite:**
- `POST /api/imports/upload` responde em **< 2 s** independentemente do tamanho;
- o job aparece `pending` → `processing` → `completed` e o `ImportJob`/lançamentos batem com o
  resultado síncrono atual (mesmo arquivo, mesmos números);
- matar o processo no meio **não** perde o job (ele volta para `pending` por `availableAt`);
- rodar o worker duas vezes **não** duplica lançamento.

---

### F2 — UX da importação assíncrona (decisão 10A)

**Objetivo:** lotes pequenos continuam instantâneos; lotes grandes vão para a fila **sem** travar a tela.

**2.1 Cliente** (`src/services/imports.ts`, `src/components/import/ImportFileModal.tsx`):
- Manter o caminho atual (síncrono) para **lotes/arquivos pequenos** (limite configurável, sugestão:
  produto `linhas × histórico` abaixo de `ORCAMENTO_DE_INGESTAO`, já existe em `docs/plano-escala-importacao.md`).
- Acima do limite: enviar para `POST /api/imports/upload` e ir para um estado **"Processando"** com
  o `jobId`.
- *Polling* de `GET /api/imports/{jobId}/status` (2 s, com backoff). No `completed`, recarregar as
  coleções (o WebSocket `data.changed` já cobre, mas não custa chamar `refreshAfterSync`).

**2.2 Tela/estado:**
- Barra/estado no `ImportFileModal` e uma linha em `ImportPage`/Histórico mostrando `status`.
- Em `failed`: mostrar `error` e permitir **reenviar** (novo job, mesmo arquivo no Storage).

**2.3 Contrato do harness de teste:** o smoke (`npm run smoke`) precisa continuar passando sem
backend; o estado "Processando" tem de renderizar com `jobId` mockado.

**Aceite:**
- importar um arquivo grande **não** mantém a requisição aberta;
- o usuário vê o progresso e, ao final, os mesmos lançamentos do caminho antigo;
- `TIMEOUT_LOTE_MS` pode ser **reduzido** de volta (o teto deixa de ser usado no caminho assíncrono).

---

### F3 — Auditoria (decisão 11B)

**Objetivo:** registrar **quem alterou o quê** em dados financeiros, sem diff completo.

**3.1 Modelo** (migração Alembic + RLS):
`auditLog`: `id`, `userId`, `workspaceId`, `resource` (nome do recurso/rota), `action`
(`create|update|delete|replace`), `targetId`, `at` (ISO com hora), `source` (ex.: `POST /api/transactions`),
`result` (`ok|error`). Índices por `workspaceId, at`.

**3.2 Ponto único de coleta:** o middleware `avisar_tempo_real` (`backend/app/main.py` L145‑168)
**já** intercepta toda escrita bem-sucedida e conhece `request.state.user_id` e
`recursos_do_caminho(path)`. Criar um serviço `backend/app/services/audit.py` com
`registrar(request, resposta)` e chamá-lo **no mesmo middleware**, logo após o `publicar`.

- **Não** gravar leitura (GET).
- **Não** gravar dado financeiro sensível (11B) — só metadados.
- Falha ao auditar **não** pode derrubar a requisição (log + segue).

**3.3 Consulta:** `GET /api/audit?workspaceId=&from=&to=&resource=` (dono/workspace) — e, se quiser
UI, uma aba em `SettingsPage`.

**3.4 Retenção (11b):** rotina de limpeza (no worker ou no boot) apagando `at < now - 180d`.

**Aceite:**
- criar/editar/excluir lançamento gera **1** linha de auditoria com usuário, recurso, ação e id;
- um GET **não** gera linha;
- a auditoria **não** guarda valores/descrições (metadados apenas);
- teste cobre sucesso e falha (a falha não afeta a resposta original).

---

### F4 — Eventos de domínio (decisão 12A)

**Objetivo:** o aviso atual vira um **envelope tipado**, sem quebrar o frontend.

**4.1 Serviço** (`backend/app/services/realtime.py`):
- Estender `publicar(...)` para aceitar `event_type` e `action`, mantendo `resources`:
  ```json
  {"type": "data.changed", "event": "transaction.created", "action": "create",
   "resources": ["transactions", "accounts"], "source": "POST /api/transactions"}
  ```
- **Compatível:** o frontend atual testa `type === "data.changed"` (`src/services/realtime.ts`) e
  ignora campos extras. Nada quebra.

**4.2 Mapa** (opcional, fase 2 desta fase): derivar `event` de `RECURSOS_POR_PREFIXO` +
`METODOS_DE_ESCRITA` no middleware — **sem** espalhar `publicar` pelos routers.

**Aceite:**
- o envelope ganha `event`/`action` sem alterar `type`/`resources`;
- o frontend **antigo** continua recarregando as coleções (teste do smoke + teste de `realtime.ts`);
- ao menos `transaction.created` e `statement.paid` aparecem com o nome correto.

---

### F5 — Métricas/observabilidade (decisão 13A)

**Objetivo:** enxergar erros e lentidão em produção.

**5.1 Sentry (backend):**
- `SENTRY_DSN` em `config.py`/`.env.example`; init **condicional** em `main.py` (sem DSN = sem
  Sentry, e **não** derruba o boot).
- Integrar com `@app.exception_handler(Exception)` (`main.py` L171‑187): enviar o evento **antes** de
  responder — mantendo a redação de segredos de `logs.py` (`before_send` que passa por
  `sem_segredo`; **nunca** mandar conninfo/JWT).
- `traces_sample_rate` baixo (ex.: 0.1) para não estourar a cota.

**5.2 Sentry (frontend):** opcional; se fizer, `VITE_SENTRY_DSN` + `src/main.tsx`.

**5.3 Alternativa (13C) se não quiser serviço externo:** logs **estruturados** em JSON
(`logs.py`), com `request_id`, `user_id` (hash/pseudônimo), `route`, `status`, `duration_ms` — mais o
`/api/health` já existente.

**Aceite:**
- sem `SENTRY_DSN`, o boot continua normal (teste);
- um erro 500 de teste chega ao Sentry **sem** vazar credencial.

---

### F6 — Rate limiting (lacuna III)

**Objetivo:** fechar o que `backend/README.md` L504 declara como pendência.

**6.1 Middleware** (novo `backend/app/services/rate_limit.py` + registro em `main.py`):
- Chave: `user_id` (quando autenticado) ou IP; janela deslizante **em memória** (1 instância hoje).
- Limites sugeridos: `/api/imports*` mais restrito (ex.: 10/min), escritas gerais (ex.: 120/min),
  leituras mais folgadas (ex.: 600/min).
- Resposta `429` com `Retry-After`; o frontend já trata 429 como **temporário** (retry) —
  `src/services/api.ts`/`retry.ts`.
- **Isentar** `/api/health` e `/api/ws`.
- Se um dia houver mais de uma instância, o mesmo módulo troca o backend para Redis (dec. 9B) **sem
  mudar chamadores**.

**6.2 Limite de payload:** `MAX_IMPORT_BYTES` (ex.: 25 MB) validado **antes** de ler o arquivo
inteiro no endpoint de upload (F1).

**Aceite:**
- estourar o limite devolve 429 com `Retry-After`;
- a suíte de testes (que dispara muitas requisições) **não** sofre 429 — isolar o limitador nos testes
  ou configurar limite alto em `APP_ENV=test`.

---

### F7 — Analytics server-side aditivo (decisão 14B)

**Objetivo:** o servidor passa a **responder** agregações, sem tirar o cálculo do frontend.

**7.1 Endpoints** (novo `backend/app/routers/analytics.py`, prefixo `/api/analytics`):
- `GET /api/analytics/monthly?workspaceId&months=6` → `[{ month, income, expense, net }]` usando
  `finance_rules.totais` **por mês** (mesma regra do `dashboard_summary`).
- `GET /api/analytics/by-category?workspaceId&type&from&to` → composição por categoria pelo contrato
  (`conta_como_receita`/`conta_como_despesa`).
- `GET /api/analytics/previsto?workspaceId&month` → `e_previsto` (mesma definição do frontend).
- Autorização idêntica às demais rotas (dono/workspace).

**7.2 Paridade provada:** cada endpoint ganha **teste de paridade** no padrão de
`backend/tests/test_calculos_parity.py` — um vetor gerado a partir da regra TS confere o número
devolvido pela API. **Sem paridade, não entra.**

**7.3 Frontend:** **nenhuma obrigação** de trocar agora. Quando quiser (fase futura), cada tela
pode passar a consumir o endpoint — o `docs/plano-calculos-fonte-unica.md` continua sendo o contrato.

**Aceite:**
- os 3 endpoints respondem com os mesmos números de `monthTotals`/`totalByCategory`/`expectedTotals`
  para o mesmo conjunto (paridade);
- nenhum código do frontend é removido nesta fase;
- `admin.dashboard_summary` **não** é alterado (fora do escopo).

---

## §6 — Migração (Alembic + RLS + rollback)

Aplica-se às fases **F1** (ImportJob/`importQueue`), **F3** (`auditLog`) e, se houver, índices da F7.

**Ordem obrigatória (ver `docs/migracoes.md`):**

1. **Backup** no painel do Supabase (Database → Backups) ou `pg_dump` da conexão direta.
2. Confirmar estado atual:
   ```powershell
   cd backend
   .venv\Scripts\python.exe -m alembic current
   .venv\Scripts\python.exe -m alembic heads      # uma única linha em `heads`
   ```
3. Gerar a revisão **com nome legível** (padrão das revisões existentes):
   ```powershell
   .venv\Scripts\python.exe -m alembic revision --autogenerate -m "fila_de_importacao_e_status"
   .venv\Scripts\python.exe -m alembic revision --autogenerate -m "log_de_auditoria"
   ```
4. **Revisar o arquivo gerado à mão** antes de aplicar:
   - colunas novas em `importJobs` são **nullable** ou têm `server_default` (tabela já tem dados);
   - **RLS + policy** das tabelas novas incluídos na MESMA revisão (copiar o padrão de
     `25ca75bea7cd_rls_por_dono.py`);
   - nenhum `drop` inesperado (o autogenerate às vezes propõe).
5. Aplicar **fora** do horário de pico e conferir:
   ```powershell
   .venv\Scripts\python.exe -m alembic upgrade head
   .venv\Scripts\python.exe -m alembic current
   ```
6. **Rollback** (se algo der errado): `alembic downgrade -1` — e só depois restaurar o backup, se
   necessário. O `downgrade` precisa ser escrito/validado na mesma revisão.

**Regra que já causou incidente neste projeto:** `create_all` **não** altera tabela existente em
Postgres; em produção o boot **não** cria mais nada. Sem `upgrade head`, as colunas novas não
existem e as consultas respondem 500 (o boot registra `SCHEMA ATRASADO`).

---

## §7 — Comandos de validação

```powershell
npm run test:backend
npm run test:frontend
npm run verify
backend\.venv\Scripts\python.exe -m alembic -c backend/alembic.ini check    # sem drift
```

> `IMPORT_WORKER_ENABLED=false` nos testes que não exercitam a fila (evita worker competindo com o
> `TestClient`). Use um único teste de integração da fila, com o worker ligado e drenado
> explicitamente.

---

## §8 — Checklist

- [ ] F1 Storage (`services/storage.py`) + `ImportJob.status` + `importQueue` + worker no `lifespan`
- [ ] F1 endpoint `POST /api/imports/upload` + `GET /api/imports/{jobId}/status`
- [ ] F1 worker reusa `ingerir_lote`/`lancamentos` (nenhuma regra nova) e é idempotente
- [ ] F2 frontend: caminho síncrono (pequeno) + caminho assíncrono com status/polling
- [ ] F3 `auditLog` + coleta pelo middleware existente + `GET /api/audit` + retenção
- [ ] F4 envelope de evento com `event`/`action` (compatível)
- [ ] F5 Sentry condicional (ou logs estruturados) + redação de segredos
- [ ] F6 rate limit + `Retry-After` + limite de payload
- [ ] F7 `/api/analytics/*` aditivo + testes de paridade
- [ ] Migrações aplicadas com RLS nas tabelas novas; `alembic check` sem drift
- [ ] Suítes verdes a cada fase

---

## §9 — Riscos

| Risco | Mitigação |
|---|---|
| Worker no mesmo processo consumir CPU e derrubar a API | Processar **1 job** por vez com `sleep` entre ciclos; `IMPORT_WORKER_ENABLED` desligável; no Render, subir `plan` ou migrar para worker separado depois (9B) |
| `SKIP LOCKED` não existir no SQLite (testes) | Adaptar por dialeto (`db.bind.dialect.name`); no teste, drenar a fila manualmente |
| Job travado em `processing` (processo morto) | `lockedAt` + timeout: o worker retoma jobs `processing` mais velhos que X minutos |
| Migração com tabela já populada | Colunas novas nullable/`server_default`; revisar o gerado à mão |
| RLS esquecido na tabela nova | Checklist da §6.4 + teste que confere `relrowsecurity` (padrão já existente no projeto) |
| Auditoria virar mina de dados | 11B (só metadados) + retenção de 180 dias |
| Rate limit quebrar testes/smoke | Limite alto em `APP_ENV=test`/`test` e isenção de `/api/health` |
| Sentry vazar credencial (conninfo/JWT) | `before_send` obrigatório passando por `logs.sem_segredo` |
| Analytics server-side divergir do frontend | F7 é **aditiva** e só entra com **teste de paridade** (7.2) |

---

## §10 — Ordem recomendada (e o que pode ficar de fora)

| Ordem | Fase | Ganho | Risco | Depende de |
|---|---|---|---|---|
| 1º | **F1 + F2** | Importação deixa de travar a requisição (destrava `plano-escala-importacao`) | Alto (migração + infra) | — |
| 2º | **F3** | Auditoria (conformidade e suporte) | Baixo | — |
| 3º | **F4** | Eventos de domínio (base para tudo que é reativo) | Baixo | — |
| 4º | **F6** | Rate limit (fecha pendência declarada) | Baixo | — |
| 5º | **F5** | Métricas (operar com visibilidade) | Baixo | — |
| 6º | **F7** | Analytics no servidor (aditivo) | Médio | — |

**Pode ficar de fora sem prejuízo:** F7 (o frontend já calcula com paridade provada) e o Sentry de
frontend (F5.2). **Não pular:** a **RLS** das tabelas novas (§4.6) — pular isso já causou exposição
de dados neste projeto.

<!-- FIM -->





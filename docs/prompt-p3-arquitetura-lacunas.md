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

> **✅ CONCLUÍDO.** **F1–F7 estão feitas** e as duas migrações **já foram aplicadas no banco real**.
> Commits de referência: `cfa648b`, `c7eec9e`, `1e036fe`, `f75aed3` (F1–F4) e `d037e85`, `efe1632`
> (F5–F7 + os 2 itens de F2). O **§11 — Registro de execução** guarda o histórico: as **adaptações**
> (§11.4), as **decisões** (§11.5), o **aceite** (§11.6) e as **armadilhas do ambiente** (§11.7) —
> **leia §11.7 e `docs/execucao-testes.md` antes de rodar as suítes** (o ambiente corta comandos em
> ~30 s).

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

- [x] F1 Storage (`services/storage.py`) + `ImportJob.status` + `importQueue` + worker no `lifespan` — commit `cfa648b`
- [x] F1 endpoint `POST /api/imports/upload` + `GET /api/imports/{jobId}/status` — commit `cfa648b`
- [x] F1 worker reusa `ingerir_lote`/`lancamentos` (nenhuma regra nova) e é idempotente — commit `cfa648b`
- [x] F2 frontend: caminho síncrono (pequeno) + caminho assíncrono com status/polling — commit `c7eec9e`; os **2 itens de aceite** (teto do síncrono e smoke do estado "Processando") fechados no commit `efe1632`
- [x] F3 `auditLog` + coleta pelo middleware existente + `GET /api/audit` + retenção — commit `1e036fe`
- [x] F4 envelope de evento com `event`/`action` (compatível) — commit `f75aed3`
- [x] F5 logs estruturados em JSON + Sentry condicional ao `SENTRY_DSN` + redação de segredos — commit `d037e85`
- [x] F6 rate limit (`429` + `Retry-After`) — commit `d037e85` (o **limite de payload** já entrara no F1)
- [x] F7 `/api/analytics/*` aditivo + testes de paridade — commit `d037e85`
- [x] Migrações aplicadas com RLS nas tabelas novas; `alembic check` sem drift — `c4e6f8a0b2d3` e `d5f7a9b1c3e5`
- [x] Suítes verdes a cada fase (backend, frontend e o hook de pre-push)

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

---

## §11 — Registro de execução (o que foi feito e o que falta)

> **Executado em 17/09/2026 (F1–F4) e concluído em 18/09/2026 (F5–F7 + F2).** Tudo está em `main`,
> com as **duas migrações já aplicadas no banco real**.
>
> ℹ️ **F1–F7 concluídas.** Este §11 fica como **registro** do que foi feito e das decisões. Antes de
> tocar o código, leia **§11.4** (adaptações) e **§11.5** (decisões).

### 11.1 Commits em `main`

| Commit | Fase | O que entregou |
|---|---|---|
| `cfa648b` | F1 | `services/storage.py` (httpx, sem SDK novo) · `services/import_worker.py` (loop no `lifespan`, `FOR UPDATE SKIP LOCKED` degradando para `LIMIT 1` no SQLite, backoff, retomada de lock órfão) · `POST /api/imports/upload` (202) · `GET /api/imports/{jobId}/status` · `importQueue` + campos executáveis em `importJobs` · `MAX_IMPORT_BYTES`/`IMPORT_WORKER_*` · `ingerir_lote(job_id=…)` |
| `c7eec9e` | F2 | `lib/importWindow.deveUsarFilaAssincrona` · `lib/importStatus.ts` · `services/imports.uploadImportRequest`/`aguardarImportacao` · `AppContext.importarLoteAssincrono` · estado "Processando" no `ImportFileModal` · selo de estado no Histórico |
| `1e036fe` | F3 | `services/audit.py` (coleta no middleware, só metadados, retenção de 180 dias com poda no boot) · `routers/audit.py` (`GET /api/audit`) · modelo `auditLog` |
| `f75aed3` | F4 | `realtime.evento_do_caminho` + `event`/`action` no envelope · `ehMudancaDeDados` no frontend |
| `d037e85` | F5+F6+F7 | `services/rate_limit.py` (janela deslizante, `429` + `Retry-After`, `/api/health` e `/api/ws` isentos) · logs JSON no `logs.py` + `services/observability.py` (Sentry condicional ao `SENTRY_DSN`, `before_send` redigindo segredos) · `routers/analytics.py` (`/api/analytics/monthly|by-category|previsto`, aditivo) · `RATE_LIMIT_*`/`SENTRY_*` no `config.py` e `.env.example` · `sentry-sdk` no `requirements.txt` |
| `efe1632` | F2 (2 itens) | `StatusDoLote.tsx` (componente apresentacional do estado do lote) · guarda "Processando" no smoke com `jobId` mockado · comentário do porquê de `TIMEOUT_LOTE_MS = 300 s` em `api.ts` |

### 11.2 Migrações (aplicadas e conferidas no banco real)

| Revisão | O que criou | Conferência |
|---|---|---|
| `c4e6f8a0b2d3` | colunas executáveis em `importJobs` + `importQueue` (RLS por workspace) | `alembic current` = head · `alembic check` = *No new upgrade operations detected* · 5 testes de RLS de integração verdes |
| `d5f7a9b1c3e5` | `auditLog` (RLS por workspace) | idem |

As duas são **aditivas** (nenhum `drop`). Em banco novo: `alembic upgrade head` (ver `docs/migracoes.md`).

### 11.3 Testes acrescentados

| Arquivo | Testes | Cobre |
|---|---|---|
| `backend/tests/test_import_queue.py` | 9 | Storage, upload (202 sem processar), limite de payload, destino, 503, worker fechando o recibo, não-duplicação e falha com backoff |
| `src/lib/importStatus.test.ts` + `importWindow.test.ts` + `services/imports.test.ts` | 15 | rótulos do estado, decisão fila × síncrono, multipart do upload e o acompanhamento por polling |
| `backend/tests/test_audit.py` | 11 | autor/recurso/ação/id, GET não audita, só metadados, falha da trilha não afeta a resposta, `error`, retenção, consulta/filtro |
| `backend/tests/test_realtime.py` + `src/services/realtime.test.ts` | 12 | envelope com/sem evento, escrita real com evento, derivação e rotas sem evento; compatibilidade do envelope e assinatura por recurso |
| `backend/tests/test_rate_limit.py` | 8 | estouro → `429` + `Retry-After`, grupo de importação mais restrito, rejeição não estende a janela, isenções, classificação e chave pseudônima |
| `backend/tests/test_observability.py` | 12 | boot sem DSN, DSN sem pacote, `before_send` redigindo credenciais, captura no 500, logs JSON e pseudonimização |
| `backend/tests/test_analytics.py` | 10 | paridade de `/monthly`, `/by-category`, `/previsto`, autorização de workspace e âncora do mês |

Estado (18/09/2026): **backend 602 testes** (597 passam + **5 skips** = integração com Postgres) · **frontend 46 arquivos / 369 testes** · build e smoke verdes (`EXIT=0`).

### 11.4 Adaptações feitas (divergências do texto original — LEIA antes de codar)

1. **F1.5 — NÃO existe parser server-side de OFX/CSV/Excel.** O item pedia "roda o pipeline existente (`parsers` → `ingest.ingerir_lote`)", mas a COLETA desses formatos é do **cliente** (`src/lib/ofx.ts`, `src/lib/csv.ts`, `read-excel-file`) e o parsing server-side é pendência declarada no `backend/README.md` ("Fase 5"). Portanto: `POST /api/imports/upload` recebe o **arquivo ORIGINAL** (guardado no bucket, para reprocessar/auditar) **+ os itens já coletados**; o worker baixa o payload e roda `ingest.ingerir_lote` — o FLUXO único, sem regra nova.
2. **`importQueue` tem duas colunas a mais que o desenho**: `userId` (invariante §4.5 — o worker propaga o DONO ao criar lançamento) e `attempts` (o backoff precisa do número de tentativas antes de o recibo existir). O caminho do arquivo original viaja DENTRO do payload, em vez de virar coluna.
3. **O recibo (`ImportJob`) só nasce no FIM**, criado pelo próprio FLUXO com o **id reservado** no upload; `GET /{jobId}/status` cai na linha da **fila** enquanto ele não existe. Isso evitou mexer em `ingerir_candidatos`.
4. **F3 — a trilha lê `id`/`workspaceId` da RESPOSTA.** O middleware roda depois da rota, então o corpo do PEDIDO não está disponível (e não se lê payload por decisão, §4.5). O corpo da resposta é bufferizado **só em escrita bem-sucedida** (teto de 64 KB) e nada dele é guardado além de `id`/`jobId`/`workspaceId`.
5. **F3 — falha ANÔNIMA não entra na trilha** (só falha de usuário autenticado vira `result=error`): evita crescimento da tabela por tentativa anônima em massa.
6. **F4 — o nome do evento é derivado do CAMINHO + MÉTODO** (`realtime.evento_do_caminho`): genérico `<recursoSingular>.<created|updated|deleted>`, com tabela de exceções (`statement.paid`, `transaction.reconciled`) e rotas de prévia (`/api/imports/pdf*`) sem evento.
7. **Vocabulário de ação em um lugar só**: `METODOS_DE_ESCRITA` e `ACOES_POR_METODO` vivem em `services/realtime.py`; `services/audit.py` importa de lá.
8. **`auditLog` NÃO está em `registry.RESOURCES`** (sem CRUD genérico): a trilha não pode ser forjada pela API, e o `/api/health` continua respondendo `resources: 30`.
9. **`services/audit.py` importa de `services/realtime.py`** (o vocabulário de escrita). Não há ciclo: `realtime` não importa `audit`.
10. **F5, F6 e F7 saíram em UM commit backend (`d037e85`)** e o F2 em outro (`efe1632`). Motivo: as três fases backend tocam os MESMOS arquivos de fiação (`main.py`, `config.py`, `.env.example`) — partir o `main.py` em commits intermediários criaria estados que não importam/passam. O frontend não compartilha arquivo nenhum com o backend.
11. **`sentry-sdk` entrou no `requirements.txt` como dependência OPCIONAL em execução**: a integração (`services/observability.py`) é defensiva — sem o pacote (ou sem `SENTRY_DSN`) o boot segue normal e os logs JSON continuam. Os testes usam um `sentry_sdk` falso, sem rede.

### 11.5 Decisões fechadas (critério: **padrão de mercado**)

| Fase | Decisão |
|---|---|
| **F6** | Rate limit **em memória** (uma instância; a decisão 9B fica para quando houver mais de uma), chave = `user_id` autenticado ou IP, janela deslizante. **Limites: `/api/imports*` 10/min · escritas (POST/PUT/PATCH/DELETE) 120/min · leituras 600/min.** Resposta `429` com `Retry-After`; **isentos** `/api/health` e `/api/ws`; em `APP_ENV=test`/`test` o limite é alto (a suíte dispara muitas requisições). O **limite de payload** (`MAX_IMPORT_BYTES`, 25 MB → 413) **já está feito** no F1 |
| **F5** | **Os dois**: (a) **logs estruturados em JSON** sempre ligados no `logs.py` (com `request_id`, `user_id` pseudônimo, rota, status, `duration_ms`) — base sem dependência nova; (b) **Sentry condicional ao `SENTRY_DSN`** — `before_send` passando por `logs.sem_segredo`, `traces_sample_rate` baixo, e **sem DSN fica desligado sem derrubar o boot**. O **frontend** (F5.2) fica de fora |
| **F7** | **Aditivo (14B)**: `GET /api/analytics/monthly`, `/by-category`, `/previsto`, reusando `finance_rules.totais`/`e_previsto`, **cada um com teste de paridade** no padrão de `test_calculos_parity.py`. O frontend **não** muda e `admin.dashboard_summary` **não** é tocado |
| **F2 (2 itens abertos)** | **FECHADOS em `efe1632`.** `TIMEOUT_LOTE_MS` **continua 300 s**: ele serve só ao caminho SÍNCRONO, e o orçamento de 6 milhões (que decide síncrono × fila) é o que corresponde aos 300 s medidos — reduzir sem baixar o limiar criaria uma faixa de lotes que estoura o teto. O porquê ficou **registrado em comentário** em `src/services/api.ts`. O estado "Processando" passou a ser coberto no smoke com `jobId` mockado (`StatusDoLote.tsx` + guarda no `scripts/smoke-render.tsx`, §2.3) |

### 11.6 Ordem recomendada e o aceite (CONCLUÍDO)

Ordem seguida: **F6 → F5 → F7 → F2**, validando com §7 + o hook de pre-push. O aceite de cada item:

**F6 — 6.1** · `services/rate_limit.py` + middleware em `main.py`; chave `user_id`/IP; janela deslizante; `429` + `Retry-After`; `/api/health` e `/api/ws` isentos; suíte desliga com `RATE_LIMIT_ENABLED=false`.
**Aceite:** ✅ estourar devolve `429` com `Retry-After`; ✅ a suíte não sofre `429`.

**F5 — 5.1 + 5.3** · `SENTRY_DSN`/`SENTRY_TRACES_SAMPLE_RATE` em `config.py`/`.env.example` (chave não versionada); init condicional no `lifespan`; `capturar_excecao` no `@app.exception_handler(Exception)`; `before_send` → `logs.sem_segredo`; logs JSON no `logs.py`.
**Aceite:** ✅ sem DSN o boot é normal (teste); ✅ um 500 de teste chega ao Sentry sem vazar credencial.

**F7 — 7.1 + 7.2** · `routers/analytics.py` (prefixo `/api/analytics`), autorização idêntica às demais rotas, reusando `finance_rules`.
**Aceite:** ✅ os 3 endpoints devolvem os mesmos números de `monthTotals`/`totalByCategory`/`expectedTotals` (paridade); ✅ nenhum código do frontend foi removido; ✅ `admin.dashboard_summary` não mudou.

**F2 (2 itens)** · ✅ comentário do teto em `src/services/api.ts`; ✅ smoke renderiza "Processando" com `jobId` mockado.

### 11.7 Como validar (o mesmo do §7)

```powershell
npm run test:backend
npm run test:frontend
npm run verify
backend\.venv\Scripts\python.exe -m alembic -c backend/alembic.ini check   # sem drift
$env:RUN_DB_TESTS='1'; npm run test:backend    # RLS contra o Postgres real
```

**Armadilhas do ambiente (já custaram tempo nesta execução):**
- No Windows, redirecione a saída de `npm`/`pytest` com `cmd /c "… > arquivo 2>&1"`: o PowerShell transforma o `stderr` de processo nativo em `NativeCommandError` e **falseia** o código de saída (um `exit 1` que não é falha).
- A suíte completa passa de 30 s e o ambiente **corta o comando**: inicie destacado com `Start-Process -WindowStyle Hidden` gravando o resultado **e o código de saída** (`&& echo EXIT=0 >> saida.out || echo EXIT=1 >> saida.out`) e consulte o arquivo em chamadas seguintes. `Start-Job` **não** serve (morre com a sessão). O passo a passo completo está em **`docs/execucao-testes.md`**.
- `alembic current`/`check` **conectam no banco real** (a URL vem do `backend/.env`) e `check` só compara: aplicar migração **exige backup** (§6 e `docs/migracoes.md`).

### 11.8 Lacunas de teste conhecidas (buracos, não falhas)

1. **O loop do worker** (`executar_worker`) não é exercitado — os testes chamam `processar_item` direto (de propósito: o worker do `lifespan` fica desligado na suíte).
2. ~~O estado "Processando" não era exercitado no smoke~~ — **resolvido em `efe1632`**: a faixa virou o componente `StatusDoLote` e o smoke a renderiza com `jobId` mockado.
3. **A retomada de lock órfão** (`lockedAt` vencido) não tem teste dedicado.
4. ~~O rate limit ainda não existe~~ — **resolvido em `d037e85`**: `services/rate_limit.py` + middleware (`test_rate_limit.py`).

<!-- FIM -->






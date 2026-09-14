# Backend FinControl (FastAPI + Supabase)

Backend Python do FinControl. O frontend React continua sendo a SPA em `../src`, mas
agora lê e grava em um Postgres hospedado no **Supabase** através desta API.

```
React SPA (Vite :5173)  ──/api──►  FastAPI (:8000)  ──psycopg3──►  Supabase (Postgres + Auth)
```

## Stack

| Item | Escolha |
|---|---|
| Framework | FastAPI + Uvicorn |
| Banco | Supabase (Postgres), via **SQLAlchemy 2 + psycopg3** no pooler |
| Validação | Pydantic 2 (schemas gerados a partir dos modelos) |
| Autenticação | Supabase Auth — o JWT é validado pelo JWKS do projeto |

## Setup

```powershell
# 1) Ambiente virtual + dependências (na raiz do projeto)
py -m venv backend\.venv
backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
backend\.venv\Scripts\python.exe -m pip install -r backend\requirements-dev.txt   # testes

# 2) Configuração
Copy-Item backend\.env.example backend\.env
#   ...e preencha SUPABASE_DB_URL / SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY

# 3) Subir a API (na raiz do projeto)
npm run start:backend        # http://127.0.0.1:8000  (docs em /docs)
```

Na primeira subida o backend **cria as tabelas que faltam** (`Base.metadata.create_all`)
e semeia os dados de demonstração **apenas nas tabelas vazias** — ou seja, é idempotente
e nunca sobrescreve dados reais. Para desligar o seed, use `SEED_DEMO_DATA=false`.

### Chaves do Supabase

Pegue a connection string em **Project Settings → Database → Connection string**.
Use a do **pooler** (`...pooler.supabase.com:6543`), que é a suportada em ambientes
serverless. A `SUPABASE_SERVICE_ROLE_KEY` fica **somente** no `.env` do backend —
ela nunca deve chegar ao frontend.

### Ambiente e proteção das rotas

| Variável | Para que serve |
|---|---|
| `APP_ENV` | `development` (padrão) ou `production` |
| `ADMIN_API_KEY` | Chave de operador das rotas de infraestrutura, enviada no header `X-Admin-Key`. **Obrigatória em produção** |
| `AUTH_ENABLED` | Liga a validação do JWT do Supabase Auth. **Precisa ser `true` em produção** |
| `SEED_DEMO_DATA` | Semeia dados de demonstração no boot (padrão `false` — o seed é ação explícita) |

Com `APP_ENV=production` o backend **recusa subir** se `AUTH_ENABLED=false` ou
`ADMIN_API_KEY` estiver vazia (`validate_runtime_settings`, chamada no startup). É
proposital: em produção com auth desligada todo mundo lê e escreve todos os dados, e o
header `X-User-Id` permite se passar por qualquer usuário.

Em produção, `/api/health` responde apenas `{"status": "..."}` (sem contagem de recursos
nem mensagem de erro do banco) e o header `X-User-Id` deixa de ter efeito.

## Endpoints

Os 27 recursos têm CRUD no padrão REST: `GET/POST /api/<recurso>`,
`GET/PUT/DELETE /api/<recurso>/{id}` e `PUT /api/<recurso>` (substitui a coleção inteira,
usado pelo `Collection.replace()` do frontend). Para os recursos com regra de negócio o
`PUT /api/<recurso>` responde **405** — use os endpoints abaixo.

| Método | Rota | O que faz |
|---|---|---|
| POST | `/api/transactions` | Cria e **ajusta o saldo** da conta |
| PUT · DELETE | `/api/transactions/{id}` | Edita/exclui revertendo o efeito no saldo |
| PATCH | `/api/transactions/{id}/reconciliation` | Marca/desmarca conciliação (§44) |
| POST | `/api/transactions/reconcile/pending` | Concilia todos os lançamentos pendentes |
| POST | `/api/statements/pay` | Quita a fatura: compras → `paid` e debita a conta |
| GET | `/api/statements/{cardId}?referenceMonth=YYYY-MM` | Fatura derivada do ciclo |
| POST | `/api/recurrences/run` | Gera ocorrências vencidas (**idempotente**) |
| GET | `/api/recurrences/pending` | Pré-visualiza as ocorrências pendentes |
| POST | `/api/imports` | Importa lote com **deduplicação** externalId→FITID→hash→similaridade |
| POST | `/api/imports/{id}/confirm/{i}` · `/dismiss/{i}` · `/undo` | Conciliação e desfazer |
| POST | `/api/inventory/movements` | Movimento com recálculo do saldo do produto |
| POST | `/api/goals/movements` | Depósito/retirada sem gerar receita ou despesa |
| DELETE | `/api/workspaces/{id}` | Remove o workspace e **todos** os dados vinculados |
| GET | `/api/health` | Estado do backend e da conexão com o banco (mínimo em produção) |
| POST | `/api/admin/seed` | Semeia as tabelas vazias (idempotente) — **exige `X-Admin-Key`** |
| POST | `/api/admin/import-all` | Restaura backup / migra o `localStorage` — **escopado ao dono**; em produção exige autenticação |
| POST | `/api/admin/reset` | Apaga todos os dados do usuário — em produção exige autenticação |
| GET | `/api/dashboard/summary` | Totais de receita/despesa/resultado/saldo |

A referência completa e interativa fica em **`/docs`** (Swagger UI), com o backend no ar.

## Testes

```powershell
npm run test:backend
# ou: backend\.venv\Scripts\python.exe -m pytest backend/tests
```

Os testes usam **SQLite em memória** (as colunas JSON viram `JSON` em vez de `JSONB`),
então rodam sem nenhum Supabase configurado. Cobrem:

- **Paridade com o TypeScript**: hash djb2 da deduplicação (vetores gerados no Node),
  motor de recorrência e motor de faturas.
- **Fluxos de domínio**: saldo das contas, fatura do cartão, recorrência idempotente,
  importação com deduplicação por externalId/FITID/hash/similaridade, estoque, metas,
  remoção de workspace em cascata, backup (`import-all`), reset (incl. o caso multi-usuário)
  e migração do `localStorage`.
- **Regressões da auditoria** (`test_regressions.py`): efeito no saldo quando o `status` não
  vem no payload, `null` em campo obrigatório, `id: null`, dedup entre workspaces e
  `tags: null` no contrato.

## Autenticação (estado atual)

O suporte ao **Supabase Auth** está implementado no servidor (`security.py` valida o JWT
pelo JWKS e `get_current_user_id` isola os dados por dono), mas **ainda não está ligado no
frontend**: não existe tela de login e nada chama `setAuthToken()`. Por isso o
`.env.example` vem com `AUTH_ENABLED=false`.

Esse modo (`false`) é **de desenvolvimento**: quando ele está desligado, o header
`X-User-Id` informa o usuário sem verificação — o que serve para testar multiusuário
localmente, mas seria impersonação em produção. A guarda de ambiente impede que esse modo
chegue a produção (`APP_ENV=production` + `AUTH_ENABLED=false` = a API não sobe).

Antes de ligar `AUTH_ENABLED=true` é preciso:

1. Integrar o login do Supabase Auth no frontend e chamar `setAuthToken(session.access_token)`.
2. **Dar dono às workspaces semeadas**: `w1`/`w2` têm `userId = NULL`. Com Auth ligado,
   `GET /api/workspaces` filtra por `userId` e devolveria lista vazia, e qualquer escrita
   com esses `workspaceId` responderia 403. Solução: criar as workspaces por usuário no
   primeiro login, ou um endpoint de bootstrap que reivindica as sem dono.

## Escopo por usuário

Cada recurso se enquadra em um dos três casos (implementado em `routers/generic.py`):

| Caso | Recursos | Como é isolado |
|---|---|---|
| Dono direto (`userId`) | `workspaces`, `categories`, `notifications`, `importTemplates`, `userProfile`, `openFinanceConnections` | Filtrado por `userId`; o dono é gravado no `POST` |
| Herda o dono do workspace | contas, transações, cartões, metas, orçamentos, investimentos, clientes, etc. | Filtrado pelos workspaces do usuário |
| Dado de referência compartilhado | `institutions` | Visível para todos (não tem dono) |

Com `AUTH_ENABLED=false` (modo atual) não há filtro e a visão é global. A posse é
verificada também em leitura/edição/exclusão de um registro específico (`owns_row`), então
saber o `id` de um registro de outro usuário não dá acesso a ele.

### Importação de backup e posse

`POST /api/admin/import-all` usa `merge` por chave primária (ou seja, **sobrescreve** a
linha existente) — por isso a importação passou a ser escopada em `_scoped_insert`
(`routers/admin.py`):

- recurso **com `userId`**: a linha só entra se o dono for o próprio usuário; registros
  existentes de outro dono são **ignorados**, e o `userId` gravado é sempre o do chamador.
  Isso é o que permite ao usuário **adotar** o que veio do `localStorage` (sem dono) sem
  poder tomar posse do workspace alheio;
- recurso **com `workspaceId`**: a linha só entra se o workspace for do usuário;
- recurso **global** de referência (`institutions`): entra como está.

Os `workspaces` são processados **primeiro**, independentemente da ordem do payload, para
que os recursos filhos passem no filtro de posse.

## Migrações de schema

Hoje o schema é aplicado por `Base.metadata.create_all` no startup: ele **cria as tabelas
que faltam, mas não altera tabelas existentes**. Para evoluir o schema em produção é
preciso introduzir migrações (Alembic, ou `supabase/migrations/*.sql` + `supabase db push`).
O `alembic` já está em `requirements.txt`, porém nenhuma migração foi gerada ainda.

## Pendências conhecidas

- **Nunca executado contra o Postgres do Supabase**: os 76 testes rodam em SQLite. O DDL
  para o dialeto PostgreSQL foi validado (identificadores citados, `JSONB`, `NUMERIC(14,2)`),
  mas a primeira conexão real ainda não aconteceu.
- **RLS**: o backend usa `service_role` (que ignora RLS) e nenhuma policy foi criada — o
  frontend não deve falar direto com o Supabase.
- **Autenticação desligada no dia a dia**: `AUTH_ENABLED=false` e o frontend não envia token
  (não há login). O modo anônimo é bloqueado em produção pela guarda de ambiente. Ao ligar o
  Auth, ainda é preciso **dar dono às workspaces semeadas** (ver a seção *Autenticação*).
- **Import de extratos**: o dedup roda no cliente porque os modais dependem do retorno
  síncrono de `importTransactions()`. O pipeline do servidor (`POST /api/imports`) está
  implementado e testado, aguardando o `await` na UI.
- **Open Finance** segue em modo sandbox (Pluggy real é o próximo passo).
- **Sem paginação**: as listagens devolvem o conjunto inteiro.
- **Produção**: CORS restrito a localhost, sem rate limiting nem limite de tamanho de payload.
- **Fase 5 não iniciada**: OFX/CSV/Excel/PDF+OCR no servidor, relatórios/DRE server-side.



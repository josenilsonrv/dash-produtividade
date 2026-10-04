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

Os 28 recursos têm CRUD no padrão REST: `GET/POST /api/<recurso>`,
`GET/PUT/DELETE /api/<recurso>/{id}` e `PUT /api/<recurso>` (substitui a coleção inteira,
usado pelo `Collection.replace()` do frontend). Para os recursos com regra de negócio o
`PUT /api/<recurso>` responde **405** — use os endpoints abaixo.

| Método | Rota | O que faz |
|---|---|---|
| POST | `/api/transactions` | Cria e **ajusta o saldo** da conta |
| PUT · DELETE | `/api/transactions/{id}` | Edita/exclui revertendo o efeito no saldo |
| PATCH | `/api/transactions/{id}/reconciliation` | Marca/desmarca conciliação (§44) |
| POST | `/api/transactions/reconcile/pending` | Concilia todos os lançamentos pendentes |
| POST | `/api/transactions/installments/create` | **Cria um parcelamento à mão** (§M3): o **servidor** divide o valor (`dividir_em_parcelas` — datas mês a mês, a ÚLTIMA parcela absorve o arredondamento) e grava as N parcelas pelo **fluxo único**, com o grupo **determinístico** da fatura (`chave_do_grupo`: `<cartão>\|<descrição>\|<total>`) — o MESMO tratamento da importação do PDF. `installments` no corpo é a **QUANTIDADE** (2 a 48) e `amount` é o valor **TOTAL**. Compra de cartão entra **sem conta** e **não move o saldo** (§D2); parcela PAGA fora do cartão exige conta corrente (§59 → **422**) |
| POST | `/api/statements/pay` | Paga a fatura do ciclo: debita a conta **uma vez pelo valor em aberto** e grava o `CardStatementPayment` (**não** altera o `status` das compras; **409** se o ciclo já foi pago) |
| GET | `/api/statements/{cardId}?referenceMonth=YYYY-MM` | Fatura derivada do ciclo; a quitação vem do `CardStatementPayment` do ciclo, não do `status` das compras |
| POST | `/api/recurrences/run` | Gera ocorrências vencidas (**idempotente**) |
| GET | `/api/recurrences/pending` | Pré-visualiza as ocorrências pendentes |
| POST | `/api/imports` | Importa lote com **deduplicação** externalId→FITID→hash→similaridade, por **conta OU cartão** (`cardId` no corpo; sem conta nem cartão → **422**). Com `cardId` o lote vira **compras do cartão** e **não** mexe no saldo da conta |
| POST | `/api/imports/pdf` | Le um **PDF de texto** (`pypdf`) — extrato ou **fatura de cartão** — e devolve os lancamentos para a tela confirmar (nao grava). `modo=extrato\|fatura`; no modo fatura ignora o resumo (Vencimento/Fechamento/Limite/Total/Encargos) e a linha de PAGAMENTO, usa o ano do ciclo (`anoPadrao`) e marca `PARCELA n/m`. No modo extrato a extracao e **automatica**, ou **orientada** pelo campo `config` (JSON do MODELO: onde estao DATA/DESCRICAO/VALOR e o que IGNORAR) — a configuracao tem prioridade sobre inferencia de posicao e o saldo nunca vira `amount`; a resposta acrescenta `extractionMode`, `confidence`, `avisos` e `diagnostics` |
| POST | `/api/imports/pdf/analisar` | **Analise estrutural** do PDF (nao extrai e nao grava): organizacao detectada (`TABLE`/`LIST`/`GROUPED_DATE`/`MULTILINE`/`UNKNOWN`), colunas/elementos com o papel SUGERIDO, amostra, configuracao sugerida, assinatura do documento e avisos — alimenta o configurador OPCIONAL da tela |
| POST | `/api/imports/{id}/confirm/{i}` · `/dismiss/{i}` · `/undo` | Conciliação e desfazer. O `undo` é **atômico** (remove o lote e reverte os saldos) e registra os `externalId` do lote em `ignoredMovements` — é o que impede a sincronização do provedor de recriar o extrato que o usuário desfez |
| POST | `/api/inventory/movements` | Movimento com recálculo do saldo do produto |
| POST | `/api/goals/movements` | Depósito/retirada sem gerar receita ou despesa |
| DELETE | `/api/workspaces/{id}` | Remove o workspace e **todos** os dados vinculados |
| GET | `/api/health` | Estado do backend e da conexão com o banco (mínimo em produção) |
| POST | `/api/admin/seed` | Semeia as tabelas vazias (idempotente) — **exige `X-Admin-Key`** |
| POST | `/api/admin/import-all` | Restaura backup / migra o `localStorage` — **escopado ao dono**; em produção exige autenticação |
| POST | `/api/admin/reset` | Apaga todos os dados do usuário — em produção exige autenticação |
| GET | `/api/admin/pluggy-check` | Diagnóstico do Open Finance feito **de dentro do servidor** (credenciais, autenticação e criação do connect token, com e sem webhook) — **exige `X-Admin-Key`** |
| POST | `/api/bootstrap` | Primeiro acesso: reivindica os registros sem dono (`userId IS NULL`) e cria o workspace do usuário |
| POST | `/api/openfinance/connect-token` | Emite o token do widget Pluggy Connect (escopo mínimo, vale 30 min e serve para uma conexão) |
| POST | `/api/openfinance/connections` | Registra a conexão a partir do `itemId` — **verificado na Pluggy** antes de aceitar |
| POST | `/api/openfinance/connections/{id}/sync` | Traz contas, cartões e lançamentos da instituição (idempotente) |
| DELETE | `/api/openfinance/connections/{id}` | Revoga a conexão (apaga o item na Pluggy; os lançamentos ficam) |
| POST | `/api/openfinance/webhook` | Eventos da Pluggy: item (**status**) e **transações** (importa em segundo plano, em tempo real); público, exige `?secret=` quando `PLUGGY_WEBHOOK_SECRET` está definido |
| POST | `/api/openfinance/connections/refresh` | Relê na Pluggy o estado das conexões (status, instituição, consentimento) e **aplica a URL do webhook** em item que ainda não tem — uma a uma, tolerante a falha |
| GET | `/api/mercadopago/status` | Estado da integração **pessoal** do Mercado Pago para o usuário atual (decide se o card aparece) e o **diagnóstico do tempo real** (`webhookConfigured`, `lastWebhookAt`) |
| POST | `/api/mercadopago/sync` | **Importar do Mercado Pago** (backfill por janela): traz o que falta, preenche a hora (`occurredAt`) dos lançamentos existentes, **reconcilia o `status`** de quem mudou no provedor e atualiza o saldo — **restrito ao dono** (`MERCADOPAGO_OWNER_*`) |
| POST | `/api/mercadopago/historico` | **Atualizar histórico**: agrupa numa nova linha do Histórico os lançamentos que o tempo real trouxe e ainda não têm lote. **Não consulta o provedor**. Restrito ao dono |
| POST | `/api/mercadopago/webhook` | Notificação do Mercado Pago (pagamento criado/atualizado) para atualização em tempo real — público, com `?secret=` opcional |
| POST | `/api/lastro/ajustar` | **Ajuste de lastro** (§61): cria o lançamento "Ajuste de saldo" das contas `app` com saldo **negativo** do workspace (idempotente — uma correção por conta). O app chama logo depois do sync do Mercado Pago; o tempo real avisa `transactions`/`accounts`. O **undo** de um lote remove o ajuste que ficou órfão |
| GET | `/api/admin/mercadopago-check` | Diagnóstico do Mercado Pago feito **de dentro do servidor** (credenciais, `/users/me`, saldo e movimentações) — **exige `X-Admin-Key`** |
| GET | `/api/admin/counts` | Quantos registros existem por recurso (e quantos sem dono/workspace) — diagnóstico **só com números**, exige `X-Admin-Key` |
| POST | `/api/admin/mercadopago-sync` | Roda a importação do Mercado Pago pelo **operador** (`X-Admin-Key`): conserto pontual (reconciliar `status`) e gancho para **cron** — o `/api/mercadopago/sync` normal exige o **dono logado** |
| GET | `/api/dashboard/summary` | Totais de receita/despesa/resultado/saldo |
| WS | `/api/ws` | Canal de **tempo real**: avisa as telas abertas que algo mudou (token na query, porque o navegador não define header em WebSocket) |

**Pagamento da fatura nao e lancamento (fixado em teste).** `POST /api/statements/pay` debita a conta
**uma vez** pelo valor em aberto e grava o `CardStatementPayment`; ele **nao** cria `Transaction`
(as compras ja sao as despesas, por competencia). Consequencia nos graficos derivados de
transacoes: a fatura aparece como **queda do saldo de abertura** do periodo, nunca como `outflow`
datado (o grafico fecha porque o saldo inicial e reconstruido do saldo real das contas). Coberto por
`backend/tests/test_invariantes.py::test_pagamento_de_fatura_nao_cria_lancamento`.


**Limitacoes do extrator de PDF (registradas).** As colunas sao lidas pelas **coordenadas x/y** do PDF
(`visitor_text`); o texto do modo *layout* (que estima a largura da fonte e pode separar duas colunas
por um unico espaco) fica so como reserva — sem coordenadas a grade do configurador sai imprecisa e a
analise cai para `LIST`/`GROUPED_DATE`/`UNKNOWN`, mas a extracao continua. **PDF de imagem continua
exigindo OCR**: a resposta e **422** explicando o motivo, com ou sem configuracao. E os **modelos
salvos** vivem no `localStorage` do navegador — nao seguem o usuario entre dispositivos (decisao D9 do
plano `docs/plano-extrator-pdf-configuravel.md`).

A referência completa e interativa fica em **`/docs`** (Swagger UI), com o backend no ar.

## Testes

```powershell
npm run test:backend
# ou: backend\.venv\Scripts\python.exe -m pytest backend/tests

# inclui os 5 testes de integração contra o Postgres real (RLS + migrações):
$env:RUN_DB_TESTS='1'; npm run test:backend
```

> **Ambiente que corta comando em ~30 s:** a suíte completa (e o hook de pre-push) passa desse
> limite. O jeito correto de rodar — em segundo plano, com o código de saída gravado — está em
> [`docs/execucao-testes.md`](../docs/execucao-testes.md). Leia antes de repetir tentativas.

Por padrão os testes usam **SQLite em memória** (as colunas JSON viram `JSON` em vez de
`JSONB`), então rodam sem nenhum Supabase configurado. Cobrem:

- **Paridade com o TypeScript**: hash djb2 da deduplicação (vetores gerados no Node),
  motor de recorrência e motor de faturas.
- **Fluxos de domínio**: saldo das contas, fatura do cartão, recorrência idempotente,
  importação com deduplicação por externalId/FITID/hash/similaridade, estoque, metas,
  remoção de workspace em cascata, backup (`import-all`), reset (incl. o caso multi-usuário)
  e migração do `localStorage`.
- **Regressões da auditoria** (`test_regressions.py`): efeito no saldo quando o `status` não
  vem no payload, `null` em campo obrigatório, `id: null`, dedup entre workspaces e
  `tags: null` no contrato.
- **Travas de segurança** (`test_security.py`): chave de operador no `/admin/seed`, chamada
  anônima recusada em produção, guarda de config insegura no startup, escopo de posse no
  `import-all` e rejeição de HS256.
- **Normalização da URL do banco** (`test_config.py`): driver psycopg3 e remoção do
  `?pgbouncer=true` que o painel do Supabase entrega. Cobre também **variável vazia**
  (`PLUGGY_INCLUDE_SANDBOX=`): cai no default em vez de derrubar o boot.
- **Leitura de PDF** (`test_pdf.py`): o parser dos extratos brasileiros (data no início, valor no
  fim, `1.234,56`, marcador `D`/`C`, saldo/cabeçalho ignorados), o **modo fatura** (resumo e linha
  de PAGAMENTO ignorados, `dd/mm` com o ano do ciclo, `PARCELA n/m`) e o endpoint
  `POST /api/imports/pdf` — lançamentos na resposta, 422 explicando o PDF sem texto e escopo
  de posse do workspace.
- **Contrato por origem** (`test_origem_contrato.py`): trava o rastro que o Histórico de
  Importações usa para consultar um lote — toda origem (arquivo via `POST /api/imports`, Open
  Finance e Mercado Pago) precisa nascer com `ImportJob.transactionIds` preenchido, `importJobId`
  nos lançamentos, `originalDescription` (= título no nascimento, §53) e `categorySource`
  preenchido (§45). Se uma origem nova nascer sem isso, o teste quebra antes do usuário.
- **RLS de verdade** (`test_rls_integration.py`, gated por `RUN_DB_TESTS=1`): falha se uma
  tabela nova nascer sem RLS ou sem policy, e prova que `authenticated`/`anon` sem JWT
  não enxergam linha nenhuma enquanto o backend enxerga.

## Autenticação (estado atual)

O **Supabase Auth** está ligado no frontend e validado no servidor: a tela de login
autentica de verdade (Google, Apple e e-mail/senha), o app envia o JWT no header
`Authorization` e `security.py` valida a assinatura pelo JWKS, extraindo o `sub` que isola
os dados por dono.

No `backend/.env`, `AUTH_ENABLED` decide o modo:

- `false` (padrão do `.env.example`): **modo de desenvolvimento**. O header `X-User-Id`
  informa o usuário sem verificação e a visão é global — útil para testar localmente. O
  `X-User-Name` (opcional) informa o nome de exibição, que o bootstrap usa para nomear o
  workspace do primeiro acesso.
- `true`: validação real do JWT. É o modo obrigatório em produção (a API **se recusa a
  subir** com `AUTH_ENABLED=false` quando `APP_ENV=production`).

Para ligar de verdade em desenvolvimento, depois de configurar o provedor no painel do
Supabase (passo a passo em [`docs/operacao.md`](../docs/operacao.md)), basta
`AUTH_ENABLED=true` em `backend/.env` e reiniciar a API.

### Bootstrap do primeiro acesso

`POST /api/bootstrap` reivindica para o usuário os registros com `userId IS NULL` — o acervo
que existia antes do login (inclusive os dados de demonstração). Sem isso, o filtro por dono
faria o app abrir **vazio** no primeiro login. É idempotente (não faz nada se o usuário já
tem workspace) e nunca toca em linha que pertença a outro usuário
(`tests/test_bootstrap.py`).

Se não houver nada sem dono para adotar (banco novo com `SEED_DEMO_DATA=false`, o padrão), o
bootstrap **cria** um workspace para o usuário com o nome vindo do login
(`user_metadata.full_name`/`name`; fallback `Pessoal`). É o que evita um usuário sem nenhum
workspace: como toda escrita carrega `workspaceId` e a API exige que o workspace seja do dono,
sem isso a sessão inteira responderia 403 — o sintoma visível era o Open Finance dizendo
`Workspace nao pertence ao usuario.`. O frontend adota e lembra o workspace escolhido
(`src/lib/workspace.ts`), nunca um id fixo no código.

Esse modo (`false`) é **de desenvolvimento**: quando ele está desligado, o header
`X-User-Id` informa o usuário sem verificação — o que serve para testar multiusuário
localmente, mas seria impersonação em produção. A guarda de ambiente impede que esse modo
chegue a produção (`APP_ENV=production` + `AUTH_ENABLED=false` = a API não sobe).

### Categorias padrão no primeiro acesso

Na mesma chamada que cria o workspace, o bootstrap cria o conjunto **padrão** de categorias
de receita e despesa (13, com ícone e subcategorias — `categorias_padrao()` em
`domain/seed.py`) **somente se o usuário não tiver nenhuma**. Sem isso, uma conta nova abria
com o cadastro de categorias vazio e toda importação entrava sem classificação.

São um ponto de partida, não um dado fixo: podem ser renomeadas, receber outro ícone ou ser
excluídas — e **não voltam**, porque o bootstrap só age no primeiro acesso (quando o usuário
ainda não tem workspace). Quem já tem categorias (adotadas do seed ou criadas à mão) não
recebe nada por cima (`tests/test_bootstrap.py`).

Antes de ligar `AUTH_ENABLED=true` duas coisas precisam estar no lugar (as duas já estão):

1. O frontend integra o login do Supabase Auth e chama `setAuthToken(session.access_token)`.
2. **Workspace com dono garantido**: `w1`/`w2` nascem com `userId = NULL`, e com Auth ligado
   `GET /api/workspaces` filtra por `userId` (devolveria lista vazia). O `POST /api/bootstrap`
   reivindica o acervo sem dono e, se ainda não houver workspace, cria um — então nem a lista
   volta vazia nem as escritas caem em 403 por `workspaceId` inválido.

## Open Finance (Pluggy)

O fluxo real, conforme a [documentação da Pluggy](https://docs.pluggy.ai/docs/authentication):

```
POST /auth          {clientId, clientSecret} -> {apiKey}      (vale 2 h)   [backend]
POST /connect_token                          -> {accessToken} (vale 30 min) [backend]
Widget "Pluggy Connect" no navegador         -> onSuccess({item})          [frontend]
GET /items, /accounts, /transactions         (com a apiKey)                [backend]
```

**As credenciais (`PLUGGY_CLIENT_ID`/`SECRET`) nunca saem do servidor.** O navegador recebe
apenas o connect token, que tem escopo mínimo (a própria Pluggy rejeita com 403 tentativas de
ler produtos com ele). A apiKey fica em memória e é renovada antes de expirar
(`services/pluggy.py`).

Erro da Pluggy vira **`502` com a mensagem** (em `_pluggy`, em `routers/openfinance.py`) —
nunca um `500` cru, que sairia **sem** os cabeçalhos de CORS e chegaria ao navegador apenas
como "Failed to fetch", escondendo a causa. O `main.py` também tem um handler global que
devolve JSON em qualquer erro inesperado, repetindo os cabeçalhos de CORS da origem permitida.

Para diagnosticar **de dentro do servidor** (o único ponto de vista que importa), existe
`GET /api/admin/pluggy-check` com `X-Admin-Key`: ele testa credenciais, autenticação e a
criação do connect token — com e sem `PLUGGY_WEBHOOK_URL`, para isolar um webhook inválido —
e devolve apenas ok/erro, nunca segredo ou token.

**Conectores OAuth** exigem `oauthRedirectUri` no connect token (HTTPS ou deep link): é para
onde a Pluggy devolve o usuário — ou fecha a janela — depois da aprovação no app do banco.
Sem esse campo o widget fica preso no fim do fluxo, com erro (`ErrorCode:`). O backend usa
`PLUGGY_OAUTH_REDIRECT_URI` ou, na falta, a primeira origem **HTTPS** de `CORS_ORIGINS`
(em produção, o site publicado); em localhost o campo é omitido, porque a Pluggy recusa
`http` e `localhost`.

Decisões que valem registro:

| Decisão | Por quê |
|---|---|
| **O saldo vem da instituição** | A sincronização grava o `balance` que o banco informa e os lançamentos importados **não** ajustam saldo. Diferente do lançamento criado à mão (que ajusta): se os dois ajustassem, o saldo contaria duas vezes |
| **`externalId` em conta, cartão e lançamento** | É o id do provedor. Torna o sync idempotente: rodar de novo atualiza saldo/ciclo e não duplica extrato (a API devolve `transactionsSkipped`) |
| **O widget cuida da instituição** | Escolher banco, validar credenciais e pedir MFA é responsabilidade da Pluggy. O app nunca vê senha de banco — por isso a etapa "selecionar instituição" saiu da UI |
| **Webhook opcional, com segredo na URL** | A Pluggy avisa quando um item muda **e quando entram/mudam transações**. O status é atualizado na hora; a **importação** das transações roda em segundo plano (o provedor espera resposta rápida e reenvia quando falha), o que entrega o extrato **sem o usuário clicar em Sincronizar**. Como o endpoint é público, ele só **localiza** uma conexão que já é nossa (nunca cria a partir do corpo) e exige `?secret=` quando `PLUGGY_WEBHOOK_SECRET` está definido |
| **Status da conexão é reconciliado ao abrir a tela** | O status é gravado no REGISTRO (quando o item ainda está `UPDATING`) e só era atualizado ao sincronizar — uma conexão pronta aparecia como "Conectando…" para sempre. Ao abrir a tela, `POST /connections/refresh` relê cada item (e aproveita para **aplicar a URL do webhook** em item criado antes de `PLUGGY_WEBHOOK_URL` existir). Falha de uma conexão não marca as outras como quebradas |
| **Sandbox ligado fora de produção** | O widget recebe `includeSandbox` do backend. O conector Sandbox aceita `password-ok` + MFA `123456` e devolve dados sintéticos com a mesma estrutura de produção — é assim que se testa sem banco real |

Testes: `tests/test_openfinance.py` (36 casos) cobre o mapeamento puro e o fluxo inteiro
(conectar, sincronizar, não duplicar, revogar, webhook, posse) com uma **Pluggy simulada** —
sem gastar chamada real.

## Mercado Pago (integração pessoal)

Recurso **privado do dono do servidor**, separado do Open Finance: não usa o padrão regulado
nem o widget da Pluggy, e sim a API do próprio Mercado Pago. Na versão comercializada ele
sai desligado.

``` 
POST /oauth/token {client_id, client_secret, grant_type: client_credentials}
                 -> {access_token}                                       (vale 6 h) [backend]
GET /users/me                          -> {id}                                     [backend]
GET /v1/payments/search?sort=date_created&criteria=desc&range=date_created
                       &begin_date=2026-08-15T00:00:00.000-03:00
                       &end_date=2026-09-14T23:59:59.999-03:00   -> pagamentos   [backend]
GET /v1/payments/{id}                  -> detalhe do pagamento (pelo webhook)       [backend]
POST /api/mercadopago/webhook          <- MP avisa de pagamento criado/atualizado   [MP -> nos]
```

> **Por que `/v1/payments/search` e não os endpoints de conta.** Os caminhos
> `/users/{id}/mercadopago_account/balance` e `.../movements/search` são **recusados** (401/403)
> para a maioria das aplicações — confirmado de dentro do servidor com
> `GET /api/admin/mercadopago-check`. Já `/v1/payments/search` responde com o token de
> produção, então é ele que alimenta o extrato. A data precisa ser ISO completo com fuso
> (`YYYY-MM-DDTHH:MM:SS.SSS-03:00`): só a data dá `Params Error: Invalid date parameter`.
>
> **Direção do lançamento (a parte que era bug).** O valor nunca vem com sinal: quem decide
> receita/despesa é o papel do usuário no pagamento, e os campos mudam de forma entre
> endpoints. No `payments/search` o **recebedor vem em `collector_id`** (o objeto `collector`
> chega nulo) e o pagador pode vir em `payer_id` ou só dentro do objeto `payer`. Ler apenas
> `collector`/`payer_id` fazia os Pix **recebidos** caírem no fallback como despesa. Por isso
> `id_do_coletor`/`id_do_pagador` aceitam as duas formas — depois disso, o diagnóstico passou a
> contar 4 recebidos onde antes contava 0.
>
> **O que a API cobre.** Os **pagamentos** em que você aparece como pagador (saída) ou
> recebedor (entrada) — Pix, boleto, cartão e saldo. O **saldo da carteira** e movimentações que
> não são pagamento (retirada para banco, transferência interna) não são expostos; para isso, o
> caminho é o **Open Finance (Pluggy)**.
>
> **Transferência entre contas próprias (§47).** Quando o provedor diz que o dinheiro apenas
> mudou de conta (`money_transfer`, Pix recebido de banco), a coleta grava a marca
> `transferencia-interna` na tag e o lançamento entra como ponta única (receita/despesa) com a
> categoria **Transferências** e rastro **`detected`** ("Identificada pelo app"). Nesse caso —
> e só nele — o **tipo** é ajustável pelo usuário: a direção ali é leitura nossa, não fato do
> extrato (§50). Lançamentos anteriores à marca são reconhecidos pela chave estável da categoria
> (`categoryKey = transferencias`), sem migração de dados.

**As credenciais nunca saem do servidor.** O fluxo `client_credentials` acessa os próprios
recursos sem interação do usuário — é o que dispensa OAuth, callback e consentimento. Como
alternativa, `MERCADOPAGO_ACCESS_TOKEN` aceita o token do painel. O token fica em memória e é
renovado antes de expirar (`services/mercadopago.py`).

### A função é restrita ao dono (e desligável)

| Camada | Como funciona |
|---|---|
| `MERCADOPAGO_ENABLED` | Chave-mestra. `false` (padrão): o card não aparece e `/api/mercadopago/*` responde **404** — a função não existe para os demais |
| `MERCADOPAGO_OWNER_USER_IDS` / `MERCADOPAGO_OWNER_EMAILS` | Quem pode usar. Casa o `sub` do Supabase ou o e-mail. **Vazio em produção = ninguém** (negar por padrão), fora de produção libera (conveniência local) |
| `owned_workspace_ids` | Mesmo para o dono, o workspace de destino precisa ser dele |

Isso não é cosmético: as credenciais são **globais** no `backend/.env`, então sem o gate um
cliente logado poderia trazer a conta do dono para o workspace dele. O `/api/mercadopago/sync`
responde **403** para quem não é o dono.

Decisões que valem registro:

| Decisão | Por quê |
|---|---|
| **O saldo é calculado no app** | A API pública não expõe o saldo da carteira (o endpoint de conta é recusado). O saldo mostrado é a soma das movimentações **já realizadas** (`status: paid`), recalculada a cada sync: parcela futura fica no extrato e em Parcelamentos, não no saldo |
| **Status reconciliado a cada sync** | O provedor **muda o status depois** da importação: pagamento no cartão de débito nasce `authorized` (`pending_capture`) e só vira `approved` na captura; um estorno vira `refunded`. O sync **e** o webhook releem o status de quem já está no extrato (casa por `externalId` `mp-…`, **só** linhas `source: mercadopago`) e atualizam **apenas** o `status`; o saldo é recalculado. A regra é a MESMA da criação — inclusive **por parcela** no parcelado (a parcela que ainda não venceu continua `pending`, mesmo com a compra aprovada) — e **não sobrescreve o que o usuário assumiu** (`userEdited`): corrigir a situação na mão é decisão dele (§50). Sem isso o lançamento ficava "Pendente" para sempre — fora do Total e fora do saldo |
| **`externalId` do movimento** | Torna o sync idempotente: rodar de novo atualiza o saldo e não duplica extrato |
| **Histórico de importação** | O **tempo real** entra sem linha (o lançamento chega e já aparece nas telas); a linha do Histórico nasce na ação **Atualizar histórico**, que agrupa numa única linha expansível o que ainda não foi documentado — o `undo` reconhece o formato `Mercado Pago` e não mexe no saldo. A ação **Importar do Mercado Pago** (backfill) também cria o lote do que ela trouxe |
| **Hora do lançamento (`occurredAt`)** | O `date` continua sendo o dia (`YYYY-MM-DD`) usado por toda a regra; `occurredAt` guarda o instante **com hora** (do provedor) e é o que a linha do Histórico mostra na coluna "Hora". Sem backfill automático: o que foi gravado antes deste campo existir fica com `—`, e a ação **Importar do Mercado Pago** preenche quem casa por `externalId` |
| **Saldo ↔ POTES do MP (§60)** | O Mercado Pago registra a ida e a volta do dinheiro entre o **saldo da conta** (`available`) e os **Potes** (`available_for_pots` — os cofrinhos do app do MP: "Reserva", "Curtição"…) como um pagamento `partition_transfer` em que **pagador e recebedor são o MESMO titular**: não é receita nem despesa. A direção sai das **pontas** em `amounts` (`domain/mercadopago.py::movimentacao_de_pote`): **aporte** (saldo → pote) e **resgate** (pote → saldo). Com a direção certa, o par simétrico da regra (§47) monta as pontas sozinho (conta do provedor ↔ a conta do Pote); antes a leitura por papel caía no default `expense` e o saldo ia para o lado errado. Reparo do histórico: `scripts/corrigir-movimentacoes-de-pote.py --apply` |
| **Saldo negativo ganha LASTRO (§61)** | A janela importada pode começar **depois** do dinheiro que já estava na conta: o saldo (derivado das movimentações) fica negativo sem nada que o explique. O sync **sinaliza** (`saldoSemPontoDePartida`) e o app cria o lançamento **"Ajuste de saldo"** (categoria de sistema `ajuste`) logo depois do import (`POST /api/lastro/ajustar`): em conta corrente é uma receita; numa conta que **não entra no Saldo** (o Pote) é o **par** receita + transferência (§59). É **idempotente** (uma correção por conta — com "Ajuste" ou "Saldo inicial" já gravado o app não mexe) e o tempo real avisa `transactions`/`accounts`, então o lançamento **aparece em Transações na hora**. **O ajuste segue o lote**: o `undo` chama `lastro.remover_lastro_orfaos` (só remove quando, sem o ajuste, nenhuma conta tocada fica negativa) e a próxima sincronização o recria |
| **O desfazer prevalece** | Desfazer grava os `externalId` em `ignoredMovements` (`domain/ignored.py`). Sem isso o extrato continuaria no provedor e a sincronização seguinte **recriaria** os lançamentos, porque a deduplicação só compara com o que existe no banco |
| **Compra parcelada vira N lançamentos** | `installments`/`installment_amount` são usados para dividir a compra em parcelas mensais ligadas por `installmentGroup` (parcelas já vencidas = `paid`, futuras = `pending`). Antes a compra entrava inteira no mês da compra: o extrato ficava "achatado" e a tela de Parcelamentos não via nada. Quem tinha o formato antigo tem o lançamento único **substituído** pelo conjunto (a soma não muda) |
| **Janela de busca escolhida na tela** | `/api/mercadopago/sync` aceita `days` (teto de `LIMITE_DE_DIAS` = 10 anos); sem ele vale `MERCADOPAGO_BEGIN_DAYS`. A janela era fixa, e um lançamento mais antigo simplesmente não existia para o app — a leitura era "vem incompleto" |
| **Nome do lançamento** | `additional_info.items[].title` (o estabelecimento) → `description` → rótulo curto do meio de pagamento ("Pix", "Boleto"), sem o sufixo técnico entre parênteses que existia antes ("Transferência/Pix (pix)"); texto normalizado e limitado a 120 caracteres |
| **Categoria pelo nome do estabelecimento** | O mapa `PALAVRAS_POR_CATEGORIA` é consultado com o nome do item (mais específico que a descrição genérica) e está ordenado do termo mais específico para o mais genérico (`mercado livre` antes de `mercado`) |
| **Conta `mp:<id>`** | O `externalId` da conta leva o prefixo `mp:` para não colidir com ids de outros provedores |
| **Transferência interna vira categoria, não tipo** | Movimentação entre contas do próprio usuário (`money_transfer`, ou Pix **recebido** de banco, que é como a carteira é carregada) ganha a categoria **"Transferências"** — criada na primeira vez e **normal**: o usuário renomeia, reclassifica ou exclui depois. Não usamos `type: "transfer"` porque o app exige duas contas cadastradas para uma transferência, e a conta de origem (o banco) não está no app |
| **Compra no cartão não vira fatura** | `cardId` fica nulo de propósito: o saldo da conta já é a soma das movimentações, então marcar a compra também num cartão a contaria duas vezes (saída da conta + fatura). O cartão aparece no nome ("Cartão Mastercard") |

### Atualização em tempo real (webhook)

O painel do Mercado Pago (sua aplicação → **Webhooks → Pagamentos**) permite registrar uma URL
HTTPS. Configure:

```
https://<sua-api>/api/mercadopago/webhook?secret=<SEGREDO>   # e MERCADOPAGO_WEBHOOK_SECRET=<SEGREDO>
```

O endpoint é **público**, então trata o corpo como não confiável: nada é criado a partir dele —
o id recebido só serve para **buscar o pagamento na API** (com as nossas credenciais). O
lançamento entra **sem gerar linha no Histórico**: a linha nasce depois, agrupada pela ação
**Atualizar histórico** (menu ⋮ do card), que reúne numa única linha expansível tudo o que chegou
e ainda não foi documentado. Assim cada clique produz **uma** linha, em vez de uma por pagamento.

Se o id **não existir** (ou não for acessível pelo token), o webhook responde
**`200 {"ignored": true}`** — o *Simular* do painel manda um id fictício e cai nesse caso. É de
propósito: nada há para importar e reenviar não mudaria nada. Falha de **rede/5xx/429** continua
**502**, porque aí o reenvio do Mercado Pago é útil.

A conta do Mercado Pago é criada automaticamente pelo webhook **quando o dono é resolvível sem
ambiguidade** — `MERCADOPAGO_OWNER_USER_IDS` definido (o `sub` do Supabase, recomendado em
produção) e exatamente um workspace para esses ids. É o que faz o tempo real valer desde a
primeira transação. Sem isso, a notificação é ignorada até a ação **Importar do Mercado Pago**
criar a conta (e o `/status` mostra `webhookConfigured`/`lastWebhookAt` para conferir).

> No plano gratuito do Render o serviço hiberna: a primeira requisição depois disso demora (o app
> avisa *"Acordando o servidor…"* e repete sozinho — `src/lib/retry.ts`) e a primeira notificação
> do webhook nesse estado pode falhar (o Mercado Pago reenvia por um período). Esta implantação
> **não usa nenhum cron job**: o pior caso é a notificação chegar alguns segundos depois, e o que
> o webhook não cobre (Pix recebido direto na carteira) entra pela ação **Importar do Mercado
> Pago**.

Para diagnosticar **de dentro do servidor**, `GET /api/admin/mercadopago-check` com
`X-Admin-Key` testa credenciais, `/users/me`, saldo e movimentações — é assim que se confirma
o acesso da aplicação aos endpoints de conta sem expor segredo nenhum.

Testes: `tests/test_mercadopago.py` cobre o mapeamento puro (incluindo a hora), o cliente
(token/`offset`), o **gate do dono** (inclusive "não dono recebe 403"), o fluxo de importação
idempotente e o **tempo real** (webhook sem lote → "Atualizar histórico" documenta) com um
**Mercado Pago simulado**.

## Tempo real (WebSocket)

O webhook e as sincronizações **avisam as telas abertas** pelo WebSocket `/api/ws`, e o frontend
recarrega pela API. O canal é um **gatilho**, não uma fonte de dados:

| Decisão | Por quê |
|---|---|
| **Nenhum dado financeiro no WebSocket** | O canal manda só `{"type": "data.changed", "resources": [...]}`. A leitura continua nas rotas HTTP, que já têm dono/workspace — assim o WebSocket não vira uma segunda superfície para auditar, nem exige reimplementar autorização |
| **Evento de domínio no mesmo envelope (F4)** | O aviso ganhou `event`/`action` (`transaction.created`, `statement.paid`…), derivados do **caminho + método** pelo próprio middleware (`realtime.evento_do_caminho`): nenhum router precisa lembrar de publicar. Os campos são **aditivos** — o cliente antigo lê `type` + `resources` e segue funcionando |
| **Um único ponto publica** | Um middleware avisa em **qualquer escrita bem-sucedida** em `/api` (`POST`/`PUT`/`PATCH`/`DELETE`). Ninguém precisa lembrar de chamar `publicar` num router novo: o mapa `RECURSOS_POR_PREFIXO` diz o que cada caminho afeta e, sem entrada específica, vale o próprio nome do recurso — é o que cobre todo o CRUD genérico de uma vez |
| **Aviso por recurso (não "recarregue tudo")** | O evento diz QUAIS coleções mudaram e, no frontend, cada coleção se inscreve pelo próprio nome (`Collection.resource`). Criar uma categoria não recarrega as 27 coleções. `["*"]` fica para reset/restauração e remoção de workspace |
| **Endpoint público publica por conta própria** | O webhook do Mercado Pago não tem usuário logado: ele avisa o dono da conta sincronizada, e esse caminho é excluído do aviso automático (senão cairia no canal anônimo) |
| **Token na query string** | O navegador não permite definir `Authorization` em `new WebSocket`. A validação é a MESMA do HTTP (`security.user_from_token`: assinatura, emissor e `ALLOWED_EMAILS`) |
| **Canal isolado por usuário** | Cada conexão entra no canal do próprio `sub`; publicar para um usuário não alcança o outro |
| **Publicação a partir de rota síncrona** | Webhook e syncs são `def` (rodam na threadpool do FastAPI). O `publicar` usa `loop.call_soon_threadsafe`, senão seria uma corrida com o loop |
| **Reconexão no cliente** | O plano gratuito hiberna e a conexão cai; o frontend reconecta com espera crescente e manda `ping` a cada 25 s para não ser derrubado por proxy ocioso (`src/services/realtime.ts`) |

Escala: as conexões vivem **em memória**, o que serve para um processo único. Com mais de uma
instância, o `publicar` passaria a ir por um Redis pub/sub sem mudar quem chama.

Testes: `tests/test_realtime.py` cobre entrega, isolamento por usuário, limpeza no disconnect e o
caso "publicar sem loop não quebra".

## Escopo por usuário

Cada recurso se enquadra em um dos três casos (implementado em `routers/generic.py`):

| Caso | Recursos | Como é isolado |
|---|---|---|
| Dono direto (`userId`) | `workspaces`, `categories`, `notifications`, `importTemplates`, `userProfile`, `openFinanceConnections` | Filtrado por `userId`; o dono é gravado no `POST` |
| Herda o dono do workspace | contas, transações, cartões, metas, orçamentos, investimentos, clientes, etc. | Filtrado pelos workspaces do usuário |
| Dado de referência compartilhado | `institutions`, `categoryKeywords` | Visível para todos (não tem dono) |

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

O schema é versionado por **Alembic** e as migrações são a fonte da verdade. Já aplicadas:

| Revisão | O que faz |
|---|---|
| `f581b49181ba` | **Baseline**: as 27 tabelas e 33 índices (gerada por `--autogenerate` contra o Postgres) |
| `25ca75bea7cd` | **RLS por dono**: liga RLS nas 28 tabelas e cria as 27 policies |
| `8b170702408b` | **Ids externos**: `externalId` em contas/cartões e `itemId`/`provider` no Open Finance |
| `b7f4c1d92e08` | **Movimentos desfeitos**: cria `ignoredMovements` (com RLS por workspace) — a memória do que o usuário desfez, para a sincronização do provedor não recriar |
| `a2c4e6b8d0f1` | **Dicionário como dado**: cria `categoryKeywords` (RLS de leitura para `authenticated` + backfill da semente) — o de/para palavra → categoria sai do código (§P12) |
| `c4e6f8a0b2d3` | **Fila de importação**: campos executáveis em `importJobs` (`status`/`storagePath`/`error`/`startedAt`/`finishedAt`/`attempts`) + a tabela `importQueue` (com RLS por workspace) — o lote grande sai da requisição (F1) |
| `d5f7a9b1c3e5` | **Log de auditoria**: cria `auditLog` (com RLS por workspace) — quem alterou o quê, com que ação e resultado (só metadados, F3) |
| `d8e0f2a4b6c8` | **Etapa do lote de importação** (speed/T2): `importJobs.stage` (`queued`\|`writing`\|`matching`\|`done`) — o recibo publica em que ponto o processamento está (etapa + progresso na tela) |



```powershell
# aplicar as migrações (usa SUPABASE_MIGRATION_DB_URL, conexão direta 5432)
backend\.venv\Scripts\python.exe -m alembic -c backend/alembic.ini upgrade head

# criar uma migração nova a partir dos modelos
backend\.venv\Scripts\python.exe -m alembic -c backend/alembic.ini revision --autogenerate -m "descricao"

# ver a revisão aplicada no banco
backend\.venv\Scripts\python.exe -m alembic -c backend/alembic.ini current
```

**Regra:** mudou um modelo em `app/models.py`? Gere a migração. O `create_all` do startup
segue existindo apenas como conveniência de desenvolvimento — em produção quem manda é o
Alembic. As migrações rodam na **conexão direta (5432)**, porque DDL no transaction pooler
(6543) não é confiável.

### RLS (Row Level Security)

`25ca75bea7cd` liga RLS em **todas** as tabelas e cria as policies para o papel
`authenticated`, com a lógica "nega por padrão":

| Categoria | Tabelas | Policy |
|---|---|---|
| Dono direto | `workspaces`, `categories`, `notifications`, `importTemplates`, `userProfile`, `openFinanceConnections` | `"userId" = (SELECT auth.uid())::text` |
| Herda do workspace | as outras 20 (contas, transações, cartões, metas…) | `EXISTS (SELECT 1 FROM workspaces w WHERE w.id = "workspaceId" AND w."userId" = (SELECT auth.uid())::text)` |
| Referência compartilhada | `institutions`, `categoryKeywords` | somente `SELECT` para `authenticated` |
| Auxiliar | `alembic_version` | RLS ligado e **nenhuma** policy |

O papel `anon` (chave pública do projeto) não recebe policy nenhuma — então a chave
pública do Supabase, que é pública por natureza, **não lê nem escreve nada**. E o backend
não é afetado: ele conecta como dono das tabelas, e dono de tabela ignora RLS (por isso
não usamos `FORCE ROW LEVEL SECURITY`).

Verificação funcional (comprovada no banco real): com uma linha existente, o dono enxerga
1 linha, e `SET ROLE authenticated` / `SET ROLE anon` enxergam **0**. Isso é guardado por
`tests/test_rls_integration.py`.

## Pendências conhecidas

- **RLS e migrações ✅ resolvidos**: o banco real está com as 30 tabelas + `alembic_version`,
  RLS ligado em 31/31 e 30 policies (ver a seção *Migrações de schema*). O que falta é
  **ligar o frontend no Auth** (Fase F) para as policies passarem a ser exercitadas de ponta a ponta.
- **Autenticação**: o login está integrado (frontend + backend) e o `POST /api/bootstrap`
  resolve o "app vazio" no primeiro acesso. Para ativar de verdade falta **configurar os
  provedores no painel** e ligar `AUTH_ENABLED=true` — passo a passo em
  [`docs/operacao.md`](../docs/operacao.md).
- **Import de extratos**: a coleta (parse + mapeamento + override de categoria) roda no
  navegador; a **gravação** vai para `POST /api/imports`, onde o fluxo único (`domain/ingest.py`)
  faz deduplicação, categorização final, saldo, `ImportJob` e pareamento — o mesmo caminho do
  Mercado Pago e do Open Finance.
- **Import assíncrono (F1)**: lotes grandes podem ir por `POST /api/imports/upload` (grava o
  arquivo no Storage e enfileira em `importQueue`) e o worker do próprio processo roda o fluxo
  único depois — a requisição não espera a deduplicação. Exige `SUPABASE_STORAGE_BUCKET` +
  `SUPABASE_SERVICE_ROLE_KEY` e a migração `c4e6f8a0b2d3` aplicada.
- **Auditoria (F3)**: toda escrita deixa uma linha em `auditLog` — só **metadados** (autor, recurso,
  ação, id do registro, origem e resultado). A consulta é `GET /api/audit`, restrita ao **dono**;
  a retenção é de **180 dias** e a poda roda no boot. Ler (GET) não gera linha e falhar ao gravar a
  trilha **não** derruba a requisição. A trilha ainda **não tem UI** (a aba em Configurações é opcional).
- **Eventos de domínio (F4)**: o aviso `data.changed` ganhou `event`/`action` (ex.:
  `transaction.created`) derivados do caminho + método, **sem** quebrar o cliente antigo.
- **Rate limit (F6)**: janela deslizante **em memória** por usuário/IP — `/api/imports*` 10/min,
  escritas 120/min, leituras 600/min; `429` + `Retry-After`; `/api/health` e `/api/ws` isentos.
  Limites em `RATE_LIMIT_*`; a suite desliga com `RATE_LIMIT_ENABLED=false`.
- **Observabilidade (F5)**: logs em **uma linha JSON** (sempre ligados, sem dependência nova) e
  **Sentry condicional** ao `SENTRY_DSN` (sem DSN ou sem o pacote o boot segue normal). O
  `before_send` passa por `logs.sem_segredo`: nem conninfo nem JWT saem do processo.
- **Analytics (F7)**: `GET /api/analytics/monthly|by-category|previsto` respondem agregações
  **aditivas** reusando `domain/finance_rules.py` (paridade testada). O frontend continua
  calculando e `admin.dashboard_summary` não foi tocado.
- **Open Finance** segue em modo sandbox (Pluggy real é o próximo passo).
- **Sem paginação**: as listagens devolvem o conjunto inteiro.
- **Produção**: CORS restrito a localhost. Rate limiting (F6) e o limite de tamanho de payload
  (`MAX_IMPORT_BYTES`) **já existem**; o que falta é apontar `CORS_ORIGINS`/`ALLOWED_HOSTS` para o
  domínio real.
- **PDF com OCR não está implementado**: `POST /api/imports/pdf` lê PDF **com camada de
  texto** (o caso dos extratos/faturas baixados no app do banco). PDF digitalizado (imagem)
  responde 422 explicando isso. Todos os formatos (OFX/CSV/Excel/PDF) já passam pelo servidor no
  tratamento; a leitura do arquivo continua no navegador para OFX/CSV/Excel. Relatórios/DRE
  server-side também pendentes (Fase 5).



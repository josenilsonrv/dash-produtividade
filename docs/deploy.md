# Deploy

Arquitetura: **Cloudflare Pages** (frontend estático/PWA) + **Render** (backend FastAPI) +
**Supabase** (Postgres + Auth + RLS). Tudo no plano gratuito.

```
navegador ──HTTPS──> Cloudflare Pages (dist/)  ──/api──> Render (uvicorn) ──psycopg3──> Supabase
                                     │                                            ▲
                                     └── Supabase Auth (login) ───────────────────┘
```

## Antes de começar

- [ ] Login e Open Finance funcionando **localmente** (com o Sandbox da Pluggy, se quiser).
- [ ] Migrações aplicadas: `backend\.venv\Scripts\python.exe -m alembic -c backend/alembic.ini upgrade head`
- [ ] `pytest` e `vitest` verdes, `npm run build` sem erro.
- [ ] Hook de verificação ativo: `git config core.hooksPath .githooks` (roda as suítes antes de
      qualquer push — ver § *Verificação que BLOQUEIA o deploy*).

> **As migrações NÃO rodam no deploy.** Elas são aplicadas da sua máquina, pela conexão
> direta (`SUPABASE_MIGRATION_DB_URL`). O Render nunca toca no schema — isso é de propósito.

## Verificação que BLOQUEIA o deploy

O risco maior não é quebrar: é **subir quebrado sem ninguém saber**. Por isso a verificação não
mora só na máquina de quem edita (nem num hook local, que dá para pular com `--no-verify`):
ela roda **dentro do build do deploy**.

| Onde | Build Command | Se algum teste falhar |
|---|---|---|
| Render (backend) | `pip install -r backend/requirements-dev.txt && sh scripts/verificar-backend.sh` | o deploy **não publica** e a **versão anterior continua no ar** |
| Cloudflare Pages | `npm run verify` (= `test:frontend` + `smoke` + `build`) | idem: a produção continua na versão anterior |

> **Por que um script no backend, e não `python -m pytest` direto no painel:** (1) o motivo da
> falha passa a ficar no **fim** do log de build, em português, em vez de exigir que alguém
> interprete um traceback no meio de mil linhas de `pip install`; (2) não depende de `python`
> estar no PATH do container de build — usa o `pytest` instalado pelo próprio `pip` (se o `pip`
> funciona, ele existe); (3) a regra fica **versionada** no repositório. No fim da execução o
> script imprime `VERIFICACAO: OK` ou `DEPLOY BLOQUEADO - a suite do backend falhou`, com o
> motivo logo acima. O mesmo vale para o frontend: `npm run verify` roda `scripts` versionados.

Assim um `git push` — feito por você ou por um agente — **só chega ao ar se as suítes
passarem**. Os 5 testes de integração com o Postgres ficam de fora de propósito: no build não
existe banco, então eles são **pulados automaticamente** (continuam sendo rodados da sua
máquina com `RUN_DB_TESTS=1`).

> **O build vê as variáveis do serviço.** O container que roda `scripts/verificar-backend.sh` no
> Render traz o **ambiente de produção** (`MERCADOPAGO_ENABLED`, `PLUGGY_*`, `ALLOWED_EMAILS`…).
> Um teste que **presuma** esse ambiente passa na sua máquina (onde o `backend/.env` é de
> desenvolvimento) e quebra o deploy — foi exatamente o que aconteceu: com o Mercado Pago ligado
> em produção, `test_sync_desligado_responde_404` recebeu **403** (gate do dono) em vez de **404**
> (função desligada), e o log do build mostrou `assert 403 == 404`. Desde então o
> `backend/tests/conftest.py` fixa as variáveis que mudam comportamento (as de Mercado Pago
> incluídas) e cada teste **diz a própria precondição** com `monkeypatch`, em vez de contar com o
> ambiente de quem roda.
>
> **Vale para os dois lados.** No Cloudflare Pages o build traz `VITE_SUPABASE_URL` /
> `VITE_SUPABASE_ANON_KEY` de produção, e o smoke herdava isso: a tela de login saía como
> **formulário** (4912 bytes em vez de 1005) e a guarda *"Login sem configuração avisa em vez de
> fingir"* reprovou o deploy do site. O conserto foi o mesmo, do lado do build: no modo `smoke` o
> `vite.config.ts` **descarta as `VITE_*` do host** (o `.env.smoke` sozinho não bastava — variável
> de ambiente vence arquivo `.env` no Vite) e o `scripts/smoke-render.tsx` **acusa na hora** se
> alguma chave escapar, em vez de o sintoma aparecer como "bytes diferentes".
>
> Contrapartida honesta: um teste instável passa a **barrar deploys**. Se isso acontecer, o log
> do build diz qual teste falhou — e a saída de emergência é ajustar o Build Command no painel
> temporariamente. É o preço de não publicar às cegas, e é o que o histórico deste projeto
> recomenda (um banco ficou 9 revisões atrás porque nada rodava sozinho).

### O aviso ANTES de o push sair da máquina

O gate do build é a garantia final, mas ele só aparece **depois** do push (no log do
Render/Pages) — e nem uma pessoa nem um agente leem esse log na hora da decisão. Para o aviso
aparecer no momento certo, existe o hook **versionado** em `.githooks/pre-push`:

```powershell
git config core.hooksPath .githooks   # ative uma vez por clone
```

Ele roda as etapas rápidas (`test:frontend`, `build` e `pytest` — o `smoke` fica só no build, por
levar ~45 s) e, se alguma falhar, **bloqueia o push** com uma mensagem dizendo qual etapa quebrou
e que o deploy não publicaria. Os 5 testes de integração ficam de fora (precisam do banco real).
Pular conscientemente: `git push --no-verify` — o que não ajuda em nada, porque o build vai
barrar depois.

A saída é pensada para **agentes**, não só para olhos humanos: tudo vai para `stdout` (no
PowerShell, saída nativa em `stderr` vira `NativeCommandError` e chega truncada) e a **última
linha** é sempre `VERIFICACAO: OK` ou `VERIFICACAO: FALHOU em <etapa>`, com código de saída `0`
ou `1` — qualquer agente extrai o resultado em uma linha, sem depender de formatação:

```
> frontend - unitarios
  $ npm run test:frontend
AssertionError: expected 1 to be 0 ...

VERIFICACAO: FALHOU em frontend - unitarios
========================================================================
  PUSH BLOQUEADO - a verificacao falhou
========================================================================
  Etapa:    frontend - unitarios
  Comando:  npm run test:frontend
========================================================================
```

### Resumo das três camadas

| Camada | Quando | Bloqueia? |
|---|---|---|
| Hook `.githooks/pre-push` | antes de o push sair da sua máquina | sim (pulável com `--no-verify`) |
| Build do Render / Pages | antes de publicar | **sim** (a produção fica na versão anterior) |
| `/api/health` + log de boot | no ambiente rodando | não — informa (schema atrás) |

## 1. Backend no Render

1. Crie a conta em <https://render.com> e conecte o repositório do projeto.
2. **New → Web Service**, apontando para este repositório, e configure:

| Campo | Valor |
|---|---|
| Language | Python 3 |
| Root Directory | *(vazio — a raiz do repositório)* |
| Build Command | `pip install -r backend/requirements-dev.txt && python -m pytest backend/tests -q` |
| Start Command | `uvicorn backend.app.main:app --host 0.0.0.0 --port $PORT --proxy-headers` |
| Health Check Path | `/api/health` |
| Instance Type | Free |

3. **Environment** (as mesmas chaves do `backend/.env`, com os valores de produção):

| Variável | Valor |
|---|---|
| `PYTHON_VERSION` | `3.14.5` (a mesma do venv local — evita surpresa de versão) |
| `APP_ENV` | `production` |
| `AUTH_ENABLED` | `true` |
| `ADMIN_API_KEY` | uma chave aleatória (gere com `python -c "import secrets; print(secrets.token_urlsafe(32))"`) |
| `SEED_DEMO_DATA` | `false` |
| `SUPABASE_DB_URL` | a URL do **transaction pooler** (6543) |
| `SUPABASE_MIGRATION_DB_URL` | a URL **direta** (5432) — não é usada no deploy, mas deixe documentada |
| `SUPABASE_URL` | `https://<ref>.supabase.co` |
| `SUPABASE_ANON_KEY` | a chave pública |
| `SUPABASE_SERVICE_ROLE_KEY` | a chave secreta (só aqui, nunca no frontend) |
| `CORS_ORIGINS` | `https://<seu-site>.pages.dev` |
| `ALLOWED_EMAILS` | o(s) seu(s) e-mail(s) — um token válido de conta fora da lista recebe **403** (veja [`operacao.md`](operacao.md) §1) |
| `ALLOWED_HOSTS` | `<sua-api>.onrender.com` |
| `PLUGGY_CLIENT_ID` / `PLUGGY_CLIENT_SECRET` | as credenciais da Pluggy |
| `PLUGGY_OAUTH_REDIRECT_URI` | (opcional) retorno do fluxo OAuth — HTTPS ou deep link; vazio = a primeira origem HTTPS de `CORS_ORIGINS` (o site publicado) |
| `PLUGGY_WEBHOOK_URL` / `PLUGGY_WEBHOOK_SECRET` | `https://<sua-api>.onrender.com/api/openfinance/webhook?secret=<SEGREDO>` e o mesmo segredo |
| `MERCADOPAGO_ENABLED` | `false` (padrão) — **deixe desligado em qualquer implantação que não seja a sua**: é um recurso pessoal e a versão comercializada não o expõe (veja [`operacao.md`](operacao.md) §8) |
| `MERCADOPAGO_OWNER_EMAILS` / `MERCADOPAGO_OWNER_USER_IDS` | só na sua implantação, ao ligar a função acima — quem pode usá-la (vazio em produção = ninguém) |
| `MERCADOPAGO_WEBHOOK_SECRET` | (opcional) o mesmo segredo colocado na URL registrada em *Webhooks* no painel do Mercado Pago |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | (opcional) par VAPID do **Web Push** dos lembretes das metas — ver [`operacao.md`](operacao.md) §13. Sem ele o push fica **desligado** e a tela mostra "indisponível" |
| `VAPID_SUBJECT` | (opcional) contato do emissor (`mailto:seu-email@exemplo.com`) |

> **`CORS_ORIGINS` não leva barra no fim.** O `Origin` que o navegador envia é sempre
> `esquema://host[:port]`, **sem** caminho — então `https://site.com/` no painel nunca casa
> com o `https://site.com` que chega, e o navegador bloqueia as respostas da API (o sintoma é
> o app carregar e não mostrar dado nenhum). O backend descarta a barra automaticamente
> (`cors_origin_list`), mas vale salvar já correto no painel.

> **Guarda automática:** com `APP_ENV=production`, a API **se recusa a subir** se
> `AUTH_ENABLED=false` ou se `ADMIN_API_KEY` estiver vazia (é dado financeiro real: melhor não
> subir do que subir aberta). Se o deploy falhar no startup, o log dirá exatamente qual variável
> falta — é de propósito.
>
> **A fila de importação (Storage) NÃO bloqueia mais o boot.** Faltando
> `SUPABASE_SERVICE_ROLE_KEY`/`SUPABASE_STORAGE_BUCKET`, a API **sobe** com a fila **desligada** e
> um aviso no log (`Fila de importacao DESLIGADA...`): os lotes grandes usam o caminho síncrono e
> o `POST /api/imports/upload` responde **503** enquanto isso. Antes, a ausência dessas chaves
> derrubava o deploy inteiro (`Application startup failed. Exiting.`) — o serviço ficava preso numa
> versão antiga sem receber correções.

> **Variável criada sem valor não derruba o deploy.** Um campo em branco no painel equivale a
> "não definida": o backend usa o default em vez de falhar na validação de tipo. Sem isso, um
> `PLUGGY_INCLUDE_SANDBOX=` (ou qualquer booleano vazio) deixava a API em ciclo de reinício —
> o build passava e o serviço nunca ficava saudável. Ainda assim, default não é o que você
> quer na maioria das vezes: preencha as chaves com valor real.

> **Dependência nova entra sozinha.** O build roda `pip install -r backend/requirements.txt`,
> então a leitura de PDF (`pypdf`) chegou ao Render junto com o deploy — nenhum passo manual
> no painel.

> **Diagnóstico pelo `/api/health`.** Se alguma variável obrigatória estiver vazia, a resposta
> não é só `{"status":"degradado"}`: ela diz **o nome** do que falta e **quantas** variáveis de
> cada grupo o processo enxerga. Nada de valor é exposto. Os três campos:
>
> | Campo | Para que serve |
> |---|---|
> | `missing` | lista os **nomes** das variáveis vazias — acaba com o "qual delas falta?" |
> | `envSeen` | quantas variáveis com prefixo `SUPABASE_`/`PLUGGY_`/`MERCADOPAGO_` o processo vê |
> | `boot` | quando este processo subiu (UTC) |
> | `realtimeConnections` | quantas conexões de **tempo real** (WebSocket) estão abertas — é o teste rápido de que o canal está de pé |
>
> Os dois últimos separam as duas causas possíveis de um problema de configuração:
> **valor errado** (a variável chegou, mas está vazia/errada) de **vínculo quebrado**
> (o painel não injetou nada neste serviço — `envSeen` vem `0`, o conteúdo é irrelevante).
> Comparar `boot` com a hora do último deploy na aba *Events* diz se o processo no ar é um
> container antigo. O bloco de diagnóstico só aparece quando há algo faltando: no estado
> saudável a resposta continua mínima.

> **Se o build falhar no `psycopg`**: o pacote é instalado como *wheel* binário
> (`psycopg[binary]`). Caso não exista wheel para a versão do Python escolhida, o `pip` tenta
> compilar e falha por falta do `libpq-dev`. Nesse caso, troque `PYTHON_VERSION` para a
> versão anterior estável (ex.: `3.13`) — o código roda em ambas.

## 2. Frontend no Cloudflare Pages

1. Crie a conta em <https://dash.cloudflare.com> → **Workers & Pages → Pages → Connect to Git**.
2. Configuração do build:

| Campo | Valor |
|---|---|
| Framework preset | None (é Vite puro) |
| Build command | `npm run verify` |
| Build output directory | `dist` |

3. **Variáveis de ambiente** (são de *build*: o Vite as embute no bundle — mude e re-deploy):

| Variável | Valor |
|---|---|
| `VITE_API_URL` | `https://<sua-api>.onrender.com/api` |
| `VITE_SUPABASE_URL` | `https://<ref>.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | a chave pública |

As variáveis acima são embutidas no bundle em tempo de **build**: depois de alterá-las é preciso
disparar um deploy novo (não basta salvar).

> **Sem `VITE_API_URL` o build FALHA de propósito.** Em produção a API fica em outro domínio; sem
> a variável o bundle mandaria todas as requisições para o próprio site e o app mostraria
> "sem conexão" com o backend no ar (foi o que apareceu num `dist/` local gerado com ela vazia).
> Para usar a mesma origem de propósito — um proxy no mesmo domínio —, defina
> `VITE_API_URL=/api` (`vite.config.ts`).

4. **Headers do site** (arquivo `public/_headers`, copiado para a raiz do build): traz
   `X-Frame-Options`, `nosniff`, `Referrer-Policy`, HSTS, `X-Robots-Tag: noindex` e o cache
   correto para o `sw.js`/`index.html` (sem cache, para o app atualizar) e para `/assets/*`
   (imutável, porque o nome tem hash).

   O CSP entra em modo **`Content-Security-Policy-Report-Only`**: ele não bloqueia, apenas
   registra no console do navegador o que *seria* bloqueado. Depois de navegar pelo app
   (inclusive abrindo o widget do Open Finance) e ver o console limpo, troque o nome do
   cabeçalho para `Content-Security-Policy` para ele passar a valer.

## 3. Supabase: liberar o domínio do site

Em **Authentication → URL Configuration**:

- **Site URL**: `https://<seu-site>.pages.dev`
- **Redirect URLs**: adicione `https://<seu-site>.pages.dev/**` (o retorno do login
  Google/Apple e o link de recuperação de senha voltam por aqui).

Mantenha **"Allow new users to sign up" ligado**: é o que permite o seu primeiro login social
criar a conta. O sistema continua fechado por construção — não há tela de cadastro e o Google
está em modo *Testing*, então só as contas que você autorizar entram
(ver [`operacao.md`](operacao.md)).

## 4. Verificação (depois do deploy)

| # | O que checar | Como |
|---|---|---|
| 1 | A API subiu com a configuração de produção | `GET https://<api>/api/health` deve responder `{"status":"ok","boot":"..."}` — sem `missing` nem `envSeen`, que só aparecem quando há algo errado |
| 2 | A documentação está fora do ar | `GET https://<api>/docs` deve dar **404** |
| 3 | Sem sessão o app não mostra dados | abrir o site e conferir que aparece a tela de login |
| 3b | Headers do site no ar | `curl -I https://<site>.pages.dev` deve mostrar `x-frame-options`, `nosniff` e o CSP em *Report-Only* |
| 4 | Login funciona | entrar com Google (ou e-mail/senha) |
| 5 | Os dados aparecem | o primeiro login reivindica o acervo sem dono (`POST /api/bootstrap`) |
| 6 | Rotas destrutivas protegidas | em produção, `/api/admin/reset` e `/admin/import-all` exigem sessão |
| 7 | Open Finance | Importar → Open Finance → conectar (Sandbox desligado em produção) |
| 8 | PWA | instalar pelo celular (exige HTTPS ✅) |
| 9 | Migrações em dia | `alembic -c backend/alembic.ini current` (deve dar `f2b3c4d5e6a7`) **ou** `GET /api/health` sem a chave `schema` — ela só aparece quando o banco está atrás |

## Notas do plano gratuito

**O backend hiberna.** O Render free desliga o serviço por inatividade (a primeira requisição
depois disso leva dezenas de segundos). O app trata isso: em vez de mostrar erro, ele insiste
com pausas crescentes (~52 s no total) exibindo *"Acordando o servidor…"*
(`src/lib/retry.ts` + `SyncBanner`). Se ainda assim falhar, aparece o botão **Tentar de novo**.

**O Supabase pausa após 1 semana sem uso.** Não é perda de dados: basta restaurar no painel.
No ritmo normal de uso o projeto fica ativo.

**Frontend e API em domínios diferentes.** O navegador chama a API direto (`VITE_API_URL`) e o
CORS libera só o domínio do Pages. Se um dia quiser tudo no mesmo domínio, um *Pages Function*
pode fazer proxy de `/api` — aí o CORS deixa de ser necessário.

## Atualizar e reverter

- **Frontend**: cada `git push` gera um deploy novo; dá para voltar a um anterior no painel.
- **Backend**: idem (o Render mantém os deploys anteriores).
- **Schema**: só por migração (`alembic revision --autogenerate` → revisar → `upgrade head`).
  Nunca altere tabela direto no painel do Supabase: o próximo `autogenerate` acusaria diferença.

## Rotação de segredos

| Segredo | Onde rotacionar |
|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` (`sb_secret_...`) | Supabase → Project Settings → API keys |
| Senha do banco (dentro de `SUPABASE_DB_URL`) | Supabase → Database → Reset database password |
| `PLUGGY_CLIENT_SECRET` | Pluggy → Applications |
| `ADMIN_API_KEY` | gere uma nova e atualize no Render |

E a regra que vale sempre: **segredo vai no `.env` e nas variáveis do host — nunca no
`.env.example`**, que é versionado. Há um teste que quebra a suíte se isso acontecer
(`backend/tests/test_env_example.py`).

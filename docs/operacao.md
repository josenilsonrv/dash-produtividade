# Operação e recuperação de acesso

Guia prático de quem mantém o FinControl: como ligar o login, como voltar ao sistema se o
acesso falhar e como não perder dados.

## 1. Configurar o login (painel do Supabase)

### Google

1. **Google Cloud Console** → projeto novo.
2. *APIs e serviços → Tela de consentimento OAuth*:
   - Tipo de usuário **Externo**; mantenha em **Testing** e adicione **a sua conta** em
     *Usuários de teste* — só ela consegue entrar. É isso que mantém o sistema fechado
     nesta fase, sem precisar de tela de cadastro.
   - Escopos: `openid` (adicionar), `userinfo.email` e `userinfo.profile` (já vêm).
     Não adicione outros: escopos sensíveis entram na fila de verificação do Google.
3. *Credenciais → Criar credenciais → ID do cliente OAuth → **Aplicativo da Web***.
   - **URI de redirecionamento autorizado:** `https://<ref>.supabase.co/auth/v1/callback`
     (o Supabase mostra o valor exato em *Authentication → Providers → Google*).
4. **Supabase** → *Authentication → Providers → **Google***: habilitar e colar Client ID
   e Client Secret.
5. **Supabase** → *Authentication → URL Configuration → Redirect URLs*: adicionar
   `http://localhost:5173/**` (dev) e, no deploy, `https://<seu-dominio>/**`.
   Sem isso o retorno do Google é recusado.

> **Enquanto o provedor não estiver habilitado** (passo 4 pendente), clicar em "Continuar com
> Google" **sai do app** e mostra uma página JSON com `"Unsupported provider: provider is not
> enabled"`. Isso é a resposta do próprio Supabase: o navegador é levado ao provedor **antes**
> de o app poder traduzir qualquer erro, então a mensagem amigável de
> `src/lib/authMessages.ts` não chega a aparecer. Não é defeito do app — é o passo 4 faltando.
> Enquanto isso, o caminho rápido para entrar é **e-mail e senha** (abaixo), que já vem
> habilitado no projeto.
>
> Para conferir o que está ligado sem abrir o painel: `GET
> https://<ref>.supabase.co/auth/v1/settings` com o header `apikey: <chave pública>` devolve
> `external` com `google`, `apple`, `email`… em `true`/`false`.

### Apple (exige o programa pago da Apple)

Exige **Apple Developer Program (~US$99/ano)** para criar o *Service ID* e a chave `.p8`;
não há caminho gratuito. Depois disso: *Providers → Apple* no Supabase (Services ID,
Team ID, Key ID e a chave) e incluir o domínio nos *Redirect URLs*. O botão já existe e
chama o provedor de verdade — até configurar, ele responde
*"não está habilitado no Supabase"* em vez de falhar em silêncio.

### Restringir a quem pode entrar (dono único)

Três travas **independentes** — a recomendação é usar as três, porque cada uma cobre uma
falha diferente da outra:

| Camada | O que ela garante | Onde se configura |
|---|---|---|
| **`ALLOWED_EMAILS`** | Um token **válido** de conta fora da lista recebe **403** em toda a API (é a dependência por onde todas as rotas passam, inclusive `/api/bootstrap`) | variável de ambiente do backend |
| **Google/Apple em *Testing*** | Só as contas em *Usuários de teste* conseguem autorizar no provedor | Tela de consentimento OAuth |
| **Cadastro desligado** | Ninguém cria conta nova; o login social apenas **vincula** a identidade a uma conta existente | *Authentication → Sign In / Providers* |

A `ALLOWED_EMAILS` é a mais importante: é a única que **não depende de configuração de
terceiro** e sobrevive a um erro no painel. Mesmo que o cadastro esteja aberto e alguém crie
uma conta, a API recusa — sem ela, essa conta chamaria `POST /api/bootstrap` e levaria para si
o acervo sem dono (os dados antigos e os de demonstração).

```
ALLOWED_EMAILS=seu-email@gmail.com
```

Vazia = qualquer conta do projeto (padrão de desenvolvimento). Em produção o `/api/health`
lista `ALLOWED_EMAILS` enquanto ela estiver vazia, e nada é liberado por engano.

> **Ordem segura para desligar o cadastro:** crie sua conta primeiro (*Users → Add user* com
> **Auto Confirm**), confirme que o login por **e-mail/senha** entra, e só então desligue o
> cadastro. Com ele desligado o login social continua funcionando, porque o Supabase
> **vincula** a identidade Google/Apple ao usuário que já existe com o mesmo e-mail
> verificado — ele apenas deixa de criar conta nova. Se o Google passar a recusar depois
> disso, religue o cadastro: a `ALLOWED_EMAILS` já garante a restrição sozinha, então você
> nunca fica sem trava por causa dessa ordem.

### E-mail e senha

1. *Authentication → Providers → Email*: habilitado.
2. *Authentication → **Users → Add user***: seu e-mail + senha, marcando
   **Auto Confirm User**. É por aqui que a conta existe, já que não há cadastro na UI.
3. "Esqueci minha senha" usa o envio de e-mail padrão do Supabase (limite baixo). Para uso
   contínuo, configure SMTP próprio em *Authentication → Emails*.

> **Estado atual do dono: o acesso por e-mail/senha está removido de propósito.** A senha da
> conta foi trocada por um valor aleatório que ninguém conhece, então o login do dono acontece
> **só pelo Google** — a identidade `google` está vinculada à mesma conta (mesmo `id`), então
> os dados e o histórico são exatamente os mesmos. O formulário de e-mail continua na tela e
> todo esse caminho continua implementado; ele é o plano B para quando um provedor externo
> falhar. Para reativá-lo, defina uma nova senha — veja §4.

### Cadastro de novas contas

Mantenha **"Allow new users to sign up" ligado** enquanto não tiver conta: é o que permite o seu
primeiro login com Google/Apple **criar** a conta. Depois que a sua conta existir, desligá-lo é
opcional e não é o que segura o sistema — quem segura é a `ALLOWED_EMAILS` (seção acima), o
Google em *Testing* e o RLS. Não há tela de cadastro no app, e a chave pública não dá acesso a
dado nenhum: o que ela permite é no máximo criar uma conta a partir de uma sessão autenticada —
e essa conta não vê nada, porque a API a recusa com 403.

## 2. Ligar a trava no backend

Em `backend/.env`:

```
AUTH_ENABLED=true
```

E reinicie a API. Com `false`, o backend aceita o header `X-User-Id` e **não filtra por
dono** (recurso de desenvolvimento). Em produção a API **se recusa a subir** com
`AUTH_ENABLED=false`.

## 3. Primeiro acesso

No primeiro login o app chama `POST /api/bootstrap`, que reivindica para você os registros
**sem dono** (os dados de demonstração e o que existia antes de o login existir). Depois
disso o acervo é seu. A chamada é idempotente e nunca toca em dado de outro usuário.

Se não houver nada sem dono para adotar (banco novo, sem seed), o bootstrap cria um
workspace com o **seu nome do provedor de login** (o Google manda isso no perfil) — que
você pode renomear quando quiser. Sem workspace nenhum não haveria onde gravar: toda
escrita carrega `workspaceId` e a API recusa workspace que não seja seu (era o
`Workspace nao pertence ao usuario.` ao conectar no Open Finance).

Na mesma chamada, **se você ainda não tiver nenhuma categoria**, o bootstrap cria o conjunto
padrão de receitas e despesas (13 categorias com ícone e subcategorias — moradia, alimentação,
transporte, saúde, educação, salário...). Sem elas toda importação entraria sem classificação.
Elas são um **ponto de partida**, não um dado fixo: renomeie, exclua ou crie outras à vontade —
o bootstrap só age no primeiro acesso, então categoria apagada **não volta sozinha**.

> **Como recuperar o conjunto padrão:** em *Configurações → Categorias*, o botão
> **"Restaurar padrão"** recria as que estiverem faltando (compara por nome; não duplica nem
> desfaz exclusões parciais). Ele existe porque o bootstrap **sai antes** quando o usuário já
> tem workspace — então quem apagava todas as categorias ficava sem nenhuma e sem caminho de
> volta. O "Excluir tudo" das Configurações também restaura o conjunto automaticamente depois
> de limpar, já que ele apaga o usuário inteiro (inclusive as categorias).

## 4. Recuperação de acesso (na ordem em que você deve tentar)

| Situação | O que fazer |
|---|---|
| **Perdeu o acesso ao Google** — o caso mais provável, porque o dono entra **só** por ele | Reabra o acesso por senha: *Authentication → Users* → sua conta → defina uma nova senha. Pela API: `PUT /auth/v1/admin/users/<id>` com `{"password":"..."}`, mandando a `sb_secret_...` no header `apikey`. Depois entre com e-mail/senha |
| Quer o caminho de senha de volta em definitivo (o "outro momento") | Faça o mesmo da linha acima. A implementação nunca saiu do lugar: `signInWithPassword`/`sendPasswordReset` (`AuthContext`) e o formulário da `LoginPage` estão intactos |
| "Esqueci minha senha" não resolve | Ele envia um link que **define** uma senha nova — funciona se o SMTP estiver configurado. Sem SMTP próprio, o limite de e-mail do Supabase (plano grátis) pode barrar: use o painel/API da linha acima |
| Perdeu os dois | **Painel do Supabase** → *Authentication → Users* → selecione seu usuário → redefina a senha (ou troque o e-mail para um que você acesse) |
| Quer uma conta nova | *Auth → Users → Add user*; depois religue os dados: `UPDATE workspaces SET "userId" = '<uuid-novo>' WHERE "userId" = '<uuid-antigo>';` (as colunas `userId` são texto **sem chave estrangeira**, de propósito: é o que permite religar sem perder nada) |
| Projeto pausado (plano grátis para após 1 semana sem uso) | Restaurar no painel — **não é perda de dados** |
| Perdeu a conta Supabase inteira | Recriar o projeto, aplicar as migrações e **restaurar o backup JSON** (Configurações → Restaurar dados) |

## 5. Backup: a única camada que sobrevive a perder a plataforma

O backup JSON (Configurações → Exportar) é o que resta se a conta do Supabase for perdida.
Exporte de tempos em tempos e guarde **fora deste computador** (nuvem pessoal, pendrive).
O app avisa quando o último backup está antigo.

## 6. Onde ficam os segredos

| Segredo | Onde vive | Nunca vai para |
|---|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` / `sb_secret_...` | `backend/.env` e variáveis do host | o frontend, o git, o chat |
| `ADMIN_API_KEY` | `backend/.env` e variáveis do host | o frontend (é do operador) |
| `PLUGGY_CLIENT_ID` / `PLUGGY_CLIENT_SECRET` | `backend/.env` e variáveis do host | o frontend (a doc da Pluggy chama estas chaves de "extremely sensitive") |
| `MERCADOPAGO_CLIENT_ID` / `MERCADOPAGO_CLIENT_SECRET` / `MERCADOPAGO_ACCESS_TOKEN` | `backend/.env` e variáveis do host | o frontend (o navegador nunca as vê) |
| `SUPABASE_ANON_KEY` / `sb_publishable_...` | `backend/.env` **e** `.env` do frontend | — (é pública por natureza) |
| Senha do banco | dentro das URLs `SUPABASE_DB_URL` | o git |

O `.gitignore` cobre `.env`, `.env.*` (exceto os `.example` e o `.env.smoke`, que não têm
segredo), `*.pem`, `*.key`. A proteção dos dados **não** depende do sigilo da chave
pública: depende do RLS ligado nas tabelas (migration `25ca75bea7cd`).

### Conferir e depurar sem vazar

Estas regras nasceram de um vazamento real: ao investigar um schema atrasado, a URL
`postgresql+psycopg://usuario:senha@host` foi entregue crua ao `psycopg` e **o texto da
exceção** reproduziu a conninfo inteira, senha incluída, no terminal. Não foi um `print` da
senha — foi o erro carregando a URL.

1. **Não entregue a URL crua a bibliotecas que ecoam.** Prefira `create_engine` (SQLAlchemy):
   ele separa os parâmetros e mascara a senha (`***`) no `repr` e nos erros.
   `psycopg.connect(<url>)` foi exatamente o caminho do vazamento.
2. **Não imprima `str(exceção)` de conexão sem redigir.** Mostre só o tipo
   (`type(e).__name__`) ou passe o texto por `backend/app/logs.py:sem_segredo`.
3. **Nunca `Get-Content backend/.env`, `print(settings)` nem `git diff .env`.** Para conferir
   se a variável chegou, mostre apenas o **nome** e o tamanho — é o padrão do `/api/health`
   (que lista só nomes que faltam) e do `_impressao_do_segredo` em `admin.py`
   (que publica `{tamanho, hash}`, nunca o valor).
4. **Não coloque a senha na linha de comando**: ela fica no histórico do shell
   (`ConsoleHost_history.txt`) e na lista de processos. Leia do `backend/.env` dentro do
   script, ou use `.pgpass`/`PGPASSWORD`/`passfile`.
5. **Redija antes de gravar** em arquivo, relatório, issue ou log — e feche o terminal ao
   terminar (`Clear-Host` limpa a tela, não o scrollback).

**Já protegido pelo código:** `backend/app/logs.py` instala, no logging do processo inteiro
(raiz + handlers, o uvicorn incluso), um redator que troca `esquema://usuario:senha@host` por
`esquema://***:***@host` e parâmetros sensíveis (`?token=`, `&secret=`, `?api_key=`...) por
`***` na mensagem, nos argumentos **e no traceback** — inclusive no `logger.exception` do
handler de erro do FastAPI. Isso cobre um vazamento que passaria despercebido: o token do canal
de tempo real vai na *query string* (o navegador não aceita header em WebSocket) e o uvicorn
registra `"WebSocket /api/ws?token=..." [accepted]` a cada conexão.
`backend/tests/test_logs_sem_segredo.py` cobre os casos.

**Se um segredo vazar, não existe "desfazer": rotacione** (ver `docs/deploy.md` § Rotação de
segredos). A senha do banco se troca em Supabase → **Database → Reset database password**,
atualizando `SUPABASE_DB_URL` e `SUPABASE_MIGRATION_DB_URL` no `backend/.env` **e** nas
variáveis do Render (as duas pontas, senão a API para de autenticar no banco).


## 7. Configurar o Open Finance (Pluggy)

1. Crie uma **Application** em <https://dashboard.pluggy.ai> e copie **Client ID** e
   **Client Secret**. (A Pluggy tem ambiente de Sandbox e de produção; as mesmas chaves
   acessam os dois.)
2. Cole em `backend/.env`:
   ```
   PLUGGY_CLIENT_ID=...
   PLUGGY_CLIENT_SECRET=...
   ```
   e reinicie a API.
3. No app: **Importar → Open Finance → Conectar conta**. O widget da Pluggy abre com os
   conectores de **teste** liberados (fora de produção) — nele a senha é `password-ok` e o
   MFA é `123456`, e os dados vêm sintéticos, com a mesma estrutura de produção.
4. Depois de conectar, a sincronização traz contas, cartões e lançamentos para o workspace.
   Rodar de novo **não duplica**: cada registro guarda o id do provedor.

**Ao publicar**, desligue o **Sandbox**: `APP_ENV=production` já o remove do widget (e
`PLUGGY_INCLUDE_SANDBOX=false` fixa isso mesmo fora de produção). Manter o Sandbox ligado em
produção é o que faz o conector de **teste** ("Pluggy Bank") aparecer junto dos bancos reais —
com dados sintéticos entrando no seu workspace.

### Tempo real: o webhook do item e das transações

Duas coisas dependem do webhook:

| Aviso | O que o app faz |
|---|---|
| Item mudou (autorizado, com erro, expirado) | Atualiza o **status** da conexão — inclusive nos fluxos de autorização em que o widget não chama `onSuccess` |
| **Transação nova/alterada** (`transactions/created`, `transactions/updated`, ...) | **Importa sozinho**: contas, cartões e lançamentos entram sem você clicar em Sincronizar (a coleta roda em segundo plano; o webhook responde **200 na hora**) |

```bash
PLUGGY_WEBHOOK_URL=https://sua-api.exemplo.com/api/openfinance/webhook?secret=<SEGREDO>
PLUGGY_WEBHOOK_SECRET=<SEGREDO>
# e, em produção:
PLUGGY_INCLUDE_SANDBOX=false
```

- O endpoint é **público**, por isso o segredo vai na URL: sem ele, qualquer um poderia mexer no
  status das suas conexões. Ele **nunca cria nada** a partir do corpo — só localiza uma conexão
  que já é sua.
- O `PLUGGY_WEBHOOK_URL` é enviado **pelo app** no connect token (itens novos) e **aplicado
  também em itens que já existem** ao abrir a tela de Open Finance — não é preciso reconectar.
- O aviso em tempo real importa para o **workspace da conexão**, deduzido das contas que ela já
  criou. Numa conexão que nunca sincronizou não há destino conhecido: o primeiro sync continua
  sendo pela tela, que é quem escolhe o workspace.
- Ao abrir a tela, o app também **relê o status** de cada conexão na Pluggy: o item leva alguns
  segundos para ficar pronto, e sem isso uma conexão recém-criada ficaria "Conectando…" até
  alguém sincronizar.

### Fluxos OAuth (bancos que aprovam no app)

Alguns conectores usam **OAuth**: depois que você aprova no aplicativo do banco, a Pluggy
precisa **fechar a janela ou redirecionar** de volta. Para isso o connect token tem de levar o
`oauthRedirectUri` — sem ele a janela fica presa e o widget termina em erro (*"ErrorCode: …"*)
justamente depois da etapa de confirmação.

O backend já envia esse campo: por padrão usa a **primeira origem HTTPS de `CORS_ORIGINS`**
(em produção, o seu site no Pages). Se quiser um destino específico — por exemplo uma página
`/openfinance/retorno` ou um deep link do app —, defina:

```
PLUGGY_OAUTH_REDIRECT_URI=https://seu-site.pages.dev
```

Regras da Pluggy: precisa ser **HTTPS ou deep link** (`myapp://...`); `http` e `localhost`
são recusados. Em desenvolvimento (localhost) o campo simplesmente não é enviado — o fluxo
OAuth só é testável com a aplicação publicada.

Para conferir o que o servidor está enviando, use o diagnóstico (exige `X-Admin-Key`):

```
GET https://<sua-api>.onrender.com/api/admin/pluggy-check
```

Ele devolve `oauthRedirectUri`, além de testar credenciais, autenticação e a criação do
connect token — com e sem o webhook — sem nunca expor segredo ou token.

### Erro do tipo `Authentication failed: 'There was a connection error'`

Essa mensagem vem do **conector (a instituição)** através da Pluggy, no fim do login OAuth
(`api.pluggy.ai/oauthCallback.html?source=connector-oauth-login`). Ela **não** é do nosso app:
o widget nem chega a usar o `oauthRedirectUri`. O que fazer:

1. **Validar a sua integração** com o conector de teste: no Render, defina
   `PLUGGY_INCLUDE_SANDBOX=true` e reinicie. No widget aparecem os conectores **Sandbox**
   (senha `password-ok`, MFA `123456`). Se o Sandbox completa o fluxo, o seu lado está certo e
   o problema é daquele banco/consentimento. **Remova a variável depois de testar.**
2. **Testar outro banco** — confirma se é específico do conector.
3. **Se o banco usa OAuth** (ex.: Mercado Pago): o backend já envia
   `forceOauthInBrowser` por padrão, o que abre o popup do OAuth no **navegador do sistema**
   em vez de dentro do iframe do widget — alguns provedores recusam ser emoldurados e o fluxo
   morre exatamente com *"There was a connection error"*. Para voltar ao comportamento antigo,
   defina `PLUGGY_FORCE_OAUTH_BROWSER=false`.
4. **Falar com a Pluggy** (suporte) informando: o nome da instituição, o horário e a mensagem
   acima. É a Pluggy quem tem o log do lado do banco — e, sem um `itemId`, eles não conseguem
   analisar (o doc de *Reporting Issues* pede o código do erro ou um print da tela).

O mesmo vale para o `ErrorCode:` genérico do widget: o erro real aparece no console e, quando
o item chega a ser criado, em `GET /api/admin/pluggy-check?itemId=<id>` (`status`,
`executionStatus` e `error`).

## 8. Mercado Pago (recurso pessoal, só na sua implantação)

A integração com o Mercado Pago é **privada do dono**. Ela usa a API do próprio Mercado Pago
(fluxo `client_credentials`, sem OAuth e sem consentimento) e, na versão comercializada,
sai **desligada** — os demais usuários não veem o card nem conseguem chamar os endpoints.

1. Crie uma **Application** em <https://www.mercadopago.com.br/developers/panel/app> e copie
   **Client ID** e **Client Secret**.
2. Em `backend/.env` (apenas na sua implantação):
   ```
   MERCADOPAGO_ENABLED=true
   MERCADOPAGO_CLIENT_ID=...
   MERCADOPAGO_CLIENT_SECRET=...
   MERCADOPAGO_OWNER_EMAILS=seu-email@gmail.com
   # opcional e mais estável que o e-mail (é o `sub` do Supabase):
   MERCADOPAGO_OWNER_USER_IDS=<seu-user-id>
   ```
   e reinicie a API. Como alternativa ao par de credenciais, `MERCADOPAGO_ACCESS_TOKEN`
   aceita o Access Token do painel.
3. No app: **Importar → Mercado Pago**. O card **aparece só para o dono** e tem um menu (⋮) com
   duas ações:
   - **Importar do Mercado Pago** (backfill): consulta a API pela janela escolhida — **Última
     hora / Último dia / Último mês / 3 meses / 6 meses / 1 ano / 5 anos**, agrupadas no seletor
     entre *Recentes* e *Histórico* (as curtas usam o instante exato, para conferir um Pix
     recém-caído) —, traz o que falta, preenche a **hora** dos lançamentos existentes e atualiza o
     saldo. É o que cria a conta na primeira vez.
   - **Atualizar histórico**: agrupa numa **nova linha** do Histórico de importações os
     lançamentos que o **tempo real** (webhook) trouxe e ainda não foram documentados. Não
     consulta o provedor. A linha é expansível e mostra nome de origem, data e hora.
   - **Ajuste de lastro (automático)**: se alguma conta ficar com saldo **negativo** porque o
     dinheiro já estava nela antes da janela importada, o app cria o lançamento **"Ajuste de
     saldo"** (categoria de sistema *Ajuste*) logo depois de importar — numa conta de
     investimento/Pote é o **par** receita + transferência (§59). O lançamento aparece em
     **Transações** na hora e o modal diz quantas contas foram ajustadas. Se você **desfazer** a
     importação, o ajuste vai **junto** (ele não fica órfão na conta).

   As transações novas entram sozinhas pelo webhook (veja abaixo); o menu só *documenta* o que
   chegou, de onde dá para ver e desfazer cada lote.

### Regras que evitam surpresa

| Situação | O que acontece |
|---|---|
| `MERCADOPAGO_ENABLED` ausente/`false` | O card não aparece e `/api/mercadopago/*` responde **404** |
| Função ligada, mas **sem dono configurado em produção** | **Ninguém** usa (negar por padrão) — evita expor a função por esquecimento |
| Outro usuário logado chama `/api/mercadopago/sync` | **403** (as credenciais são globais, então a trava é no servidor) |
| Sincronizar de novo | Atualiza o saldo e **não duplica** o extrato (idempotência por `externalId`); também preenche a **hora** dos lançamentos já existentes |
| O que entra no Histórico | A chegada em **tempo real** não cria linha: ela nasce na ação **Atualizar histórico**, uma linha por clique com tudo o que ainda não foi documentado. **Importar do Mercado Pago** cria o lote do que ela trouxe |
| O saldo da conta | E calculado pela soma das movimentacoes importadas (a API publica do Mercado Pago nao expoe o saldo da carteira) |
| Saldo da conta NEGATIVO | O dinheiro que ja existia ANTES da janela importada nao aparece — o numero fica negativo sem lancamento que o explique (§61). O sync **sinaliza** e o app **cria o ajuste AUTOMATICAMENTE logo depois do import** (categoria de sistema **"Ajuste"**): numa conta de investimento/Pote vira o **par** receita + transferencia (§59) e o lancamento aparece em **Transacoes** na hora. Fora do app: `node scripts/python-do-venv.mjs scripts/ajustar-lastro.py --apply` (**e `--remover-orfaos --apply` para tirar o ajuste que ficou sem causa**). **O ajuste segue o lote:** o **Desfazer** da importacao leva o ajuste junto (nunca fica "dinheiro do nada") e a sincronizacao seguinte o recria. |
| O que a sincronizacao traz | Os **pagamentos** em que voce aparece como pagador (saida) ou recebedor (entrada) — Pix, boleto, cartao e saldo. O **saldo da carteira** e movimentacoes que nao sao pagamento (retirada para banco) nao sao expostos pela API; para isso use o **Open Finance (Pluggy)** |
| Transferencia entre contas proprias | Entra com a categoria **"Transferências"** (criada na primeira vez, e uma categoria normal: renomeie ou troque no lançamento quando quiser) e com o rastro **"Identificada pelo app"**. Aplica-se a `money_transfer`, a **Pix recebido de banco** (carga da carteira) e às movimentações entre o **saldo** e um **Pote** do Mercado Pago (`partition_transfer` com pagador = recebedor: **aporte** sai do saldo para o pote e **resgate** volta — nunca entra em Receitas/Despesas, §60) |
| Atualizacao em tempo real | Registre em *sua aplicacao → Webhooks → Pagamentos* a URL `https://<sua-api>/api/mercadopago/webhook?secret=<SEGREDO>` e defina `MERCADOPAGO_WEBHOOK_SECRET` no backend. O modal mostra o selo **"Tempo real ativo"** com o último aviso recebido (`/mercadopago/status`). Sem o segredo o webhook aceita qualquer chamada (mas nunca cria nada a partir do corpo) |
| Primeira transacao em tempo real | Defina `MERCADOPAGO_OWNER_USER_IDS` (o `sub` do Supabase) para o webhook **criar a conta sozinho**; sem isso a conta nasce na ação **Importar do Mercado Pago** e, até lá, as notificações são ignoradas |
| Compra no cartao | **Nao vira fatura** (`cardId` fica vazio, de proposito): o saldo da conta ja e a soma das movimentacoes, entao marcar a compra num cartao contaria a mesma despesa duas vezes |
| Categorizacao persistente | Categorizar um lancamento uma vez da a opcao de "sempre categorizar este estabelecimento/pessoa" (ver §9). A regra vale no Mercado Pago **e** no Open Finance, e sobrevive a mudanca da legenda |

### Atualização em tempo real (webhook)

O webhook faz o lançamento aparecer **no momento da transação**, sem esperar nada: a transação é
criada e as telas abertas recarregam pelo canal de tempo real (WebSocket). O endpoint é público e
trata o corpo como não confiável — usa o id apenas para **buscar** o pagamento na API.

O lançamento entra **sem linha no Histórico**: a linha é criada depois pelo menu ⋮ →
**Atualizar histórico**, que agrupa numa única linha expansível tudo o que chegou e ainda não foi
documentado. A linha mostra **nome de origem, data e hora** (a hora vem de `occurredAt`).

A **conta** é criada automaticamente pelo webhook quando o dono é resolvível sem ambiguidade
(`MERCADOPAGO_OWNER_USER_IDS` + um único workspace) — é o que faz o tempo real valer desde a
primeira transação; sem isso, ela nasce no **Importar do Mercado Pago**.

> O **Simular** do painel envia um id fictício: o webhook responde `200 {"ignored": true}`
> (não há o que importar e nada a reenviar). Só uma transação **real** cria lançamento — e a
> primeira também cria a conta do Mercado Pago, se `MERCADOPAGO_OWNER_USER_IDS` estiver definido.
> Falha de rede/5xx continua **502**, para o Mercado Pago tentar de novo.

### Pix recebido na carteira (o que o webhook não cobre)

O tópico **`payment`** cobre **eventos da aplicação** (Checkout Pro/Transparente, Bricks,
Assinaturas, Point, Wallet Connect). Um **Pix recebido direto na carteira não é evento da
aplicação** — logo, **não gera notificação**. Ele entra pela ação **Importar do Mercado Pago**
(`POST /api/mercadopago/sync`, restrita ao dono), com a janela que você escolher (`hours` ou
`days`); a partir daí o tempo real cuida das próximas.

### Status do pagamento muda depois da importação (captura e estorno)

O Mercado Pago **altera o status** de um pagamento depois dele já existir — e o app agora
acompanha. Antes, o lançamento ficava **"Pendente" para sempre**: fora do Total (que conta o
realizado) e fora do saldo, mesmo com o dinheiro já tendo saído da conta.

O caso comum é o **cartão de débito**: o pagamento nasce `authorized` / `pending_capture` (valor
**autorizado**, ainda não **capturado**) e só vira `approved` na captura — às vezes dias depois. O
app **relê o status** a cada **Importar do Mercado Pago** (`POST /api/mercadopago/sync`) **e** a
cada notificação do webhook:

| O que o provedor diz | Como o lançamento fica |
|---|---|
| `approved` | **Pago** — entra no Total e no saldo |
| `authorized` / `pending` / `in_process` | **Pendente** (previsto) |
| `refunded` / `charged_back` / `cancelled` / `rejected` / estorno total | **Cancelado** — o valor volta ao saldo |

Regras da reconciliação: casa pelo `externalId` (`mp-…`) e **só** em lançamentos de origem
`mercadopago` (arquivo, Open Finance e manual **nunca** são tocados); muda **apenas** o `status`
(valor, data, descrição e categoria não se reescrevem); vale inclusive para lançamento já
**conciliado** — o `status` é um fato do **provedor**, não um campo do usuário.

Num pagamento **parcelado** a regra é **por parcela**: a compra pode estar `approved` e a parcela
que ainda não venceu continua **pendente** (o dinheiro dela não saiu). Tratar `approved` como
"todas pagas" adiantaria dinheiro e apagaria os Parcelamentos Futuros.

### Um registro ruim não derruba o lote (transação × SAVEPOINT)

Cada pagamento é preparado e gravado de forma **isolada**, e cada tentativa roda dentro de um
**SAVEPOINT** (`db.begin_nested()`):

- **Preparação** (`_preparar_pagamentos`): primeiro o lote inteiro (rápido); se algo estourar, o
  servidor reprocessa **pagamento por pagamento** — o que dá para ler entra, o que não dá vira
  `transactionsErrored` no resumo (com o `traceback` no log).
- **Gravação** (`ingerir_candidatos`): a mesma ideia **por linha** — uma linha inválida não leva as
  outras junto.
- **Etapas acessórias** (preencher a hora, reconciliar o `status`, recalcular o saldo, pareamento e
  conciliação cruzada): também blindadas; uma falha ali fica no **log** e o lote já gravado
  permanece.

**Por que o SAVEPOINT é obrigatório (e não basta um `try/except`)**: no **PostgreSQL** um erro em
qualquer instrução **aborta a transação inteira** — sem o savepoint, *todas* as consultas seguintes
falham em cascata e a requisição termina em **500** ("Erro interno no servidor"), mesmo com o
`try/except` no lugar. Era exatamente o que acontecia ao sincronizar uma janela com **mais de um**
pagamento (ex.: *Último dia*), enquanto *Última hora* — que às vezes não devolve nenhum pagamento —
passava. No SQLite (onde os testes de backend rodam) o erro **não** aborta a transação, por isso o
defeito só aparecia em produção.

Se, ainda assim, a gravação do lote falhar por completo, a resposta é **502** com a mensagem
*"Os pagamentos foram lidos, mas o lote não pode ser gravado…"* — nunca o 500 genérico.

**Idempotência (importar de novo não duplica)**: cada pagamento tem `externalId` (`mp-<id>`; e
`mp-<id>-<n>` quando parcelado). Antes de importar, o servidor carrega os `externalId` já existentes
no workspace e **pula** o que já está lá (`transactionsSkipped`). O que você **desfez** também é
respeitado (`transactionsIgnored`) — só a opção *Trazer de volta* reverte isso.

### O nome da conta é seu (o sync não reescreve)

A conta do Mercado Pago é **criada** pela sincronização, mas **nome, instituição, tipo, cor, ícone e
moeda** são a sua organização. Depois de renomear a conta no formulário (Contas), ela **continua com
o seu nome** nas sincronizações seguintes — antes, `setattr` de todo o mapeamento a renomeava de volta
para "Mercado Pago" a cada sync.

É a mesma regra do §50 aplicada à conta, e vale igualmente para o **Open Finance**: o provedor cria,
não reescreve. O que a sincronização mantém atualizado é a **identidade** (`externalId`) e o **saldo**
(no Open Finance, pela `conciliar`/§51). A regra mora em `backend/app/domain/accounts.py`
(`CAMPOS_DA_ORGANIZACAO`) e é coberta por `backend/tests/test_accounts.py`,
`test_mercadopago.py` e `test_openfinance.py`.

### Rodar a importação sem você clicar (operador / cron)

A ação **Importar do Mercado Pago** exige você logado. Para um conserto pontual ou para manter o
extrato em dia sozinho, existe o caminho do **operador**:

```
POST https://<sua-api>.onrender.com/api/admin/mercadopago-sync      # header X-Admin-Key
```

Ele usa as credenciais do servidor e a **conta já sincronizada** (não recebe nada no corpo: o
workspace vem dela) e devolve o mesmo resumo da ação manual — incluindo `statusUpdated`. É o
gancho de um **cron** (do host ou do GitHub Actions): como o Mercado Pago só avisa das vendas,
as suas compras **nunca** geram webhook e dependem dessa varredura.

> **O PULL periódico pelo cron foi removido** — junto com o endpoint `POST|GET
> /api/mercadopago/pull`, a telemetria `pull` do `/api/admin/mercadopago-check` e o `PULL_HORAS`.
> Motivo: era uma peça externa a mais para manter (job + `X-Admin-Key` no header) e o ganho era
> apenas não esperar até a próxima abertura do app. Hoje a implantação **não depende de nenhum
> cron job**: toda importação do provedor é uma ação do app. Numa implantação antiga, o job
> externo pode ser apagado do painel do cron.

> No plano gratuito o Render hiberna: a primeira requisição depois disso demora (o app mostra
> *"Acordando o servidor…"* e repete sozinho — `src/lib/retry.ts`). Sem o cron, a primeira
> notificação do webhook depois da hibernação pode falhar; o Mercado Pago reenvia por um período.

Para conferir o acesso da aplicação aos endpoints de conta **de dentro do servidor**:

```
GET /api/admin/mercadopago-check   (com o header X-Admin-Key)
```

A resposta mostra `usuario`, `saldo` e `movimentos` como `ok`/`erro` — nunca segredo ou token.
Se o Mercado Pago recusar o acesso às movimentações, é aqui que a mensagem real aparece.


## 9. Categorização persistente (Mercado Pago e Open Finance)

Categorizar o mesmo estabelecimento (ou a mesma pessoa do Pix) toda semana é trabalho
repetido — e a legenda que o provedor manda muda ("UBER *TRIP 123" hoje, "Uber do Brasil"
amanhã). Para resolver isso, ao editar um lançamento o app oferece **"Categorização
permanente"**: sempre categorizar aquele **estabelecimento**, **pessoa** ou **instituição**
do mesmo jeito.

### O que entra na regra
A sincronização guarda, em cada lançamento, os **fatores de contraparte** que o provedor
entrega de forma ESTRUTURADA (não há classificador de texto):

| Fator | Mercado Pago | Open Finance (Pluggy) |
|---|---|---|
| `merchant` (estabelecimento) | `additional_info.items[].title` | `merchant.name` / `businessName` (id = CNPJ) |
| `person` (pessoa) | nome do pagador/recebedor, quando vem no objeto | `paymentData.payer`/`receiver.name` (id = documento) |
| `institution` (instituição) | banco do `point_of_interaction` (quando exposto) | `paymentData.*.routingNumber` → de/para de bancos |

Quando pagador e recebedor são a **mesma pessoa** (transferência entre contas próprias — Pix
do dono para outro banco, carga da carteira), o nome não discrimina: o fator usado é a
**instituição** e, quando o provedor não expõe nada, o fator é `unknown` (o nome de origem).

### A palavra da regra (quem escolhe é você)

A regra case pelo **texto que você escolher** — palavra simples (`Netflix`, `Uber`) ou frase
(`saldo mercado pago`). O app **não julga** o nome: ele mostra o efeito e obedece.

- **Teto de 120 caracteres** — o mesmo da legenda que o provedor envia. Acima disso uma chave
  nunca casaria; a tela conta os caracteres (`N/120`) e o servidor recusa com **422**
  explicando. O texto é **limpo** (uma linha, sem espaços repetidos), nunca truncado.
- **Aviso de rótulo de instrumento** — quando a palavra é o nome de um **meio de pagamento**
  ("Pix", "Saldo Mercado Pago", "TED", "Cartão de crédito"...), a tela avisa que ela tende a
  alcançar lançamentos de contrapartes diferentes. É só aviso: se for o que você quer, siga.
- **Alcance antes de aplicar** — a tela mostra quantos lançamentos já existentes a palavra
  pegaria, com a divisão por tipo ("8 lançamento(s): 7 despesa(s) · 1 receita(s)") e exemplos de
  nomes. Usa o **mesmo motor** do casamento (`chaveCasa`/`categorization._casa`).
- **Vale para** despesas, receitas ou ambas — explícito, em vez de implícito.
- O casamento é: nome **igual**, nome **contido** (a partir de 4 caracteres, nos dois sentidos)
  ou **muito parecido** (Jaccard ≥ 0,6). Assim `saldo` alcança `saldo mercado pago` e
  `UBER *TRIP BRASIL` continua casando a regra `Uber do Brasil` (via aliases aprendidos).
- A mesma validação vale para a ação em lote (*Transações → Tornar permanente*), que antes não
  passava por checagem nenhuma.

Implementação: `backend/app/domain/categorization.py` (`LIMITE_DA_CHAVE`, `texto_da_chave`,
`validar_chave`) e `src/lib/categorizer.ts` (`LIMITE_DA_CHAVE`, `validarChaveDaRegra`,
`textoDaChave`, `chaveCasa`, `alcanceDaRegra`, `ehRotuloEstrutural`). Há teste de **paridade** do
teto entre servidor e navegador (`backend/tests/test_naming_parity.py`).

### Como a regra é lembrada
- aponta para o **`categoryId`**, nunca para o nome da categoria: renomear não quebra a regra
  e **não deixa nome antigo persistido**;
- casa por identidade estável (CNPJ/documento/id) quando existe; senão pelo nome
  **normalizado** + aliases já vistos + similaridade — por isso sobrevive à mudança da legenda;
- vale nos dois provedores (`source` vazio); dá para restringir a um provedor.

### O mesmo tratamento em qualquer origem
O casamento das regras é o MESMO no Mercado Pago, no Open Finance e no arquivo:

- mesma ordem (regra → categoria do provedor → **aprendido** → palavras-chave → primeira do tipo);
- mesma chave normalizada, mesmos aliases e mesma similaridade (≥ 0,6);
- regra com `source` só vale para aquela origem; sem `source`, vale para todas;
- o **aprendizado de aliases** roda na sincronização: a variante de legenda que casou fica
  guardada na regra (só fatores do mesmo tipo — a instituição não entra no alias da loja).

Como o arquivo **não tem** campo estruturado (não há CNPJ nem nome de pagador num OFX/CSV), o
fator dele é sempre `unknown` (a descrição): o tratamento é o mesmo, o dado é que é mais pobre.
O import por arquivo também grava o **rastro da categoria** — `rule`, `learned`, `keyword`,
`fallback` ou `manual` —, igual ao que o backend grava na sincronização.

### Efeito no histórico
Ao marcar a opção, o usuário escolhe se aplica também aos lançamentos anteriores. A
reclassificação **nunca sobrescreve** uma categoria definida à mão (`categorySource=manual`).

### Transferência ensinada (§47)
Ensinar uma **transferência entre contas próprias** é uma regra como as demais, mas com o que
basta para reconhecê-la: **`type="transfer"`** e a **conta de destino** (`toAccountId`). A partir
daí, toda importação cujo nome casar entra como `transfer` **já apontando para essa conta** — o par
origem/destino fica rastreado sem reensinar. Dois cuidados:

- a regra de transferência casa **qualquer direção**: a ponta única importada entra como
  receita/despesa e é a regra que corrige essa leitura (a direção não é fato do extrato);
- com **"Aplicar também aos lançamentos anteriores"** marcado, os lançamentos JÁ GRAVADOS de mesmo
  nome também são convertidos — e o **saldo é reacertado** (o efeito antigo é revertido e o da
  transferência, aplicado: débito na origem, crédito no destino). Uma despesa que era transferência
  mantém a origem debitada e credita o destino; uma receita deixa de somar na origem e passa a ser
  saída dela (igual às importações futuras);
- o que você **assumiu à mão** não é convertido (`userEdited`) e contas sincronizadas pelo Open
  Finance não são tocadas (§48 — quem manda no saldo delas é o banco).

No modal, a **conta de origem** de um lançamento importado é fato (travada); a **conta de
destino** é sua organização e continua editável.

**Destino IGUAL à origem NÃO é neutralidade.** O app trata a transferência com a mesma conta nas
duas pontas como **crédito sem contrapartida** (§47): o valor **ENTRA** na conta e conta como
**RECEITA** (somando no Saldo), porque a outra ponta não é uma conta do app. É o formato legítimo
do dinheiro que veio de **fora** (resgate do cofrinho, carga da carteira) — mas, se o dinheiro apenas
mudou de lugar, o destino tem de ser **outra** conta (o aporte ao cofrinho, por exemplo). A tela
avisa antes de salvar (`TransactionFormModal`) e o servidor devolve o mesmo aviso na resposta da
regra (`warning`) — aviso, nunca bloqueio.

**As duas contas ensinadas formam um PAR, e o PAR é SIMÉTRICO.** Quando a regra ensina origem **e**
destino, o app reconhece o sentido em **cada** lançamento sincronizado: dinheiro que **saiu** da
conta do provedor **entra** na outra conta do par (e o inverso também vale). Assim a mesma regra
serve para a carga do cofrinho na carteira e para o resgate da carteira no cofrinho — cada um cai no
seu lado, sem reensinar. Com **uma** conta ensinada, nada muda: a ponta informada continua valendo
literalmente; e "Aplicar aos lançamentos anteriores" grava o par como você o ensinou (é uma
declaração sua).

> **Caso real (set/2026):** 157 lançamentos "Saldo Mercado Pago" (R$ 6.143,72, cofrinho → carteira)
> foram ensinados apontando para a **mesma** conta: o Dashboard passou a somar R$ 8.763,18 de
> receitas no mês em que a tela de Recebimentos mostrava R$ 2.619,46 (e o Resultado, R$ 7.739,74).
> A correção foi ensinar a **origem** (o cofrinho) e o **destino** (a carteira) e registrar o
> **ponto de partida** do cofrinho (receita de sistema "Saldo inicial" numa conta corrente + aporte
> para a conta de investimento) — o mês fechou com **R$ 2.619,46 · R$ 1.023,44 · R$ 1.596,02**.

> Se o nome variar entre importações, ajuste a **palavra da regra** (ou confie nos aliases
> aprendidos/regex de normalização) — como em qualquer regra de categorização.

### Excluir e renomear categoria
- **Excluir** remove o que foi persistido DAQUELA categoria: as regras de categorização e os
  orçamentos. Os lançamentos continuam (são histórico), mas ficam sem categoria.
- **Renomear** é seguro por construção: as regras apontam para o id.

### Onde ver e desfazer
Em **Categorias → Categorização permanente** ficam as regras, com pausar/reativar e excluir.

### Limites
O objetivo é **mitigar** a ambiguidade, não eliminá-la: a API do Mercado Pago não expõe o nome
do banco em todo Pix, e a categoria do banco na Pluggy depende do plano Pro. Nesses casos a
regra cai para a legenda, e o usuário decide.

Outro ponto (**resolvido na §48**): o de/para de palavras-chave apontava para o **nome** das
categorias padrão — e renomear uma delas "quebrava" o heurístico embutido. Agora a resolução
prefere a **chave estável** (`categories.categoryKey`, ex.: `alimentacao`), preenchida no seed e
migrada por backfill: renomear a categoria **não** afeta o heurístico. Categorias criadas pelo
usuário ficam com a chave vazia e continuam resolvendo pelo nome (quando houver correspondência).

### Dicionário de palavras-chave: agora é DADO (§P12)
O de/para *palavra → categoria* saiu do código e virou uma tabela do banco, **`categoryKeywords`**,
semeada pela migração `a2c4e6b8d0f1` (e recriada por **Restaurar padrões** quando estiver vazia).
É um dado de **referência compartilhado** (sem dono, como `institutions`), servido por
`GET /api/categoryKeywords` — a MESMA lista que o servidor e o navegador leem.

- **Identidade:** cada linha aponta para a **chave estável** (`categoryKey`, ex.: `compras`),
  nunca o nome — renomear a categoria continua funcionando;
- **Ordem = prioridade:** o campo `priority` decide (menor primeiro), então "mercado livre"
  vence "mercado";
- **Tipo:** `type` limita a palavra a receita/despesa (`both` vale para os dois);
- **Desligar sem apagar:** `active=false` tira a palavra do jogo;
- **Corrigir uma palavra** é editar UMA linha (`PUT /api/categoryKeywords/{id}`), sem publicar
  código — vale para o servidor e para o navegador no próximo carregamento.

A precedência da categoria é única e vale para **todas** as origens:
`manual > rule > provider > learned > keyword > fallback`. O `learned` reaproveita a categoria de
um lançamento com a mesma descrição e tipo (o servidor também grava — não é exclusivo do import
por arquivo); o `fallback` é a primeira categoria do tipo.

## 10. Origem e rastreabilidade do lançamento (§46)

Todo lançamento guarda **de onde veio** em `Transaction.source`: `manual`, `ofx`, `csv`,
`xlsx`, `pdf`, `mercadopago`, `openfinance` ou `recurrence`. Com isso:

- o filtro **"Importadas"** e a **Conciliação** passam a enxergar também o que vem do
  Mercado Pago e do Open Finance. Antes isso dependia de uma tag (`importado`) e do
  `importJobId`, que **só o import por arquivo** gravava — as sincronizações não;
- o **lote** (`importJobId`) agora é gravado por todas as origens, inclusive pelo **webhook**
  do Mercado Pago (que cria o próprio lote em tempo real). Assim o *Desfazer* e o Histórico
  rastreiam qualquer lançamento, tenha ele vindo de arquivo, de sincronização ou de webhook;
- todo lançamento importado nasce `reconciled = false`, ou seja, entra na fila de conferência;
- o mapa formato → origem é **único** (`domain/ignored.ORIGEM_POR_FORMATO`), usado tanto pelo
  lançamento quanto pelo registro de "desfeitos";
- o **Histórico de Importações** passa a ser a superfície de **consulta em lote** de todas as
  origens: cada lote abre (expansível) e mostra **Nome de origem × Nome atual** (do
  `originalDescription`, §53), a **categoria e de onde ela veio** (`categorySource`) e as
  **possíveis correspondências** (`possibleItems`) que não viraram transação. A consulta é
  **derivada** do próprio lançamento — `transactions.filter(t => t.importJobId === job.id)` —
  sem endpoint e sem coluna nova.

### Migração obrigatória
O `create_all` do boot **não altera tabela existente** — as colunas novas só existem depois
de aplicar a migração:

```
alembic upgrade head
```

A revisão `c9d1f0a4b2e7` cria a coluna `source` (+ `counterparties` e `categorySource`, §9),
cria a tabela `categoryRules` **com RLS por dono** e faz o **backfill** da origem dos
lançamentos que já existem: lote → formato do lote; `externalId` começando com `mp-` →
mercadopago; demais ids externos → openfinance; `recurrenceId` → recurrence; o resto fica
`manual`.

## 11. Transferência entre contas próprias (§47)

Movimentação entre contas do **mesmo titular** (Pix para outro banco seu, carga da carteira).
O tratamento depende de quantas pontas o app conhece:

| Pontas conhecidas | Tratamento | Entra em Receitas/Despesas? |
|---|---|---|
| **Duas** (as duas contas estão no app — pareamento) | `transfer` | **Não** — o dinheiro só mudou de lugar |
| **Uma só** (o outro banco não está no app) | **receita** (entrou) ou **despesa** (saiu), com a categoria "Transferências" como marca | **Sim** — não há como anular a entrada/saída |

O pareamento das duas pernas (`transferGroupId`, §52) roda no fim de **qualquer** importação —
arquivo, Mercado Pago e Open Finance. Quando as duas pontas estão no app, elas viram UM
`transfer` (neutro nos totais) sem mexer no saldo; quando só uma é conhecida, vale o segundo
caso acima: o valor aparece nos totais e fica identificável/reclassificável.

- o usuário pode **reclassificar** quando quiser (trocar tipo e categoria);
- o saldo da conta **sempre** reflete o lado conhecido.

### Como a direção é representada (transferência de uma ponta)
O provedor conhece só **um lado**:

| Situação | `accountId` (origem) | `toAccountId` (destino) |
|---|---|---|
| **Saiu** da conta (ex.: Pix do MP para o seu banco) | preenchido | vazio |
| **Entrou** na conta (ex.: carga da carteira) | vazio | preenchido |

O `apply_effect` (`domain/balances.py`) ajusta os dois lados — **o frontend não recalcula o
saldo** (§F1): ao escrever, ele recarrega as contas e exibe o número devolvido pelo servidor. O
saldo da carteira do Mercado Pago (`saldo_das_movimentacoes`, no mesmo módulo) considera origem
**e** destino — o que é obrigatório para uma transferência ganhar saldo no lado do destino.


> Sem a outra conta conectada, a soma **global** parece variar nesse valor (o app ainda não
> conhece o outro lado). Quando o banco for conectado, o valor passa a fechar sozinho.

### E quando o outro lado não está em nenhuma conta do app?
Decisão (§47): nesse caso a movimentação **não** é tratada como `transfer`. Ela é
classificada pela **direção** — **receita** quando o dinheiro entrou, **despesa** quando
saiu —, identificada pela categoria **"Transferências"** para o usuário reconhecer e
reclassificar. (A subcategoria dedicada "Transferência" é o passo seguinte, no mesmo lugar
onde a categoria é criada.)

Exemplo: a carteira recebe um Pix de R$ 200 de um banco que **não** está conectado no app:

| Onde | Efeito |
|---|---|
| **Saldo da carteira** | +R$ 200 |
| **Receitas** | +R$ 200 (com a subcategoria "Transferência") |
| **Soma global das contas do app** | +R$ 200 |

Faz sentido: sem as duas pontas não há como anular a entrada, então o valor é uma receita
que o usuário identifica como transferência — e pode reclassificar quando quiser.

### Como o sistema sabe se é "uma ponta" ou "duas"?
A **natureza** (é transferência) vem do provedor: `money_transfer` / Pix de carga no Mercado
Pago, pagador = recebedor no Open Finance.

Já a existência da **outra ponta** só dá para afirmar **pareando as pernas** — mesmo valor,
direção oposta, datas próximas e contas diferentes (`transferGroupId`). Com as duas pontas
conhecidas (os dois bancos conectados), a movimentação é `transfer` e **não** entra em
receita/despesa: o dinheiro apenas mudou de conta.

> Enquanto o pareamento não existir, o padrão é o de **uma ponta**: receita/despesa
> identificada pela categoria "Transferências". Conectar o banco no Open Finance é o que faz
> o sistema reconhecer as duas pontas e passar a tratá-las como transferência.

## 12. Quem manda no saldo de cada conta (§48)

Para o fluxo ser **um só** em qualquer origem, a conta diz de quem é o saldo
(`balanceSource`):

| `balanceSource` | Contas | Efeito dos lançamentos no saldo |
|---|---|---|
| `app` (padrão) | manual, arquivo (OFX/CSV/Excel/PDF), Mercado Pago, recorrência | o app **soma** (entra/sai) |
| `institution` | contas do **Open Finance** | o app **não** soma — quem manda é o banco |

Isso é o que permite:
- **mover** um lançamento de uma conta para outra (mudando a conta na edição) sem corromper o saldo;
- **editar/excluir** um lançamento importado sem o saldo desandar até a próxima sincronização;
- **importar um arquivo para uma conta conectada** sem contar o saldo duas vezes — as compras
  entram no extrato e nos totais, mas o saldo continua sendo o do banco.

> O Mercado Pago é `app` **calculado**: a API não informa o saldo, então o app refaz a soma
> das movimentações a cada sincronização.

> **Posse do número (§F1).** Quem **grava** o saldo é o SERVIDOR (`backend/app/domain/balances.py`:
> `apply_effect` para o efeito de cada lançamento e `saldo_das_contas_correntes` para o Saldo do
> produto — só contas `checking`, acumulado). O frontend **não calcula** saldo: ao escrever, ele
> recarrega as contas (`accounts.refresh()`) e exibe o número devolvido; o CRUD genérico
> **descarta** `balance` e os anexos de divergência vindos do cliente (`DOMAIN_FIELDS` em
> `backend/app/routers/generic.py`). O formulário de conta continua editando nome, instituição,
> tipo, cor e moeda — o que saiu foi só o saldo.

### Conta padrão
Em **Contas**, o botão de marcar define a **conta padrão**. Ela é usada como valor inicial na
**importação por arquivo** e nos cadastros rápidos (antes o app sempre caía na primeira conta
da lista) e fica guardada no perfil do usuário.

### Migração
A revisão `d4e7b2c9a1f3` cria as duas colunas (`accounts.balanceSource` e
`userProfile.defaultAccountId`) e faz o backfill do `balanceSource`: contas com `externalId`
começando com `mp:` ficam `app`; as demais com `externalId` (Open Finance) ficam
`institution`; o resto é `app`.

A revisão `e8f1a3b6c2d9` cria `categories.categoryKey` (a chave estável do heurístico de
palavras-chave) e faz o backfill pelos nomes canônicos do seed.

## 13. Contas a Receber entram no fluxo (§49)

Marcar um recebível como **recebido** agora **lança a receita** — antes ele só mudava de
status e o dinheiro entrava "pela porta dos fundos": o extrato, as receitas, o DRE, o
dashboard e o saldo não sabiam de nada.

- A receita entra na **conta padrão** (§48) e na primeira categoria de receita;
- o `externalId` é `recv:<id do recebível>` — é a **chave de idempotência**: marcar como
  recebido duas vezes **não duplica** o lançamento;
- a origem do lançamento é `receivable` ("Conta a Receber"), então o painel **Origem** (§46)
  mostra de onde ele veio e a lista de Transações não o trata como importado.

> O caminho inverso (desmarcar "recebido") **não** apaga o lançamento automaticamente: ele é
> um lançamento normal a partir dali e pode ser editado/excluído à mão.

### Custos por centro de custo na DRE (§49)
A DRE passou a exibir o **rateio gerencial** das despesas do mês por **centro de custo**
(da maior para a menor). Ele **não altera nenhuma linha do resultado** — o total de despesas
continua o mesmo; serve para responder "onde o custo foi consumido". Lançamento **sem** centro
de custo fica fora do rateio, e um centro excluído aparece como "Centro removido".

### Distribuição de lucros também entra no fluxo (§49)
Registrar uma distribuição agora **lança a retirada**: pergunta a **conta de origem**, exige a
**categoria** e oferece a **subcategoria** — o **submotivo** (custo, pró-labore, retirada...).

Como só conhecemos **uma ponta** (a conta do sócio não está no app), o lançamento entra como
**despesa**: afeta o saldo, aparece nos totais e na DRE. Quando as **duas pontas** forem
conhecidas, continua sendo `transfer` — a mesma lógica da área pessoal. O `externalId`
`profit:<id>` é a chave de idempotência (registrar duas vezes **não** duplica).

### §50 — Dado importado é FATO (vale no Pessoal e na Empresa)
Um lançamento que veio de fora (OFX/CSV/Excel/PDF, Mercado Pago, Open Finance) **aconteceu**.
Depois de importado, só duas coisas podem ser ajustadas:

| Pode alterar | Não pode alterar (fato) |
|---|---|
| **Título** (descrição) | Valor |
| **Categorização** (categoria, subcategoria, centro de custo) | Data |
| Anotações (tags, observações, Fixa/Recorrente) | Tipo (receita/custo/transferência) — **exceto** na transferência entre contas próprias, §47 |
| **Situação** (pago/pendente/atrasado) e a Conciliação (conferido/a conferir) | Conta/cartão de origem |

**A situação (`status`) não é fato.** Corrigir "pendente → pago" (ou o inverso) é decisão do dono
do dado: valor, data e contraparte continuam os mesmos, e o **saldo acompanha** (despesa paga sai
da conta; pendente não sai). A correção marca o lançamento como **assumido** (`userEdited`) — num
lançamento do **Mercado Pago** isso é o que impede a próxima sincronização de desfazer a sua
escolha (a mesma regra do §50: o que você assumiu vence).

O backend **recusa** a alteração de um fato com `409` e a recusa acontece **antes** de mexer no
saldo (para nada ficar pela metade). A tela aplica a mesma regra: o `TransactionFormModal`
devolve os fatos originais ao gravar e avisa no painel *Origem*.

**Por que isso importa:** é o que permite reprocessar lançamentos antigos — pareamento de
transferências, deduplicação cruzada, reaplicação de uma regra de categorização — sem reescrever
a história nem desfazer a sua escolha. O lançamento em que você mexeu no título/categoria é
marcado com **`userEdited`** e passa a ser intocável por qualquer reprocesso.

Implementação: `backend/app/domain/provenance.py` (`is_imported`, `fact_changes`,
`assert_editable`, `mark_user_edited`) e, no frontend, `src/lib/transactionSource.ts`
(`FACT_FIELDS`, `isLockedFact`, `keepFacts`). Migração: `f1a2b3c4d5e6` (coluna
`transactions.userEdited`).

**A exceção (§47): o TIPO da transferência entre contas próprias.** Quando o provedor diz que o
dinheiro apenas mudou de conta (money transfer, Pix recebido de banco, pagador = recebedor), o
lançamento entra como **ponta única** — receita ou despesa — porque a outra conta o app não
conhece. Ali a direção é **leitura nossa, não fato do extrato**: o **tipo pode ser ajustado**
por você (inclusive virando `transfer`, escolhendo a conta de **origem** e a de **destino**). Valor
e data continuam fatos; a conta de origem ATUAL é organização (o valor ORIGINAL fica em
`originalAccountId`).

A marca nasce na **coleta** (`transferencia-interna` na tag, gravada por
`domain/mercadopago.mapear_pagamento` e `domain/openfinance.mapear_transacao`); os lançamentos
importados antes dela são reconhecidos pela **chave estável da categoria "Transferências"**
(`categoryKey`), sem migração de dados. Mexer no tipo marca o lançamento como **assumido**
(`userEdited`) — o pareamento (§52) e o reprocesso não desfazem a sua escolha. A categoria
desses lançamentos tem rastro próprio: **`detected`** ("Identificada pelo app"), porque não veio
de palavra-chave nem de "primeira do tipo".

### §51 — Diagnóstico de divergência de saldo
O saldo de uma conta conectada vem do **banco**. O app guarda a última foto que ele mandou (a
**âncora**) e, a cada foto nova, reconstrói o que esperava:

```
esperado    = âncora + efeito dos lançamentos PAGOS com data depois da âncora
divergência = saldo novo do banco − esperado
```

Zero (tolerância de um centavo) = **confere**. Diferente de zero = **diferença de R$ X**, com a
data da conferência. Antes isso era **invisível**: a tela mostrava o saldo do banco e ninguém
sabia que o extrato do app não fechava.

Na tela de Contas, o selo ao lado de *saldo do banco* diz: **confere**, **diferença de R$ X** ou
**não conferido** — e "não conferido" **não** é o mesmo que "está certo".

Dois cuidados que valem registro:
1. **O dia da âncora fica de fora:** o saldo que o banco mandou já inclui o movimento daquele
   dia; somar de novo contaria duas vezes.
2. **Só vale em conta `institution`:** nas contas `app` o saldo é a própria soma dos lançamentos,
   então ela fecha por construção — conferir seria comparar o app com ele mesmo.

Implementação: `backend/app/domain/divergence.py` (`movimentos_apos_a_ancora`, `saldo_esperado`,
`conciliar`, `fecha`), colunas `balanceAnchor`/`balanceAnchorDate`/`balanceCheckedAt`/
`balanceDivergence` em `accounts` (migração `a7b8c9d0e1f2`, sem backfill: conta nunca conferida
não ganha um zero que passaria por "está tudo certo") e o rótulo em `src/lib/divergence.ts`.

### §52 — Pareamento das duas pontas
Uma transferência entre **duas contas conectadas** chega do banco como **duas linhas soltas**: a
saída numa conta e a entrada na outra. Soltas, as duas inflam receitas e despesas — na tela de
Contas um Pix entre contas próprias aparece como gasto **e** como ganho, embora nada tenha saído
do patrimônio.

O pareamento **funde o par em UM lançamento `transfer`**, que o modelo já sabe tratar (conta de
origem + destino):

| Antes | Depois |
|---|---|
| `expense` de R$ 100 na conta A | `transfer` de R$ 100, A → B |
| `income` de R$ 100 na conta B | (perna absorvida — sai da tabela) |

O **saldo não precisa de ajuste**: antes o par aplicava `−100` em A e `+100` em B; depois, a
transferência aplica exatamente os mesmos dois efeitos. O que muda é o **total**: para de contar
saída e entrada do mesmo dinheiro.

**Três cuidados de segurança (todos testados):**
1. **Ambígua não pareia.** Se houver mais de um candidato igualmente bom, o app **não escolhe** —
   quem decide é você (na Conciliação). Trocar número inflado por número errado seria pior.
2. **Lançamento assumido pelo usuário (`userEdited`) não pareia** (§50): a sua escolha vence.
3. **Só perna importada com perna importada**: um lançamento digitado à mão e um do extrato com o
   mesmo valor não têm relação comprovada.

**Regras do casamento:** valor igual (tolerância de 1 centavo), tipos opostos (saída × entrada),
contas diferentes, ambos pagos e **até 3 dias** de distância.

**Idempotência:** ao absorver uma perna, o `externalId` dela fica em `absorbedExternalIds` na
linha canônica, e a sincronização passa a considerá-lo "já existente" — **sem isso a perna
fundida voltaria a ser importada** a cada sincronização (o id continua no provedor).

**Desfazer:** basta voltar a linha para receita/despesa e remover o id absorvido; o banco
reimporta a perna na próxima sincronização — os fatos vêm do banco, que é a fonte da verdade.

Implementação: `backend/app/domain/matching.py` (`candidatos_de_pareamento`, `parear`,
`parear_workspace`), colunas `transferGroupId`/`absorbedExternalIds` em `transactions` (migração
`b2c3d4e5f6a7`) e a chamada no **tratamento único** (`backend/app/domain/ingest.py`), por onde
passam arquivo, Mercado Pago e Open Finance — o Open Finance reporta `transfersPaired` no resumo.

### §53 — Nome original e Restaurar
O que veio de fora é **fato** (§50) e não se reescreve. Duas coisas, porém, são **do usuário** — e
por isso podem mudar e podem ser devolvidas:

1. **O título** (a descrição). Renomear é permitido e não apaga de onde o texto veio: a legenda do
   provedor/arquivo é guardada em **`originalDescription`** (migração `c3d4e5f6a7b8`), gravada uma
   vez e **nunca** alterada. No lançamento digitado, o "original" é o próprio título digitado.
   A janela de edição mostra **"Nome original: …"** quando o título foi trocado.
2. **A categoria.** A escolha manual continua valendo (marca `categorySource: manual`).

**Restaurar**, no painel *Origem*, com duas opções:

| Opção | O que devolve |
|---|---|
| **Restaurar categorias** | desfaz a escolha manual e volta à **categorização automática**, pelo mesmo caminho da importação: regra permanente > categoria aprendida > palavras-chave > primeira do tipo |
| **Resetar dados** | devolve o **título original** e reclassifica **pelo nome de origem** (a regra é casada com o nome) |

Valor, data, tipo e conta **nunca** são tocados — o menu diz isso na cara do usuário. Se não há
nada a restaurar, o app **não grava** e avisa (nada de sujeira no histórico). Transferência fica
fora: o par é identificado pelo grupo (§52).

**Excluir** um lançamento importado é livre, por qualquer motivo — não há trava.

Implementação: `originalDescription` (+ `userEdited`) em `transactions`, o carimbo do nome
original no `POST /api/transactions` e nos mapeadores de Mercado Pago e Open Finance, a paridade
no ponto único de escrita local (`AppContext.addTransaction`/`updateTransaction`) e
`src/lib/restore.ts` (`restoredTransaction`), aplicado pelo `TransactionFormModal`.

**Mês/ano de referência da fatura.** A prévia da fatura escolhe o **mês/ano do ciclo** (não o ano
corrente): as datas `dd/mm` sem ano passam a ser resolvidas com o ano certo, então importar a
fatura de **outro ano** não desloca mais as compras. A re-leitura acontece ao trocar o campo (só no
destino cartão e só quando o valor muda). **Limitação:** um único ano não resolve a **virada de
ano** (compras de dezembro num ciclo que fecha em janeiro) — a linha `Período:` do PDF ainda não é
lida; melhoria futura.

### §54 — Estoque entra no fluxo (regra de rastreio)
A natureza de um lançamento não vem da tela de origem: vem de **para onde o dinheiro foi**.

| Movimentação | O que o dinheiro fez | Resultado |
|---|---|---|
| **Entrada / compra** | saiu para um fornecedor **fora** do app | **custo** (`custo unitário × quantidade`) |
| **Saída / venda** | entrou de um cliente **fora** do app | **receita** (`preço de venda × quantidade`) |
| **Perda, quebra, ajuste, inventário** | **não moveu dinheiro** | **nenhum lançamento** |

O último caso é a regra que evita lançamento fantasma: mexeu na *quantidade*, não mexe no
resultado. A DRE é documento e fica na **forma padrão** — nada de competência/CMV.

**Ação:** `POST /api/transactions/from-inventory/{movimentacao}` com `{accountId, categoryId,
subcategoryId?, costCenterId?}`. É **idempotente** pela chave `estoque:<id da movimentação>`
(chamar de novo devolve o lançamento existente, `created: false`), a compra **afeta o saldo** da
conta informada e, quando a movimentação não mexe no dinheiro, a resposta traz `created: false` +
`reason: movimento_sem_dinheiro` em vez de gravar. Sem produto (ou sem conta/categoria) o app
**recusa** (422/`None`) — prefere não gravar a gravar errado.

Como a origem é `stock` (fonte do próprio app, ao lado de `receivable`/`profit`), o lançamento
**cai fora da trava de dado importado** (§50): é calculado pelo app e continua editável.

Implementação: `backend/app/domain/inventory.py` (`natureza_do_movimento`, `valor_do_movimento`,
`lancamento_do_movimento`, `chave_do_lancamento`), a ação em `routers/transactions.py` e
`INTERNAL_SOURCES` atualizado em `domain/provenance.py`.

**Entregue (R2):** `accountId` e `categoryId` passaram a ser **opcionais** — sem eles o app usa a
**conta padrão** (§48) e a **categoria de sistema "Estoque"** (criada na primeira vez). Sem conta
padrão a resposta é `422` com mensagem clara. O **modo local** tem paridade (`inventoryFlow.ts` +
`inventoryLaunch.ts`) e a **tela de Estoque** ganhou a ação **"Lançar no financeiro"** em cada
movimentação (com conta, categoria e prévia do valor) e **"Lançar pendentes"** (lote com prévia).

**Lote:** `POST /api/inventory/movements/financeiro/lote` com `{preview, accountId?, categoryId?}`.
Com `preview: true` devolve `{quantidade, totalPorNatureza, itens}` **sem gravar** (nem a categoria
de sistema — o savepoint desfaz); sem prévia grava todas, idempotente. Perda/quebra/ajuste ficam de
fora: não movem dinheiro.

### §55 — Folha de pagamento sob demanda
Salário é um **ato deliberado**: o usuário gera a folha quando fecha a competência. Não há geração
automática (diferente do Pró-labore, que já é recorrência mensal).

**Ação:** `POST /api/payroll/{competencia}/gerar` com `{preview, vencimento, accountId?,
categoryId?, workspaceId?}`. Um lançamento **por colaborador ativo** (decisão 6 da tabela de
produto), com:

- **encargo por vínculo**: só o **CLT** usa o `payrollBurden` do perfil tributário. **MEI, autônomo,
  PJ, pró-labore e estágio não têm encargo patronal** (`VINCULOS_SEM_ENCARGO`, no back e no front) —
  o valor pago é o do serviço (ou da bolsa). O cadastro de colaborador oferece os seis vínculos;
- **idempotência** por `folha:<competência>:<colaborador>`: gerar duas vezes não paga em dobro;
- conta padrão e categoria de sistema **"Folha de pagamento"** quando não vierem no corpo;
- a **conta aberta** nas observações (`Salário 2000.00 + encargos 560.00 = 2560.00`) — o usuário
  confere o número em vez de confiar nele.

Colaborador inativo ou sem salário fica de fora; sem conta, `422`. `preview: true` devolve
`{quantidade, total, itens}` sem gravar. No front, o porte local é `src/lib/payrollFlow.ts` e a
tela de **Colaboradores** tem o botão **"Gerar folha do mês"** (competência, vencimento, conta e
categoria, com prévia por colaborador + total).

### §56 — Deduplicação entre contas (MP × banco × arquivo)
O comparador de duplicatas exigia a **mesma conta** — e por isso o Mercado Pago, o extrato do banco
e o arquivo nunca se enxergavam, mesmo sendo o mesmo dinheiro saindo duas vezes. Agora existe a
detecção **entre contas**: mesmo workspace + valor igual (±1 centavo) + data a até 3 dias +
descrição compatível. A própria conta **não** entra nessa regra (isso continua sendo o dedup
normal).

Fluxo (decisões 9 e 10):

| Ação | O que acontece |
|---|---|
| **Detecção** | a linha **não** entra sozinha: fica em `ImportJob.possibleItems` e aparece na Conciliação (as duas origens lado a lado). Vale para Open Finance, Mercado Pago e import por arquivo |
| **Confirmar duplicata** | descarta a linha e registra o `externalId` como ignorado. A linha **nunca foi importada**, então **não há efeito no saldo** — e ela não volta na próxima sincronização |
| **Não é duplicata** | importa a linha (pelo servidor) e registra a decisão, para a detecção **não voltar** a perguntar |

A memória das duas decisões usa `ignoredMovements`, agora com a coluna **`kind`**:
`undone` (desfeito → a sincronização pula o id) e `not_duplicate` (não é duplicata → a
sincronização importa normalmente). Implementação: `domain/dedup.py`
(`find_duplicate_entre_contas`, `classificar_candidatos`, `possiveis_entre_contas`),
`domain/ignored.py`, os routers de importação/sincronização e, no front, `importDedup.ts`
(`findDuplicateEntreContas`, `classifyCandidatesCruzado`) + `ReconciliationPage`.

### §57 — Reprocessar lançamentos (com prévia)
O que já estava na base nem sempre passou pelas regras de hoje: as regras de categoria foram
aprendidas depois e o pareamento de transferências (§52) também. **Reprocessar** reaplica as duas
coisas ao histórico:

**Ação:** `POST /api/maintenance/reprocess` com `{workspaceId, preview}`. Devolve
`{pareados, recategorizados, detalhes}`. Com `preview: true` roda tudo dentro de um **savepoint** e
desfaz — **nada muda**.

Duas travas: `userEdited` nunca é tocado (§50 — o que o usuário assumiu vence) e
`categorySource == "manual"` nunca é sobrescrito. Reprocessar duas vezes não muda nada na segunda.
Na tela: **Configurações → Manutenção → "Reprocessar lançamentos"**, com o diálogo de prévia
("X pares, Y categorias") antes de confirmar.

### Ainda são REGISTROS (não geram lançamento sozinhos)
Estoque e Colaboradores continuam sendo cadastros: eles **não** criam receita/despesa sozinhos,
porque isso exige uma decisão de produto (qual conta, qual categoria). O que existe agora é a
**ação explícita** — "Lançar no financeiro" (Estoque) e "Gerar folha do mês" (Colaboradores) — com
conta padrão, categoria de sistema e prévia.

---

## 14. Fatura de cartão: situação da compra × quitação da fatura

**Regra de ouro:** *compra no cartão não é saída de dinheiro da conta.* Ela é uma **despesa do
cartão** e entra na **fatura do ciclo**. O dinheiro sai da conta **uma vez, no pagamento da
fatura** — nunca na compra.

| Conceito | Como é decidido |
|---|---|
| Situação da **compra** (`status`) | Vem do provedor/usuário (`POSTED` → `paid`, `PENDING` → `pending`). **Não** significa "fatura paga". |
| Quitação da **fatura** | Derivada do registro `CardStatementPayment` do ciclo (mês de referência). |
| Pagar a fatura | `POST /api/statements/pay` debita a conta pelo **valor em aberto** e grava o pagamento. **Não** altera o `status` das compras e **não** cria despesa nova. |
| Pagar o mesmo ciclo de novo | **409** ("A fatura deste ciclo ja foi paga.") — idempotente por código, com o saldo intacto. |
| Despesa nos totais | Por **competência**: a compra conta como despesa pela **data da compra**, `pending` ou `paid` (predicado `contaComoDespesa`). |
| Caixa (saldo/fluxo/projeção) | Ignora a compra do cartão; muda só no pagamento da fatura. |
| Limite usado / passivo / "fatura em aberto" | Derivado do **ciclo não pago** (ausência de `CardStatementPayment`), não do `status` da compra. |

**Consequências visíveis:**
- uma compra importada como `POSTED`/`paid` **não** deixa a fatura "paga" (falta o pagamento);
- o cartão do **Open Finance** passa a mostrar **limite usado** e **passivo** reais (antes, com
  todas as compras `paid`, os dois ficavam zerados);
- nenhum caminho debita a mesma compra duas vezes (uma na compra, outra na fatura): o
  `apply_effect` (`domain/balances.py`) **ignora** lançamento com `cardId` — e o frontend não
  calcula saldo (§F1), então não existe um segundo lugar para divergir;
- o pagamento da fatura é **caixa real** debitado na conta, mas **não** é lançamento: ele vive no
  `CardStatementPayment`. Por isso os gráficos derivados de **transações** mostram a fatura como
  queda do **saldo de abertura** do período, nunca como `outflow` datado — o gráfico fecha porque o
  saldo inicial é reconstruído do saldo real das contas. Fixado em
  `backend/tests/test_invariantes.py::test_pagamento_de_fatura_nao_cria_lancamento`.

**Paridade:** a regra existe nos dois lados — `backend/app/domain/statements.py` ⇄
`src/lib/creditCardStatements.ts` e `backend/app/domain/balances.py` ⇄
`src/lib/financialSeries.ts` (série de gráfico; desde a C1 o front **não** aplica efeito no
saldo, §F1) — coberta por testes.

### Importar a fatura do cartão (PDF)

Além do extrato, a tela de Importações tem o card **"Fatura do cartão"**: ele abre o mesmo modal
de PDF, já no destino **Cartão**. As compras da fatura entram como **lançamentos no cartão**
(`cardId`, sem conta) — não como um lançamento de "fatura" — e **não movem o saldo da conta**
(a conta só é debitada no pagamento, §14).

- **O que vira compra:** apenas as linhas de compra da fatura.
- **O que é ignorado:** o **resumo** (Vencimento, Fechamento, Limite, Total, Encargos, Juros,
  Compras no Brasil/Exterior...) e a linha de **PAGAMENTO** — o pagamento é a ação "Pagar
  fatura" (`POST /api/statements/pay`), nunca a importação.
- **Ano do ciclo:** quando a data vem sem ano (`dd/mm`), é usado o ano do ciclo (não o ano
  corrente) — uma compra de janeiro não cai no ciclo errado.
- **Parcelas:** linhas `PARCELA n/m` viram `installmentNumber`/`installmentTotal` e um grupo
  determinístico (cartão + descrição + total), para o parcelamento aparecer na tela de Parcelas.
- **Prévia antes de gravar:** o leitor é conservador — o que não casar vira `ignoradas` e aparece
  no resumo da prévia.
- **Cartão sincronizado (Open Finance):** o modal avisa que importar o PDF pode **duplicar**
  compras já baixadas. A deduplicação usa a **conta OU o cartão** como portador (§56): a mesma
  compra lida duas vezes no mesmo cartão cai como duplicata, e dois cartões diferentes com a
  mesma compra **não** se confundem.
- **Sem migração:** o `cardId` e as parcelas já existem no schema.

### Lançar uma compra parcelada à mão

Além de importar a fatura, dá para **parcelar no próprio lançamento**: no formulário (Nova Transação),
o campo **Parcelas** (só em **Despesa COM cartão**, de 2 a 48) faz o **SERVIDOR** dividir o valor e criar **uma
parcela por mês** — o MESMO tratamento da fatura importada:

- **grupo determinístico** (`<cartão>|<descrição>|<total>`): reimportar depois o PDF da MESMA compra
  cai no MESMO parcelamento (não nasce um segundo) e a deduplicação por portador barra a linha repetida;
- **datas mês a mês** a partir da data da compra; a **última parcela absorve os centavos** — a soma é
  sempre o valor total;
- **a parcela do mês entra "Paga"; as futuras, "Pendentes"** (aparecem nos "Parcelamentos Futuros");
- **no cartão**: a compra entra **sem conta** e **não move o saldo** — o dinheiro sai no pagamento da
  fatura (§14), e cada parcela cai na fatura do **seu** mês;
- **sem cartão**: só a parcela do mês sai do saldo; as futuras ficam **previstas**;
- **editar nunca re-parcela** (o parcelamento é da criação) e a "regra permanente" fica desabilitada;
- a **prévia** na tela ("12x de R$ 208,34") usa o mesmo divisor do servidor — a conta final é dele.

> **Vocabulário (unificado):** fatura e lançamento usam a **MESMA escala** —
> **Aberta → Pendente → Atrasada → Paga** (fatura) e **Pendente / Atrasada / Paga / Cancelada**
> (lançamento). "Fechada" virou **Pendente** e "Vencida" virou **Atrasada**. A **compra no cartão mostra
> a situação do CICLO dela** (fica "Paga" quando a fatura é paga, sem reescrever o status do banco).
> Quando a fatura está atrasada, o **card do cartão** mostra **"N dias em atraso"** no rodapé.












---

## Contrato de classificação de lançamento (§3)

Todo lançamento é classificado por uma **função pura** de `{type, status, cardId}` que vive num
**único módulo** — `src/lib/financeRules.ts`, espelhado em `backend/app/domain/finance_rules.py`
(paridade provada em `backend/tests/test_calculos_parity.py`). Nenhuma tela recalcula totais.

| Tipo | Status | Cartão | Resultado | Caixa | Fatura | Parcela |
|---|---|:--:|:--:|:--:|:--:|:--:|
| `income` | `paid` | não | Receita | `+valor` | — | — |
| `income` | `pending`/`overdue` | não | — (só previsto) | — | — | — |
| `expense` | `paid` | não | Despesa | `−valor` | — | — |
| `expense` | `pending`/`overdue` | não | — (só previsto) | — | — | — |
| `expense` | qualquer (≠ cancelada) | sim | Despesa | `0` | ciclo | aberta / quitada pelo ciclo |
| `transfer` | `paid` | não | neutra | `−origem`/`+destino` | — | — |
| `transfer` | `pending`/`overdue` | não | neutra | — | — | — |
| qualquer | `cancelled` | — | — | — | — | — |
| **Pagamento de fatura** (`CardStatementPayment`) | — | — | **não é despesa** | `−valor` | quita o ciclo | quita as parcelas do ciclo |

Regras de ouro:

- a compra no cartão **nunca** movimenta a conta; o dinheiro sai UMA vez, no pagamento da fatura;
- o `status` da compra é do provedor e **não** muda no pagamento;
- despesa de cartão entra no resultado pela **competência** (data da compra), independente do status;
- despesa/receita pendente **sem** cartão é **previsto** (contas a pagar/receber), nunca realizado;
- **antecipar** parcela é quitação REAL: a parcela é trazida para o ciclo em que a quitação
  aconteceu e conta normalmente NAQUELE ciclo (ação de domínio `POST /api/transactions/anticipate`);
- **cancelar** e **editar** parcela em aberto também são AÇÕES DE DOMÍNIO
  (`POST /api/transactions/installments/cancel` e `/edit`): `status` e `amount` de lançamento
  importado são FATOS (§50), então o `PUT` genérico recusaria (409) e a tela mostraria "sucesso" até
  a sincronização seguinte. Parcela já **quitada** (paga ou de ciclo pago) não é alvo de nenhuma
  delas; no CARTÃO, cancelar apenas tira a parcela do ciclo (fatura/limite/passivo recalculam) e a
  conta **não** muda.

### Fluxo único de escrita

Toda origem (manual, arquivo, PDF, Open Finance, Mercado Pago, recorrência, folha, estoque,
recebíveis, lucros, conciliação, seed) grava por `backend/app/domain/lancamentos.py`
(`criar`/`atualizar`/`remover`), que decide defaults, construtor canônico, **categorização** e o
efeito no saldo (`apply_effect`). A categorização persistente é uma só
(`categorization.categorizar`): `manual` > **sistema** > `rule` > `provider` > `learned` >
`keyword` > `fallback` — decisão `manual`/`system` nunca é sobrescrita.

A **decisão de categoria nasce na ORIGEM** e é declarada em `categorySource`: `manual` (o usuário
escolheu no formulário) ou `system` (ação de sistema: folha/estoque/lucros/recebíveis). Categoria
presente **é decisão**: o fluxo não roda a cadeia para ela — e, sem rótulo, o fluxo marca
`manual` (trava defensiva nos DOIS caminhos de escrita: backend `lancamentos.criar` e frontend
`AppContext.addTransaction`). `manual` e `system` são não sobrescrevíveis na regra retroativa
(`routers/category_rules.py`), no reprocessamento (`routers/maintenance.py`) e no "Restaurar"
(`src/lib/restore.ts` — aí só `system` é bloqueado: `manual` continua restaurável, porque restaurar
é o desfazer explícito do usuário).

**Só desta vez × permanente.** Escolher a categoria no formulário grava a decisão **naquele**
lançamento (`manual`). Marcar "Categorização permanente" cria uma `CategoryRule` (por contraparte,
com `matchKey`/`aliases`) que vale para todo lançamento futuro **sem** decisão — a opção existe
**na criação e na edição**, com "aplicar aos anteriores" (teto de 2000 linhas). Tanto a **regra
retroativa** quanto o "Reprocessar lançamentos" **não** tocam `manual`, `system` nem `userEdited`
(o que o usuário assumiu, §50) — o critério é o MESMO nos dois caminhos: só o que era **automático**
é recalculado, e a resposta informa `applied`/`ignored` ("N reclassificado(s) · M ignorado(s) porque
você já editou").

`userEdited` é `NOT NULL` com `server_default false` na migração, então o **histórico antigo**
(nunca assumido) **é elegível** — reclassificá-lo depende da ação explícita do usuário: marcar
"aplicar aos anteriores" ou clicar o Reprocessar (que tem prévia). O formulário exige categoria
(não há opção "Automática"), então o lançamento digitado não é reclassificado por regras — o
contrato é `manual > rule`.

Invariantes verificados por teste: `Δsaldo = Σ efeitoNoCaixa + Σ pagamentos`;
`fatura.total = Σ compras do ciclo` e `aberto = total − pagamento`;
`limite/passivo = Σ ciclos não pagos`; `Dashboard = Despesas = Orçamento = DRE = Relatórios`.
A trava `src/lib/travaCalculos.test.ts` falha se voltar soma de valor com `status` literal numa tela.


## 13. Lembretes das metas (Web Push)

A tela de Metas mostra, por meta: **dias restantes**, **previsão de conclusão** e a **situação**
(`No ritmo`, `Atenção`, `Atrasada`, `Concluída…`), calculada pelo **valor e pelo histórico dos
depósitos** contra o prazo. A barra de progresso segue a situação: **verde** (dentro do prazo),
**âmbar** (atenção), **vermelho** (atraso) e **roxo** (alvo batido com ANTECEDÊNCIA — os dias de
antecedência aparecem no card e no painel). A regra é única e vive em `src/lib/metas.ts`
(espelhada em `backend/app/domain/goals.py`, que é quem manda no texto do push).

### Ligar o Web Push (opcional)

1. Gere o par de chaves VAPID **uma vez**, dentro do venv do backend:
   ```powershell
   .venv\Scripts\python.exe -c "from py_vapid import Vapid; v = Vapid(); v.generate_keys(); print('PUBLICA:', v.public_key); print('PRIVADA:', v.private_key)"
   ```
   (o comando também está em `backend/.env.example`; a chave **privada** é um segredo).
2. Configure nas variáveis do Render (e em `backend/.env` para testar localmente):
   ```
   VAPID_PUBLIC_KEY=...
   VAPID_PRIVATE_KEY=...
   VAPID_SUBJECT=mailto:seu-email@exemplo.com
   ```
3. No app: **Notificações → Lembretes das metas → Ativar notificações**. O navegador pede a
   permissão e o dispositivo fica inscrito (`pushSubscriptions`). Trocar o par de chaves invalida
   as inscrições antigas — é preciso ativar de novo em cada dispositivo.

Sem as chaves nada quebra: os avisos continuam na central e a tela mostra "indisponível".

> **iPhone:** o Web Push só existe a partir do **iOS 16.4** e com o app **instalado na Tela de
> Início** (Safari → Compartilhar → Adicionar à Tela de Início). No Safari em aba comum a opção
> fica indisponível.

### Quando o lembrete é avaliado

| Gatilho | O que acontece |
|---|---|
| **Depósito/retirada** (`POST /api/goals/movements`) | A previsão volta na resposta (`forecast`) e o aviso da nova situação é criado + enviado por push |
| **Abrir a tela de Metas** (`POST /api/goals/reminders`) | Reavalia as metas do dono — garante o lembrete sem depender de cron |
| **Varredura diária** (`POST /api/goals/reminders/all`, `X-Admin-Key`) | Chamada pelo workflow `.github/workflows/lembretes-metas.yml`; é o que faz o aviso chegar com o app **fechado** |

O servidor grava **uma notificação por meta/situação/dia** (`notifications.dedupeKey`) — abrir a
tela várias vezes ou desfazer/refazer um depósito no mesmo dia não duplica o aviso nem reenvia o
push. A **conclusão** é um fato único: a chave não leva o dia, então ela é avisada uma vez.

### Ligar a varredura diária (GitHub Actions)

Em **Settings → Secrets and variables → Actions** do repositório:

| Segredo | Valor |
|---|---|
| `API_URL` | base da API **com** `/api` e **sem** barra no fim (ex.: `https://minha-api.onrender.com/api`) |
| `ADMIN_API_KEY` | a mesma chave do backend |

O horário do cron está em `.github/workflows/lembretes-metas.yml` (11:00 UTC = 08:00 de
Brasília). Sem os segredos o job falha no `curl` — e **só** isso: os lembretes continuam saindo
ao abrir a tela de Metas e a cada movimentação.

> No plano gratuito o Render **hiberna**: o cron acorda o serviço (a primeira chamada pode levar
> dezenas de segundos) e o agendador do GitHub pode atrasar alguns minutos. Não é falha.


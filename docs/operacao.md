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
| Quer o caminho de senha de volta em definitivo (o "outro momento") | Faça o mesmo da linha acima. A implementação nunca saiu do lugar: `signInWithPassword`/`sendPasswordReset` (`AuthContext`) e o formulário da `LoginScreen` estão intactos |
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

**Ao publicar**, para desligar o Sandbox basta `APP_ENV=production` (o widget deixa de
exibir os conectores de teste). Para receber a mudança de status dos itens — inclusive nos
fluxos de autorização em que o widget não chama `onSuccess` —, configure:

```
PLUGGY_WEBHOOK_URL=https://sua-api.exemplo.com/api/openfinance/webhook?secret=<SEGREDO>
PLUGGY_WEBHOOK_SECRET=<SEGREDO>
```

O endpoint do webhook é público, por isso o segredo vai na URL: sem ele, qualquer um poderia
mexer no status das suas conexões. Ele nunca cria nada a partir do corpo da requisição —
apenas localiza uma conexão que já é sua.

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
3. No app: **Importar → Mercado Pago → Sincronizar agora**. O card **só aparece** para o dono
   configurado; o saldo e as movimentações vão para o workspace escolhido e cada
   sincronização entra no **Histórico de importações** (formato `Mercado Pago`), de onde dá
   para ver e desfazer o lote.

### Regras que evitam surpresa

| Situação | O que acontece |
|---|---|
| `MERCADOPAGO_ENABLED` ausente/`false` | O card não aparece e `/api/mercadopago/*` responde **404** |
| Função ligada, mas **sem dono configurado em produção** | **Ninguém** usa (negar por padrão) — evita expor a função por esquecimento |
| Outro usuário logado chama `/api/mercadopago/sync` | **403** (as credenciais são globais, então a trava é no servidor) |
| Sincronizar de novo | Atualiza o saldo e **não duplica** o extrato (idempotência por `externalId`) |
| O saldo da conta | E calculado pela soma das movimentacoes importadas (a API publica do Mercado Pago nao expoe o saldo da carteira) |
| O que a sincronizacao traz | Os **pagamentos** em que voce aparece como pagador (saida) ou recebedor (entrada) — Pix, boleto, cartao e saldo. O **saldo da carteira** e movimentacoes que nao sao pagamento (retirada para banco) nao sao expostos pela API; para isso use o **Open Finance (Pluggy)** |
| Transferencia entre contas proprias | Entra com a categoria **"Transferências"** (criada na primeira vez, e uma categoria normal: renomeie ou troque no lançamento quando quiser). Aplica-se a `money_transfer` e a **Pix recebido de banco** (carga da carteira) |
| Atualizacao em tempo real | Registre em *sua aplicacao → Webhooks → Pagamentos* a URL `https://<sua-api>/api/mercadopago/webhook?secret=<SEGREDO>` e defina `MERCADOPAGO_WEBHOOK_SECRET` no backend. Sem ele o webhook aceita qualquer chamada (mas nunca cria nada a partir do corpo) |
| Compra no cartao | **Nao vira fatura** (`cardId` fica vazio, de proposito): o saldo da conta ja e a soma das movimentacoes, entao marcar a compra num cartao contaria a mesma despesa duas vezes |
| Categorizacao persistente | Categorizar um lancamento uma vez da a opcao de "sempre categorizar este estabelecimento/pessoa" (ver §9). A regra vale no Mercado Pago **e** no Open Finance, e sobrevive a mudanca da legenda |

### Atualização em tempo real (webhook)

O webhook faz o lançamento aparecer **no momento da transação**, sem esperar o próximo sync. O
endpoint é público e trata o corpo como não confiável: usa o id apenas para **buscar** o
pagamento na API e, se ele for de uma conta já sincronizada, importa na hora.

> No plano gratuito o Render hiberna e a primeira notificação pode falhar (o Mercado Pago
> reenvia por um tempo). Um *cron job* acordando o serviço a cada 15 minutos resolve.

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
**instituição**. Sem nenhum campo estruturado, o fator é `unknown` (confiança baixa) e a tela
avisa — uma regra por "Pix" pegaria todos os Pix.

### Como a regra é lembrada
- aponta para o **`categoryId`**, nunca para o nome da categoria: renomear não quebra a regra
  e **não deixa nome antigo persistido**;
- casa por identidade estável (CNPJ/documento/id) quando existe; senão pelo nome
  **normalizado** + aliases já vistos + similaridade — por isso sobrevive à mudança da legenda;
- vale nos dois provedores (`source` vazio); dá para restringir a um provedor.

### Efeito no histórico
Ao marcar a opção, o usuário escolhe se aplica também aos lançamentos anteriores. A
reclassificação **nunca sobrescreve** uma categoria definida à mão (`categorySource=manual`).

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

Outro ponto: o **de/para embutido de palavras-chave** (`naming.PALAVRAS_POR_CATEGORIA`) aponta
para o NOME das categorias padrão. Se uma categoria padrão for renomeada, esse heurístico
embutido deixa de casar para ela — as **regras do usuário não são afetadas** (apontam para o
`categoryId`). Fazer o heurístico embutido seguir o rename exige uma chave estável na categoria
(uma coluna `categoryKey`, preenchida no seed), que fica como melhoria se for necessária.



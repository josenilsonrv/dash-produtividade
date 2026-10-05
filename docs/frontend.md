# Frontend FinControl (React + Vite)

SPA em React 19 + TypeScript que consome a API FastAPI (`../backend`). Este documento
descreve **como os dados chegam à tela**, o **inventário de telas e serviços** e —
principalmente — **o que está desativado, simulado ou pendente**.

Documentos relacionados: [`../README.md`](../README.md) (visão geral e como rodar) e
[`../backend/README.md`](../backend/README.md) (API, banco e pendências do backend).

## Stack e scripts

| Item | Versão/escolha |
|---|---|
| UI | React 19, TypeScript ~6.0, Vite 8, Tailwind 4 |
| Animação | Framer Motion |
| Gráficos | Recharts |
| Ícones | Lucide (`src/lib/icons.tsx`, sempre por chave textual — nunca emoji) |
| Roteamento | **Nenhum router**: a navegação é por estado (`useState`) |

| Comando | O que faz |
|---|---|
| `npm run dev` | Dev server com HMR + proxy `/api` → `:8000` |
| `npm run build` | `tsc` (checagem de tipos) + build de produção |
| `npm run smoke` | Renderiza as telas em Node/SSR para detectar tela branca |
| `npm run test:backend` | Testes da API (Python) |

## Inventário de telas

São **31 telas distintas** (32 casos no roteador, sendo `costs` um alias de `ExpensesPage`),
**todas em `src/pages/`** — a extração das que viviam no `App.tsx` foi concluída (item 11):

- `src/pages/` → 30 arquivos / 32 telas exportadas (`ExpensesPage.tsx` exporta 3; `LoginPage.tsx` é o portão de sessão)
- `src/App.tsx` → 46 linhas, sem tela alguma: só `BootSplash`, `AuthGate` e o `App`
- `src/components/layout/MainLayout.tsx` → o shell (sidebar, topbar, busca, tema, nav mobile)

### Pessoal (`workspace.type === 'personal'`)

| Rota (`currentPage`) | Tela | Arquivo |
|---|---|---|
| `dashboard` | Dashboard (padrão/fallback) | `src/pages/DashboardPage.tsx` |
| `transactions` | Transações | `src/pages/TransactionsPage.tsx` |
| `expenses` · `costs` | Despesas (fixas/variáveis) | `src/pages/ExpensesPage.tsx` |
| `fixedExpenses` · `variableExpenses` | Despesas fixas / variáveis | `src/pages/ExpensesPage.tsx` |
| `revenues` | Recebimentos | `src/pages/RevenuesPage.tsx` |
| `statement` | Extrato por mês | `src/pages/StatementPage.tsx` |
| `recurring` | Recorrências | `src/pages/RecurringPage.tsx` |
| `reconciliation` | Conciliação | `src/pages/ReconciliationPage.tsx` |
| `installments` | Parcelamentos | `src/pages/InstallmentsPage.tsx` |
| `accounts` | Contas | `src/pages/AccountsPage.tsx` |
| `cards` | Cartões e faturas | `src/pages/CreditCardsPage.tsx` |
| `budget` | Orçamento | `src/pages/BudgetPage.tsx` |
| `goals` | Metas / cofrinhos | `src/pages/GoalsPage.tsx` |
| `investments` | Investimentos | `src/pages/InvestmentsPage.tsx` |
| `patrimony` | Patrimônio | `src/pages/PatrimonyPage.tsx` |
| `import` | Importação (OFX/CSV/Excel/**PDF Extrato**/**PDF Fatura do Cartão**/Open Finance) — **Histórico expansível**: cada lote abre e mostra *Nome de origem × Nome atual*, categoria (origem) e possíveis correspondências, para **todas** as origens | `src/pages/ImportPage.tsx` |
| `reports` | Relatórios | `src/pages/ReportsPage.tsx` |
| `notifications` | Notificações | `src/pages/NotificationsPage.tsx` |
| `settings` | Configurações (perfil, backup, reset) | `src/pages/SettingsPage.tsx` |

### Empresarial (`workspace.type === 'business'`)

| Rota | Tela | Arquivo |
|---|---|---|
| `cashflow` | Fluxo de Caixa | `src/pages/CashFlowPage.tsx` |
| `dre` | DRE | `src/pages/DREPage.tsx` |
| `clients` | Clientes | `src/pages/ClientsPage.tsx` |
| `receivables` | Contas a Receber | `src/pages/ReceivablesPage.tsx` |
| `costCenters` | Centros de custo | `src/pages/CostCentersPage.tsx` |
| `collaborators` | Colaboradores | `src/pages/EmployeesPage.tsx` |
| `proLabore` | Pró-labore | `src/pages/ProLaborePage.tsx` |
| `inventory` | Estoque | `src/pages/InventoryPage.tsx` |
| `profitDistribution` | Distribuição de lucros | `src/pages/ProfitDistributionPage.tsx` |
| `taxPlanning` | Planejamento tributário | `src/pages/TaxPlanningPage.tsx` |
| `assistant` | Assistente IA — **desativado** (ver seção própria) | `src/pages/AIAssistantPage.tsx` |

## Navegação

- `MainLayout` (`src/components/layout/MainLayout.tsx`) é o shell: sidebar recolhível, topbar, busca global
  (transações/contas/categorias), seletor de workspace, seletor de tema e nav inferior
  no mobile.
- O menu muda conforme `currentWorkspace.type`: `menuItems` (pessoal) ou
  `businessMenuGroups` (empresarial).
- **Não há router**: a página é um `useState('dashboard')` + `switch` em `renderPage()`.
  Consequência prática: **não existe URL por tela** — não dá para linkar uma tela
  específica e um F5 sempre volta ao Dashboard.

## Como o dado chega na tela

```
Páginas / componentes
      │  useApp()
      ▼
src/context/AppContext.tsx      ← estado global; hidrata no boot e orquestra as regras
      │  db.<coleção>
      ▼
src/services/collection.ts      ← cache em memória + write-through (leitura SÍNCRONA)
      │  fetch
      ▼
src/services/api.ts  ──/api──►  FastAPI (:8000)  ──►  Supabase
```

**Boot.** `AppProvider` (`AppContext.tsx`) chama `hydrateDb()` e só monta a árvore
depois. Isso é o que permite manter `collection.all()` síncrono — as páginas não
dependem de `await` para ler dados. Em SSR (`import.meta.env.SSR`) a hidratação é
pulada e o app renderiza direto, para o `npm run smoke` continuar exercitando as telas.

**Workspace atual.** `currentWorkspace` sai da **lista que veio do servidor**
(`escolherWorkspace`, `src/lib/workspace.ts`): a preferência salva em `localStorage`
(`fincontrol:currentWorkspaceId`) só decide dentro dela, e a escolha é regravada ao trocar.
Não existe id fixo no código — era o que fazia as escritas irem para um workspace que não
pertencia ao usuário (a API responde 403, visível no Open Finance como
`Workspace nao pertence ao usuario.`). Sem nenhum workspace, as operações que dependem dele
ficam bloqueadas em vez de gravar num id inválido.

**Identidade do usuário (perfil e foto).** Nome, sobrenome e e-mail do Perfil saem da
**sessão** quando ainda não há perfil salvo (`loadProfile(user)` em `src/services/settings.ts`,
com `partesDoNome` em `src/lib/profile.ts`); salvar continua sendo ação explícita. A foto do
Google chega em `user_metadata.avatar_url` (ou `picture`) e é renderizada pelo `Avatar`
(`src/components/ui/Avatar.tsx`), com as iniciais como queda. Antes o campo era lido e nunca
exibido, e o perfil caía num `"Demo User"` fixo — resquício dos dados de demonstração.

**Leitura.** `all()`/`find()` leem do cache em memória (instantâneo).

**Escrita.** `create`/`update`/`remove` atualizam o cache na hora (otimista), gravam um
espelho em `localStorage` e enfileiram o `fetch`. A fila é **global e ordenada**
(`writeChain` em `collection.ts`), e `sync()` aguarda tudo que está em voo antes de
reler do servidor — é isso que impede o cache de divergir depois de criar/editar.

**Falha de rede.** `sync()` faz `catch`, mantém o último estado conhecido e publica o erro no
estado de sincronização — que a **`SyncBanner`** (`src/components/layout/SyncBanner.tsx`) mostra
ao usuário, com botão de tentar de novo. Nada falha em silêncio (era a pendência 3).

**Regras de negócio.** As regras que dependem de servidor (saldo das contas, fatura,
recorrência, importação) rodam na API. O `AppContext` ainda mantém o cálculo otimista
para a UI responder na hora, e converge no `sync()` seguinte.

**Deploy novo com aba aberta.** O widget do Open Finance entra por import dinâmico, e o nome
do chunk muda a cada build. Se a página ficar com o bundle antigo, o import pede um arquivo
que não existe mais e falha ("Failed to fetch"). O `OpenFinanceModal` detecta isso
(`src/lib/chunkLoad.ts`) e **recarrega a página uma vez** (marca em `sessionStorage`, sem
loop); se falhar de novo, mostra uma mensagem clara em vez do erro cru.

## Inventário de serviços

Onde cada coisa é persistida hoje — é aqui que se vê o que ainda **não** passou para o backend:

| Arquivo | Responsabilidade | Persistência |
|---|---|---|
| `src/services/api.ts` | Cliente `fetch` + `Authorization` | — |
| `src/services/collection.ts` | Cache + write-through (remoto) e repositório local | `/api` + espelho em localStorage |
| `src/services/db.ts` | As 28 coleções + `hydrateDb()` + **backup/restauração/reset** + migração one-shot | `/api` |
| `src/services/storage.ts` | Acesso ao localStorage (prefixo `fincontrol:`) — usado como espelho do cache | localStorage |
| `src/services/supabase.ts` | Cliente do Supabase — **só para autenticação** (login/sessão/logout). Os dados continuam passando pelo backend | Supabase Auth |
| `src/services/settings.ts` | Perfil do usuário (registro único de id `profile`) | `/api` (`userProfile`) |
| `src/services/openFinance.ts` | Open Finance (Pluggy): token do widget, registro/sincronização/revogação da conexão | `/api` (`openfinance/*`) |
| `src/services/mercadoPago.ts` | **Mercado Pago** (integração pessoal do dono): estado e sincronização da conta | `/api` (`mercadopago/*`) |
| `src/services/lastro.ts` | **Ajuste de lastro** (§61): dá lastro às contas com saldo negativo depois do sync — o lançamento "Ajuste de saldo" aparece em Transações | `/api` (`lastro/ajustar`) |
| `src/services/categoryRules.ts` | **Categorização persistente** (§45): criar regra por estabelecimento/pessoa (pode reclassificar o histórico), pausar e excluir | `/api` (`categoryRules`) |
| `src/lib/categorizer.ts` | **Palavras-chave** (§P12): casa a descrição pelo dicionário `categoryKeywords` — DADO semeado no servidor, lido no boot (prioridade + `categoryKey` + tipo). O antigo `RULES` embutido **não existe mais** | `/api` (`categoryKeywords`) |
| `src/services/realtime.ts` | Canal de **tempo real** (WebSocket): recebe quais recursos mudaram; cada coleção se inscreve pelo próprio nome e recarrega pela API. Desde o **F4** o envelope também traz o **nome do evento** (`event`/`action`, ex.: `transaction.created`) — campos **aditivos**: `ehMudancaDeDados` só olha `type` e a recarga continua sendo por `resources` | `/api/ws` |
| `src/services/importPdf.ts` | Leitura de extrato em **PDF**: `analisarPdf` traz a ESTRUTURA (colunas/elementos + papel sugerido) e `previewPdf` traz os lançamentos já interpretados pelo servidor — automático ou orientado pelo `config` (o modelo do usuário) | `/api` (`imports/pdf`, `imports/pdf/analisar`) |
| `src/services/pdfExtractModels.ts` | **Modelos de extração salvos** (§18/§19) no `localStorage`: salvar/remover/reconhecer pela assinatura do documento e lembrar qual modelo cada lote usou (para o detalhe exibir a mesma estrutura) | `localStorage` (`src/services/storage.ts`) |
| `src/lib/pdfEstrutura.ts` | **Regra pura** do modelo de extração: papéis (DATA/DESCRIÇÃO/VALOR/IGNORAR), validação do contrato, formato enviado ao servidor, compatibilidade de modelo salvo e a estrutura de visualização do lote | `src/lib/pdfEstrutura.ts` |
| `src/lib/importMessages.ts` | **Mensagem real da falha de importação**: a do servidor prevalece sobre o texto genérico, e o `console.error` leva o status HTTP. Pura, para ser testada sem DOM | — |
| `src/components/import/PreviaDoLote.tsx` | **Prévia conferível** (§T2/§T5): três contagens separadas (lidas, fora da tabela, não reconhecidas), TODAS as linhas renderizadas e o detalhamento de cada linha descartada com o motivo traduzido | — |
| `src/services/installments.ts` | **Parcelamentos**: `criarParcelamento()` (o **campo "Parcelas"** do formulário) chama `POST /transactions/installments/create` — o **SERVIDOR divide o valor** e grava uma parcela por mês, com o grupo determinístico da fatura (§M3). As ações de domínio `anteciparParcelas`/`cancelarParcelas`/`editarParcelas` seguem aqui (§9/A) | `/api` (`transactions/installments/*`) |
| `src/services/statements.ts` | **Fatura de cartão**: `payStatement()` chama `POST /statements/pay` — o ÚNICO caminho de pagamento (§D3). O cliente não reimplementa (marcar `status`/criar pagamento via coleção dava 409/404 e o pagamento não persistia) | `/api` (`statements/pay`) |

Cada dado tem **uma única fonte de verdade**: o servidor. O `localStorage` é apenas
espelho do cache (fallback offline) — nenhum serviço mantém cópia paralela.

A lista de recursos usada por backup/restauração/reset é **derivada** das coleções
(`RESOURCE_NAMES` em `db.ts`), e não mais uma lista escrita à mão.

### Ícones (`src/lib/icons.tsx` + `src/components/ui/IconPicker.tsx`)

`icons.tsx` mapeia o nome técnico de cada ícone para o componente do `lucide-react` e expõe
`iconOptions`: ~120 opções **rotuladas em pt-BR** e agrupadas por tema (moradia, alimentação,
transporte, saúde, estudo, lazer, compras, dinheiro, pessoas/pets, outros). Ícone puramente
de interface (lixeira, engrenagem, fechar...) fica **fora** de `iconOptions` de propósito.

Os três formulários que escolhem ícone (categoria, conta e meta) usam o mesmo componente,
`IconPicker`, com **busca** (ignora acento e casa também com o nome técnico) e **rolagem**:
com o catálogo grande, uma grade fixa empurraria o resto do modal para fora da tela.

## Funcionalidades desativadas por decisão

| Funcionalidade | Como está desativada | Como reativar |
|---|---|---|
| **Assistente IA ("FIN")** — `AIAssistantPage` | Flag `AI_ASSISTANT_ENABLED = false` em `src/lib/featureFlags.ts`: o item sai do menu (desktop e mobile) e a rota `assistant` cai no `Dashboard`. O componente segue no código e é **renderizado no smoke** (rede de segurança contra tela branca, não exposição) | Trocar o flag para `true` (o ícone `bot` já existe em `icons.tsx`) |
| **Seção "Segurança"** das Configurações (alterar senha, 2FA, sessões ativas) | Flag `ACCOUNT_SECURITY_ENABLED = false` em `src/lib/featureFlags.ts` — a seção inteira não é renderizada, **mesmo com o login já integrado** | Só ligar depois de: **remover** o card "Sessões ativas" (o Supabase Auth não tem API de sessões), decidir o 2FA (MFA tem custo de bloqueio — exige códigos de recuperação) e definir se a troca de senha pela UI substitui o fluxo por e-mail que já funciona |
| **Cadastro de novas contas** | Não existe formulário de cadastro. A conta é criada pelo **próprio provedor no primeiro login** (Google/Apple) ou pelo painel do Supabase (e-mail/senha) | Volta na fase de abertura para terceiros, junto com planos/pagamento e com **Termos de Uso + Política de Privacidade** — hoje esses documentos não existem, e um checkbox de consentimento apontando para página inexistente era pior que não ter cadastro |
| **Login de demonstração** | **Removido**: `LoginPage` agora autentica de verdade (sessão do Supabase Auth). O rodapé `"Demo: Clique em ent…"`, os botões Apple/Google inertes e o checkbox de termos falso saíram do código | — (concluído) |
| **Seletor de idioma** | **Removido** — era um `<select>` inerte (sem `onChange`, sem i18n). Internacionalização está no roadmap | Implementar i18n e reintroduzir o controle |

> **Por que esconder em vez de deixar visível:** esses controles afirmavam coisas que não
> aconteciam — *"Senha alterada com sucesso!"* sem alterar nada, *"2 dispositivos
> conectados"* e uma lista de sessões com *"iPhone 15"* inventados, e *"Última alteração:
> há 30 dias"*. Escondidos, o app não mente; e os handlers ficam prontos para a Fase F.

A tela existe completa no código (chat com respostas calculadas localmente a partir dos
dados reais — não chama nenhuma API de IA). **Não é uma pendência**: é uma decisão de
produto, e reativar não exige nenhuma outra alteração.

## Funcionalidades simuladas ou não integradas

| Item | Situação | Onde |
|---|---|---|
| **Open Finance** | **Implementado de verdade** (Pluggy): o widget oficial cuida de escolher a instituição, validar credenciais e pedir MFA; o app só registra o `itemId` e pede a sincronização ao backend. Nada de dado fictício — `mockAccount`/`mockTransactions`/`delay` foram removidos. Cada sincronização entra no **Histórico de importações** (formato `Open Finance`): dá para ver o que veio, o que já existia e desfazer o lote — sem mexer no saldo, que é da instituição | Configurar `PLUGGY_CLIENT_ID`/`SECRET` no `backend/.env` (ver `docs/operacao.md`) |
| **Mercado Pago** | **Implementado, mas restrito ao dono** (recurso pessoal): card próprio em Importações que **só aparece** quando o backend confirma (`/api/mercadopago/status`) que o usuário é o dono. Sem OAuth nem widget — o backend usa a API do Mercado Pago e o navegador só pede a sincronização. Cada sync entra no **Histórico de importações** (formato `Mercado Pago`) e pode ser desfeito; o saldo da conta é calculado a partir das movimentações importadas. Traz os **pagamentos** em que você é pagador (despesas) **ou recebedor** (receitas, como Pix recebido); o saldo da carteira e transferências internas não são expostos pela API | Configurar `MERCADOPAGO_ENABLED`/credenciais e `MERCADOPAGO_OWNER_*` no `backend/.env` (ver `docs/operacao.md` §8). Desligado, o card não existe para ninguém |
| **Import de PDF** | **Implementado**: o PDF é lido no **servidor** (`pypdf` + `backend/app/domain/pdf.py`) e volta como lançamentos prontos, que seguem o mesmo preview/confirmação/deduplicação do OFX. O `ImportFileModal` tem um seletor de **Destino — Conta ou Cartão**: no destino **Cartão** (card "PDF Fatura do Cartão") a leitura vai no `modo=fatura` (resumo e PAGAMENTO ignorados, ano do ciclo) e cada compra entra com `cardId` e **sem** conta; um cartão sincronizado (Open Finance) mostra aviso de possível duplicidade. PDF digitalizado (imagem) não tem texto — a API responde 422 explicando que aquele caso exigiria OCR | `src/components/import/ImportFileModal.tsx` + `backend/app/routers/imports.py` |
| **Extrator configurável (PDF Extrato)** | **Implementado**: depois de escolher o arquivo, a tela **analisa a estrutura** e pergunta *"Configurar estrutura do extrato?"* — **configurar é opcional**. `Continuar automaticamente` usa o extrator semântico (rótulos, colunas, continuidade de saldo); `Configurar estrutura` abre o `EstruturadorExtrato`, que mostra **a tabela lida do PDF**: as **legendas ficam nas colunas** (cada uma com o seletor de função e uma dica do tipo lido — data/dinheiro/saldo/texto) e **cada linha é uma movimentação** (as células na coluna certa). O usuário marca **DATA / DESCRIÇÃO / VALOR DA MOVIMENTAÇÃO / IGNORAR**; a leitura vertical (blocos) aparece como lista de elementos. A ordem das colunas não define o significado e **saldo nunca vira `amount`** (§14). O modelo pode ser salvo (§18) e é reconhecido por **assinatura do documento** (§19); modelo incompatível **não** é aplicado. Com baixa confiança, a prévia sugere `Configurar estrutura` sem bloquear nada | `src/components/import/EstruturadorExtrato.tsx` + `backend/app/domain/pdf_config.py` + `pdf_estrutura.py` |
| **Parsing de extrato** | OFX/CSV/Excel rodam no **navegador** (`read-excel-file`, `src/lib/csv.ts`, `src/lib/ofx.ts`); o **PDF** roda no servidor (texto simples **e** modo layout). O backend tem o pipeline equivalente em `POST /api/imports`. **O MODELO não é o MOLDE**: a configuração do usuário é *coleta* (de onde ler); o molde (`domain/ingest.py::normalizar`) segue intocado e recebe `{date, description, amount, type}` já identificados | `src/components/import/ImportFileModal.tsx` |
| **Dedup de importação** | Roda no **servidor** (`backend/app/domain/ingest.py` chama `dedup.py`): o cliente só faz a prévia. O portador é a **conta OU o cartão** (`accountId \|\| cardId`) — dois cartões diferentes com a mesma compra **não** são duplicata. `src/lib/importDedup.ts` espelha a regra (paridade testada) e faz só a **estimativa** de duplicadas na tela | `POST /api/imports` |
| **Import assíncrono (fila)** | Lote **acima do teto síncrono** (estimativa > `LIMITE_SINCRONO_SEGUNDOS` = 60 s, em `src/lib/importWindow.ts`) não usa o `POST /api/imports`: vai por `POST /api/imports/upload` (arquivo ORIGINAL + itens já coletados) e o servidor **enfileira** — o cliente só acompanha `GET /api/imports/{jobId}/status` (2 s, com folga crescente até 15 s) e mostra o estado. Lote pequeno continua **síncrono**. No Histórico, o selo de estado aparece só quando o lote **não** está concluído; em `failed`, o `error` do recibo vira o `title` do selo. O caminho assíncrono **não** depende de dependência nova no frontend | `src/lib/importWindow.ts` (decisão), `src/lib/importStatus.ts` (rótulos), `src/services/imports.ts` (upload/status) + `backend/app/services/import_worker.py` |

| **Login** | Não existe. `setAuthToken()` está pronto em `api.ts`, mas ninguém o chama | — |

## App instalável (PWA)

O app pode ser instalado no celular como se fosse nativo ("Adicionar à Tela de Início").
Peças envolvidas:

| Peça | Arquivo | O que faz |
|---|---|---|
| Manifest | `public/manifest.webmanifest` | Nome, cores, `display: standalone`, ícones (192/512/maskable) e `start_url` |
| Ícones de app | `public/icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png` | Ícone na tela inicial; o `maskable` respeita a máscara do Android e o do iOS é opaco |
| Ícone do navegador | `public/favicon.svg` | Marca "F" (o arquivo anterior era o **logo do Vite**, herdado do template) |
| Service worker | `public/sw.js` + registro em `src/main.tsx` | Necessário para o Chrome oferecer a instalação. **Não guarda cache**, para nunca servir versão antiga |
| Meta tags | `index.html` | `theme-color` (claro/escuro), `apple-touch-icon`, `apple-mobile-web-app-capable`, `viewport-fit=cover` |
| Área segura | `@utility pb-nav` / `pb-safe` em `src/index.css` | Menu inferior e conteúdo não ficam sob a barra de gestos do iPhone |

Os PNGs são gerados por `scripts/generate-icons.py` (Pillow): rode
`python scripts/generate-icons.py` apenas se a marca mudar.

### Como testar no celular

O navegador **só registra service worker em contexto seguro** (HTTPS ou `localhost`). Por
isso, abrir `http://192.168.x.x:5173` pelo celular na rede local **não** habilita a
instalação — o Chrome trata como site comum (no iOS, "Adicionar à Tela de Início" até
funciona, mas sem o pacote completo). Para testar de verdade: publique o build em HTTPS,
exponha o dev server por um túnel HTTPS, ou use um domínio com certificado.

Depois: no **Android/Chrome**, menu → *Instalar aplicativo* (ou o banner automático); no
**iOS/Safari**, *Compartilhar → Adicionar à Tela de Início*.

### O que o PWA ainda NÃO faz

Não há **funcionamento offline** nem cache de assets — o service worker é intencionalmente
vazio. Sem rede, o app abre com o último estado espelhado no `localStorage` e a
`SyncBanner` avisa que as alterações não foram salvas. Offline "de verdade" (cache de
assets + fila de escritas) está no roadmap.

## Pendências e dívidas técnicas

### 1. ✅ RESOLVIDO (Fase A) — Backup, restauração e "excluir todos os dados"

**Como estava:** os três botões de Configurações falavam **só com o `localStorage`**, que
depois da migração passou a ser um mero espelho. Resultado: a restauração era sobrescrita
pelo `hydrateDb()` no reload (o "sucesso" durava até recarregar) e o "excluir tudo" não
apagava nada — o servidor seguia intacto.

**O que foi feito:**
- **Backend:** novo `POST /api/admin/reset`, com teste. Sem autenticação zera todas as
  tabelas; com autenticação apaga apenas os dados do usuário e **preserva** dados globais
  compartilhados (ex.: `institutions`). (Depois da auditoria de segurança, o modo sem
  autenticação passou a valer **só fora de produção** — veja `backend/README.md`.)
- **`db.ts`:** passou a expor `exportAllData()` (lê o cache hidratado, não o espelho),
  `importAllData()` (`POST /admin/import-all`) e `resetAllData()` (`POST /admin/reset`).
- **`App.tsx`** (`handleExportData`/`handleImportData`/`handleReset`, ~:1245-1266): usam as
  funções acima e, em caso de falha, mostram toast de erro em vez de afirmar sucesso.
- O diálogo de confirmação deixou de dizer "dados locais" e passou a dizer que remove os
  dados **no servidor**.

### 2. ✅ RESOLVIDO (Fase A) — `DATA_KEYS` incompleto

**Como estava:** `DATA_KEYS` (`settings.ts`) listava 14 das 25 coleções à mão, e o backup
omitia 11 coleções com dados reais (`costCenters`, `recurrenceRules`, `patrimonyItems`,
`goalMovements`, `employees`, `proLabore`, `inventoryProducts`, `inventoryMovements`,
`profitDistributions`, `taxProfiles`, `cardStatementPayments`).

**O que foi feito:** a lista passou a ser **derivada** das coleções — `RESOURCE_NAMES`
(`db.ts:72`), com um único mapeamento explícito (`proLaboreList` → `proLabore`).
`DATA_KEYS` deixou de existir: uma coleção nova em `db.ts` entra no backup automaticamente.

### 3. ✅ RESOLVIDO (Fase D) — Erro de sincronização agora é visível

**Como estava:** uma falha de rede em leitura/escrita virava apenas `console.error`; o
usuário via a UI otimista e não tinha como saber que nada foi salvo.

**O que foi feito:** o repositório passou a publicar um **estado de sincronização**
observável (`subscribeSyncStatus` em `collection.ts`), que conta as requisições em voo e
guarda o último erro. O componente **`SyncBanner`** (`src/components/layout/SyncBanner.tsx`),
renderizado logo abaixo do cabeçalho, mostra:

- **erro** → faixa vermelha com o **motivo real**: *"Sua sessão expirou"* (401), *"Acesso negado
  pelo servidor"* (403), *"O servidor respondeu com erro (500)"* — e, aí sim, *"Sem conexão com
  o servidor"* quando o `fetch` rejeitou (rede/CORS/tempo esgotado) —, com botão **Tentar de
  novo** (re-hidrata tudo) e o número de alterações ainda não enviadas;
- **servidor hibernando** → faixa *"Acordando o servidor…"* — só quando a falha *parece* cold
  start (`pareceColdStart`); um `500` de aplicação **não** entra aqui;
- **requisições em voo** → faixa discreta *"Sincronizando…"* (o indicador de salvamento);
- **tudo certo** → nada é renderizado.

> A tradução do erro mora em `src/lib/syncMessages.ts` (com teste). Antes, **qualquer** falha
> virava "Sem conexão com o servidor": um erro de schema 500 passou por queda de rede e a
> investigação foi parar em Render/Cloudflare/cron. Cada operação limpa apenas a **própria**
> falha (`falhas` em `collection.ts`) — um sucesso não apaga mais o erro de outra coleção.

### 4. ✅ RESOLVIDO (Fase D) — Fim dos dados de demonstração como fallback

**Como estava:** `createRemoteCollection(resource, seed)` preenchia o cache com o `seed`
quando não havia nada no `localStorage`. Num navegador novo com o backend fora do ar, o app
exibia contas, transações e metas fictícias **como se fossem do usuário**.

**O que foi feito:** as coleções não recebem mais dado inicial — sem servidor e sem espelho
local, a tela fica **vazia** (que é a verdade). O arquivo `src/data/seed.ts` foi **removido**:
os dados de demonstração existem apenas em `backend/app/domain/seed.py`, semeados na primeira
execução do backend. Isso também elimina a duplicação que permitiria os dois conjuntos divergirem.

### 5. ✅ RESOLVIDO (Fase C) — Código morto

**O que foi feito:**

| Item | Ação |
|---|---|
| `src/components/forms/GoalDepositModal.tsx` | **Removido** (nunca importado; o depósito é inline no `GoalExpandedPanel`) |
| `src/components/ui/Spinner.tsx` | **Passou a ser usado** no loader de hidratação do `AppProvider` |
| `createCollection` (local) em `collection.ts` | **Removido** — `db.ts` usa apenas `createRemoteCollection` |
| `apiBaseUrl()` em `api.ts` | **Removido** |
| `clearAll()` em `storage.ts` | **Removido** (o reset agora apaga recurso a recurso) |
| `pendingOccurrences`, `occurrenceToTransaction`, `dueOccurrences`, `occurrenceKey` em `lib/recurrence.ts` | **Removidos** — a regra vive no servidor; manter cópia permitiria gerar a mesma ocorrência duas vezes |
| `statementCycleForDate` (`creditCardStatements.ts`), `emptyTaxProfile` (`tax.ts`) | **Removidos** (sem uso) |
| `pendingWrites()` em `collection.ts` | Deixou de ser exportado (uso interno) |
| `setAuthToken()` em `api.ts` | **Mantido de propósito** — é o ponto de integração do login (Fase F), agora com comentário explicando |

### 6. ✅ RESOLVIDO (Fase E) — Testes unitários do frontend

**Como estava:** não havia runner de testes. Todo o `src/lib/` — dedup, recorrência,
faturas, DRE, impostos, folha, patrimônio — ficava sem teste, e a paridade era verificada
apenas do lado Python.

**O que foi feito:** **Vitest** (`npm run test:frontend`) — começou com **26 testes** em 3 arquivos (os
números atuais ficam na tabela de verificação, no fim do documento), espelhando os testes de paridade do
backend com **os mesmos vetores**:

| Arquivo | Cobre |
| `src/lib/importStatus.test.ts` | estado do lote **assíncrono** (F2): rótulos por estado, o que conta como "em andamento" e quando o selo do Histórico aparece (nunca no lote concluído/síncrono) |
| `src/services/imports.test.ts` | envio do lote: `POST /imports` (síncrono, com o teto de 300 s) e a **fila** (F2) — multipart com arquivo + itens, e o acompanhamento que repete a consulta até sair de `pending`/`processing` |
| `src/services/realtime.test.ts` | canal de tempo real (F4): o envelope com `event`/`action` continua sendo `data.changed` (o cliente antigo não quebra), `auth.error` não é aviso de dados, e a entrega por assinatura (`["*"]` avisa todos, cancelar para de avisar) |
| `src/services/lastro.test.ts` | **ajuste de lastro** (§61): `POST /lastro/ajustar` com o workspace e a devolução do que foi ajustado (inclusive o par de investimento) |


|---|---|
| `src/lib/importDedup.test.ts` | hash djb2 (os vetores do Python), normalização, similaridade Jaccard, prioridade externalId→FITID→hash→similaridade, classificação do lote e o **portador conta-ou-cartão** (§P2) |
| `src/lib/importDestination.test.ts` | destino do lote (§I1): cartão envia `cardId` e **não** `accountId` (e vice-versa), parcelas e override de categoria |
| `src/services/importPdf.test.ts` | leitura do PDF no servidor: multipart, modo fatura (`modo`/`anoPadrao`/`cardId`), erro de OCR, **análise da estrutura** (`/imports/pdf/analisar`) e o `config` do modelo (enviado só quando existe) |
| `src/lib/pdfEstrutura.test.ts` | **modelo de extração**: papéis e rótulos, montagem a partir da sugestão do servidor, validação do contrato (1 data + descrição + valor), formato enviado ao servidor, compatibilidade de modelo salvo (§19) e a estrutura de visualização do lote (§D10) |
| `src/services/pdfExtractModels.test.ts` | **modelos salvos no `localStorage`**: salvar/listar/remover, atualização sem duplicar, reconhecimento pela assinatura e o registro de qual modelo cada lote usou |
| `src/components/import/EstruturadorExtrato.test.tsx` | **apresentação do configurador** (render SSR, sem DOM): legendas na **horizontal** (uma por coluna), cada **linha de exemplo é uma movimentação** com as células na coluna certa, as quatro funções disponíveis e a dica de tipo/saldo |
| `src/lib/recurrence.test.ts` | aritmética de datas, próxima ocorrência por frequência, `nextDueDate` e equivalente mensal |
| `src/lib/creditCardStatements.test.ts` | ciclo da fatura, rótulo do mês, compras e valor em aberto |
| `src/lib/importBatch.test.ts` | **consulta do lote** (Histórico de Importações): ordem por `transactionIds`, transação do lote fora da lista (defensivo), veredito `renomeada` e resumo (total/renomeados) |
| `src/lib/faturaPeriodo.test.ts` | **ano de referência da fatura**: `YYYY-MM` válido vira o ano do ciclo; vazio/inválido cai no ano de hoje (`hoje` injetável) |
| `src/lib/money.test.ts` | **máscara de dinheiro** (`10,00`): centavos digitados, vazio → `0,00`, negativo, normalização do valor de um lançamento existente e leitura de volta |
| `src/components/charts/FinancialDonutChart.test.ts` | **rosca por categoria** (render SSR, sem DOM): "Outros" preserva a soma e respeita o `legendLimit`, a cor da fatia é a cor da categoria e a paleta entra só como fallback (§P2 5A/6A) |

**Valores em dinheiro (`MoneyInput` + `src/lib/money.ts`).** Todo campo de **R$** mostra sempre a
máscara `10,00` (vírgula, duas casas) e **abre em `0,00`**. A regra é pura (`src/lib/money.ts`) e o
componente vive em `src/components/ui/Field.tsx`, ao lado do `Input`:

- `mascararCentavos` — o que se digita empurra o valor para a direita (`1` → `0,01`, `1000` → `10,00`);
- `formatarMoeda` — normaliza para a máscara qualquer valor vindo de fora (número, `"10"`, `"50.5"`),
  para a **edição** abrir já formatada;
- `valorDaMoeda` — lê de volta em reais (tolerante a `1.234,56`).

O valor trafega como **string já mascarada**, então as conversões dos formulários
(`Number(valor.replace(',', '.'))`) seguem funcionando. Negativo é permitido só onde faz sentido
(`permitirNegativo`, nos saldos). **Percentuais e quantidades inteiras continuam `type="number"`.**

**Importação por arquivo (`ImportFileModal`).** Dois ajustes que fecham a conferência da prévia:

- **Mês/ano de referência da fatura** (`Input type="month"`), visível só no destino **Cartão** com
  **PDF**: vira o `anoPadrao` enviado ao servidor (`src/lib/faturaPeriodo.ts`), para as datas
  `dd/mm` sem ano caírem no ciclo certo. Trocar o valor **re-lê** o PDF já escolhido (guardado em
  memória) — sem laço, o guarda compara com o último mês lido. **Limitação:** um único ano não
  resolve a virada de ano (compras de dezembro num ciclo que fecha em janeiro).
- **Linhas ignoradas**: a prévia do PDF mostra quantas linhas não eram lançamento (cabeçalho,
  resumo ou pagamento), quando houver — vale para extrato e fatura.
- **Cuidado com os efeitos da modal**: `accounts`/`cards` do `AppContext` são **arrays novos a cada
  render** (o provider usa `.filter`). Nenhum efeito que zere estado pode depender deles — o reset
  da modal usa `useRef` + `isOpen`, e o preenchimento de conta/cartão padrão só age quando o campo
  está vazio. Foi esse acoplamento que fazia a janela de configuração do extrato “sumir”
  (ver `docs/plano-extrator-pdf-configuravel.md` §9).
- **Como as colunas são lidas**: por **coordenadas x/y** do PDF (`visitor_text` no servidor →
  `pdf_estrutura.agrupar_fragmentos`), que é o que impede juntar duas colunas quando o texto do modo
  layout vem com um único espaço entre elas. O texto do modo layout fica como reserva e, se um PDF
  não entregar coordenadas, a grade do configurador sai imprecisa (a extração automática continua).

**Prévia SEM categorizar (§D8).** A tabela da prévia mostra **Data | Descrição | Valor** — a coluna
Categoria e o `<select>` por linha foram **removidos**. A categorização continua acontecendo no
servidor (`ingerir_lote`: regra → aprendizado → palavras-chave), exatamente como quando nenhum
override era enviado, e o usuário reclassifica **depois** (na edição do lançamento ou na
Conciliação). O cliente deixou de mandar `categoryId`/`categorySource` no lote.

**Detalhe do lote com a estrutura do modelo (§D10).** Quando o lote foi importado com um modelo de
extração do usuário, o detalhe expandido do Histórico exibe a **mesma estrutura configurada** —
`Data | Descrição | Valor` —, porque as demais informações do PDF (saldo, ID, agência) foram
IGNORADAS na coleta. Lotes de outras origens, ou importados automaticamente, mantêm a tabela
completa (Hora, Nome de origem/atual, Categoria) — **nada muda fora do PDF Extrato**. O vínculo
lote→modelo fica no `localStorage` (`src/services/pdfExtractModels.ts`); se o storage for limpo, o
lote apenas volta à tabela completa.

**Limitações conhecidas do extrator de PDF** (e o motivo de cada uma):

- **Modo layout é *best-effort*.** As colunas são lidas de `extraction_mode="layout"` do `pypdf`
  (células separadas por 2+ espaços). Um PDF que **não aceite** esse modo perde a noção de coluna e
  a análise cai para `LIST` / `MULTILINE` / `UNKNOWN` — a extração continua (texto simples + parser
  conservador), mas a grade visual do configurador não aparece. A evolução natural, se algum PDF
  real desalinhar, é o `visitor_text` do `pypdf` (coordenadas x/y em unidades PDF) em vez dos
  deslocamentos de caractere.
- **OCR continua fora de escopo.** PDF digitalizado (imagem) não tem camada de texto: a API responde
  **422** explicando que aquele caso exigiria OCR (`pypdf` não faz reconhecimento de imagem). Vale
  para extrato e fatura, com e sem configuração.
- **Modelos salvos são locais ao navegador.** Ficam no `localStorage` (`fincontrol:pdfExtractModels`),
  conforme decisão registrada (D9): não acompanham o usuário entre dispositivos e não vão para o
  backup do servidor. Limpar os dados do site só faz o lote voltar à tabela completa — nenhum
  lançamento é afetado.

**Divergência encontrada pelos testes:** `cardPurchases` (TS) incluía compras **canceladas**,
enquanto `card_purchases` (Python) as exclui — uma compra cancelada inflava o total da fatura
no cliente e não no servidor. Corrigido, com teste cobrindo o caso.

### 7. ✅ RESOLVIDO (Fase A) — Cobertura do smoke

**Como estava:** o smoke renderizava `MainLayout` + 18 páginas de `src/pages/`, e deixava de
fora as 11 telas que viviam (sem `export`) dentro de `App.tsx`, além de
`FixedExpensesPage`/`VariableExpensesPage`. Um erro de render nessas telas só apareceria
quando o usuário navegasse até ela.

**O que foi feito:** as 11 telas foram exportadas e incluídas no `scripts/smoke-render.tsx`.
O smoke passou de **19 para 32 raízes de render** — a navegação inteira. A extração dessas
telas para `src/pages/` foi concluída na Fase E (ver item 11).

### 8. ✅ RESOLVIDO (Fase C) — Cards clicáveis sem ação

**Como estava:** os 8 cards de tipo de relatório na `ReportsPage` tinham `cursor-pointer` e
`hover:shadow` sem nenhuma ação — prometiam interação que não existia (a affordance falsa foi
removida na Fase C, virando cards informativos).

**O que foi feito agora:** cada card voltou a ser clicável, mas para abrir de verdade um painel
expansível **inline**, logo abaixo da linha do card, revelado com sweep da esquerda para a
direita (`clip-path`, respeitando `prefers-reduced-motion` via `useReducedMotion`). Um painel por
vez; "Recolher" fecha. A acessibilidade é real: `<button>` com `aria-expanded`/`aria-controls`.

Os 8 relatórios têm **dono único de análise** (nada se repete entre painéis nem com o gráfico do
topo / Dashboard): Receitas (status e concentração das entradas), Despesas/Custos (status,
fixo × variável e, na Empresa, centro de custo), Categorias (composição — único donut),
Fluxo de Caixa (liquidez e projeção — único gráfico), Cartões (exposição de crédito),
Patrimônio (riqueza líquida), Parcelamentos (dívida futura) e Personalizado (recorte + export
própria). As agregações puras ficam em `src/lib/reportSections.ts`, com testes em
`reportSections.test.ts`.

**Cores e composição por categoria (§P2).** A composição tem **dono único** — `categoryBreakdown`
(por id, rotulando "Sem categoria") e `categoryBreakdownWithColor`, que anexa a cor — em
`src/lib/reportSections.ts`. A **cor também tem dono único**: `Category.color`, escolhida em
Configurações → Categoria → Cor (ou no gerenciador de categorias). Trocar a cor de uma categoria vale
na hora no Dashboard, nos Relatórios, em Receitas/Orçamento e nas listas; `DONUT_COLORS` é **apenas
fallback** para categoria sem cor. A rosca mostra no máximo `legendLimit` itens e agrupa o excedente em
**"Outros"** (cor neutra `#64748b`), então a soma das fatias sempre fecha com `totalByType`. As
**razões** (`share`, % recebido, Fixas × Variáveis) usam a mesma base do numerador e do denominador —
`expenseStructure` (§P2 5). A tela **Centros de Custo** usa `costCenterStructure` — a composição por
categoria dentro do centro sai do mesmo dono (por id, pelo contrato), então cancelado e previsto sem
cartão não entram no total e duas categorias homônimas não viram uma linha.
**Impacto (7A):** o quadro "Receitas por categoria" conta só o que foi
**recebido** (contrato §3), então passou a exibir valores **menores** — iguais aos cards da própria
tela, que já usavam `statusBreakdown`.

### 9. ✅ RESOLVIDO (Fase C) — Comentários desatualizados

- `storage.ts` deixou de dizer "quando o backend existir" — descreve o papel real (espelho do
  cache e flags locais, como o tema).
- `collection.ts` não descreve mais `createCollection` como fallback (a função foi removida).
- `importTemplates.ts` foi **removido** (§13): o mapeamento de colunas vive na própria modal de
  importação. O card "Modelos" e o `ImportTemplateModal` não existem mais.
- `openFinance.ts` descreve o que de fato faz.
- Em `recurrence.ts`, o bloco removido virou um comentário explicando **por que** a regra não
  mora mais no cliente.

### 10. ✅ RESOLVIDO (Fase C) — Idioma inconsistente

`src/main.tsx` passou a lançar o erro em português:
*"Não foi possível encontrar o contêiner #app no DOM."*

## Pendências abertas

### ✅ RESOLVIDO — Extração das telas que viviam no `App.tsx`

Das 13 peças originais do `App.tsx` (12 telas + o shell), **todas foram extraídas** — uma por
vez, cada passo validado por `tsc` + testes + smoke + build. Tela nasce em `src/pages/` e o
shell em `src/components/layout/`:

| Extraída | Arquivo | Smoke (bytes) |
|---|---|---|
| `NotificationsPage` | `src/pages/NotificationsPage.tsx` | 617 |
| `CashFlowPage` | `src/pages/CashFlowPage.tsx` | 7636 |
| `DREPage` | `src/pages/DREPage.tsx` | 2890 |
| `InvestmentsPage` | `src/pages/InvestmentsPage.tsx` | 6688 |
| `ReportsPage` | `src/pages/ReportsPage.tsx` | 14400 |
| `BudgetPage` | `src/pages/BudgetPage.tsx` | 4811 |
| `AccountsPage` | `src/pages/AccountsPage.tsx` | 6078 |
| `ClientsPage` | `src/pages/ClientsPage.tsx` | 6982 |
| `AIAssistantPage` | `src/pages/AIAssistantPage.tsx` | 2446 |
| `LoginPage` | `src/pages/LoginPage.tsx` | 1005 |
| `Dashboard` | `src/pages/DashboardPage.tsx` | 19600 |
| `SettingsPage` | `src/pages/SettingsPage.tsx` | 11271 |
| `MainLayout` (é layout, não tela) | `src/components/layout/MainLayout.tsx` | 39313 |

A extração da `LoginPage` exigiu mover antes as marcas dos provedores para
`src/components/ui/ProviderMarks.tsx` (`GoogleMark`/`AppleMark`), que agora têm casa própria.
As três últimas exigiriam que tela importasse do `App.tsx` (ciclo), então as constantes
compartilhadas saíram antes para módulos neutros: `THEME_OPTIONS` → `src/lib/themeOptions.ts`
e as flags → `src/lib/featureFlags.ts`.

`src/App.tsx` caiu de **2.872 → 46 linhas** (só `BootSplash`, `AuthGate` e o `App`) e
`src/pages/` passou de **18 → 30 arquivos**.

**Como verificar que cada extração não mudou nada:** o `npm run smoke` mede o HTML renderizado de
cada tela. Numa extração correta, o tamanho em bytes **permanece idêntico** ao de antes (foi o que
ocorreu nas 13 acima — os bytes do `MainLayout`/`Dashboard`/`SettingsPage` bateram exatamente com o
baseline de antes do movimento). Qualquer divergência é sinal de que algo se perdeu no caminho — foi
assim que um `ReportsPage (0)` denunciou um fechamento perdido durante o movimento.

> Os bytes só são comparáveis porque o smoke tem **ambiente fixo**: o `.env.smoke` declara "sem
> Supabase" e o `vite.config.ts` **descarta as `VITE_*` do host** no modo `smoke` (variável de
> ambiente vence arquivo `.env` no Vite). Antes disso, o mesmo smoke media a tela de login como
> **4912** bytes no build do Cloudflare Pages (formulário) e **1005** aqui (aviso) — e o deploy do
> site foi barrado por causa disso.

**Não há critério técnico que exija o movimento** — é organização. A regra vigente é: tela nova já
nasce em `src/pages/` e layout em `src/components/layout/`.

### ✅ RESOLVIDO — Relatórios detalhados por tipo

Os 8 cards da `ReportsPage` agora abrem painéis expansíveis com a análise própria de cada tipo
(ver §8). A composição mora só em "Categorias", o gráfico de saldo só em "Fluxo de Caixa" e o
recorte com exportação própria em "Personalizado".

### ⏳ Offline "de verdade" no PWA

O service worker é intencionalmente vazio (não cacheia nada). Falta cache de assets + fila de
escritas para uso sem rede além do espelho em `localStorage`.

### ⏳ Restante do roadmap

Internacionalização (o seletor foi removido por ser inerte), code splitting (o build avisa de
1,16 MB / 323 KB gzip), paginação nas listagens.

## Correções aplicadas

### Fase A
- **`POST /api/admin/reset`** novo no backend, com teste — backup, restauração e reset
  deixaram de ser decorativos: `exportAllData`/`importAllData`/`resetAllData` (`db.ts`)
  falam com a API (itens 1 e 2).
- **`DATA_KEYS` eliminada**: a lista de recursos passou a ser derivada das coleções
  (`RESOURCE_NAMES`), então o backup cobre tudo.
- **Smoke de 19 → 32 telas**: as 11 telas que viviam no `App.tsx` foram exportadas e
  incluídas na verificação (item 7).
- **UI que mentia removida**: seção "Segurança" (senha/2FA/sessões ativas) oculta atrás de
  `ACCOUNT_SECURITY_ENABLED`, seletor de idioma inerte retirado.

### Fase B
- `userProfile`, `importTemplates` e `openFinanceConnections` passaram a usar a API. Antes
  havia três cópias em `localStorage` — e o Open Finance tinha **duas fontes de verdade**
  para o mesmo dado (coleção + serviço).
- Backend: `userId` em `Category`, `Notification`, `ImportTemplate`, `UserProfile` e
  `OpenFinanceConnection`, com checagem de posse unificada (`owns_row` em
  `routers/generic.py`) e teste do caso multi-usuário.
- `db.ts` passou de 25 para **27 coleções**; `ImportTemplate` e `UserProfile` foram para
  `src/types/index.ts` (fonte única do contrato, como os demais tipos).

### Fase C
- **Código morto removido**: `GoalDepositModal`, a `createCollection` local, `apiBaseUrl`,
  `clearAll` e os órfãos de `recurrence.ts`/`creditCardStatements.ts`/`tax.ts`. A varredura
  de exports sem uso passou a apontar apenas `setAuthToken` (mantido como ponto do login).
- **Funções de recorrência duplicadas eliminadas do cliente** — a geração de ocorrências
  agora existe só no servidor, o que remove o risco de gerar a mesma ocorrência duas vezes.
- `ReportsPage` sem affordance falsa; mensagem de erro do `main.tsx` em português; comentários
  desatualizados corrigidos; `Spinner` passou a ser usado no loader de hidratação.

### Fase D
- **Erro de sincronização visível**: estado observável em `collection.ts` +
  `SyncBanner` (faixa vermelha com "Tentar de novo" / faixa discreta "Sincronizando…").
- **Fim do fallback com dados fictícios**: as coleções não recebem mais `seed`; sem servidor
  a tela fica vazia. `src/data/seed.ts` removido — a demonstração vive só no backend.
- **App instalável (PWA)**: manifest, ícones (inclusive maskable e `apple-touch-icon`),
  service worker sem cache, meta tags de app e ajuste de área segura no menu inferior.
  O `favicon.svg` deixou de ser o logo do Vite e o `icons.svg` (não usado) foi removido.
- **Login de demonstração oculto** (`AUTH_SCREEN_ENABLED`) — a flag deixou de existir na fase
  de autenticação, quando a tela passou a autenticar de verdade.

### Fase E
- **Vitest + 24 testes** de `src/lib/`, espelhando os vetores dos testes de paridade do Python.
- **Divergência corrigida**: `cardPurchases` contava compras canceladas (o Python não conta).
- **4 guardas no smoke** que impedem uma funcionalidade desativada de reaparecer na UI.

### Auditoria de bugs (depois da Fase E)

Cinco defeitos reais, cada um provado por um teste escrito para tentar prová-lo — os testes
ficaram como regressão (`src/lib/importDedup.test.ts` e `backend/tests/test_regressions.py`).

| # | Defeito | Impacto |
|---|---|---|
| 1 | `POST /api/transactions` **sem `status` explícito** gravava a linha como `paid`, mas o efeito no saldo usava o payload (sem `status`) → **saldo não era ajustado** e o registro dizia pago | Saldo errado |
| 2 | `null` num campo **obrigatório** (ex.: `{"balance": null}`) estourava a restrição do banco → **resposta 500** | Erro opaco ao cliente |
| 3 | `{"id": null}` passava na validação e estourava na inserção → **500** | idem |
| 4 | `findDuplicate` casava **FITID/ID externo entre workspaces** → importar o mesmo extrato na segunda empresa descartava tudo como duplicado | **Perda de dados** |
| 5 | `tags: null` era gravado como o literal JSON `null` (o SQLAlchemy não converte em NULL do SQL) e a API devolvia `tags: null`, violando `tags: string[]` — e o caminho de **importação** não passava pela validação do CRUD | Contrato quebrado |

**Verificado sem encontrar defeito** (importante para não dar a impressão de que só se olhou o
que quebrou): pagar a mesma fatura duas vezes não debita de novo; transferência com
`toAccountId` ausente não estoura; `PUT` que troca a conta de um lançamento reverte da conta
antiga e aplica na nova; editar valor/status de um lançamento não conta duas vezes; movimento
de estoque com quantidade negativa é rejeitado (422); as 4 guardas de produto continuam válidas.

### Autenticação (login real)

Implementada com o **Supabase Auth**, com quatro decisões que valem registro:

| Decisão | Por quê |
|---|---|
| **Portão de sessão ACIMA do `AppProvider`** (`AuthGate` em `src/App.tsx`) | O `AppProvider` dispara as 27 sincronizações na montagem. Montado antes de existir token, tudo sairia sem `Authorization` e as telas viriam vazias com erro |
| **Três estados** (`checking` / `signedOut` / `signedIn`), não dois | Ao voltar do Google a sessão chega pela URL. Sem o estado "verificando", a tela de login piscaria antes de entrar |
| **Limpeza do cache local no logout** (`clearLocalData`) | `sync()` mantém o cache justamente quando a rede (ou a autorização) falha; sem limpar, quem entrasse em seguida no mesmo dispositivo poderia ver dados do usuário anterior. O dono do cache é gravado e comparado (`cacheOwnerId`) |
| **`POST /api/bootstrap` no primeiro acesso** | Reivindica os registros com `userId IS NULL` (dados de demonstração e o que existia antes do login). Sem isso o app abriria **vazio**, porque o backend filtra por dono. Idempotente e nunca toca em linha de outro usuário |

A tela tem **Google, Apple e e-mail/senha** — canais independentes de propósito: se um falhar,
o outro continua funcionando. Apple exige o programa pago da Apple (ver `docs/operacao.md`);
sem isso o botão responde honestamente que o provedor não está habilitado.

**Sem Supabase configurado** (`.env` ausente, testes, smoke) o app roda em modo "sem login" e
quem barra é o backend — que em produção **recusa subir** com `AUTH_ENABLED=false`. Por isso o
smoke roda com `--mode smoke` lendo `.env.smoke` (valores vazios): ele não pode depender do
`.env` de quem roda.

### Recall do PDF Extrato, prévia e erro de importação

Três defeitos reportados em uso (`IMPORTAÇÕES › PDF EXTRATO`) e o que mudou:

| Sintoma | Causa | Correção |
|---|---|---|
| "Não estão aparecendo todas as transações" | Com **débito e crédito em colunas separadas**, a 2ª coluna de dinheiro caía em `UNKNOWN`, era rebaixada a `BALANCE` e o fallback ignorava saldo — as linhas de entrada sumiam | `debito`/`credito`/`entrada`/`saida` entraram nos rótulos de VALOR (totais checados antes) e o **sinal pode vir da coluna** (`_sinal_do_valor`). `test_debito_e_credito_em_colunas_separadas_sao_lidos` |
| idem, em página com **duas movimentações por linha** | `mapear_linha` guardava só a **primeira** célula de cada coluna: a 2ª movimentação desaparecia **sem contar** em `ignoradas` | `_dividir_linha_dobrada` divide por BANDA (cada banda com exatamente duas células); sem evidência, vira `ROW_NOT_SPLIT` no diagnóstico. `test_duas_movimentacoes_na_mesma_linha_visual_viram_duas` |
| Números da prévia sem correspondência ("141 fora", "131 transações") | O aviso somava dois significados diferentes e a tabela cortava em 50 linhas | Contagens separadas (`foraDaTabela` × `naoReconhecidas` × `motivos`), TODAS as linhas na tabela e "Ver o que ficou de fora" (`PreviaDoLote`) |
| "Não foi possível importar o lote. Nada foi gravado." sem motivo | O toast era um texto fixo; a mensagem do servidor ficava só no console | `importMessages.ts`: a mensagem do servidor prevalece e o status sai no `console.error` |
| **Páginas inteiras faltando** (extrato real do Mercado Pago, 13 páginas: 130 de 166) | A legenda se repete no topo de cada página e `_indice_do_cabecalho` escolhia pela PONTUAÇÃO — elegia a legenda de uma página do MEIO e tudo o que vinha antes era descartado como "acima da legenda", **sem entrar em `ignoradas`** | A PRIMEIRA linha que é só rótulos delimita o corpo; as repetições seguintes são `REPEATED_HEADER`. `test_legenda_repetida_em_cada_pagina_nao_corta_as_primeiras` |
| **Uma movimentação faltando** (`R$ -3.000,00`, o saldo final não fechava) | Um valor longo começa um pouco à ESQUERDA da coluna, caía na banda do ID (já ocupada) e `mapear_linha` **descartava a célula em silêncio** | A célula vai para a banda livre mais adequada (`_banda_livre_mais_proxima`). `test_valor_deslocado_para_a_esquerda_nao_e_perdido` |
| "141 linhas ficaram de fora" com poucas perdidas de verdade | A continuação da descrição (2-3 linhas antes do valor) já era aproveitada, mas contava como "não reconhecida": 114 de 141 | A continuação sai da contagem; sobra o ruído real (27 rodapé/legenda repetida) |

**Resultado no arquivo real** (13 páginas, 01-08-2026 a 31-08-2026): 130 → **166 movimentações**,
entradas R$ 5.272,80, saídas R$ 1.842,44 → **R$ 4.842,44**, saldo final R$ 3.430,36 → **R$ 430,36**
— idêntico aos totais que o próprio PDF declara.

**Escolha das colunas na própria janela:** não existe mais a janela de "Configurar estrutura do
extrato?" nem o configurador separado com o botão **Salvar** — as duas confundiam o fluxo. A
escolha vive **dentro da janela de importação**, no bloco "Colunas do documento", com um aviso
discreto (`text-xs text-gray-400`) lembrando que **dá para escolher quais colunas devem ser
ignoradas** (saldo, ID da operação). O botão principal da janela nasce como **Aplicar** (relê o
arquivo com as colunas escolhidas) e vira **Importar N transações** depois de aplicado — regra pura
em `src/lib/importWindow.ts`. Trocar qualquer papel volta o botão para "Aplicar": importar com uma
estrutura que não foi lida gravaria com a leitura anterior.

**Quando o editor de colunas aparece** (`mostrarEditorDeColunas`, `src/lib/importWindow.ts`): em PDF
de **EXTRATO** com análise + modelo. A regra **não** exige que a análise tenha achado colunas de
data/valor — quem decide o que serve é o usuário. Houve uma versão que exigia (`temColunasUteis`) e o
efeito foi a queixa *"a prévia de seleção das colunas não está aparecendo"* em extratos lidos por
outro caminho (data agrupada, como o do Banco Inter): o editor sumia sem explicação. Hoje ele
**sempre** aparece nesse caso, com um aviso quando a leitura veio da data agrupada.

Na **fatura** (destino cartão) o editor fica de fora de propósito: ela tem fluxo próprio, sem análise
de estrutura (ver `docs/prompt-extrator-fatura-cartao.md`).

**Estimativa de duplicadas com histórico grande:** a prévia estima as duplicadas **no navegador**
(quem decide é o servidor) e isso rodava a cada render. Duas correções:

1. **Índice dos lançamentos existentes** (`indexarExistentes` em `importDedup.ts`): antes, CADA linha
   do arquivo varria a lista inteira (`filter` por portador) e recalculava o `transactionHash` de
   todos os lançamentos da conta. Medido com 2.000 linhas × 5.000 lançamentos: **~4 s → ~8 ms**.
   O índice é montado uma vez por lote (cache por referência de lista) e responde às mesmas perguntas
   na mesma ordem (externalId → fitid → hash → similaridade) — o resultado não muda.
2. **O `workspaceId` ia `undefined`** na comparação, e o workspace faz parte da identidade
   (`sameWorkspace`): a estimativa era **sempre 0** — a tela dizia que nada era duplicata e o botão
   anunciava todas as linhas. Agora usa o workspace atual.

### Envelope de escala (medido)

| Etapa | Custo | Medição |
|---|---|---|
| Leitura do extrato (servidor) | **linear** nas linhas | 5.000 → 0,6 s · 50.000 → 5,3 s · 200.000 → 22 s |
| Lista da prévia | limite de *renderização* | 200 por vez + "Mostrar mais" (total sempre visível) |
| Estimativa de duplicadas (navegador) | **linear** (índice) | 100k×100k → 0,4 s + 0,6 s · 1M×1M → 3,7 s + 5,9 s (**~570 MB**) |
| Gravação do lote (servidor) | **~linear** nas linhas (dedup/pareamento INDEXADOS) + base por página | ver `docs/plano-escala-importacao.md` §10 |
| Pareamento (`parear_workspace`) | **O(H)** (índice por centavo, não mais O(H²)) | — |

Daí o **modelo de tempo** na prévia (`estimarSegundosDaImportacao` + `avisoDeVolume`, em
`src/lib/importWindow.ts`): a estimativa é `páginas × histórico × base + linhas × comparação`
(`FATIA_DE_INGESTAO` = 1.000). Quando passa de **15 s**, a janela avisa QUANTO pode demorar; quando
passa de **60 s** (`LIMITE_SINCRONO_SEGUNDOS`), o lote vai para a FILA — melhor do que esperar e
receber "tempo esgotado" sem explicação.

O plano completo de escala (bloqueios, etapas, guardas e como medir) está em
**`docs/plano-escala-importacao.md`**.

**1 milhão de linhas está FORA do envelope atual** (e não é ajuste de tuning). Os bloqueios:
o payload único com o arquivo inteiro, a dedup e o pareamento em Python varrendo o histórico, e a
hidratação de todas as coleções no cliente. Suportar esse volume exigiria: ingestão em lotes/streaming
com progresso, dedup e pareamento **no banco** (índice único + UPSERT, candidatos por faixa de
data/valor) e paginação do histórico no cliente.

**Listas longas (milhares de linhas):** `PreviaDoLote` desenha no máximo **200** linhas por vez
(`LIMITE_VISIVEL`) e oferece "Mostrar mais", com a contagem "Mostrando 200 de N linhas lidas" sempre
à vista. É limite de *renderização*, não de dado: nenhuma linha é escondida sem aviso — o problema
do antigo corte fixo em 50 era justamente mentir sobre o que existia.

A tabela de **Transações** carrega em lotes de **20** (`LIMITE_VISIVEL`) **pela rolagem** (sentinela no
fim da lista, §6) — o botão "Mostrar mais" deixou de existir — e a legenda "Mostrando X de Y
transações" fica à vista. Antes ela desenhava **sempre** os 20 primeiros (`slice(0, 20)`) e o
cabeçalho anunciava 137 — as demais linhas não existiam em lugar nenhum. Trocar qualquer filtro
volta ao primeiro lote, inclusive o **mês/ano** (novo no topo: opções de
`GET /api/transactions/months`, padrão "Todos os meses", que vira `from`/`to` na lista **e** na
contagem).

Quando a contagem do servidor **falha** (rota fora do ar ou backend desatualizado — aconteceu: um
uvicorn antigo respondia 404 em `/transactions/count`), a tela **não** finge que acabou:
`src/lib/listaPaginada.ts` mantém a rolagem pedindo o próximo lote (o fim só se prova com um lote
incompleto) e avisa "não foi possível contar o total". Antes o fallback era `total = o que já está
na tela`, o que travava a lista em 20 lançamentos sem nenhuma saída.

**Barra de rolagem das janelas:** o corpo do `Modal` ganhou `min-h-0`. Sem ele, num flex em coluna,
o corpo não encolhe abaixo do conteúdo: o `max-h-[90vh]` do modal cortava o excesso com
`overflow-hidden` e o `overflow-y-auto` do corpo nunca entrava em ação — com conteúdo longo (prévia
de centenas de linhas, configurador), o rodapé do modal ficava fora da tela, sem rolagem.

**Importação do lote:** o `POST /api/imports` com as 166 linhas responde **201** (todos importados)
numa base limpa. A deduplicação, porém, é **quadrática no tamanho do histórico** (medido em SQLite
local: ~3 s com 500 lançamentos, ~10 s com 2.000, ~27 s com 5.000), então o teto de 60 s era o
suspeito número um para a falha em produção: o `POST /api/imports` passou a usar `api.postLote`
(teto de 300 s). Se a falha persistir, a mensagem agora diz o motivo e o status. **Otimizar a
deduplicação não foi feito** (mexe no fluxo único de ingestão).

## Testes

| Verificação | Comando | Cobre |
|---|---|---|
| Unitários | `npm run test:frontend` | **369 testes** (46 arquivos): `src/lib/` (dedup, totais, recorrência, faturas, categorização, estrutura do modelo de extração e mensagens de login) com os mesmos vetores do Python, além dos serviços de leitura de PDF, de modelos salvos, do render do configurador e da rosca por categoria |
| Tipos | `npx tsc --noEmit` | Todo o `src/`, incluindo os arquivos de teste |
| Render (SSR) | `npm run smoke` | **33 telas** + **7 guardas**, rodando em modo `smoke` determinístico (não depende do `.env` de quem roda) |
| Build | `npm run build` | `tsc` + bundle de produção |
| Backend | `npm run test:backend` | 603 testes (+5 de integração pulados sem `RUN_DB_TESTS=1`): paridade com `src/lib/`, regressões da auditoria, travas de segurança (`test_security.py`), normalização de URL e variáveis vazias (`test_config.py`), bootstrap com categorias padrão (`test_bootstrap.py`), o dicionário como dado (`test_category_keywords.py`, `test_naming_parity.py`), Open Finance com histórico de importação (`test_openfinance.py`, com a Pluggy simulada), leitura de PDF (`test_pdf.py`), **modelo/estrutura do PDF** (`test_pdf_config.py`, `test_pdf_estrutura.py`), o fluxo único de importação (`test_ingest.py`, `test_fluxo_provedor.py`, `test_remocao_agnostica.py`), **rate limit** (`test_rate_limit.py`), **observabilidade** (`test_observability.py`) e **paridade do analytics** (`test_analytics.py`). Com `RUN_DB_TESTS=1` os 5 de integração (RLS no Postgres real) rodam também — **608 no total** |

### Guardas de decisão de produto (no smoke)

O `npm run smoke` **falha** se algo que foi desativado por decisão reaparecer para o usuário —
assim a escolha não depende de alguém lembrar de conferir:

- `"Assistente"` no menu (Assistente IA desativado — `AI_ASSISTANT_ENABLED`);
- `"Demo: Clique em"` (login de demonstração, removido na autenticação real);
- `"Login não configurado"` no `<App/>`: sem Supabase (dev e testes) o app **entra direto**;
- `"Sessões ativas"` (seção de Segurança oculta — `ACCOUNT_SECURITY_ENABLED`);
- `"Português (Brasil)"` (seletor de idioma inerte removido).

E uma guarda de **presença** (falha se o texto **não** existir):

- `"Login não configurado"` na tela de login sem Supabase: ela precisa **avisar** que o
  login não está configurado, em vez de exibir um formulário que não autentica nada.

## Estrutura e convenções

```
├─ index.html                 # entrada do Vite
├─ package.json · tsconfig.json · vite.config.ts · postcss.config.js
├─ .env.example · .gitignore · README.md
├─ src/
│  ├─ main.tsx                # bootstrap do React + registro do service worker
│  ├─ App.tsx                 # boot: BootSplash + AuthGate + App (nenhuma tela)
│  ├─ index.css               # tema (Tailwind 4, CSS-first), utilitários e área segura
│  ├─ components/
│  │  ├─ ui/                  # primitivos reutilizáveis (Button, Card, Modal, MiniStat…)
│  │  ├─ layout/              # MainLayout (shell) + estrutura de página (PageMetrics, SyncBanner…)
│  │  ├─ forms/               # um modal por entidade
│  │  └─ cards/ · goals/ · charts/ · import/ · workspaces/   # por feature
│  ├─ context/
│  │  ├─ AppContext.tsx       # estado global + hidratação (dados)
│  │  └─ AuthContext.tsx      # sessão (Supabase Auth): login, refresh, logout, bootstrap
│  ├─ hooks/                  # hooks reutilizáveis
│  ├─ lib/                    # regras puras + teste ao lado (`x.test.ts`)
│  ├─ pages/                  # 30 arquivos / 32 telas
│  ├─ services/               # acesso a dados (api, collection, db) e serviços
│  └─ types/index.ts          # contrato de dados
├─ public/                    # assets servidos como estão (ícone, manifest, sw.js)
├─ scripts/                   # smoke-render.tsx (render) e generate-icons.py (ícones do app)
├─ docs/frontend.md
└─ backend/                   # API FastAPI — ver backend/README.md
```

### Onde colocar arquivo novo

| Tipo | Lugar |
|---|---|
| Tela | `src/pages/` |
| Layout/shell do app | `src/components/layout/` |
| Componente reutilizável, sem regra de negócio | `src/components/ui/` |
| Componente de uma feature | `src/components/<feature>/` |
| Regra de negócio pura | `src/lib/` + teste ao lado |
| Acesso a dados ou serviço | `src/services/` |
| Tipo de domínio | `src/types/index.ts` |
| Asset servido como está | `public/` |
| Script de build/assets | `scripts/` |

### Padrões de tela

- **Páginas operacionais** usam `OperationalPageLayout`: coluna `FAZER` (30%, cadastro rápido) |
  coluna `ACOMPANHAR` (70%, indicadores + registros). O `aside` é **opcional** — sem ele a página
  usa a largura inteira.
- **Cards que abrem painel INLINE** (conceito dos Relatórios): o card é um `<button>` com
  `aria-expanded`/`aria-controls` e chevron; ao clicar, o painel abre **logo abaixo da linha**
  (`AnimatePresence` + `motion.div`, respeitando `prefers-reduced-motion`), empurrando o conteúdo —
  um painel por vez. O **Orçamento** abre o cadastro por um **botão PADRÃO no cabeçalho** (mesmas classes de "Nova Transação"); o painel
  continua INLINE com o efeito de expansão e fecha ao **clicar fora**, no `Esc` ou no **X**. A edição continua no `BudgetFormModal`.
- **Ações do card** (`ItemActionsMenu`, `src/components/ui/ItemActionsMenu.tsx`): **editar/excluir
  não ficam mais sempre visíveis**. O card mostra só a âncora **⋮**; ao clicar, as ações entram com
  transição suave **da direita para a esquerda** (mesmo respeito a reduced motion) e o menu
  **fecha ao clicar fora, no `Esc` ou depois de executar a ação**. Vale para cartões, metas, contas,
  lançamentos, colaboradores, categorias, produtos, investimentos, recebíveis, pró-labore e espaços.
  Onde existe **uma única** ação (ex.: só excluir, em Patrimônio/Recorrência/Distribuição de lucros),
  o botão continua direto — esconder um único item atrás de um menu pioraria o uso.

### Ajustes da revisão de organização

| Item | Situação encontrada | Ação |
|---|---|---|
| `vite_stdout.txt` / `vite_stderr.txt` (raiz) | Sobras de um `vite` com saída redirecionada; como o `.gitignore` só cobria `*.log`, **seriam versionadas** | Removidas; padrão `vite_*.txt` adicionado ao `.gitignore` |
| `tailwind.config.js` | **Arquivo morto**: o Tailwind 4 é *CSS-first* e o projeto não usa `@config` — o tema vive em `src/index.css` (`@theme`/`@utility`/`@custom-variant`) | Removido |
| `src/assets/` (`hero.png`, `typescript.svg`, `vite.svg`) | Sobras do template do Vite, com **zero referências** no código | Removida |
| `src/lucide-react.d.ts` | **Shim de tipos mantido à mão** que duplicava a lista de ícones do pacote (cada ícone novo exigia editar dois lugares) e mascarava os tipos reais | Removido: confirmei que o pacote declara `typings` e o `tsc` passa sem o shim |
| `cards/statementParts.tsx` | Nome em minúscula, divergindo dos irmãos; e exportava `MiniStat`, um primitivo **genérico** consumido por `goals/` (dependência cruzada entre features) | Renomeado para `StatementParts.tsx`; `MiniStat` movido para `components/ui/MiniStat.tsx` |

**Verificado e considerado correto:** não sobrou nenhuma declaração `.d.ts` em `src/`; os testes
co-localizados em `src/lib/` seguem a convenção do Vitest; `scripts/` misturar `.tsx` (smoke) e
`.py` (ícones) é aceitável por serem scripts de build/assets, não código de aplicação.

## Convenções

- **Idioma:** comentários e textos de UI em pt-BR; nomes de código em inglês.
- **Contrato de dados:** `src/types/index.ts` é a fonte da verdade e é espelhado pelas
  colunas do backend (`backend/app/models.py`), inclusive nos nomes em camelCase.
- **Dinheiro:** `number` (o banco usa `numeric(14,2)`).
- **Datas:** string ISO `YYYY-MM-DD` / mês `YYYY-MM` — o app compara por string, sem fuso.
- **Ícones:** sempre por chave textual via `<Icon name="..." />` (`src/lib/icons.tsx`);
  nunca emoji na UI.
- **IDs:** gerados no cliente com `generateId()` (`crypto.randomUUID`).

---

**Status das fases:** **A ✅, B ✅, C ✅, D ✅ e E ✅ concluídas** · F pendente · G = roadmap documentado.
O último item aberto da Fase E — extração das telas do `App.tsx` (item 11) — foi concluído.

_Números de linha referem-se ao código no momento da revisão; ao corrigir um apontamento,
atualize a seção correspondente._




---

## Cálculos de fonte única (inventário)

| Módulo | Dono de | Papel depois da migração (C4) |
|---|---|---|
| `src/lib/financeRules.ts` | classificação do lançamento (receita/despesa/caixa/previsto/fatura/parcela) | **contrato + fallback** (paridade travada) |
| `src/lib/totals.ts` | totais de receita/despesa, fixas, maior despesa, compras no cartão, total por categoria | **exibição** (totais do que o servidor decidiu) |
| `src/lib/financialSeries.ts` | séries do gráfico (competência × caixa) e `expectedTotals` | **exibição** (séries derivadas para desenhar) |
| `src/lib/installments.ts` | parcelamentos (quitação pelo ciclo da fatura) | **a consumir** as parcelas em aberto do servidor (ações já são de domínio) |
| `src/lib/dre.ts` | DRE — **fallback offline**: o dono é `GET /api/analytics/dre` (`backend/app/domain/dre.py`), paridade em `backend/tests/test_dre_parity.py` | **fallback** ✅ |
| `src/lib/reportSections.ts` | agregações dos Relatórios (status/categoria/centro/ticket/variação) | **exibição** (portar quando houver relatório no servidor) |
| `src/lib/creditCardStatements.ts` | faturas por ciclo (total/aberto/status) | **a consumir** (`GET /api/statements` já existe; falta a tela ler o payload) |

As telas **não** calculam: consomem estes módulos. Exceção documentada: `StatementPage` (extrato)
mostra TODAS as transações da conta — inclusive pendentes — porque reproduz o extrato bancário,
não apura resultado. A trava `src/lib/travaCalculos.test.ts` garante isso.

> **Migração em curso (backend como fonte única — `docs/plano-backend-fonte-unica.md`):** o saldo já
> é do servidor (§F1: `domain/balances.py`; `AppContext` não aplica mais efeito), a DRE também
> (§F2: `domain/dre.py` + `DREPage` lendo o payload, com o `dre.ts` acima só como fallback) e o
> **resumo do Dashboard** vem pronto de `GET /api/dashboard/summary` (saldo, patrimônio líquido,
> faturas abertas e movimentação de patrimônio do mês — `useDashboardSummary` com cache por
> workspace/mês). Seguem no front até a C4: totais e séries (`totals.ts`, `financialSeries.ts`),
> faturas por tela (`creditCardStatements.ts`), parcelas (`installments.ts`), `reportSections.ts`,
> `tax.ts` e `receivables.ts`.

Antecipação de parcelas: `InstallmentsPage` chama `anteciparParcelas` (AppContext →
`POST /api/transactions/anticipate`) — ação de domínio, porque `date`/`status` de lançamento
importado são fatos (§50). Pelo mesmo motivo, **cancelar** e **editar** parcelas chamam
`cancelarParcelas`/`editarParcelas` (`POST /api/transactions/installments/cancel` e `/edit`) em vez
de `updateTransaction`: `status` e `amount` de importado são FATOS e o `PUT` genérico daria 409.

Categorização: a decisão nasce na origem — `formToTransaction` marca `manual` (escolha do usuário) e
os fluxos de sistema (`inventoryFlow`, `payrollFlow`, `ProfitDistributionPage`, `ReceivablesPage`)
marcam `system`; `AppContext.addTransaction` aplica o fallback `manual` quando a categoria vem sem
rótulo (espelho da trava do backend). O modal de lançamento oferece "Categorização permanente" na
**criação e na edição**, com a **palavra da regra editável** (palavra simples ou frase), o teto de
120 caracteres (`LIMITE_DA_CHAVE`), o seletor de abrangência (*Despesas/Receitas/Ambas*) e a
**prévia de alcance** (`alcanceDaRegra`) — o antigo bloqueio de "nome genérico" virou aviso
informativo (`ehRotuloEstrutural`) com o número na mão. A mesma checagem vale para a ação em lote
(*Transações → Tornar permanente*). Ver `docs/plano-correcao-categorizacao.md`.

Fatos (§50): `keepFacts(original, edited)` preserva os FATOS do extrato (`amount`, `date`, `accountId`,
`cardId`) e o VÍNCULO com a importação (`importJobId`, `externalId`, `fitid`,
`originalDescription`); **tipo** e **destino** não são revertidos — são organização do usuário. O
`TransactionFields` recebe `lockFacts` (trava valor/data/conta/cartão de um lançamento importado);
a **conta de destino** de uma transferência importada continua **editável** (só a origem é fato) e o
seletor de tipo segue liberado. A "Regra permanente" da transferência (§47) grava
`type="transfer"` + `toAccountId` e faz as próximas importações do mesmo nome já entrarem como
transferência para essa conta **e** — marcando *"Aplicar também aos lançamentos anteriores"* —
converte os que já existem, reacertando o efeito no saldo (o que o usuário assumiu à mão não é
tocado).


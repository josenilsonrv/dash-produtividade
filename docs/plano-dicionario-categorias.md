# Plano — Dicionário de categorias como DADO (Caminho B / P12)

> **Documento de execução.** Contém o diagnóstico (P12), as decisões já tomadas e as fases com
> arquivos e testes. Serve para executar em outro momento, sem depender do histórico da conversa.
> Leia a seção **§0 — Como usar** antes de começar.

---

## §0 — Como usar

1. Leia **§1 (princípio)** e **§2 (decisões já tomadas)** — são as regras que não se discutem.
2. Execute **uma fase por vez, na ordem** (§5). Não avance com teste vermelho.
3. Ao terminar qualquer fase, rode **§7 (comandos de validação)**.
4. Marque o checklist do **§9** conforme concluir.

### §0.1 — Prompt pronto para colar

```
Você vai executar o plano descrito em docs/plano-dicionario-categorias.md.

MISSÃO
Tirar o dicionário de palavras-chave (descrição -> categoria) de DENTRO do código e
transformá-lo em DADO semeado no banco, com UMA única fonte de verdade servida pela API e
lida pelos dois lados (servidor Python e navegador TypeScript). Hoje ele existe DUAS vezes
(backend/app/domain/naming.py::PALAVRAS_POR_CATEGORIA e src/lib/categorizer.ts::RULES) e já
divergiu. Também decidir os rótulos `learned`/`fallback`, que só um dos lados produz.

REGRAS DO PROJETO (não rediscutir — ver §2)
- A identidade de uma categoria é a CHAVE ESTÁVEL (`categoryKey`), nunca o nome.
- A ORDEM das palavras é PRIORIDADE: "mercado livre" vem antes de "mercado".
- Nunca casar nem sobrescrever por nome; nunca casar por formato — decide por comportamento.
- Tabela de referência compartilhada: RLS ligado + policy de LEITURA para `authenticated`
  (igual a `institutions`), nenhuma policy para `anon`.
- Código e comentários em pt-BR, no estilo existente; sem reescrever o que já funciona.

COMO EXECUTAR
1. FASE 1 (backend): modelo + migração (com RLS e backfill) + semente + leitura do dado pelo
   categorizador — SEM mudar o comportamento observável atual.
2. FASE 2 (cliente): o navegador passa a ler o dicionário da coleção `categoryKeywords`
   (cache hidratado no boot) e o `RULES` é removido.
3. FASE 3: decidir `learned`/`fallback` (decisão D3 do §2) e alinhar os dois lados.
4. FASE 4: documentação.
Para cada item: altere os arquivos indicados, escreva/ajuste os testes listados e rode
    npm run test:backend      # backend
    npm run verify            # frontend + smoke + build
Não avance de fase com teste vermelho. Marque o checklist do §9.

RESULTADO ESPERADO
- A MESMA descrição produz a MESMA categoria por arquivo, Mercado Pago e Open Finance.
- Mudar uma palavra é mexer em UM lugar (o dado), não em dois arquivos.
- Um teste prova a paridade servidor x navegador (§8), no mesmo padrão do hash de dedup.
- `alembic upgrade head` aplica a tabela nova com RLS + policy, sem drift no `alembic check`.
```

---

## §1 — Princípio

> **Dado é dado.** O de/para *palavra → categoria* é configuração do produto, não lógica de
> aplicação. Mora no **banco** (semeado), é lido pelos **dois lados** e pode ser corrigido sem
> publicar código novo.

**Corolário:** não pode existir cópia no cliente. O navegador **consome** o dado (pela coleção
hidratada no boot), nunca o redeclara. O que o navegador tem é um **cache**, não uma fonte.

---

## §2 — Decisões já tomadas (não rediscutir)

| # | Decisão | Como fica |
|---|---|---|
| **D1** | Fonte única | Tabela `categoryKeywords`, semeada pelo backend e servida pela API. O `RULES` do cliente é **removido**. |
| **D2** | Identidade | Cada linha aponta para uma **`categoryKey`** (ex.: `compras`), resolvida para o `id` da categoria do usuário — nunca para o nome. |
| **D3** | `learned`/`fallback` | **Implementar no backend** (recomendado): o servidor passa a gravar os dois, e a união de tipos deixa de mentir. *(Alternativa, se preferir o menor escopo: remover os dois rótulos do cliente e do tipo, mapeando `fallback` → `keyword` e desligando o `learned`.)* |
| **D4** | Ordem | A coluna `priority` define a precedência (menor primeiro). `"mercado livre"` tem prioridade **antes** de `"mercado"`. |
| **D5** | Escopo por tipo | A palavra pode valer só para receita, só para despesa ou para os dois (`type`), preservando o comportamento atual. |
| **D6** | Precedência única de categorização | `manual` > `rule` > `provider` (quando a fonte manda) > `learned` > `keyword` > `fallback`. Escrita em **um** lugar e usada por todas as origens. |
| **D7** | RLS | Tabela compartilhada de referência: RLS **ligado** + policy de **leitura** para `authenticated` (espelho de `institutions`). Sem `anon`. |

---

## §3 — Diagnóstico (P12)

O de/para existe **duas vezes**, mantido à mão, e já **divergiu**:

| Onde | Forma | Resolve por |
|---|---|---|
| `backend/app/domain/naming.py` L52 (`PALAVRAS_POR_CATEGORIA`) | `dict` `"mercado livre": "Compras"` (~60 termos) | nome → `id` (`id_da_categoria`, via `CHAVE_POR_NOME`) |
| `src/lib/categorizer.ts` L15-28 (`RULES`) | lista `{ categoryName, terms[] }` (~80 termos) | `c.name` |

**Divergência real, hoje:** `"Mercado Livre"` cai em **Compras** no servidor (a lista põe
`"mercado livre"` antes de `"mercado"`) e em **Alimentação** no navegador (a lista põe
`Alimentação`, com `"mercado"`, antes de `Compras`, com `"mercado livre"`). Onde isso aparece:
a **prévia** da importação por arquivo (sugere o navegador) e o botão **"Restaurar"**
(`TransactionFormModal` → `src/lib/restore.ts`).

Também há rótulos **assimétricos**: `learned` e `fallback` só o **navegador** produz
(`src/lib/categorizer.ts`, `CategoryDecisionSource`), e o servidor nunca os grava
(`domain/ingest.py::_categorizar` grava `rule`/`provider`/`keyword`/`manual`/`""`) — mas
`src/types/index.ts` L62 e `src/lib/transactionSource.ts` L50/52 os declaram como se
existissem. `fallback` no servidor vira `keyword`; `learned` no servidor **não existe**.

**Impacto:** não corrompe dado (a categoria final é do servidor), mas a prévia/Restaurar podem
divergir do que é gravado, e corrigir uma palavra exige editar **dois** arquivos — sem teste que
garanta que os dois lados concordam.

---

## §4 — Modelo de dados

Tabela `categoryKeywords` (nova). Global, de referência — sem dono, como `institutions`.

| Coluna | Tipo | Regra |
|---|---|---|
| `id` | `String(64)` PK | determinística: `kw_<chave>_<termo_normalizado>` (semente idempotente) |
| `term` | `String(255)`, not null | termo **já normalizado** (minúsculo, sem acento), como `naming.normalizar` |
| `categoryKey` | `String(64)`, not null | chave estável da categoria (ex.: `compras`) |
| `priority` | `Integer`, not null | precedência; **menor = antes**; preserva a ordem das listas atuais |
| `type` | `String(16)`, not null, default `both` | `income` \| `expense` \| `both` |
| `active` | `Boolean`, not null, default `true` | desligar uma palavra sem apagar |

A **semente** é a **união** das duas listas atuais, preservando a ordem das duas (a ordem
original é a prioridade) e **corrigindo** as divergências — ex.: `mercado livre` → `compras`
com prioridade antes de `mercado` → `alimentacao`. As palavras que só existem de um lado
entram (ex.: `folha de pagamento`, `13o`, `mcdonald`, `smart fit`, `mercado livre`).

---

## §5 — Fases

### FASE 1 — Backend: o dicionário vira dado (sem mudar o comportamento)

**1.1 Modelo e registro.**
- `backend/app/models.py`: classe `CategoryKeyword` (`__tablename__ = "categoryKeywords"`), colunas do §4.
- `backend/app/registry.py`: `"categoryKeywords": models.CategoryKeyword` em `RESOURCES` (o `GET`
  genérico já passa a servir a lista, sem rota nova).

**1.2 Migração (Alembic).**
- Nova revisão em `backend/migrations/versions/` com `down_revision = "a1b2c3d4e5f6"` (head atual).
- `upgrade()`: cria a tabela; **liga RLS** e cria a policy de **leitura** para `authenticated`
  (copiar o padrão de `COMPARTILHADAS`/`institutions` da revisão `25ca75bea7cd`); faz o
  **backfill** semeando as linhas do §4 quando a tabela está vazia.
- `downgrade()`: remove policy + drop da tabela.
- Atualizar `docs/migracoes.md` (nova linha na tabela).

**1.3 Semente.**
- `backend/app/domain/seed.py`: `SEED_CATEGORY_KEYWORDS` (lista ordenada) e inclusão no
  `demo_seed()`/`insert_rows` conforme o padrão existente.
- `backend/app/routers/admin.py`: incluir as palavras no `/bootstrap/defaults` (o botão
  "Restaurar padrões" recria o dicionário se a tabela estiver vazia).

**1.4 O categorizador lê o dado.**
- `backend/app/domain/naming.py`: `PALAVRAS_POR_CATEGORIA` **sai** (vira semente). O casamento
  passa a ser uma função **pura** que recebe as linhas:
  `categoria_por_palavra_chave(palavras, descricao, tipo, categorias)`.
- `backend/app/domain/ingest.py` e os adaptadores (`domain/openfinance.py`, `domain/mercadopago.py`,
  `routers/openfinance.py`, `routers/mercadopago.py`): carregar as palavras do banco por um
  helper único (ex.: `palavras_chave(db)`) e passar à função pura.
- **Comportamento não muda**: a ordem efetiva (prioridade) é a mesma das listas atuais, exceto
  onde havia divergência entre os lados (que passa a ter UMA resposta).

**Testes (backend).**
- `backend/tests/test_category_keywords.py`:
  - semente idempotente (rodar 2x não duplica) e união das duas listas;
  - `"Mercado Livre" → compras` (a divergência histórica vira caso de teste);
  - prioridade: um termo com `priority` menor vence um termo contido nele;
  - `type`: palavra de despesa não casa receita (e vice-versa);
  - `GET /api/categoryKeywords` devolve a lista; `active=false` desliga a palavra.
- `backend/tests/test_naming_parity.py` (paridade servidor × navegador): os **mesmos vetores**
  do `src/lib/categorizer.test.ts` (padrão do `test_dedup_parity.py`).


### FASE 2 — Cliente: o navegador consome o dado

**2.1 Tipo e coleção.**
- `src/types/index.ts`: `export interface CategoryKeyword { id, term, categoryKey, priority, type, active }`.
- `src/services/db.ts`: `categoryKeywords: createCollection<CategoryKeyword>('categoryKeywords')`.
- Expor em `AppContext` (como `categories`) para os consumidores usarem via `useApp()`.

**2.2 Categorizador sem cópia.**
- `src/lib/categorizer.ts`: **remover `RULES`**. `suggestCategoryId`/`bestCategoryId`/`resolveCategory`
  passam a receber `keywords: CategoryKeyword[]` e casam por prioridade + `categoryKey`
  (resolvido para o `id` em `categories`).
- Ordem única (D6) escrita em **um** lugar: `manual` > `rule` > `provider` > `learned` >
  `keyword` > `fallback`.

**2.3 Consumidores.**
- `src/components/import/ImportFileModal.tsx` (prévia) e `src/lib/restore.ts` +
  `src/components/forms/TransactionFormModal.tsx` (Restaurar): recebem/passam `keywords`.

**Testes (frontend).**
- `src/lib/categorizer.test.ts`: atualizar assinatura; casos de prioridade e `Mercado Livre`;
  garantia de que **nenhum** termo é casado sem vir do dado.
- `src/lib/restore.test.ts`: entrega do `keywords` e precedência.
- Paridade: os vetores do `categorizer.test.ts` são **os mesmos** do `test_naming_parity.py`.

### FASE 3 — `learned`/`fallback` (decisão D3)

Caminho recomendado (implementar no backend):
- `domain/ingest.py::_categorizar` (e os adaptadores) passam a distinguir:
  - `rule` → regra persistida;
  - `provider` → categoria que a fonte mandou;
  - `learned` → reaproveitamento por **descrição idêntica** (mesmo `type`), consultando os
    lançamentos do workspace — hoje esse passo existe **só** no cliente (`learnCategoryId`);
  - `keyword` → casou no dicionário semeado;
  - `fallback` → nada casou; usou a primeira categoria do tipo (hoje o servidor chama isso de
    `keyword`).
- `naming.categoria_de_fallback` deixa de colapsar os dois: separa "casou palavra-chave" de
  "primeira do tipo".
- Nenhum backfill obrigatório: lançamentos antigos mantêm o rótulo que têm.

Testes: um caso por rótulo (rule/provider/learned/keyword/fallback), provando que o servidor
grava o mesmo que o navegador decidiria; e que `learned` respeita o tipo e o workspace.

*(Alternativa de menor escopo: remover `learned`/`fallback` de `src/types/index.ts`,
`CategoryDecisionSource` e `CATEGORY_SOURCE_LABEL`, alinhando o cliente ao que o servidor grava.)*

### FASE 4 — Documentação

- `docs/operacao.md`: seção do dicionário (tabela, rota, como editar o dado, precedência D6).
- `docs/frontend.md`: coleção `categoryKeywords` e contagens de teste.
- `backend/README.md`: a tabela de referência e o RLS (atualizar a contagem "RLS em N/N e N policies").
- `docs/migracoes.md`: a revisão nova.


---

## §6 — Critérios de aceite

1. A **mesma** descrição produz a **mesma** categoria por arquivo, Mercado Pago e Open Finance
   (teste de equivalência entre origens).
2. O navegador **não** tem mais o `RULES`: o de/para vem do dado (`categoryKeywords`).
3. Mudar uma palavra é mexer em **um** lugar (dado) e o efeito aparece nos dois lados.
4. A precedência (`manual > rule > provider > learned > keyword > fallback`) está escrita em
   **um** lugar e é respeitada por todas as origens.
5. A tabela nova tem **RLS ligado + policy** (o `test_rls_integration` continua verde).
6. `learned`/`fallback` deixam de ser rótulos assimétricos (D3 resolvido do jeito escolhido).
7. Testes verdes: `npm run test:backend` e `npm run verify`.

---

## §7 — Comandos de validação

```powershell
npm run test:backend                                   # pytest do backend
npm run verify                                         # frontend + smoke + build (portao completo)
backend\.venv\Scripts\python.exe -m alembic upgrade head   # aplica a migracao
backend\.venv\Scripts\python.exe -m alembic check          # sem drift entre modelo e banco
```

> Este Windows: os scripts `npm run …` já funcionam (`scripts/python-do-venv.mjs` resolve o
> venv). Se preferir, rode os runners direto (`backend\.venv\Scripts\python.exe -m pytest backend/tests`).
> Os 5 testes de RLS só rodam com `RUN_DB_TESTS=1` e o `backend/.env` apontando para o banco real.

---

## §8 — Testes obrigatórios (resumo)

| Nível | Arquivo | Prova |
|---|---|---|
| Backend | `test_category_keywords.py` | semente idempotente/união, prioridade, type, `active`, `GET` |
| Backend | `test_naming_parity.py` | mesmos vetores do cliente (padrão do hash de dedup) |
| Backend | `test_ingest.py` / `test_fluxo_provedor.py` | mesma descrição → mesma categoria por origem |
| Backend | `test_rls_integration.py` | tabela nova tem RLS + policy |
| Frontend | `categorizer.test.ts` | prioridade, `Mercado Livre`, sem termos fora do dado |
| Frontend | `restore.test.ts` | Restaurar usando o dicionário do servidor |

---

## §9 — Checklist

- [x] Fase 1.1 modelo `CategoryKeyword` + `registry`
- [x] Fase 1.2 migração (tabela + RLS + policy + backfill) + `docs/migracoes.md`
- [x] Fase 1.3 semente + `/bootstrap/defaults`
- [x] Fase 1.4 categorizador lê o dado (função pura + helper)
- [x] Fase 1 testes (`test_category_keywords.py`, `test_naming_parity.py`)
- [x] Fase 2.1 tipo + coleção + `AppContext`
- [x] Fase 2.2 `RULES` removido; casamento por prioridade/`categoryKey`
- [x] Fase 2.3 consumidores (prévia e Restaurar)
- [x] Fase 2 testes (`categorizer.test.ts`, `restore.test.ts`)
- [x] Fase 3 `learned`/`fallback` decididos (D3) e alinhados
- [x] Fase 4 documentação (`operacao.md`, `frontend.md`, `backend/README.md`)
- [x] `npm run test:backend` (387+5) e `npm run verify` verdes; `alembic upgrade head` aplicado e `alembic check` sem drift

---

## §10 — Riscos e cuidados

| Risco | Mitigação |
|---|---|
| Tabela nova sem RLS expõe dado pela chave pública | Entra em `COMPARTILHADAS` (leitura para `authenticated`), como `institutions`; `test_rls_integration` barra se faltar |
| Divergência "escondida" sobreviver | A semente é a **união** das duas listas e os vetores de paridade cobrem os casos; `Mercado Livre` vira teste |
| Cliente usar o dado antes de hidratar (prévia vazia) | A coleção segue o padrão do `createRemoteCollection` (cache local + hidratação no boot, como `categories`); degradar para "primeira do tipo" quando vazio |
| Rótulo novo (`learned`/`fallback`) mudar histórico | Nenhum backfill: lançamentos antigos mantêm o rótulo; só os novos usam a regra nova |
| Contagens de RLS/policies em docs desatualizadas | Atualizar `backend/README.md` na Fase 4 junto com a migração |
| Perder termos na migração das listas | A semente é versionada e há teste de "união das duas listas" |

> **Ordem de execução recomendada:** 1.1 → 1.2 → 1.3 → 1.4 → testes da Fase 1 → Fase 2 →
> Fase 3 → Fase 4. Uma fase por vez, com os testes verdes entre elas.


# Plano — Backend como fonte única: cálculos e persistência

> **Documento de execução.** Contém o diagnóstico (§1), as decisões já tomadas (§2), o princípio que
> separa "decidir" de "exibir" (§3) e as fases **C1..C5** com arquivos, testes e critérios de aceite.
> Serve para executar depois, sem depender do histórico da conversa.
>
> **Estende** `docs/plano-calculos-fonte-unica.md`. Aquele plano resolveu o *rastreio* dos cálculos e
> criou o **espelho** do backend (`domain/finance_rules.py` + paridade Node↔Python): o front manda, o
> backend confere. **Este plano inverte a posse**: o backend decide e persiste; o front exibe.

---

## §0 — Como usar

1. Leia **§2 (decisões já tomadas)** e **§3 (o princípio)** antes de tocar em código.
2. Execute **uma fase por vez, na ordem**. **Não avance com teste vermelho.**
3. **C1 é a de maior valor e menor custo** (saldo com um único escritor). Entregue-a primeiro, mesmo
   que o resto espere — ela elimina o risco mais concreto do desenho atual.
4. Ao fim de cada fase: rode **§9 (validação)**, atualize a bússola (`arquitetura.md`) e marque **§10**.
5. As regras de edição do projeto valem integralmente: marcadores `[INÍCIO/FIM]`, `[Linhas XX-YY ~]`,
   pares fechados com o mesmo nome (`.clinerules/regras-de-edicao.md`).

### §0.1 — Prompt pronto para colar

```
Você vai executar o plano descrito em docs/plano-backend-fonte-unica.md.

MISSÃO
Fazer o BACKEND ser o dono dos cálculos e da persistência, deixando no front a EXIBIÇÃO.
Hoje as duas camadas calculam: o backend decide e persiste (domain/, 26 arquivos) e o front
recalcula para exibir (src/lib/, 51 arquivos de regra), com 5 testes de paridade para impedir
divergência. O custo disso é regra duplicada, e há dois furos concretos de posse:

(F1) o front ESCREVE o saldo: `AppContext.adjustAccount` faz `db.accounts.update({balance})`, a
     coleção enfileira `PUT /api/accounts/{id}` com `balance`, e o CRUD genérico NÃO protege o
     campo — ou seja, o número mais importante do app tem DOIS escritores (cliente e servidor).
(F2) o cálculo está no front onde não deveria: o DRE existe só em `src/lib/dre.ts` (não há
     `domain/dre.py`), então nenhum relatório gerado no servidor consegue usar o DRE.

E há um erro de regra no próprio backend: `routers/admin.py::dashboard_summary` (L1019) soma o saldo
de TODAS as contas, enquanto a regra do produto (`src/lib/saldo.ts` + §Saldo) manda somar SOMENTE as
contas de tipo `checking`.

DECISÕES JÁ TOMADAS (não rediscutir — ver §2)
- Saldo = soma das contas correntes (`checking`), acumulado; os demais tipos compõem o patrimônio.
- O front pode calcular o que EXIBE (formatação, séries de gráfico, filtros, totais do que já foi
  decidido); o front NÃO decide (não escreve saldo, não reclassifica, não quita fatura).
- Nada de big-bang: cada fase mantém as paridades e as travas verdes.
- Migração de schema só se for inevitável (esta iniciativa não exige nenhuma).

REGRAS DO PROJETO
- Uma fase por vez; valide com os comandos do §9 antes de seguir.
- Não rode a suíte completa a cada passo: só os testes dedicados da fase + `tsc --noEmit`.
  A suíte completa roda UMA vez, no fim (`node scripts/antes-do-push.mjs`).
- Atualize `arquitetura.md` no fim de cada fase (linhas `~`, âncoras, assinaturas).
```

---

## §1 — Diagnóstico

### 1.1 O desenho de hoje (e por que ele é assim)

| Camada | Arquivos | O que faz |
|---|---|---|
| **Backend** (`backend/app/domain/`) | 26 | Decide e persiste: efeito no saldo, categorização, dedup, pareamento, fatura, folha, estoque, movimentos de patrimônio, divergência (§51) |
| **Frontend** (`src/lib/`) | 51 de regra + 41 de teste | Recalcula para exibir: totais do mês, DRE, séries de gráfico, patrimônio, fatura na tela, parcelas, orçamento, impostos |

**Por que nasceu assim (local-first, e isso tem valor):**

- `src/services/db.ts` + coleções com **fila de escritas**: o app funciona com a rede fora e reenvia
  no próximo boot; a UI responde na hora.
- Nenhum gráfico ou troca de mês espera a rede; nenhum cálculo custa backend por filtro (relevante no
  plano free do Render — ver `docs/deploy.md`).

**O preço (medido nesta base):**

- Toda regra de dinheiro tem **duas implementações**. Exemplo real: a Fase 3 do plano anterior exigiu
  mudar `domain/provenance.py` **e** `src/lib/transactionSource.ts`; a Fase 1, `saldo.ts` **e** 5
  consumidores.
- **5 testes de paridade** (`test_calculos_parity`, `test_dedup_parity`, `test_naming_parity`,
  `test_recurrence_parity`, `test_statements_parity`) e **3 travas** (`saldo.test.ts`,
  `calculosConsistentes.test.ts`, `travaCalculos.test.ts`) existem **para impedir que os dois lados
  divirjam**. Esse é o imposto do desenho.

### 1.2 O que já está no backend (não precisa mexer)

O espelho do backend e a leitura de agregados **já existem** — esta iniciativa não começa do zero:

| Já pronto | Onde |
|---|---|
| Contrato de classificação espelhado | `domain/finance_rules.py` (`totais_do_contrato`, `e_previsto`) |
| Efeito no saldo com as travas (cartão não move; conta do banco não é ajustada) | `domain/balances.py` |
| Fluxo único de escrita de lançamentos | `domain/lancamentos.py` |
| Fatura, parcelas, patrimônio, pagamento de fatura como ações de domínio | `domain/statements.py`, `installments.py`, `patrimony_movements.py`, `routers/statements.py` |
| Resumo do dashboard (receitas, despesas, resultado, pendentes) — com `month` para paridade de período | `routers/admin.py::dashboard_summary` (`GET /api/dashboard/summary`) |
| Agregações de leitura | `GET /api/analytics/monthly`, `/by-category`, `/previsto` |
| Paridade travada no CI local | os 5 testes `*_parity.py` |

### 1.3 Os furos concretos (com arquivo e linha)

| # | Furo | Evidência | Impacto |
|---|---|---|---|
| **F1** | **O front escreve o saldo.** `adjustAccount` atualiza a conta e a coleção remota **enfileira** `PATCH /api/accounts/{id}` com `balance`; `accounts` **não** está em `DOMAIN_MANAGED` e o CRUD genérico **não protege** o campo | `src/context/AppContext.tsx` L273 · `src/services/collection.ts` L474-486 (merge + `enqueue`) · `backend/app/routers/generic.py` L33 | **Dois escritores** do número mais importante do app. No caminho feliz os dois calculam igual; um cliente desatualizado (outro dispositivo, sync no meio) sobrescreve o saldo do servidor com a conta local |
| **F2** | **O DRE só existe no front** | `src/lib/dre.ts` — não há `domain/dre.py` (busca por `DRE\|grossRevenue\|deductions` no backend: **zero**) | Nenhum relatório/automação gerado no servidor consegue usar o DRE |
| **F3** | **`dashboard_summary` viola a regra do Saldo** | `backend/app/routers/admin.py` L1019: `sum(account.balance)` sobre **todas** as contas — a regra manda somar só `type == "checking"` (`src/lib/saldo.ts`, §Saldo) | Dois consumidores com "saldo" diferente: o resumo do backend × o card do Dashboard |
| **F4** | **A regra de "fato importado" tem 4 leituras**: UI, `keepFacts`, `assert_editable` e as travas de tela | `src/lib/transactionSource.ts` · `backend/app/domain/provenance.py` · `src/components/forms/TransactionFields.tsx` | Não divergem hoje (paridade + testes), mas é regra que se move de lado sem aviso — candidata a derivar de um **contrato único** (C5) |

> F3 é o caso mais didático: **o próprio backend já tinha a regra errada** enquanto o front estava
> certo. É exatamente o que acontece quando a mesma regra vive em dois lugares.

### 1.4 Inventário: espelha decisão × derivação de apresentação

**Espelham uma DECISÃO do domínio** — inventário fechado na **C4** (decisão por arquivo):

| Front | Espelho no backend | Decisão (C4) |
|---|---|---|
| `financeRules.ts` | `domain/finance_rules.py` | **contrato + fallback**: o módulo segue como a referência documentada do front (paridade travada nos `*_parity.py`); os números que a tela exibe passam a vir do servidor quando ela consome um payload |
| `saldo.ts` | `domain/balances.py` | **fallback/exibição**: o dono é `saldo_das_contas_correntes`; o Dashboard já lê `balance` do payload (C3) e as demais telas de Saldo leem na continuação da C3 |
| `transactionSource.ts` | `domain/provenance.py` | **contrato único testado** (C5): a igualdade `FACT_FIELDS` front ⊂ back é verificada lendo o `.py` como texto |
| `categorizer.ts` | `domain/categorization.py` + `naming.py` | **prévia**: sugere na importação ANTES de existir estado; a decisão persistida é do servidor |
| `importDedup.ts` | `domain/dedup.py` | **prévia**: idem — decide antes de enviar; o servidor deduplica de verdade |
| `recurrence.ts` | `domain/recurrence.py` | **prévia**; a idempotência é do servidor |
| `creditCardStatements.ts` · `faturaPeriodo.ts` | `domain/statements.py` | **consome** (`GET /api/statements` já existe) — pendente: hook/tela lendo o payload |
| `installments.ts` | `domain/installments.py` | **consome** as parcelas em aberto (as ações já são de domínio) — pendente: endpoint de leitura + tela |
| `inventoryFlow.ts` · `inventoryLaunch.ts` | `domain/inventory.py` | **prévia**: as ações de estoque já são de domínio; o front só simula antes de enviar |
| `payroll.ts` · `payrollFlow.ts` | `domain/payroll.py` | **prévia**: idem (gerar folha é ação de domínio) |
| `patrimony.ts` · `patrimonyMovements.ts` | `domain/patrimony.py` · `domain/patrimony_movements.py` | **fallback**: o dono é o backend (C3) — o Dashboard exibe o payload; Metas/Investimentos/Patrimônio exibem os cadastros, não recalculam o patrimônio |
| `divergence.ts` | `domain/divergence.py` | **exibição**: o servidor calcula `balanceDivergence`; aqui só o rótulo/tom do aviso |
| `systemCategories.ts` | `domain/system_categories.py` | **contrato + fallback**: as chaves de sistema são espelhadas (`systemCategories.test.ts` + `test_system_categories.py`) |
| `receivables.ts` | *(sem domínio)* | **exibição**: soma os recebíveis CADASTRADOS (não é regra de dinheiro do servidor). Criar `domain/receivables.py` só se virar número de relatório/automação do servidor |
| `dre.ts` | `domain/dre.py` (**criado na C2**) | **fallback offline** ✅ |
| `tax.ts` · `reportSections.ts` | *(não existem no backend)* | **exibição**: portar quando houver relatório gerado no servidor |

**Derivação de APRESENTAÇÃO — fica no front** (mover só adicionaria latência):

`format`, `money`, `chartConfig`, `financialSeries` (séries a partir do já decidido), `transactionForm`,
`categoryForm`, `importBatch`, `importDestination`, `importMessages`, `importStatus`, `importWindow`,
`restore`, `authMessages`, `syncMessages`, `featureFlags`, `financeConfig`, `themeOptions`, `profile`,
`workspace`, `navigation`, `icons`, `id`, `download`, `csv`, `ofx`, `pdfEstrutura`, `chunkLoad`, `retry`.

> Critério: **isto decide dinheiro/estado, ou apenas mostra o que já foi decidido?** O primeiro vai
> para o backend; o segundo fica onde está. Uma **prévia** (`importDedup` antes de enviar) é legítima:
> ela decide **antes** de existir estado.

### 1.5 Já consistente (não quebrar)

- **Fluxo único de escrita** de lançamentos (`domain/lancamentos.py`) — toda origem passa por lá.
- **Ações de domínio** para o que mexe em mais de uma coisa: pagar fatura, antecipar/cancelar
  parcelas, movimentar patrimônio.
- **Paridade Node↔Python** nos 5 testes `*_parity.py`.
- **Travas de cálculo** (`saldo`, `calculosConsistentes`, `travaCalculos`) e a disciplina de
  marcadores da bússola (`arquitetura.md`).

---

## §2 — Decisões já tomadas (não rediscutir)

| # | Decisão |
|---|---|
| **D1** | **Saldo = soma das contas `checking`**, acumulado. Vale nos **dois** lados — corrige F3. |
| **D2** | O front **calcula o que exibe** (formatação, séries, filtros, totais do já decidido); o front **não decide** (não escreve saldo, não reclassifica, não quita fatura). |
| **D3** | **Sem big-bang.** Uma fase por vez, com as paridades e travas verdes a cada passo. |
| **D4** | **Nenhuma migração de schema** nesta iniciativa (não é necessário em nenhuma fase). |
| **D5** | Enquanto houver duplicação, a **paridade Node↔Python** é a rede de segurança e **continua**. |
| **D6** | Operação que mexe em **mais de uma entidade** é **ação de domínio** (não CRUD genérico) — prática já vigente. |
| **D7** | **Escrita continua na fila** (offline-first preservado). **Leitura** passa a vir do servidor, com o último payload em cache como fallback. |
| **D8** | **Modelo puro (decidido na execução da C1):** o front **não calcula dinheiro** — nem para exibir. O front captura o dado e desenha; o backend calcula, persiste, organiza e devolve. Consequências: (a) o saldo **não** tem número provisório na tela — ao escrever, a tela mantém o último número oficial e adota o novo quando o servidor responde; (b) `AppContext.applyEffect`/`adjustAccount` são **removidos** (não há segunda implementação do efeito no saldo); (c) o backend descarta `balance` também no **POST** (não só no PUT): criar conta não define saldo; (d) `src/lib/saldo.ts` vira exibição/fallback até a C3, quando as telas leem `balance` do payload. |

## §3 — O princípio

> **O backend decide o que VALE. O front desenha o que APARECE.**

| Decide (backend) | Desenha (front) |
|---|---|
| Quanto vale o saldo de cada conta | Como formatar R$ 1.234,56 |
| O que é receita, despesa, neutro | Qual série desenhar no gráfico |
| Se a fatura está quitada | Qual filtro/mês está selecionado |
| Se o lançamento importado é fato | O que mostrar quando não há dado |
| Qual o DRE do mês | O espaçamento do card |

---

## §4 — Fase C1: o saldo passa a ter UM escritor

**Valor:** elimina o furo F1 (e fecha F3 de quebra). É a fase de **maior retorno e menor custo** —
faça esta primeiro, mesmo que as outras esperem.

### 4.1 Mudanças

> **Executado no MODELO PURO (D8):** o front não calcula saldo **nem para exibir**. Por isso não
> existe `updateLocal`/número provisório — a lista abaixo é o que foi feito.

1. **`src/context/AppContext.tsx`** — **removidos** `adjustAccount` e `applyEffect` (e as chamadas
   nos fluxos de `addTransaction`/`updateTransaction`/`deleteTransaction`). Escrever passou a ser:
   gravar + `accounts.refresh()` → a tela exibe o número que o **servidor** devolveu.
2. **`backend/app/routers/generic.py`** — `DOMAIN_FIELDS["accounts"]` = `{balance, balanceAnchor,
   balanceAnchorDate, balanceCheckedAt, balanceDivergence}`, **descartado do payload aceito** em
   POST, PUT e no `replace` (o servidor é quem os mantém). Não se usa `DOMAIN_MANAGED`: ele
   bloquearia a **edição da conta** pelo formulário (nome, instituição, tipo, cor).
3. **`backend/app/domain/balances.py`** — `TIPO_CONTA_CORRENTE` + `saldo_das_contas_correntes(accounts)`
   como **dono do Saldo no backend** (aceita `dict` ou linha ORM; mesma definição do `src/lib/saldo.ts`,
   que fica como exibição/fallback). O docstring do módulo deixou de citar o espelho no front.
4. **`backend/app/routers/admin.py::dashboard_summary`** — usa essa função (só `checking`).
5. **Testes** — `conftest.semear_saldo` (o saldo inicial passa a ser semeado **dentro do servidor**),
   os 8 helpers `_account`/`_create_account`/`_conta` deixam de mandar `balance`, o teste do CRUD
   inverteu o assert (mandar `balance` **não** muda o saldo) e entrou `test_balances.py`.

### 4.2 Testes dedicados

| Teste | O que trava |
|---|---|
| `src/lib/saldo.test.ts` (trava estendida) | nenhum arquivo do front **grava** `balance` (`accounts.update`/`updateLocal`); nenhum arquivo do front **aplica efeito** no saldo (`applyEffect`/`adjustAccount`) |
| `backend/tests/test_api_transactions.py::test_crud_generico_de_contas` | `PUT /api/accounts/{id}` com `balance` → valor **ignorado** (o saldo segue o do servidor) |
| `backend/tests/test_api_transactions.py::test_criar_conta_ignora_balance_do_cliente` | `POST /api/accounts` com `balance: 999` → conta nasce com **0** |
| `backend/tests/test_api_transactions.py::test_replace_de_contas_ignora_balance` | `PUT /api/accounts` (coleção) também descarta `balance` |
| `backend/tests/test_balances.py` | paridade do Saldo com o `saldo.test.ts`: ignora `savings`/`digital`/`cash`/`investment`, aceita negativa, arredonda a 2 casas, lê dict **e** linha ORM |
| `backend/tests/test_api_domain.py::test_dashboard_summary` | `balance` do resumo = só contas correntes (uma poupança de 999.999 não entra) |
| `backend/tests/conftest.py::semear_saldo` | usado pelos 8 helpers: o saldo inicial dos testes vem do **servidor**, não do cliente |

### 4.3 Critério de aceite

- Lançar um pagamento em conta corrente: a tela adota o saldo **do servidor** quando a resposta chega
  (modelo puro, §D8 — **não** há número provisório calculado pelo front).
- Nenhuma requisição de escrita carrega `balance` (conferir na fila/`localStorage`) — e o backend o
  descarta mesmo se um cliente antigo o enviar.
- `GET /api/dashboard/summary?workspaceId=X` devolve o **mesmo** saldo do card do Dashboard.
- Transferir para poupança **derruba** o saldo nos dois lados.
- Criar conta **não** define saldo (nasce 0; o "saldo inicial" é lançamento de receita).

### 4.4 Risco e mitigação

| Risco | Mitigação |
|---|---|
| Perder o "saldo otimista" em caso de falha da escrita | O saldo **sempre** veio do servidor no boot; com a fila, a escrita do **lançamento** continua enfileirada e o efeito é reaplicado pelo servidor. Após o refresh, o número é o do servidor |
| `PUT` antigo (cliente velho) tentando gravar saldo | O backend ignora o campo — é o ponto 3 |
| Divergência entre o saldo local (pré-refresh) e o do servidor | O front recarrega (`accounts.refresh()`) após cada escrita, como já faz |

---

## §5 — Fase C2: o DRE ganha um dono no servidor

**Valor:** fecha F2. Sem isso, nenhum relatório/automação gerado no servidor consegue reproduzir a
tela de DRE.

### 5.1 Mudanças

> **Executado:** `backend/app/domain/dre.py` (`build_dre` + `hint_da_categoria`/`e_imposto`/
> `e_receita_financeira`, reusando `finance_rules`), rota `GET /api/analytics/dre` com os helpers
> `_categorias`/`_centros_de_custo` (mesma autorização das outras rotas), `backend/tests/test_dre_parity.py`
> (vetores gerados no Node + teste da rota), `src/services/analytics.ts::fetchDre` e `DREPage` exibindo
> o payload (cache do último payload por `(workspace, mês)`; `src/lib/dre.ts` como fallback offline).

1. **`backend/app/domain/dre.py`** — porte de `src/lib/dre.ts`, mesma estrutura:
   - entradas: `month` (`YYYY-MM`), lançamentos, categorias, centros de custo;
   - saída: as **mesmas** linhas/valores (`grossRevenue`, `deductions`, `netRevenue`, `costs`,
     `grossProfit`, `operatingExpenses`, `operatingResult`, `financialIncome`, `netResult`);
   - mesma classificação: `TAX_PATTERN` / `FINANCIAL_PATTERN`, decididos por **`categoryKey` + nome**
     (a chave primeiro, porque ela não muda quando o usuário renomeia a categoria);
   - reusar `contaComoDespesa`/`contaComoReceita` de `domain/finance_rules.py` (nunca reimplementar).
2. **Rota de leitura:** `GET /api/analytics/dre?workspaceId=&month=` (leitura pura, como as outras de
   `analytics`).
3. **`backend/tests/test_dre_parity.py`** — vetores gerados no **Node** (mesmo padrão dos outros 5
   `*_parity.py`).
4. **`src/pages/DREPage.tsx`** — passa a exibir o payload do servidor; `src/lib/dre.ts` fica como
   **fallback offline** e continua coberto pelos testes existentes.

### 5.2 Critério de aceite

- Para o mesmo `workspaceId`/`month`, o DRE da tela == `GET /api/analytics/dre`.
- Com a rede fora, a tela mostra o último payload conhecido (não quebra).
- `test_dre_parity.py` verde **e** `dre.test.ts` continua verde (as duas implementações concordam).

---

## §6 — Fase C3: as telas de dinheiro leem do servidor

**Valor:** o front para de recalcular o número que o servidor já decidiu — o recálculo local fica só
onde a rede não chega.

### 6.1 Mudanças

> **Executado:** `GET /api/dashboard/summary` passou a devolver `balance`, `patrimonyNet`, `cardOpen`
> e `movement`, cada um com dono no domínio (`saldo_das_contas_correntes`, `patrimonio_liquido`,
> `faturas_abertas`, `movimentacao_do_mes` — os dois últimos criados nesta fase). O hook
> `src/hooks/useDashboardSummary.ts` busca por `(workspace, mês)` com cache do último payload e
> invalidação pelo `refresh()` das coleções; `DashboardPage` exibe o payload nos cards de Saldo,
> Patrimônio e Movimentação de patrimônio (o cálculo local fica como fallback e para as séries do
> gráfico). `ReportsPage` fica para a C4, junto com o resto do inventário (§1.4).
> **Bug encontrado e corrigido:** `statement_open_amount` não filtrava o pagamento por cartão.

1. **Estender `GET /api/dashboard/summary`** para o que a tela realmente usa, tudo com **dono no
   domínio**: `balance` (só `checking` — C1), `patrimonyNet`, `cardOpen` (faturas abertas),
   `movement` (movimentação de patrimônio do mês) e `result`.
2. **Novo hook `src/hooks/useDashboardSummary.ts`**: busca por `(workspaceId, month)`, **cache** do
   último payload (offline) e invalidação no `refresh()` já existente.
3. **`src/pages/DashboardPage.tsx`**: os cards passam a exibir o payload; `monthTotals`,
   `saldoEmContasCorrentes` e `buildPatrimony` saem do caminho principal (ficam como fallback e para
   as **séries do gráfico**, que continuam derivadas no front).
4. **`src/pages/DREPage.tsx`** (com C2) e **`ReportsPage.tsx`** seguem o mesmo padrão quando fizer
   sentido — um request por **tela**, nunca um por card.

### 6.2 Critério de aceite

- Número idêntico entre a tela e o endpoint para o mesmo workspace/mês.
- Trocar o mês no seletor: **um** request (não um por card) e sem "piscar" valor errado (cache).
- Rede fora: a tela usa o último payload e sinaliza "sem conexão" — sem número inventado.
- `npm run smoke` continua `ALL PAGES OK`.

### 6.3 Risco e mitigação

| Risco | Mitigação |
|---|---|
| Latência por troca de mês/filtro | 1 request por tela + cache por `(workspace, mês)` |
| Perder a sensação "instantânea" | Manter o otimismo **só na escrita**; leitura vem de cache + refresh |
| Custo de backend no plano free | Medir com `routers/analytics.py` (já exposto); se necessário, `ETag`/`If-None-Match` |
| Endpoint virar "cálculo novo" (duplicando o domínio) | O resumo só **monta** números que já existem no domínio; nenhuma regra nova no router |

---

## §7 — Fase C4: auditoria das duplicações restantes

O inventário do §1.4 é o mapa. **Cada linha vira uma decisão documentada** — o que não pode é ficar
indefinido. Ordem por **risco decrescente** (o que mais dói quando diverge primeiro):

| # | Caso | Proposta | Por quê |
|---|---|---|---|
| 1 | `creditCardStatements.ts` · `faturaPeriodo.ts` | **Consumir** do servidor (a fatura já é derivada em `domain/statements.py`) | dinheiro e ciclo: um erro muda o valor da fatura |
| 2 | `financeRules.ts` | **Consumir** os totais do servidor; manter o módulo como **contrato documentado** + fallback | é o §3 do produto: uma tabela-verdade só |
| 3 | `importDedup.ts` (conciliação) | **Manter no front** (é prévia: decide **antes** de existir estado) + `domain/dedup.py` decide no servidor | os dois papéis são necessários |
| 4 | `installments.ts` | **Consumir** as parcelas em aberto; manter a formatação local | parcelas futuras são dinheiro |
| 5 | `payroll.ts` · `inventoryFlow.ts` | **Consumir** (as ações já são de domínio) | o front só pré-visualiza |
| 6 | `recurrence.ts` | Manter a prévia; a idempotência é do servidor | já gera no servidor |
| 7 | `categorizer.ts` | Manter a **sugestão** na prévia de importação | sugestão ≠ decisão |
| 8 | `receivables.ts` | Avaliar **criar domínio** no backend (hoje é o único sem espelho) | regra só no front + CRUD genérico |
| 9 | `tax.ts` · `reportSections.ts` | Portar quando houver relatório no servidor | hoje só a tela usa |

**Saída da fase:** o §1.4 atualizado com `consome` / `prévia` / `fallback` ao lado de cada arquivo.

> **Resultado (C4):** o inventário do §1.4 está fechado — **nenhuma linha ficou indefinida**. O que
> já consome o servidor: `dre.ts` (fallback, C2), `saldo.ts`/`patrimony.ts`/`patrimonyMovements.ts`
> no caminho do Dashboard (C3), `divergence.ts` e `systemCategories.ts` (exibição/contrato).
> Prévia (legítima, decide antes de existir estado): `categorizer.ts`, `importDedup.ts`,
> `recurrence.ts`, `inventoryFlow.ts`, `payroll.ts`. Seguem **pendentes de implementação** (a
> decisão está tomada; falta o mesmo padrão da C3 — endpoint de leitura + hook + fallback):
> `creditCardStatements.ts`/`faturaPeriodo.ts` (fatura do ciclo) e `installments.ts` (parcelas em
> aberto). `tax.ts` e `reportSections.ts` só entram quando houver relatório gerado no servidor.
> Nenhuma migração de schema foi necessária em nenhuma fase (D4 confirmado).

---

## §8 — Fase C5: travas, contrato único e bússola

> **Executado:** a trava estática do saldo entrou na **C1** (`src/lib/saldo.test.ts`: nenhum arquivo
> do front grava `balance` nem aplica efeito no saldo). O contrato único da regra de FATO está em
> `src/tests/contratoFatos.test.ts`: lê `backend/app/domain/provenance.py` como texto (`?raw`) e
> exige que todo campo travado na tela seja fato no servidor (front ⊂ back), que o vínculo com a
> importação esteja nos dois lados e que `status` NÃO seja fato. A bússola foi atualizada em todas
> as fases; `docs/operacao.md` (§12) registra a posse do saldo e `docs/frontend.md` o papel de cada
> módulo de cálculo depois da migração (§C4).

1. **Trava anti-regressão (estática):** teste que falha se algum arquivo fizer `accounts.update(...)`
   com `balance` — ou se `adjustAccount` voltar a enfileirar escrita. Fecha o **F1** para sempre.
2. **Contrato único da regra de FATO (F4):** teste no front que lê `backend/app/domain/provenance.py`
   como texto (`?raw`, mesmo padrão das travas que já leem arquivo cru) e compara `FACT_FIELDS` com
   `src/lib/transactionSource.ts`. Enquanto a regra viver nos dois lados, a **igualdade é testada**.
3. **Bússola e docs:** atualizar `arquitetura.md` (linhas `~`, âncoras, assinaturas) e registrar a
   posse em `docs/operacao.md` (contrato) e `docs/frontend.md` (inventário: consome × prévia local).

---

## §9 — Comandos de validação

```powershell
# por fase (rápido — só o que a fase toca)
npx tsc --noEmit
npx vitest run <testes da fase>
node scripts/python-do-venv.mjs -m pytest <testes da fase> -q -p no:warnings

# UMA vez, no fim de tudo
node scripts/antes-do-push.mjs      # frontend + build + backend → "3 etapas verdes"
npm run smoke                       # as 33 telas → ALL PAGES OK
cd backend; .\.venv\Scripts\python.exe -m alembic heads   # deve continuar UMA linha
```

> **Cuidado conhecido:** `antes-do-push.mjs` e a suíte completa do backend passam dos 30s do terminal
> desta ferramenta. Rode o wrapper **destacado** (`Start-Process`) e leia o veredito no arquivo de
> saída, ou rode o backend em **4 faixas** por prefixo de nome de arquivo.

---

## §10 — Checklist

- [x] **C1** `applyEffect`/`adjustAccount` **removidos** do front; backend **descarta** `balance` (POST/PUT/replace)
- [x] **C1** `saldo_das_contas_correntes` no domínio + `dashboard_summary` corrigido (**F3**)
- [x] **C1** travas: nenhum `accounts.update` com `balance`; front não aplica efeito no saldo
- [x] **C2** `domain/dre.py` + `GET /api/analytics/dre` + `test_dre_parity.py` (vetores gerados no Node)
- [x] **C2** `DREPage` lendo do servidor (cache do último payload por mês + fallback `src/lib/dre.ts`)
- [x] **C3** `dashboard/summary` estendido (saldo correntes, patrimônio, faturas abertas, movimentação)
- [x] **C3** `useDashboardSummary` (cache + invalidação) e os cards lendo do payload
- [x] **C4** decisão registrada para **cada** linha do §1.4
- [x] **C5** trava estática do saldo + contrato único de `FACT_FIELDS` + docs/bússola
- [x] `antes-do-push` **3 etapas verdes** e `alembic heads` com **uma** linha

> **Revisão final (executada depois da C5):**
> - `node scripts/antes-do-push.mjs` → `VERIFICACAO: OK (3 etapas verdes)`; `npm run smoke` →
>   `ALL PAGES OK` (as 33 telas); `alembic heads` → **uma** linha (`a9b8c7d6e5f4`) — nenhuma
>   migração foi necessária em nenhuma fase (D4 confirmado);
> - auditoria de marcadores `[INÍCIO/FIM]` em `backend/`, `src/` e `scripts/` → **0 arquivos
>   desbalanceados**;
> - as duas travas foram validadas por **MUTAÇÃO**: reintroduzir `db.accounts.update(id, { balance })`
>   faz `saldo.test.ts` falhar (\"nenhum arquivo do front GRAVA o saldo da conta\") e adicionar
>   `description` ao `FACT_FIELDS` do front faz `contratoFatos.test.ts` falhar;
> - **F1–F4 fechados** (evidência no §1.3): F1 removido na C1, F2 na C2 (DRE com dono), F3 na C1
>   (`dashboard_summary` só conta corrente), F4 na C5 (contrato testado);
> - **bug extra encontrado e corrigido na C3:** `statement_open_amount` não filtrava o pagamento por
>   cartão (o espelho do front sempre filtrou) — o ciclo pago de um cartão zerava o ciclo de mesmo
>   nome de outro. Achado pelo teste novo de faturas abertas;
> - **resíduo declarado:** as telas que ainda somam/exibem cálculo local (`AccountsPage`,
>   `StatementPage`, `CashFlowPage`, `AIAssistantPage`, `ReportsPage`, séries do gráfico) seguem com
>   o fallback do front até a continuação da C3/C4 (`consome` registrado no §1.4).

---

## §11 — Riscos

| Risco | Mitigação |
|---|---|
| Regressão nos números já exibidos | Paridades + as 3 travas rodam a **cada** fase; nunca migrar com teste vermelho |
| Latência/UX pior por ida ao servidor | Cache por `(workspace, mês)`, 1 request por tela, otimismo **na escrita** |
| Sensação de "instantâneo" no saldo | Decisão consciente da **C1/D8**: o front não calcula — a tela adota o número do servidor quando ele responde (a alternativa, um número provisório, é uma segunda implementação da regra) |
| Perder o offline | Escrita continua na fila (D7); leitura cai no último payload conhecido |
| Big-bang disfarçado ("aproveitar e já mexer") | Uma fase por vez, com critério de aceite próprio |
| O front voltar a decidir | Trava estática do §8 + registro na bússola |
| Custo no plano free do Render | Medir antes/depois com `analytics`; se preciso, `ETag` |
| Hábito da equipe (o desenho atual é conhecido) | Documentar a **posse** em `docs/operacao.md` e `docs/frontend.md` (C5) |

---

## §12 — O que FICA no front (resumo executivo)

Formatação e dinheiro (`format`, `money`), desenho de gráfico (`chartConfig` e as séries em
`financialSeries`), formulários (`transactionForm`, `categoryForm`), **prévias que decidem antes de
enviar** (`importDedup`, `categorizer` na importação, `recurrence`), mensagens/rótulos, `restore`,
`featureFlags` e o **fallback offline** de tudo o que passa a consumir o servidor.

Nada disso é decisão de dinheiro: é **apresentação**. Mover só adicionaria latência.

---

## §13 — Referências cruzadas

- `docs/plano-calculos-fonte-unica.md` — **precedente direto**: criou o espelho do backend
  (`domain/finance_rules.py`), a paridade Node↔Python e o fluxo único de escrita. Este documento
  **estende** aquele: de "espelho" para "dono".
- `docs/plano-fatura-cartao.md` — D1=A (semântica do `status`) e a regra de ouro do cartão: a compra
  não move a conta; a conta é debitada no pagamento da fatura.
- `docs/plano-unificacao-importacao.md` — a tétrade (coleta/molde/fluxo/cálculos).
- `docs/plano-correcao-categorizacao.md` — a categorização como decisão (`manual`/`system`).
- `docs/operacao.md` — contrato de classificação e regra de posse (atualizar na C5).
- `docs/frontend.md` — inventário de telas/serviços (atualizar na C5).
- `arquitetura.md` — a bússola: atualizar em **toda** fase (Regra de Ouro).
- `.clinerules/regras-de-edicao.md` — marcadores, pares fechados e o fluxo obrigatório antes de editar.

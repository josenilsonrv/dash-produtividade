# Plano — Fluxo e cálculos de fonte única: rastreio de ponta a ponta

> **Documento de execução.** Estende a **Fase 3 (Cálculos de fonte única)** de
> `docs/plano-unificacao-importacao.md` (§4.2–4.4) e fecha o §11 de
> `docs/plano-fatura-cartao.md`. Contém o diagnóstico (§1), as decisões já tomadas (§2), o
> contrato de classificação (§3) e as fases com arquivos, funções e testes. Leia o **§0** antes
> de começar.

---

## §0 — Como usar

1. Leia **§2 (decisões)** e **§3 (contrato)** — são as regras que não se discutem.
2. Execute **uma fase por vez, na ordem** (§4 → §6). Não avance com teste vermelho.
3. Ao terminar cada fase, rode **§7 (comandos de validação)** e marque o checklist do **§8**.
4. **Fase 1 e Fase 2 são de maior valor** (corrigem divergência de números entre telas); se
   precisar entregar em partes, entregue-as primeiro.
5. A **Fase 4** fecha os furos de escrita — inclusive o da fatura/parcelas. Ela depende de uma
   decisão em aberto (§9, "Decisão pendente").
6. A **Fase 5** é o espelho no backend com paridade provada; a **Fase 6** trava a regressão.

### §0.1 — Prompt pronto para colar

```
Você vai executar a unificação de FLUXO e CÁLCULOS do sistema, para garantir rastreio de
ponta a ponta: todo lançamento, vindo de QUALQUER coleta, passa por UM caminho de escrita e é
lido por CÁLCULOS com dono único. Corrija as divergências entre telas.

MISSÃO
1. Criar a camada de CÁLCULOS única (classificação derivada do lançamento) e fazer TODOS os
   módulos de cálculo e TODAS as telas consumirem-na — nenhum total recalculado inline.
2. Transformar as ~6 portas de escrita de lançamento em UM fluxo único.
3. Fechar 4 furos de fluxo que hoje furam a semântica (débito/parcela/seed/categorização).
4. Provar o rastreio com tabela-verdade, paridade Node↔Python e invariantes de fechamento.
5. Levar a categorização persistente para dentro do fluxo único: a MESMA função para todos,
   preservando decisão manual e de sistema.

MODELO (a tétrade — não rediscutir)
- COLETA: universal. Origens: arquivo (OFX/CSV/Excel), PDF, Open Finance, Mercado Pago,
  manual (formulário/quick add), recorrência, folha/pró-labore, estoque, contas a receber,
  distribuição de lucros, conciliação, seed.
- MOLDE (`backend/app/domain/ingest.py::normalizar`): SÓ para coleta EXTERNA (normalizar
  formato de fora). NÃO se aplica à coleta manual nem às entradas internas.
- FLUXO: universal. Hoje o EFEITO no saldo é único (`domain/balances.py::apply_effect`), mas
  existem ~6 pontos de criação — não é um caminho único.
- CÁLCULOS: universal. Hoje parcialmente inline; é o que mais falta.

DIAGNÓSTICO (evidências no código — confirme antes de mexer)
CÁLCULOS que NÃO honram o contrato:
- src/lib/financialSeries.ts::monthBuckets (L145): `isPaid` → o gráfico de barras do Dashboard
  e dos Relatórios não mostra compra de cartão `pending` (e o card "Despesas" mostra).
- src/lib/financialSeries.ts::walkCashSeries (L305-309): `isPaid`/`isExpected` no bump por dia
  → conta compra de cartão PAGA como SAÍDA de caixa; e a MESMA função, em `netInside`
  (L311-314), usa `paidNet`, que ignora o cartão → a função se contradiz e o gráfico não fecha
  com `sum(accounts.balance)`.
- src/lib/financialSeries.ts::anchorMonth (L132): `isPaid` (afeta a janela do gráfico).
- src/lib/installments.ts (L29/L47): "parcela paga" por `status`, não pelo ciclo/fatura.
- src/lib/dre.ts::sumExpenses (L86-87): soma despesas SEM filtro de status (regra própria).
- src/lib/reportSections.ts: `statusBreakdown` (L61), `categoryBreakdown` (L102),
  `costCenterBreakdown` (L118), `averageTicket` (L137), `monthOverMonthVariation` (L150):
  "!= cancelled" (regra própria).

TELAS que calculam inline (fora dos cálculos):
- src/pages/ExpensesPage.tsx (L55-58), src/pages/ReportsPage.tsx (L46-49),
  src/pages/BudgetPage.tsx (L30), src/pages/StatementPage.tsx (L51-52),
  src/pages/AIAssistantPage.tsx (L27/L31/L44/L64-71),
  src/components/reports/ReportExpandedPanel.tsx (L170/L459-461),
  src/pages/DashboardPage.tsx (L278 "Contas a Pagar").

FLUXO com portas múltiplas e furos:
- Portas de escrita: routers/transactions.py (POST L115-116; outro create L285),
  routers/recurrences.py (L66-75), routers/inventory.py (L198), routers/payroll.py (L159),
  routers/imports.py (L181, conciliação), domain/ingest.py (L340/L503).
- FURO 1: src/pages/InstallmentsPage.tsx (L46/53/61) muda `status` via `updateTransaction`
  (antecipar → paid; cancelar futuro → cancelled) — bypassa a regra da fatura (§D1=A).
- FURO 2: backend/app/domain/seed.py cria transações SEM `apply_effect` e cria compras de
  cartão com `status: paid` e `accountId` preenchido.
- FURO 3: routers/imports.py::confirm_possible_item (L181) cria fora do `ingerir_candidatos`.

Já CONSISTENTE (não quebrar): domain/balances.py::apply_effect (ignora `cardId`),
domain/statements.py (+ espelho src/lib/creditCardStatements.ts), routers/admin.py::
dashboard_summary (regra alinhada, mas é all-time), src/lib/patrimony.ts, domain/divergence.py.
DECISÕES JÁ TOMADAS (não rediscutir)
- M1 (linha única): a classificação de um lançamento é função pura de
  {type, status, cardId, date, installmentGroup} e vive num ÚNICO módulo, consumido por todos.
- M2 (molde condicional): `normalizar` continua só na coleta externa. As entradas internas
  NÃO passam pelo molde — mas passam pelo fluxo e pelos cálculos.
- M3 (fluxo universal): todo lançamento nasce/muda por UM caminho de escrita que decide
  defaults, efeito no saldo e proveniência. O `ingerir_candidatos` (externo) chama esse caminho
  DEPOIS do molde + dedup + categorização + pareamento.
- M4 (telas só renderizam): nenhum `filter`/`reduce` de valor fora dos cálculos.
- M5 (realizado × previsto): realizado = pago OU cartão (competência, D7 de
  docs/plano-fatura-cartao.md). Despesa/Receita pendente SEM cartão = previsto (contas a
  pagar/receber), nunca realizado.
- M6 (caixa): só `paid`; cartão NUNCA move caixa — o caixa muda no pagamento da fatura.
- M7 (paridade): mesma classificação em `src/lib/` ⇄ `backend/app/domain/`, com vetores
  gerados no Node e verificados no Python (padrão de backend/tests/test_dedup_parity.py).
- M8 (sem migração de schema): é cálculo derivado; `alembic check` deve continuar sem drift.

CONTRATO (tabela-verdade — cada linha vira um teste)
| Tipo     | Status          | Cartão | Resultado        | Caixa             | Fatura | Parcela            |
| income   | paid            | não    | Receita          | +valor            | —      | —                  |
| income   | pending/overdue | não    | — (só previsto)  | —                 | —      | —                  |
| expense  | paid            | não    | Despesa          | −valor            | —      | —                  |
| expense  | pending/overdue | não    | — (só previsto)  | —                 | —      | —                  |
| expense  | qualquer        | sim    | Despesa          | 0                 | ciclo  | aberta/quitada     |
| transfer | paid            | não    | neutra           | −origem/+destino  | —      | —                  |
| transfer | pending         | não    | neutra           | —                 | —      | —                  |
| qualquer | cancelled       | —      | —                | —                 | —      | —                  |
| pagamento de fatura (CardStatementPayment) | — | — | NÃO é despesa | −valor | quita o ciclo | quita parcelas do ciclo |

REGRAS DO PROJETO
- Código e comentários em pt-BR, no estilo existente; não reescrever o que já funciona.
- Paridade front × back: mudar regra de cálculo exige o espelho dos dois lados NA MESMA fase.
- Não avançar de fase com teste vermelho.
- Alembic é a fonte do schema; nada de schema novo.

COMO EXECUTAR (uma fase por vez, na ordem; ao fim de cada uma rode a validação)

FASE 1 — CÁLCULOS: o módulo da classificação única
- Criar `src/lib/financeRules.ts` com: `contaComoReceita`, `contaComoDespesa`, `efeitoNoCaixa`,
  `ePrevisto`, `estaNaFatura`, `mesDeCompetencia`, `parcelaQuitada`.
- `src/lib/totals.ts` passa a DELEGAR a `financeRules` (não duplicar a regra).
- `src/lib/financialSeries.ts::paidNet` também delega `efeitoNoCaixa`.
- Teste `src/lib/financeRules.test.ts`: tabela-verdade COMPLETA (nenhuma combinação
  type × status × cardId sem resposta) + casos de `estaNaFatura`/`parcelaQuitada`.

FASE 2 — CÁLCULOS: migrar os módulos que não honram o contrato
- `financialSeries.ts`: `monthBuckets` (receita paga; despesa por competência),
  `walkCashSeries` (realizado = `efeitoNoCaixa`; previsto = `ePrevisto`), `anchorMonth`.
- `installments.ts`: `parcelaQuitada` (definir "paga" pelo ciclo/fatura, não pelo `status`).
- Incluir `dre.ts` e `reportSections.ts` como cálculos que consomem o contrato
  (substituir os filtros internos por `contaComoDespesa`/`contaComoReceita`).
- Atualizar os testes existentes (`financialSeries.test.ts`, `installments.test.ts`,
  `dre.test.ts`, `reportSections.test.ts`) e criar os que faltarem.
FASE 3 — TELAS: remover cálculo inline
- `ExpensesPage`, `ReportsPage`, `BudgetPage`, `AIAssistantPage`, `DashboardPage` (L278),
  `ReportExpandedPanel` (L170/L459-461) → consumir os cálculos.
- `StatementPage`: EXCEÇÃO DOCUMENTADA — extrato mostra TODAS as transações da conta
  (inclusive pendentes); não é "cálculo de despesa". Registrar o porquê em comentário.
- Teste: um dataset com compra de cartão `pending` e `paid` deve dar o MESMO total de despesa
  no Dashboard, Despesas, Orçamento, DRE e Relatórios.

FASE 4 — FLUXO: um caminho único de escrita + fechar os 3 furos
- Criar `backend/app/domain/lancamentos.py` com `criar(db, dados, *, source)` /
  `atualizar(db, row, dados)` / `remover(db, row)` — decidindo defaults, efeito no saldo
  (`apply_effect`), proveniência e CATEGORIZAÇÃO. Migrar `routers/transactions.py`,
  `routers/recurrences.py`, `routers/inventory.py`, `routers/payroll.py`,
  `routers/imports.py::confirm_possible_item` e `domain/ingest.py::ingerir_candidatos` para ele.
- CATEGORIZAÇÃO no fluxo (mesma função para todos): extrair `ingest.py::_categorizar` e chamar
  para todo lançamento SEM decisão. Precedência: manual > sistema > rule > provider > learned >
  keyword > fallback. Para entrada interna, montar `counterparties: [{kind:"unknown",
  name: descrição}]` (o mesmo que o provedor faz quando omite o campo). Criar o valor de
  `categorySource` para decisão de sistema (folha/estoque/lucros/recebíveis) — nunca sobrescrita.
- FURO 1: `InstallmentsPage` (antecipar/cancelar/editar) deixa de mexer em `status` direto e
  passa por uma ação de domínio coerente com a fatura (parcela quitada pelo ciclo). Definir o
  endpoint/ação e cobrir com teste.
- FURO 2: `domain/seed.py` passa a respeitar `apply_effect` e a mesma classificação (sem
  compras de cartão "paid" com `accountId` inflando saldo).
- FURO 3: a conciliação cria pelo fluxo único.
- Teste: criar um lançamento por CADA coleta e provar que todas aparecem nos cálculos com a
  mesma classificação (nenhuma "some").

FASE 5 — BACKEND espelho + paridade
- Criar `backend/app/domain/finance_rules.py` espelhando `src/lib/financeRules.ts`.
- `routers/admin.py::dashboard_summary`: usar o módulo e aceitar `month` (paridade de período
  com o frontend); ajustar `backend/tests/test_api_domain.py::test_dashboard_summary`.
- Criar `backend/tests/test_calculos_parity.py` no padrão de `test_dedup_parity.py`: gerar
  vetores no Node (todas as combinações) e verificar no Python.

FASE 6 — TRAVAS, INVARIANTES e DOCUMENTAÇÃO
- Invariantes (testes):
  * `Δsaldo das contas = Σ efeitoNoCaixa + Σ pagamentos de fatura`
  * `fatura.total = Σ compras do ciclo`; `fatura.aberto = total − pagamento`
  * `limite usado / passivo = Σ ciclos NÃO pagos`
  * `orçamento por categoria = Σ despesas de competência da categoria`
  * `Dashboard.despesas = Despesas = DRE = Relatórios` (mesma competência/período)
- Trava anti-regressão: teste estático que falha se houver soma com `status === 'paid'` ou
  `!= cancelled` fora dos módulos de cálculo.
- Documentar o contrato (tabela-verdade) em `docs/operacao.md` e o inventário em
  `docs/frontend.md`; marcar o checklist.

VALIDAÇÃO (a cada fase)
    npm run test:backend      # backend (pytest)
    npm run verify            # frontend + smoke + build
    backend\.venv\Scripts\python.exe -m alembic -c backend/alembic.ini check   # sem drift

RESULTADO ESPERADO
- Um único módulo classifica um lançamento; todos os cálculos e telas consomem-no.
- Todas as origens escrevem por um caminho único (o externo depois do molde/dedup).
- Nenhuma tela mostra "despesa do mês" diferente das outras; o caixa fecha com o saldo.
- Cartão: sempre despesa por competência e nunca caixa; fatura/limite/passivo pelo ciclo.
- Parcelas coerentes com a fatura.
- Front × back na mesma regra, provado por vetores.
- Testes verdes e `alembic check` sem drift.

CHECKLIST
[x] Fase 1 financeRules + tabela-verdade
[x] Fase 2 financialSeries/installments/dre/reportSections
[x] Fase 3 telas sem cálculo inline (+ exceção do extrato documentada)
[x] Fase 4 fluxo único (lancamentos.py) + 3 furos fechados
[x] Fase 5 finance_rules.py + dashboard_summary por mês + paridade Node↔Python
[x] Fase 6 invariantes + trava anti-regressão + docs
[x] npm run test:backend e npm run verify verdes; alembic check sem drift

RISCOS E MITIGAÇÃO
| Risco | Mitigação |
|---|---|
| Mudar totais de telas existentes | Tabela-verdade + invariantes ANTES de migrar as telas |
| Divergir front × back | Vetores Node↔Python na mesma fase |
| Cálculo inline voltar | Trava estática na Fase 6 |
| Antecipar/cancelar parcela quebrar a fatura | Ação de domínio explícita, com teste, na Fase 4 |
| Seed inflar saldo | seed passa pelo fluxo (Fase 4) |
| Mudar comportamento de "previsto" | M5 fixo: previsto nunca é realizado |

Ordem recomendada: Fase 1 → 2 → 3 → 4 → 5 → 6.
Uma fase por vez, sempre com os testes verdes entre elas.
```

---

## §1 — Diagnóstico: onde a linha se rompe

A tétrade **coleta → molde → fluxo → cálculos** já existe, mas está completa **só na família de
importação**. Nas demais seções a coleta existe e o efeito no saldo existe; faltam o **molde-parse**
(aceitável — ver M2) e, sobretudo, os **cálculos unificados**. Foi encontrado ainda um 4º furo: a
**categorização persistente** também vive apenas no fluxo de importação.

### 1.1 Matriz de cobertura por seção

| Seção / ponto de entrada | Coleta | Molde | Fluxo | Cálculos |
|---|:--:|:--:|:--:|:--:|
| Importação por arquivo (OFX/CSV/Excel) | ✅ | ✅ `normalizar` | ✅ `ingerir_lote` | ⚠️ telas inline |
| PDF (extrato) | ✅ `parse_linhas` | ✅ (via ingest) | ✅ | ⚠️ |
| Open Finance | ✅ `mapear_transacao` | ✅ `ingerir_candidatos` | ✅ | ⚠️ |
| Mercado Pago (sync + webhook) | ✅ `mapear_pagamento` | ✅ `ingerir_candidatos` | ✅ | ⚠️ |
| Lançamento manual (modal / quick add) | ✅ | ❌ (forma nativa) | ⚠️ `POST /transactions` → `apply_effect` | ⚠️ |
| Recorrência | ✅ (regra) | ❌ `occurrence_to_transaction` | ⚠️ `apply_effect` direto | ⚠️ nasce `pending` |
| Parcelas (antecipar/cancelar/editar) | ✅ | ❌ | ❌ `updateTransaction` muda `status` | ❌ fura a fatura |
| Cartão / fatura | ✅ | ✅ (aceita `cardId`) | ✅ `POST /statements/pay` | ✅ (paridade back⇄front) |
| Estoque | ✅ | ❌ | ⚠️ `apply_effect` direto | ⚠️ |
| Folha / pró-labore | ✅ | ❌ | ⚠️ `apply_effect` direto | ⚠️ |
| Contas a receber | ✅ | ❌ | ⚠️ `addTransaction` | ⚠️ |
| Distribuição de lucros | ✅ | ❌ | ⚠️ `addTransaction` | ⚠️ |
| Conciliação (confirmar correspondência) | ✅ | ❌ | ⚠️ `imports.py` L181 | ⚠️ |
| Seed (dados de demonstração) | — | ❌ | ❌ sem `apply_effect` | ❌ |
| Metas/cofrinhos | ✅ | — (não é transação) | — | ✅ (não entra em despesa) |
| Investimentos / patrimônio manual | ✅ | — (valor informado) | — | ✅ `patrimony.ts` |

**Leitura:** o **molde** é condicional (só coleta externa). O **fluxo** tem o efeito no saldo em
todas as escritas, mas em **~6 portas** diferentes. Os **cálculos** são a etapa mais incompleta.

### 1.2 Cálculos que não honram o contrato

- `src/lib/financialSeries.ts::monthBuckets` (L145) — `isPaid`: o gráfico de barras do Dashboard
  e dos Relatórios **não** mostra compra de cartão `pending`, mas o card "Despesas" mostra.
- `src/lib/financialSeries.ts::walkCashSeries` (L305-309) — `isPaid`/`isExpected` no `bump` por
  dia: conta compra de cartão **PAGA** como **saída de caixa**; e, na mesma função, `netInside`
  (L311-314) usa `paidNet`, que **ignora** o cartão → a função se contradiz e o gráfico não fecha
  com `sum(accounts.balance)`.
- `src/lib/financialSeries.ts::anchorMonth` (L132) — `isPaid` (afeta a janela do gráfico).
- `src/lib/installments.ts` (L29/L47) — "parcela paga" por `status`, não pelo ciclo/fatura.
- `src/lib/dre.ts::sumExpenses` (L86-87) — soma despesas **sem filtro de status** (regra própria).
- `src/lib/reportSections.ts` — `statusBreakdown` (L61), `categoryBreakdown` (L102),
  `costCenterBreakdown` (L118), `averageTicket` (L137), `monthOverMonthVariation` (L150):
  `!= cancelled` (regra própria).

### 1.3 Telas que calculam inline

`ExpensesPage` (L55-58), `ReportsPage` (L46-49), `BudgetPage` (L30), `StatementPage` (L51-52),
`AIAssistantPage` (L27/L31/L44/L64-71), `ReportExpandedPanel` (L170/L459-461),
`DashboardPage` (L278 "Contas a Pagar").

### 1.4 Fluxo: múltiplas portas e 4 furos

- Portas de escrita: `routers/transactions.py` (POST L115-116; outro create L285),
  `routers/recurrences.py` (L66-75), `routers/inventory.py` (L198), `routers/payroll.py` (L159),
  `routers/imports.py` (L181), `domain/ingest.py` (L340/L503).
- **FURO 1:** `src/pages/InstallmentsPage.tsx` (L46/53/61) muda `status` via `updateTransaction`.
- **FURO 2:** `backend/app/domain/seed.py` cria transações **sem `apply_effect`** e compras de
  cartão com `status: "paid"` e `accountId` preenchido.
- **FURO 3:** `routers/imports.py::confirm_possible_item` (L181) cria fora do `ingerir_candidatos`.
- **FURO 4 (categorização):** a categorização persistente (`_categorizar`) vive **só** no
  `ingerir_candidatos`. Manual, recorrência, folha, estoque, recebíveis e lucros **não** a
  executam — então uma regra permanente do usuário vale para o importado e não para o digitado.

### 1.5 Já consistente (não quebrar)

`domain/balances.py::apply_effect` (ignora `cardId`) · `domain/statements.py` + espelho
`src/lib/creditCardStatements.ts` · `routers/admin.py::dashboard_summary` (regra alinhada, mas
all-time) · `src/lib/patrimony.ts` · `domain/divergence.py`.
---

## §2 — Decisões já tomadas (não rediscutir)

| # | Decisão | Como fica |
|---|---|---|
| **M1** | Linha única | A classificação de um lançamento é **função pura** de `{type, status, cardId, date, installmentGroup}` e vive num **único módulo**, consumido por todos os cálculos. |
| **M2** | Molde condicional | Há **dois** sentidos, e só um é condicional: (a) **molde-parse** (normalizar formato de fora) → **só** na coleta externa; (b) **construtor canônico** (produzir a forma `{type, description, amount, date, accountId/cardId, counterparties, source}`) → **universal**, porque a categorização e os cálculos dependem dessa forma. As entradas internas não passam pelo (a), mas passam pelo (b). |
| **M3** | Fluxo universal | Todo lançamento nasce/muda por **um caminho de escrita** que decide defaults, efeito no saldo e proveniência. O `ingerir_candidatos` (externo) chama esse caminho **depois** do molde + dedup + categorização + pareamento. |
| **M4** | Telas só renderizam | Nenhum `filter`/`reduce` de valor fora dos módulos de cálculo. |
| **M5** | Realizado × previsto | Realizado = pago **ou** cartão (competência, D7 de `docs/plano-fatura-cartao.md`). Despesa/Receita pendente **sem** cartão = **previsto** (contas a pagar/receber), nunca realizado. |
| **M6** | Caixa | Só `paid`; cartão **nunca** move caixa — o caixa muda no pagamento da fatura. |
| **M7** | Paridade | Mesma classificação em `src/lib/` ⇄ `backend/app/domain/`, com vetores gerados no Node e verificados no Python (padrão de `test_dedup_parity.py`). |
| **M8** | Sem migração | Nenhuma alteração de schema; é cálculo derivado. `alembic check` deve continuar sem drift. |
| **M9** | Categorização no fluxo | A categorização persistente (`manual > sistema > regra > provedor > aprendido > palavra-chave > fallback`) roda **dentro do fluxo único** para **todo** lançamento que chegue **sem decisão**. É a **mesma função** (`categoria_por_regra` + a cadeia de `_categorizar`), hoje presa ao `ingerir_candidatos`. Decisão (`manual` ou de **sistema**) **nunca** é sobrescrita. Os inputs mudam por seção; a função não. |

---

## §3 — Contrato de classificação (tabela-verdade)

Cada linha vira um teste. O módulo do contrato responde, por lançamento, a 4 dimensões:
**Resultado** (receita/despesa e em que mês), **Caixa** (quanto move a conta), **Fatura** (em que
ciclo entra) e **Parcela** (quitada/aberta).

| Tipo | Status | Cartão | Resultado | Caixa | Fatura | Parcela |
|---|---|---|:--:|:--:|:--:|:--:|
| `income` | `paid` | não | Receita | `+valor` | — | — |
| `income` | `pending`/`overdue` | não | — (só previsto) | — | — | — |
| `expense` | `paid` | não | Despesa | `−valor` | — | — |
| `expense` | `pending`/`overdue` | não | — (só previsto) | — | — | — |
| `expense` | qualquer | **sim** | **Despesa** | **0** | entra no ciclo | aberta / quitada pelo ciclo |
| `transfer` | `paid` | não | neutra | `−origem` / `+destino` | — | — |
| `transfer` | `pending` | não | neutra | — | — | — |
| qualquer | `cancelled` | — | — | — | — | — |
| **Pagamento de fatura** (`CardStatementPayment`) | — | — | **não é despesa** | `−valor` | **quita o ciclo** | quita parcelas do ciclo |

Regras de ouro:
- Compra no cartão **nunca** movimenta a conta; a conta é debitada **uma vez**, no pagamento da
  fatura.
- O `status` da compra segue o provedor/usuário e **não** é alterado pelo pagamento.
- Despesa de cartão entra no **resultado** pela **data da compra** (competência), independente do
  `status`.

### 3.1 Categorização persistente — a mesma função para todos (M9)

A classificação acima decide **em que cálculos** o lançamento entra. A **categoria** é outra
dimensão: alimenta **DRE, Relatórios e Orçamento** (agrupam por categoria/centro de custo) e
**não** muda resultado/caixa/fatura.

**Precedência única** (a mesma em toda origem):

| Prioridade | Quem decide | `categorySource` | Observação |
|---|---|---|---|
| 1 | Usuário (digitado ou override na prévia) | `manual` | **Nunca** sobrescrito |
| 2 | Ação de sistema (Folha/Estoque/Lucros/Recebíveis) | `system` *(novo)* | **Nunca** sobrescrito |
| 3 | Regra permanente do usuário (§45) | `rule` | Casa por contraparte/descrição |
| 4 | Categoria do banco/provedor | `provider` | Só quando não há regra |
| 5 | Histórico aprendido | `learned` | — |
| 6 | Dicionário de palavras-chave (§P12) | `keyword` | — |
| 7 | Fallback (primeira do tipo) | `fallback` | — |

> Ordem atual no código (`ingest.py::_categorizar`): já decidido → **regra** → **provedor** →
> aprendido → palavra-chave → fallback. A Fase 4 apenas insere o passo "decisão de sistema" no
> topo (junto de `manual`) — o resto **não muda**.

**Mesma função, inputs diferentes:** `domain/categorization.py::categoria_por_regra(regras,
contrapartes, tipo, source)` é chamada por todos. O provedor manda as `counterparties`; a entrada
interna monta `[{kind: "unknown", name: description}]` (o mesmo caminho do provedor que omite o
campo), e a regra casa igual.
---

## §4 — Fase 1: Módulo da classificação única (CÁLCULOS)

**1.1 Criar `src/lib/financeRules.ts`** — o único lugar que classifica um lançamento:

```ts
export function contaComoReceita(t: Transaction): boolean;      // income && paid
export function contaComoDespesa(t: Transaction): boolean;      // expense && (paid || cardId)
export function efeitoNoCaixa(t: Transaction): number;          // pago e sem cardId; 0 caso contrário
export function ePrevisto(t: Transaction): boolean;             // (pending||overdue) && !cardId
export function estaNaFatura(t: Transaction): boolean;          // expense && cardId && !cancelled
export function mesDeCompetencia(t: Transaction): string;       // t.date.slice(0,7)
export function parcelaQuitada(t: Transaction, cicloPago: boolean): boolean;
```

**1.2 Delegar o que já existe:**
- `src/lib/totals.ts`: `contaComoDespesa`/`totalByType`/`monthTotals` passam a **chamar**
  `financeRules` (não redefinir a regra).
- `src/lib/financialSeries.ts::paidNet` passa a **chamar** `efeitoNoCaixa`.

**1.3 Teste `src/lib/financeRules.test.ts`:** tabela-verdade **completa** — todas as combinações
`type × status × cardId` (nenhuma sem resposta), mais casos de `estaNaFatura` e `parcelaQuitada`.

**Validação:** `npx vitest run src/lib/financeRules.test.ts` + `npx tsc --noEmit`.

---

## §5 — Fase 2: Cálculos passam a honrar o contrato

**2.1 `src/lib/financialSeries.ts`**
- `monthBuckets`: receita por `contaComoReceita`; despesa por `contaComoDespesa` (competência).
- `walkCashSeries`: realizado = `efeitoNoCaixa` (cartão → 0); previsto = `ePrevisto` (sem cartão).
- `anchorMonth`: usar o mesmo critério (mês do último realizado).

**2.2 `src/lib/installments.ts`:** trocar `status === 'paid'` por `parcelaQuitada(...)` — "paga"
derivada do **ciclo/fatura**, não do `status` do provedor.

**2.3 `src/lib/dre.ts` e `src/lib/reportSections.ts`:** entram como **cálculos** e passam a
consumir `contaComoDespesa`/`contaComoReceita` (hoje somam sem filtro / `!= cancelled`).

**2.4 Testes:** atualizar `financialSeries.test.ts`, `installments.test.ts`, `dre.test.ts`,
`reportSections.test.ts`; criar os que faltarem (cartão `pending` × `paid`).

**Validação:** `npx vitest run` + `npx tsc --noEmit`.

---

## §6 — Fases 3 a 6

### Fase 3 — Telas sem cálculo inline
- `ExpensesPage` (L55-58), `ReportsPage` (L46-49), `BudgetPage` (L30), `AIAssistantPage`
  (L27/L31/L44/L64-71), `DashboardPage` (L278), `ReportExpandedPanel` (L170/L459-461) → consumir
  os cálculos.
- `StatementPage` (L51-52): **exceção documentada** — extrato mostra TODAS as transações da conta
  (inclusive pendentes); não é "cálculo de despesa". Registrar em comentário.
- Teste: com compra de cartão `pending` e `paid`, o total de despesa é o MESMO no Dashboard,
  Despesas, Orçamento, DRE e Relatórios.

### Fase 4 — Fluxo único de escrita + 4 furos
- Criar `backend/app/domain/lancamentos.py` (`criar`/`atualizar`/`remover`) que decide defaults,
  efeito no saldo (`apply_effect`) e proveniência. Migrar `routers/transactions.py`,
  `routers/recurrences.py`, `routers/inventory.py`, `routers/payroll.py`,
  `routers/imports.py::confirm_possible_item` e `domain/ingest.py::ingerir_candidatos`.
- **FURO 4 (M9) — Categorização dentro do fluxo.** Extrair `ingest.py::_categorizar` para uma função
  reusável e chamá-la no fluxo único, para **todo** lançamento sem decisão. Precedência:
  `manual` (usuário) > **decisão de sistema** > `rule` > `provider` > `learned` > `keyword` >
  `fallback`. O passo 0 (já decidido) preserva `manual`/sistema.
  - **Construtor canônico (M2b):** para entrada interna (manual/recorrência/etc.) o fluxo monta
    `counterparties: [{kind:"unknown", name: description}]` — o mesmo caminho que o provedor usa
    quando omite o campo estruturado. Com isso, a **mesma** `categoria_por_regra` casa a regra.
  - **Novo `categorySource` de sistema:** hoje o tipo não tem valor para a decisão vinda de
    Folha/Estoque/Lucros/Recebíveis (categorias de sistema). Criar o valor (ex.: `"system"`) para
    que essas decisões ocupem o passo 0 e **não** sejam reclassificadas por palavra-chave.
  - Cuidado: a categorização alimenta **DRE/Relatórios/Orçamento** (agrupam por categoria/centro
    de custo); **não** muda resultado/caixa/fatura.
- **FURO 1:** `InstallmentsPage` (antecipar/cancelar/editar) deixa de mexer em `status` direto e
  passa por uma ação de domínio coerente com a fatura.
- **FURO 2:** `domain/seed.py` passa a respeitar `apply_effect` e a mesma classificação.
- **FURO 3:** a conciliação cria pelo fluxo único.
- Teste: criar um lançamento por CADA coleta e provar que todos aparecem nos cálculos com a mesma
  classificação (nenhum "some"); e que a **mesma regra** de categoria casa o lançamento digitado
  e o importado do mesmo estabelecimento, sem sobrescrever decisão `manual`/sistema.

### Fase 5 — Backend espelho + paridade
- Criar `backend/app/domain/finance_rules.py` espelhando `src/lib/financeRules.ts`.
- `routers/admin.py::dashboard_summary`: usar o módulo e aceitar `month`; ajustar
  `test_api_domain.py::test_dashboard_summary`.
- Criar `backend/tests/test_calculos_parity.py` (padrão `test_dedup_parity.py`): vetores gerados
  no Node × verificação no Python.

### Fase 6 — Travas, invariantes e documentação
- Invariantes (testes): `Δsaldo = Σ efeitoNoCaixa + Σ pagamentos`; `fatura.total = Σ compras do
  ciclo` e `aberto = total − pagamento`; `limite/passivo = Σ ciclos não pagos`; `orçamento por
  categoria = competência da categoria`; `Dashboard = Despesas = DRE = Relatórios`.
- Trava anti-regressão: teste estático que falha se houver soma com `status === 'paid'` ou
  `!= cancelled` fora dos módulos de cálculo.
- Documentar o contrato em `docs/operacao.md` e o inventário em `docs/frontend.md`.
---

## §7 — Comandos de validação

```powershell
npm run test:backend                                   # pytest do backend
npm run verify                                         # frontend + smoke + build
backend\.venv\Scripts\python.exe -m alembic -c backend/alembic.ini check   # sem drift
```

> Este Windows: os scripts `npm run …` já resolvem o venv. Os 5 testes de RLS só rodam com
> `RUN_DB_TESTS=1` e o `backend/.env` apontando para o banco real. **Não há migração** (M8) —
> o `alembic check` deve continuar "No new upgrade operations detected".

---

## §8 — Checklist

- [x] Fase 1 `src/lib/financeRules.ts` + tabela-verdade
- [x] Fase 1 `totals.ts` e `paidNet` delegando
- [x] Fase 2 `financialSeries` (`monthBuckets`/`walkCashSeries`/`anchorMonth`)
- [x] Fase 2 `installments.ts` por `parcelaQuitada`
- [x] Fase 2 `dre.ts` e `reportSections.ts` no contrato
- [x] Fase 3 telas sem cálculo inline (+ exceção do extrato documentada)
- [x] Fase 4 `backend/app/domain/lancamentos.py` (fluxo único) + 4 furos fechados
- [x] Fase 4 (Furo 1 completo) `antecipar` + `cancelar`/`editar` parcelas como ação de domínio
- [x] Fase 4 categorização no fluxo (mesma função) + construtor canônico + `categorySource` de sistema
- [x] Fase 4-c decisão de categoria na origem (`manual`/`system`) + `system` não sobrescrevível
- [x] Fase 4-c "categorização permanente" também na CRIAÇÃO (ver `docs/plano-correcao-categorizacao.md`)
- [x] Fase 5 `backend/app/domain/finance_rules.py` + `dashboard_summary` por mês + paridade Node↔Python
- [x] Fase 6 invariantes + trava anti-regressão + docs
- [x] `npm run test:backend` e `npm run verify` verdes; `alembic check` sem drift

---

## §9 — Riscos

| Risco | Mitigação |
|---|---|
| Mudar totais já exibidos | Tabela-verdade + invariantes **antes** de migrar as telas |
| Divergir front × back | Vetores Node↔Python na mesma fase |
| Cálculo inline voltar | Trava estática na Fase 6 |
| Antecipar/cancelar parcela quebrar a fatura | Ação de domínio explícita, com teste, na Fase 4 |
| Seed inflar saldo | seed passa pelo fluxo (Fase 4) |
| "Previsto" virar realizado | M5 fixo |
| Período (mês) divergir | `dashboard_summary` com `month` explícito |

### Decisão pendente (resolver na Fase 4)

**Como a parcela fica "quitada"?**
- **(A) Pelo pagamento da fatura** — recomendado e coerente com o D1=A: a parcela do ciclo é
  quitada quando o `CardStatementPayment` do ciclo existe.
- **(B) Por ação explícita do usuário** — "antecipar" quita a parcela independentemente do ciclo
  (mantém a tela atual, mas cria um estado de parcela quitada sem fatura paga).

Enquanto não decidido, a Fase 4 fica bloqueada nesse ponto (as demais fases não dependem dele).

---

## §10 — Referências cruzadas

- `docs/plano-unificacao-importacao.md` — a tétrade (coleta/molde/fluxo/cálculos), §4.2–4.4
  (o inventário de **regras** e **cálculos**) e a Fase 3 (cálculos de fonte única). **Este
  documento a estende.**
- `docs/plano-fatura-cartao.md` — D1=A (semântica do `status`), §11 (cartão nos totais) e §12
  (paridade). **Precedente para o contrato de cartão.**
- `docs/plano-dicionario-categorias.md` — o dicionário `categoryKeywords` (a categorização que o
  fluxo aplica).
- `docs/frontend.md` — inventário de serviços/telas (atualizar na Fase 6).
- `docs/operacao.md` — documentar o contrato de classificação (Fase 6).

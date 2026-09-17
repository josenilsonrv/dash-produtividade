# Plano — Fase 4-c: decisão de categoria na origem (coleta → fluxo → categorização)

> **Documento de execução.** Corrige 2 quebras encontradas na auditoria de ponta a ponta da tétrade
> (coleta → molde → fluxo → cálculos), na fronteira **coleta → fluxo → categorização**. Estende a
> Fase 4 do `docs/plano-calculos-fonte-unica.md` (M9 / FURO 4). Leia o **§0** antes de começar.

## §0 — Como usar

1. Leia **§2 (decisões)** e **§3 (contrato)** — são regras que não se rediscutem.
2. Execute **uma fase por vez** (§4 → §6). Não avance com teste vermelho.
3. Ao terminar cada fase, rode **§7** e marque o checklist do **§8**.
4. **NÃO mexa no molde** (`ingest.normalizar`): a checagem "já decidido?" é DECISÃO e vive no fluxo,
   nunca no molde (M2a).
5. Sem migração de schema (M8): usa apenas colunas/tabelas existentes (`categorySource`, `categoryRules`).

## §1 — Diagnóstico (evidência no código)

**QUEBRA 1 (grave) — a decisão de categoria não é declarada na origem (frontend).**
`lancamentos.criar` só preserva a categoria quando `categoryId` **E** `categorySource` estão
preenchidos. As coletas internas do frontend mandam `categoryId` **sem** `categorySource`, então a
cadeia roda e **reclassifica**: `src/lib/transactionForm.ts` (`formToTransaction`),
`src/lib/inventoryFlow.ts` (`lancamentoDoMovimento`), `src/lib/payrollFlow.ts`
(`lancamentoDaFolha`), `src/pages/ProfitDistributionPage.tsx`, `src/pages/ReceivablesPage.tsx`.
Consequências: a categoria escolhida à mão pode ser trocada por `rule`/`keyword` (contraria
`manual > rule`) e a categoria de **sistema** (Estoque/Folha/Lucros) deixa de ser intocável.

**QUEBRA 2 (grave) — `system` não é protegido onde `manual` já é.**
`backend/app/routers/category_rules.py` (reaplicação retroativa),
`backend/app/routers/maintenance.py` ("Reprocessar lançamentos") e `src/lib/restore.ts`.
Como `system` é valor novo, criar uma regra ou reprocessar pode reclassificar folha/estoque/lucros.

**Por que os testes não pegaram:** não existe teste de "a categoria do lançamento criado pela tela
não é reclassificada" nem de "categoria de sistema é intocável".

**Já consistente (NÃO quebrar):** o molde já preserva `originalDescription` e cria o fator `unknown`;
`lancamentos.criar` monta o mesmo fator (`_com_contraparte`) e faz `setdefault` do nome original;
MP/OF entregam `category_source` explícito; a recorrência marca `rule`; a prévia de importação manda
`manual` no override; `categorization.categorizar` preserva qualquer decisão já tomada (passo 0).

## §2 — Decisões já tomadas (não rediscutir)

| # | Decisão |
|---|---|
| **D1** | A categoria é decidida **na origem** e declarada em `categorySource`: `manual` ou `system`. Quem já decidiu **nunca** é reclassificado. |
| **D2** | A checagem "já decidido?" vive no **fluxo** (backend `lancamentos.criar` e frontend `AppContext.addTransaction`), **nunca** no molde. |
| **D3** | `categoryId` preenchido **sem** `categorySource` = decisão já tomada → rotular `manual` e **não** categorizar. |
| **D4** | `system` é **não sobrescritível** em toda parte (regra retroativa, reprocessamento e **Restaurar**). `manual` continua restaurável — o "Restaurar" é justamente o desfazer explícito da escolha manual. |
| **D5** | O formulário manual continua **exigindo** categoria. **Fora de escopo**: opção "Automática". |
| **D6** | **NOVO:** "Categorização permanente" passa a existir **também na CRIAÇÃO**, não só na edição. |
| **D7** | Sem migração (M8). Sem mudança no molde. Sem mudança nos cálculos. |

## §4 — Fase 1: declarar a decisão na origem (frontend)

- `src/lib/transactionForm.ts` (`formToTransaction`): `categorySource: existing ? existing.categorySource : 'manual'`.
- `src/lib/inventoryFlow.ts` (`lancamentoDoMovimento`): `categorySource: 'system'`.
- `src/lib/payrollFlow.ts` (`lancamentoDaFolha`): `categorySource: 'system'`.
- `src/pages/ProfitDistributionPage.tsx` e `src/pages/ReceivablesPage.tsx`: `categorySource: 'system'`.

**Validação:** `npx tsc --noEmit` + `npm run test:frontend`.

## §5 — Fase 2: travas nos dois caminhos de escrita

- **Backend** — `backend/app/domain/lancamentos.py` (`criar`): `if not categoryId: categorizar(...)`
  / `elif not categorySource: bruto["categorySource"] = "manual"`.
- **Frontend** — `src/context/AppContext.tsx` (`addTransaction`): fallback `categorySource: 'manual'`
  quando `categoryId` presente e sem source (o fluxo de sistema declara `'system'` e vence o fallback).

**Validação:** `npm run test:backend` + `npx tsc --noEmit`.

## §6 — Fase 3: proteger `system`, e "permanente" na criação

**3.1 Proteção (D4)**
- backend: `decisao_nao_sobrescrivivel(categorySource)` em `backend/app/domain/categorization.py`
  (`manual`/`system`); usar em `routers/category_rules.py` e `routers/maintenance.py`.
- frontend: `categoriaNaoSobrescrivivel(categorySource)` em `src/lib/transactionSource.ts` (usada no
  `restore.ts`: decisão de **sistema** nunca é restaurada; `manual` continua sendo, por definição).

**3.2 "Permanente" na criação (D6)** — `src/components/forms/TransactionFormModal.tsx`:
- `podeTornarPermanente` deixa de exigir `editing`;
- ao **criar** com o checkbox marcado: `addTransaction(...)` **e depois** `addCategoryRule(...)`;
- `kind` da regra criada na criação: `'unknown'` (fiel ao fator do digitado) com `pattern = descrição`;
- ~~manter o bloqueio de fator genérico ("Pix")~~ → **REVISTO**: a palavra da regra passou a ser
  **escolha do usuário** (palavra simples ou frase, teto de 120 caracteres), com **aviso** de
  rótulo de meio de pagamento e **prévia de alcance** em vez de bloqueio. Ver §9 de
  `docs/operacao.md` ("A palavra da regra") e `LIMITE_DA_CHAVE`/`alcanceDaRegra`.

**Validação:** `npm run test:backend` + `npm run verify`.

## §7 — Comandos de validação

```powershell
npm run test:backend
npm run verify
npx tsc --noEmit
backend\.venv\Scripts\python.exe -m alembic -c backend/alembic.ini check   # sem drift (M8)
```

## §8 — Checklist

- [x] Fase 1 decisão declarada nas 5 origens internas
- [x] Fase 2 trava no fluxo backend + fallback no `addTransaction`
- [x] Fase 3.1 `system` protegido (category_rules, maintenance, restore) + helpers
- [x] Fase 3.2 "permanente" na criação
- [x] Testes por coleta provando que a categoria **não** é reclassificada
- [x] Teste da trava: `categoryId` sem `categorySource` ⇒ `manual` e não categoriza
- [x] Teste da relação molde ⇄ manual: a MESMA regra casa os dois nomes (`unknown`)
- [x] Teste: importado sem decisão **continua** sendo categorizado pela cadeia
- [x] Docs (`docs/operacao.md`, `docs/frontend.md`) + checklist do plano anterior
- [x] `npm run test:backend` e `npm run verify` verdes; `alembic check` sem drift

## §9 — O que NÃO fazer

- NÃO mover a checagem "já decidido?" para o molde (`normalizar`) nem alterar o molde.
- NÃO adicionar a opção "Automática" no Select (fora de escopo).
- NÃO criar coluna nova nem migração (M8).
- NÃO remover a proteção de `manual` (só **incluir** `system`).
- NÃO tocar em `originalDescription` (§53) nem no fator de contraparte (FATO, §50).

## §10 — Riscos e mitigação

| Risco | Mitigação |
|---|---|
| Regra retroativa deixar de reclassificar o que reclassificava | É o comportamento correto (D4); histórico antigo com `categorySource` vazio segue reaplicável — limite conhecido |
| Regra criada na criação não casar depois | Teste: novo lançamento com o mesmo nome passa a usar a categoria da regra |
| Duplicar regra (criação + edição) | Regra idempotente por `pattern`/`counterpartyId` no backend; testar a edição depois da criação |
| Quebrar o casamento molde ⇄ manual | Teste com o mesmo nome pelos dois caminhos (fator `unknown`) — o molde não muda |

## §11 — Fase 4-d: "assumido" com o mesmo critério nos dois caminhos

**Decisão:** `userEdited` verdadeiro = o usuário **assumiu** o lançamento (título/categoria/tags/
notas...) → **nunca** é reclassificado. `False` (inclusive o histórico antigo, porque a coluna é
`NOT NULL` com `server_default false`) = nunca assumido → **elegível**.

- `category_rules._reaplicar`: guarda `userEdited` **depois** do casamento da regra (para contar só
  quem a regra alcançaria) e devolve `(applied, ignored)`; `create_rule` inclui `ignored`.
- `maintenance._recategorizar`: sai o filtro `userEdited IS FALSE` da consulta, entra o mesmo teste
  em Python (critério único) + contagem de `ignorados`; o endpoint devolve `ignorados`.
- Frontend: `CategoryRuleResult.ignored` + mensagem "N reclassificado(s) · M ignorado(s) porque você
  já editou" nos dois toasts do modal (criação e edição).
- **Reclassificar o antigo é escolha do usuário:** "aplicar aos anteriores" (checkbox) ou o botão
  Reprocessar (com prévia).

- [x] Fase 4-d critério único de "assumido" (regra retroativa + reprocessamento) + mensagem de ignorados

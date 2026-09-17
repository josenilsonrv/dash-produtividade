# Prompt P2 — Correção dos gráficos por categoria (roscas e composições)

> **Documento de execução.** As âncoras do código foram **verificadas** na data da escrita. Se as
> linhas não baterem, procure pelo **NOME** da função/componente. Complementa
> `docs/prompt-p1-correcao-motor-calculos.md` (o motor) — aqui o alvo é a **apresentação por categoria**.
>
> **Regra de ouro:** "composição por categoria" tem **um** dono — `categoryBreakdown`
> (`src/lib/reportSections.ts`) — e a **cor** da categoria tem **um** dono — `Category.color`. Nenhuma
> tela recalcula nem inventa cor.

---

## §0 — Como usar

1. Leia **§3 (decisões)** e **§4 (contrato)**.
2. Execute **uma fase por vez, na ordem**. Não avance com teste vermelho.
3. **F3 muda números exibidos** (para menos) — é intencional; leia o §3 antes de estranhar.
4. Rode **§7** ao fim de cada fase e marque o **§8**.
5. Os gráficos de **série** (Receita×Despesa, Saldo, Acumulado, Projeção) **não** são tocados: eles
   não segmentam por categoria e já seguem `financeRules`.

---

## §1 — Objetivo

Fazer com que **todas** as representações por categoria (roscas e listas) contem **o mesmo número**,
usem **a cor da própria categoria** e **fechem** com os cards/totais da mesma tela.

---

## §2 — Diagnóstico (âncoras verificadas)

### A — As roscas ignoram a cor da categoria (MÉDIA)

- `src/components/charts/FinancialDonutChart.tsx`: o tipo `DonutDatum` **já aceita** `color` (L6‑11),
  mas o componente cai em `item.color ?? DONUT_COLORS[index % ...]` (L64 e L88).
- **Quem consome hoje não passa cor**: `DashboardPage.tsx` L257‑260 e `ReportExpandedPanel.tsx`
  (`CategoriesPanel`, donut montado em L216) enviam só `{ name, value }`.
- Resultado: a cor da fatia é a **posição**, não a categoria. A mesma categoria troca de cor entre
  telas e entre meses — enquanto as **listas** usam a cor real
  (`RevenuesPage.tsx` L243, `BudgetPage.tsx` L197, `CategoryManagerModal.tsx` L63).
- A cor existe no dado: `Category.color` (`backend/app/models.py` L115, default `#6366f1`).

### B — A rosca do Dashboard é calculada na mão e perde valores (ALTA)

- `src/pages/DashboardPage.tsx`, `expenseByCategory` (L69‑78):
  ```ts
  const map: Record<string, number> = {};
  monthTransactions.filter(contaComoDespesa).forEach(t => {
    const cat = categories.find(c => c.id === t.categoryId);
    if (cat) map[cat.name] = (map[cat.name] || 0) + t.amount;   // agrupa por NOME e DESCARTA o resto
  });
  ```
- Dois defeitos: (1) agrupa por **nome** (duas categorias homônimas viram uma); (2) `if (cat)`
  **descarta** o lançamento quando a categoria não é encontrada → a soma das fatias fica **menor**
  que o card "Despesas".
- O dono (`categoryBreakdown`) faz certo: agrupa por **id** e rotula **"Sem categoria"** (L118‑131).

### C — "Receitas por categoria" conta dinheiro cancelado (ALTA)

- `src/pages/RevenuesPage.tsx`: `income` (L43‑46) filtra só por `type === 'income'` — **sem status**;
  `byCategory` (L58‑64) divide **todo** o `monthIncome`.
- Na mesma tela, os cards usam `statusBreakdown` (L53), que **exclui** cancelado. Logo o quadro
  "Receitas por categoria" soma mais que os próprios cards da tela.
- O painel de Relatórios usa `categoryBreakdown(scoped, 'income', ...)` (`ReportExpandedPanel.tsx`
  L127), que segue o contrato (`contaComoReceita` = **só pago**) — os dois dão **números diferentes**
  para a mesma ideia.

### D — A rosca corta em 8 e não diz (MÉDIA)

- `FinancialDonutChart.tsx` L41: `data.filter(d => d.value > 0).slice(0, legendLimit)` — **padrão 8**.
- As categorias além da 8ª **desaparecem** da rosca e da legenda (sem "Outros"). Fica incoerente com
  a lista "Todas as categorias" logo abaixo (`ReportExpandedPanel.tsx` L231‑235), que as mostra.

### E — "Previsto" e "Fixas × Variáveis" misturam bases (MÉDIA)

- `src/components/reports/ReportExpandedPanel.tsx`:
  - `IncomePanel` L135 e `ExpensePanel` L178 usam `status.expected` (`statusBreakdown` = paid+pending+
    overdue, **inclui cartão**) rotulado como **"previsto"** — mas o Dashboard usa `ePrevisto`
    (**exclui cartão**). Mesma palavra, números diferentes.
  - `ExpensePanel` L171: `fixedShare = fixed / status.expected` — o numerador
    (`fixedExpensesTotal`, contrato: pago + cartão) e o denominador (`status.expected`, todos os
    status) têm **bases diferentes**; a barra "Fixas × Variáveis" não fecha com nenhum total exibido.

---

## §3 — Decisões (padrão definido; confirme ou troque antes da fase)

| # | Ponto | **DECISÃO (padrão)** | Se trocar, o que muda |
|---|---|---|---|
| 5 | Cor das fatias | **(5A)** usar **sempre** `Category.color`; `DONUT_COLORS` vira **só fallback** (categoria sem cor) | (5B) manter paleta posicional |
| 6 | Corte em 8 itens | **(6A)** agrupar o excedente em **"Outros"** (cor neutra `#64748b`), mantendo a soma = 100% | (6B) manter o corte atual (composição incompleta) |
| 7 | "Receitas por categoria" | **(7A)** usar `categoryBreakdown` (só **pago**) — **os números vão DIMINUIR** | (7B) manter todos os status e renomear o quadro para "Situação das receitas por categoria" |
| 7b | Escopo do Dashboard | **(7b)** a rosca do Dashboard passa a usar `categoryBreakdown` (agrupa por id, rotula "Sem categoria") | (7c) manter o cálculo inline |

> **Aviso de impacto (7A):** telas de receita com muitos lançamentos `pending`/`cancelled` mostrarão
> valores menores. É o **comportamento correto** pelo contrato (§4) — mas avise no release.
> **Legendas longas (6A):** com "Outros", a legenda passa a mostrar no máximo `legendLimit` itens +
> 1.

---

## §4 — Contrato

1. **Composição por categoria** sai **só** de `categoryBreakdown(transactions, type, categories)`
   (`src/lib/reportSections.ts`), que usa `contaComoReceita`/`contaComoDespesa` e rotula
   **"Sem categoria"** para id órfão.
2. **Cor por categoria** vem de `Category.color`. A paleta `DONUT_COLORS` é **fallback**.
3. **Totais por tipo** saem de `totalByType` (`src/lib/totals.ts`).
4. **"Previsto" é `ePrevisto`** (pendente/atrasado sem cartão) — nunca `statusBreakdown.expected`.
5. **Razão (share/percentual) usa a MESMA base do numerador e do denominador.**
6. **Tela não calcula**: nenhuma `pages/`/`components/` monta `Map`/`reduce` de categoria por conta
   própria.

---

## §5 — Fases

### F1 — Cor da categoria nas roscas (A)

**Arquivos:** `src/pages/DashboardPage.tsx`, `src/components/reports/ReportExpandedPanel.tsx`,
`src/pages/InvestmentsPage.tsx` (só se necessário — "Alocação" **não é** categoria; **não** tocar).

**O que muda:** quem monta o dado passa `color`; o componente já sabe usar.

- `ReportExpandedPanel.tsx` (`CategoriesPanel`, L211‑216): buscar a cor da categoria pelo id.
  Como `categoryBreakdown` devolve `id`, `name`, `value`, `count`, `share`, monte:
  ```ts
  const donut = useMemo(
    () => items.map((item) => ({
      name: item.name,
      value: item.value,
      color: categories.find((c) => c.id === item.id)?.color,
    })),
    [items, categories],
  );
  ```
- `DashboardPage.tsx`: idem após a F2 (a rosca passa a vir de `categoryBreakdown`, que traz `id`).

**Aceite:** a fatia de "Alimentação" tem **a mesma cor** no Dashboard, no painel de Relatórios e nas
listas (Revenues/Budget). Sem cor cadastrada → cai na paleta (sem quebrar).

---

### F2 — Rosca do Dashboard pela fonte única (B)

**Arquivo:** `src/pages/DashboardPage.tsx`.

**O que muda:** apagar `expenseByCategory` (L69‑78) e importar `categoryBreakdown` de
`src/lib/reportSections.ts`:

```ts
import { categoryBreakdown } from '../lib/reportSections.ts';

// Composicao por categoria: fonte UNICA (§3). Agrupa por id e rotula "Sem categoria" —
// antes o calculo inline agrupava por nome e DESCARTAVA categoria nao encontrada.
const expenseByCategory = useMemo(
  () => categoryBreakdown(monthTransactions, 'expense', categories)
    .map((item) => ({
      name: item.name,
      value: item.value,
      color: categories.find((c) => c.id === item.id)?.color,
    })),
  [monthTransactions, categories],
);
```

Remove também o import de `contaComoDespesa` **se** ele deixar de ser usado no arquivo (conferir —
`totalByType`/`monthTotals` já vêm de `totals.ts`).

**Aceite:** `Σ fatias === totalByType(monthTransactions, 'expense')` (inclusive com id órfão, que
agora vira "Sem categoria"). Teste na §6.

---

### F3 — "Receitas por categoria" pelo contrato (C · decisão 7A)

**Arquivo:** `src/pages/RevenuesPage.tsx`.

**O que muda:** trocar o `byCategory` inline (L58‑64) por `categoryBreakdown(monthIncome, 'income',
categories)`, mantendo o layout da lista (bolinha na cor da categoria):

```ts
const byCategory = useMemo(
  () => categoryBreakdown(monthIncome, 'income', categories),
  [monthIncome, categories],
);
```

Ajustar o `.map` do render (L240) para usar `item.id`/`item.name`/`item.value`/`item.share` e a cor
por id — o `BreakdownList` do painel de Relatórios já é o modelo (pode ser reusado se ficar mais
simples).

**Aceite:**
- o quadro **não** mostra mais lançamentos `cancelled`;
- `Σ itens === totalByType(monthIncome, 'income')`;
- bate com `status.paid` mostrado nos cards da própria página.

> Se a decisão for **(7B)**, **não** faça esta fase e apenas renomeie o quadro para deixar claro que
> é "situação" (todos os status) — mas registre em `docs/frontend.md`.

---

### F4 — "Outros" na rosca (D · decisão 6A)

**Arquivo:** `src/components/charts/FinancialDonutChart.tsx`.

**O que muda:** em vez de `slice(0, legendLimit)` (L41), agrupar o excedente:

```ts
const positives = data.filter((d) => d.value > 0);
const visible = positives.slice(0, legendLimit);
const rest = positives.slice(legendLimit);
const shown = rest.length === 0
  ? visible
  : [...visible, {
      name: 'Outros',
      value: rest.reduce((sum, d) => sum + d.value, 0),
      color: '#64748b',
    }];
```

Use `shown` no `<Pie>`, nas `<Cell>` e na legenda.

**Aceite:**
- a soma das fatias exibidas é **igual** ao total dos dados de entrada (nada some);
- com ≤ `legendLimit` categorias, nenhum "Outros" aparece;
- a cor de "Outros" é sempre a neutra.

---

### F5 — "Previsto" e "Fixas × Variáveis" com a base certa (E)

**Arquivo:** `src/components/reports/ReportExpandedPanel.tsx`.

**Passo 1 — base do "Fixas × Variáveis".** Em `ExpensePanel` (L170‑171), usar a **mesma** base para
numerador e denominador. Base = total do tipo pelo contrato (`totalByType(scoped, 'expense')`):

```ts
const fixed = useMemo(() => fixedExpensesTotal(scoped), [scoped]);
const totalExpense = useMemo(() => totalByType(scoped, 'expense'), [scoped]);
const fixedShare = totalExpense > 0 ? (fixed / totalExpense) * 100 : 0;
```

**Passo 2 — a palavra "previsto".** O rótulo `… previsto` (L135/L178) usa `status.expected`. Trocar
para **"na situação"** (ou "em aberto + atrasado"), deixando `statusBreakdown` como visão de
SITUAÇÃO — alinhado à F5 do prompt do motor. Se o painel precisar de **previsto de caixa** de
verdade, use `expectedTotals(scoped)…` (mesma fonte do Dashboard), **não** `status.expected`.

**Aceite:**
- `fixedShare + (100 - fixedShare) === 100` e o numerador não passa do denominador;
- nenhuma ocorrência de "previsto" associada a `status.expected` na UI.

---

## §6 — Testes

| Teste | Arquivo | Cobre |
|---|---|---|
| `Σ fatias === totalByType(..., 'expense')` (com id órfão → "Sem categoria") | `src/lib/calculosConsistentes.test.ts` | B |
| `categoryBreakdown(..., 'income')` ignora `cancelled`/`pending` | `src/lib/reportSections.test.ts` (já cobre parte) | C |
| "Outros" mantém a soma e respeita `legendLimit` | **novo** `src/components/charts/FinancialDonutChart.test.ts` (usar `renderToString`, sem jsdom) | D |
| `fixedShare` com base única | `src/lib/reportSections.test.ts` (ou `dre.test.ts`) | E |
| cor da fatia = `Category.color` | `src/lib/calculosConsistentes.test.ts` (asserção sobre o dado montado, não sobre pixels) | A |

> Sem `@testing-library`/jsdom: teste de componente com `renderToString` e asserção no **HTML
> gerado** (o projeto já faz isso no smoke). Para lógica pura, prefira asserir o **array** montado.

---

## §7 — Comandos de validação

```powershell
npm run test:frontend
npm run smoke      # SSR das telas (imprime ALL PAGES OK)
npm run verify     # frontend + smoke + build
```

---

## §8 — Checklist

- [x] F1 cor da categoria nas roscas (Dashboard + Relatórios)
- [x] F2 rosca do Dashboard por `categoryBreakdown` (sem cálculo inline)
- [x] F3 "Receitas por categoria" pelo contrato (7A) — números menores e corretos
- [x] F4 "Outros" no `FinancialDonutChart` (soma preservada)
- [x] F5 `fixedShare` com base única + remoção de "previsto" sobre `status.expected`
- [x] testes da §6 verdes
- [x] `npm run verify` verde (frontend + smoke + build)

> **Executado em 17/09/2026.** `npm run verify`: **44 arquivos / 340 testes** verdes,
> `ALL PAGES OK` no smoke e build OK. A cor passou a ter dono único (`Category.color`, escolhida em
> Configurações → Categoria → Cor) e a prevalece em todas as telas quando trocada; o que não cabe na
> legenda vira **"Outros"** (soma preservada). Ajuste de apoio: o seletor de cor da categoria tinha
> `#3b82f6` **duplicado** e não oferecia o indigo `#6366f1` — corrigido.
>
> **Achado da auditoria (fora das fases A–E):** `CostCentersPage` somava os custos à mão — contava
> **cancelado** e **previsto sem cartão** e agrupava a categoria por **nome**. Passou a usar
> `costCenterStructure` (novo dono em `reportSections.ts`), pelo contrato e agrupando por **id**,
> com teste em `reportSections.test.ts`. **Os valores dessa tela diminuem** onde havia lançamento
> cancelado/previsto.

---

## §9 — Riscos

| Risco | Mitigação |
|---|---|
| (7A) números caírem e parecer regressão | Documentar no release; o card e o quadro passam a fechar entre si |
| Cores idênticas/ilegíveis entre categorias | A cor é a mesma da lista (consistência ganha); sem cor → paleta |
| "Outros" competir visualmente com categorias | Cor neutra fixa; sempre o último item |
| Reusar `BreakdownList` mudar o layout de Receitas | Se preferir, só ajuste o `.map` atual — o aceite é de número, não de pixel |

<!-- FIM -->



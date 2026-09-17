# Prompt P1 — Correção do motor de cálculos (incoerências do §3)

> **Documento de execução.** Não descreve algo já feito: descreve o que fazer. As âncoras do código
> foram **verificadas** na data da escrita. Se as linhas não baterem, procure pelo **NOME** da
> função/classe. Estende `docs/plano-calculos-fonte-unica.md` (que já unificou a classificação) —
> aqui se fecham as **incoerências residuais** encontradas na auditoria.
>
> **Regra de ouro:** não existe segunda definição de "o que é despesa/receita/caixa". Tudo sai de
> `src/lib/financeRules.ts` ⇄ `backend/app/domain/finance_rules.py`. Nenhuma tela soma por conta
> própria.

---

## §0 — Como usar

1. Leia **§3 (decisões)** e **§4 (contrato)** — são as regras que não se rediscutem.
2. Execute **uma fase por vez, na ordem** (§5). Não avance com teste vermelho.
3. Ao terminar cada fase, rode **§7 (comandos de validação)** e marque o **§8 (checklist)**.
4. Ordem de valor: **F1** (Fase do `divergence.py`) e **F2** (Dashboard) primeiro — são as que
   corrigem números errados mostrados ao usuário.
5. A **F3** muda um teste existente de propósito (`test_api_domain.py`); leia o comentário de lá.
6. As fases **F5** e **F6** são de **documentação + teste de fixação** (comportamento mantido de
   propósito). Não "corrija" o que elas mandam preservar.

---

## §1 — Objetivo

Eliminar 5 incoerências em que o sistema responde de formas diferentes para a mesma pergunta
financeira. Em todas elas o **dono do cálculo já existe** — o que falta é usá-lo (ou parar de
recalcular por fora).

---

## §2 — Diagnóstico (âncoras verificadas)

### C1 — `divergence.py` não ignora cartão (ALTA)

- `backend/app/domain/divergence.py`, função `_efeito_no_saldo` (L25‑41): o docstring diz
  *"mesma regra de `apply_effect`"*, mas **falta a trava de `cardId`**.
- A regra correta está em três lugares e nenhum deles foi seguido aqui:
  - `backend/app/domain/balances.py::apply_effect` (L47‑48) — `if transaction.get("cardId"): return`;
  - `backend/app/domain/balances.py::saldo_das_movimentacoes` (L98‑99) — `if linha.cardId: continue`;
  - `backend/app/domain/finance_rules.py::efeito_no_caixa` e `src/lib/financeRules.ts::efeitoNoCaixa`.
- Comprovação (executada na auditoria):
  ```
  divergence._efeito_no_saldo   = -100.0   # compra de cartão PAGA, com accountId
  finance_rules.efeito_no_caixa =    0.0   # regra correta (§D2)
  ```
- Efeito: **falso alarme de divergência** no diagnóstico §51 para qualquer lançamento de cartão que
  carregue `accountId`. Isso é alcançável: `Category`/`Transaction` permitem `accountId` + `cardId`
  juntos e o formulário manual **exige** `accountId` mesmo no cartão
  (`src/lib/transactionForm.ts::validateTransactionForm` L85 e `formToTransaction` L109‑111).
- Cobertura: `backend/tests/test_divergence.py` **não tem nenhum caso de cartão**.

### C2 — Dashboard "Contas a pagar" conta o cartão duas vezes (ALTA)

- `src/pages/DashboardPage.tsx`, `payableTotal` (L186‑191): soma inline
  `filter(t.type === 'expense' && (t.status === 'pending' || t.status === 'overdue'))` — **sem
  excluir cartão** e **sem filtro de período** (all-time).
- O mesmo valor aparece em **"Faturas Abertas"** (`cardSpending`, L105‑110, renderizado em L282)
  via `currentStatementForCard` → **dupla contagem no mesmo Dashboard**.
- Contradiz o contrato: `src/lib/financialSeries.ts::expectedTotals` + `financeRules.ePrevisto`
  (previsto = pendente/atrasado **sem cartão**; o previsto de caixa é a futura FATURA).
- Por que a trava não pega: `src/lib/travaCalculos.test.ts` (L12) só procura `'paid'|'cancelled'`.

### C3 — `dashboard_summary.pending` com outra definição (MÉDIA)

- `backend/app/routers/admin.py::dashboard_summary` (L925‑930): conta
  `Transaction.status == "pending"` — inclui **cartão**, ignora **`overdue`**.
- O contrato `backend/app/domain/finance_rules.py::e_previsto` (L51‑54) exclui cartão e
  transferência e **inclui** `overdue`. Além disso, `e_previsto` / `is_expected` **não são usados
  em nenhum lugar do backend** (só no teste de paridade) — não há paridade real de "previsto".
- O teste atual cristaliza o comportamento divergente: `backend/tests/test_api_domain.py` L390
  assere `summary["pending"] == 1` para uma compra de cartão pendente.

### C4 — `statusBreakdown` é uma terceira definição de "situação" (BAIXA)

- `src/lib/reportSections.ts::statusBreakdown` (L67‑79) soma por `status` literal e
  `expected = paid + pending + overdue` — inclui compra de cartão pendente.
- Está **documentado** como "visão de SITUAÇÃO/PREVISTO do painel" (não como total do contrato), e é
  consumido por `RevenuesPage` e pelos painéis de Relatórios. Manter, mas **nomear/documentar** para
  ninguém confundir com o total.

### C5 — Pagamento de fatura não aparece no fluxo (OBSERVAÇÃO)

- `backend/app/routers/statements.py::pay_statement` (L21‑91) debita a conta **sem criar
  `Transaction`** — correto, evita contar 2× (§D2).
- Como `src/lib/financialSeries.ts::walkCashSeries` (L301‑346) e `monthBuckets` derivam o caixa
  **só de transações**, o pagamento da fatura nunca aparece como `outflow`; ele entra embutido no
  "saldo inicial". O gráfico fecha com `sum(accounts.balance)` **por construção**.

---

## §3 — Decisões (padrão definido; confirme ou troque antes da fase)

| # | Ponto | **DECISÃO (padrão)** | Se trocar, o que muda |
|---|---|---|---|
| 1 | `dashboard_summary.pending` | **(1B)** continua **contagem**, mas alinhada: `pending` + `overdue`, **sem cartão** e **sem transfer** (usa `e_previsto`) | (1A) virar valor em R$; (1C) remover o campo → apaga também o teste |
| 2 | Card "Contas a pagar" | **(2B)** **all-time**, mas **sem cartão** (usa `expectedTotals` com mês opcional) | (2A) passa a ser do mês selecionado; (2C) remove o card |
| 3 | Pagamento de fatura no fluxo | **(3A)** é **decisão de produto**: manter e **documentar** + teste que fixa o comportamento | (3B) grava transação de saída; (3C) mostra derivado no gráfico |
| 4 | `statusBreakdown` | **(4A)** **manter** como visão de situação; renomear rótulo/doc para "situação" e deixar claro que não é o total do contrato | (4B) alinhar ao contrato → perde a quebra por status |

> **Bloqueio:** se a decisão 3 virar (3B) ou (3C), a F6 deixa de ser só documentação e vira
> mudança de dados/gráfico — nesse caso **pare e reabra** este documento antes de executar.

---

## §4 — Contrato (não rediscutir)

1. **Uma definição por conceito**, sempre em `financeRules` (TS) ⇄ `finance_rules` (Python):
   `contaComoReceita`, `contaComoDespesa`, `efeitoNoCaixa`, `ePrevisto`, `estaNaFatura`,
   `mesDeCompetencia`, `parcelaQuitada`.
2. **Cartão nunca move a conta** (§D2): `efeitoNoCaixa` devolve `0` quando `cardId` existe.
   Qualquer espelho de "efeito no saldo" **tem** de repetir essa trava.
3. **Previsto é de CAIXA**: pendente/atrasado **sem** cartão e **sem** transferência. Compra de
   cartão pendente **não** é previsto — o previsto é a futura fatura.
4. **Tela não calcula**: nenhuma `pages/` ou `components/` soma `amount` com filtro de status
   literal. Cálculo tem dono em `src/lib/`.
5. **Paridade TS ⇄ Python**: mudar um lado exige mudar o outro **na mesma fase**, com vetor de
   teste.

---

## §5 — Fases

### F1 — Fechar a trava do cartão no diagnóstico de divergência (C1)

**Arquivo:** `backend/app/domain/divergence.py` (função `_efeito_no_saldo`, L25‑41).

**O que muda:** logo após a checagem de `status`, devolver `0.0` quando o lançamento tem `cardId`:

```python
def _efeito_no_saldo(transaction: Transaction, account_id: str) -> float:
    """Quanto um lancamento pago move o saldo DESTA conta (mesma regra de `apply_effect`)."""
    if transaction.status != "paid":
        return 0.0
    # §D2: compra de CARTAO nao move a conta — o dinheiro sai no pagamento da fatura.
    # Sem esta trava o diagnostico acusava divergencia FALSA em conta com cartao.
    if transaction.cardId:
        return 0.0
    ...
```

**Teste novo** em `backend/tests/test_divergence.py`:
`test_compra_no_cartao_nao_move_a_conta`

- cria conta com `balanceSource="institution"` e ancora em `1000`;
- lança compra de cartão **paga**, com `accountId = "acc1"` **e** `cardId = "card1"` (o cenário que
  hoje devolve `-100`);
- assere `movimentos_apos_a_ancora(db, conta) == 0.0`, `saldo_esperado(db, conta) == 1000.0` e
  `conciliar(db, conta, 1000, ...) == 0.0` com `fecha(...) is True`.

**Aceite:** o teste **falha sem** a linha nova e passa com ela.

---

### F2 — "Contas a pagar" pelo contrato (C2)

**Arquivos:** `src/lib/financialSeries.ts` e `src/pages/DashboardPage.tsx`.

**Passo 1 (fonte única).** Tornar o mês **opcional** em `expectedTotals` (o Dashboard já importa
essa função — não quebra ninguém):

```ts
export function expectedTotals(
  transactions: Transaction[],
  month?: string,
): { income: number; expense: number; net: number } {
  const expected = transactions.filter((t) => (!month || t.date.startsWith(month)) && ePrevisto(t));
  ...
}
```

**Passo 2 (Dashboard).** Apagar o cálculo inline `payableTotal` (L186‑191) e usar a fonte única:

```ts
// "Contas a pagar" (Empresa): previsto de CAIXA all-time, pela mesma regra do grafico.
// Compra no cartao NAO entra aqui — ela aparece em "Faturas Abertas" (a fatura e o previsto).
const payableTotal = useMemo(() => expectedTotals(transactions).expense, [transactions]);
```

**Passo 3.** Ajustar o comentário da seção de "Previstos" (L121‑128) para registrar que
"Contas a pagar" usa `ePrevisto` e **não** inclui cartão.

**Aceite:**
- não existe mais `filter(...).reduce(...)` inline para `payableTotal`;
- compra de cartão pendente aparece **só** em "Faturas Abertas";
- despesa pendente sem cartão aparece **só** em "Contas a pagar".

---

### F3 — `dashboard_summary.pending` alinhado ao contrato (C3)

**Arquivos:** `backend/app/routers/admin.py` e `backend/tests/test_api_domain.py`.

**O que muda:** parar de contar por `Transaction.status == "pending"` no banco e contar pelo
contrato sobre as linhas já carregadas no resumo:

```python
from .domain.finance_rules import e_previsto  # import no topo do modulo

# "Pendente" pelo CONTRATO (§M5/§3): previsto de CAIXA = pendente/atrasado SEM cartao e SEM
# transferencia. Antes contava qualquer `status == "pending"` (incluia cartao e ignorava atrasado),
# divergindo do frontend.
pending = sum(1 for t in transactions if e_previsto(t))
```

Remover o bloco `pending_query` (L925‑930). **Mantém** a semântica de período: `transactions` já
vem filtrado por `month` quando o parâmetro é informado.

**Teste:** em `test_dashboard_summary`:
- a compra de cartão pendente do cenário atual passa a **não** contar → `pending == 0`, com
  comentário explicando que cartão não é previsto de caixa;
- acrescentar uma despesa `pending` **sem cartão** e asserir `pending == 1` (cobre os dois sentidos).

---

### F4 — A trava anti-regressão passa a ver `pending`/`overdue` (C2/C4)

**Arquivo:** `src/lib/travaCalculos.test.ts` (constante `PROIBIDO`, L12).

```ts
const PROIBIDO = /status\s*[!=]=+\s*'(paid|pending|overdue|cancelled)'/;
```

**Aceite:** rodar a trava **antes** da F2 deve acusá-la (a linha de `payableTotal` usa `'pending'`);
depois da F2, verde. Registre no comentário do teste que a janela de 3 linhas continua valendo (o
`filter` vem 1‑2 linhas antes do `reduce`).

---

### F5 — `statusBreakdown` deixa de se confundir com o total (C4 · decisão 4A)

**Arquivos:** `src/lib/reportSections.ts` e `src/components/reports/ReportExpandedPanel.tsx`.

**Sem alterar número** — só clareza:

- docstring de `statusBreakdown`: *"É a visão de SITUAÇÃO do painel. O total do tipo pelo CONTRATO
  (§3) é `contaComoReceita`/`contaComoDespesa`; o `expected` daqui **inclui** compra de cartão
  pendente e **não** é o previsto de caixa (`ePrevisto`)."*
- renomear o rótulo **"previsto"** onde a base é `status.expected`: `IncomePanel` (L135) e
  `ExpensePanel` (L178) → **"na situação"** (ou "em aberto + atrasado").

**Aceite:** a palavra "previsto" não aparece mais associada a `statusBreakdown` na UI.

---

### F6 — Pagamento de fatura: fixar e documentar (C5 · decisão 3A)

**Nenhuma mudança de dado.**

1. **Teste de fixação** em `backend/tests/test_invariantes.py`:
   `test_pagamento_de_fatura_nao_cria_lancamento` — paga um ciclo (`POST /api/statements/pay`) e
   assere: (a) `GET /api/transactions` **não** ganhou linha; (b) a conta caiu pelo valor em aberto;
   (c) existe **um** `CardStatementPayment`. É o contrato de "não contar 2×" escrito em teste.
2. **Documentação**: `backend/README.md` (faturas) e `docs/operacao.md` — registrar que o pagamento
   da fatura é **caixa real** debitado na conta, mas **não** é lançamento; portanto os gráficos
   derivados de transações mostram a fatura como queda do saldo de abertura, nunca como `outflow`
   datado.
3. **Se** a decisão 3 virar **(3C)**: derivar, em `walkCashSeries`/`monthBuckets`, um `outflow` no
   dia do `paidAt` de cada `CardStatementPayment` (sem gravar nada). **Reabra este documento antes.**

---

## §6 — Testes (resumo do que fica coberto)

| Teste | Arquivo | Cobre |
|---|---|---|
| `test_compra_no_cartao_nao_move_a_conta` | `backend/tests/test_divergence.py` | C1 |
| `test_pagamento_de_fatura_nao_cria_lancamento` | `backend/tests/test_invariantes.py` | C5 |
| `test_dashboard_summary` (ajustado) | `backend/tests/test_api_domain.py` | C3 |
| trava ampliada (`paid|pending|overdue|cancelled`) | `src/lib/travaCalculos.test.ts` | C2/C4 |
| **novo** teste de Dashboard: cartão pendente só em "Faturas Abertas" | `src/lib/calculosConsistentes.test.ts` (ou novo arquivo `src/lib/dashboardPrevisto.test.ts`) | C2 |

> O teste do Dashboard deve montar o caso com **cartão pendente + despesa pendente sem cartão** e
> provar que `expectedTotals(transactions).expense` só soma a segunda — é o mesmo vetor do C2.

---

## §7 — Comandos de validação

```powershell
npm run test:frontend                 # vitest (trava + testes de lib)
npm run test:backend                  # pytest do backend
npm run verify                        # frontend + smoke + build
backend\.venv\Scripts\python.exe -m alembic -c backend/alembic.ini check   # sem drift (nao ha migracao aqui)
```

---

## §8 — Checklist

- [x] F1 `divergence.py::_efeito_no_saldo` ignora `cardId` + teste de cartão
- [x] F2 `expectedTotals(month?)` + Dashboard sem cálculo inline de `payableTotal`
- [x] F3 `dashboard_summary.pending` por `e_previsto` + teste ajustado
- [x] F4 trava com todos os status literais
- [x] F5 rótulos de `statusBreakdown` sem a palavra "previsto"
- [x] F6 teste de fixação + docs do pagamento de fatura
- [x] `npm run test:frontend` e `npm run test:backend` verdes
- [x] `npm run verify` verde; `alembic check` sem drift

---

## §9 — Riscos

| Risco | Mitigação |
|---|---|
| Mudar `expectedTotals` quebrar consumidores | Mês **opcional**; consumidores atuais passam `month` e nada muda |
| `dashboard_summary.pending` quebrar um cliente que leia o campo | O frontend **não** consome esse campo hoje (só testes/README) — confirmar com busca antes |
| Trava ampliada acusar outras telas | Rodar a trava **antes** de tudo (F4) para medir o estrago; corrigir cada achado pelo dono |
| Decisão 3 trocada depois de implementada | O comportamento está fixado em teste; trocar exige teste novo + doc |

---

## §10 — Registro de execução (o que foi feito)

Decisões confirmadas na execução (diferem do padrão em dois pontos):

- **1A+** — o padrão era (1B) manter a **contagem**. Decidido: `pending` passa a ser o **VALOR em R$**
  do previsto de caixa, com **`pendingCount`** (a quantidade) e **`pendingItems`** (quais lançamentos
  entraram no cálculo).
- **2B** — card "Contas a pagar" **all-time**, **sem cartão**.
- **3A** — pagamento de fatura: comportamento mantido, documentado e fixado em teste.
- **4 (Forma 2)** — o padrão era só renomear o rótulo (4A). Decidido: o painel de Relatórios passa a
  mostrar os **números do contrato** (total do tipo e previsto de caixa) **e** a quebra de situação.

Mudanças:

- **F1** — `divergence.py::_efeito_no_saldo` ignora `cardId`; novo
  `test_divergence.py::test_compra_no_cartao_nao_move_a_conta`.
- **F2** — `financialSeries.expectedTotals(transactions, month?)` (mês **opcional**); card do topo do
  Dashboard usa a fonte única (`expectedTotals(transactions).expense`); novo
  `src/lib/dashboardPrevisto.test.ts`.
- **F3** — `admin.py::dashboard_summary` conta/valoriza o previsto por `e_previsto` (sem cartão, sem
  transferência, inclui `overdue`); `pending_query` removido; resposta ganha `pendingCount` e
  `pendingItems`; `test_dashboard_summary` ajustado (cartão fora, `overdue` dentro).
- **F4** — trava ampliada para `paid|pending|overdue|cancelled`. **Achado extra**: a soma de **contas
  a receber** no Dashboard não tinha dono (a trava pegou `r.status === 'overdue'`); foi movida para
  `src/lib/receivables.ts` (+ `receivables.test.ts`).
- **F5** — `statusBreakdown` documentado como visão de SITUAÇÃO; `IncomePanel`/`ExpensePanel` passam a
  exibir "Total de receitas/despesas" (contrato) e "Ainda a receber/pagar (em dinheiro)" (previsto de
  caixa), com a grade rotulada **"Situação"** — a palavra "previsto" saiu daqui.
- **F6** — `test_invariantes.py::test_pagamento_de_fatura_nao_cria_lancamento` + nota em
  `backend/README.md` e em `docs/operacao.md` §14.

<!-- FIM -->




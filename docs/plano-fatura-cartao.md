# Plano — Fatura de cartão: separar "situação da compra" de "quitação da fatura" (D1=A)

> **Documento de execução.** Contém o diagnóstico (F1..F4), as decisões já tomadas (D1..D7) e as
> fases com arquivos, funções e testes. Serve para executar em outro momento, sem depender do
> histórico da conversa. Leia a seção **§0 — Como usar** antes de começar.

---

## §0 — Como usar

1. Leia **§2 (decisões já tomadas)** e **§3 (regra de ouro)** — são as regras que não se discutem.
2. Execute **uma fase por vez, na ordem** (§4 → §7 e §11). Não avance com teste vermelho.
3. Ao terminar qualquer fase, rode **§8 (comandos de validação)** e marque o checklist do **§9**.
4. **F1/F2 são bug de persistência** (o pagamento não chega ao servidor): a Fase 1 é a de maior
   valor e é isolada — entregue-a primeiro, mesmo que as Fases 2–4 venham depois.
5. As seções **§11 e §12** fecham o efeito do cartão nos totais (saldo, receitas/despesas,
   fatura aberta / limite / patrimônio). **Sem elas o D1=A fica incompleto** (ver §11).

### §0.1 — Prompt pronto para colar

```
Você vai executar o plano descrito em docs/plano-fatura-cartao.md.

MISSÃO
Corrigir o fluxo de fatura de cartão em três frentes:
(F1) o app NÃO usa o endpoint POST /api/statements/pay que já existe e funciona;
(F2) o cliente reimplementa o pagamento via coleções e falha: POST /api/cardStatementPayments dá
     404/405 (recurso é DOMAIN_MANAGED) e PUT /api/transactions com status='paid' dá 409 em compra
     IMPORTADA (status é FACT_FIELD do §50);
(F3) o Open Finance grava a compra de cartão com o status do provedor (POSTED -> paid), e o app
     reusa esse mesmo campo para significar "fatura paga" — então a fatura nasce quitada e a conta
     nunca é debitada.
E fechar o efeito do cartão nos cálculos gerais (§11): saldo, receitas/despesas, fatura aberta,
limite e patrimônio.

DECISÕES JÁ TOMADAS (não rediscutir — ver §2)
- D1=A: `Transaction.status` de compra de cartão é a SITUAÇÃO DA COMPRA (do provedor), nunca
  "fatura paga". A quitação da fatura é DERIVADA do registro `CardStatementPayment` por ciclo.
- Regra de ouro: uma compra no cartão NUNCA movimenta a conta; a conta é debitada UMA VEZ, no
  pagamento da fatura.
- D7 (competência): a compra de cartão conta como DESPESA pela data da compra, independentemente
  do status; o CAIXA (saldo/fluxo) só muda no pagamento da fatura.
- Sem migração de schema. Idempotência do pagamento por código (409), não por índice único.

REGRAS DO PROJETO (ver §2)
- Código e comentários em pt-BR, no estilo existente; sem reescrever o que já funciona.
- Paridade front x back: mudar regra em `domain/statements.py` exige mudar o espelho
  `src/lib/creditCardStatements.ts`, e vice-versa (testes de paridade).
- Saldo: `domain/balances.py::apply_effect` e o espelho `AppContext.applyEffect` são gêmeos.
- Alembic é a fonte do schema; `create_all` não altera tabela existente.
- Não avançar de fase com teste vermelho.

COMO EXECUTAR
1. FASE 1 (cliente): criar `src/services/statements.ts` e fazer `AppContext.payCardStatement`
   chamar o endpoint, removendo a reimplementação.
2. FASE 2 (backend): separar os conceitos — `build_statement` usa `CardStatementPayment`,
   `pay_statement` debita o valor em aberto uma vez e é idempotente, `apply_effect` ignora
   lançamento com `cardId`. Espelhar no cliente.
3. FASE 3: ajustar/criar os testes listados em §6.
4. FASE 4: documentação (§7).
5. FASE 5 (§11/§12): cartão nos totais — despesa por competência, caixa só na fatura, fatura
   aberta/limite pelo ciclo não pago, com paridade front x back.
Para cada item: altere os arquivos indicados, escreva/ajuste os testes e rode
    npm run test:backend      # backend
    npm run verify            # frontend + smoke + build
Não avance de fase com teste vermelho. Marque o checklist do §9.

RESULTADO ESPERADO
- Pagar a fatura pelo app PERSISTE (um `CardStatementPayment` no servidor) e debita a conta uma vez.
- Uma compra de cartão importada como `POSTED` NÃO faz a fatura parecer paga.
- Nenhum caminho debita a mesma compra duas vezes (uma na compra, outra na fatura).
- O cartão entra nos totais de forma COERENTE: despesa na competência, caixa só na fatura,
  fatura aberta/limite/passivo pelo ciclo não pago.
- Mesma regra no servidor e no navegador (paridade), com testes provando.
```

## §1 — Diagnóstico (evidências no código)

**F1 — o endpoint certo existe e não é usado.**
- `backend/app/routers/statements.py::pay_statement` (L21-76) quita as compras **não pagas** do
  ciclo, debita a conta via `adjust_account` (que já pula conta `institution`) e grava o
  `CardStatementPayment`. Coberto por `test_api_domain.py` e `test_regressions.py`.
- **Nenhum** arquivo em `src/` chama `statements/pay` (buscar por `statements/pay` só encontra
  backend e testes).

**F2 — o cliente reimplementa e esbarra em duas travas.**
- `src/context/AppContext.tsx::payCardStatement` (L316-354) faz, via coleções (write-through):
  1. `db.transactions.update(t.id, { status: 'paid' })` → `PUT /api/transactions/{id}`. Em compra
     IMPORTADA, `status` é **FACT_FIELD** (`backend/app/domain/provenance.py`) → `assert_editable`
     → **409**.
  2. `cardStatementPayments.create(payment)` → `POST /api/cardStatementPayments`. O recurso está em
     `DOMAIN_MANAGED` (`backend/app/routers/generic.py` L32-45) e, quando `read_only`, as rotas de
     escrita **não são registradas** (L112, L140) → **404/405**. O pagamento **não persiste**.
  3. `adjustAccount` local (L240-248) é coerente (pula `institution`), mas é só otimista.

**F3 — o campo `status` está sobrecarregado.**
- `backend/app/routers/openfinance.py` (L345-370) cria compra de cartão com `account_id=""` e
  `card_id=cartao.id`; `backend/app/domain/openfinance.py::mapear_transacao` (L214) usa
  `STATUS_DA_TRANSACAO` → **`POSTED` vira `paid`** (default também `paid`).
- `backend/app/domain/statements.py::build_statement` (L81-113) calcula
  `paidAmount = soma(status == 'paid')` e `openAmount = total - paidAmount`.
- `backend/app/routers/statements.py::pay_statement` filtra `status.notin_(["paid","cancelled"])`.
- Consequência: compra `POSTED` (paid) **não** é quitada pelo pagamento → nenhum débito na conta.
- Os testes pressupõem o modelo oposto: a compra nasce `pending` e vira `paid` só no pagamento
  (`backend/tests/test_api_domain.py` L120-159; `backend/tests/test_regressions.py` L80-117).

**F4 — o cartão está inconsistente nos cálculos gerais (ver §11).**
- Despesa exige `status === 'paid'` (`src/lib/totals.ts::monthTotals` L23-32), mas o
  `admin.dashboard_summary` (L892-894) soma **sem** filtro de status — os dois divergem.
- `src/lib/financialSeries.ts::paidNet` (L76-77) trata compra paga de cartão como **saída de
  caixa**, enquanto o saldo real (`sum(accounts.balance)`) só cai no pagamento da fatura.
- `openCardAmount` (`src/lib/creditCardStatements.ts` L122-124) conta compras `pending`/`overdue`;
  para cartão do Open Finance (compras `paid`) o "limite usado" e o passivo ficam **zerados**.

**Achado adicional:** o seed (`backend/app/domain/seed.py`, ex.: `t4`, `t5`, `t7`, `t29`, `t30`,
`bt6`, `bt8`) já cria compras de cartão com `status: "paid"` e `accountId` — e o seed não chama
`apply_effect`. O D1=A apenas torna essa ambiguidade explícita.

---

## §2 — Decisões já tomadas (não rediscutir)

| # | Decisão | Como fica |
|---|---|---|
| **D1** | Semântica do `status` | **A**: `Transaction.status` de compra de cartão = situação da **compra** (provedor). A quitação da fatura é **derivada** do `CardStatementPayment` por ciclo. |
| **D2** | Débito da conta | Uma compra no cartão **nunca** movimenta a conta. A conta é debitada **uma vez**, ao pagar a fatura, pelo **valor em aberto**. |
| **D3** | Endpoint único | `POST /api/statements/pay` é o **único** caminho de pagamento. O cliente não reimplementa. |
| **D4** | Idempotência | Pagar o mesmo (`cardId`, `referenceMonth`) duas vezes → **409** informativo; saldo intacto. Verificado por código, sem índice único novo. |
| **D5** | Sem migração | Nenhuma alteração de schema. `CardStatementPayment` já existe. |
| **D6** | Paridade | Regra em `domain/statements.py` ⇄ `src/lib/creditCardStatements.ts`; `domain/balances.py` ⇄ `AppContext.applyEffect`/`financialSeries.ts`. Testes de paridade cobrem (ver §12). |
| **D7** | Competência da despesa | A compra de cartão conta como **despesa pela data da compra**, independentemente do `status` (`pending` ou `paid`). O **caixa** (saldo/fluxo) só muda no pagamento da fatura. |

---

## §3 — Regra de ouro (modelo semântico)

> **Compra no cartão não é saída de dinheiro da conta.** Ela é uma despesa do cartão e entra na
> fatura do ciclo. O dinheiro sai da conta **no pagamento da fatura**.

Consequências diretas:
- `apply_effect` **ignora** lançamento com `cardId` (a conta é debitada pela fatura);
- o `status` da compra segue o provedor/usuário e **não** é alterado pelo pagamento;
- `paidAmount`/`openAmount`/`status` da fatura vêm do `CardStatementPayment` do ciclo;
- "fatura aberta"/"limite usado"/passivo vêm do **ciclo não pago**, não do `status`;
- despesa entra na **competência** (data da compra) — §11/D7;
- conta `balanceSource = institution` continua intocada (o banco manda — já coberto por `adjust_account`).

## §4 — Fase 1: religar o cliente ao endpoint (corrige F1+F2)

**1.1 Serviço novo.** Criar `src/services/statements.ts` seguindo o padrão de `src/services/imports.ts`:
```ts
export function payStatement(input: {
  cardId: string;
  referenceMonth: string;
  accountId?: string;
  amount?: number;
  workspaceId?: string;
}): Promise<{ payment: CardStatementPayment; purchasesPaid: number }> {
  return api.post('/statements/pay', input);
}
```

**1.2 `AppContext.payCardStatement`.** Em `src/context/AppContext.tsx` (L316-354), **substituir** a
reimplementação por: chamar `payStatement(...)` e, depois, `transactions.refresh()`,
`accounts.refresh()`, `cardStatementPayments.refresh()`. Remover o `update` de status, o
`cardStatementPayments.create` e o `adjustAccount` manual. Manter o toast e o tratamento de erro
(`pushToast` com a mensagem da falha; **não** engolir o 409).

**1.3 Teste (frontend).** Provar que `payCardStatement` chama `/statements/pay` (mock de `api.post`)
e recarrega as três coleções — e que **não** há `db.transactions.update` mudando `status`.

---

## §5 — Fase 2: separar os conceitos (backend + espelho)

**2.1 `backend/app/domain/statements.py`**
- `build_statement(card, reference_month, purchases, payment=None)`:
  - `total = sum(amount)`;
  - `paid_amount = min(total, float(payment.amount))` quando `payment` existe, senão `0.0`;
  - `open_amount = total - paid_amount`; `status` pela mesma árvore de datas já existente.
- `statement_open_amount(card_id, transactions, payment=None)` considera o pagamento do ciclo
  (ou substituir por `open_amount_for_ciclo`). `card_purchases` fica como está.

**2.2 `backend/app/routers/statements.py`**
- `GET /{card_id}`: carregar o `CardStatementPayment` de (`cardId`, `referenceMonth`) e passá-lo a
  `build_statement`.
- `POST /pay`:
  1. validar cartão/workspace (como hoje);
  2. compras do ciclo **não canceladas** (remover o filtro por `status`);
  3. **idempotência**: se já existe `CardStatementPayment` do ciclo → **409**
     ("A fatura deste ciclo ja foi paga.");
  4. debitar a conta **pelo valor em aberto** com `adjust_account` (uma vez);
  5. gravar o `CardStatementPayment` com `amount = open_amount`;
  6. **não** alterar o `status` das compras.
- Atualizar a docstring do módulo/endpoint para a nova semântica.

**2.3 `backend/app/domain/balances.py`**
- `apply_effect`: retornar sem efeito quando `transaction.get("cardId")` estiver preenchido
  (comentário: a conta é debitada pela fatura — §D2).
- `saldo_das_movimentacoes`: deixar explícito que compras de cartão **não** entram.

**2.4 Espelho no cliente (paridade)**
- `src/lib/creditCardStatements.ts::buildStatement`: receber os pagamentos (`cardStatementPayments`)
  e calcular `paidAmount` a partir deles; ajustar assinatura e consumidores (`CreditCardsPage`,
  `ReportExpandedPanel`, `StatementPayment`).
- `src/context/AppContext.tsx::applyEffect` (L251-259): pular lançamento com `cardId` (paridade com 2.3).

## §6 — Fase 3: testes

**Backend**
- `backend/tests/test_api_domain.py::test_pagar_fatura_quita_compras_e_debita_a_conta`: compras
  **continuam `pending`**; saldo cai para 850; `paidAmount == 150` (vindo do pagamento);
  `openAmount == 0`; `status == "paid"`.
- `backend/tests/test_regressions.py` (L80-117): o **segundo** pagamento → **409** e saldo **900**
  inalterado (idempotência).
- `backend/tests/test_statements_parity.py`: `paidAmount` pelo pagamento; **novo caso**: compra
  `paid` do provedor **não** deixa a fatura "paga".
- Novo em `backend/tests/test_fluxo_provedor.py` (ou `test_ingest.py`): importar compra de cartão
  (`cardId`, `accountId=""`) **não** altera o saldo da conta.

**Frontend**
- `src/lib/creditCardStatements.test.ts`: `buildStatement` com `cardStatementPayments` (pago/aberto).
- Teste do serviço/`payCardStatement` chamando a API (mock).

---

## §7 — Fase 4: documentação

- `docs/operacao.md`: na seção de fatura, registrar a regra de ouro (§3), a competência da despesa
  (§11/D7) e o 409 de idempotência.
- `backend/README.md`: semântica de `POST /api/statements/pay` (debita o **valor em aberto**, não o
  status da compra; 409 se o ciclo já foi pago).
- `docs/frontend.md`: novo `src/services/statements.ts` no inventário de serviços e o ajuste de
  `creditCardStatements.ts` (paridade).

---

## §8 — Comandos de validação

```powershell
npm run test:backend                                   # pytest do backend
npm run verify                                         # frontend + smoke + build
backend\.venv\Scripts\python.exe -m alembic -c backend/alembic.ini check   # sem drift (nada muda)
```

> Este Windows: os scripts `npm run …` já resolvem o venv. Os 5 testes de RLS só rodam com
> `RUN_DB_TESTS=1` e o `backend/.env` apontando para o banco real. **D1=A não exige migração** —
> o `alembic check` deve continuar "No new upgrade operations detected".

---

## §9 — Checklist

- [x] Fase 1.1 `src/services/statements.ts`
- [x] Fase 1.2 `AppContext.payCardStatement` chama o endpoint
- [x] Fase 1.3 teste do cliente (chamada + refresh, sem update de status)
- [x] Fase 2.1 `build_statement`/`statement_open_amount` usam `CardStatementPayment`
- [x] Fase 2.2 `POST /statements/pay` debita o valor em aberto e é idempotente (409)
- [x] Fase 2.3 `apply_effect` ignora `cardId`
- [x] Fase 2.4 espelho no cliente (`creditCardStatements.ts`, `applyEffect`)
- [x] Fase 3 testes ajustados/criados (§6)
- [x] Fase 4 documentação (`operacao.md`, `backend/README.md`, `frontend.md`)
- [x] Fase 5.1 despesa do cartão por **competência** (§11/D7), com paridade `totals.ts` ⇄ `dashboard_summary`
- [x] Fase 5.2 caixa ignora cartão (§11): `paidNet` ⇄ `apply_effect`
- [x] Fase 5.3 fatura aberta / limite / passivo pelo **ciclo não pago** (§11)
- [x] Fase 5 testes de paridade (§12)
- [x] `npm run test:backend` e `npm run verify` verdes; `alembic check` sem drift

## §10 — Riscos e cuidados

| Risco | Mitigação |
|---|---|
| Débito duplo (compra + fatura) | `apply_effect` ignora `cardId` (Fase 2.3) — a conta só é debitada pela fatura |
| Pagar o mesmo ciclo duas vezes | 409 por `CardStatementPayment` existente (Fase 2.2), coberto por teste |
| Faturas antigas mudarem de aparência | Sem migração/backfill: faturas sem pagamento aparecem "em aberto", que é a verdade sob o A |
| Quebrar a paridade front x back | Alterar `domain/statements.py` e `creditCardStatements.ts` na MESMA fase, com os testes de paridade (§12) |
| 409 "engolido" na UI | `payCardStatement` mostra a mensagem do servidor (não silenciar) |
| Despesa de cartão sumir dos totais | D7/§11.1: contar pela competência, sem depender de `status` |
| Fluxo de caixa divergir das contas | §11.2: `paidNet` ignora `cardId` (paridade com `apply_effect`) |
| Limite usado/fatura aberta zerados (OF) | §11.3: derivar do **ciclo não pago**, não do `status` |

---

## §11 — Fase 5: cartão nos totais (fecha o D1=A)

O A muda o significado de `status`, então **todo cálculo que hoje usa `status` de compra de cartão
precisa migrar para o conceito de fatura/ciclo**. Sem esta fase, o A fica incompleto (uma compra
`pending` nunca contaria como despesa e a fatura aberta do cartão sincronizado sumiria).

**11.1 Despesa — competência (D7).**
- Regra: compra de cartão é **despesa pela data da compra**, independentemente de `status`.
- Onde:
  - frontend: `src/lib/totals.ts` (`monthTotals`/`totalByType`) e quem consome (`DashboardPage`,
    `ExpensesPage`, `RevenuesPage`, `dre.ts`, `reportSections.ts`) — introduzir um predicado único
    `contaComoDespesa(t)` (expense = `paid` **ou** `cardId`).
  - backend: `backend/app/routers/admin.py::dashboard_summary` (L892-894) — hoje soma **sem** filtro
    de status; alinhar com a MESMA regra (paid + cartão).
- Cuidado: não contar duas vezes — o pagamento da fatura **não** é despesa nova (já é assim em
  `pay_statement`).

**11.2 Caixa — o cartão não é caixa.**
- Regra: o saldo de caixa só muda no pagamento da fatura.
- Onde: `backend/app/domain/balances.py::apply_effect` (já previsto em 2.3) **e**
  `src/lib/financialSeries.ts::paidNet` (L76-77) — ignorar `cardId`. Isso corrige o gráfico de
  Fluxo de Caixa/Projeção, que hoje reconstrói o saldo inicial (`totalBalance − netInside`) tratando
  a compra como saída.
- Também: "Saldo Projetado" (`DashboardPage` L294, `expectedTotals`) não deve projetar a compra do
  cartão como saída de caixa — a saída projetada é a **fatura**.

**11.3 Fatura aberta / limite usado / passivo.**
- Regra: derivar do **ciclo não pago** (ausência de `CardStatementPayment` para o ciclo), não do
  `status` das compras.
- Onde:
  - backend: `backend/app/domain/statements.py` (`statement_open_amount` → ciclo não pago) e o
    `GET /api/statements/{card_id}`.
  - frontend: `src/lib/creditCardStatements.ts::openCardAmount` (L122-124) e os consumidores
    `src/pages/CreditCardsPage.tsx` (L42), `src/pages/DashboardPage.tsx` (L54-56, `cardDebtTotal` →
    `buildPatrimony`), `src/pages/PatrimonyPage.tsx` (L38), `src/components/reports/ReportExpandedPanel.tsx` (L295).
- Efeito esperado: cartão do Open Finance passa a mostrar **limite usado** e **passivo** reais, e a
  fatura paga zera o "em aberto".

**11.4 Sem migração.** Nada de schema: o cálculo é derivado de `CardStatementPayment` (já existe) +
compras do ciclo.

## §12 — Paridade e testes do cartão nos totais

Toda regra do §11 existe nos DOIS lados e precisa de teste de paridade (mesmo padrão de
`test_dedup_parity.py` / `test_naming_parity.py`):

| Regra (§11) | Backend | Frontend | Teste |
|---|---|---|---|
| Despesa por **competência** (11.1) | `routers/admin.py::dashboard_summary` | `src/lib/totals.ts::monthTotals` | paridade de totais: mesma despesa com compra de cartão `pending`/`paid` |
| Caixa **ignora** cartão (11.2) | `domain/balances.py::apply_effect` / `saldo_das_movimentacoes` | `src/lib/financialSeries.ts::paidNet` + `AppContext.applyEffect` | compra de cartão não altera saldo; `paidNet` dela é 0 |
| Fatura aberta/limite (11.3) | `domain/statements.py::statement_open_amount` | `src/lib/creditCardStatements.ts::openCardAmount` | ciclo pago → 0 em aberto; ciclo sem pagamento → total |

**Comportamentos a provar (lista curta):**
1. Compra de cartão `pending` **entra** em despesas (competência) e **não** altera o saldo.
2. Pagar a fatura **debita a conta uma vez**, grava `CardStatementPayment` e **não** cria despesa.
3. Pagar o mesmo ciclo de novo → **409**, saldo intacto.
4. Compra vinda `POSTED`/`paid` do provedor **não** deixa a fatura "paga" (o pagamento é o registro).
5. Fatura paga zera `openAmount`; sem pagamento, `openAmount = total` e o `cardDebtTotal` (passivo)
   reflete a dívida.

> **Ordem de execução recomendada:** 1.1 → 1.2 → 1.3 → testes da Fase 1 → 2.1 → 2.2 → 2.3 → 2.4 →
> testes da Fase 2 → Fase 3 → Fase 4 → §11.1 → §11.2 → §11.3 → testes do §12. Uma fase por vez, com
> os testes verdes entre elas.

---

## §13 — Referência cruzada

**Importação da fatura do cartão em PDF** (o usuário importa o PDF e as compras entram no cartão):
plano próprio em **`docs/plano-importacao-fatura-pdf.md`**.

- **Depende deste documento**: sem o D1=A (Fase 2) e o §11 (cartão nos totais), a fatura importada
  nasce "paga" e o `openAmount`/limite/passivo ficam zerados.
- **Ordem recomendada**: Fase 1 + Fase 2 deste plano → §11 deste plano → plano de importação.
- Aquele plano também corrige dois pré-requisitos com valor imediato **independente** do PDF:
  `cardId` no lote (`POST /api/imports`) e a deduplicação por "conta ou cartão" (`dedup.py` ⇄
  `importDedup.ts`) — este último já afeta as compras de cartão do **Open Finance** hoje.







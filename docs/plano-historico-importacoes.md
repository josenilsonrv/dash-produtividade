# Plano — Histórico de Importações padronizado (consulta do lote) + ano da fatura e linhas ignoradas

> **Documento de execução.** Torna o **Histórico de Importações** a superfície de consulta de
> **todas as origens** (arquivo, Open Finance, Mercado Pago, webhook): cada lote vira uma linha
> **expansível** com **Nome de origem × Nome atual**, **categoria (origem)** e as **possíveis
> correspondências**. Inclui duas melhorias na prévia do PDF: **escolher o mês/ano da fatura** e
> **exibir as linhas ignoradas**. Contém o diagnóstico (D1–D7), as decisões já tomadas (H1–H8,
> M1–M3) e as fases com arquivos e testes. Leia **§0 — Como usar** antes.

---

## §0 — Como usar

1. Leia **§2 (decisões já tomadas)** e **§3 (o contrato comum às origens)** — não se rediscutem.
2. Este plano **depende** de `docs/plano-importacao-fatura-pdf.md` (já executado: destino
   Conta/Cartão e o `modo=fatura`) e, indiretamente, de `docs/plano-fatura-cartao.md`
   (D1=A/§11, já executado).
3. Execute **uma fase por vez, na ordem** (§4 → §8). Não avance com teste vermelho.
4. Ao terminar cada fase, rode **§9 (comandos de validação)** e marque o **§10 (checklist)**.
5. **Este plano NÃO altera schema.** Tudo usa colunas que já existem (`importJobId`,
   `originalDescription`, `categorySource`, `possibleItems`).

### §0.1 — Prompt pronto para colar

```
Você vai executar o plano descrito em docs/plano-historico-importacoes.md.

MISSÃO
Padronizar o HISTÓRICO DE IMPORTAÇÕES como a superfície de consulta de TODAS as origens
(arquivo, Open Finance, Mercado Pago, webhook): cada lote passa a ser EXPANSÍVEL e mostra os
lançamentos criados com NOME DE ORIGEM × NOME ATUAL, CATEGORIA (origem) e as POSSÍVEIS
CORRESPONDÊNCIAS que não viraram transação. Inclui duas melhorias na prévia do PDF: escolher o
MÊS/ANO de referência da fatura (corrige o ano das datas dd/mm) e EXIBIR quantas linhas foram
ignoradas.

CONTEXTO (diagnóstico)
- O `ImportJob` NÃO guarda nomes (só `transactionIds`, contadores e `possibleItems`) — por isso o
  Histórico hoje só mostra agregados.
- Mas TODAS as origens JÁ gravam, no lançamento: `importJobId` (§46), `description` +
  `originalDescription` (§53) e `categorySource`. Logo a consulta do lote é DERIVÁVEL sem schema
  novo: `transactions.filter(t => t.importJobId === job.id)`.
- A prévia de PDF DESCARTA `ignored` (o backend devolve) e usa `new Date().getFullYear()` FIXO
  como ano da fatura — uma fatura de ano anterior erra as datas `dd/mm`.
- Sem ambiente DOM no frontend (não há jsdom/@testing-library): a regra vai para um helper PURO e
  o render é coberto pelo smoke.

DEPENDÊNCIA
docs/plano-importacao-fatura-pdf.md (destino Conta/Cartão + modo fatura), já executado.

REGRAS DO PROJETO
- Código e comentários em pt-BR, no estilo existente; sem reescrever o que já funciona.
- Paridade front x back onde fizer sentido; Alembic é a fonte do schema; ESTE PLANO NÃO MUDA SCHEMA.
- Sem libs novas: os testes de frontend são PUROS (vitest); o render é coberto pelo `npm run smoke`.
- Não avançar de fase com teste vermelho.

COMO EXECUTAR
1. FASE 1: `src/lib/importBatch.ts` (puro) + teste; `ImportBatchDetails.tsx`; expansão no ImportPage.
2. FASE 2: teste de contrato por origem no backend (importJobId + originalDescription + categorySource).
3. FASE 3: mês/ano da fatura (`src/lib/faturaPeriodo.ts` + `Input type="month"` no modal).
4. FASE 4: exibir as linhas ignoradas na prévia do PDF.
5. FASE 5: documentação.
Para cada item: altere os arquivos indicados, escreva/ajuste os testes e rode
    npm run test:frontend
    npx tsc --noEmit
    npm run test:backend
    npm run smoke
    npm run build
Não avance de fase com teste vermelho. Marque o checklist do §10.

RESULTADO ESPERADO
- Qualquer lote (arquivo/OF/MP) abre no Histórico e mostra Nome de origem × Nome atual + categoria
  (origem) + possíveis correspondências.
- Importar a fatura de OUTRO ano não erra mais o ano das datas `dd/mm`.
- A prévia avisa quantas linhas foram ignoradas (resumo/pagamento/cabeçalho).
```

---

## §1 — Diagnóstico

**D1 — o `ImportJob` não guarda nomes.**
`backend/app/models.py::ImportJob` (L486-505) tem `file`, `format`, `date`, `found`, `imported`,
`duplicates`, `possible`, `errors`, `ignored`, `levels`, `transactionIds`, `possibleItems` — nenhum
campo com o texto das linhas. Por isso `src/pages/ImportPage.tsx` (tabela do Histórico) só mostra
agregados.

**D2 — o nome original JÁ é preservado por todas as origens (contrato §53).**
- `backend/app/domain/ingest.py::normalizar` (L96-100): grava `description` e
  `originalDescription` (o texto da fonte; nunca mais muda).
- `backend/app/domain/openfinance.py::mapear_transacao` (L205-208) e
  `backend/app/routers/mercadopago.py` (L360-363): gravam os dois.
- `backend/app/domain/lancamentos.py::criar` (L85-86): `setdefault("originalDescription", ...)`.
- `TransactionFormModal` já mostra "Nome original" quando difere do atual, e `src/lib/restore.ts`
  devolve o original no "Restaurar".

**D3 — a consulta do lote é derivável sem schema novo.**
`Transaction.importJobId` (`models.py`, indexado) é gravado por **todas** as origens (§46). O
`AppContext` já entrega `transactions` do workspace → `filter(t => t.importJobId === job.id)`.
`ImportJob.transactionIds` dá a **ordem da importação**.

**D4 — a categoria e a origem dela também estão disponíveis.**
`categorySource` ∈ `manual | system | rule | provider | learned | keyword | fallback`
(`backend/app/domain/categorization.py::categorizar`, L290-346). Os provedores já resolvem no
router (`openfinance.py` L244-265; `mercadopago.py` L246-271) — a regra persistida (§45) é aplicada
na sincronização.

**D5 — sem ambiente DOM nos testes de frontend.**
Não há `jsdom`/`happy-dom`/`@testing-library` (devDependencies); todos os `.test.ts` são puros e a
renderização é coberta por `scripts/smoke-render.tsx`. ⇒ a regra de negócio vai para um **helper
puro**; o componente é coberto pelo smoke.

**D6 — a prévia de PDF descarta informação útil.**
`src/services/importPdf.ts::previewPdf` devolve `{ fileName, rows, ignored, chars }`, mas o
`ImportFileModal` só usa `fileName`/`rows`. E o `anoPadrao` enviado é
`new Date().getFullYear()` (fixo) — fatura de ano anterior erra as datas `dd/mm`.

**D7 — casos de borda do lote (documentar, não resolver).**
- **Perna absorvida** por pareamento (§52): a transação fundida carrega o `originalDescription` da
  fusão; o nome da perna que sumiu não existe.
- **Lançamento removido/desfeito**: não aparece na lista (derivada do que existe) → `job.imported`
  pode ser maior que a lista.
- **`possibleItems`**: candidatos que NUNCA viraram transação — são consultáveis no próprio job.

---

## §2 — Decisões já tomadas (não rediscutir)

| # | Decisão | Como fica |
|---|---|---|
| **H1** | Fonte da consulta | Derivar de `transactions.filter(t => t.importJobId === job.id)`. **Sem endpoint, sem schema.** |
| **H2** | Rótulo | **"Nome de origem"** × **"Nome atual"** (agnóstico à origem: OF/MP não têm "arquivo"). |
| **H3** | Renomeado | `originalDescription?.trim()` existe **e** é diferente de `description`. |
| **H4** | Categoria | Mostrar o nome da categoria **e** a origem (`categorySource`) na mesma linha. |
| **H5** | Possíveis correspondências | Listar `job.possibleItems` (nunca viraram transação). |
| **H6** | Reuso | **Uma peça só**: helper puro `src/lib/importBatch.ts` + componente `ImportBatchDetails`. |
| **H7** | Testes de frontend | Só o helper é testado (vitest, puro); o render fica no smoke. Nada de lib DOM nova. |
| **H8** | Sem migração | Nenhuma coluna nova. `Transaction`/`ImportJob` já têm o necessário. |
| **M1** | Ano da fatura | `Input type="month"` no modal, **só** quando `destino === 'card' && format === 'PDF'`; vira o `anoPadrao`; **re-lê** o PDF se o usuário trocar (guardando o `File`). |
| **M2** | Linhas ignoradas | Exibir `previa.ignored` na prévia quando `> 0` (extrato **e** fatura). |
| **M3** | Parser/OCR | Inalterados. O leitor continua conservador e o PDF-imagem continua 422 (OCR). |

---

## §3 — O contrato comum às origens (por que padronizar é quase de graça)

| Origem | Cria `ImportJob`? | Grava `importJobId`? | Grava `description` + `originalDescription`? | `categorySource` |
|---|---|---|---|---|
| Arquivo (OFX/CSV/Excel/PDF/Fatura) | Sim (`ingerir_lote`) | Sim (`lancamentos.criar`) | Sim (`normalizar`, §53) | regra → keyword → fallback |
| Open Finance | Sim | Sim | Sim (`openfinance.py::mapear_transacao`) | regra → provider → keyword |
| Mercado Pago | Sim | Sim | Sim (`mercadopago.py`) | regra → keyword |
| Webhook (MP em tempo real) | Sim (§46) | Sim | Sim (mesmo caminho de candidatos) | regra → keyword |

**Consequência:** a consulta derivada de `importJobId` é **agnóstica à origem** — implementada uma
vez, vale para todas.

**Ressalva de semântica (documentar, não esconder):** para **provedor**, `originalDescription` é o
**título composto** por `descricao_da_transacao` (estabelecimento → descrição → `descriptionRaw` →
rótulo do meio → instituição); o texto BRUTO do provedor não é guardado à parte. Logo, em OF/MP o
"Nome de origem" nasce igual ao "Nome atual" e o selo **"renomeado"** só aparece quando **o usuário**
edita. Guardar o bruto exigiria coluna nova (migração) — **fora do escopo**.

**Prévia × Histórico:** a **prévia** (conferir antes de gravar) é conceito de **coleta por arquivo**;
as sincronizações gravam direto. O **Histórico** é a superfície comum a todas — é ali que esta
padronização acontece.

---

## §4 — Fase 1: a consulta do lote (helper + componente + tela)

**1.1 Helper puro — `src/lib/importBatch.ts` (novo).**
```ts
/** Uma linha do lote, já com o veredito de "renomeado". */
export interface LinhaDoLote {
  transaction: Transaction;
  renomeada: boolean;
}

export interface ResumoDoLote {
  total: number;
  renomeados: number;
}

/** Nome de origem do lançamento: o original quando existe, senão o título atual (§53). */
export function nomeDeOrigem(transaction: Transaction): string;

/**
 * Lançamentos do lote, na ORDEM da importação (`job.transactionIds`); inclui, defensivamente,
 * qualquer transação com `importJobId === job.id` que não esteja nessa lista.
 */
export function transacoesDoLote(
  transactions: Transaction[],
  job: Pick<ImportJob, 'id' | 'transactionIds'>,
): LinhaDoLote[];

/** Total e quantos foram renomeados, para o cabeçalho do detalhe. */
export function resumoDoLote(linhas: LinhaDoLote[]): ResumoDoLote;
```
- `renomeada = Boolean(originalDescription?.trim()) && originalDescription.trim() !== description`.
- Sem dependência de React/DOM — é o que permite testar (D5).

**1.2 Teste — `src/lib/importBatch.test.ts` (novo).** Cobre:
- ordem por `transactionIds` (mesmo com a lista de `transactions` embaralhada);
- transação do lote que não está em `transactionIds` ainda aparece (defensivo);
- `renomeada` verdadeiro/falso e `originalDescription` vazio;
- `resumoDoLote` (total, renomeados);
- lote sem lançamentos (`[]`).

**1.3 Componente — `src/components/import/ImportBatchDetails.tsx` (novo).**
- Props: `{ job: ImportJob; transactions: Transaction[]; categories: Category[] }`.
- Cabeçalho: **"Lançamentos do lote (N · M renomeados)"**.
- Tabela: **Data · Nome de origem · Nome atual · Categoria (origem) · Valor**.
  - **Categoria (origem)**: nome da categoria + rótulo curto da origem
    (`rule`/`provider`/`learned`/`keyword`/`fallback`/`manual`/`system`).
  - **Selo "renomeado"** quando `renomeada` (nome de origem em tom suave, nome atual em destaque).
- Seção **"Possíveis correspondências (não importadas)"** quando `job.possibleItems?.length`:
  listar `date`/`description`/`amount` (o item de conciliação).
- **Aviso** quando não há linhas mas `job.imported > 0`: "Os lançamentos deste lote não existem
  mais (desfeito ou absorvido por pareamento)".

**1.4 Tela — `src/pages/ImportPage.tsx`.**
- `useApp()` passa a pegar também `transactions`, `categories` e `formatCurrency`.
- Estado `const [loteAberto, setLoteAberto] = useState<string | null>(null)`.
- Na coluna **Ações**, um botão de expansão (chevron, `aria-expanded`, `aria-label`) ao lado do
  "Desfazer".
- Nova linha (`<tr><td colSpan={9}>`) renderizando `ImportBatchDetails` quando `loteAberto === item.id`.
- Vale para **todas** as origens automaticamente (arquivo, OF, MP) — nada por formato.

---

## §5 — Fase 2: travar o contrato por origem (teste no backend, sem migração)

**Objetivo:** impedir que uma origem (existente ou futura) nasça sem o rastro que a consulta usa.

- **Novo teste:** `backend/tests/test_origem_contrato.py` (ou estender `test_fluxo_provedor.py`, se
  preferir manter junto). Reusar os simuladores/fixtures já existentes (`conftest.py`,
  `test_openfinance.py`, `test_mercadopago.py`).
- Para **cada origem** (arquivo `POST /api/imports`; Open Finance; Mercado Pago), asserir:
  1. foi criado um `ImportJob` com `transactionIds` **não vazio**;
  2. os lançamentos têm `importJobId == job.id`;
  3. `originalDescription` **preenchido** (no nascimento é igual a `description`);
  4. `categorySource` **preenchido** (`rule`/`provider`/`keyword`/`fallback`…);
  5. `source` corresponde à origem (`ofx`/`csv`/`excel`/`pdf`/`openfinance`/`mercadopago`).
- **Sem mudança de produção.** Se algum item falhar, corrigir **minimamente** o preenchimento na
  origem (não reescrever o fluxo).

---

## §6 — Fase 3: mês/ano de referência da fatura (Melhoria 1)

**Problema (D6):** o modal envia `anoPadrao: new Date().getFullYear()` fixo; fatura de outro ano erra
as datas `dd/mm`.

**3.1 Helper puro — `src/lib/faturaPeriodo.ts` (novo).**
```ts
/**
 * Ano a usar nas datas `dd/mm` sem ano (o "ano do ciclo"): sai do mês/ano escolhido
 * (`YYYY-MM`); inválido/vazio cai no ano de hoje.
 */
export function anoDaReferencia(mesReferencia: string, hoje?: string): number;
```
- `hoje` opcional (ISO `YYYY-MM-DD`) para o teste não depender do relógio.
- Teste: `src/lib/faturaPeriodo.test.ts` (`2025-12` → 2025; `""`/`"abc"` → ano de hoje; `hoje`
  injetado).

**3.2 `src/components/import/ImportFileModal.tsx`.**
- Importar também `Input` de `../ui/Field.tsx` (hoje importa `Field, Select`).
- Novos estados:
  - `mesReferencia` — default `getCurrentMonth()` (`src/lib/format.ts`), resetado no `useEffect` de
    abertura;
  - `arquivoPdf: File | null` — guarda o arquivo escolhido para permitir re-leitura.
- **Extrair** o bloco de leitura do PDF (hoje dentro de `handleFile`) para
  `const lerPdf = async (file: File) => { … }`, reutilizado por:
  - `handleFile`, quando `format === 'PDF'`;
  - a re-leitura ao trocar o mês/ano (abaixo).
- **Campo novo**, visível **só** quando `destino === 'card' && format === 'PDF'`, ao lado do seletor
  de cartão:
  ```tsx
  <Field label="Mês/ano de referência da fatura">
    <Input type="month" value={mesReferencia} onChange={(e) => setMesReferencia(e.target.value)} />
  </Field>
  ```
  (`type="month"` já é usado no projeto — ver `EmployeesPage`/`ProfitDistributionPage`.)
- A leitura passa a enviar `anoPadrao: anoDaReferencia(mesReferencia)` (em vez do ano corrente).
- **Ao trocar o mês/ano** com um PDF já lido (`arquivoPdf` não nulo e destino cartão): chamar
  `lerPdf(arquivoPdf)` para refazer a prévia com o ano certo. Evitar laço: só re-lê quando o valor
  **muda** de fato (comparar com o anterior, ex. via ref) e somente no destino cartão.

**Limitação (documentar):** um único ano não resolve a **virada de ano** (compras de dezembro num
ciclo que fecha em janeiro). Melhoria futura: detectar a linha `Período: dd/mm/aaaa a dd/mm/aaaa` do
PDF e refiná-lo. **Não** faz parte deste plano.

---

## §7 — Fase 4: exibir as linhas ignoradas (Melhoria 2)

**Problema (D6):** `previewPdf` devolve `ignored`, mas a tela descarta.

**4.1 `src/components/import/ImportFileModal.tsx`.**
- Novo estado `ignoradas: number` (default `0`, resetado no `useEffect` de abertura).
- Em `lerPdf`, guardar `previa.ignored` em `ignoradas` (junto de `rows`/`fileName`).
- Na **etapa de prévia**, quando `ignoradas > 0`, mostrar um aviso discreto (mesmo estilo dos
  avisos existentes do modal):
  > "N linha(s) não reconhecida(s) — cabeçalho, resumo ou pagamento. Confira o PDF se algum
  > lançamento importante não aparecer."
- Vale para **extrato e fatura** em PDF (o modo não muda a exibição).
- Não exibir quando `0` (não poluir a tela com o caso comum).

**4.2 Cobertura.**
- O `src/services/importPdf.test.ts` já assere o `ignored` na resposta do serviço.
- A renderização do aviso fica coberta pelo `npm run smoke` (não há ambiente DOM — D5).

---

## §8 — Fase 5: documentação

- **`docs/frontend.md`**
  - Página `import`: mencionar o Histórico **expansível** (consulta do lote).
  - Tabela de testes: acrescentar `src/lib/importBatch.test.ts` e `src/lib/faturaPeriodo.test.ts`.
  - Nota sobre o mês/ano de referência da fatura e o aviso de linhas ignoradas no `ImportFileModal`.
- **`docs/operacao.md`**
  - §45/§46/§53: registrar que o **Histórico de Importações** passa a ser a consulta em lote —
    **Nome de origem × Nome atual**, **categoria (origem)** e **possíveis correspondências** — para
    **todas** as origens (arquivo, Open Finance, Mercado Pago).
  - Nota do **mês/ano da fatura** (por que existe e a limitação da virada de ano).
- **`backend/README.md`**
  - Seção de testes: acrescentar o teste de **contrato por origem** (§5), se o arquivo novo for
    criado separado.
- **`docs/migracoes.md`: nada** (sem migração).

---

## §9 — Comandos de validação

```
npm run test:frontend                                  # vitest (+ os testes novos de lib)
npx tsc --noEmit                                       # tipos
npm run test:backend                                   # pytest (inclui o contrato por origem)
npm run smoke                                          # render das páginas (ImportPage)
npm run build                                          # produção
backend\.venv\Scripts\python.exe -m alembic -c backend/alembic.ini check   # sem drift (não há migração)
```

> Os 5 testes de RLS só rodam com `RUN_DB_TESTS=1` e o `backend/.env` apontando para o banco real.
> Este plano **não** altera schema: `alembic check` deve continuar "No new upgrade operations
> detected".

---

## §10 — Checklist

- [x] Fase 1.1 `src/lib/importBatch.ts` (puro) + `src/lib/importBatch.test.ts`
- [x] Fase 1.2 `src/components/import/ImportBatchDetails.tsx` (tabela + possíveis correspondências + avisos)
- [x] Fase 1.3 `ImportPage` expansível (botão + `<tr colSpan>`), `useApp` com `transactions`/`categories`
- [x] Fase 2 teste de contrato por origem no backend (`importJobId` + `originalDescription` + `categorySource`)
- [x] Fase 3.1 `src/lib/faturaPeriodo.ts` + `faturaPeriodo.test.ts`
- [x] Fase 3.2 `ImportFileModal`: `Input type="month"` (destino cartão + PDF), `anoPadrao` do mês/ano, re-leitura ao trocar
- [x] Fase 4 linhas ignoradas exibidas na prévia do PDF (`ignoradas > 0`)
- [x] Fase 5 documentação (`frontend.md`, `operacao.md`, `backend/README.md`)
- [x] `npm run test:frontend` e `npx tsc --noEmit` verdes
- [x] `npm run test:backend` verde (inclui o contrato por origem)
- [x] `npm run smoke` e `npm run build` verdes
- [x] `alembic check` sem drift (não há migração)

---

## §11 — Riscos e cuidados

| Risco | Mitigação |
|---|---|
| **Perna absorvida** por pareamento (§52) → o nome da perna que sumiu não existe | Documentar no detalhe/§8; não prometer o que o dado não tem |
| `job.imported` > lista de lançamentos (removido/desfeito) | Aviso no detalhe ("não existem mais"); derivar sempre do que existe |
| **OF/MP: "Nome de origem" é o título composto**, não o texto bruto do provedor | Rótulo "Nome de origem" (H2) + nota em §3/§8; não prometer fidelidade ao bruto |
| Histórico com muitos lotes | Expansão **sob demanda** (só o lote aberto é calculado/renderizado) |
| Re-leitura em laço ao trocar o mês/ano | Só re-lê com `arquivoPdf` + destino cartão e quando o valor **muda** (ref de comparação) |
| Fatura que **cruza o ano** (dezembro no ciclo de janeiro) | Documentar a limitação (M1); melhoria futura: linha `Período: …` do PDF |
| Testar componente sem DOM | Helper puro testado no vitest; render coberto pelo smoke (H7) |
| Duplicar regra de "renomeado" entre telas | Fonte única: `src/lib/importBatch.ts` (H6) |

---

## §12 — Dependências, ordem e referências cruzadas

**Depende de:**
- `docs/plano-importacao-fatura-pdf.md` — **já executado**: o `ImportFileModal` tem o seletor de
  destino Conta/Cartão e o `previewPdf` aceita `{ modo, anoPadrao, cardId }` (base das melhorias 1 e 2).
- `docs/plano-fatura-cartao.md` — **já executado**: D1=A (§53/§11), base do `originalDescription`.

**Ordem recomendada de execução:**
1. **Fase 1** — a consulta do lote (helper + componente + tela): entrega o valor principal e vale
   para todas as origens.
2. **Fase 2** — contrato por origem (trava o que a Fase 1 consome).
3. **Fase 3** — mês/ano da fatura.
4. **Fase 4** — linhas ignoradas.
5. **Fase 5** — documentação.

**Referências cruzadas:**
- `docs/plano-unificacao-importacao.md` — a tétrade (coleta/molde/fluxo/cálculos) e o `ingest.py`.
- `docs/plano-dicionario-categorias.md` — o dicionário `categoryKeywords` e a origem da categoria.
- `docs/plano-calculos-fonte-unica.md` — onde os cálculos vivem (esta consulta **não** calcula; só
  apresenta o dado do lançamento).


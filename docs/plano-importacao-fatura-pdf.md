# Plano — Importar a fatura do cartão em PDF (a fatura entra pelo fluxo único)

> **Documento de execução.** Novo caminho de entrada: o usuário importa o **PDF da fatura** e as
> compras entram no cartão, passando por **coleta → molde → fluxo → cálculos**. Contém o diagnóstico
> (P1/P2/P3), as decisões já tomadas e as fases com arquivos e testes. Leia **§0 — Como usar** antes.

---

## §0 — Como usar

1. Leia **§2 (decisões já tomadas)** e **§3 (como o dado atravessa as camadas)** — não se discutem.
2. Este plano **depende** de `docs/plano-fatura-cartao.md` (D1=A e §11): sem ele, a fatura importada
   nasce "paga" e o limite/passivo ficam zerados. Ordem recomendada em **§12**.
3. Execute **uma fase por vez, na ordem** (§4 → §8). Não avance com teste vermelho.
4. Ao terminar cada fase, rode **§9 (comandos de validação)** e marque o **§10 (checklist)**.
5. A **Fase 0 (P1/P2)** tem valor próprio: `cardId` no lote e dedup por "conta ou cartão" também
   corrigem o **Open Finance** hoje (compras de cartão com `accountId=""`). Entregue-a mesmo que o
   botão de PDF demore.

### §0.1 — Prompt pronto para colar

```
Você vai executar o plano descrito em docs/plano-importacao-fatura-pdf.md.

MISSÃO
Adicionar um caminho para o usuário importar a FATURA DO CARTÃO em PDF. As compras devem entrar
no cartão atravessando as camadas existentes: coleta (servidor lê o PDF) -> molde (`normalizar`
com `card_id`) -> fluxo (`ingerir_candidatos`: dedup, categorização, criação, ImportJob,
pareamento) -> cálculos (categorização/dedup/pareamento sim; saldo da conta NÃO — o cartão debita
na fatura).

CONTEXTO (diagnóstico)
O molde e o fluxo JÁ aceitam `cardId` (`domain/ingest.py`: `normalizar(..., card_id=...)` e
`ingerir_lote` lê `lote.get("cardId")`). Faltam três peças:
(P1) `POST /api/imports` NÃO encaminha `cardId` — o lote é montado sem ele (`routers/imports.py`);
(P2) a deduplicação IGNORA `cardId` (`domain/dedup.py::transaction_hash` e o agrupamento por
     `accountId`) — compras de cartão têm `accountId=""`, então dois cartões diferentes com a mesma
     data/valor/descrição viram "duplicata";
(P3) o parser de PDF (`domain/pdf.py::parse_linhas`) é de EXTRATO BANCÁRIO — não conhece linhas de
     fatura (Vencimento, Fechamento, Limite, Pagamento mínimo, Encargos, Total da fatura) nem
     parcelas (`PARCELA 03/10`).

DEPENDÊNCIA
docs/plano-fatura-cartao.md (D1=A + §11). Sem ele a fatura importada nasce quitada.

REGRAS DO PROJETO
- Código e comentários em pt-BR, no estilo existente; sem reescrever o que já funciona.
- Paridade front x back: `dedup.py` <-> `src/lib/importDedup.ts` (testes de paridade).
- Alembic é a fonte do schema; `create_all` não altera tabela existente. Este plano NÃO muda schema.
- Não avançar de fase com teste vermelho.

COMO EXECUTAR
1. FASE 0: encaminhar `cardId` no lote (P1) e dedup por "conta ou cartão" (P2) + paridade TS.
2. FASE 1: `domain/pdf.py` ganha o MODO FATURA (ignora resumo; usa o ano do ciclo; opcional parcelas).
3. FASE 2: teste do fluxo ponta a ponta (PDF de fatura -> compras no cartão, ImportJob, sem mexer saldo).
4. FASE 3: `ImportFileModal` com destino "Conta / Cartão" + card "Fatura do cartão (PDF)" na
   página de Importações; envia `cardId` e não `accountId`.
5. FASE 4: documentação.
Para cada item: altere os arquivos indicados, escreva/ajuste os testes e rode
    npm run test:backend      # backend
    npm run verify            # frontend + smoke + build
Não avance de fase com teste vermelho. Marque o checklist do §10.

RESULTADO ESPERADO
- O PDF da fatura vira COMPRAS no cartão (não um lançamento de conta), com o mesmo recibo
  (`ImportJob`) e a mesma categorização do arquivo.
- Duas faturas do MESMO ciclo não duplicam (dedup por hash/similaridade com `cardId`).
- O saldo da conta NÃO muda ao importar a fatura (a conta só é debitada no pagamento).
- Paridade front x back do hash de deduplicação mantida.
```

## §1 — Diagnóstico (evidências no código)

**O que já existe (a favor).**

| Peça | Onde | Estado |
|---|---|---|
| Ler PDF no servidor | `backend/app/domain/pdf.py::extrair_texto` + `routers/imports.py::preview_pdf` (`POST /api/imports/pdf`) | ✅ |
| Molde com `cardId` | `backend/app/domain/ingest.py` L87-90 (`normalizar(..., card_id=...)`) | ✅ |
| Fluxo com `cardId` | `backend/app/domain/ingest.py` L529 (`card_id=lote.get("cardId")`) | ✅ |
| Fatura derivada das compras | `backend/app/domain/statements.py::card_purchases` (L63-69) | ✅ |
| Formato `PDF` na tela | `src/components/import/ImportFileModal.tsx` (L19) + `ImportPage.tsx` (`kind: 'pdf'`) | ✅ |
| Parcelas no contrato | `Transaction.installmentGroup/Number/Total` (`src/types/index.ts`) | ✅ |

**P1 — `POST /api/imports` não encaminha `cardId`.**
`routers/imports.py::import_transactions` (L58-91) monta o lote com `workspaceId`, `format`, `meta`,
`items` — **sem** `cardId`. O molde e o fluxo esperam o campo, mas o HTTP não o entrega.
Correção: aceitar `cardId` no corpo, repassar ao lote e validar **"conta OU cartão"** (nunca os dois
vazios).

**P2 — a deduplicação ignora `cardId`.**
`backend/app/domain/dedup.py::transaction_hash` (L43-58) usa
`workspace|accountId|date|amount|description`; `find_duplicate` (L100-104) agrupa por `accountId`.
Compras de cartão têm `accountId=""` → **dois cartões diferentes** com mesma data/valor/descrição
viram "duplicata"; e a busca por similaridade compara cartões entre si. Correção: chave
"conta ou cartão" (`accountId or cardId`) no hash **e** no agrupamento, com o espelho
`src/lib/importDedup.ts::transactionHash` (L63-66) e testes de paridade.
> Isso já afeta o **Open Finance** hoje, não só a fatura em PDF.

**P3 — o parser de PDF é de extrato bancário.**
`backend/app/domain/pdf.py::parse_linhas` (L108-155) exige **data no início** + **valor no fim** e
ignora cabeçalhos por `NAO_E_LANCAMENTO` (L35-39: `saldo|total|resumo|extrato|...|limite|disponivel`).
Fatura de cartão traz palavras que ele **não** conhece — `Vencimento`, `Fechamento`, `Pagamento
minimo`, `Encargos`, `Juros rotativo`, `Total desta fatura`, `Compras no Brasil/Exterior` — além de
parcelas (`PARCELA 03/10`) e, às vezes, datas `dd/mm` **sem ano**. Sem o modo fatura, o resumo entra
como despesa.

**P4 — risco de duplicação com o Open Finance.**
Se o cartão está conectado (compras já sincronizadas) e o usuário importa o PDF, a dedup cobre parte
(hash/similaridade), mas o PDF não traz `externalId`. Mitigação: aviso na tela + a dedup do P2.

---

## §2 — Decisões já tomadas (não rediscutir)

| # | Decisão | Como fica |
|---|---|---|
| **I1** | Destino do lote | O lote da fatura vai para **um cartão** (`cardId`), com `accountId` vazio. A conta só é debitada no **pagamento da fatura** (`docs/plano-fatura-cartao.md` D2). |
| **I2** | O que a importação cria | **Compras** (lançamentos `expense` no cartão). A fatura continua **derivada** (`domain/statements.py`); **não** se cria um lançamento de "fatura". |
| **I3** | Linha "PAGAMENTO" da fatura | É **ignorada** (vira `ignoradas`). O pagamento é a ação "Pagar fatura" (`POST /api/statements/pay`), nunca a importação. |
| **I4** | Escolha do cartão | **Seletor na tela** (como o de conta hoje) — nada de adivinhar por `last4`/nome no PDF. |
| **I5** | Parser | **Conservador**: o que não casar vira `ignoradas`; a **prévia** (que já existe) é onde o usuário confere antes de gravar. |
| **I6** | Sem migração | Nenhuma alteração de schema. Colunas (`cardId`, parcelas) já existem. |
| **I7** | Sem OCR | PDF digitalizado (imagem) continua respondendo 422 explicando (comportamento atual). |

---

## §3 — Como o dado atravessa as camadas (a tétrade)

```
COLETA  (servidor)          MOLDE (puro)        FLUXO (ingerir_candidatos)         CÁLCULOS
POST /api/imports/pdf  ──►  normalizar     ──►  dedup -> categorizar -> criar  ──► dedup
(extrair_texto +            com card_id        -> ImportJob -> pareamento          categorização
 modo fatura)                                                                    pareamento
                                                                                  saldo: NÃO (§D2)
```

- **Coleta**: `pdf.py` (modo fatura) produz `{date, description, amount, type}` por compra.
- **Molde**: `normalizar(..., card_id=...)` põe `cardId` e garante a forma canônica.
- **Fluxo**: `ingerir_candidatos` faz o resto, **igual ao arquivo** (mesmo recibo, mesma categorização).
- **Cálculos**: dedup/categorização/pareamento valem; **saldo não** (o cartão debita na fatura).
  A fatura (ciclo, `openAmount`, limite) é calculada por `domain/statements.py` — fora do fluxo.

## §4 — Fase 0: pré-requisitos (P1 e P2)

**0.1 `cardId` no lote (P1).**
- `backend/app/routers/imports.py::import_transactions`: ler `cardId` do payload, validar
  (**conta OU cartão** — nunca os dois vazios) e incluir no lote passado a `ingerir_lote`
  (`{"workspaceId", "cardId", "format", "meta", "items"}`).
- `backend/app/schemas.py` já gera o schema do `Transaction`; nada a mudar.
- Teste: `POST /api/imports` com `cardId` cria lançamentos com `cardId` preenchido e
  `accountId` vazio; sem `cardId` nem `accountId` → **422**.

**0.2 Dedup por "conta ou cartão" (P2).**
- `backend/app/domain/dedup.py`:
  - `transaction_hash`: trocar `accountId` por **`accountId or cardId`** (chave do "portador").
  - `find_duplicate`: agrupar por essa mesma chave (hoje `item.get("accountId") == candidate.get("accountId")`).
  - Comentário explicando: compra de cartão não tem `accountId`; sem o `cardId` no hash, dois cartões
    colidem.
- Espelho: `src/lib/importDedup.ts::transactionHash` (L63-66) com a MESMA regra.
- Testes: paridade Python ⇄ TS com vetores que incluam `cardId`; caso "dois cartões, mesma compra" não
  é duplicata; caso "mesmo cartão, mesma compra" é duplicata.

---

## §5 — Fase 1: modo fatura no leitor de PDF (P3)

**1.1 `backend/app/domain/pdf.py`**
- Adicionar as palavras de **resumo de fatura** ao `NAO_E_LANCAMENTO` (ou a um conjunto próprio do
  modo fatura): `vencimento`, `fechamento`, `pagamento minimo`, `pagamento efetuado`,
  `encargos`, `juros`, `iof`, `anuidade`, `total desta fatura`, `total dos lancamentos`,
  `compras no brasil`, `compras no exterior`, `limite`, `disponivel`, `proxima fatura`,
  `saldo anterior`, `resumo`.
- Nova função `parse_linhas_fatura(texto, ano_padrao=None) -> (lancamentos, ignoradas)`:
  - **reusa** as regras conservadoras de data/valor do `parse_linhas`;
  - ignora linhas de resumo (acima) e a linha de **PAGAMENTO** (I3);
  - quando a data vier **sem ano** (`dd/mm`), usa o **ano do ciclo** (parâmetro `ano_padrao`,
    derivado do mês de referência) em vez do ano corrente — evita compra de janeiro cair no ciclo errado;
  - **opcional (se der)**: reconhecer `PARCELA n/m` (ou `n/m` antes do valor) e devolver
    `installmentNumber`/`installmentTotal` + um `installmentGroup` determinístico (ex.:
    `cardId|descricao_normalizada|total|primeira_data`), para o parcelamento aparecer na tela de
    Parcelas. Se ficar arriscado, deixar de fora e registrar como melhoria.
- `routers/imports.py::preview_pdf`: aceitar um parâmetro `modo` (`extrato` | `fatura`) e chamar o
  parser correspondente; devolver as mesmas chaves (`date`, `description`, `amount`, `type` [+ parcelas]).
- Testes (`backend/tests/test_pdf.py`): amostra de fatura (Vencimento/Fechamento/Limite/Pagamento/
  Encargos) → só as compras saem; linha de PAGAMENTO ignorada; `dd/mm` sem ano usa o ano do ciclo.

---

## §6 — Fase 2: o fluxo ponta a ponta (sem tocar no saldo)

- Teste em `backend/tests/test_fluxo_provedor.py` (ou `test_ingest.py`):
  1. cria conta + cartão;
  2. `POST /api/imports` com `cardId` e itens de fatura;
  3. compras criadas com `cardId`, `accountId=""`, **saldo da conta inalterado**;
  4. `ImportJob` com `imported`/`levels`/`ignored` preenchidos;
  5. importar o MESMO lote de novo → duplicatas (não duplica compras).
- Garantir que `apply_effect` **não** roda para `cardId` (depende de `docs/plano-fatura-cartao.md`
  Fase 2.3; se ele ainda não foi feito, o teste documenta o comportamento esperado e falha até lá —
  por isso a ordem do **§12**).

## §7 — Fase 3: tela (destino Conta/Cartão + botão "Fatura do cartão")

**3.1 Tipo do lote.** `src/types/index.ts`:
- `ImportBatchItem` ganha `cardId?: string` (já tem `accountId?`).
- `importTransactionsRequest` (`src/services/imports.ts`) passa a aceitar `cardId` no payload.

**3.2 `src/components/import/ImportFileModal.tsx`**
- Novo estado `destino: 'account' | 'card'` (+ `cardId`).
- O seletor atual "Conta de destino" (L330-334 e L438-441) vira um **destino** com duas opções:
  "Conta" (select de contas) ou "Cartão" (select de `cards`).
- `handleImport` (L267-294) envia `cardId` **ou** `accountId` (nunca os dois; para cartão,
  `accountId` ausente).
- A prévia (`decisions`, L237) continua usando `resolveCategory(..., categoryKeywords)` — sem mudança.
- Prop nova `destinoPadrao?: 'account' | 'card'` para o botão já abrir no modo fatura.

**3.3 `src/pages/ImportPage.tsx`**
- `FormatKind` ganha `'fatura'`; novo item em `FORMATS`:
  `{ title: 'Fatura do cartão', desc: 'PDF da fatura (compras do cartão)', icon: 'creditCard', color: '...', kind: 'fatura' }`.
- `handleCard('fatura', ...)` abre o `ImportFileModal` com `format="PDF"` e `destinoPadrao="card"`.
- Aviso quando o cartão escolhido tem `externalId` (Open Finance): "este cartão é sincronizado —
  importar o PDF pode duplicar compras" (P4).

**3.4 Testes (frontend)**
- `ImportFileModal`: destino "Cartão" envia `cardId` e **não** `accountId`; destino "Conta" mantém o comportamento.
- `ImportPage`: o card "Fatura do cartão" abre o modal no modo cartão (smoke já renderiza a página).

---

## §8 — Fase 4: documentação

- `docs/operacao.md`: nova subseção "Importar a fatura do cartão (PDF)" — o que vira compra, o que é
  ignorado (pagamento/resumo), que o **saldo não muda**, e o aviso de cartão sincronizado.
- `docs/frontend.md`: `ImportFileModal` com destino Conta/Cartão; novo card na página de Importações;
  nota de que a dedup passou a usar "conta ou cartão".
- `backend/README.md`: `POST /api/imports` aceita `cardId`; `POST /api/imports/pdf` aceita
  `modo=extrato|fatura`; dedup por conta-ou-cartão.
- `docs/migracoes.md`: **nada** (sem migração).

## §9 — Comandos de validação

```powershell
npm run test:backend                                   # pytest do backend (inclui test_pdf.py e paridade de dedup)
npm run verify                                         # frontend + smoke + build
backend\.venv\Scripts\python.exe -m alembic -c backend/alembic.ini check   # sem drift (não há migração)
```

> Os 5 testes de RLS só rodam com `RUN_DB_TESTS=1` e o `backend/.env` apontando para o banco real.
> Este plano **não** altera schema: `alembic check` deve continuar "No new upgrade operations detected".

---

## §10 — Checklist

- [x] Fase 0.1 `POST /api/imports` aceita e encaminha `cardId` (validação "conta ou cartão") + teste
- [x] Fase 0.2 dedup por "conta ou cartão" (`dedup.py` + `importDedup.ts`) + paridade + testes
- [x] Fase 1.1 `pdf.py` modo fatura (`parse_linhas_fatura`) + resumo/pagamento ignorados + ano do ciclo
- [x] Fase 1.2 `POST /api/imports/pdf` aceita `modo` (`extrato` | `fatura`) + testes (`test_pdf.py`)
- [x] Fase 1.3 (opcional) parcelas `n/m` → `installmentGroup/Number/Total`
- [x] Fase 2 teste ponta a ponta: fatura → compras no cartão, saldo intacto, reimportação = duplicada
- [x] Fase 3.1 `ImportBatchItem.cardId` + `importTransactionsRequest`
- [x] Fase 3.2 `ImportFileModal` com destino Conta/Cartão
- [x] Fase 3.3 card "Fatura do cartão" na `ImportPage` + aviso de cartão sincronizado
- [x] Fase 3.4 testes de frontend (helper puro `src/lib/importDestination.ts` + `importDestination.test.ts`
      e `importPdf.test.ts`; a renderização fica coberta pelo smoke — não há ambiente DOM no projeto)
- [x] Fase 4 documentação (`operacao.md`, `frontend.md`, `backend/README.md`)
- [x] `npm run test:backend` e `npm run verify` verdes; `alembic check` sem drift

---

## §11 — Riscos e cuidados

| Risco | Mitigação |
|---|---|
| Layouts de fatura variam muito por banco | Parser conservador (I5) + prévia obrigatória; o que não casar vira `ignoradas` |
| Resumo da fatura entrar como despesa | Fase 1.1: vocabulário de fatura no `NAO_E_LANCAMENTO`; teste com amostra real |
| Linha "PAGAMENTO" duplicar o pagamento | I3: ignorada; o pagamento é só `POST /api/statements/pay` |
| Duplicar compras já sincronizadas (Open Finance) | P2 (dedup com `cardId`) + aviso na tela (3.3) |
| Ano errado em `dd/mm` sem ano | Fase 1.1: usar o ano do ciclo (`ano_padrao`) |
| Saldo da conta mexido pela fatura | D2 do plano da fatura (`apply_effect` ignora `cardId`); Fase 2 prova |
| Fatura nascer "paga" | **Dependência**: executar o §12 na ordem (plano da fatura primeiro) |
| Dedup divergir entre Python e TypeScript | Teste de paridade em `test_dedup_parity.py` com vetores que incluem `cardId` |

---

## §12 — Dependências, ordem e referências cruzadas

**Depende de `docs/plano-fatura-cartao.md`** (D1=A). Sem ele:
- a fatura importada nasce "paga" (as compras `paid` fazem `build_statement` considerá-la quitada);
- `openAmount`/limite/passivo ficam zerados (§11 daquele plano);
- o pagamento da fatura não persiste (F1/F2).

**Ordem recomendada de execução:**

1. `docs/plano-fatura-cartao.md` — Fase 1 (religar o cliente) e Fase 2 (semântica D1=A), com testes.
2. `docs/plano-fatura-cartao.md` — §11 (cartão nos totais), para a fatura importada aparecer correta.
3. **Este plano** — Fase 0 (P1/P2), Fase 1 (PDF modo fatura), Fase 2 (fluxo), Fase 3 (tela), Fase 4 (docs).

> **Nota:** a **Fase 0 (P1/P2)** não depende de nada e já melhora o **Open Finance** hoje (dedup de
> compras de cartão). Se preferir, pode ser entregue isolada, antes de tudo.

**Referências cruzadas:**
- `docs/plano-fatura-cartao.md` — semântica da fatura (D1=A), pagamento idempotente, cartão nos totais.
- `docs/plano-unificacao-importacao.md` — a tétrade (coleta/molde/fluxo/cálculos) e o `ingest.py`.
- `docs/plano-dicionario-categorias.md` — o dicionário `categoryKeywords` usado na prévia/categorização.





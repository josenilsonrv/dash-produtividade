# Plano — Unificação do tratamento de dados importados (coleta × molde × fluxo)

> **Documento de execução.** Contém o diagnóstico, as decisões já tomadas e as fases com
> arquivos e testes. Serve para executar o plano em outro momento, sem depender do histórico
> da conversa. Leia a seção **§0 — Como usar** antes de começar.

---

## §0 — Como usar

1. Leia **§1 (princípio)** e **§2 (decisões já tomadas)** — são as regras que não se discutem durante a execução.
2. Rode a **Fase 1** por inteiro (é pequena e independente) antes de encostar na Fase 2.
3. Cada fase tem **arquivos**, **testes obrigatórios** e os critérios de aceite estão em **§6**.
4. Ao terminar qualquer fase, rode **§7 (comandos de validação)**. Nada é "pronto" sem os testes verdes.
5. Coleta × tratamento: leia **§10** antes de mexer em parsing ou em `POST /api/imports`.
6. Mapeamento de colunas (CSV/Excel): leia **§13** antes de mexer na modal de importação.

### §0.1 — Prompt pronto para colar

```
Você vai executar o plano descrito em docs/plano-unificacao-importacao.md.

MISSÃO
Unificar o tratamento dos dados importados (arquivo, Mercado Pago, Open Finance):
"recolha por origem; tratamento único". A coleta continua adaptada por fonte; o resto
(molde de normalização, deduplicação, categorização, saldo, pareamento, ImportJob e
conciliação) passa a ter UM único caminho.

REGRAS DO PROJETO (não rediscutir — ver §2 do documento)
- Nenhuma regra pode decidir por FORMATO; decide por comportamento
  (Account.balanceSource, "existem duas pontas?", is_imported).
- Ponta dupla = transfer (neutro em receitas/despesas e no saldo geral).
  Ponta simples = receita/despesa (o dinheiro entrou/saiu do sistema).
- Código e comentários em pt-BR, seguindo o estilo existente; sem reescrever o que já funciona.
- Uma fase por vez, na ordem: Fase 1 → 2 → 3 → 4 (§5 e §9).

COMO EXECUTAR
1. Comece pela Fase 1 (§5) e implemente item por item.
2. Para cada item: altere os arquivos indicados, escreva/ajuste os testes listados e rode
   as validações (§7): `npm run test:backend` (se tocar backend) e `npm run verify` (se tocar frontend).
3. Não avance de fase com testes vermelhos. Marque o checklist do §9 conforme concluir.
4. Na Fase 2 (molde + fluxo), ligue uma origem por vez: Open Finance → Mercado Pago → arquivo,
   rodando os testes entre cada uma.
5. Mantenha o comportamento atual onde o plano não pede mudança (ex.: a prévia do arquivo
   continua no cliente; só a gravação vai para o servidor).

RESULTADO ESPERADO
- O mesmo fato importado por arquivo, MP ou OF produz o MESMO resultado (§6).
- Desfazer confere o lote, respeita o balanceSource e não permite reimportação.
- Um lugar para cada cálculo e uma regra única para documentar.
```

---



## §1 — Princípio

> **Recolha por origem; tratamento único.**
> Cada fonte (arquivo, Pluggy, Mercado Pago) tem apenas um **adaptador de coleta**.
> Depois que o dado entra, **todos passam pelo mesmo caminho**: mesma validação, mesma
> duplicação, mesma categorização, mesmo pareamento, mesma regra de saldo e mesmo Histórico.

**Corolário:** nenhuma regra pode decidir por **formato** ("se é Open Finance, faça X").
Regra decide por **comportamento**:
- o saldo vem do app ou da instituição? → `Account.balanceSource`
- as duas pontas da transferência existem no app? → ponta dupla × ponta simples
- o lançamento veio de fora? → `is_imported` (`source` ∉ fontes internas)
- a **remoção** também é um caminho único (não há ramo por formato — ver **§11**).

---

## §2 — Decisões já tomadas (não rediscutir)

### 2.1 Transferência — ponta dupla × ponta simples (§47)

| Pontas conhecidas | Tratamento | Entra em Receitas/Despesas? | Muda o saldo geral? |
|---|---|---|---|
| **Duas** (as duas contas estão no app) | `transfer` (`accountId` = origem, `toAccountId` = destino) | **Não** — o dinheiro só mudou de lugar | **Não** (sai de uma, entra na outra) |
| **Uma só** (a outra carteira **não existe** no app) | **receita** (entrou) ou **despesa** (saiu), rotulada com a categoria "Transferências" | **Sim** — não há como anular a entrada/saída | **Sim** (muda o patrimônio rastreado) |

**Regra canônica:** ponta simples **é receita/despesa** (não é `transfer`).
O valor entrou ou saiu do sistema; o outro lado não existe para cancelar.

### 2.2 Quem manda no saldo (§48)

| `Account.balanceSource` | Significado | Como o saldo se mantém |
|---|---|---|
| `"app"` (default) | o app **calcula** (soma os lançamentos) | `apply_effect` / `adjust_account` |
| `"institution"` | o **banco** informa (Open Finance) | foto do banco (`conciliar`), com âncora de divergência (§51) |

- Conta do **Open Finance** = `institution` (`domain/openfinance.py`).
- Conta do **Mercado Pago** = `app` (`domain/mercadopago.py::mapear_conta` não define → default).
- Conta **manual** e **arquivo** = `app`.
- **`adjust_account` já ignora** conta `institution` (`domain/balances.py`). Nada mais deve
  decidir por formato.

### 2.3 Categorização — a ordem (e o que é persistido)

Ordem única: **regra persistida → categoria do provedor (quando houver) → palavras-chave**.

| Camada | Onde | Persistido? |
|---|---|---|
| Categorias | tabela `categories` (`categoryKey` = chave estável) | **Sim** |
| Regras por contraparte | tabela `categoryRules` (`matchKey`, `aliases`, `counterpartyId`) | **Sim** |
| Decisão de cada lançamento | `transactions.categoryId` / `categorySource` / `counterparties` | **Sim** |
| Dicionário de palavras-chave | `domain/naming.py::PALAVRAS_POR_CATEGORIA` (+ espelho `src/lib/categorizer.ts`) | **Não** (código) |
| De/para de categoria do banco | `domain/openfinance.py::CATEGORIAS_POR_NOME` | **Não** (código) |

`categorySource` gravado hoje: `rule`, `provider` (só Open Finance), `keyword`, `manual`, `""`.
`learned` e `fallback` existem em `src/types/index.ts` e no cliente, mas **o backend não os grava**.

### 2.4 Histórico — o que o `ImportJob` é

- `transactionIds` = lançamentos criados pelo lote → base do **Desfazer**.
- `possibleItems` = linhas separadas para a **Conciliação** (nunca entram sozinhas).
- `levels` = contagem por nível de duplicidade (`externalId`/`fitid`/`hash`/`similar`).
- **Desfazer**: atômico no servidor (`POST /api/imports/{id}/undo`), grava `ignoredMovements`
  para o provedor não recriar.

---

## §3 — Diagnóstico (estado atual, com evidências)

O tratamento está **espalhado** e decidido por **formato**:

| Aspecto do tratamento | Arquivo | Mercado Pago | Open Finance |
|---|---|---|---|
| Quem monta o `ImportJob` | Cliente (`POST /api/importJobs`) | Servidor | Servidor |
| Deduplicação | Cliente (`lib/importDedup.ts`) | Servidor (`domain/dedup.py`) | Servidor |
| Efeito/recálculo do saldo | `apply_effect` (cliente) | `_saldo_das_movimentacoes` | `conciliar` (foto do banco) |
| Desfazer devolve saldo? | Sim | **Não (bug)** | Não |
| Pareamento de transferências | **Não dispara** | **Não dispara** | Dispara |
| `levels` no `ImportJob` | Preenchido | **Vazio** | **Vazio** |
| "Ignorados" | — | somado em `duplicates` | — |
| `found` | linhas do arquivo | criados+pulados+ignorados | criados+pulados |
| Ponta simples (§47) | receita/despesa ✅ | receita/despesa ✅ | receita/despesa ✅ |
| Ponta dupla (§47) | **solta** ❌ | **solta** ❌ | `transfer` ✅ |

### Problemas numerados (com evidência)

**P1 — Desfazer decide o saldo pelo FORMATO, não pelo `balanceSource`.**
`backend/app/routers/imports.py` L296: `reverte_saldo = format not in {"Open Finance","Mercado Pago"}`.
- OF: a conta é `institution` → o `apply_effect` já seria no-op; o `if` é **redundante**.
- MP: a conta é `app` → o `apply_effect` **deveria** ajustar; o `if` **impede**.
- **Consequência:** desfazer um lote do MP apaga os lançamentos e **não** corrige o saldo
  (que fica errado até a próxima sincronização recalcular). Contraste: apagar **um** lançamento
  do MP (`routers/transactions.py` L180) **ajusta** o saldo. Mesmo dado, dois comportamentos.

**P2 — O `undo` não confere se os lançamentos são do lote.**
`imports.py` L300-314 percorre `job.transactionIds` **sem** validar `row.importJobId == job.id`.

**P3 — `importJobs` é gravável pelo CRUD genérico.**
`backend/app/routers/generic.py` L29-40 (`DOMAIN_MANAGED`) não inclui `importJobs`. Combinado
com P2, permite criar um lote apontando para lançamentos arbitrários do próprio workspace e
"desfazê-los" (apaga sem reverter saldo).

**P4 — Perda do `absorbedExternalIds` no desfazer.**
`domain/matching.py` L120-123: a perna absorvida é **deletada** e seu `externalId` fica no
sobrevivente. No `undo`, ids que não existem mais são ignorados → o `externalId` absorvido
**não** entra em `ignoredMovements` → pode ser reimportado na próxima sincronização.

**P5 — Pareamento só é disparado pelo Open Finance.**
`openfinance.py` L432 e `maintenance.py` L111 (Reprocessar). Nem `routers/imports.py` nem
`routers/mercadopago.py` nem o cliente chamam `parear_workspace`.
- Ponta dupla por **arquivo**: fica como despesa + receita soltas → **infla os totais** até
  alguém rodar um sync de OF ou o "Reprocessar".
- Agravante: a dedup cruzada do cliente (`classifyCandidatesCruzado`, `importDedup.ts` L226-240)
  pode **segurar a segunda ponta** como "possível correspondência" (valor ±1 centavo, data ≤3
  dias, descrição ≥0,6) — ela vai para a Conciliação em vez de ser importada.

**P6 — Dois (na verdade três) motores de deduplicação.**
`domain/dedup.py` (servidor) e `lib/importDedup.ts` (cliente) + o espelho em `.smoke/`.
O teste `backend/tests/test_dedup_parity.py` existe justamente porque os dois precisam produzir
o **mesmo** resultado.

**P7 — `ImportJob` inconsistente entre origens:** `levels` vazio em MP/OF; "ignorados" somado em
`duplicates` no MP (`mercadopago.py` L454-456); `found` com definição diferente.

**P8 — Totais de receitas/despesas inline e repetidos.**
`src/pages/DashboardPage.tsx` L37-45, L94-96, L163-166; `src/pages/AccountsPage.tsx` L38-39;
`src/pages/AIAssistantPage.tsx` L30. A definição de "o que entra nos totais" (transfer é neutro)
está replicada — outros cálculos do projeto já são fonte única (`lib/installments.ts`,
`lib/creditCardStatements.ts`, `lib/patrimony.ts`, `lib/financialSeries.ts`).

**P9 — `_saldo_das_movimentacoes` é um cálculo preso no router.**
`routers/mercadopago.py` L313-343 — deveria viver em `domain/balances.py` (reuso + teste).

**P10 — `deleteImportJob` / `addImportJob` expostos e sem uso.**
`src/context/AppContext.tsx` L744-754 e `src/types/index.ts` L788-789.
`deleteImportJob` apaga **só o recibo** e deixa lançamentos órfãos.

**P11 — Documentação contraditória/desatualizada.**
`docs/operacao.md` §47: L480 diz "não é tratada como `transfer`" (correto), mas
L463-473 documenta "transferência de uma ponta" (contradiz). L455-458 afirma que "o pareamento
ainda não existe" — mas ele existe desde o §52.

**P12 — `PALAVRAS_POR_CATEGORIA` duplicado.**
`domain/naming.py` L52 e `src/lib/categorizer.ts` (espelho no cliente) — mesma dívida de P6.

---

## §4 — Arquitetura-alvo

```
[1. COLETA por origem]      →   [2. MOLDE]            →   [3. FLUXO único]         → sistema
OFX / CSV / Excel / PDF          normaliza para o         regras + cálculos        (saldo,
Pluggy / Mercado Pago            contrato canônico                                 totais,
(e só isto muda por fonte)       (puro, sem banco)                                 Histórico)
```

### 4.1 O MOLDE (`backend/app/domain/ingest.py`)

Função **pura** que recebe o que a fonte coletou (cada uma num formato) e devolve **sempre a
mesma forma**. Não decide nada, não grava nada, não toca banco/rede.

Contrato canônico (todos os campos obrigatórios, salvo indicado):

```python
Candidato = {
  # identidade -> dedup (externalId > fitid > hash > similar)
  "externalId": str | None,
  "fitid": str | None,
  # fatos
  "date": str,            # SEMPRE "YYYY-MM-DD"
  "amount": float,        # SEMPRE positivo (> 0)
  "type": "income" | "expense",
  "status": "paid" | "pending",
  "description": str,     # normalizada/limitada
  "originalDescription": str,   # o texto da fonte (§53) — nunca se perde
  # destino
  "accountId": str | None,
  "cardId": str | None,
  # rastro (§45/§46)
  "source": str,          # ofx | csv | xlsx | pdf | openfinance | mercadopago
  "counterparties": list[dict],   # kind/name/source/confidence/id
  # opcional
  "categoryHint": str | None,     # categoria que o PROVEDOR mandou (Open Finance)
  "installments": dict | None,    # {total, amount} quando a fonte informa
}

Lote = { "workspaceId": str, "file": str, "format": str, "source": str, "items": [Candidato] }
```

**Transformações do molde (sempre as mesmas):**
1. Data → `YYYY-MM-DD` (a Pluggy manda ISO com hora; o OFX manda `YYYYMMDDHHMMSS`).
2. Valor → **positivo**; o **sinal vira `type`** (Pluggy/OFX: pelo sinal; MP: pelo papel
   pagador/recebedor; PDF: marcador `D`/`C` ou palavra de entrada).
3. Descrição → limpa/limitada; `originalDescription` preservado.
4. `status` → `POSTED`/`approved` → `paid`; `PENDING` → `pending`.
5. Identidade preenchida quando existir (`externalId` do provedor; `fitid` do OFX).
6. `source` derivada do formato (`lib/transactionSource.ts::SOURCE_BY_FORMAT`).
7. Contrapartes no contrato canônico (`domain/categorization.py::contraparte` /
   `contrapartes_unicas`).

**Saídas de hoje que o molde unifica** (elas não são iguais!):

| Fonte | Quem monta hoje | O que falta |
|---|---|---|
| Mercado Pago | `domain/mercadopago.py::mapear_pagamento` | quase canônica |
| Open Finance | `domain/openfinance.py::mapear_transacao` | quase canônica |
| PDF | `domain/pdf.py::parse_linhas` | só `{date, description, amount, type}` |
| OFX | `src/lib/ofx.ts::parseOfx` | só `{date, amount, description, type, fitid}` |
| CSV / Excel | `ImportFileModal.tsx` (monta na hora de salvar) | **sem normalização nenhuma** |

### 4.2 O FLUXO (`ingerir_lote`, no mesmo módulo)

```
ingerir_lote(db, lote) -> ResultadoImportacao
  1. normalizar        -> o MOLDE
  2. deduplicar        -> externalId -> fitid -> hash -> similar (+ entre contas)
  3. categorizar       -> regra -> provedor -> palavra-chave
  4. criar lançamentos -> source, importJobId, status
  5. aplicar saldo     -> apply_effect  (decide por balanceSource)
  6. gerar o ImportJob -> contadores, levels, possibleItems
  7. parear            -> parear_workspace (ponta dupla -> transfer)
  8. conciliação       -> possibleItems ficam para o usuário decidir
```

Quase tudo **já existe e está testado** — o refactor é **parar de colar as peças em 3 lugares**
(`routers/imports.py`, `routers/openfinance.py`, `routers/mercadopago.py`) e colar **uma vez só**:
`classificar_candidatos`, `possiveis_entre_contas`, `item_de_conciliacao` (`domain/dedup.py`);
`categoria_por_regra` (`domain/categorization.py`); `apply_effect` (`domain/balances.py`);
`parear_workspace` (`domain/matching.py`).

### 4.3 Inventário — REGRAS (decisões)

| Regra | Hoje em | Destino |
|---|---|---|
| Duplicidade (+ cruzada) | `domain/dedup.py` + `lib/importDedup.ts` | **Fluxo** (servidor) — cliente só prévia |
| Categorização (ordem) | `routers/mercadopago.py` L249-270, `routers/openfinance.py` L259-276, `lib/categorizer.ts` | **Fluxo** |
| Ponta dupla × simples (§47) | `domain/matching.py` | **Fluxo** |
| Pareamento (regras) | `domain/matching.py` | **Fluxo** (disparo) + `matching` |
| Quem manda no saldo (§48) | `domain/balances.py` | **Fluxo** (aplicação) |
| Desfazer (o que não volta) | `domain/ignored.py` + `routers/imports.py` | **Fluxo** |
| Conciliação (`possibleItems`) | `domain/dedup.py` + `ReconciliationPage` | **Fluxo** + tela |
| Fatos × editáveis (§50) | `domain/provenance.py` | Mantém ✅ |

### 4.4 Inventário — CÁLCULOS (números derivados)

| Cálculo | Hoje em | Destino |
|---|---|---|
| Efeito de um lançamento no saldo | `domain/balances.py::apply_effect` | Mantém ✅ |
| **Saldo derivado da conta (MP)** | `routers/mercadopago.py::_saldo_das_movimentacoes` | **Extrair** → `domain/balances.py` |
| Divergência de saldo (§51) | `domain/divergence.py` | Mantém ✅ |
| **Totais de receitas/despesas** | inline em `DashboardPage`/`AccountsPage`/`AIAssistantPage` | **Fonte única** (`src/lib/totals.ts`) |
| Parcelamentos | `lib/installments.ts` | Mantém ✅ |
| Fatura aberta de cartão | `lib/creditCardStatements.ts` | Mantém ✅ |
| Patrimônio líquido | `lib/patrimony.ts` | Mantém ✅ |
| Séries / previsto | `lib/financialSeries.ts` | Mantém ✅ |

---

## §5 — Fases

### Fase 1 — Blindagem (integridade) · pequena e independente

**1.1 `undo` decide o saldo por `balanceSource` (corrige P1).**
Em `backend/app/routers/imports.py` (`undo_import`, L279-317):
- Remover a variável `reverte_saldo` (L296) e o `if` (L311).
- Chamar **sempre** `apply_effect(db, row.to_dict(), -1)` — o `adjust_account`
  (`domain/balances.py` L32) já ignora conta `institution`.
- Atualizar o comentário (L293-296) para explicar que a decisão é do `balanceSource`.

**1.2 O `undo` só remove o que é do lote (corrige P2).**
- No laço, **pular** (sem contar em `removed`) quando `row.importJobId != job.id`.

**1.3 Preservar `absorbedExternalIds` no desfazer (corrige P4).**
- Antes de apagar, incluir `row.absorbedExternalIds` na lista passada a `registrar_desfeitos`.

**1.4 `importJobs` somente-leitura no CRUD genérico (corrige P3).**
- `backend/app/routers/generic.py` L32-40: adicionar `"importJobs"` a `DOMAIN_MANAGED`.
- Conferir que o `GET` genérico continua servindo a lista.

**1.5 Remover `addImportJob` / `deleteImportJob` (corrige P10).**
- `src/context/AppContext.tsx` (definições L744-754, uso no `value` L989-990 e L1010) e
  `src/types/index.ts` L787-789. Antes, um `grep` global para confirmar que não há consumidor.

**1.6 Extrair `_saldo_das_movimentacoes` (corrige P9).**
- Mover para `domain/balances.py::saldo_das_movimentacoes(db, account_id)` (puro, com teste).
- `routers/mercadopago.py` (sync L420 e webhook L558) passam a importar de lá.

**1.7 Remoção agnóstica à fonte (ver §11).**
- Garantir que o `undo` **não** ramifica por formato em nenhum ponto de comportamento.
- Cálculos derivados coerentes após a remoção: saldo (por `balanceSource`), divergência (OF),
  totais, parcelamentos (MP) e fatura (OF).
- Teste **parametrizado por origem** (arquivo, MP, OF) conforme a tabela do §11.

**Testes da Fase 1 (backend):**
- Desfazer lote **Mercado Pago** → saldo da conta **cai** pelo valor do lote.
- Desfazer lote **Open Finance** → saldo da conta **não muda**.
- `undo` com `transactionIds` de outro lote → não remove, não conta em `removed`.
- `undo` de lote com perna absorvida → o `externalId` absorvido fica em `ignoredMovements`.
- `saldo_das_movimentacoes` extraído mantém o resultado anterior.
- Base: `backend/tests/test_api_domain.py` (`test_desfazer_importacao_reverte_saldos`) e
  `backend/tests/test_mercadopago.py` L730 como referência de setup.

### Fase 2 — O MOLDE e o FLUXO

**2.1 Criar `backend/app/domain/ingest.py`.**
- `normalizar(item, *, source, account_id, card_id) -> Candidato` (o MOLDE — §4.1).
- `ingerir_lote(db, lote) -> ResultadoImportacao` (o FLUXO — §4.2), extraindo a orquestração de
  `routers/imports.py` sem mudar o comportamento atual.
- Manter tudo puro no que der; o que toca banco entra em `ingerir_lote`.

**2.2 Ligar o Open Finance.**
- `routers/openfinance.py`: a **coleta** continua (contas/cartões + `conciliar` do saldo do
  banco), mas os lançamentos passam a sair por `ingerir_lote` com `source="openfinance"`.
- O pareamento deixa de ser chamado no router (passa para o fluxo).

**2.3 Ligar o Mercado Pago.**
- `routers/mercadopago.py`: idem, com `source="mercadopago"`.
- **Ordem obrigatória:** parear **antes** de qualquer recálculo de saldo.
- Decisão: o saldo da conta `app` passa a ser mantido por `apply_effect` (flujo). O
  `saldo_das_movimentacoes` (1.6) fica para verificação/manutenção, não para o caminho normal.

**2.4 Ligar o import por arquivo (o passo mais sensível).**
- `src/components/import/ImportFileModal.tsx`: **a prévia continua** (parse + mapeamento +
  edição de categoria por linha). Ao confirmar, enviar o lote para `POST /api/imports`
  (`{ workspaceId, meta:{file,format}, items:[...] }`).
- `src/context/AppContext.tsx::importTransactions`: passa a ser assíncrono (chama a API e
  recarrega as coleções). O modal passa a `await` para exibir o resumo.
- O `POST /api/imports` (servidor) passa a chamar `ingerir_lote`.

**2.5 Padronizar o `ImportJob` (corrige P7).**
- `levels` calculado **sempre** (`summarize_levels`), inclusive em MP/OF.
- Novo campo `ignored` (migração Alembic em `backend/migrations/versions/`, modelo em
  `models.py`, tipo em `src/types/index.ts`) — "ignorados" deixa de ser somado em `duplicates`.
- `found` com uma definição única: candidatos considerados no lote.

**2.6 Aposentar a dedup do cliente (corrige P6).**
- O cliente para de **gravar** com `classifyCandidatesCruzado`. A prévia pode continuar usando
  a contagem como **estimativa**, deixando claro no comentário que a decisão é do servidor.
- (Opcional) endpoint de prévia no servidor, se a estimativa local divergir demais.

**2.7 (Opcional, alinhado ao princípio — P12)** transformar `PALAVRAS_POR_CATEGORIA` em **dado**
(tabela semeada) e decidir sobre `learned`/`fallback` (gravar no backend ou remover da união de
tipos). **Não é bloqueante.** → **Plano próprio (Caminho B): `docs/plano-dicionario-categorias.md`.**

**Testes da Fase 2:**
- Um teste **por adaptador** provando a **mesma saída canônica** (OFX, CSV, PDF, Pluggy, MP).
- Um teste do pipeline com adaptador falso: dedup → categoria → saldo → job → pareamento.
- **Equivalência entre origens:** o mesmo fato por arquivo, MP e OF produz o mesmo resultado
  (mesma categoria, mesmo saldo, mesmo tipo de job).
- Ponta dupla: por arquivo e por MP, o par vira `transfer` (não infla os totais).
- Idempotência: rodar duas vezes não duplica nem pareia de novo.

### Fase 3 — Cálculos de fonte única

**3.1 Criar `src/lib/totals.ts` (corrige P8).**
- `monthTotals(transactions, month)` e/ou `totalsByType(transactions, {type, month})`.
- A definição de **o que entra nos totais** fica **aqui**: `income`/`expense` **pagos**;
  `transfer` é **neutro** (nunca entra em receitas/despesas).
- Exportar também o par usado no gráfico (`receitas`, `despesas`, `saldo`).

**3.2 Migrar as telas para a fonte única.**
- `src/pages/DashboardPage.tsx` (L37-45, L94-96, L163-166), `src/pages/AccountsPage.tsx` (L38-39),
  `src/pages/AIAssistantPage.tsx` (L30). Verificar também as telas de Relatórios (`lib/reportSections.ts`).

**Testes da Fase 3:**
- `src/lib/totals.test.ts`: `transfer` é neutro; pendentes não entram; mês vazio = 0.

### Fase 4 — Histórico e documentação

**4.1 Colunas no Histórico (transparência).**
- `src/pages/ImportPage.tsx`: exibir **"Para conciliar"** (`possible`) e **"Erros"** (`errors`) e
  um *tooltip* com `levels`.

**4.2 Aviso no desfazer de lote de provedor.**
- No `ConfirmDialog` de `ImportPage.tsx`: quando o formato for de provedor, avisar que o saldo
  do banco **continuará** considerando aquelas movimentações.

**4.3 Corrigir a documentação (corrige P11 e §10).**
- `docs/operacao.md` §47: remover L463-473 ("transferência de uma ponta", que contradiz a
  decisão de L480) e atualizar L455-458 (o pareamento **existe**, §52).
- `backend/README.md` L455-465: corrigir a frase sobre o parse (ver **§10** — coleta no
  navegador, tratamento no servidor) e atualizar a pendência "aguardando o `await` na UI"
  quando a Fase 2.4 estiver concluída.

---

## §6 — Critérios de aceite

1. **Equivalência entre origens:** o mesmo fato vindo por arquivo, MP ou OF produz o **mesmo**
   resultado (categoria, saldo, tipo de job, pareamento).
2. **Nenhuma regra decide por formato** — só por `balanceSource`, "existem duas pontas?" e
   `is_imported`.
3. **Um lugar por cálculo** — nenhum total inline divergente entre telas.
4. **Ponta dupla** vira `transfer` em **todas** as origens; **ponta simples** é receita/despesa
   em todas (não infla indevidamente, porque o dinheiro realmente entrou/saiu do sistema).
5. **Desfazer** é atômico, confere o lote, respeita o `balanceSource` e não deixa rastro que
   permita reimportação.
6. Testes verdes em `npm run verify` e `npm run test:backend`.
7. **Remover um lote funciona igual para qualquer fonte** (§11): um único caminho, sem ramo por
   formato; o saldo segue o `balanceSource` e os cálculos derivados refletem a remoção.

---

## §7 — Comandos de validação

```bash
npm run test:backend        # pytest do backend
npm run test:frontend       # vitest
npm run smoke               # 33 telas + guardas (modo smoke determinístico)
npm run build               # tsc + bundle de produção
npm run verify              # frontend + smoke + build (o portão completo)
npm run start:backend       # sobe a API local (uvicorn, porta 8000)
```

> Regra: **nenhuma fase é "pronta"** sem `npm run test:backend` (se tocar backend) e
> `npm run verify` (se tocar frontend).

---

## §8 — Riscos e cuidados

| Risco | Mitigação |
|---|---|
| Migrar o import por arquivo quebra a **prévia síncrona** do modal | Manter o preview no cliente; só a **gravação** vai ao servidor (Fase 2.4) |
| Pareamento roda no **workspace inteiro** (custo com histórico grande) | Chamar após o import; se necessário, limitar por janela de datas |
| Ordem errada no MP (recalcular antes de parear) | Parear **antes** de ajustar/verificar o saldo |
| O `undo` do MP passa a mexer no saldo | É o **objetivo** (corrige P1); cobrir com teste dedicado |
| Divergência de comportamento ao ligar OF/MP no fluxo | Fazer **um por vez** (OF → MP → arquivo), com `npm run test:backend` entre cada um |
| `ignored`/`levels` exigem migração | Migração Alembic + `models.py` + `src/types/index.ts` no mesmo passo (2.5) |

---

## §9 — Ordem recomendada

**Fase 1 → Fase 2 → Fase 3 → Fase 4.**

A Fase 1 é blindagem de baixo risco que já corrige o bug do saldo no Desfazer.
A Fase 2 é o coração do princípio (molde + fluxo). As fases 3 e 4 são consequência —
e ficam triviais quando existe **uma** regra para documentar.

### Checklist de execução

- [x] Fase 1.1 `undo` por `balanceSource`
- [x] Fase 1.2 `undo` valida `importJobId`
- [x] Fase 1.3 `absorbedExternalIds` no desfazer
- [x] Fase 1.4 `importJobs` em `DOMAIN_MANAGED`
- [x] Fase 1.5 remover `addImportJob`/`deleteImportJob`
- [x] Fase 1.6 extrair `saldo_das_movimentacoes`
- [x] Fase 1.7/§11 remoção agnóstica à fonte + teste parametrizado
- [x] Fase 2.1 `domain/ingest.py` (molde + fluxo)
- [x] Fase 2.2 Open Finance no fluxo
- [x] Fase 2.3 Mercado Pago no fluxo
- [x] Fase 2.4 import por arquivo no fluxo
- [x] Fase 2.5 `ImportJob` padronizado (`levels`, `ignored`, `found`)
- [x] Fase 2.6 aposentar a dedup do cliente
- [x] Fase 3 `src/lib/totals.ts` + telas migradas
- [x] Fase 4 Histórico (colunas) + docs §47/§52
- [x] §10 `backend/README.md` corrigido (coleta no navegador × tratamento no servidor)
- [x] §13 mapeamento de colunas na modal + card Modelos removido + detecção por dados
- [x] `npm run verify` e `npm run test:backend` verdes (scripts do npm corrigidos com `scripts/python-do-venv.mjs`)

---

## §10 — Onde roda a coleta (decisão registrada)

**Decisão:** a **coleta permanece no navegador** para OFX, CSV e Excel; o **tratamento** inteiro
roda no servidor. O PDF é a **exceção já existente**: é lido no servidor
(`backend/app/domain/pdf.py` + `POST /api/imports/pdf`), que devolve as linhas **sem gravar** — e
o navegador apenas apresenta.

```
COLETA (navegador)             TRATAMENTO (servidor)
OFX / CSV / Excel  ─────────►  POST /api/imports  ──►  ingerir_lote()
PDF (servidor, só lê)  ──────►  (items já lidos)       (molde + fluxo)
Pluggy / Mercado Pago  ──────►  (já server-side)
```

**Por que:** o modal precisa das linhas **na hora** para mostrar a prévia, aplicar o
**mapeamento de colunas** e permitir **edição de categoria por linha**. O princípio (§1) exige
**tratamento** único — não "coleta" única: o parse é recolha e continua adaptado por formato.

**Regra derivada (vale para o executor):**
- O cliente **pode** ler e pré-visualizar; **nunca** decide duplicidade, categoria final, saldo
  ou pareamento.
- O cliente **não grava** lançamento nem `ImportJob` (Fase 2.4 e 2.6).
- `POST /api/imports` recebe **`items` já lidos** (JSON) — ele **processa**, não lê arquivo.
- Qualquer parser novo roda onde for mais simples; o **tratamento** é sempre `ingerir_lote`.

**Tensão documental a corrigir (P11).** O `backend/README.md` L461-465 afirma:

> "Os demais formatos (OFX/CSV/Excel) já rodam no servidor via `POST /api/imports`; falta a UI
> deixar de parsear no navegador."

Isso **não descreve o código**: o backend não lê OFX/CSV/Excel (não há `parse_ofx`/`parse_csv`, e
`backend/requirements.txt` não tem biblioteca de Excel); o único parser no servidor é o de PDF; e
o `POST /api/imports` recebe itens já parseados. **Ação obrigatória:** reescrever esse trecho para
refletir a decisão acima (ver Fase 4.3).

**Fora de escopo (conscientemente):** migrar a coleta para o servidor. Reavaliar apenas se surgir
necessidade de cliente "fino" (ex.: outro app consumindo a API sem parser próprio).

---

## §11 — Remoção de lote: efeito nos cálculos

**Regra única:** remover um lote remove os **fatos** daquele lote; **todo número derivado precisa
refletir a remoção**. A única coisa que **não** é ajustada é o saldo da conta cujo valor pertence à
**instituição** — e, nesse caso, isso deve ficar **visível** (divergência).

**Agnóstica à fonte.** Existe **um único caminho de remoção** (`POST /api/imports/{id}/undo`),
usado por **arquivo, Mercado Pago e Open Finance**, sem nenhum ramo por formato. O comportamento
varia **somente** por propriedades do dado: o `balanceSource` da conta de origem do lançamento.

| Cálculo | Depende de | Ao remover o lote | Onde |
|---|---|---|---|
| Saldo da conta | `balanceSource = "app"` (manual, arquivo, **MP**) | **cai** pelo valor removido | `apply_effect` |
| Saldo da conta | `balanceSource = "institution"` (**OF**) | **não muda** (o valor é do banco) | `adjust_account` ignora |
| Divergência (§51) | conta `institution` | **reavaliar e exibir**: o extrato do app deixou de fechar | `domain/divergence.py` |
| Receitas/Despesas | todas as fontes | recalculam (transfer é **neutro**) | `src/lib/totals.ts` (Fase 3) |
| Total das contas / patrimônio | todas as fontes | reflete o saldo acima | `lib/patrimony.ts` |
| Parcelamentos futuros | MP (parcelas) | recalculam (as N parcelas saíram) | `lib/installments.ts` |
| Fatura aberta do cartão | OF (cartão) | recalcula | `lib/creditCardStatements.ts` |
| Conciliação | todas as fontes | os `possibleItems` do lote removido deixam de existir | `ImportJob` |

**Regras de implementação:**
- O `undo` é **atômico**, confere o lote (`importJobId`) e decide o saldo por `balanceSource`
  (Fase 1.1 e 1.2) — **jamais por formato**.
- `format` continua servindo apenas para **rastro** (`origem_do_formato` em `ignoredMovements`),
  nunca para decidir comportamento.
- Cada lançamento removido tem seu `externalId` (e os `absorbedExternalIds`) registrado em
  `ignoredMovements` — igualmente para arquivo, MP e OF (Fase 1.3).
- No MP, cada **parcela** é um lançamento com `externalId` próprio (`mp-<id>-N`): **todas** entram
  em `ignoredMovements`.
- No OF, a remoção **não** altera o saldo; a ausência dos lançamentos passa a **acusar divergência**
  (reconstrução do esperado contra a foto do banco).

**Testes obrigatórios — o MESMO teste, parametrizado por origem:**

| Origem do lote | Conta `app` | Conta `institution` | Demais cálculos |
|---|---|---|---|
| **Arquivo** (OFX/CSV/Excel/PDF) | saldo **cai** | não muda | recalculam |
| **Mercado Pago** | saldo **cai** (todas as parcelas registradas) | — | recalculam |
| **Open Finance** | — | saldo **não muda** + divergência reavaliada | recalculam |

- Um único teste parametrizado roda as três origens e valida: saldo conforme o `balanceSource`,
  totais coerentes e o `externalId` de cada lançamento em `ignoredMovements`.
- Desfazer lote com **transfer pareada** → o par some por inteiro e o `externalId` absorvido entra
  em `ignoredMovements` (Fase 1.3).
- **Idempotência:** desfazer duas vezes não altera nada na segunda.

---

## §12 — "Modelo" (template) × "molde" (normalizador)

Duas coisas com nomes parecidos e papéis **diferentes** — não confundir ao executar:

| | **Modelo** (`ImportTemplate`) | **Molde** (`normalizar`) |
|---|---|---|
| O que é | **Receita de leitura**: qual coluna é data/valor/descrição | **Forma canônica** que todo dado assume |
| Onde atua | **Coleta** (cliente), só CSV/Excel | **Fronteira** coleta → tratamento (servidor) |
| É dado ou regra? | **Dado persistido** (`importTemplates`) | **Código** (função pura) |
| Já existe? | Sim | É criado pelo plano (Fase 2.1) |

Sequência: **modelo** (escolhe as colunas) → extração da linha → **molde** (forma canônica) →
**fluxo** (dedup, categoria, saldo, `ImportJob`, pareamento).

O modelo **nunca** substitui o molde: ele diz *de onde ler*; o molde garante *como o dado sai*.
O molde recebe campos **já identificados** (`date`, `amount`, `description`, `type`) e **nunca**
lida com colunas ou tabela crua.

---

## §13 — Mapeamento de colunas (CSV/Excel): dentro da modal, sem card

**Decisão.** O mapeamento de colunas pertence à **modal de importação** (passo "map") — é **coleta**.
O card **"Modelos"** e o `ImportTemplateModal` são **removidos**: existem apenas para *guardar* o que
a própria modal já faz, e a criação é manual (digitar o nome das colunas), o que os torna quase
inúteis na prática.

**Fronteira com o molde.** A modal entrega os campos **já mapeados**
(`{date, amount, description, type, fitid?}` + `accountId` + `categoryOverride?`); o **molde** recebe
esse resultado e produz o `Candidato` canônico (`source`, `status`, `originalDescription`,
`counterparties`…). O molde **nunca** lida com colunas ou tabela crua — por isso manter o mapeamento
na modal **facilita** o trabalho dele.

**Responsabilidades da modal depois da Fase 2.4:**
- lê o arquivo, mapeia as colunas, mostra a prévia, permite **override de categoria por linha** e
  **envia o lote** (`POST /api/imports`);
- **não** grava lançamento, não cria `ImportJob`, não decide dedup/categoria final/saldo.

**Rede de segurança e melhoria:**
- O passo "map" continua existindo (raramente usado).
- Adicionar **detecção por dados** (não só por nome): **data** pela proporção de células que parseiam
  como data; **valor** pela coluna que parseia como moeda e **não** é de saldo; **descrição** pela
  coluna de texto mais variada. Isso reduz o mapeamento manual a exceções.
- *(Opcional)* **"Lembrar este mapeamento"** na própria modal — sem tela de gestão.

**Impacto da remoção:**
- Remover o card em `src/pages/ImportPage.tsx`, o `ImportTemplateModal`, o select "Modelo salvo" e a
  lógica de template no `ImportFileModal`, `services/importTemplates.ts`, o tipo `ImportTemplate` e a
  coleção `importTemplates` no `src/services/db.ts`.
- No backend, **manter** `importTemplates` (registry/models/tabela) sem uso por ora, para evitar
  migração destrutiva; remover depois, com calma, se desejado.
- Ajustar `docs/frontend.md` (contagem de telas do smoke) e demais menções ao card.








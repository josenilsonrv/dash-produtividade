# Plano — Escala da importação (volume grande)

## §0 — Por que este documento existe

A pergunta que originou tudo: **"e no caso de 1 milhão de linhas?"**. A resposta curta é que esse
volume está **fora do envelope atual**, e não por falta de ajuste fino: há quatro bloqueios
**estruturais** (§3). Este documento guarda as **medições** (§1/§2), os bloqueios e o caminho em
etapas (§4) para quando (ou se) o volume virar requisito.

### Atualização (P3 — F1/F2)

O **§3.1** (o lote inteiro num único `POST`) saiu da frente para os lotes grandes: acima do
orçamento de ingestão a tela usa `POST /api/imports/upload` (arquivo + itens já coletados) e o
servidor processa numa **fila com worker**, com o estado em `GET /api/imports/{jobId}/status`.
O aviso de volume segue valendo para o caminho síncrono dos lotes pequenos. **§3.2** (dedup em
Python), **§3.3** (`parear_workspace` sobre o workspace inteiro) e **§3.4** (hidratação total das
coleções) continuam abertos.

Nada aqui está implementado, exceto o **aviso de volume** na prévia (§5), que existe justamente
para o usuário não esperar o tempo máximo e falhar sem explicação.

Números deste documento são de **SQLite local** — mais rápido que o Postgres remoto de produção.
A ordem de grandeza vale; os valores absolutos, não.

---

## §1 — Envelope medido

| Etapa | Custo | Medição |
|---|---|---|
| **Leitura do extrato** (servidor) | **linear** nas linhas | 5.000 → 0,62 s · 50.000 → 5,26 s · 200.000 → 22,32 s (todas as linhas lidas) |
| **Lista da prévia** | limite de *renderização* | 200 linhas por vez + "Mostrar mais" (o total fica sempre visível) |
| **Estimativa de duplicadas** (navegador) | **linear** (índice) | 100k×100k → índice 379 ms + classificação 602 ms (+97 MB) · 1M×1M → 3.707 ms + 5.896 ms (**+568 MB**) |
| **Gravação do lote** (servidor) | **produto** linhas × histórico | extrato de **166 linhas**: base 0 → 0,5 s · 500 → 3,0 s · 2.000 → 10,5 s · 5.000 → 27,2 s · 10.000 → 68,9 s · 20.000 → 149,7 s |
| **Pareamento** (`parear_workspace`) | **1 consulta por lançamento do workspace**, a cada importação | `backend/app/domain/matching.py` L128‑149 + `candidatos_de_pareamento` L69‑94 |

Projeções a partir dessas medições:

- leitura de **1M de linhas** ≈ 110 s **só do leitor** (a extração de texto do PDF em si é muito
  mais cara em tempo e memória);
- gravação de **1M de linhas** numa base de 1M: fora de qualquer horizonte (o produto é ~10^12);
- 1M de itens **mesmo com base vazia**: dezenas de minutos (≈ 3 ms por linha só de criação,
  `ImportJob` e efeitos de saldo), sem contar o JSON de entrada.

---

## §2 — A regra prática

`linhas do arquivo × lançamentos do histórico` é o que manda no tempo de gravação. Pelos pontos
medidos, os 300 s de `api.postLote` ficam entre **6 e 9 milhões** desse produto (o tempo por linha
ainda cresce com a base, por causa do pareamento). Exemplos:

| Lote | Histórico | Produto | Situação |
|---|---|---|---|
| 500 | 5.000 | 2,5M | folgado ✅ |
| 2.000 | 5.000 | 10M | no limite ⚠️ |
| 10.000 | 500 | 5M | ok — histórico pequeno aguenta lote grande ✅ |
| 1.000 | 20.000 | 20M | estoura ❌ |
| 1.000.000 | 1.000.000 | 10^12 | inviável ❌ |

O aviso da prévia usa **6 milhões** como orçamento conservador (`ORCAMENTO_DE_INGESTAO`), o menor
valor compatível com os três pontos maiores medidos.

---

## §3 — Os quatro bloqueios

### §3.1 O lote vai INTEIRO num único `POST`

`montarItensDoLote` monta um array com todas as linhas e chama `api.postLote('/imports')`. Um milhão
de itens é ~120 MB de JSON: o navegador serializa, o servidor desserializa tudo em memória e o teto
de 300 s não cobre o resto. Não há *streaming* nem processamento em partes — e **um arquivo = um
`ImportJob`** (o Histórico mostra uma linha por arquivo), então fatiar no cliente **muda a semântica**
do Histórico e precisa de decisão explícita.

### §3.2 A deduplicação é um PRODUTO em Python

`ingest.ingerir_candidatos` carrega o workspace (`base`) e `dedup.classificar_candidatos` compara
**cada** candidato com a base (hash exato + similaridade por tokens). É o termo dominante do tempo
medido em §1. Referência interna: o **cliente** já resolveu esse mesmo problema com um índice montado
uma vez por lote (`importDedup.indexarExistentes`) e ficou ~500× mais rápido — o backend continua
fazendo a varredura.

### §3.3 `parear_workspace` roda a cada importação sobre o workspace INTEIRO

`ingerir_candidatos` chama `parear_workspace(db, workspace_id)` (L301) em **toda** importação que
registra recibo. Ele percorre todos os lançamentos não pareados e não editados do workspace
(`matching.py` L128‑149) e, para cada um, faz **uma consulta** (`candidatos_de_pareamento` L69‑94).
Com 1M de lançamentos são 1M de consultas por importação.

### §3.4 O cliente hidrata TODAS as coleções

`hydrateDb()`/`collection.sync()` trazem o histórico inteiro para a memória do navegador. 1M de
lançamentos é ~1 GB antes de qualquer trabalho; a estimativa de duplicadas somaria os ~570 MB medidos.
Não há paginação nem carga sob demanda.

---

## §4 — Plano em etapas

A ordem é por **ganho ÷ risco**: a primeira etapa resolve o termo dominante sem tocar no que o
usuário vê; as seguintes mexem em contratos e por isso vêm depois, cada uma com sua decisão.

### T1 — Deduplicação e pareamento NO BANCO

**Objetivo:** acabar com o produto `linhas × histórico` e com as N consultas do pareamento.

- Índice único em `transactions` por `(workspaceId, portador, hash)` — portador = conta ou cartão
  (§P2) — para a checagem de hash exato virar `SELECT ... WHERE ... IN (...)` em lote.
- Candidatos de similaridade por faixa: consultar só `(workspace, portador, date BETWEEN ±3d,
  amount ±0,01)` em vez de varrer a base; a similaridade por tokens continua em Python **apenas**
  sobre esse conjunto reduzido.
- `parear_workspace` passa a parear **o que o lote tocou** + os candidatos da faixa, não o workspace
  inteiro (hoje ele existe para casar lançamentos antigos — isso pode virar uma ação explícita, como
  já é "Atualizar histórico").
- **Guarda:** o RESULTADO da deduplicação não pode mudar (níveis, ordem de evidência, desempates).
  Provar com teste de paridade: mesma base, mesmos candidatos → mesmo `ResultadoIngestao`
  (`criados/pulados/ignorados/possiveis/erros`).
- **Aceite:** importar o mesmo lote de antes no mesmo banco produz o mesmo `ImportJob`
  (importados/duplicados/para conciliar) e o tempo deixa de crescer com o histórico.

### T2 — Ingestão em LOTES com progresso

**Objetivo:** resolver §3.1 (payload e teto de tempo) sem exigir que o usuário divida o arquivo.

- O servidor passa a aceitar o lote em páginas e a processar cada página numa transação
  (idempotente por página), devolvendo progresso.
- Decisão necessária: **um `ImportJob` por arquivo com progresso** (preferível) — manter o
  `ImportJob` como recibo único e ir somando contadores; ou N jobs com um agrupador.
- **Guarda:** saldo, pareamento e categorização continuam no mesmo caminho (`ingerir_candidatos`);
  a idempotência por página precisa de chave (ex.: índice da página + hash do conteúdo).
- **Aceite:** importar 50k linhas conclui com progresso visível e contadores somando certo;
  reenviar uma página já processada não duplica.

### T3 — Cliente: hidratação parcial

**Objetivo:** §3.4.

- Paginar o histórico por período nas telas que não precisam de tudo (Conciliação, Lançamentos) e
  manter a hidratação completa apenas onde é inevitável (Relatórios), com aviso de volume.
- A estimativa de duplicadas já está indexada (§5); avaliar desligá-la acima de certo volume e
  deixar a contagem para o servidor.

### T4 — Limite duro por arquivo, com mensagem clara

**Objetivo:** enquanto T1–T3 não existem, não deixar o usuário esperar 300 s para falhar.

- Hoje já existe o **aviso** (§5). O passo seguinte é **recusar** acima de um teto, com a mensagem
  explicando o porquê e o que fazer (dividir o extrato por período).

---

## §5 — O que já existe hoje

- **Aviso de volume na prévia** (`src/lib/importWindow.ts::avisoDeVolume`): quando
  `linhas × histórico > 6 milhões`, a janela avisa que a importação pode não concluir e sugere
  importar em partes. É aviso, não bloqueio — a conta é estimativa a partir de medição local.
- **Índice da estimativa de duplicadas no cliente** (`importDedup.indexarExistentes`): montado uma vez
  por lote, com cache por referência de lista (`WeakMap`); ~500× mais rápido que a varredura anterior.
- **Teto próprio para o lote** (`api.postLote`, 300 s) e a mensagem real do servidor no toast.
- **Lista da prévia limitada em RENDERIZAÇÃO** (`LIMITE_VISIVEL = 200` + "Mostrar mais"): nunca
  esconde linhas sem avisar.

---

## §6 — O que NÃO pode mudar ao atacar isto

- **Molde** (`ingest.normalizar`), contrato do `Candidato`, `source='pdf'`, `ImportJob`, a **fatura do
  cartão** e a prévia **sem categorizar** (D8).
- O **resultado** da deduplicação (níveis e ordem de evidência) e do pareamento. Mudar o COMO é o
  objetivo; mudar o QUÊ é regressão.
- `amount` continua sendo a **variação**; saldo é **estado** e nunca vira `amount`.
- **Migração aditiva**: um índice único novo pode falhar se houver lançamentos legados que colidam.
  Ordem segura: índice **não** único → backfill/deduplicação dos colidentes → então único.
- Sem novas dependências e sem recurso de API que mude o contrato do cliente sem decisão (ver T2).

---

## §7 — Como medir (receita)

Os scripts usados nesta análise eram temporários e foram removidos; o padrão é curto de refazer:

**Gravação (servidor)** — script com `TestClient` e SQLite em memória (`StaticPool` +
`fastapi_app.dependency_overrides[get_db]`), criando workspace, conta e uma base sintética com
`bulk_save_objects`, e cronometrando `POST /api/imports` com o lote extraído de um PDF real
(ou de uma fixture). Repetir para as bases 0 / 500 / 2.000 / 5.000 / 10.000 / 20.000.

**Leitura (servidor)** — gerar o texto no formato a medir (tabela ou dia agrupado) e cronometrar
`analisar(...)` + `parse_extrato_automatico(...)`; conferir que `len(lancamentos)` bate com as linhas
geradas (medição sem recall não vale).

**Navegador** — teste temporário com `vitest` medindo `indexarExistentes` e `classifyCandidates` com
`performance.now()` e `process.memoryUsage().heapUsed`. Exemplo temporário (remover depois):

```ts
const inicio = performance.now();
classifyCandidates(candidatos, existentes);
console.log(`${Math.round(performance.now() - inicio)} ms`);
```

**Números de referência:** a tabela do §1. Se a nova medição divergir muito dela, suspeitar do
ambiente de medição antes de suspeitar do envelope.

---

## §8 — Armadilhas conhecidas

- O cache do índice da estimativa (`WeakMap`) é por **referência de lista**: se algum caminho mutar o
  array do histórico no lugar em vez de trocar a referência, o índice fica velho e a estimativa erra.
- **Aumentar o teto de tempo sem medir só transfere o problema**: o servidor continua ocupado e o
  usuário espera mais. O teto é sintoma, não causa.
- **Fatiar no cliente cria N `ImportJob`s** — Histórico, "desfazer" e contadores passariam a ser por
  parte. É decisão de produto, não de código.
- `parear_workspace` funde pernas e mexe em saldo/paridade: mudar o escopo dele exige rodar
  `test_matching`/`test_statements_parity` e comparar o resultado par a par.
- As medições são de **SQLite local**. Num banco remoto cada consulta custa rede: medir no
  ambiente-alvo antes de prometer qualquer número ao usuário.

---

## §10 — Fatia ideal medida (Fase 0 — `scripts/benchmark-fatiamento.py`)

Medição em SQLite em memória (`TestClient`), lote de `S` linhas contra histórico `H`, um `POST` por
ponto (receita do §7). Reproduzível com:

    node scripts/python-do-venv.mjs scripts/benchmark-fatiamento.py

| Histórico H | Fatia S | Tempo por parte |
|---|---|---|
| 0 | 100 | 0,51 s |
| 0 | 250 | 0,94 s |
| 0 | 500 | 1,62 s |
| 1.000 | 100 | 4,46 s |
| 1.000 | 250 | 16,40 s |
| 1.000 | 500 | 23,08 s |
| 5.000 | 100 | 28,01 s |

**Conclusão (decisiva):** o custo por linha NÃO é constante — cresce com o histórico
(`tempo por parte ≈ S × (0,005 + 5,5e-5 × H)` s). Logo, **fatiar sozinho não garante o alvo**: com
histórico de 5.000, até uma fatia de 100 linhas passa de 28 s (um alvo de 10 s exigiria ~36
linhas/parte; com 20.000, ~9 linhas/parte — inviável).

**Portanto a Fase 1 (T2, fatiamento) só rende junto da T1** (dedup/pareamento indexados no banco),
que remove o termo `H` e devolve custo por linha constante — aí a fatia fixa (5 mil = base, 10 mil
= 2× fatias, 15 mil = 3×...) passa a valer. Enquanto T1 não existir, o fatiamento reduz payload e
o risco de estourar o teto, mas **não** o tempo total.

### Depois do T1 (índice de dedup — `backend/app/domain/dedup.py`)

`indexar_existentes` (espelho de `src/lib/importDedup.ts`) troca a varredura `O(linhas × histórico)`
por `O(linhas + histórico)`; o resultado da deduplicação NÃO muda (`test_dedup_parity`). Re-medido
com o mesmo comando:

| Histórico H | Fatia S | Antes | Depois |
|---|---|---|---|
| 1.000 | 100 | 4,46 s | 0,48 s |
| 1.000 | 500 | 23,08 s | 1,59 s |
| 5.000 | 100 | 28,01 s | 1,64 s |
| 5.000 | 500 | (~140 s, projetado) | 3,65 s |
| 5.000 | 1.000 | — | 5,40 s |
| 5.000 | 2.000 | — | 11,29 s |

O custo passa a ser ~PLANO no histórico (resíduo `O(H)` da leitura da base `to_dict` + pareamento).
A **fatia ideal medida** é **1.000 linhas/parte** (≤5,4 s mesmo com histórico de 5.000). Constante
proposta para o fatiamento: **`FATIA_DE_INGESTAO = 1000`** — com margem a definir para o Postgres
remoto (lá cada consulta custa mais; a fatia pode ser reduzida sem mudar o desenho).

### Fase 1 (T2) — fatiamento implementado (`ingest.ingerir_lote_fatiado`)

`ingerir_lote` agora delega para `ingerir_lote_fatiado`: o lote continua INTEIRO num único
`POST`/job, mas o servidor o processa em páginas de `FATIA_DE_INGESTAO` linhas (= **1000**, medido).
Cada página roda o MESMO tratamento, tem COMMIT próprio e o recibo é atualizado — o
`GET /api/imports/{jobId}/status` mostra o progresso. **Um único `ImportJob`** (Histórico e Desfazer
seguem iguais). Quando o lote cabe numa página (o caso comum), o resultado é IDÊNTICO ao anterior.

Diferença de comportamento a registrar (§6/§8): no caminho fatiado, uma linha repetida DENTRO do
mesmo arquivo e em páginas DIFERENTES passa a ser tratada como duplicata (a dedup vê o que a página
anterior gravou — mesmo workspace). Antes (página única) isso não acontecia, e o mesmo dado entrava
duas vezes. É uma correção, mas é uma mudança de resultado e por isso está destacada aqui.

### T1 concluído (pareamento indexado — `backend/app/domain/matching.py`)

`parear_workspace` passou a indexar os candidatos por **centavo do valor** (`por_tipo_cent`), além
do tipo: cada perna só procura par no bucket do seu centavo (mais os vizinhos ±1, para a folga de 1
centavo). O CONJUNTO de candidatas é o MESMO (o filtro de valor já existia), então o desempate e o
RESULTADO não mudam (`test_matching`, `test_statements_parity`, `test_calculos_parity`). `O(H²)` →
`O(H)`. Medido com histórico **MISTO** (receitas + despesas — o caso que expõe o pareamento), lote de
20 linhas:

| Histórico H | Antes | Depois |
|---|---|---|
| 0 | 0,70 s | 0,27 s |
| 2.000 | 8,46 s | 1,90 s |
| 5.000 | 39,19 s | 4,94 s |
| 10.000 | (~150 s, projetado) | 11,31 s |

O crescimento passa a ser ~LINEAR no histórico (o `O(H²)` saiu).

Comando: `node scripts/python-do-venv.mjs scripts/benchmark-fatiamento.py --historico 0,2000,5000 --fatias 20 --mistos`.

---

## §9 — Referências

- `docs/frontend.md` — envelope de escala resumido e o índice da estimativa de duplicadas.
- `docs/plano-extrator-pdf-configuravel.md` §8 — limites da LEITURA (o outro lado da importação).
- `backend/app/domain/ingest.py` — `ingerir_candidatos` (fluxo único) e o ponto do pareamento (L301).
- `backend/app/domain/dedup.py` — `classificar_candidatos` (o produto).
- `backend/app/domain/matching.py` — `parear_workspace` / `candidatos_de_pareamento`.
- `src/lib/importDedup.ts` — o índice do cliente (modelo para o T1).
- `src/lib/importWindow.ts` — `avisoDeVolume` / `ORCAMENTO_DE_INGESTAO`.

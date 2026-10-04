# Plano — Pendências de performance (T1 restante, fatia nas telas, Fase 4)

## §0 — Contexto (o que já foi feito)

Da rodada de otimização já estão prontos e validados:

- **Fase 0 — benchmark** da ingestão (`scripts/benchmark-fatiamento.py`).
- **T1 (dedup)** — índice de deduplicação (`backend/app/domain/dedup.py::indexar_existentes`): `O(linhas × histórico)` → `O(linhas + histórico)`; medido **17×** mais rápido.
- **T2 (fatiamento)** — ingestão em páginas (`ingest.ingerir_lote_fatiado`, `FATIA_DE_INGESTAO = 1000`), 1 `ImportJob` por arquivo, progresso no `/status`.
- **Carregamento** — rotas `lazy` (bundle 1,55 MB → ~504 kB) + hidratação **sob demanda** (`services/db.ts`: núcleo no boot, resto por tela/ocioso).
- **Fatia por período** — ligada no **Extrato** (`StatementPage`) + endpoint `GET /api/transactions/months`.
- **Sincronização** — avisos do canal agrupados (`services/realtime.ts`).
- **speed/T2 (importação, FEITO)** — as leituras O(histórico) passaram a ser feitas **UMA vez por lote** (base + índice de dedup + `CategoriaContexto`) e o **pareamento** roda **uma vez no fim** (`ingest.ingerir_lote_fatiado`); o recibo publica a **etapa** (`importJobs.stage`, migração `d8e0f2a4b6c8`) e o `StatusDoLote` mostra **etapa + barra `X de Y (%)`**. Medido: lote 2.000 × histórico 2.000 → **7,15 s**; × 5.000 → **10,81 s** (antes o custo crescia com `páginas × histórico`). Travas: `backend/tests/test_ingest_fatiado_parity.py`, `backend/tests/test_import_stage.py`, `src/lib/importStatus.test.ts`, `src/lib/importWindow.test.ts` + smoke.

Este documento cobre o que **falta**.

---

## §1 — T1 restante: pareamento indexado (`parear_workspace`)

> **CONCLUÍDO (Solução A).** `matching.py::parear_workspace` agora indexa por centavo (`por_tipo_cent`);
> resultado preservado (`test_matching`/paridades verdes), `O(H²)` → `O(H)` (crescimento ~linear).
> Medido com histórico misto: H=2.000 → **8,46 s → 1,90 s**; H=5.000 → **39,19 s → 4,94 s**;
> H=10.000 → **11,31 s**. Detalhes em `docs/plano-escala-importacao.md` §10.

### Problema
`backend/app/domain/matching.py::parear_workspace` percorre **todas** as pernas do workspace e, para
cada uma, varre **todas** as pernas do tipo oposto (`por_tipo[OPOSTO[leg.type]]`) → **O(H²)**. É o
resíduo que ainda cresce com o histórico (o benchmark anterior usou histórico só de despesas, por
isso não o capturou; com tipos mistos ele aparece).

### Solução A (recomendada — preserva o RESULTADO)
Indexar as pernas candidatas por **centavo do valor** (mesmo padrão de `dedup.indexar_existentes`):
`por_tipo_cent: dict[str, dict[int, list[Transaction]]]`. Na varredura, cada perna olha **só** o
bucket do seu centavo (e vizinhos ±1, para a folga de 1 centavo). O conjunto de candidatos é
**idêntico** ao de hoje (o filtro de valor já existia), logo a **ordem**, o **desempate**
("ambíguo não pareia") e o **resultado** não mudam. Mantém-se a varredura de todas as pernas →
`O(H²)` vira `O(H)`.

- Arquivo: `backend/app/domain/matching.py` (adicionar indexação dentro de `parear_workspace`; sem
  trocar a assinatura).
- Guarda: `backend/tests/test_matching.py` (já existe) + `test_statements_parity.py` +
  `test_calculos_parity.py` verdes.
- Aceite: com histórico misto (receitas + despesas) a ingestão deixa de crescer quadraticamente;
  re-medir com o benchmark usando um histórico com os DOIS tipos.

### Solução B (opcional, ganho maior, risco maior)
`parear_lote(db, workspace_id, novos)` que casa **só as pernas do lote** (novas com novas e com
candidatas antigas em faixa), deixando `parear_workspace` para o **Reprocessar**/Open Finance.
- Exige **teste de paridade** que rode as duas versões sobre um corpus e compare par a par.
- Só adotar se a Solução A não bastar (o ganho de A já é grande e sem risco de resultado).

---

## §2 — Fatia nas telas de volume (Lançamentos e Conciliação)

Hoje só o **Extrato** lê fatia (`services/queries.ts`). As outras duas telas de volume ainda leem a
coleção inteira via contexto.

### Lançamentos (`src/pages/TransactionsPage.tsx`)
> **CONCLUÍDO.** A lista vem do SERVIDOR, já filtrada (tipo, categoria, conta — origem OU destino —,
> situação, busca e origem) e limitada; "Mostrar mais" aumenta o `limit`; o total vem de
> `GET /api/transactions/count`. `transactions` saiu de `RECURSOS_DA_PAGINA.transactions`. A coleção
> completa só é hidratada sob demanda quando o usuário liga "regra permanente" (preview de alcance).
- Hoje: lê `transactions` inteira, filtra no cliente e corta a EXIBIÇÃO.
- Proposta: buscar por **fatia paginada** (`limit`/`offset` + `from`/`to`), com **"Carregar mais"**
  explícito (nunca esconder em silêncio) e os filtros resolvidos no SERVIDOR (`type`, `categoryId`,
  `accountId`, `status`, `search`, `from`, `to`). O total (contagem) vem do servidor.
- Passos: (1) um hook fino `useTransacoesPaginadas(filtros)` sobre `useConsultaFatiada`; (2) trocar
  a origem dos itens; (3) remover `transactions` de `RECURSOS_DA_PAGINA.transactions`.
- Guarda: `src/lib/paginaRecursos.test.ts`, auditoria de telas (`src/tests/`), smoke.

### Conciliação (`src/pages/ReconciliationPage.tsx`)
> **NÃO APLICÁVEL (por natureza).** A tela compara os importados com a BASE INTEIRA
> (`findDuplicateEntreContas`) — fatiar por período mudaria o resultado. Fica como está (a coleção é
> hidratada sob demanda ao abrir a tela, não no boot).
- Hoje: lê `transactions` inteira + `importJobs` para achar "possíveis correspondências".
- Analisar: os itens "possíveis" vivem em `ImportJob.possibleItems` (poucos por natureza) e as "não
  conciliadas" são um subconjunto. Proposta: consumir `importJobs` (recibo com `possibleItems`) +
  uma fatia de transações **não conciliadas** (`reconciled=false`, por período), em vez da coleção.
- Só avançar se a medição mostrar ganho (a tela pode já ser pequena por natureza).

### Padrão comum
Cada tela declara seus recursos em `src/lib/paginaRecursos.ts` e passa a **não** depender da coleção
inteira; o `garantirRecursos` do `MainLayout` já entrega o resto sob demanda.

---

## §3 — Fase 4: limite duro + mensagem clara

> **CONCLUÍDO.** O orçamento por PRODUTO (`linhas × histórico`) foi substituído por um **modelo de
> tempo** calibrado pelas medições (`src/lib/importWindow.ts::estimarSegundosDaImportacao` =
> `páginas × histórico × base + linhas × comparação`) com `FATIA_DE_INGESTAO` espelhando o backend.
> `LIMITE_SINCRONO_SEGUNDOS = 60` decide a FILA (hard), `AVISO_DE_VOLUME_SEGUNDOS = 15` dispara o
> aviso com a estimativa em segundos. `api.ts::TIMEOUT_LOTE_MS` (300 s) vira só a REDE de segurança.
> Trava: `src/lib/importWindow.test.ts` (18 testes).

Objetivo: nenhum lote grande sai pelo caminho **síncrono** sem aviso, e o teto do `postLote` e o
limiar da fila mudam **juntos** (hoje `ORCAMENTO_DE_INGESTAO` em `src/lib/importWindow.ts` e
`TIMEOUT_LOTE_MS` em `src/services/api.ts`).

- Definir o teto do caminho síncrono em linhas/bytes e a mensagem ("importe em partes" ou "vai para
  a fila"), reusando `deveUsarFilaAssincrona`/`avisoDeVolume`.
- Guarda: `src/lib/importWindow.test.ts` + `StatusDoLote` no smoke.
- Aceite: lotes acima do limite nunca estouram tempo sem explicação.

---

## §4 — Ordem, guardas e critério de aceite

1. **§1 Solução A** (pareamento indexado) — backend, contido, alto valor.
2. **Re-medir** com o benchmark (histórico com receitas E despesas).
3. **§2 Lançamentos** (fatia paginada).
4. **§2 Conciliação** (se a medição justificar).
5. **§3 Fase 4** (se ainda necessária).

**Guarda em cada passo:** `npm run test:backend` · `npm run test:frontend` · `npm run build` ·
`npm run smoke`, e atualizar `arquitetura.md` (linhas `~`, âncora, assinatura) conforme a Regra de
Ouro do `.clinerules`.

**Critério de aceite global:** ingestão **plana** no histórico (mesmo com tipos mistos); telas de
volume **sem** baixar a coleção inteira; build/smoke/testes verdes.

---

## §5 — Riscos e bloqueio externo

- **Bloqueio externo (fora deste plano):** o `tsc` (`npm run build`) está vermelho por
  `src/pages/AccountsPage.tsx` — **WIP de outro processo** (imports/vars não usados do refactor do
  `ListFilterBar`). Resolver quando aquele trabalho concluir; **não** faz parte deste plano.
- **§1 Solução B** e **§2 Conciliação** mudam escopo de leitura — exigem teste de paridade antes.
- Medições são de **SQLite local**; conferir no ambiente-alvo (Postgres remoto) antes de prometer
  números.


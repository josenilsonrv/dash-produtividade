# Prompt — Extrator de PDF **Fatura do Cartão** (reuso do leitor de estrutura)

> Documento de trabalho para uma implementação futura. Não descreve algo já feito: descreve o que
> fazer, com as âncoras do código **verificadas** na data da escrita (baseline: 511 testes de backend
> e 317 de frontend, todos verdes). Se as linhas não baterem, procure pelo NOME da função.

## §0 — Objetivo

Fazer a **fatura de cartão** (destino CARTÃO, `modo=fatura`) se beneficiar do mesmo leitor que o
extrato ganhou: leitura por coordenadas/colunas, divisão de linha dobrada, data agrupada, contagem
honesta do que ficou de fora e escolha das colunas. Hoje a fatura usa um parser de LINHAS próprio e
**não** passa pelo pipeline novo.

**Regra de ouro:** a fatura ganha a GEOMETRIA; a SEMÂNTICA da fatura (pagamento ignorado, parcelas,
ano do ciclo) fica exatamente como está. Isso é um REUSO COM MODO, não uma troca de parser.

## §1 — Contexto do projeto (leia antes)

- Monorepo: frontend React/TS/Vite (`src/`) + backend FastAPI (`backend/app/`). **Tudo em pt-BR nos
  comentários**, sem emojis no código.
- Comandos: `npm run test:backend` (pytest) · `npm run test:frontend` (vitest) · `npm run smoke`
  (SSR de 33 telas + guardas, imprime `ALL PAGES OK`) · `npm run verify` (frontend + smoke + build) ·
  `npx tsc --noEmit`.
- Hook `pre-push` (`.githooks/pre-push` → `scripts/antes-do-push.mjs`) roda frontend + build + pytest e
  imprime `VERIFICACAO: OK|FALHOU`. O push leva ~1 min: rode em segundo plano e acompanhe. **Não use
  `--no-verify`.**
- **ARQUIVOS DE OUTRA TAREFA**: há arquivos ocultos por `git update-index --skip-worktree`
  (`git ls-files -v | findstr "^S "`). **Não os altere, não os desoculte, não os inclua em commit.**
- Sem dependências novas. Sem `any` indiscriminado. Testes de UI com `renderToString` (não há
  `@testing-library`/jsdom).

---

## §2 — De onde vem esta tarefa

Pergunta feita em uso: *"para os outros botões de extração, e especificamente para o de cartão de
crédito, faz sentido usar a mesma função que a do extrato? O cartão já usa essa função?"*

Resposta apurada no código:

- **Cartão NÃO usa.** O endpoint separa os caminhos antes de qualquer análise de estrutura.
- **OFX/CSV/Excel não passam por aí**: não são PDF (OFX é lido no navegador por `parseOfx`; CSV/Excel
  por `parseCsv`/`read-excel-file`, com as colunas escolhidas na etapa `map`). A função é de geometria
  de PDF — não se aplica.
- **Faz sentido para a fatura** porque ela é a MESMA coisa estruturalmente (tabela em PDF, legenda
  repetida por página, descrição que pode quebrar em duas linhas, colunas extras), mas há semânticas
  que se perderiam numa troca crua (§4).

---

## §3 — Mapa do código (âncoras verificadas)

### Backend — endpoint

- `backend/app/routers/imports.py`:
  - **L281‑292** — o desvio da fatura:
    `if modo.strip().lower() == "fatura": parse_linhas_fatura(texto, ano_padrao=anoPadrao, card_id=cardId or None)`
    e **retorna** — `layout`, `posicionado` e `reguas` (já calculados por `_ler_pdf`) são DESCARTADOS.
  - L299/L312 — extrato: `parse_com_configuracao` (config do usuário) e `parse_extrato_automatico`.
  - L320 — fallback legado do extrato (`parse_linhas`).
  - L239 — `POST /api/imports/pdf/analisar` (a análise da estrutura, hoje só usada no extrato).
  - L129 `_contagens_de_linhas` — a fatura passa `{}`, então devolve `foraDaTabela=0` e
    `naoReconhecidas = ignored` (sem separação).

### Backend — o parser ATUAL da fatura

- `backend/app/domain/pdf.py`:
  - **L540‑557** `parse_linhas_fatura` → `_parse_linhas` (L456) com `proibidas=NAO_E_LANCAMENTO_FATURA`
    (L47), `parcelas=True`, `card_id`.
  - **L515‑530** — `installmentGroup` determinístico: `f"{card_id}|{descrição normalizada}|{total}"`
    (é o que mantém as parcelas ligadas entre faturas).
  - **L36 `NAO_E_LANCAMENTO`** (vocabulário do EXTRATO) × **L47 `NAO_E_LANCAMENTO_FATURA`**. Atenção:
    a lista do extrato **não** contém "pagamento" — está só na de fatura.
- `backend/app/domain/ingest.py`: `ingerir_lote` L371 · `ingerir_candidatos` L204 · `normalizar` L71
  (`card_id` em L76/L83) · `montar_import_job` L126. Com `cardId` o lote **não** mexe em conta nem em
  saldo (§I1) — essa camada não precisa mudar.

### Backend — o LEITOR que se quer reusar

- `backend/app/domain/pdf_estrutura.py`:
  - `analisar` **L916** (colunas, amostra, `suggestedConfig`, `headerRow`, `avisos`, `ambiguous`)
  - `parse_com_configuracao` **L1277** · `parse_extrato_automatico` **L1811**
  - `_extrair_por_colunas` **L1439** · `_dividir_linha_dobrada` **L1371**
  - `_extrair_por_dia_agrupado` **L1740** (data na linha do saldo do dia — o caso do Inter)
  - `_e_resumo` **L1334** (usa `NAO_E_LANCAMENTO`) · `ROTULOS_DE_LEGENDA` **L78** ·
    `ROTULOS_RESUMO` **L80**

### Frontend

- `src/components/import/ImportFileModal.tsx`:
  - **L545‑546** — `if (destino === 'card') await lerPdf(file); else await analisarEstrutura(file);`
    → **a fatura nunca analisa a estrutura**.
  - L366/L368 — `modo: destino === 'card' ? 'fatura' : 'extrato'`,
    `cardId: destino === 'card' ? cardId : undefined`.
  - `temEstrutura` (~L645) exige `destino === 'account'` → a fatura não mostra o bloco de colunas.
- `src/components/import/PreviaDoLote.tsx` — contagens separadas, TODAS as linhas (200 por vez +
  "Mostrar mais"), "Ver o que ficou de fora". Reaproveitável como está.
- `src/lib/importWindow.ts` — rótulo do botão (Aplicar → Importar) e `avisoDeVolume`.

### Testes que cobrem a fatura hoje (a rede de segurança)

- `backend/tests/test_pdf.py`: L188 `test_parse_linhas_fatura_ignora_o_resumo_e_o_pagamento` ·
  L201 `..._usa_o_ano_do_ciclo_em_dd_mm` · L209 `..._reconhece_parcela` ·
  L220 `..._sem_parcela_nao_ganha_campos`.
  ATENÇÃO: o **endpoint** da fatura está coberto DENTRO de
  `test_endpoint_pdf_configuracao_invalida_responde_422` (L454; o bloco da fatura vai de L475 a L492)
  — vale separar num teste próprio ao mexer aqui.
- `backend/tests/test_parcelas.py`, `test_statements_parity.py`, `test_matching.py`,
  `test_dedup_parity.py` — ciclo, parcelas, pareamento e dedup.
- `src/services/importPdf.test.ts` (modo fatura intacto), `PreviaDoLote.test.tsx`,
  `EstruturadorExtrato.test.tsx`, `importWindow.test.ts`, `importDedup.test.ts`.

---

## §4 — O que muda e o que NÃO pode mudar

| Semântica da fatura | Onde vive hoje | Se trocar o parser sem cuidado |
|---|---|---|
| Linha de **PAGAMENTO ignorada** (§I3) | `NAO_E_LANCAMENTO_FATURA` (`pdf.py` L47) | **Vira uma compra** — dinheiro duplicado |
| `PARCELA n/m` → `installmentNumber/Total` + grupo | `parcelas=True` + `pdf.py` L515‑530 | Perde o vínculo das parcelas entre faturas |
| Vocabulário de resumo (Vencimento, Fechamento, Limite, Encargos, Total) | idem | Linhas de resumo entram como compra |
| Ano do **CICLO** (`anoPadrao = mesReferencia`) | parâmetro do endpoint | Compra de janeiro cai no ciclo errado |
| `cardId` por item, sem conta e sem efeito no saldo (§P2/§I1) | ingestão/destino | intocado de qualquer forma |
| Dedup pelo CARTÃO como portador (§P2) | `dedup`/`ingest` | intocado |

**Comprovação do risco:** `_e_resumo` (`pdf_estrutura.py` L1334) usa `NAO_E_LANCAMENTO`, cuja lista é
`saldo|total|resumo|extrato|agencia|periodo|pagina|limite|disponivel|bloqueado|ouvidoria|sac|gerado em`.
**"pagamento" não está lá** — só em `NAO_E_LANCAMENTO_FATURA`. Ligar o leitor novo na fatura sem o
vocabulário de fatura faria a linha de pagamento virar lançamento.

---

## §5 — Diagnóstico obrigatório (antes de codar)

1. **Capturar a resposta real** de `POST /api/imports/pdf` com `modo=fatura` (DevTools → Network), para
   uma fatura de verdade. Registrar: `rows.length`, `ignored`, `foraDaTabela`, `naoReconhecidas`,
   `motivos`, `chars` — e as `columns[]` de `POST /api/imports/pdf/analisar` com a MESMA fatura
   (hoje a análise não é chamada pela fatura: chamar à mão para ver o que ela enxerga).
2. **Contar a referência**: quantas compras a fatura tem de fato. O melhor conferidor é o **total da
   fatura**: somar as compras lidas e comparar com o "Total desta fatura" impresso no PDF. Sem essa
   conta não há como fechar o aceite.
3. **Instrumentar temporariamente** (remover no fim): dump das linhas posicionadas (`[{i, y, cells}]`)
   e o motivo de cada linha descartada, ou um teste local que carregue o PDF do disco.
   **Não commite o PDF nem dados pessoais.**
4. **Escrever a fixture** no formato de `tests/test_pdf.py` (texto por extenso, com a legenda repetida
   em 2 páginas, uma parcela, um pagamento e um resumo) ANTES de mudar o código — é ela que vira o
   teste de paridade (§7.1).

---

## §6 — Correções (ordem sugerida; não avance com teste vermelho)

### T1 — `modo` no leitor (vocabulário + pagamento)

- Dar ao pipeline novo um parâmetro de MODO (`'extrato' | 'fatura'`) que troque:
  - o vocabulário de resumo/saldo → `NAO_E_LANCAMENTO_FATURA`;
  - e **descarte a linha de PAGAMENTO** (§I3) — é o `pagamento` do vocabulário de fatura.
- **Onde mexer é pouco, e isso é sorte:** `NAO_E_LANCAMENTO` é usado em UM único lugar dentro de
  `pdf_estrutura.py` — dentro de `_e_resumo` (L1334‑1340). Roteando o vocabulário ali (por parâmetro de
  modo), os três consumidores ficam cobertos de uma vez: `_extrair_por_colunas` (L1600),
  `_extrair_por_linhas` (L1693) e `_extrair_por_dia_agrupado` (L1784).
- **Passe o modo por PARÂMETRO** (não use estado global mutável): o módulo é puro de propósito e os
  testes rodam em paralelo.
- **Aceite:** a fatura lida pelo pipeline novo ignora exatamente as MESMAS linhas que
  `parse_linhas_fatura` ignorava — compare a lista de linhas descartadas, não só o total.

### T2 — Parcelas como PÓS-PROCESSAMENTO

- O leitor devolve `{date, description, amount, type}`; quem sabe de `PARCELA n/m` é a camada da
  fatura. Extraia a decoração de parcelas de `_parse_linhas` (L456) para uma função reutilizável
  (ex.: `aplicar_parcelas(item, card_id)`) e chame-a DEPOIS da leitura, para os dois caminhos.
- **Aceite:** `installmentGroup/Number/Total` idênticos aos de hoje (grupo =
  `card_id|descrição normalizada|total`, `pdf.py` L515‑530).

### T3 — Endpoint com o pipeline novo e FALLBACK

- Em `imports.py` L281‑292: tentar o pipeline novo com `modo='fatura'`; **se ele não produzir
  lançamento nenhum, cair no `parse_linhas_fatura` de hoje** — o mesmo padrão de fallback do extrato.
  Nenhuma fatura que hoje funciona pode parar de funcionar.
- Devolver as contagens separadas de verdade (`_contagens_de_linhas(ignoradas, diagnostico)` em vez de
  `{}`): hoje a fatura não distingue "rodapé" de "não reconhecida".
- O `config` do formulário (quando existir) deve valer para a fatura também — é o que permite o
  usuário corrigir o mapeamento sem código.

### T4 — Frontend: escolha de colunas na fatura

- Em `ImportFileModal.handleFile` (L545‑546): a fatura passa a chamar `analisarEstrutura(file)` como o
  extrato (hoje vai direto ao `lerPdf`).
- `temEstrutura` (~L645) hoje exige `destino === 'account'`: troque por **"tem colunas úteis"**
  (`temColunasUteis`), que é o critério correto (data + valor nas colunas).
- **Confirme** que a re-leitura com `config` mantém `modo: 'fatura'` e `cardId` (L366/L368) — há teste
  para isso em `src/services/importPdf.test.ts`, amplie-o para o caminho com config.
- O botão Aplicar → Importar já vem de `src/lib/importWindow.ts`: não invente outra regra.

### T5 — Contagem honesta e demais ganhos de graça

- Com T3, a fatura mostra as três contagens ("movimentações lidas", "fora da tabela", "não
  reconhecidas") e o "Ver o que ficou de fora" — igual ao extrato.
- `avisoDeVolume`, teto do lote, mensagem real de erro e o índice da estimativa de deduplicação já
  valem para a fatura (são comuns a todos os formatos).

---

## §7 — Testes obrigatórios

**Backend** (`backend/tests/test_pdf.py` + `test_pdf_estrutura.py`):

1. **PARIDADE da fatura** (o mais importante): a MESMA fixture lida pelo parser antigo e pelo pipeline
   novo produz as MESMAS compras — com os mesmos `installmentNumber/Total`, `installmentGroup`, datas
   (ano do ciclo) — e descarta as mesmas linhas. Compare **item a item**, não só a quantidade.
2. Fatura com **legenda repetida em 2 páginas** → todas as compras (é o defeito que motivou tudo isto:
   `docs/plano-extrator-pdf-configuravel.md` §7, critérios 18 e 19).
3. Fatura com **descrição quebrada em duas linhas** → descrição juntada, compra preservada.
4. Fatura com `PAGAMENTO` / `Pagamento efetuado` / `Pagamento mínimo` → **nenhum** vira compra (§I3).
5. **Fallback**: um layout que o pipeline novo não entende continua lido pelo parser antigo.
6. Separar o bloco da fatura do endpoint num teste próprio (hoje dentro de
   `test_endpoint_pdf_configuracao_invalida_responde_422`, `test_pdf.py` L475‑492).
7. Continuar verdes: `test_parcelas.py`, `test_statements_parity.py`, `test_matching.py`,
   `test_dedup_parity.py` e os 4 testes de fatura de `test_pdf.py` (§3).

**Frontend:**

8. `src/services/importPdf.test.ts`: `modo=fatura` + `cardId` vão no form; o modo EXTRATO não manda
   `anoPadrao`/`cardId`; **com `config`** o form continua com `modo: 'fatura'` e `cardId`.
9. Se T4 entrar: a fatura passa a mostrar o bloco de colunas.
10. Se T3 entrar: a prévia da fatura mostra as contagens separadas.

**Validação final obrigatória:** `npm run test:backend` e `npm run verify` (frontend + smoke + build).

---

## §8 — Guarda-corpos (o que NÃO pode mudar)

- **O MOLDE não muda**: `ingest.normalizar`, contrato do `Candidato`, `source`, `ImportJob`, a
  deduplicação, o saldo, o pareamento e a categorização.
- **A fatura é destino CARTAO**: nada de `accountId`, nada de efeito no saldo (§I1/§P2). A conta só é
  debitada no **pagamento da fatura** (`POST /api/statements/pay`), que continua o único caminho.
- **Sem migração de banco** e sem recurso novo de API: o único campo novo no form é o `config`, que
  **já existe** para o extrato.
- **Sem dependências novas**; comentários e mensagens em pt-BR.
- **Não alterar os arquivos ocultos por `skip-worktree`.**
- A **prévia continua sem categorizar** (D8).
- Se algo da fatura hoje funcionar e o pipeline novo errar, **o fallback (T3) é obrigatório**, não
  opcional.

---

## §9 — Entrega

- Commits pequenos e temáticos: `fix(importacoes): ...` / `feat(importacoes): ...` (um por T).
- Rodar o hook antes do push (**sem `--no-verify`**), em segundo plano.
- **Relatório final obrigatório**, com:
  1. **Causa raiz** de cada sintoma encontrado na fatura, com a evidência (resposta real do endpoint,
     linhas descartadas e o motivo, `columns[]` antes e depois).
  2. **Comparação de contagem**: compras na fatura × extraídas × fora da tabela × não reconhecidas
     (antes × depois) e a soma contra o **total da fatura** impresso no PDF.
  3. Arquivos alterados e o porquê.
  4. Testes adicionados e o resultado de `npm run test:backend` / `npm run verify`.
  5. Commit(s) e push.
  6. **Se algo não puder ser resolvido sem a fatura real**, diga exatamente **qual dado** falta (ex.: o
     dump das linhas com x/y), em vez de supor.

---

## §10 — Dados que faltam / armadilhas

**Falta:** uma **fatura real em PDF** (ou os corpos de `POST /api/imports/pdf?modo=fatura` e
`POST /api/imports/pdf/analisar` da mesma fatura). Sem ela, o aceite de recall não fecha — só
sobra a paridade com o parser antigo.

**Armadilhas:**

- Não troque o parser de uma vez: **faça paridade primeiro**, com a fixture, e só então ligue o
  endpoint (T3). O fallback protege o que já funciona.
- O modo (extrato × fatura) NÃO pode virar estado global mutável no módulo puro.
- Não "conserte" a fatura mudando o vocabulário do EXTRATO: os dois vocabulários existem por motivos
  diferentes (`pdf.py` L36 × L47), e "pagamento" é resumo na fatura e movimentação legítima no extrato
  ("PIX RECEBIDO" de um pagamento).
- A **data agrupada** (`_extrair_por_dia_agrupado`) e a **linha dobrada** são redes de segurança: se a
  fatura entrar por elas, valide que as compras (e não os resumos) é que foram lidas.
- Faturas de cartão costumam trazer **cotação de compra internacional** e **coluna de parcelas**:
  confirme que elas ficam como `ignore` e não viram valor.
- Se mexer no que a fatura ENVIA na importação, revise o §I1 (destino cartão) e a dedup pelo cartão.
- Rode `npm run smoke`: as 33 telas precisam continuar em `ALL PAGES OK`.

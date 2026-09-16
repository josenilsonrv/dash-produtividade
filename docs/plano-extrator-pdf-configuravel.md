# Plano — Extrator de PDF configurável (Importações › PDF Extrato)

> **Documento de execução e registro.** O extrator de PDF passa a ter DUAS formas: **automática**
> (padrão, sem configurar nada) e **orientada pela estrutura** que o usuário informar. Contém o
> diagnóstico, as decisões (D1–D11) e os arquivos/testes. Leia **§0 — Como usar** antes.

---

## §0 — Como usar

1. Leia **§2 (decisões já tomadas)** — não se discutem; elas amarram o resto.
2. A tétrade do projeto continua valendo: **coleta → molde → fluxo → cálculos**. Aqui só a
   **coleta** (do PDF) muda; o **molde** (`backend/app/domain/ingest.py::normalizar`) fica
   **intocado** (§D11).
3. Ao mexer em qualquer ponto, rode:

```
npm run test:backend     # pytest backend/tests (inclui test_pdf*.py)
npm run verify           # test:frontend + smoke SSR + build tsc/vite
```

4. Quem for retomar o assunto deve começar por **§3 (arquitetura)** e **§5 (o que NÃO muda)**.

---

## §1 — Diagnóstico (o que existia)

| Peça | Onde | Estado antes |
|---|---|---|
| Ler o texto do PDF | `domain/pdf.py::extrair_texto` (`pypdf`) | ✅ |
| Parser conservador de extrato | `pdf.py::parse_linhas` (data no início + valor no FIM) | ✅ |
| Parser de fatura | `pdf.py::parse_linhas_fatura` | ✅ (não foi tocado) |
| Endpoint de prévia | `routers/imports.py::preview_pdf` (`POST /api/imports/pdf`) | ✅ |
| Cliente | `src/services/importPdf.ts` + `ImportFileModal` | ✅ |
| Interface de configuração | — | ❌ |
| Distinguir SALDO de VALOR | — | ❌ |

**O defeito que motivou o plano (§14):** em `Data | Descrição | ID | Valor | Saldo`, o parser
pegava o **último** valor monetário da linha e o `amount` saía com o **saldo** — que é ESTADO
financeiro, não VARIAÇÃO.

---

## §2 — Decisões (D1–D11)

| # | Decisão |
|---|---|
| **D1** | Evoluir o extrator existente (`domain/pdf.py`), **sem** um segundo extrator paralelo. Novos módulos puros: `pdf_config.py` (modelo/assinatura/resolução) e `pdf_estrutura.py` (análise + extração). |
| **D2** | As colunas vêm das **coordenadas reais x/y** do PDF (`visitor_text` composto com `cm`×`tm`), agrupadas por linha/célula em `pdf_estrutura.agrupar_fragmentos` (função pura, testável sem PDF). O texto do **modo layout** (`extraction_mode="layout"`) fica como **reserva**: ele estima a largura da fonte e, em PDF de fonte proporcional, chega a separar duas colunas por um único espaço (que a leitura por texto não distingue de duas palavras da mesma célula). |
| **D3** | O contrato da **coleta** segue `{date, description, amount, type}` (o mesmo do OFX/CSV). Internamente o valor é lido em **centavos inteiros**; na fronteira vira `amount` positivo + `type` (§24). |
| **D4** | A configuração do usuário **tem prioridade** sobre a inferência de posição (§12), mas o motor continua **validando** (§13). |
| **D5** | O modelo é resolvido por **cabeçalho → tipo/ordinal → posição**, nunca só por posição (§11). |
| **D6** | `POST /api/imports/pdf/analisar` (novo) alimenta o configurador; `POST /api/imports/pdf` ganha `config` (JSON, opcional) e devolve `extractionMode`/`confidence`/`avisos`/`diagnostics` de forma **aditiva**. |
| **D7** | O configurador é do caminho **extrato** (conta). A **fatura do cartão** (destino cartão) segue como estava. |
| **D8** | A **prévia não categoriza**: a coluna Categoria e o `<select>` por linha saíram; a categoria é resolvida no servidor e o usuário reclassifica depois. |
| **D9** | Os modelos salvos ficam no **`localStorage`** (`src/services/pdfExtractModels.ts`), listados de forma discreta na própria modal. A tabela `importTemplates` continua aposentada. |
| **D10** | O detalhe do lote expandido usa a **mesma estrutura** configurada (`Data | Descrição | Valor`) quando o lote foi importado com um modelo; nas demais origens nada muda. |
| **D11** | **O molde não muda.** `ingest.normalizar` (forma canônica), o `source='pdf'`, o `ImportJob`, a dedup, o saldo e o pareamento seguem iguais. |

**Modelo × molde** (o mesmo par do `plano-unificacao-importacao.md` §12):

| | **Modelo** (esta entrega) | **Molde** (`normalizar`) |
|---|---|---|
| O que é | Receita de leitura: onde estão DATA/DESCRIÇÃO/VALOR e o que IGNORAR | Forma canônica de todo dado |
| Onde atua | **Coleta** (servidor, `pdf_estrutura.py`) | Fronteira coleta → tratamento |
| É dado ou regra | Dado persistido (localStorage) | Código (função pura) |
| Muda? | **Novo** | **Não** |

---

## §3 — Arquitetura

```
COLETA (servidor, por origem)                             MOLDE            FLUXO único
─────────────────────────────────────────────────         ─────────────    ──────────────
PDF Extrato:
  extrair_texto        (texto simples)                    normalizar()     ingerir_lote()
  extrair_texto_layout (colunas)                          forma canônica   dedup · categoria
        ↓                                                  {date,           saldo · ImportJob
  analisar() ──► organização + colunas/elementos ──►        description,    pareamento
        │            + papel sugerido + assinatura           amount, type}
        ├── "Continuar automaticamente" ──► parse_extrato_automatico()
        │        (usa a config SUGERIDA; sem sugestão cai no parse_linhas conservador)
        └── "Configurar estrutura" ──► config do usuário ──► parse_com_configuracao()
OFX/CSV/Excel (navegador)                          ──────►
Pluggy / Mercado Pago (adaptadores)                ──────►
```

**Arquivos**

| Arquivo | Papel |
|---|---|
| `backend/app/domain/pdf.py` | Núcleo: texto simples, `extrair_fragmentos` (x/y por `visitor_text`), texto em modo layout (reserva), `parse_linhas` (conservador), `parse_linhas_fatura`, primitivas (`para_centavos`, `e_data`, `normalizar_texto`) |
| `backend/app/domain/pdf_config.py` | **Modelo**: papéis, validação/normalização, **assinatura** do documento e resolução por cabeçalho/tipo/posição |
| `backend/app/domain/pdf_estrutura.py` | **Análise** (agrupamento por coordenadas, organização, colunas, classificação de valores) e **extração** (configurada ou automática) |
| `backend/app/routers/imports.py` | `POST /imports/pdf/analisar` (novo) e `config` opcional no `POST /imports/pdf` |
| `src/services/importPdf.ts` | `analisarPdf`, `previewPdf({config})` e os tipos |
| `src/lib/pdfEstrutura.ts` | Regra pura do modelo (papéis, contrato, compatibilidade, estrutura do lote) |
| `src/services/pdfExtractModels.ts` | Modelos salvos + qual modelo cada lote usou (localStorage) |
| `src/components/import/EstruturadorExtrato.tsx` | Configurador visual (colunas/linhas + amostra) |
| `src/components/import/ImportFileModal.tsx` | Passos `estrutura-oferta` e `estrutura`; prévia sem categorizar |
| `src/components/import/ImportBatchDetails.tsx` | Estrutura `contrato` (3 colunas) ou `completa` |

### §3.1 Contrato da configuração

```jsonc
{
  "version": 1,
  "organization": "TABLE",            // TABLE | LIST | GROUPED_DATE | MULTILINE | UNKNOWN
  "mode": "columns",                  // "columns" | "lines"
  "columns": [ { "index": 0, "role": "date", "header": "Data", "tipo": "date", "ordinal": 0 } ],
  "lines": [ { "order": 0, "role": "description" } ],
  "groupDate": false,                 // data agrupadora vale para as movimentações seguintes
  "signature": "a1b2c3d4"             // assinatura do documento (§19)
}
```

Regras validadas no servidor (`pdf_config.validar_config`): **exatamente 1 DATA**, **≥1 DESCRIÇÃO**
e **≥1 VALOR DA MOVIMENTACAO**. Tudo o mais é `ignore`. Config inválida → **422** com mensagem.

### §3.2 Classificação dos valores (§15/§16)

Ordem de evidência: **rótulo do cabeçalho** (`valor`/`saldo`/`total`/...) → **continuidade**
(`saldo_anterior + amount = saldo_atual`) → **unicidade** (uma só coluna de dinheiro). Só
`TRANSACTION_AMOUNT` vira `amount`; na dúvida a resposta sai com `ambiguous: true` e
`confidence: "low"` — e a tela sugere configurar (§28), em vez de escolher arbitrariamente.

### §3.3 Pipeline geométrico — o que o mercado faz (e foi replicado)

Ordem de evidência, da mais forte para a mais fraca — é assim que ferramentas consagradas
(Camelot, pdfplumber, Tabula) e os extratos dos bancos são tratados:

1. **Células com coordenadas** (`pdf.extrair_fragmentos` via `visitor_text`, compondo `cm`×`tm`) —
   a base de tudo; sem posição não há tabela, só texto.
2. **Réguas do PDF** (`pdf.extrair_reguas`, modo *lattice*): os operadores `re`/`m`/`l` são lidos
   acompanhando a matriz corrente (`q`/`Q`/`cm`). Verticais → **colunas**; horizontais → **faixa da
   tabela** (tudo o que está acima da primeira régua e abaixo da última está fora dela).
3. **Legenda** (`_indice_do_cabecalho`): a linha que mais se explica — **rótulos conhecidos**
   (`data`, `descrição`, `valor`, `saldo`, `id`…) + **alinhamento** com as linhas seguintes. Só
   depois de achá-la é que se definem as colunas.
4. **Colunas**: cada célula da legenda **ancora** uma coluna, que vai até a próxima
   (`_bandas_da_legenda`) — é o que mantém `Valor` (rótulo à esquerda) e `10,60` (número à DIREITA)
   na mesma coluna. Sem legenda, **projeção no eixo X** (`bandas_por_projecao`, modo *stream*):
   corta nos **corredores vazios** entre colunas.
5. **Corpo da tabela** (`corpo_da_tabela`): só as linhas **abaixo da legenda** e **na mesma grade**;
   termina na primeira sequência de linhas que não encaixam (resumo, rodapé, outro bloco).
6. **Atribuição por SOBREPOSIÇÃO de intervalo** (`_banda_da_celula`), não por "ponto mais próximo"
   — uma célula nunca rouba o texto da coluna vizinha.
7. **Semântica por último**: tipo por coluna (data/dinheiro/texto), rótulo do cabeçalho
   (`Valor` × `Saldo`), continuidade dos saldos (§16) e o vocabulário de resumo/cabeçalho (§25).
8. **Modelo do usuário por cima**, com prioridade sobre a inferência (§12) e o motor validando (§13).

O texto do **modo layout** do `pypdf` (estimativa de largura por caractere) fica como **reserva**
para quando o PDF não entregar coordenadas — nesse caso a grade pode sair imprecisa, mas a extração
automática continua.


```
IMPORTAR PDF EXTRATO → escolher arquivo → /imports/pdf/analisar
        ↓
"Configurar estrutura do extrato?"   (etapa OPCIONAL)
   ├── Continuar automaticamente ──────────────────────────────► extração automática
   └── Configurar estrutura → DATA / DESCRIÇÃO / VALOR / IGNORAR → [Salvar] ─► aplicar
        ↓
   PRÉVIA (Data | Descrição | Valor — sem categorizar)
        ↓
   CONFIRMAR → POST /api/imports → Histórico
```

**O configurador mostra a TABELA LIDA, não uma lista de colunas.** As legendas ficam na
horizontal (uma por coluna, cada uma com o seletor de FUNÇÃO e a dica do tipo lido —
`data`/`dinheiro`/`saldo`/`texto`) e **cada linha de exemplo é uma movimentação**, com as células
na coluna certa. É correção de uso: a primeira versão listava uma coluna por linha da tela e
concatenava os valores (`a · b · c`), o que fazia as legendas parecerem empilhadas na vertical e as
movimentações parecerem grudadas. Guardado por `EstruturadorExtrato.test.tsx` (render SSR).

- Modelo salvo compatível aparece discreto: `Modelo de extração reconhecido: <nome>` com
  `[Usar modelo] [Editar configuração]`.
- `Modelos salvos (N)` abre a lista (aplicar/excluir) dentro da própria modal.
- `[ ] Salvar esta configuração para próximos extratos semelhantes` + nome sugerido.
- `confidence: low` na prévia → aviso + link `Configurar estrutura` (reusa a análise em cache).

---

## §5 — O que NÃO muda

- **Molde** (`ingest.normalizar`), contrato do `Candidato`, `source='pdf'`, `ImportJob`.
- Outros extratores (OFX/CSV/Excel), Open Finance, Mercado Pago e a **fatura do cartão**.
- `POST /api/imports`, deduplicação, categorização, saldo, conciliação e Histórico.
- **Sem migração de banco**: os modelos são preferência local.
- `parse_linhas` e `parse_linhas_fatura` mantêm assinatura e comportamento — o caminho automático
  cai neles quando não há sugestão segura (nenhum PDF que funcionava deixa de funcionar).

---

## §6 — Testes

| Arquivo | Cobre |
|---|---|
| `backend/tests/test_pdf_config.py` | papéis/modo, validação (1 data, descrição, valor), papel inválido, assinatura estável e resolução por cabeçalho/tipo/posição, modelo incompatível |
| `backend/tests/test_pdf_estrutura.py` | análise (tabela com saldo, ambiguidade, data agrupadora, layout desconhecido), **teste crítico §31 A–D**, descrição multilinha, quebra de página, várias movimentações sob a mesma data, automático sem confundir saldo, continuidade sem rótulo |
| `backend/tests/test_pdf.py` | endpoints: `/pdf/analisar` (+ dono do workspace), automático que não confunde saldo, config com prioridade, config inválida → 422 |
| `src/lib/pdfEstrutura.test.ts` | rótulos, montagem do modelo, contrato, formato enviado, compatibilidade (§19), estrutura do lote (§D10) |
| `src/services/pdfExtractModels.test.ts` | salvar/listar/remover, atualização sem duplicar, reconhecimento por assinatura, uso por lote |
| `src/services/importPdf.test.ts` | `/analisar`, `config` enviado só quando existe, modo fatura intacto |
| `src/lib/importMessages.test.ts` | a mensagem do SERVIDOR prevalece no erro de importação e o status HTTP aparece no detalhe |
| `src/components/import/PreviaDoLote.test.tsx` | prévia com mais de 50 linhas → **todas** renderizadas; as três contagens separadas; o detalhamento do que ficou de fora |

---

## §7 — Critério de aceitação (verificado)

| # | Critério | Como foi atendido |
|---|---|---|
| 1 | Importar sem configurar nada | `Continuar automaticamente`; sem sugestão segura, `parse_linhas` (comportamento antigo) |
| 2 | Configurar de forma opcional | A escolha das colunas vive **dentro da janela de importação** (bloco "Colunas do documento" + `EstruturadorExtrato`): não há mais a janela de oferta nem a de configurador. Opcional de verdade — o botão principal é "Aplicar" e depois "Importar" |
| 3 | Identificar DATA / DESCRIÇÃO / VALOR / IGNORAR | Papéis em `pdf_config.ROLES` e nos `<select>` de cada coluna/elemento |
| 4 | A ordem não define o significado | Teste crítico §31 A–D (`test_pdf_estrutura.py`) |
| 5 | Saldo não vira `amount` | Classificação (`BALANCE`) + continuidade + avisos; testes de tabela e de coluna sem rótulo |
| 6 | Configuração > inferência espacial | `resolver_config` + `_extrair_por_colunas` (a coluna marcada manda) |
| 7 | O motor valida a configuração | Data reconhecível, valor ≠ 0; `validations.balanceMath` |
| 8 | Prévia antes de importar | Etapa `preview` inalterada (agora sem categorizar) |
| 9 | Salvar e reutilizar modelos | `pdfExtractModels` + **assinatura** do documento (§18/§19) |
| 10 | Contrato final `{date, description, amount}` | `_item()` e o molde continuam produzindo exatamente isso |
| **11** | **IMPORTAR TODAS as movimentações do arquivo** | A extração lê **tudo o que está abaixo da legenda** (não exige a grade: página com estrutura deslocada não perde lançamento), com data herdada, data por extenso (com ou sem ano), valor com espaço não separável/negativo entre parênteses, várias colunas de valor, coluna de valor de reserva, **último recurso em qualquer coluna de dinheiro**, descrição de continuação e **descrição vazia não descarta** o lançamento. As linhas de **legenda repetida** e de **resumo/rodapé** são descartadas pelo vocabulário (§25) — sem poluir a descrição vizinha. Guardado por `test_todas_as_movimentacoes_do_arquivo_sao_importadas` (8 movimentações com cabeçalho repetido, rodapé no meio e valores atípicos) |
| **12** | O botão principal **aplica** a estrutura sem sair da janela | O botão da janela de importação nasce como **Aplicar** (relê o arquivo com as colunas escolhidas) e passa a **Importar N transações** depois de aplicado — `src/lib/importWindow.ts`. A pendência do contrato explica por que ele fica indisponível, e **o erro da extração aparece na própria janela**: antes uma configuração que não casava com o PDF falhava em silêncio (e havia um botão "Salvar" numa segunda janela, que confundia o fluxo) |
| **13** | **Débito e crédito em colunas separadas** | `debito`, `credito`, `entrada`, `saida` e `lancamento` entraram em `ROTULOS_VALOR`; os TOTAIS são checados **antes** dos rótulos genéricos de valor (`Total de saídas` continua resumo). As DUAS colunas ficam como `TRANSACTION_AMOUNT` (nenhuma é rebaixada a `BALANCE`) e o **sinal pode vir da coluna** (`_sinal_do_valor`): um débito sem `-` no texto continua `expense`. Guardado por `test_debito_e_credito_em_colunas_separadas_sao_lidos` |
| **14** | **Duas movimentações na MESMA linha visual** | `_dividir_linha_dobrada` agrupa por BANDA: quando cada banda tem exatamente duas células, a k-ésima ocorrência de cada banda forma a k-ésima linha lógica (o layout "duas por linha" intercala as células em x). Sem a evidência, a linha entra no diagnóstico como `ROW_NOT_SPLIT` — **nada é descartado em silêncio**. Guardado por `test_duas_movimentacoes_na_mesma_linha_visual_viram_duas` |
| **15** | **Contagem honesta do que ficou de fora** | `_diagnostico` separa **`foraDaTabela`** (rodapé/resumo/legenda repetida — ruído do documento) de **`naoReconhecidas`** (sem data/valor — exige ação) e devolve `motivos` agregados; `ignored` continua sendo a SOMA. O detalhamento deixou de ser truncado em 20 (`LIMITE_IGNORADOS = 200`). Guardado por `test_rodape_e_resumo_contam_separado_do_que_nao_foi_reconhecido` |
| **16** | **A prévia é conferível** | A tabela renderiza **todas** as linhas lidas (antes cortava em 50) e as três origens aparecem separadas: movimentações lidas, fora da tabela e não reconhecidas. "Ver o que ficou de fora" mostra cada linha descartada com o motivo traduzido (`PreviaDoLote`). Guardado por `PreviaDoLote.test.tsx` |
| **17** | **O erro real da importação aparece** | O toast de `importTransactions` passou a mostrar a **mensagem do servidor** (`mensagemDaFalhaDeImportacao`, com o status no `console.error`), em vez do texto genérico "Não foi possível importar o lote". Guardado por `importMessages.test.ts` |
| **18** | **A legenda que delimita o corpo é a PRIMEIRA** | Extratos repetem a legenda no topo de CADA página. Escolher pela pontuação elegia a legenda de uma página do MEIO e tudo o que vinha antes era descartado como se estivesse "acima da legenda": **3 das 13 páginas do extrato real do Mercado Pago** sumiam (130 de 166 movimentações), sem entrar em `ignoradas`. Guardado por `test_legenda_repetida_em_cada_pagina_nao_corta_as_primeiras` |
| **19** | **Célula que disputa uma banda ocupada não é descartada** | Um valor longo começa um pouco à ESQUERDA da coluna; ele caía na banda do ID (já ocupada) e `mapear_linha` **descartava em silêncio** — a última linha do extrato real (`R$ -3.000,00`) desaparecia e as saídas ficavam exatamente R$ 3.000,00 menores que as do próprio PDF. Agora a célula ocupa a banda livre mais adequada (`_banda_livre_mais_proxima`). Guardado por `test_valor_deslocado_para_a_esquerda_nao_e_perdido` |
| **20** | **Continuar a descrição não é "ficar de fora"** | No extrato real a descrição é quebrada em 2-3 linhas que vêm ANTES da linha do valor. Essa continuação entra na descrição da movimentação seguinte, mas era contada como "não reconhecida": 114 das 141 "linhas que ficaram de fora" eram texto já aproveitado. Agora a contagem é 27 + 0 |


---

## §8 — Limitações conhecidas (conscientes)

- **A leitura por TEXTO do modo layout é reserva, não o caminho principal.** As colunas vêm das
  **coordenadas x/y** do PDF (`visitor_text`). Se o PDF não entregar fragmentos posicionados (raro),
  a análise cai no texto do modo layout — que estima a largura da fonte e, em fonte proporcional,
  pode juntar duas colunas (a linha inteira vira uma célula) e a organização cai para
  `LIST`/`GROUPED_DATE`/`UNKNOWN`. Nesse caso a extração automática continua (texto simples + parser
  conservador), mas a grade do configurador fica imprecisa — motivo: `docs/plano-…` §D2.
- **A estimativa de largura é conservadora de propósito** (~0,3 em por caractere): superestimar
  comeria o vão real entre colunas e voltaria a juntar células. Subestimar, no pior caso, cria uma
  coluna a mais — e o agrupamento de inícios vizinhos resolve.
- **OCR continua fora de escopo**: PDF de imagem responde 422 com a explicação de sempre.
- **A fatura do cartão ainda NÃO usa este leitor**: ela segue no parser de linhas próprio
  (`parse_linhas_fatura`), com o vocabulário e as parcelas dela. O caminho para trazer a geometria para
  a fatura — com paridade testada, vocabulário por modo e parcelas como pós-processamento — está
  descrito em **`docs/prompt-extrator-fatura-cartao.md`**.
- **Modelos são locais ao navegador** (D9): não acompanham o usuário entre dispositivos.
- **O caminho automático só decide quando tem evidência**; caso contrário devolve
  `AUTOMATIC_LEGACY` + `confidence: low` e a tela oferece configurar — preferimos isso a adivinhar.
- **A quebra de página** é reconstruída pelas linhas marcadas como `IGNORAR` (cabeçalho repetido);
  sem configuração, linhas de cabeçalho no meio da descrição podem entrar no texto extraído.
- **A divisão da linha dobrada exige evidência geométrica**: cada banda precisa ter exatamente
  duas células. Layouts em que as duas movimentações compartilham bandas de forma irregular entram
  como `ROW_NOT_SPLIT` no diagnóstico (visível em "Ver o que ficou de fora") em vez de serem
  divididos por chute.
- **A contagem separada depende do caminho estruturado.** No modo FATURA e no parser conservador
  (`AUTOMATIC_LEGACY`) o servidor não separa os motivos: `foraDaTabela` fica 0 e `naoReconhecidas`
  recebe o total, para a soma continuar fechando com `ignored`. A tela mostra as duas contagens
  como uma só nesse caso.
- **Validação com o arquivo real (feita)**: no extrato do Mercado Pago usado como referência
  (13 páginas, período 01-08-2026 a 31-08-2026), a extração passou de **130 para 166
  movimentações** e a soma fecha com os totais que o PRÓPRIO PDF declara:

  | | Antes | Depois | PDF |
  |---|---|---|---|
  | movimentações | 130 | **166** | 166 linhas com data + valor |
  | entradas | R$ 5.272,80 | R$ 5.272,80 | R$ 5.272,80 |
  | saídas | R$ 1.842,44 | **R$ 4.842,44** | R$ 4.842,44 |
  | saldo final | R$ 3.430,36 | **R$ 430,36** | R$ 430,36 |

  A contagem de "linhas de fora" caiu de 141 (27 fora da tabela + 114 não reconhecidas) para
  **38 (todas fora da tabela, 0 não reconhecidas)**.
- **A gravação do lote cresce com `linhas × histórico`**: a importação compara o arquivo inteiro com
  os lançamentos do workspace. Medido em SQLite local, com um extrato de 166 linhas: base 0 → 0,5 s ·
  500 → 3,0 s · 2.000 → 10,5 s · 5.000 → 27,2 s · 10.000 → 68,9 s · 20.000 → 149,7 s. O teto de 60 s
  de `src/services/api.ts` abortava a importação no meio; por isso o `POST /api/imports` usa
  `api.postLote` (teto de 300 s), e a prévia **avisa** quando o produto passa de 6 milhões.
  **Otimizar a ingestão continua pendente** — fora do escopo desta correção, porque mexe no fluxo
  único de ingestão: o plano completo (bloqueios, etapas, guardas e como medir) está em
  **`docs/plano-escala-importacao.md`**.
- **A prévia não desenha milhares de linhas de uma vez** (`LIMITE_VISIVEL = 200`, em
  `PreviaDoLote`): o resto sai em "Mostrar mais", e a contagem total ("Mostrando 200 de N") fica
  sempre visível. É limite de RENDERIZAÇÃO, não de dado — diferente do corte fixo em 50, que
  escondia linhas sem avisar.
- **Data agrupada COM a data dividindo a linha com o saldo (Banco Inter)**: o extrato traz
  `19 de Junho de 2026 Saldo do dia: R$ 0,00` abrindo o dia e, abaixo, `descricao ... valor` com o
  valor no FIM. A leitura por TABELA não dá conta (a legenda `Valor`/`Saldo por transação` fica
  grudada na primeira data e as colunas projetadas não separam descrição de valor): o resultado era
  **ZERO movimentação**. `_extrair_por_dia_agrupado` é a rede de segurança — só entra quando a
  extração estruturada não produz nada — e usa `e_data_no_inicio` (data que abre a linha) e
  `e_data_na_linha` (data no meio, quando a legenda vem antes). No arquivo real: **111 de 111
  movimentações** (antes: 0). Vale registrar o detalhe que custou metade do extrato: a checagem de
  vocabulário por substring casava o rótulo `id` de `ROTULOS_DOCUMENTO` dentro de "receb**id**o" e
  descartava todas as ENTRADAS — por isso a rede usa o rótulo de SALDO (palavra longa) e o resumo
  **ancorado no início**. Nesse layout a análise devolve só duas colunas de texto sem cabeçalho, e o
  editor de colunas **continua aparecendo** (com um aviso de que a leitura vem da data agrupada): uma
  versão anterior escondia o editor quando a análise não tinha data/valor (`temColunasUteis`) e o
  efeito foi a queixa de que a seleção das colunas havia sumido — quem decide o que serve é o usuário
  (`mostrarEditorDeColunas`).
- **Legenda com coluna fora do vocabulário (outros bancos)**: `_e_legenda_parcial` aceita a
  primeira linha com ao menos DOIS rótulos conhecidos e nenhuma célula com data/valor — cobre
  cabeçalhos como `Dependencia Origem` / `Data do Balancete` / `Numero do documento` (Banco do
  Brasil) sem voltar a ancorar na legenda de uma página do meio. O vocabulário cobre os cabeçalhos
  comuns do mercado (data/histórico/descrição/lançamento; valor/vl­r/débito/crédito/entrada/saída;
  saldo; documento/id). **Para o que não casar, o caminho é o configurador**: escolher as colunas à
  mão e salvar o modelo — ele é reaplicado automaticamente em extratos do mesmo layout, pela
  assinatura do documento (§18/§19).

---

## §9 — Armadilha conhecida: efeito de reset da modal × arrays do `AppContext`

**Sintoma** (relatado em uso): a **escolha das colunas do extrato sumia** — a modal voltava ao
passo de escolher o arquivo, como se a análise nunca tivesse acontecido. (Na época era uma janela
separada de configurador; hoje a escolha vive dentro da janela de importação, e o defeito seria
ver as colunas voltarem ao estado inicial.)

**Causa:** o `AppContext` monta o valor com `.filter(...)`:

```tsx
accounts: accounts.items.filter((a) => a.workspaceId === currentWorkspace.id),
cards: cards.items.filter((c) => c.workspaceId === currentWorkspace.id),
```

`filter` devolve um **array novo a cada render** do provider. O efeito de reset do `ImportFileModal`
listava `accounts`/`cards` nas dependências, então **qualquer re-render do provider** (toast, evento
de tempo real, `refresh()` de qualquer coleção, troca de workspace) re-executava o efeito e zerava o
estado — inclusive `analisePdf` e `modeloEstrutura`. No fluxo antigo (arquivo → prévia) a janela era
curta e o defeito quase não aparecia; com a análise + a etapa de escolha, ele ficou evidente.

**Conserto (não desfaça):**
1. O reset roda **uma vez por abertura** (`useRef`), com dependências só de `isOpen`/`destinoPadrao`.
2. O preenchimento de conta/cartão padrão virou um **efeito separado que nunca limpa nada** — só
   age quando o campo está vazio.
3. Se a **análise falhar**, a modal cai na extração automática de sempre (`lerPdf`) em vez de
   devolver o usuário à tela de arquivo.

**Ao mexer em qualquer efeito que dependa do contexto:** use valores primitivos (ids, flags) ou
`useRef` — nunca os arrays/objetos de coleção.

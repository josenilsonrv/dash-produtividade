# Como executar as suítes (e por que não ficar tentando)

> Documento para **humanos e agentes**. Ele existe porque uma execução do P3 gastou tempo repetindo
> tentativas que falhavam pelo **ambiente de execução**, não pelo código. Se você é um agente: leia
> isto **antes** de rodar `pytest`/`npm` e siga a receita.

## O que existe

| Comando | O que roda | Duração típica |
|---|---|---|
| `npm run test:frontend` | Vitest (`src/`): unitarios + auditorias de layout/botoes/mobile/calculos em `src/tests/` | ~10 s |
| `npm run build` | `tsc` (tipos) + bundle | ~5-10 s |
| `npm run smoke` | Build SSR de `scripts/smoke-render.tsx` + render das telas + guardas | ~30-45 s |
| `npm run test:backend` | `pytest backend/tests` (SQLite em memória), incluindo a inspeção do servidor | ~40-60 s |
| **backend em 3 etapas (3A/3B/3C)** | os MESMOS 60 arquivos de `backend/tests/test_*.py`, em 3 blocos temáticos (ver abaixo) | ~15-25 s cada |
| `npm run inspect` | `test:frontend` + `build` + `test:backend` (inspeção completa) | ~60-80 s |
| `npm run verify` | `test:frontend` + `smoke` + `build` | ~50-70 s |
| hook `.githooks/pre-push` | `test:frontend` + `build` + `pytest` (via `scripts/antes-do-push.mjs`) | ~60-80 s |
| `... -m pytest backend/tests` | o mesmo, direto no venv | ~40-60 s |

## Suítes COMPLETAS — a ordem recomendada (4 etapas)

Rode **tudo**, nesta ordem, antes de publicar. As etapas rápidas cabem no primeiro plano; o backend
entra **dividido em 3** — assim **nenhum bloco passa do teto de ~30 s** e você não precisa do
segundo plano do Problema 1.

| # | Etapa | Comando | Referência de hoje |
|---|---|---|---|
| 1 | Unitários + auditorias do front | `npm run test:frontend` | **73 arquivos / 621 testes**, ~20 s |
| 2 | Tipos + bundle | `$env:VITE_API_URL='/api'; npm run build` | ~5 s |
| 3A | Backend — **domínio, cálculos e paridade** | lista `$A` abaixo | **188 testes** |
| 3B | Backend — **rotas/API e fluxos** | lista `$B` abaixo | verde |
| 3C | Backend — **integrações, serviços e infra** | lista `$C` abaixo | verde (com os 5 `s` do RLS) |
| 4 | Push | `git push` (roda o hook = etapas 1+2+3 de novo) | — |

> O `VITE_API_URL=/api` da etapa 2 é o mesmo que o hook usa: a guarda de build do `vite.config.ts`
> **falha de propósito** em produção sem a variável.

### Etapa 3 dividida — as três listas (cobrem os 60 arquivos `test_*.py`)

```powershell
# 3A — DOMÍNIO, CÁLCULOS e PARIDADE (23 arquivos)
$A = 'test_calculos_parity','test_categorization_parity','test_dedup_parity','test_dre_parity',
     'test_installments_parity','test_naming_parity','test_patrimony_parity','test_recurrence_parity',
     'test_series_parity','test_statements_parity','test_balances','test_divergence','test_invariantes',
     'test_dedup_cruzada','test_matching','test_provenance','test_origem_contrato','test_categorization',
     'test_categorizacao_fluxo','test_category_keywords','test_system_categories','test_ingest',
     'test_ingest_fatiado'

# 3B — ROTAS/API e FLUXOS (22 arquivos)
$B = 'test_accounts','test_accounts_remocao','test_analytics','test_antecipacao','test_api_domain',
     'test_api_transactions','test_audit','test_category_rules','test_fluxo_provedor','test_import_preview',
     'test_import_queue','test_inventory_api','test_inventory_flow','test_lastro','test_maintenance',
     'test_parcelas','test_patrimony_movements','test_payroll','test_payroll_api','test_regressions',
     'test_remocao_agnostica','test_series_api'

# 3C — INTEGRAÇÕES, SERVIÇOS e INFRA (15 arquivos — inclui os arquivos pesados)
$C = 'test_bootstrap','test_config','test_env_example','test_inspecao_sistema','test_logs_sem_segredo',
     'test_mercadopago','test_observability','test_openfinance','test_pdf','test_pdf_config',
     'test_pdf_estrutura','test_rate_limit','test_realtime','test_rls_integration','test_security'
```

**UMA etapa por chamada** (é o que mantém cada bloco abaixo do teto de ~30 s):

```powershell
node scripts/python-do-venv.mjs -m pytest ($A | ForEach-Object { "backend/tests/$_.py" }) -q -p no:warnings
# ... e, na chamada seguinte, troque $A por $B e depois por $C. Leia "pytest_exit=0" e o progresso
# com apenas "." e "s" (sem F/E) — o resumo nao chega ao arquivo em alguns terminais.
```

**Guarda do split** (nenhum arquivo de teste fica de fora): a união das três listas tem de bater com
os arquivos no disco — `Compare-Object` **vazio** é o esperado.

```powershell
$lista     = @($A + $B + $C) | Sort-Object -Unique
$noDisco   = (Get-ChildItem backend\tests\test_*.py).BaseName | Sort-Object
Compare-Object $lista $noDisco        # vazio = cobertura completa
```

**Quando usar a suíte inteira de uma vez:** `npm run test:backend` (ou o pytest direto) roda a união
das três — use só quando aceitar o segundo plano do Problema 1. O hook de pre-push roda assim; por
isso o `git push` também precisa do padrão destacado (Problema 4).

## Problema 1 — o harness corta comando em ~30 s (e mata o processo)

Qualquer comando que passe de **~30 s** é **abortado** e o processo é **encerrado**. Isso derruba a
suíte backend completa, o `npm run smoke`, o `npm run verify` e o `git push` (que roda o hook).

**Receita correta (destacar e consultar o arquivo):** inicie em segundo plano com
`Start-Process -WindowStyle Hidden` e **consulte o arquivo em chamadas seguintes** — sem iniciar
outro processo pesado no meio.

```powershell
# 1) inicia (retorna na hora) e grava o resultado + o codigo de saida
Start-Process -FilePath 'cmd.exe' -ArgumentList '/c',
  'backend\.venv\Scripts\python.exe -m pytest backend/tests -q -p no:warnings > bsuite.out 2>&1 && echo EXIT=0 >> bsuite.out || echo EXIT=1 >> bsuite.out' `
  -WindowStyle Hidden

# 2) em OUTRA chamada, acompanhe ate aparecer "EXIT="
Get-Content bsuite.out -Tail 5
```

O marcador **`EXIT=0`** (ou `EXIT=1`) e a prova do resultado — o resumo do pytest nem sempre chega
ao arquivo antes de o processo sair, mas o progresso com **apenas `.` e `s`** (sem `F`/`E`) tambem
indica zero falhas.

**Alternativa: fatiar.** Se preferir rodar no primeiro plano, divida por arquivos (cada bloco
abaixo de 30 s):

```powershell
$g = 'test_audit','test_bootstrap','test_calculos_parity' | ForEach-Object { "backend/tests/$_.py" }
backend\.venv\Scripts\python.exe -m pytest $g -q -p no:warnings
```

## Problema 2 — `Start-Job` NÃO serve

Um `Start-Job` pertence a **sessão** que o criou: quando a chamada do shell termina, o job morre e
você fica com um log pela metade. **Use `Start-Process -WindowStyle Hidden`** (comprovadamente
sobrevive entre chamadas). `Start-Process -NoNewWindow` também não volta rápido o suficiente.

## Problema 3 — PowerShell "falseia" o código de saída

Processo nativo escrevendo em **`stderr`** vira `NativeCommandError` no PowerShell e pode ser lido
como falha do comando mesmo quando o programa saiu com `0` — e um `exit 1` real pode passar como
erro de outra coisa. Padrao do projeto: **redirecione para arquivo dentro de `cmd /c`**:

```powershell
cmd /c "backend\.venv\Scripts\python.exe -m pytest backend\tests -q > saida.out 2>&1"
```

No pytest, `-p no:warnings` reduz o ruído de `stderr` que dispara o problema.

## Problema 4 — hook de pre-push e o `git push`

O hook roda as três etapas e **também passa de 30 s**. O `git push` precisa ser disparado no mesmo
padrao destacado do Problema 1:

```powershell
Start-Process -FilePath 'cmd.exe' -ArgumentList '/c',
  'git push > push.out 2>&1 && echo EXIT=0 >> push.out || echo EXIT=1 >> push.out' `
  -WindowStyle Hidden
# depois: Get-Content push.out -Tail 20   (procure "VERIFICACAO: OK" e "EXIT=0")
```

Se o hook falhar, a mensagem começa com **`VERIFICACAO: FALHOU em <etapa>`**. Corrija e tente de
novo. **Nunca** use `--no-verify` para contornar (o gate existe para não publicar quebrado).
Antes do push vale adiantar as etapas: `npm run test:frontend`, `npm run build` e o pytest — assim,
se algo vermelho aparecer, você já sabe onde.

## Problema 5 — `alembic` conecta no banco REAL

`alembic current`/`check` leem a URL de `backend/.env` e **falam com o Postgres de verdade**.
`check` **só compara** (`No new upgrade operations detected.` = sem drift). Aplicar migração **exige
backup** — ver `docs/migracoes.md`. Esses comandos são rápidos e cabem no primeiro plano.

## Problema 6 — os 5 testes de RLS ficam pulados

A suite padrao roda em **SQLite** e mostra `5 skipped`: são os testes de RLS. Para exercitá-los
contra o Postgres real:

```powershell
$env:RUN_DB_TESTS='1'; npm run test:backend
```

## Variáveis que a suíte já fixa (não mexa)

`backend/tests/conftest.py` fixa `APP_ENV=development`, `AUTH_ENABLED=false`, `SEED_DEMO_DATA=false`,
`IMPORT_WORKER_ENABLED=false` (o worker não compete com o `TestClient`) e `RATE_LIMIT_ENABLED=false`
(a suite dispara centenas de requisições e estouraria os tetos). Os testes que exercitam fila ou
rate limit **ligam** de propósito, com `monkeypatch.setattr(settings, ...)`.

## Receita pronta (copiar e colar)

```powershell
# Rapidos, em primeiro plano:
npm run test:frontend
npm run build

# Lentos, destacados (uma chamada inicia; as seguintes consultam):
Start-Process cmd.exe -ArgumentList '/c','backend\.venv\Scripts\python.exe -m pytest backend/tests -q -p no:warnings > bsuite.out 2>&1 && echo EXIT=0 >> bsuite.out || echo EXIT=1 >> bsuite.out' -WindowStyle Hidden
Start-Process cmd.exe -ArgumentList '/c','npm run verify > verify.out 2>&1 && echo EXIT=0 >> verify.out || echo EXIT=1 >> verify.out' -WindowStyle Hidden
# ... e consulte: Get-Content bsuite.out -Tail 5  /  Get-Content verify.out -Tail 5

# Prova de schema:
backend\.venv\Scripts\python.exe -m alembic -c backend/alembic.ini check
```

**Limpeza:** os arquivos `*.out`/`*.err` de acompanhamento são de trabalho. NÃO os versione (não
rode `git add -A`); apague depois.

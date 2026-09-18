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
| `npm run inspect` | `test:frontend` + `build` + `test:backend` (inspeção completa) | ~60-80 s |
| `npm run verify` | `test:frontend` + `smoke` + `build` | ~50-70 s |
| hook `.githooks/pre-push` | `test:frontend` + `build` + `pytest` (via `scripts/antes-do-push.mjs`) | ~60-80 s |
| `... -m pytest backend/tests` | o mesmo, direto no venv | ~40-60 s |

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

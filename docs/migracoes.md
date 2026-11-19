# Aplicar as migrações no banco real

O schema é versionado por **Alembic** e as migrações são a **fonte da verdade** — os modelos em
`backend/app/models.py` dizem *o que* o schema deve ser, e as revisões levam o banco até lá.
Nunca altere tabela direto no painel do Supabase.

> **Por que isto é obrigatório (incidente real).** O `create_all` do boot **não altera tabela
> existente**: em produção o banco ficou **9 revisões atrás**, as colunas novas não existiam e
> `categories`, `accounts`, `transactions` e `userProfile` passaram a responder **500**. O app
> exibia *"Sem conexão com o servidor"* porque o `/api/health` testava apenas conectividade e
> dizia `ok`. Pior: as tabelas que faltavam eram criadas pelo próprio boot **sem RLS**, ficando
> expostas à chave pública do projeto.
>
> Desde então: o `create_all` **não roda mais em Postgres** (`backend/app/db.py`), o boot
> registra `SCHEMA ATRASADO` no log (`backend/app/main.py`) e o `/api/health` reporta
> `schema: {current, head}` — a chave só aparece quando o banco está atrás.

> Substitua `<backend>` pelas instruções do seu terminal. Todos os comandos rodam a partir da
> pasta `backend/` (onde ficam `alembic.ini` e `.env`).

## 0. Antes de tudo: backup

1. No painel do Supabase: **Database → Backups** (ou `pg_dump` da conexão direta). Guarde uma
   cópia antes de aplicar.
2. Confirme o que está aplicado hoje:

```powershell
cd backend
.venv\Scripts\python.exe -m alembic current
.venv\Scripts\python.exe -m alembic heads
```

O `current` diz em que revisão o banco está; o `heads` diz qual é a **cabeça** do código. Se houver
mais de uma linha em `heads`, o histórico tem ramificação e não se aplica — resolva antes.

## 1. Configurar a URL de migração

A URL **não** fica no `alembic.ini` (segredo não é versionado) e **não** pode ser a do pooler
(porta `6543`): DDL no transaction pooler não é confiável. Use a **conexão direta** (porta `5432`)
em `backend/.env`:

```dotenv
SUPABASE_MIGRATION_DB_URL=postgresql://postgres:<senha>@db.<projeto>.supabase.co:5432/postgres
```

`SUPABASE_DB_URL` (pooler) continua sendo a conexão da API; só a migração usa a direta.

## 2. Aplicar

```powershell
cd backend
.venv\Scripts\python.exe -m alembic upgrade head
```

Isso aplica, **em ordem**, as revisões abaixo (as já aplicadas são puladas):

| # | Revisão | O que cria |
|---|---|---|
| 1 | `b7f4c1d92e08` | tabela `ignoredMovements` (+ RLS por workspace) — movimento externo que o usuário desfez |
| 2 | `c9d1f0a4b2e7` | `transactions.counterparties`, `categorySource`, `source` (+ backfill da origem) e a tabela `categoryRules` (+ RLS por dono) |
| 3 | `d4e7b2c9a1f3` | `accounts.balanceSource` (+ backfill) e `userProfile.defaultAccountId` |
| 4 | `e8f1a3b6c2d9` | `categories.categoryKey` — chave estável das categorias padrão (§48) |
| 5 | `f1a2b3c4d5e6` | `transactions.userEdited` — o lançamento que o usuário assumiu (§50) |
| 6 | `a7b8c9d0e1f2` | `accounts.balanceAnchor`, `balanceAnchorDate`, `balanceCheckedAt`, `balanceDivergence` — diagnóstico de divergência (§51) |
| 7 | `b2c3d4e5f6a7` | `transactions.transferGroupId`, `absorbedExternalIds` — pareamento das duas pontas (§52) |
| 8 | `c3d4e5f6a7b8` | `transactions.originalDescription` — nome original (§53) |
| 9 | `e5f6a7b8c9d0` | `ignoredMovements.kind` — motivo do registro: `undone` × `not_duplicate` (§56) |
| 10 | `f2b3c4d5e6a7` | alinhamento de tipos/defaults com os modelos: `accounts.balanceAnchor`/`balanceDivergence` (`double precision` → `numeric(14,2)`), `transactions.absorbedExternalIds` (`json` → `jsonb`) e o `server_default` de `ignoredMovements.kind` |
| 11 | `a1b2c3d4e5f6` | `importJobs.ignored` — movimentos que o usuário desfez passam a ter contagem própria (não somam em `duplicates`) |
| 12 | `a2c4e6b8d0f1` | tabela `categoryKeywords` (+ RLS de leitura para `authenticated` + **backfill**) — o dicionário de palavras-chave vira DADO (§P12) |
| 13 | `b3c5d7e9f1a2` | `transactions.occurredAt` — a **hora** da transação (ISO do provedor), para o Histórico de Importações mostrar nome de origem, data e hora |
| 14 | `c4e6f8a0b2d3` | **Fila de importação**: `importJobs` ganha `status`/`storagePath`/`error`/`startedAt`/`finishedAt`/`attempts` e nasce `importQueue` (com RLS por workspace) — o lote grande sai da requisição e vira um job consumido pelo worker (F1) |
| 15 | `d5f7a9b1c3e5` | **Log de auditoria**: cria `auditLog` (com RLS por workspace) — quem alterou o quê, com que ação e resultado, só metadados (F3) |
| 16 | `f3e2d1c0b9a8` | **Movimentação de patrimônio**: `transactions` ganha o vínculo com a subcategoria (meta/investimento/item) — aporte/resgate/rendimento viram lançamento vinculado |
| 17 | `a9b8c7d6e5f4` | **Pagamento de fatura com lançamento**: `transactions.pagamentoDeFatura` — o débito da fatura paga ganha rastro `transfer` em Transações |
| 18 | `b1c2d3e4f5a6` | `categoryRules."toAccountId"` — conta de destino das regras de transferência (§47): as próximas importações do mesmo nome entram como `transfer` apontando para ela e, com *"aplicar aos anteriores"*, os lançamentos já gravados do mesmo nome também são convertidos (o efeito no saldo é reacertado) |
| 19 | `a5c7e9b1d3f5` | **Conta de origem e dado original**: `transactions.originalAccountId` — a conta de origem ORIGINAL fica guardada (§50); a conta ATUAL (organização) pode ser ajustada pelo usuário sem perder o dado de origem |
| 20 | `d8e0f2a4b6c8` | **Etapa do lote de importação** (speed/T2): `importJobs.stage` (`queued`\|`writing`\|`matching`\|`done`) — o recibo publica em que ponto o processamento está, para a tela mostrar a etapa e o progresso |
| 21 | `e9c1d3b5a7f2` | **Etapa da conciliação** (§44): `transactions.conciliationStage` (`NULL` = a triar; `receita`/`transferencia`/`categoria`/`concluido`) — a Conciliação virou cascata e `reconciled` passou a ser o espelho booleano de "concluído" |
| 22 | `a4f7c2d9e1b3` | **Web Push das metas**: cria `pushSubscriptions` (+ RLS por dono) — o `endpoint` e as chaves do dispositivo que recebe os lembretes de atenção/atraso/conclusão |
| 23 | `b6d8e0f2a4c1` | `notifications.dedupeKey` — o lembrete da meta sai **uma vez por meta/situação/dia** (a conclusão, uma vez só), sem duplicar a central nem o push |
| 24 | `c4d9e2a7b1f8` | **Semântica da regra de transferência** (§45): `categoryRules."transferKind"` (`resgate`/`aplicacao`) — a permanência ensinada pela Conciliação guarda a semântica junto do par; as próximas importações entram com a etiqueta em `tags` e, com as duas pontas na MESMA conta, ficam **NEUTRAS** (nem receita, nem saldo) |



> As revisões 1 e 2 declaram `if_not_exists=True` de propósito: se o `create_all` de um boot
> antigo já tiver criado a tabela, a revisão **não aborta** — ela segue e aplica o que importa
> (RLS/policies e as colunas que faltarem).

## 3. Conferir

```powershell
.venv\Scripts\python.exe -m alembic current   # deve mostrar c4d9e2a7b1f8 (head)
.venv\Scripts\python.exe -m alembic heads     # deve mostrar UMA linha: c4d9e2a7b1f8 (head)
.venv\Scripts\python.exe -m alembic check     # deve dizer "No new upgrade operations detected."
```

O `check` compara os **modelos** com o banco: se ele acusar qualquer operação pendente, existe
divergência entre o código e o schema — resolva antes de seguir (foi ele que revelou o
alinhamento de tipos da revisão 10).

Confira também no SQL Editor do Supabase que as colunas existem (ex.):
`select "originalDescription" from public.transactions limit 1;`

E, pelo lado de fora, o health deve continuar **sem** a chave `schema`:

```
GET https://<sua-api>.onrender.com/api/health
→ {"status":"ok","boot":"...","realtimeConnections":N}
```

## 4. Reverter (rollback)

Uma revisão por vez:

```powershell
.venv\Scripts\python.exe -m alembic downgrade -1
```

A revisão `e5f6a7b8c9d0` remove `ignoredMovements.kind`; para descer mais, repita o comando. Cada
`upgrade`/`downgrade` é transacional: ou aplica inteiro, ou não muda nada. **Backup antes** continua
valendo para o downgrade — remover uma coluna apaga o que estava nela.

## 5. O que NÃO tem backfill (nada é inventado)

| Dado | Estado depois da migração |
|---|---|
| `transactions.originalDescription` nos lançamentos **antigos** | fica **vazio** — o texto de origem foi sobrescrito quando o usuário renomeou e não há de onde recuperá-lo. A tela trata como "sem nome original" |
| `accounts.balanceAnchor` / `balanceAnchorDate` / `balanceCheckedAt` / `balanceDivergence` | ficam **nulos** = **"ainda não conferido"** (que é diferente de "está certo"). São preenchidos na primeira sincronização do Open Finance |
| `ignoredMovements.kind` no histórico | assume `undone` (o significado que a coluna já tinha). O `server_default` cobre as linhas existentes na criação da coluna |
| `transactions.occurredAt` nos lançamentos **antigos** | fica **nulo** — a hora era descartada na importação e não há de onde recuperá-la no banco. A linha do Histórico mostra `—`, e a ação **Importar do Mercado Pago** preenche quem casar por `externalId` |

Nenhum valor de negócio (alíquota, data, saldo) é preenchido por migração.

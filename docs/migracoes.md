# Aplicar as migrações no banco real

O schema é versionado por **Alembic** e as migrações são a **fonte da verdade** — os modelos em
`backend/app/models.py` dizem *o que* o schema deve ser, e as revisões levam o banco até lá.
O `create_all` do boot **só cria o que não existe**: ele **não altera tabela existente**, então
toda coluna nova exige uma revisão aqui. Nunca altere tabela direto no painel do Supabase.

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
| 1 | `f1a2b3c4d5e6` | `transactions.userEdited` — o lançamento que o usuário assumiu (§50) |
| 2 | `a7b8c9d0e1f2` | `accounts.balanceAnchor`, `balanceAnchorDate`, `balanceCheckedAt`, `balanceDivergence` — diagnóstico de divergência (§51) |
| 3 | `b2c3d4e5f6a7` | `transactions.transferGroupId`, `absorbedExternalIds` — pareamento das duas pontas (§52) |
| 4 | `c3d4e5f6a7b8` | `transactions.originalDescription` — nome original (§53) |
| 5 | `e5f6a7b8c9d0` | `ignoredMovements.kind` — motivo do registro: `undone` × `not_duplicate` (§56) |

## 3. Conferir

```powershell
.venv\Scripts\python.exe -m alembic current   # deve mostrar e5f6a7b8c9d0 (head)
.venv\Scripts\python.exe -m alembic heads     # deve mostrar UMA linha: e5f6a7b8c9d0 (head)
```

Confira também no SQL Editor do Supabase que as colunas existem (ex.):
`select "originalDescription" from public.transactions limit 1;`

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

Nenhum valor de negócio (alíquota, data, saldo) é preenchido por migração.

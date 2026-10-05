# FinControl

Aplicação de gestão financeira pessoal e empresarial: **SPA em React/TypeScript** com
**back-end em Python (FastAPI)** persistindo em **Supabase (Postgres)**.

```
React SPA (Vite :5173)  ──/api──►  FastAPI (:8000)  ──psycopg3──►  Supabase (Postgres + Auth)
```

## Stack

| Camada | Tecnologias |
|---|---|
| Frontend | React 19, TypeScript, Vite 8, Tailwind 4, Framer Motion, Recharts |
| Backend | Python 3.12+, FastAPI, SQLAlchemy 2, psycopg3, Pydantic 2 |
| Banco | Supabase (PostgreSQL), acessado via connection pooler |

## Como rodar

```powershell
# 1) Dependências do frontend
npm install

# 2) Backend (venv + dependências + configuração)
py -m venv backend\.venv
backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
backend\.venv\Scripts\python.exe -m pip install -r backend\requirements-dev.txt
Copy-Item backend\.env.example backend\.env      # preencha as chaves do Supabase

# 3) Subir os dois lados (terminais separados)
npm run start:backend      # API em http://127.0.0.1:8000  (docs em /docs)
npm run dev                # front em http://localhost:5173 (proxy /api -> :8000)
```

O Vite faz **proxy de `/api`** para o backend, então não há CORS em desenvolvimento.
Na primeira subida o backend cria as tabelas que faltam e semeia dados de demonstração
**somente nas tabelas vazias**.

Detalhes de configuração, arquitetura do backend e pendências: **[`backend/README.md`](backend/README.md)**.

## Scripts

| Comando | O que faz |
|---|---|
| `npm run dev` | Frontend em modo desenvolvimento (HMR) |
| `npm run build` | Checagem de tipos (`tsc`) + build de produção |
| `npm run smoke` | Renderiza as 32 telas em Node (SSR) + guardas de decisão de produto |
| `npm run test:frontend` | Unitários de `src/lib/`, `src/services/` e as **auditorias automáticas** em `src/tests/` (layout das 33 telas, botões, convenções mobile, cálculos na tela) — Vitest |
| `npm run start:backend` | Sobe a API FastAPI com `--reload` |
| `npm run test:backend` | Roda os testes do backend, incluindo a **inspeção do servidor** (`backend/tests/test_inspecao_sistema.py`: saúde, avisos, tempo real e webhooks) — só os de RLS exigem Supabase |
| `npm run inspect` | Inspeção automática completa: testes do frontend (com as auditorias) + build + testes do backend |

## Estrutura

```
src/                     # SPA React
  components/            # UI, formulários, gráficos, modais
  context/AppContext.tsx # estado global + bootstrap (hidrata do backend)
  lib/                   # regras puras (dedup, recorrência, faturas, DRE, impostos)
  pages/                 # 30 arquivos / 32 telas (shell em components/layout/MainLayout.tsx)
  services/              # api.ts, collection.ts (cache + fila durável de escritas), db.ts
  types/index.ts         # contrato de dados (espelhado pelos modelos do backend)
backend/                 # API FastAPI + Supabase (veja backend/README.md)
  app/models.py          # 27 tabelas (colunas em camelCase, JSONB, numeric)
  app/routers/           # CRUD genérico + routers de domínio
  app/domain/            # portes Python de src/lib (dedup, recorrência, faturas)
  tests/                 # 603 testes, incluindo paridade com o TypeScript
docs/
  frontend.md            # arquitetura, inventário de telas, PWA e pendências do frontend
public/                  # assets estáticos: manifest.webmanifest, sw.js, ícones do app
scripts/                 # smoke-render.tsx (teste de render) e generate-icons.py (ícones PWA)
```

## Documentação

| Documento | Conteúdo |
|---|---|
| [`backend/README.md`](backend/README.md) | API, banco, setup, endpoints, autenticação e pendências do backend |
| [`docs/frontend.md`](docs/frontend.md) | Arquitetura de dados, estrutura e convenções, inventário de telas, PWA e pendências do frontend |
| [`docs/operacao.md`](docs/operacao.md) | **Como ligar o login** (Google/Apple/e-mail), **recuperação de acesso** e backup — leia antes de publicar |
| [`docs/deploy.md`](docs/deploy.md) | **Como publicar**: Render (backend) + Cloudflare Pages (frontend) + Supabase, com checklist de verificação |
| [`docs/migracoes.md`](docs/migracoes.md) | **Como aplicar as migrações no banco real**: as revisões em ordem, backup, conferência e rollback |
| [`docs/execucao-testes.md`](docs/execucao-testes.md) | **Como rodar as suítes sem perder tempo**: o corte de ~30 s do ambiente, execução em segundo plano, código de saída do PowerShell e o hook de pre-push |
| [`docs/prompt-p3-arquitetura-lacunas.md`](docs/prompt-p3-arquitetura-lacunas.md) | **Arquitetura em curso (P3)**: o que já está entregue (F1–F4), as decisões fechadas e o que falta (F5–F7) — ver **§11 (Registro de execução)** |

## Estado atual

Backend funcional e testado (603 testes), rodando contra o Supabase real (schema versionado
por Alembic e RLS ligado em todas as tabelas); frontend integrado via `src/services/collection.ts`
(cache hidratado + *write-through* com **fila de escritas persistida no navegador**, o que
mantém a API síncrona que as páginas já usavam e não perde uma alteração feita offline, num F5
ou com o backend hibernando),
**login de verdade** com Supabase Auth (Google, Apple e e-mail/senha) e **Open Finance** com a
Pluggy (widget oficial + sincronização de contas, cartões e lançamentos no servidor).

Os pontos em aberto estão documentados **por área**:

- **Operação** → [`docs/operacao.md`](docs/operacao.md): configurar os provedores de login no
  painel, recuperação de acesso e backup.
- **Backend** → [`backend/README.md` § Pendências conhecidas](backend/README.md#pendências-conhecidas):
  a Fase 5 de parsing server-side (OFX/CSV/Excel/PDF+OCR).
- **Frontend** → [`docs/frontend.md` § Pendências e dívidas técnicas](docs/frontend.md#pendências-e-dívidas-técnicas):
  offline "de verdade" no PWA e relatórios
  detalhados por tipo. Backend e frontend já têm suíte de testes (88 + 35, mais 5 de
  integração com o Postgres real via `RUN_DB_TESTS=1`).
- **Desativado de propósito** → o Assistente IA (`AI_ASSISTANT_ENABLED = false`) e o cadastro
  de novas contas, em
  [`docs/frontend.md` § Funcionalidades desativadas](docs/frontend.md#funcionalidades-desativadas-por-decisão).

O app é **instalável como aplicativo** no celular (PWA): manifest, ícones, service worker sem
cache e ajuste de área segura. Como testar e o que ainda falta:
[`docs/frontend.md` § App instalável](docs/frontend.md#app-instalável-pwa).

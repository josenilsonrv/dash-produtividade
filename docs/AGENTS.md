# Guia para Agentes AI - FinControl

Este documento fornece contexto completo para agentes AI que trabalharão neste projeto.

## ⚠️ LEIA ANTES DE EDITAR — Marcação de código e Bússola de Arquitetura

1. Ler **`.clinerules/marcacao-e-arquitetura.md`** — regras obrigatórias de marcação (`[INÍCIO:]/[FIM:]`, prefixo de comentário por linguagem, vocabulário emoji × área, indentação em Python) e da **Regra de Ouro** de atualização da bússola.
2. Consultar **`arquitetura.md`** (Bússola) e os marcadores no código (`Ctrl+Shift+F` por `[INÍCIO:`) para localizar o bloco exato — **não** pedir/editar arquivos inteiros.
3. Depois de qualquer alteração: atualizar `arquitetura.md` no trecho afetado, validar (`npm run test:frontend`, `npm run test:backend`, `npm run build`) e rodar `node scripts/antes-do-push.mjs`.

## 🎯 Visão Geral do Sistema

Aplicação de gestão financeira pessoal e empresarial: **SPA React/TypeScript** + **back-end Python (FastAPI)** persistindo em **Supabase (Postgres)**.

```
React SPA (Vite :5173) ──/api──► FastAPI (:8000) ──psycopg3──► Supabase (Postgres + Auth)
```

| Camada | Tecnologias |
|---|---|
| Frontend | React 19, TypeScript, Vite 8, Tailwind 4, Framer Motion, Recharts |
| Backend | Python 3.12+, FastAPI, SQLAlchemy 2, psycopg3, Pydantic 2 |
| Banco | Supabase (PostgreSQL) via connection pooler |

O Vite faz **proxy de `/api`** para o backend (sem CORS em dev). Na primeira subida o backend cria as tabelas que faltam e semeia dados de demonstração **apenas em tabelas vazias**.

## 📁 Estrutura de Diretórios

```
src/                          # SPA React (214 arquivos TS/TSX)
  main.tsx · App.tsx          # boot + roteamento
  components/                 # UI, formulários, gráficos, modais (56)
  context/AppContext.tsx      # estado global + bootstrap (hidrata do backend)
  hooks/                      # hooks de apoio
  lib/                        # regras puras (dedup, recorrência, faturas, DRE, impostos) (86)
  pages/                      # 30 arquivos / 32 telas (shell: components/layout/MainLayout.tsx)
  services/                   # cliente de API/DB + integrações (25)
  tests/                      # auditorias automáticas (layout, botões, mobile)
  types/index.ts              # contratos de tipo
backend/
  app/main.py                 # app FastAPI + middlewares + lifespan
  app/config.py               # Settings (Pydantic) + validação de runtime
  app/models.py               # modelos SQLAlchemy
  app/domain/                 # regras de negócio (34 arquivos)
  app/routers/                # rotas HTTP (19 arquivos)
  app/services/               # serviços de apoio (9)
  app/{db,registry,schemas,security,logs}.py
  migrations/                 # Alembic (versions/ é gerado)
  tests/                      # pytest (49 arquivos)
scripts/                      # utilidades (pre-push, venv, ícones, smoke)
docs/                         # guias e planos (deploy, frontend, migrações, testes, operação)
```

## ▶️ Comandos

| Comando | O que faz |
|---|---|
| `npm run dev` | Frontend em desenvolvimento (HMR) |
| `npm run build` | Checagem de tipos (`tsc`) + build de produção |
| `npm run smoke` | Renderiza as telas em Node (SSR) + guardas de decisão de produto |
| `npm run test:frontend` | Vitest (unitários + auditorias de `src/tests/`) |
| `npm run start:backend` | API FastAPI com `--reload` (usa `backend/.venv`) |
| `npm run test:backend` | pytest do backend |
| `npm run inspect` | Inspeção completa: frontend + build + backend |
| `node scripts/antes-do-push.mjs` | Checagem combinada pré-push |

## 🚫 Não alterar
- `node_modules/`, `dist/`, `.smoke/`, `backend/.venv/`, `**/__pycache__/`, `.pytest_cache/`
- `backend/migrations/versions/**` (gerado pelo Alembic)
- `package-lock.json`, `.env*`, `*.log`

## Onde está o que

| Item | Caminho |
|---|---|
| Bússola de arquitetura | `arquitetura.md` |
| Regras de marcação | `.clinerules/marcacao-e-arquitetura.md` |
| Detalhes do backend | `backend/README.md` |
| Guias e planos | `docs/*.md` (deploy, frontend, migrações, execução de testes, operação, planos de cálculo/importação) |

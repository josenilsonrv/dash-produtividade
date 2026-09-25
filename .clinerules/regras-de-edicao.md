# Regras de edição — marcação de código e manutenção da Bússola de Arquitetura

> ⚠️ **LEIA ISTO ANTES DE QUALQUER EDIÇÃO.** Vale para todo arquivo de código do projeto (TypeScript, React, Python, CSS, HTML, Shell), para qualquer IA ou pessoa.

## 1. Fluxo obrigatório antes de editar
1. Ler este arquivo **inteiro**.
2. Abrir `arquitetura.md` (Bússola) e localizar o bloco pela **âncora** + **assinatura**.
3. Trabalhar **por blocos**: pedir/citar apenas o trecho exato (via `[Linhas XX-YY ~]` ou pelo marcador) — **nunca** o arquivo inteiro.
4. Ao alterar, **preservar** os marcadores existentes e fechá-los com o MESMO nome.

## 2. Padrão de marcação (obrigatório em código)
```
<prefixo de comentário> <emoji> [INÍCIO: ÁREA - NOME]
... bloco ...
<prefixo de comentário> <emoji> [FIM: ÁREA - NOME]
```
- **Sempre em pares fechados**, com **nome idêntico** no INÍCIO e no FIM (nome divergente = incoerência; já corrigimos isso em outros projetos).
- Bloco grande dividido: sufixo `- PARTE 1` / `- PARTE 2` **no FIM**, mantendo o nome.
- O marcador **herda a indentação** da linha do bloco (⚠️ crítico em Python: marcador sem recuo antes de um **método** de classe rebaixa o método para nível de módulo e quebra com `IndentationError`).
- Nunca inserir marcador **antes de um `#!` (shebang)** — nesse caso o par entra **depois** da linha 1.

### Prefixo de comentário por linguagem
| Linguagem | Sintaxe | Exemplo |
|---|---|---|
| TypeScript/TSX/JavaScript | `//` | `// 🔄 [INÍCIO: SERVIÇO - COLLECTION]` |
| Python | `#` | `# ⚙️ [INÍCIO: DOMÍNIO - DEDUP]` |
| CSS | `/* … */` | `/* 🎨 [INÍCIO: ESTILO - INDEX] */` |
| HTML | `<!-- … -->` | `<!-- 🚀 [INÍCIO: HTML - INDEX] -->` |
| Shell | `#` | `# 🧪 [INÍCIO: SCRIPT - VERIFICAR BACKEND]` |

### Vocabulário (emoji × área) — usar exatamente assim

> **Regra de leitura:** o **PREFIXO** identifica o módulo/área (ex.: `PWA -`, `AGENDADOR -`, `PÁGINA -`); o **EMOJI** identifica o **tipo de bloco** (🚀 entrada · 🚨 crítico · 🔄 fluxo/API · 💾 persistência · ⚙️ regra · ⚡ interação · 🎨 estilo · 📊 métricas · 🧪 teste). Por isso o **mesmo prefixo pode ter emojis diferentes** — e cada emoji deve ser sempre o mesmo para o mesmo tipo.

| Emoji | Área | Onde |
|---|---|---|
| 🚀 | `APP` · `BACKEND` · `BUILD` · `HTML` | `src/main.tsx`, `src/App.tsx`, `vite.config.ts`, `postcss.config.js`, `index.html`, `backend/app/*.py` |
| 💾 | `BANCO DE DADOS` · `MIGRAÇÃO` | `backend/app/models.py`, `backend/app/db.py`, `backend/migrations/**` |
| 🔄 | `SERVIÇO` · `ROTA` · `CONTEXTO` · `HOOK` | `backend/app/services/**`, `backend/app/routers/**`, `src/services/**`, `src/context/**`, `src/hooks/**` |
| ⚙️ | `DOMÍNIO` · `LIB` · `TIPOS` | `backend/app/domain/**` (regras de negócio), `src/lib/**`, `src/types/**` |
| 🎨 | `PÁGINA` · `COMPONENTE` · `ESTILO` | `src/pages/**`, `src/components/**`, `*.css` |
| 🧪 | `TESTE` · `SCRIPT` | `*.test.ts(x)`, `src/tests/**`, `backend/tests/**`, `scripts/**` |
| 🚨 | `CRÍTICO` | segurança, auth, rate limit, exposição de segredo |
| 📊 | `MÉTRICAS` | agregações/relatórios |
| 🚀/⚙️ (blocos) | `ROTA DE TRABALHO` | `produtividade-ferramenta`, `notas-pwa` — não se aplica aqui |

### Nomenclatura do NOME
- `PÁGINA -` usar o nome da página **sem** o sufixo `Page` → `DASHBOARD`, `TRANSACTIONS`.
- `TESTE -` usar o nome **sem** `test_` / `.test` → `DEDUP PARITY`, `COLLECTION`.
- `COMPONENTE -` nome do arquivo em maiúsculas/sem `-` → `KPI CARD`.
- Demais áreas: nome do arquivo em maiúsculas, `-` e `_` viram espaço.

### Estado atual (fase 1) — cobertura
- **Todos os arquivos de código têm um par file-level** envolvento o arquivo inteiro (λ garantida pela auditoria: 333 arquivos, 0 desbalanceados).
- **Fase 2 (incremental):** ao editar um bloco dentro de um arquivo, adicionar pares **de bloco** dentro do par file-level, com o mesmo vocabulário acima.
- **Arquivos gerados/ignorados (não marcar):** `dist/`, `.smoke/`, `node_modules/`, `backend/.venv/`, `**/__pycache__/`, `.pytest_cache/`, `backend/migrations/versions/**` (Alembic), `package-lock.json`, `.env*`, `*.log`.

## 3. Depois de editar (obrigatório — Regra de Ouro)
1. Atualizar `arquitetura.md` no trecho afetado: `[Linhas XX-YY ~]`, âncora e assinatura.
2. Se criou/removeu/moveu bloco, ajustar também os índices/tabelas do doc.
3. Validar (sempre os 3 níveis):
   ```bash
   npm run test:frontend     # vitest
   npm run test:backend      # pytest (usa backend/.venv)
   npm run build             # tsc && vite build
   npm run verify            # frontend + smoke + build
   node scripts/antes-do-push.mjs   # checagem combinada pré-push
   ```
4. **Nunca** deixar marcador órfão. Conferir com:
   ```
   Select-String -Path <arquivo> -Pattern 'CIO:|\[FIM:'
   ```
   (contagem de `CIO:` = contagem de `[FIM:`).
5. Se a mudança alterar linhas de blocos **posteriores**, atualizar as faixas deles também.

## 4. Estrutura da Bússola (`arquitetura.md`)
- `# Nome do Arquivo: <caminho>` — um por arquivo/área relevante.
- `**Propósito:**` — 1 linha cirúrgica.
- `## Implementação: <emoji> <fluxo>` — agrupado por **fluxo lógico** (não pela ordem física).
- Bloco: `- **[Linhas XX-YY ~]** \`âncora real do código\` -> \`assinatura\``
- Para áreas grandes: **tabela** `arquivo | linhas | marcador (âncora)`.
- No fim: **rodapé fixo** (não remover nem reescrever).

## 5. Onde está o que
| Item | Caminho |
|---|---|
| Bússola de arquitetura | `arquitetura.md` |
| Instruções gerais | `docs/AGENTS.md` |
| Frontend (React/Vite) | `src/` (`App.tsx`, `pages/`, `components/`, `services/`, `lib/`, `context/`, `hooks/`, `types/`) |
| Backend (FastAPI) | `backend/app/` (`main.py`, `config.py`, `models.py`, `domain/`, `routers/`, `services/`) |
| Migrações | `backend/migrations/**` (Alembic) |
| Testes | `src/**/*.test.ts(x)`, `src/tests/`, `backend/tests/` |
| Scripts | `scripts/` |
| Docs de apoio | `docs/*.md` (deploy, frontend, migrações, execução de testes, planos) |

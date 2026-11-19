#!/usr/bin/env node
// 🧪 [INÍCIO: SCRIPT - ANTES DO PUSH]
/**
 * Roda a verificacao ANTES do push (chamado por `.githooks/pre-push`).
 *
 * Por que existe: o gate no build do deploy (`docs/deploy.md`) impede que algo quebrado chegue
 * ao ar, mas ele so avisa DEPOIS que o push saiu da maquina — no log do Render/Cloudflare. Nem
 * um humano nem um agente leem esse log no momento da decisao. Este script roda as etapas
 * rapidas localmente e bloqueia o push com uma mensagem legivel.
 *
 * Etapas (rapidas de proposito: o push precisa continuar agradavel):
 *   1. npm run test:frontend  - unitarios (~5 s)
 *   2. npm run build          - tipos (tsc) + bundle, com a guarda de VITE_API_URL (~5 s)
 *   3. pytest                 - o backend inteiro (~20 s)
 *
 * O `smoke` (as 33 telas) fica SO no build do deploy (`npm run verify`): ele leva ~45 s porque
 * faz um build SSR completo, e no hook tornaria cada push um exercicio de paciencia. A garantia
 * nao muda: ele continua barrando a PUBLICACAO.
 *
 * Os 5 testes de integracao com o Postgres ficam de fora de proposito: exigem o banco real e
 * continuam sendo rodados sob demanda (`RUN_DB_TESTS=1`, ver docs/migracoes.md).
 *
 * Para empurrar conscientemente sem a verificacao: `git push --no-verify`.
 *
 * Contrato da saida (pensado para agentes): o progresso vai todo para `stdout`, e a mensagem
 * final e uma linha que comeca com `VERIFICACAO: OK` ou `VERIFICACAO: FALHOU em <etapa>`; o
 * processo sai com 0 (pode empurrar) ou 1 (push cancelado pelo git).
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

// 🧪 [INÍCIO: SCRIPT - ANTES DO PUSH - RAIZ DO PROJETO]
/**
 * `fileURLToPath` devolve a unidade em MINUSCULA (`e:\meu-projeto`). O Vitest falha ao montar
 * os workers quando o `cwd` do processo e' passado assim — TODOS os arquivos caem com
 * "Cannot read properties of undefined (reading 'config')", embora a suite passe no terminal
 * (onde o Windows canonicaliza para `E:\...`). Normaliza a unidade e remove a barra final.
 */
const RAIZ = (() => {
  const caminho = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]+$/, '');
  return process.platform === 'win32'
    ? caminho.charAt(0).toUpperCase() + caminho.slice(1)
    : caminho;
})();
// 🧪 [FIM: SCRIPT - ANTES DO PUSH - RAIZ DO PROJETO]

/** O python do venv, se existir; senao o do sistema (Linux/macOS). */
function acharPython() {
  const doVenv = [
    join(RAIZ, 'backend', '.venv', 'Scripts', 'python.exe'),
    join(RAIZ, 'backend', '.venv', 'bin', 'python'),
  ].find((caminho) => existsSync(caminho));

  if (doVenv) return doVenv;
  return process.platform === 'win32' ? 'python' : 'python3';
}

const ETAPAS = [
  { nome: 'frontend - unitarios', comando: 'npm', argumentos: ['run', 'test:frontend'] },
  {
    nome: 'frontend - tipos + build',
    comando: 'npm',
    argumentos: ['run', 'build'],
    // A guarda do build exige VITE_API_URL. `/api` e o valor que ela aceita explicitamente
    // (proxy na mesma origem): aqui o alvo e validar tipos e bundle, nao a URL de producao.
    ambiente: { VITE_API_URL: process.env.VITE_API_URL || '/api' },
  },
  {
    nome: 'backend - suite completa (sem os de integracao)',
    comando: acharPython(),
    argumentos: ['-m', 'pytest', 'backend/tests', '-q'],
  },
];

const LINHA = '='.repeat(72);

function avisarFalha(etapa, linha) {
  // TUDO em `stdout` de proposito: no PowerShell, a saida de processo nativo em `stderr` vira
  // `NativeCommandError` e pode chegar truncada a quem le o comando - aconteceu neste projeto.
  // A PRIMEIRA linha e "grepavel" para um agente: `VERIFICACAO: FALHOU em <etapa>`.
  console.log('');
  console.log(`VERIFICACAO: FALHOU em ${etapa.nome}`);
  console.log(LINHA);
  console.log('  PUSH BLOQUEADO - a verificacao falhou');
  console.log(LINHA);
  console.log(`  Etapa:    ${etapa.nome}`);
  console.log(`  Comando:  ${linha}`);
  console.log('');
  console.log('  O erro esta na saida acima (role a tela). Corrija e tente de novo.');
  console.log('  Enquanto estiver vermelho, o deploy NAO publica: a versao anterior continua no ar');
  console.log('  - ninguem ve o app quebrado.');
  console.log('  Para empurrar mesmo assim, conscientemente: git push --no-verify');
  console.log(LINHA);
  console.log('');
}

for (const etapa of ETAPAS) {
  // Monta a linha inteira e usa `shell: true` de proposito: no Windows o `npm` e um `.cmd`, que
  // o Node se recusa a executar sem shell. A forma recomendada (e sem o aviso DEP0190) e passar
  // UM comando ja montado — aqui nao ha entrada de usuario, so literais deste arquivo.
  const alvo = etapa.comando.includes(' ') ? `"${etapa.comando}"` : etapa.comando;
  const linha = [alvo, ...etapa.argumentos].join(' ');

  console.log(`\n> ${etapa.nome}`);
  console.log(`  $ ${linha}`);

  const resultado = spawnSync(linha, {
    cwd: RAIZ,
    stdio: 'inherit',
    shell: true,
    env: { ...process.env, ...(etapa.ambiente ?? {}) },
  });

  if (resultado.error || resultado.status !== 0) {
    avisarFalha(etapa, linha);
    process.exit(1);
  }
}

console.log(`\nOK - ${ETAPAS.length} etapas verdes. Pode empurrar.`);
console.log(`VERIFICACAO: OK (${ETAPAS.length} etapas verdes)\n`);
// 🧪 [FIM: SCRIPT - ANTES DO PUSH]

#!/usr/bin/env node
/**
 * Roda a verificacao ANTES do push (chamado por `.githooks/pre-push`).
 *
 * Por que existe: o gate no build do deploy (`docs/deploy.md`) impede que algo quebrado chegue
 * ao ar, mas ele so avisa DEPOIS que o push saiu da maquina — no log do Render/Cloudflare. Nem
 * um humano nem um agente leem esse log no momento da decisao. Este script roda as MESMAS etapas
 * localmente e bloqueia o push com uma mensagem legivel.
 *
 * Etapas (as mesmas do build):
 *   1. npm run test:frontend  — unitarios
 *   2. npm run smoke          — as telas renderizam
 *   3. npm run build          — tipos (tsc) + bundle, com a guarda de VITE_API_URL
 *   4. pytest                 — o backend inteiro (o build do frontend nao roda isto)
 *
 * Os 5 testes de integracao com o Postgres ficam de fora de proposito: exigem o banco real e
 * continuam sendo rodados sob demanda (`RUN_DB_TESTS=1`, ver docs/migracoes.md).
 *
 * Para empurrar conscientemente sem a verificacao: `git push --no-verify`.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));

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
  { nome: 'frontend - smoke das telas', comando: 'npm', argumentos: ['run', 'smoke'] },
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
  console.error('');
  console.error(LINHA);
  console.error('  PUSH BLOQUEADO - a verificacao falhou');
  console.error(LINHA);
  console.error(`  Etapa:    ${etapa.nome}`);
  console.error(`  Comando:  ${linha}`);
  console.error('');
  console.error('  O erro esta na saida acima (role a tela). Corrija e tente de novo.');
  console.error('  Enquanto estiver vermelho, o deploy NAO publica (gate no build): a versao');
  console.error('  anterior continua no ar - ninguem ve o app quebrado.');
  console.error('  Para empurrar mesmo assim, conscientemente: git push --no-verify');
  console.error(LINHA);
  console.error('');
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

console.log(`\nOK - ${ETAPAS.length} etapas verdes. Pode empurrar.\n`);

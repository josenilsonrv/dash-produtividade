#!/usr/bin/env node
// 🧪 [INÍCIO: SCRIPT - PYTHON DO VENV]
/**
 * Executa o Python do venv do backend, repassando os argumentos.
 *
 * Existe por um motivo pratico: o `npm run` no Windows **nao** resolve
 * `backend/.venv/Scripts/python.exe` quando o caminho vai direto no script (o shell do npm
 * reclama que "backend" nao e um comando). Com um lancador em Node, o mesmo `npm run
 * test:backend` / `npm run start:backend` funciona em qualquer plataforma — e o comando
 * documentado no README/verify passa a valer de verdade.
 *
 * Uso: node scripts/python-do-venv.mjs -m pytest backend/tests
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const venv = resolve('backend', '.venv');
const candidatos =
  process.platform === 'win32'
    ? [resolve(venv, 'Scripts', 'python.exe'), resolve(venv, 'bin', 'python')]
    : [resolve(venv, 'bin', 'python'), resolve(venv, 'Scripts', 'python.exe')];

const python = candidatos.find((caminho) => existsSync(caminho));
if (!python) {
  console.error(
    `[backend] Python do venv nao encontrado em ${venv}.\n` +
      '  Crie o ambiente com: python -m venv backend/.venv && backend/.venv/Scripts/pip install -r backend/requirements.txt',
  );
  process.exit(1);
}

const filho = spawn(python, process.argv.slice(2), { stdio: 'inherit', shell: false });
filho.on('exit', (codigo, sinal) => {
  if (sinal) process.kill(process.pid, sinal);
  else process.exit(codigo ?? 1);
});
// 🧪 [FIM: SCRIPT - PYTHON DO VENV]

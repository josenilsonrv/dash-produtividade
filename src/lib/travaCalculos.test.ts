// ⚙️ [INÍCIO: LIB - TRAVACALCULOS]
import { describe, expect, it } from 'vitest';

/**
 * TRAVA ANTI-REGRESSÃO (§M4 / §3).
 *
 * Nenhuma TELA pode somar valor com um status literal: o cálculo tem DONO único
 * (`src/lib/financeRules.ts` + os módulos que o consomem). Esta trava falha se alguém voltar a
 * escrever `filter(status === 'paid').reduce(...)`, `('pending' || 'overdue')` ou `!= 'cancelled'`
 * numa página/componente.
 *
 * A janela de 3 linhas continua valendo: a soma costuma vir em `filter(...)` na(s) linha(s)
 * anterior(es) ao `reduce`, então olhamos `indice - 2 .. indice`.
 *
 * Rótulos de situação (badges/ternários) NÃO são soma e continuam permitidos.
 */
const PROIBIDO = /status\s*[!=]=+\s*'(paid|pending|overdue|cancelled)'/;

// `?raw` do Vite: lê o texto dos arquivos sem precisar de tipos do Node (o tsconfig só tem
// `vite/client`).
const lerCru = (modulos: Record<string, string>): Record<string, string> => modulos;

const TELAS = (): Record<string, string> => ({
  ...lerCru(import.meta.glob('../pages/**/*.tsx', { query: '?raw', import: 'default', eager: true })),
  ...lerCru(import.meta.glob('../components/**/*.tsx', { query: '?raw', import: 'default', eager: true })),
  ...lerCru(import.meta.glob('../context/**/*.tsx', { query: '?raw', import: 'default', eager: true })),
});

describe('trava anti-regressão — cálculo inline nas telas (§M4)', () => {
  it('nenhuma soma de valor usa status literal (o cálculo tem dono)', () => {
    const infratores: string[] = [];
    for (const [arquivo, texto] of Object.entries(TELAS())) {
      const linhas = texto.split(/\r?\n/);
      linhas.forEach((linha, indice) => {
        if (!linha.includes('.reduce(')) return;
        // A soma costuma vir em `filter(...)` na(s) linha(s) anterior(es) ao `reduce`.
        const janela = linhas.slice(Math.max(0, indice - 2), indice + 1).join(' ');
        if (PROIBIDO.test(janela)) infratores.push(`${arquivo}:${indice + 1}`);
      });
    }
    expect(infratores).toEqual([]);
  });

  it('nenhuma tela repete a regra "não cancelado" (`!= cancelled`)', () => {
    const infratores = Object.entries(TELAS())
      .filter(([, texto]) => texto.includes("!== 'cancelled'") || texto.includes("!= 'cancelled'"))
      .map(([arquivo]) => arquivo);
    expect(infratores).toEqual([]);
  });
});
// ⚙️ [FIM: LIB - TRAVACALCULOS]
